'use strict';
// Process-local evidence only. Keep editable footage, selections, breaks, speaker
// labels and learning outside the cache. Restart recovery uses job.checkpoint.
const fs=require('node:fs/promises');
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
   return {...JSON.parse(item.json),frames:item.frames&&Buffer.from(item.frames)};
  },
  put(key,{frames,...features}){
   const json=JSON.stringify(features);
   const size=(frames?.length||0)+2*(key.length+json.length)+128;
   if(items.has(key))remove(key);
   if(size>budget)return;
   while(used+size>budget)remove(items.keys().next().value);
   items.set(key,{size,json,frames:frames&&Buffer.from(frames)});
   used+=size;
  }
 };
}
const visuals=store(),speech=store(12*1024*1024);

async function open(source,{stride,span,faces,language,threads,wordTiming,voiceRepair=false}){
 if(source.liveWindow||source.temporary||!source.file||!(source.media.duration>0))return;
 const info=await fs.stat(source.file);
 const id=JSON.stringify([source.id,source.file,source.sha256,info.size,info.mtimeMs,info.ctimeMs,
  source.media.duration,source.media.width,source.media.height,source.media.sar,stride,span,threads]);
 // A first run can discover that this installed model supports segment
 // timestamps only. Store against the actual mode after that discovery.
 const speechKey=()=>id+':'+language+':'+(typeof wordTiming==='function'?wordTiming():wordTiming)+':'+(voiceRepair?'ctc-gaps-v2':'base');
 return {
  visual:(offset,length,decode,signal)=>visual(visuals,{key:id+':'+faces,stride,offset,length,faces},decode,signal),
  speech:(offset,samples,decode,signal)=>transcript(speech,{key:speechKey(),keyAfter:speechKey,stride,offset},samples,decode,signal)
 };
}

async function visual(cache,{key,stride,offset,length,faces},decode,signal){
 signal?.throwIfAborted();
 const id=key+':'+offset;
 const hit=cache.get(id);
 if(hit&&hit.length===length)return {...hit,reused:length};
 const prior=offset>=stride&&cache.get(key+':'+(offset-stride));
 // Re-read a shared second to calculate motion into the new material and
 // verify the seek. Fractional final frames must never shift the sample grid.
 const cut=prior?Math.max(0,Math.floor(prior.length)-stride-1):0;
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
   if(faces){
    samples[0].motion=Array(16).fill(0);
    for(const face of samples[0].faces){delete face.lipMotion;delete face.mouthChange}
   }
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
module.exports={open,store,visual,transcript};
