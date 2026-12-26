'use strict';
// Reopen at most 900 ms of source before a machine-timed English story.
// An earlier aligned word is useful only if we can start in a real trough
// before it. If the evidence is weak, retain the original timing.
const rate=16000;
function readFrom(start,captions,candidate){
 const first=captions[0],margin=candidate?.narrative?.leadLimit;
 if(!Number.isFinite(margin)||margin<.18||candidate.segments?.length||first?.language!=='en'||
    first.timing!=='estimated'||first.chapterStart||captions.some(c=>c.manual)||
    first.end-start>14||Math.abs(first.start-start)>.21||
    !/^[^a-z]*[a-z]{3,}\b/i.test(first.text?.trim())||first.text.trim().split(/\s+/).length<3)return start;
 return Math.max(0,start-Math.min(margin,.9));
}
function beforeWord(samples,origin,onset){
 const power=t=>{
  const at=Math.round((t-origin)*rate);
  if(at<320||at+320>samples.length)return;
  let sum=0;
  for(let i=at-320;i<at+320;i++)sum+=samples[i]*samples[i];
  return Math.sqrt(sum/640);
 };
 const after=Math.max(power(onset+.02)||0,power(onset+.07)||0,power(onset+.11)||0);
 if(after<.01)return;
 for(let back=7;back<=18;back++){
  const t=onset-back/100;
  const level=power(t),lead=power(t-.02);
  if(Math.max(level,lead)<Math.min(.04,after/4))return Math.round(t*1000)/1000;
 }
}
async function clock({captions,start,origin,samples,signal,align=require('./alignment').align}){
 const audio=t=>samples.subarray(Math.max(0,Math.round((t-origin)*rate)));
 if(!(origin<start))return {rows:await align(captions,samples,start,signal),start,samples};
 const [first,...rest]=captions;
 const [wide,...aligned]=await align([{...first,start:origin,beforeCut:start,words:undefined},...rest],samples,origin,signal);
 signal?.throwIfAborted();
 const word=wide.timing==='aligned'&&wide.words?.[0];
 const next=word&&word.start<start+.04&&word.end>word.start&&word.end>start-.22&&
  wide.words.length===first.text.trim().split(/\s+/).length&&beforeWord(samples,origin,word.start);
 if(next>=origin&&next>0&&next<start-.025&&start-next<=.9&&wide.words.every((w,i)=>
   w.start>=(wide.words[i-1]?.end??next)&&w.end>w.start&&w.end<=first.end)){
  const line={...first,start:next,words:wide.words,timing:'aligned'};
  return {rows:[line,...aligned],samples:audio(next),start:next};
 }
 // An earlier word can refer to another speaker. Never carry the expanded
 // times into the unchanged edit, even when the first token was rejected.
 const original=audio(start);
 if(word&&wide.words.every(w=>w.start>=first.start&&w.end<=first.end))return {
  rows:[{...first,timing:'aligned',words:wide.words},...aligned],samples:original,start
 };
 const retry=await align([first],original,start,signal,true);
 return {rows:[retry[0],...aligned],samples:original,start};
}
function move(candidate,start){
 if(start===candidate.start)return candidate;
 const n=candidate.narrative;
 return {...candidate,start,narrative:{...n,openingWas:candidate.start,
  beats:n.beats.map((b,i)=>!i&&b.start>=candidate.start&&b.start<=candidate.start+.21?{...b,start}:b)}};
}
module.exports={readFrom,beforeWord,clock,move};
