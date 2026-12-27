'use strict';
const framing=require('../public/framing');
const {validatedLayers}=require('./frame-layers');
const {untouched}=require('./analysis-recovery');
const faces=require('./faces');
const portrait=require('./embedded-portrait');

// The 1 Hz review pass is already in memory. Carry a pair of source-clock
// times through the checkpoint, never the source pixels or face tracks.
function nominate(candidate,samples,info,offset=0){
 if(!candidate?.narrative?.narrated||candidate.segments?.length||!Array.isArray(samples))return;
 const ratio=info.width*(info.sar??1)/info.height;
 if(!(ratio>=1.3&&ratio<=2.4&&info.fps>=20&&info.fps<=120))return;
 let from,through;
 for(let i=Math.max(0,Math.floor(candidate.start-offset));i<Math.min(candidate.end-offset,samples.length);i++){
  const b=samples[i]?.inset;
  if(!b||!(b.w*ratio>=.46&&b.w*ratio<=.82&&Math.abs(b.x+b.w/2-.5)<.025))continue;
  from??=offset+i;
  through=offset+i;
 }
 if(from!==undefined)return {from,through};
}

// A narrated wide shot keeps the entire story visible. Only confirmed
// empty gutters may be removed during an embedded phone recording. Never
// change a manually preserved screen, a screen task, or any existing edit.
function canArrange(clip,source){
 return !!(source?.file&&source.media&&!source.liveWindow&&clip?.narrative?.narrated&&clip.narrative.preserveScreen&&
  clip.layout==='blur'&&clip.preset==='viral-streamer'&&untouched(clip)&&
  clip.shared?.x===0&&clip.shared.w===1&&!clip.manual&&!clip.locks?.layout&&!clip.locks?.camera&&!clip.locks?.gameplay&&
  !clip.frameLayers&&!clip.stageTrack&&!clip.manualCrop&&!clip.trimFooter&&!clip.hostCamera&&!clip.camera&&!clip.tracking&&
  !clip.keepScreen&&!clip.preserveScreen&&!clip.layers?.length&&!clip.segments?.length&&!clip.cutaway&&
  !clip.sensitive&&!clip.privacyReview&&!clip.interruption&&!clip.fastLive&&
  (!clip.outputRatio||clip.outputRatio==='9:16')&&(!clip.outputFps||clip.outputFps===source.media.fps)&&
  clip.start>=0&&clip.end<=source.media.duration&&clip.end-clip.start>=1.25&&clip.end-clip.start<=120);
}

function arrange(clip,ratio,shots){
 if(!shots?.length||shots.length>framing.maxShots)return;
 const initial=framing.initialLayers(clip,ratio);
 const frame={layout:clip.layout,origin:clip.layout,...initial,initial,shots:[]};
 for(const {start,end,x,w} of shots){
  if(!(start>=(frame.shots.at(-1)?.end??clip.start)&&end<=clip.end&&end-start>=1.25-1e-6&&
       w*ratio>=.45&&w*ratio<=.9&&x>0&&Math.abs(x*2+w-1)<.00001))return;
  frame.shots.push({start,end,gameplay:framing.layer({...initial.gameplay,sx:x,sw:w})});
 }
 return validatedLayers(frame)??undefined;
}

async function propose(clip,source,hint,signal,track=faces.portraitSamples,detect=portrait.detect){
 signal?.throwIfAborted();
 if(!canArrange(clip,source)||!hint)return;
 const {from,through}=hint;
 if(!(from>=clip.start-1&&from<=through&&through<=clip.end+1))return;
 // Read only near a positive observation, keeping the 4 Hz grid aligned
 // to the start of this clip. Missing samples outside the band are unknown.
 const rate=4,total=Math.ceil((clip.end-clip.start)*rate-1e-6);
 const first=Math.max(0,Math.floor((from-clip.start-3)*rate));
 const stop=Math.min(total,Math.ceil((through+4-clip.start)*rate));
 if(stop<=first||stop-first>rate*60)return;
 const {file,media:info}=source;
 const start=clip.start+first/rate,end=Math.min(clip.start+stop/rate,clip.end);
 try{
  const area=await track(file,info,start,end,signal,true,rate);
  signal?.throwIfAborted();
  if(!Array.isArray(area)||!area.length||Math.abs(area.length-(stop-first))>1)return;
  const samples=new Array(total);
  area.forEach((s,i)=>{if(i+first<stop)samples[i+first]=s;});
  const shots=await detect({file,info,clip,samples,signal});
  signal?.throwIfAborted();
  return arrange(clip,info.width*(info.sar??1)/info.height,shots);
 }catch(e){
  signal?.throwIfAborted();
  if(e.code==='CLIPVERSE_STORAGE'||e.name==='AbortError')throw e;
  // A failed optional visual check must leave the entire source visible.
  return;
 }
}
module.exports={nominate,propose};
