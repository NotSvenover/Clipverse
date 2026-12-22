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
module.exports={merge,repair};
