'use strict';
// Check for an untranscribed second delivery of a short sentence. Decode
// without a target first, then compare. A forced match on its own cannot
// establish that somebody repeated themselves.
function peaks(scores,origin,alphabet,from,until){
 const result=[];
 let last=-1;
 const lo=Math.max(0,Math.floor((from-origin)*50));
 const hi=Math.min(scores.length/32,Math.ceil((until-origin)*50));
 if(hi-lo>260)return [];
 for(let i=lo;i<hi;i++){
  const offset=i*32,previous=last;
  let id=0,peak=-Infinity;
  for(let j=0;j<32;j++){
   const value=scores[offset+j];
   if(Number.isNaN(value))return [];
   if(value>peak){peak=value;id=j;}
  }
  last=id;
  if(id===0||id===previous)continue;
  if(id<4)return [];
  let total=0;
  for(let j=0;j<32;j++)total+=Math.exp(scores[offset+j]-peak);
  if(!Number.isFinite(total))return [];
  result.push({symbol:alphabet[id],time:origin+i*.02,confidence:1/total});
 }
 return result;
}
function decoded(scores,origin,alphabet,from,until){
 const words=[];
 let word,cut=false;
 for(const {symbol,time,confidence} of peaks(scores,origin,alphabet,from,until)){
  if(symbol==='|'){
   if(word)words.push(word);
   word=undefined;
   cut=true;
   continue;
  }
  word??={start:time,key:'',confidence:1,cut};
  word.key+=symbol;
  word.end=time+.045;
  word.confidence=Math.min(word.confidence,confidence);
 }
 // The last lexical token needs an audible word boundary in the path too.
 return words;
}
function repeated(cue,next,scores,origin,alphabet){
 if(!next||!cue.words||cue.language!=='en'||next.language!=='en'||cue.manual||next.manual||
    cue.chapterEnd||next.chapterStart||cue.loopAdjusted||next.loopAdjusted||cue.recovered||next.recovered||
    cue.repetitionDetected||next.repetitionDetected||next.start-cue.end<.32||next.start-cue.end>1.8)return;
 const sentence=cue.text.trim().split(/[.?!]+\s+/).at(-1).split(/\s+/);
 const plain=s=>s.toUpperCase().replace(/[^A-Z']/g,'');
 const terms=sentence.map(plain);
 if(terms.length<2||terms.length>4||terms.join('').length<5||terms.some(t=>t.length<2)||
    !sentence.every(t=>/^[a-z']+[.,?!]?$/i.test(t))||new Set(terms).size<2)return;
 const after=next.text.trim().split(/\s+/);
 if(terms.every((t,i)=>t===plain(after[i]||'')))return;
 const prev=cue.words.slice(-terms.length);
 if(prev.length!==terms.length||prev.some((w,i)=>w.estimated||plain(w.text)!==terms[i]))return;
 const seq=decoded(scores,origin,alphabet,prev[0].start-.22,next.start+.08);
 const n=terms.length;
 const index=seq.findIndex(w=>w.key===terms[0]&&Math.abs(w.start-prev[0].start)<=.075);
 const run=seq.slice(index,index+2*n);
 if(index<0||run.length!==2*n||run.some((w,i)=>w.key!==terms[i%n]||w.confidence<.8||
  (i<n&&Math.abs(prev[i].start-w.start)>.1)))return;
 const copy=run.slice(n);
 if(copy[0].start<cue.end+.01||copy[0].start>cue.end+.8||copy.at(-1).end>next.start-.02||
    copy.at(-1).end-copy[0].start<.18||seq[index+2*n]?.start<next.start-.06)return;
 const words=copy.map((w,i)=>({text:sentence[i],start:w.start,end:Math.min(w.end+.12,copy[i+1]?.start??next.start)}));
 return {start:words[0].start,end:words.at(-1).end,text:sentence.join(' '),language:'en',words,
  recovered:true,timing:'aligned',checkBeforeUse:true,spokenRepeat:true};
}
// At high speed word separators can disappear from the unconstrained path.
// Count corroborated crossings between two words of an already transcribed
// chant. Never extrapolate a count from the tempo or a forced fit alone.
function rapid(cue,words,scores,origin,alphabet,locate){
 if(cue.language!=='en'||cue.manual||cue.recovered||cue.beforeCut!=null||cue.loopAdjusted||
    cue.repetitionDetected||cue.spokenRepeat||cue.timing!=='estimated'||!words||words.length<9)return;
 const parts=cue.text.trim().split(/\s+/);
 if(parts.length!==words.length||words.some((w,i)=>w.text!==parts[i]||w.estimated||w.manual))return;
 const terms=parts.map(t=>t.toUpperCase().replace(/[.,!?]+$/,''));
 for(let i=0;i+8<terms.length;i++){
  const a=terms[i],b=terms[i+1];
  if(!/^[A-Z]{2,3}$/.test(a)||!/^[A-Z]{3,5}$/.test(b)||a===b||a.at(-1)===b[0])continue;
  let stop=i+2;
  while(terms[stop]===a&&terms[stop+1]===b)stop+=2;
  const count=(stop-i)/2;
  // Require a following word as a guard against extending a cut or counting
  // a neighbouring speaker. Check the entire run once, never a suffix.
  if(count<4)continue;
  if(stop===parts.length||count>10||parts.slice(i,stop-1).some(t=>/[.?!]/.test(t)))return;
  const end=Math.min(cue.spokenUntil??cue.end,words[stop].start+.19);
  const start=Math.max(cue.start,words[i].start-.85,i?words[i-1].end-.10:cue.start);
  const path=peaks(scores,origin,alphabet,start,end).filter(x=>x.symbol!=='|');
  const hits=[];
  for(let k=1;k<path.length;k++){
   const left=path[k-1],right=path[k];
   if(left.symbol!==a.at(-1)||right.symbol!==b[0])continue;
   if(Math.min(left.confidence,right.confidence)<.8||right.time-left.time>.2)return;
   const delta=right.time-hits.at(-1)?.time;
   if(delta<.155||delta>.75)return;
   hits.push({time:right.time,k});
  }
  const extra=hits.length-count;
  if(extra<1||extra>2)return;
  if(path.slice(Math.max(0,hits[0].k-a.length),hits[0].k).map(c=>c.symbol).join('')!==a)return;
  for(let j=i+1;j<stop;j+=2)if(!hits.some(h=>Math.abs(h.time-words[j].start)<=.065))return;
  let supported=0;
  for(const [j,h] of hits.entries()){
   const next=hits[j+1];
   const chars=path.slice(h.k,next?next.k-1:h.k+b.length);
   if(next&&(chars.length>b.length+a.length||chars.some(c=>!(a+b).includes(c.symbol))))return;
   const prefix=b.slice(0,3);
   if(chars.slice(0,3).map(c=>c.symbol).join('')===prefix&&chars.slice(0,3).every(c=>c.confidence>=.8))supported++;
   else if(!j||!next)return;
  }
  if(supported<hits.length-1)return;
  const pair=parts.slice(i+2,i+4).map(t=>t.replace(/[,]+$/,''));
  const text=[...parts.slice(0,stop-2),...Array(extra).fill(pair).flat(),...parts.slice(stop-2)].join(' ');
  const fitted=locate({...cue,text},scores,origin)??(Number.isFinite(cue.spokenUntil)?
   locate({...cue,text,end:cue.spokenUntil,spokenUntil:undefined},scores,origin):undefined);
  if(!fitted||hits.some((h,j)=>Math.abs(fitted[i+2*j+1].start-h.time)>.05)||
     fitted[stop+2*extra].start<=hits.at(-1).time+.05)return;
  return {text,words:fitted,checkBeforeUse:true,spokenRepeat:true};
 }
}
// A run of letters in an otherwise empty interval is evidence worth
// listening to, not a trustworthy transcript. Keep relative times only.
// Use the last word's acoustic release, not its ASR block's end.
function possibleOmission(cue,next,scores,origin,alphabet){
 if(!next||[cue,next].some(c=>c.language!=='en'||c.timing!=='aligned'||c.manual||c.recovered||
    c.loopAdjusted||c.repetitionDetected||c.spokenRepeat||!c.words?.length)||
    cue.chapterEnd||next.chapterStart||cue.beforeCut!=null)return;
 const tail=cue.words.at(-1),head=next.words[0];
 const from=tail.end+.04,to=Math.min(next.start,head.start)-.08;
 if(!Number.isFinite(from)||!Number.isFinite(to)||from<origin||to>origin+scores.length/1600||
    to-from<.52||to-from>4.8)return;
 const path=peaks(scores,origin,alphabet,from,to);
 const first=path.findIndex(p=>p.symbol!=='|');
 const last=path.findLastIndex(p=>p.symbol!=='|');
 if(first<0||path.at(-1).symbol!=='|'||path[last].time-path[first].time<.44||
    path[first].time<tail.end+.1||path[last].time>to-.04)return;
 const terms=path.slice(first).map(p=>p.symbol).join('').split('|').filter(Boolean);
 const letters=path.filter(p=>/[A-Z]/.test(p.symbol));
 if(terms.length<2||new Set(terms).size<2||terms.some(t=>t.length>16)||letters.length<9||
    new Set(letters.map(p=>p.symbol)).size<5||letters.filter(p=>p.confidence>=.8).length<letters.length*.6||
    letters.some((p,i)=>i&&p.time-letters[i-1].time>.38))return;
 // A badly timed neighbour may explain the extra peaks. Don't invite
 // inserting another copy of an already visible sentence.
 const lex=s=>s.toUpperCase().replace(/[^A-Z]/g,'');
 const heard=lex(terms.join(''));
 if([cue,next].some(c=>lex(c.text).includes(heard)))return;
 return {from:path[first].time-cue.start,to:Math.min(to,path[last].time+.18)-cue.start};
}
// Decoder confidence in the number of repeated syllables is unreliable.
// Read an independent, unconstrained path. Require a clear onset for
// each burst and at least one boundary or pause between them.
function bursts(token,scores,origin,alphabet,duration){
 if(!/^[a-z]{2,10}$/.test(token)||!Number.isFinite(duration)||duration<.5||duration>4.5)return;
 const symbols=peaks(scores,origin,alphabet,0,duration).filter(p=>p.symbol!=='|');
 const target=token.toUpperCase(),parts=[];
 for(let i=0;i<symbols.length;){
  const first=symbols[i],letters=symbols.slice(i,i+target.length);
  if(letters.map(p=>p.symbol).join('')!==target)return;
  i+=target.length;
  const last=letters.at(-1),prev=parts.at(-1);
  if(last.time-first.time>.55)return;
  if(!prev||first.time-prev.last>=.21){
   if(letters.some(l=>l.confidence<.62))return;
   parts.push({start:first.time,last:last.time});
  }else prev.last=last.time;
  if(/[AEIOUY]/.test(last.symbol))while(symbols[i]?.symbol===last.symbol&&
    symbols[i].time-parts.at(-1).last<=.23){
   parts.at(-1).last=symbols[i++].time;
  }
 }
 if(parts.length<2||parts[0].start>.5||duration-parts.at(-1).last>.5)return;
 return parts.map((p,i)=>({start:p.start,end:Math.min(duration,p.last+.12,parts[i+1]?.start??duration)}));
}
// A final syllable may outlast a timestamp rounded to the next utterance.
// Find its unconstrained boundary independently of the forced next word.
function lastSyllable(scores,origin,alphabet,word,cut,onset){
 const key=word.text.toUpperCase().replace(/[^A-Z]/g,'');
 if(key.length<4||onset-cut<.22||onset-cut>.46)return;
 const path=decoded(scores,origin,alphabet,word.start-.14,onset+.9);
 const i=path.findIndex(t=>Math.abs(t.start-word.start)<.08);
 if(i<0)return;
 const tail=path[i],next=path[i+1];
 if(!next?.cut||!tail.cut||tail.confidence<.62||!tail.key.startsWith(key.slice(0,4))||
    tail.key.length<key.length-2||tail.key.length>key.length+1||
    tail.end<cut+.035||tail.end>cut+.14||Math.abs(next.start-onset)>.045||next.start-tail.end<.15)return;
 return tail.end;
}
// A short answer can fit between correctly timed lines. Read the model's
// unprompted character sequence. No forced word, interpolation, or insertion
// across a batch or edit boundary. Some paths omit the space in "no way".
const responses=new Map(['No way!','Oh wow!','Oh my God!','What the hell?','Are you serious?','Oh no!','My bad.','I knew it!']
 .map(text=>[text.toUpperCase().replace(/[^A-Z]/g,''),text]));
function reaction(a,b,scores,origin,alphabet){
 if(!a||!b||[a,b].some(r=>r.language!=='en'||!['duration','aligned'].includes(r.timing)||r.manual||r.locked||
  r.translated||r.sensitive||r.private||r.privacyReview||r.blocked||r.recovered||r.repetitionDetected||
  r.loopAdjusted||r.locks?.captions||r.gapAfter||r.beforeCut!=null||r.speaker!=null||!r.words?.length||
  r.words.some(w=>w.estimated||w.manual||w.locked||w.sensitive||w.private||w.blocked||w.privacyReview))||
  a.chapterEnd||b.chapterStart||!/[.?!]["’”']?$/.test(a.text)||b.start-a.end<.32||b.start-a.end>2.6)return;
 const from=a.words.at(-1).end,to=Math.min(b.start,b.words[0].start)-.02;
 if(!Number.isFinite(from)||!Number.isFinite(to)||from<origin||to>origin+scores.length/1600||
    from>a.end+.001||a.end-from>.6||to-from>3.2)return;
 const path=peaks(scores,origin,alphabet,from,to);
 // Allow the end of the last word to finish, then demand two boundaries,
 // a complete response and no additional words or adjacent partials.
 const divide=path.findIndex(t=>t.symbol==='|'&&t.time>=a.end-.18);
 if(divide<0||path.at(-1)?.symbol!=='|'||path[divide].time>a.end+.25)return;
 const letters=path.slice(divide+1).filter(t=>t.symbol!=='|');
 if(!letters.length||letters.some(t=>!(t.confidence>=.8))||
    letters[0].time<a.end-.001||letters.at(-1).time>to-.04||letters.at(-1).time-letters[0].time<.17)return;
 const key=letters.map(t=>t.symbol).join(''),text=responses.get(key);
 const plain=s=>s.toUpperCase().replace(/[^A-Z]/g,'');
 if(!text||plain(a.text).endsWith(key)||plain(b.text).startsWith(key))return;
 let offset=0;
 const words=text.split(' ').map(text=>{
  const start=Math.max(a.end,letters[offset].time-.02);
  offset+=plain(text).length;
  const end=Math.min(letters[offset-1].time+.06,letters[offset]?letters[offset].time-.02:to);
  return {text,start,end};
 });
 if(words.some(w=>w.end-w.start<.04-1e-6))return;
 return {start:words[0].start,end:words.at(-1).end,text,words,timing:'aligned',language:'en',recovered:true};
}
module.exports={decoded,repeated,rapid,possibleOmission,bursts,lastSyllable,reaction};
