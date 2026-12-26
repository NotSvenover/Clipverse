'use strict';
const path=require('node:path');
const {decodeSpeech,speechPass,assessTranscript,estimateWords,detectLanguage}=require('./speech');

// One bounded lane shared by the live channels. Release it before an expensive
// final render, which uses the regular queue and its own speech model.
function lane(){
 let tail=Promise.resolve(),pending=0;
 const run=async function(work){
  const before=tail;
  let wake;
  pending++;
  tail=new Promise(resolve=>{wake=resolve});
  await before;
  function release(){
   if(!wake)return;
   pending--;wake();wake=null;
  }
  try{return await work(release)}finally{release()}
 };
 run.busy=()=>pending>0;
 return run;
}

function shiftCue(cue,delta){
 const move=x=>({...x,start:x.start+delta,end:x.end+delta});
 return {...move(cue),...(cue.words?{words:cue.words.map(move)}:{})};
}
function rollingSpeech(){
 const cache=new Map();
 return {
  forget:id=>cache.delete(id),
  async read(window,samples,decode){
   const {monitorId,captureId,start,end}=window;
   if(!monitorId||!captureId)return decode(samples);
   const prior=cache.get(monitorId);
   const reuse=!window.catchUp&&prior&&prior.captureId===captureId&&prior.start<=start&&prior.end>=start&&prior.end<=end;
   // Re-decode the last phrase so that a sentence crossing the join can finish.
   const keep=reuse?prior.cues.filter(c=>c.start>=start&&c.end<=prior.end-2):[];
   const cut=reuse?Math.max(0,Math.max(keep.at(-1)?.end??start,Math.min(prior.end-4,prior.cues.find(c=>c.end>prior.end-2)?.start??prior.end))-start):0;
   const index=Math.min(samples.length,Math.round(cut*16000));
   const fresh=await decode(samples.subarray(index),index/16000);
   const cues=[...keep.map(c=>shiftCue(c,-start)),...fresh.map(c=>shiftCue(c,index/16000))];
   // A backfill is earlier footage. Don't evict the live edge and decode
   // its history twice when the next fresh window arrives.
   if(!window.catchUp)cache.set(monitorId,{captureId,start,end,cues:cues.map(c=>shiftCue(c,start))});
   return cues;
  }
 };
}
// Only cache the 1 Hz features, never the raw video. Leave one second for
// fresh decoding so the first new frame can measure motion across the join.
function rollingVisuals(){
 const cache=new Map();
 return {
  forget:id=>cache.delete(id),
  async read(window,length,decode){
   const {monitorId,captureId,start,end}=window;
   const prior=cache.get(monitorId);
   const shift=prior?Math.round(start-prior.start):0;
   const n=!window.catchUp&&prior&&captureId&&prior.captureId===captureId&&shift>=0&&end>prior.end?
    Math.max(0,Math.min(prior.samples.length-shift,prior.frames.length/2304-shift,Math.floor(prior.end-start+.01))):0;
   const cut=Math.max(0,n-1);
   const {frames,samples}=await decode(cut,length-cut);
   const result=cut?{
    samples:[...prior.samples.slice(shift,shift+n),...samples.slice(1)],
    frames:Buffer.concat([prior.frames.subarray(shift*2304,(shift+cut)*2304),frames])
   }:{frames,samples};
   if(!window.catchUp&&monitorId&&captureId&&samples.length)cache.set(monitorId,{captureId,start,end,...result});
   return result;
  }
 };
}
async function loadModel(size,threads){
 const {pipeline,env}=await import('@huggingface/transformers');
 env.cacheDir=path.resolve(__dirname,'../data/models');
 return pipeline('automatic-speech-recognition','onnx-community/whisper-'+size,{
  device:'cpu',dtype:'q8',local_files_only:true,session_options:{intraOpNumThreads:threads}
 });
}
// A session's thread count is fixed at creation. Finish its current decode
// before changing the limit, including when a user leaves gaming mode.
function speechSession(load=loadModel){
 const run=lane();
 let model,limit;
 return (threads,signal,decode)=>run(async()=>{
  signal?.throwIfAborted();
  const requested=Math.min(3,threads);
  if(!model||limit!==requested){
   const previous=model;
   model=undefined;
   await previous?.dispose();
   signal?.throwIfAborted();
   try{model=await load('tiny',requested)}
   catch{
    signal?.throwIfAborted();
    model=await load('small',requested);
   }
   limit=requested;
  }
  signal?.throwIfAborted();
  return decode(model);
 });
}
const withSpeech=speechSession();
function scan(samples,language,threads,signal,onWindow){
 return withSpeech(threads,signal,model=>scanWindow(model,samples,language,signal,onWindow));
}
function scanWindow(model,samples,language,signal,onWindow){
 return decodeSpeech(samples,language,{signal,onWindow,retryLowConfidence:false,
  detect:audio=>detectLanguage(model,audio),
  async decode(audio,detected){
   const out=await speechPass(model,audio,{language:detected,task:'transcribe',return_timestamps:true,num_beams:1,no_repeat_ngram_size:3,max_new_tokens:135},signal);
   const pass=assessTranscript(out.chunks||[],audio,false);
   for(const cue of pass.segments){
    const words=estimateWords(cue,audio);
    if(words)Object.assign(cue,{words,timing:'estimated'});
   }
   return pass;
  }
 });
}
module.exports={lane,rollingSpeech,rollingVisuals,speechSession,scan};
