'use strict';
// Optional evidence for a reviewer. No output of this module is a copy decision.
const round=n=>Math.round(n*1000)/1000;
const pixels=64*48,liveRate=4,archiveRate=12,hz=25;
const ratio=archiveRate/liveRate;
const interval=(start,duration)=>({start:round(start),end:round(start+duration)});

function conflictFor(spans,{reference,source}){
 const c=spans.length===1&&spans[0].conflict;
 if(!c||!source||c.first?.kind!=='sound'||c.other?.kind!=='image'||
    !Number.isFinite(c.at)||c.at<0||c.at>=reference.duration||
    ![c.first,c.other].every(p=>Number.isFinite(p.at)&&p.at>=source.start-.001&&p.at<source.start+source.duration))return null;
 // The matcher records window starts in the archive file and a window centre
 // in the reference. Their separation is not a measured A/V synchronization error.
 const point=({kind,at})=>({kind,at});
 return {at:c.at,liveAt:round(reference.start+c.at),first:point(c.first),other:point(c.other),
  gap:round(Math.abs(c.first.at-c.other.at))};
}

// Inspect the whole original search interval so a replay far from the
// predicted clock can defeat a seemingly unique local peak. As in remake-match,
// distinguish independent peaks from adjacent samples of the same event.
function peak(scores,base,rate){
 let best=-1,second=-1;
 for(let i=0;i<scores.length;i++)if(Number.isFinite(scores[i])&&(best<0||scores[i]>scores[best]))best=i;
 if(best<0)return null;
 for(let i=0;i<scores.length;i++)if(Math.abs(i-best)>=.4*rate&&Number.isFinite(scores[i])&&
    (second<0||scores[i]>scores[second]))second=i;
 const runnerUp=second<0?null:scores[second];
 return {index:best,offset:base+best/rate,similarity:scores[best],runnerUp,step:1/rate};
}

// Recheck the same 1.6 s sound window as the initial matcher. A loud but
// constant signal and an almost silent signal are both uninformative.
function soundPeak(a,b,at){
 const n=40,first=Math.round((at-.8)*hz),scores=[];
 if(first<0||first+n>a.levels.length)return null;
 const ref=a.levels.slice(first,first+n);
 let mean=0,variance=0,change=0;
 for(const x of ref)mean+=x/n;
 for(let j=0;j<n;j++){
  variance+=(ref[j]-mean)**2;
  if(j)change+=Math.abs(ref[j]-ref[j-1]);
 }
 if(mean<3||variance<n*.04||change<n*.04)return null;
 for(let i=0;i+n<=b.levels.length;i++){
  let sum=0,square=0,dot=0;
  for(let j=0;j<n;j++){
   const y=b.levels[i+j];
   sum+=y;square+=y*y;dot+=(ref[j]-mean)*y;
  }
  const v=square-sum*sum/n;
  if(sum>=3*n&&v>=n*.04)scores[i]=dot/Math.sqrt(variance*v);
 }
 return peak(scores,b.start-a.start-first/hz,hz);
}

function pictureSimilarity(a,b,first,second){
 let x=0,y=0,xx=0,yy=0,xy=0;
 for(let i=0;i<pixels;i++){
  const u=a[first*pixels+i],v=b[second*pixels+i];
  x+=u;y+=v;xx+=u*u;yy+=v*v;xy+=u*v;
 }
 const va=xx-x*x/pixels,vb=yy-y*y/pixels;
 if(va<36*pixels||vb<36*pixels)return -1;
 return (xy-x*y/pixels)/Math.sqrt(va*vb);
}

// The whole-scene matcher compacts both pictures to 4 fps. Keep the 12 fps
// archive grid here. Compare eight consecutive changes around the disputed
// frame. Stationary overlays or a similar background cannot supply motion.
async function imagePeak(a,b,at,signal){
 const count=9,frame=Math.floor(at*liveRate),scores=[];
 const frames=Math.floor(a.spatial.length/pixels),end=Math.floor(b.spatial.length/pixels);
 const first=Math.max(0,Math.min(frame-4,frames-count));
 if(frames<count||frame<first+2||frame>first+count-3)return null;
 const length=(count-1)*pixels;
 const changes=new Int16Array(length);
 let variance=0,movement=0;
 for(let i=0;i<length;i++){
  const j=first*pixels+i,d=a.spatial[j+pixels]-a.spatial[j];
  changes[i]=d;variance+=d*d;movement+=Math.abs(d);
 }
 if(movement<3*length)return null;
 for(let i=0;i+(count-1)*ratio<end;i++){
  if(i%32===0){
   await new Promise(resolve=>setImmediate(resolve));
   signal.throwIfAborted();
  }
  let dot=0,square=0,change=0;
  for(let f=0;f<count-1;f++){
   const p=(i+f*ratio)*pixels,q=p+ratio*pixels;
   for(let j=0;j<pixels;j++){
    const d=b.spatial[q+j]-b.spatial[p+j];
    dot+=d*changes[f*pixels+j];square+=d*d;change+=Math.abs(d);
   }
  }
  if(change>=3*length)scores[i]=dot/Math.sqrt(variance*square);
 }
 // Compare centres of the live and archive sample intervals.
 const base=b.start-a.start+(0.5/archiveRate)-(first+.5)/liveRate;
 const hit=peak(scores,base,archiveRate);
 if(hit)hit.pictureSimilarity=pictureSimilarity(a.spatial,b.spatial,frame,hit.index+(frame-first)*ratio);
 return hit;
}

function describe({offset,similarity,runnerUp,step,pictureSimilarity}){
 return {offset:round(offset),similarity:round(similarity),runnerUp:runnerUp==null?null:round(runnerUp),
  step,...(pictureSimilarity==null?{}:{pictureSimilarity:round(pictureSimilarity)})};
}

async function diagnose(a,b,spans,match,timing,radar,conflict,signal){
 const inconclusive=reason=>({status:'inconclusive',reason});
 const {reference,source}=timing,span=spans[0],choice=span?.choices[0];
 if(!match.eligible||spans.length!==1||span.boundaryReview||span.start!==0||
    Math.abs(span.end-reference.duration)>.001||Math.abs(choice.end-choice.start-reference.duration)>.001||
    choice.start<source.start||choice.end>source.start+source.duration||
    radar.origin<0||!Number.isFinite(radar.mediaEnd)||radar.origin+choice.end>radar.mediaEnd+.001||
    radar.muted?.some(m=>m.start<radar.origin+choice.end&&m.end>radar.origin+choice.start))
  return inconclusive('coverage');
 const evidence=[];
 for(const kind of ['image','sound','dialogue']){
  const item=choice.evidence.find(e=>e.kind===kind);
  if(!Number.isInteger(item?.count)||item.count<1||!Number.isFinite(item.similarity)||
     item.similarity<0||item.similarity>1)return inconclusive('evidence');
  evidence.push({kind,count:item.count,similarity:item.similarity});
 }
 if(a.spatialRate!==liveRate||b.spatialRate!==archiveRate||!a.spatial?.length||!b.spatial?.length||
    !a.levels?.length||!b.levels?.length)return inconclusive('samples');
 const sound=soundPeak(a,b,conflict.at);
 if(!sound||sound.similarity<.84)return inconclusive('sound');
 const image=await imagePeak(a,b,conflict.at,signal);
 if(!image||image.similarity<.84||image.pictureSimilarity<.962)return inconclusive('image');
 // These are correlation checks, not calibrated probabilities. Keep the same
 // competing-peak margin and clock tolerance as the original matching path.
 if([sound,image].some(p=>p.runnerUp!=null&&p.similarity-p.runnerUp<=.06))return inconclusive('ambiguous');
 const offset=match.offset,originalSound=conflict.first.at+.8-reference.start-conflict.at;
 const offsets=[offset,sound.offset,image.offset,originalSound];
 if(Math.max(...offsets)-Math.min(...offsets)>.15)return inconclusive('disagreement');
 const liveAt=reference.start+conflict.at,sourceAt=liveAt+offset;
 return {status:'review',liveAt:round(liveAt),sourceAt:round(sourceAt),archiveAt:round(radar.origin+sourceAt),
  offset:round(offset),residual:round(offset-timing.expected),evidence,
  local:{image:describe(image),sound:describe(sound)},
  bounds:{live:interval(reference.start,reference.duration),source:interval(choice.start,reference.duration),
   archive:interval(radar.origin+choice.start,reference.duration)}};
}
module.exports={conflictFor,diagnose};
