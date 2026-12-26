'use strict';
// A long pause and an incomplete transcript need different treatment.
// Only revisit voiced spans confirmed by the existing sound classifier.
// Times are relative to the input supplied to the decoder, even on cache hits.
const {recover,scan}=require('./narrative');
const {detect}=require('./interest');
const rate=16000;
function locate(captions,duration,frames,{offset=0,live=false}={}){
 if(!frames?.length||duration<4)return [];
 const busy=captions.filter(c=>Number.isFinite(c.start)&&Number.isFinite(c.end)&&c.end>c.start)
  .sort((a,b)=>a.start-b.start);
 const holes=[];
 let edge=0;
 for(const cue of [...busy,{start:duration,end:duration}]){
  if(cue.start-edge>=3.2)holes.push({start:edge,end:Math.min(duration,cue.start)});
  edge=Math.max(edge,cue.end);
 }
 const groups=[];
 let i=0;
 for(const gap of holes){
  let group;
  for(;i<frames.length;i++){
   const frame=frames[i],t=frame.time-offset;
   if(t>gap.end-.25)break;
   if(t<gap.start+.25||!Number.isFinite(t)||!(frame.score>=.6))continue;
   if(!group||t-group.last>1.05||t-group.first>12){
    group={gap,first:t,last:t,hits:1};
    groups.push(group);
   }else if(t>group.last+.1){group.last=t;group.hits++}
  }
 }
 const picks=[];
 // At most two local passes. Keep the low latency lane particularly short.
 let left=live?Math.min(6,duration*.18):Math.min(24,Math.max(6,duration*.16));
 const eligible=groups.filter(g=>g.hits>=6&&g.last-g.first>=2.3);
 if(!eligible.length)return [];
 // Prioritize a lost answer or an unfinished reaction. A noisy video can
 // contain many voices in the background. Do not retry every voiced pause.
 const drafts=[...scan(busy,duration),...detect(busy,duration)];
 for(const g of eligible){
  g.around=drafts.some(p=>g.last>=p.start&&g.first<=p.end+3);
  g.exchange=busy.some(c=>!c.manual&&c.end<=g.first&&g.first-c.end<4&&
   /[?!]["'’”]?$|\b(?:i bet|guess which|look at|watch this|you said|that.s not|can you|no way|what the|ik dacht|kijk dan)\b/i.test(c.text));
 }
 const candidates=eligible.filter(g=>g.around||g.exchange||!live&&g.hits>=16&&!busy.length)
  .sort((a,b)=>Number(b.around)-Number(a.around)||(live?b.last-a.last:b.hits-a.hits||a.first-b.first));
 for(const {gap,first,last} of candidates){
  const start=Math.max(gap.start,first-.48),end=Math.min(gap.end,last+.48);
  if(end-start>left+.001||end-start<3||picks.some(p=>p.start<end&&p.end>start))continue;
  picks.push({kind:'audio',start,end});left-=end-start;
  if(live||picks.length>=2)break;
 }
 return picks.sort((a,b)=>a.start-b.start);
}

// Timing completeness from the decoder is not independent evidence that the
// words occurred. Ask a separate acoustic model about each proposed phrase.
// The installed CTC model is English-only. Unsupported gaps stay open.
async function corroborate(cues,audio,signal,align=require('./alignment').align){
 signal?.throwIfAborted();
 const pending=[];
 for(const c of cues){
  if(c.language!=='en'||c.manual||c.repetitionDetected||c.loopAdjusted||
     !Number.isFinite(c.quality)||c.quality<.5||typeof c.text!=='string'||
     !(c.start>=0&&c.end>c.start&&c.end<=audio.length/rate+.002))continue;
  const words=c.text.toLowerCase().match(/[\p{L}\p{N}]+/gu)||[];
  if(words.length<2||words.length/(c.end-c.start)>8||words.length>=7&&new Set(words).size<=2)continue;
  pending.push({...c,timing:'estimated',words:undefined});
 }
 if(!pending.length)return [];
 const verified=await align(pending,audio,0,signal,true);
 signal?.throwIfAborted();
 return verified.filter((c,i)=>{
  const proposed=pending[i];
  if(!proposed||c.timing!=='aligned'||c.text!==proposed.text||!c.words?.length||
     c.words.length!==c.text.trim().split(/\s+/).length)return false;
  return c.words.every((w,j)=>w.start>=(c.words[j-1]?.end??c.start)&&w.end>w.start&&w.end<=c.end);
 });
}
async function restore({samples,captions,frames,offset=0,live=false,decode,signal,align}){
 const duration=samples.length/rate;
 const gaps=locate(captions,duration,frames,{live,offset});
 const base={captions,tried:0,inserted:0,seconds:0};
 if(!gaps.length)return base;
 let seconds=0;
 const attempt=await recover(captions,{start:0,end:duration,narrative:{gaps}},async(start,end)=>{
  signal?.throwIfAborted();
  seconds+=end-start;
  const audio=samples.subarray(Math.round(start*rate),Math.round(end*rate));
  const decoded=await decode(audio);
  signal?.throwIfAborted();
  const heard=decoded.filter(c=>frames.some(f=>f.score>=.6&&f.time-offset>=start+c.start-.25&&f.time-offset<=start+c.end+.25));
  return corroborate(heard,audio,signal,align);
 });
 // A new task or interruption was heard. Do not join content across it.
 if(attempt.interrupted)return {...base,tried:attempt.tried,seconds,interrupted:true,interruption:attempt.interruption};
 return {...attempt,seconds};
}
// Attach the boundary to its neighbours so rolling and cached decodes carry
// it on the correct clock. Never insert a fictitious word into a transcript.
function markRestart({captions,interruption}){
 if(!interruption)return captions;
 const before=captions.findLast(c=>c.end<=interruption.start);
 const after=captions.find(c=>c.start>=interruption.end);
 return captions.map(c=>c===before?{...c,chapterEnd:true}:c===after?{...c,chapterStart:true}:c);
}
module.exports={locate,restore,corroborate,markRestart};
