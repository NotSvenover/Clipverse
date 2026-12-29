'use strict';
const {timedWords}=require('./short-captions');
const clean=s=>s.toUpperCase().replace(/[^A-Z ']/g,'').trim();
const guard=q=>q.manual||q.locked||q.sensitive||q.privacyReview||q.blocked||q.locks?.captions||
 q.translated||q.chapterStart||q.chapterEnd||q.loopAdjusted||q.repetitionDetected||q.spokenRepeat||
 q.laugh||q.gapAfter||q.cutSound||q.beforeCut!=null||q.sourceSpelling||q.estimated;
function pair(a,b){
 if(!b||a.speaker!==b.speaker||[a,b].some(q=>guard(q)||q.timing!=='duration'||q.language!=='en'||
   !timedWords(q)||q.words.some(guard)||!(q.quality>=.8))||
   a.end>b.start+.001||b.start-a.end>.16||b.end-a.start>5)return;
 if(!/^[a-zA-Z ]+$/.test(a.text)||!b.text.endsWith('?')||a.words.length<3||a.words.length>6||
   b.words.length<a.words.length+2||!clean(b.text).startsWith(clean(a.text)+' ')||
   !/^(?:IS|ARE|CAN|DO|DID|WHAT|WHERE|WHY|HOW|WHO|WHEN|DOES) /.test(clean(a.text))||
   /\b(?:NO|NEVER|NOT|NONE|DIDN'T|DON'T)\b/.test(clean(b.text))||
   a.words.some(w=>w.checkText)||!b.words.slice(0,a.words.length).some(w=>w.checkText)||
   b.words.slice(a.words.length).some(w=>w.checkText))return;
 return {...b,start:a.start,timing:'estimated',words:undefined};
}
// Native recognition may put one question in two consecutive cues. A forced
// alignment alone is insufficient: require an independent greedy CTC path that
// starts with exactly one such phrase and no earlier decoded syllables.
function supported(scores,origin,alphabet,probe,a){
 if(!scores?.length||!alphabet||!Number.isFinite(origin))return false;
 let heard='',prior;
 for(let i=0;i*32<scores.length;i++){
  const t=origin+i/50;
  if(t<probe.start||t>probe.end)continue;
  const row=scores.subarray(i*32,i*32+32),id=row.indexOf(Math.max(...row));
  if(id!==prior&&id>=4)heard+=alphabet[id];
  prior=id;
 }
 const words=heard.split('|').filter(Boolean),lead=clean(a.text).split(' ');
 return words.length>=lead.length+2&&lead.every((w,i)=>w===words[i])&&
  !words.slice(lead.length).some(w=>lead.includes(w));
}
async function recover(cues,samples,offset,signal,align=require('./alignment').align){
 for(let i=0;i<cues.length-1;i++){
  const a=cues[i],b=cues[i+1],probe=pair(a,b);
  if(!probe)continue;
  let corrected;
  try{await align([probe],samples,offset,signal,true,(_,words,scores,origin,alphabet)=>{
   if(!timedWords({...probe,words})||words.length!==b.words.length||words[0].start>=b.start||
     words[0].start<=a.words[0].start+.15||Math.abs(words.at(-1).start-b.words.at(-1).start)>.32||
     !supported(scores,origin,alphabet,probe,a))return;
   corrected={...b,start:words[0].start,timing:'aligned',words,questionAligned:true};
  });}catch(error){
   signal?.throwIfAborted();
   if(error.code==='CLIPVERSE_STORAGE'||error.name==='AbortError')throw error;
   return cues;
  }
  signal?.throwIfAborted();
  // One bounded retry per selected call. No video or audio is removed.
  if(corrected)return [...cues.slice(0,i),corrected,...cues.slice(i+2)];
  break;
 }
 return cues;
}
module.exports={recover};
