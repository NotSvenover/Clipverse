'use strict';
// Process-local evidence only. Keep editable footage, selections, breaks, speaker
// labels and learning outside the cache. Restart recovery uses job.checkpoint.
const fs=require('node:fs/promises');
const {isDeepStrictEqual}=require('node:util');
const {serialize,deserialize}=require('node:v8');
const {createHash}=require('node:crypto');
const FRAME=64*36;
function store(budget=48*1024*1024){
 const items=new Map();
 let used=0;
 function remove(key){
  used-=items.get(key).size;
  items.delete(key);
 }
 return {
  get(key){
   const item=items.get(key);
   if(!item)return;
   items.delete(key);
   items.set(key,item);
   // Typed arrays can share their deserializer's input. Copy that input
   // so edits to a returned frame or score never mutate the cached value.
   return deserialize(Buffer.from(item.bytes));
  },
  put(key,value){
   const bytes=serialize(value);
   const size=bytes.length+2*key.length+128;
   if(items.has(key))remove(key);
   if(size>budget)return;
   while(used+size>budget)remove(items.keys().next().value);
   items.set(key,{size,bytes});
   used+=size;
  }
 };
}
const visuals=store(),speech=store(12*1024*1024);

async function stamp(file){
 const info=await fs.stat(file,{bigint:true});
 return [info.dev,info.ino,info.size,info.mtimeNs,info.ctimeNs].join(':');
}
async function open(source,{stride,span,faces,faceModel,language,threads,wordTiming,voiceRepair=false}){
 if(source.liveWindow||source.temporary||!source.file||!(source.media.duration>0))return;
 const {duration,width,height,sar,streams}=source.media;
 const id=JSON.stringify([source.id,source.file,source.sha256,await stamp(source.file),
  duration,width,height,sar,streams?.version,streams?.video,streams?.audio,stride,threads]);
 let model;
 if(faces&&faceModel){
  try{model=await stamp(faceModel)}catch{return}
 }
 const visualKey=id+':'+JSON.stringify([faces,faceModel,model]);
 // A first run can discover that this installed model supports segment
 // timestamps only. Store against the actual mode after that discovery.
 // Short uploads are one identical speech window even when a different
 // target duration was requested. Longer recordings keep their cut context.
 const speechKey=()=>id+':'+Math.min(span,duration)+':'+language+':'+(typeof wordTiming==='function'?wordTiming():wordTiming)+':'+(voiceRepair?'ctc-gaps-v2':'base');
 return {
  visual:(offset,length,decode,signal)=>visual(visuals,{key:visualKey,stride,offset,length,faces},decode,signal),
  speech:(offset,samples,decode,signal)=>transcript(speech,{key:speechKey(),keyAfter:speechKey,stride,offset},samples,decode,signal)
 };
}

function complete(value,faces){
 return value?.length>0&&Buffer.isBuffer(value.frames)&&value.frames.length===Math.round(value.length)*FRAME&&
  (!faces||Array.isArray(value.samples)&&value.samples.length===value.frames.length/FRAME&&
   value.samples.every(sample=>Array.isArray(sample?.faces)&&sample.faces.every(face=>face&&typeof face==='object')));
}
function atRest(sample){
 return {...sample,motion:Array(16).fill(0),faces:sample.faces.map(({lipMotion,mouthChange,...face})=>face)};
}

// Changing the target duration changes the analysis span, but the samples
// still sit on the same one-second grid. Join only complete, overlapping
// windows. Keep the earlier motion at the join (a new read starts at rest).
function resize(cache,{key,stride,offset,length,faces},first){
 if(!Number.isInteger(offset)||!Number.isInteger(stride)||stride<=0||Math.round(length)<1)return;
 let {frames,samples}=first,end=first.length;
 for(let at=stride;end<length-1e-8;at+=stride){
  const next=cache.get(key+':'+(offset+at));
  if(!complete(next,faces)||at+next.length<=end)return;
  const shared=frames.length/FRAME-at;
  if(shared<1||!frames.subarray(at*FRAME).equals(next.frames.subarray(0,shared*FRAME)))return;
  if(faces){
   if(!isDeepStrictEqual(atRest(samples[at]),next.samples[0])||
    !isDeepStrictEqual(samples.slice(at+1),next.samples.slice(1,shared)))return;
   samples=samples.concat(next.samples.slice(shared));
  }
  frames=Buffer.concat([frames,next.frames.subarray(shared*FRAME)]);
  end=at+next.length;
 }
 // A fractional cut may round differently at EOF. Only take that exact end.
 if(!Number.isInteger(length)&&Math.abs(length-end)>1e-8)return;
 const count=Math.round(length);
 if(frames.length<count*FRAME)return;
 return {frames:frames.subarray(0,count*FRAME),samples:faces?samples.slice(0,count):[],length,reused:length};
}

async function visual(cache,request,decode,signal){
 const {key,stride,offset,length,faces}=request;
 signal?.throwIfAborted();
 const id=key+':'+offset;
 const hit=cache.get(id);
 if(complete(hit,faces)){
  if(hit.length===length)return {...hit,reused:length};
  const resized=resize(cache,request,hit);
  if(resized)return resized;
 }
 // Incomplete or disagreeing overlapping reads require a fresh window.
 const prior=!hit&&offset>=stride&&cache.get(key+':'+(offset-stride));
 // Re-read a shared second to calculate motion into the new material and
 // verify the seek. Fractional final frames must never shift the sample grid.
 const cut=complete(prior,faces)?Math.max(0,Math.floor(prior.length)-stride-1):0;
 let result;
 if(cut>0&&cut<length){
  const tail=await decode(offset+cut,length-cut);
  signal?.throwIfAborted();
  const join=(stride+cut)*FRAME;
  if(tail.frames.subarray(0,FRAME).equals(prior.frames.subarray(join,join+FRAME))&&
     (!faces||tail.samples.length===tail.frames.length/FRAME)&&
     tail.frames.length===Math.round(length-cut)*FRAME){
   const samples=faces?[...prior.samples.slice(stride,stride+cut+1),...tail.samples.slice(1)]:[];
   // Match a fresh window where the first image has no predecessor.
   if(faces)samples[0]=atRest(samples[0]);
   result={frames:Buffer.concat([prior.frames.subarray(stride*FRAME,join),tail.frames]),samples,reused:cut};
  }
 }
 if(!result)result={...await decode(offset,length),reused:0};
 signal?.throwIfAborted();
 if(result.frames.length===Math.round(length)*FRAME&&(!faces||result.samples.length===result.frames.length/FRAME)){
  cache.put(id,{frames:result.frames,samples:result.samples,length});
 }
 return result;
}
const RATE=16000;
function move(cue,delta){
 const shift=part=>({...part,start:Math.max(0,part.start+delta),end:part.end+delta});
 const result=shift(cue);
 if(cue.words){
  result.words=cue.words.map(shift).filter(w=>w.end>0);
  if(cue.start+delta<0&&result.words.length)result.text=result.words.map(w=>w.text).join(' ').trim();
 }
 return result;
}
async function transcript(cache,{key,keyAfter,stride,offset},samples,decode,signal){
 signal?.throwIfAborted();
 const ready=(result,reused)=>({...result,reused,
  completeUntil:result.last>stride*RATE?result.last/RATE:Infinity});
 const id=key+':'+offset;
 const hit=cache.get(id);
 if(hit&&hit.count===samples.length)return ready(hit,samples.length/RATE);
 const prior=offset>=stride&&cache.get(key+':'+(offset-stride));
 // Only use completed Whisper windows. Decode the final window again with
 // new context so a sentence crossing the old end can finish naturally.
 const cut=prior&&prior.last>stride*RATE&&prior.last-stride*RATE<samples.length?prior.last-stride*RATE:0;
 const kept=cut?prior.segments.filter(c=>c.end>stride&&c.end<=prior.last/RATE+1e-6).map(c=>move(c,-stride)):[];
 const warnings=cut?prior.warnings.slice():[];
 const starts=[];
 const fresh=await decode(samples.subarray(cut),warnings,start=>{starts.push(start)},cut/RATE);
 signal?.throwIfAborted();
 // A recovered word can straddle the last decoder cut. Replaying only
 // its second half would discard the entire cue in the next block.
 let boundary=starts.pop();
 while(boundary&&fresh.some(c=>c.timing==='duration'&&c.start<boundary/RATE-1e-6&&c.end>boundary/RATE+1e-6)){
  boundary=starts.pop();
 }
 const last=boundary===undefined?0:cut+boundary;
 const segments=cut?[...kept,...fresh.map(c=>move(c,cut/RATE))]:fresh;
 const result={segments,warnings:[...new Set(warnings)],last,count:samples.length};
 // A failed retry deserves another attempt on a future analysis.
 const finalKey=keyAfter?.()??key;
 if(!warnings.some(w=>w.includes('tweede decodeerpoging')||w===require('./parakeet').fallbackNote)){
  if(key===finalKey)cache.put(id,result);
  else if(!cut&&!segments.some(c=>c.timing==='aligned'||c.words?.length&&c.timing!=='estimated'))
   cache.put(finalKey+':'+offset,result);
 }
 return ready(result,cut/RATE);
}
// One bounded store per model session. Only the exact input view counts.
// Keep raw results, never PCM, editorial choices or predictor state.
function inferenceCache(budget,accept=()=>true){
 const saved=store(budget);
 return async(input,infer,signal,scope='')=>{
  signal?.throwIfAborted();
  const key=scope+createHash('sha256').update(input).digest('base64');
  const hit=saved.get(key);
  if(hit!==undefined)return hit;
  const result=await infer();
  signal?.throwIfAborted();
  if(accept(result,input))saved.put(key,result);
  return result;
 };
}
function wordEvidence(infer,budget=4*1024*1024){
 const read=inferenceCache(budget,(scores,audio)=>{
  // Wav2Vec2 uses a 400-sample receptive field with stride 320 and 32 tokens.
  const steps=Math.floor((audio.length-400)/320)+1;
  return scores instanceof Float32Array&&steps>0&&scores.length===steps*32&&scores.every(Number.isFinite);
 });
 return (audio,signal)=>read(audio,()=>infer(audio),signal);
}
function framingEvidence(budget=4*1024*1024){
 const saved=store(budget);
 return async(file,{start,end,width,height,fps},signal)=>{
  signal?.throwIfAborted();
  const count=Math.round((end-start)*fps);
  if(!file||fps!==4||!Number.isSafeInteger(count)||count<=0||count>500)return;
  const before=await stamp(file).catch(()=>null);
  signal?.throwIfAborted();
  if(!before)return;
  const key=JSON.stringify([file,before,start,end,width,height,fps]);
  const hit=saved.get(key);
  if(hit)return {samples:hit};
  return {async save(samples){
   if(samples.length!==count||!samples.every(s=>Array.isArray(s?.faces)&&s.motion?.length===16&&
    s.motion.every(Number.isFinite)&&s.faces.every(f=>[f?.x,f?.y,f?.w,f?.h,f?.score].every(Number.isFinite))))return;
   const after=await stamp(file).catch(()=>null);
   signal?.throwIfAborted();
   if(after===before)saved.put(key,samples);
  }};
 };
}
// Raw boxes only. Face tracking annotates its private copy with mouth
// motion relative to the preceding frame in this particular window.
function faceEvidence(budget=512*1024){
 const read=inferenceCache(budget);
 return (frame,width,height,infer,signal)=>read(frame,infer,signal,width+':'+height+':');
}
module.exports={open,store,visual,transcript,inferenceCache,wordEvidence,framingEvidence,faceEvidence};
