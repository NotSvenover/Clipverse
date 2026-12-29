'use strict';
(function(root,factory){
 const order=factory();
 if(typeof module==='object'&&module.exports)module.exports=order;
 else root.cvCut=order;
})(typeof window==='undefined'?null:window,()=>{
 // Segments are stored in playback order. start/end on a clip span its original
 // source range. We never "fix" a reorder by sorting the saved segment list.
 function bounds(parts){
  return {start:Math.min(...parts.map(p=>p.start)),end:Math.max(...parts.map(p=>p.end))};
 }
 // Keep the 30-second source handles useful on a reordered montage. Small
 // pauses belong on one ruler. A distant insert has its own source window.
 function contextBounds(parts,index){
  const sorted=[...parts].sort((a,b)=>a.start-b.start);
  const target=parts[index]??parts[0];
  let first=sorted[0],last=first,unused=0;
  for(const p of sorted.slice(1)){
   const gap=p.start-last.end;
   if(unused+gap>30){
    if(target.end<=last.end)break;
    first=p;unused=0;
   }else unused+=gap;
   last=p;
  }
  return {start:first.start,end:last.end};
 }
 // Only the stored automatic selection can grant extra edit time. It stays
 // with the project through trims and copies, never with an editable draft.
 // Budget both retained handles once, even after repeated extensions.
 function editLimit(clip){
  const selected=clip?.vodEditDuration;
  return Number.isFinite(selected)&&selected>=.04-1e-8&&Number.isSafeInteger(Math.ceil((selected+300)*48000))&&
   !clip.monitorId&&!clip.captureId&&!clip.liveWindow&&clip.liveStart==null?selected+300:180;
 }
 function validated(parts,start,end,clip,speed=1){
  const list=parts??[{start,end}];
  if(!Array.isArray(list)||!list.length||list.length>24||!Number.isFinite(start)||start<0||!Number.isFinite(end)||
     !Number.isSafeInteger(Math.ceil(end*48000))||!Number.isFinite(speed)||speed<.5||speed>2)return null;
  let length=0;
  for(const p of list){
   if(!p||!Number.isFinite(p.start)||!Number.isFinite(p.end)||p.start<start||p.end>end||p.end-p.start<.04-1e-8)return null;
   length+=p.end-p.start;
  }
  const clock=[...list].sort((a,b)=>a.start-b.start);
  if(clock.some((p,i)=>i&&p.start<clock[i-1].end)||clock[0].start!==start||clock.at(-1).end!==end||
     length>editLimit(clip)*Math.min(1,speed)+1e-8)return null;
  return list.map(({start,end})=>({start,end}));
 }
 // For requests, use the actual source record and saved clip, never values
 // from the request body to establish either bound.
 function editSegments(parts,start,end,clip,source,speed=1){
  const duration=source?.media?.duration;
  if(!Number.isFinite(duration)||duration<=0||!Number.isFinite(end)||end>duration||source.id!==clip?.sourceId)return null;
  // Radar excerpts and local imports need not have a provider kind. The
  // trusted marker, not a platform name, identifies an automatic selection.
  const offline=Number.isFinite(clip?.vodEditDuration)&&clip.vodEditDuration<=duration+1e-8&&
   !source.liveWindow&&!source.temporary&&
   !['live','upcoming','processing'].includes(source.liveStatus)&&
   (source.kind!=='stream'||source.liveStatus==='replay');
  return validated(parts,start,end,offline?clip:null,speed);
 }
 function adjacent(parts,index,duration){
  const p=parts[index];let left=0,right=duration;
  for(const part of parts){
   if(part.end<=p.start)left=Math.max(left,part.end);
   if(part.start>=p.end)right=Math.min(right,part.start);
  }
  return {left,right};
 }
 function offset(parts,index){
  let span=0;
  for(let i=0;i<index;i++)span+=parts[i].end-parts[i].start;
  return span;
 }
 // Editing a cut marker does not itself remove frames or split a word.
 // Only collapse neighbours in playback order, never sort the source.
 function runs(parts){
  const joined=[];
  for(const part of parts){
   const last=joined.at(-1);
   if(last&&last.end===part.start)last.end=part.end;
   else joined.push({start:part.start,end:part.end});
  }
  return joined;
 }
 function durationOf(clip){
  return clip.segments?.length?offset(clip.segments,clip.segments.length):clip.end-clip.start;
 }
 function playbackDuration(clip){
  return durationOf(clip)/(clip.speed||1);
 }
 function position(parts,t){
  const i=parts.findIndex(p=>p.start<=t&&t<p.end);
  if(i>=0)return {index:i,elapsed:offset(parts,i)+(t-parts[i].start),inCut:true};
  // Snap a click in unused footage to the next visible source when switching
  // from the original to the encoded preview. Preserve exact trim endpoints.
  const ending=parts.findIndex(p=>p.end===t);
  if(ending>=0)return {index:ending,elapsed:offset(parts,ending+1),inCut:false};
  const next=parts.reduce((best,p,i)=>p.start>t&&(best<0||p.start<parts[best].start)?i:best,-1);
  return {index:next,elapsed:offset(parts,next<0?parts.length:next),inCut:false};
 }
 function sourceAt(parts,t){
  let n=Math.max(0,t);
  for(const part of parts){
   const duration=part.end-part.start;
   // A decimal boundary such as 3.2 - 2.4 can exceed the player's 0.8
   // by a rounding error. The exact boundary belongs to the next shot.
   if(n<duration-1e-8)return part.start+n;
   n=Math.abs(n-duration)<1e-8?0:n-duration;
  }
  return parts.at(-1).end;
 }
 function move(parts,i,step){
  const after=i+step;
  if(!Number.isInteger(i)||i<0||i>=parts.length||!Number.isInteger(step)||Math.abs(step)!==1||after<0||after>=parts.length)return null;
  const list=[...parts];
  list.splice(after,0,...list.splice(i,1));
  return list;
 }
 // A shorter question may be useful for the same event. Only offer a
 // contained, single-piece alternative with the same reaction. The original
 // remains available through the existing undo and version history.
 function shorter(doc,clip){
  const cut=clip?.narrative?.tight,part=doc?.segments?.[0];
  if(!cut||!part||doc.segments.length!==1||doc.stageTrack||doc.locks?.timeline||
     doc.layers?.length||doc.sourceAudio||doc.cutawayStart!=null||doc.noteAt!=null||
     !Number.isFinite(doc.speed??1)||(doc.speed??1)<=0||
     (doc.locks?.camera&&clip.tracking))return null;
  const {start,end}=cut;
  if(doc.captions!=null&&!Array.isArray(doc.captions))return null;
  if(![start,end,part.start,part.end,clip.peak].every(Number.isFinite)||
     start-part.start<.2||start<0||start>clip.peak||end<=clip.peak||end-start<1||
     Math.abs(end-part.end)>.001||part.end<=clip.peak||part.start<0)return null;
  // Do not propose a boundary through the middle of a word. When timings
  // are absent, protect the whole line, including hand-written cues.
  for(const cue of doc.captions||[]){
   if(!cue||!Number.isFinite(cue.start)||!Number.isFinite(cue.end)||cue.start>=cue.end)return null;
   if(!(cue.start<start&&cue.end>start))continue;
   if(cue.manual||!Array.isArray(cue.words)||!cue.words.length||cue.words.some(w=>!w||w.estimated||w.manual||
      !Number.isFinite(w.start)||!Number.isFinite(w.end)||w.start<start-.001&&w.end>start+.001))return null;
  }
  return validated([{start,end:part.end}],start,part.end,clip,doc.speed??1);
 }
 function replace(parts,i,at,duration,clip,speed=1){
  const old=parts[i];if(!Number.isInteger(i)||!old||!Number.isFinite(at)||at<0||!Number.isFinite(duration))return null;
  const start=Math.round(at*1000)/1000,end=Math.round((start+old.end-old.start)*1000)/1000;
  if(end>duration+.00001)return null;
  const list=parts.map((p,j)=>i===j?{start,end:Math.min(end,duration)}:p);
  const b=bounds(list);
  return validated(list,b.start,b.end,clip,speed);
 }
 return {bounds,contextBounds,validated,editSegments,editLimit,adjacent,offset,runs,durationOf,playbackDuration,position,sourceAt,move,replace,shorter};
});
