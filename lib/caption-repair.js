// Compare independent recognition with timed source words. Never regenerate manual cues.
const {align}=require('./alignment');
const {timestampedSegments,timedWords}=require('./short-captions');
const key=t=>t.toLowerCase().replace(/[^a-z0-9]/g,'');
function merge(captions,verified){
 const words=captions.flatMap(c=>c.words||[]).map(w=>({...w}));
 const added=[];
 for(const cue of verified){
  if(cue.timing!=='aligned'||!timedWords(cue))continue;
  const found=cue.words;
  const matches=found.map(w=>words.findIndex(v=>key(w.text)&&key(w.text)===key(v.text)&&Math.abs(v.start-w.start)<.65));
  // Complete a phrase when the platform stops captioning mid-sentence.
  const last=matches.findLastIndex(i=>i>=0);
  const tail=found.slice(last+1);
  if(!tail.length)continue;
  const anchored=last>=1&&matches[last-1]>=0&&matches[last]===matches[last-1]+1;
  if(!anchored&&(last!==-1||tail.length<3))continue;
  const occupied=words.concat(added);
  if(tail.some(w=>occupied.some(v=>v.start<w.end&&v.end>w.start&&(!anchored||v!==words[matches[last]]))))continue;
  if(anchored){
   const prev=words[matches[last]];
   if(prev.start>=tail[0].start)continue;
   prev.end=Math.min(prev.end,tail[0].start);
  }
  added.push(...tail.map(w=>({...w})));
 }
 if(!added.length)return captions;
 const combined=[...words,...added].sort((a,b)=>a.start-b.start);
 const out=[];
 for(const w of combined){
  let row=out.at(-1);
  if(!row||row.words.length>=12||w.start-row.end>.48||/[?!.,]$/.test(row.text)){
   row={start:w.start,end:w.end,text:'',words:[],language:'en',timing:'source'};out.push(row);
  }
  row.text+=(row.text?' ':'')+w.text;
  row.words.push(w);row.end=w.end;
 }
 return out;
}
async function repair(captions,chunks,samples,offset,signal){
 if(captions.some(c=>c.manual||!timedWords(c)))return captions;
 const local=timestampedSegments(chunks,samples.length/16000).segments.map(c=>({...c,start:c.start+offset,end:c.end+offset,language:'en',timing:'estimated'}));
 const verified=await align(local,samples,offset,signal);
 const aligned=await align(captions.map(c=>({...c,language:'en',timing:'estimated'})),samples,offset,signal);
 const base=aligned.map((c,i)=>c.timing==='aligned'&&timedWords(c)&&c.words.every((w,j)=>Math.abs(w.start-captions[i].words[j].start)<.45)?c:captions[i]);
 const safe=base.some((c,i)=>i&&base[i-1].end>c.start)?captions:base;
 return merge(safe,verified);
}
// Repair a brief false start only if both neighbours and a later
// repetition agree. Do not shift timestamps or extrapolate missing words.
function hesitations(captions,heard){
 const audio=' '+heard.toLowerCase().replace(/[^a-z ]/g,' ').replace(/\s+/g,' ')+' ';
 return captions.map(c=>{
  if(c.manual||!timedWords(c))return c;
  const words=c.words.map((w,i)=>{
   const next=key(c.words[i+1]?.text||'');
   if(!next)return w;
   if(i===0&&w.text==='M'&&audio.includes(' mmm '+next+' '))return {...w,text:'Mmm,'};
   if(i>=2&&key(c.words[i-1].text)==='a'&&key(w.text).length>=3){
    const base=key(w.text).slice(0,-1);
    const repeated=c.words.slice(i+2).map(x=>key(x.text)).find(x=>x.startsWith(base)&&x.endsWith('ed'));
    const stem=repeated?.slice(0,-2);
    if(stem&&stem!==key(w.text)&&audio.includes(' '+key(c.words[i-2].text)+' a '+stem+' a '+next+' '))return {...w,text:stem+'...'};
   }
   return w;
  });
  return {...c,words,text:words.map(w=>w.text).join(' ')};
 });
}
// Rescue a mistranslated source cue only when two shifted recognition
// windows agree on the replacement and the source audio aligns with it.
async function consensus(captions,chunks,other,samples,offset,signal){
 const norm=s=>' '+s.toLowerCase().replace(/[^a-z0-9]+/g,' ').trim()+' ';
 const second=norm(other.map(q=>q.text).join(' '));
 const result=[];
 for(let row=0;row<captions.length;row++){
  const c=captions[row];
  const words=chunks.filter(q=>q.timestamp?.[1]!=null&&q.timestamp[0]+offset>=c.start-.8&&q.timestamp[1]+offset<=c.end+.72);
  if(words.length>1&&words.at(-1).text.trim().split(/\s+/).length<2)words.pop();
  const text=words.map(x=>x.text.trim()).join(' ');
  if(c.manual||text.split(/\s+/).length<4||!second.includes(norm(text))||
     !norm(text).trim().split(' ').some(w=>w.length>=4&&norm(c.text).includes(' '+w+' '))){
   result.push(c);continue;
  }
  const end=Math.min(offset+samples.length/16000,Math.max(c.end,offset+words.at(-1).timestamp[1]+.06));
  const [base]=await align([{...c,words:undefined,text,language:'en',timing:'estimated'}],samples,offset,signal);
  if(base.timing==='aligned'&&timedWords(base)){result.push(base);continue}
  const [aligned]=await align([{...c,end,words:undefined,text,language:'en',timing:'estimated'}],samples,offset,signal);
  if(aligned.timing!=='aligned'||!timedWords(aligned)){result.push(c);continue}
  const last=aligned.words.at(-1).end,next=captions[result.length+1];
  if(next&&last>next.start){
   // Move only an estimated neighbour, never a manually edited or aligned one.
   if(next.manual||next.timing==='aligned'||!timedWords(next)||next.end-last<.12*next.words.length){result.push(c);continue}
   const retime=t=>last+(t-next.start)*(next.end-last)/(next.end-next.start);
   captions=captions.slice();
   captions[result.length+1]={...next,start:last,words:next.words.map(w=>({...w,start:retime(w.start),end:retime(w.end)}))};
  }
  result.push({...aligned,end:Math.min(end,next?Math.max(next.start,last):end)});
 }
 return result;
}
async function checkSpeech(clip,chunks,samples,signal,retry){
 const {agrees}=require('./comedy-review');
 const heard=chunks.map(c=>c.text).join(' ');
 let rows=clip.captions;
 if(!agrees(clip.quoteKey,heard)){
  if(!clip.reference||clip.start<.43)return null;
  const second=await retry();
  const other=second.map(c=>c.text).join(' ');
  if(!agrees(heard,other))return null;
  rows=await consensus(rows,chunks,second,samples,clip.start,signal);
  const updated=rows.map(c=>c.text).join(' ');
  if(!agrees(updated,other)&&!agrees(updated,heard))return null;
 }
 return hesitations(await repair(rows,[],samples,clip.start,signal),heard);
}
module.exports={merge,repair,hesitations,consensus,checkSpeech};
