'use strict';
const {layer}=require('../public/framing');
const {validatedLayers}=require('./frame-layers');
const {safeZone}=require('./short-captions');
const reactionPanels=require('./reaction-panels');
const W=384,H=216,even=x=>2*Math.round(x/2);

function box(b){
 return b&&[b.x,b.y,b.w,b.h].every(Number.isFinite)&&b.x>=0&&b.y>=0&&b.w>0&&b.h>0&&
  b.x+b.w<=1+1e-6&&b.y+b.h<=1+1e-6;
}

// Use the same grayscale frames as the automatic composition pass. A host
// face is an anchor, not the boundary of the webcam. Preserve the full
// panel for reactions where the host stands up or walks out of frame.
function corner(f){
 let best=24,h,w;
 for(let y=38;y<=76;y++){
  let step=0;
  for(let i=y*W+2;i<y*W+66;i++)step+=Math.abs(f[i]-f[i-W]);
  if(step/64>best){best=step/64;h=y}
 }
 if(!h)return;
 best=20;
 for(let x=Math.round(h*1.63);x<=Math.min(135,h*1.93);x++){
  // A portrait video may start just beyond the webcam. Its left
  // boundary continues below the webcam and cannot be the right edge.
  let inside=0,outside=0;
  for(let k=2*W+x;k<(h-2)*W;k+=W){
   inside+=Math.abs(f[k]-f[k-1]);
   outside+=Math.abs(f[k+h*W]-f[k+h*W-1]);
  }
  const score=(inside-outside)/(h-4);
  if(score>best){best=score;w=x}
 }
 if(w)return {w,h};
}

// The original inset detector samples the upper side gutters. For streams
// with chat and a camera there, verify both edges below those overlays.
// Keep the full height, including dark frames, controls and in-video text.
function edge(f,right){
 const d=right?-1:1;
 for(let x=92;x<148;x++){
  const start=80*W+(right?W-1-x:x);
  let lit=0,misses=0;
  // 114 rows must include 42 lit player samples and 108 dark gutters.
  for(let i=start;i<194*W;i+=W){
   if(f[i]>24&&f[i+d]>24&&++lit===42)break;
  }
  if(lit<42)continue;
  for(let i=start;i<194*W;i+=W){
   if((f[i-2*d]>=19||f[i-7*d]>=19||f[i-16*d]>=19)&&++misses>6)break;
  }
  if(misses<=6)return x;
 }
}
function portrait(f){
 const left=edge(f,false);
 if(!left)return;
 const right=edge(f,true);
 if(Math.abs(left-right)<=4)return {left,right};
}

function cameraCluster(frames){
 const cams=[],counts=new Map();
 // Count support for every possible centre within one pixel of each
 // observation. Retain the first qualifying observed centre, even on ties.
 for(const f of frames){
  const c=corner(f);
  if(!c&&!cams.length)return;
  cams.push(c);
  if(!c)continue;
  for(let y=c.h-1;y<=c.h+1;y++)for(let x=c.w-1;x<=c.w+1;x++){
   const k=y*W+x;
   counts.set(k,(counts.get(k)??0)+1);
  }
 }
 const support=c=>counts.get(c.h*W+c.w);
 const cam=cams.find(c=>c&&support(c)>=frames.length*.75);
 const near=c=>c&&Math.abs(c.w-cam.w)<=1&&Math.abs(c.h-cam.h)<=1;
 if(cam&&near(cams[0])&&near(cams.at(-1)))return {cam,continuous:support(cam)===frames.length};
}

function measure(input,anchor,clip){
 const dense=input?.fps===3,data=dense?input.data:input;
 const n=data?.length/(W*H);
 if(!(data instanceof Uint8Array)||!Number.isInteger(n)||n<4||n>(dense?540:8))return;
 if(dense&&(n<12||!Number.isFinite(clip.start)||!Number.isFinite(clip.end)||clip.start<0||
    Math.abs(n-3*(clip.end-clip.start))>.50001))return;
 const frames=Array.from({length:n},(_,i)=>data.subarray(i*W*H,(i+1)*W*H));
 if(dense&&clip.screenReaction.sequence==='claim-check'){
  const panels=reactionPanels.panels(frames,anchor,clip);
  if(panels)return {panels};
 }
 const cluster=cameraCluster(frames);
 if(!cluster)return;
 const {cam,continuous}=cluster;
 const camera={x:0,y:0,w:cam.w/W,h:cam.h/H};
 if((anchor.cx??anchor.x+anchor.w/2)>=camera.w||(anchor.cy??anchor.y+anchor.h/2)>=camera.h)return;
 // Only dense evidence can establish a single desktop-to-player switch.
 // Require a continuous tail of at least four seconds and the same camera
 // throughout. A return to the desktop or any ambiguity keeps it all wide.
 let index=0,first=portrait(frames[0]);
 if(!first){
  if(!dense||!continuous||clip.segments?.length||(clip.speed??1)!==1)return {camera};
  const lastStart=n-Math.max(12,n/2);
  while(!first&&++index<=lastStart)first=portrait(frames[index]);
  if(!first)return {camera};
 }
 let left=first.left-2,right=first.right-2;
 for(let i=index+1;i<n;i++){
  const p=portrait(frames[i]);
  if(!p||Math.abs(p.left-first.left)>2||Math.abs(p.right-first.right)>2)return {camera};
  left=Math.min(left,p.left-2);
  right=Math.min(right,p.right-2);
 }
 if(left<cam.w)return {camera};
 // Wait through the first positive interval, keeping the load transition
 // visible. Frame layer shots use source time, not time since clip start.
 const switchAt=index>0?clip.start+(index+1)/3:undefined;
 return {camera,inset:{x:left/W,y:0,w:(W-left-right)/W,h:1},switchAt};
}

// Fill both halves only where the source supports it. A full desktop or a
// portrait player keeps its aspect ratio. The subtitle baseline stays on
// the same shared edge across changes of subject and montage cuts.
function stacked(clip,media,wide,ratio,{camera:cam,chat,player,at}){
 const {seam}=reactionPanels,zone=safeZone(clip),margin=(clip.captionSize??100)+(clip.captionOutline??8)+4;
 if(media.width*cam.w<300||seam<zone.top+margin||seam>1920-zone.bottom-margin)return wide;
 const panel=(b,y,h)=>layer({x:0,y,w:1080,h,sx:b.x,sy:b.y,sw:b.w,sh:b.h});
 const camera=panel(cam,0,seam);
 const screen=b=>b?panel(b,seam,1920-seam):
  layer({x:0,y:seam,w:1080,h:even(1080/ratio),sx:0,sy:0,sw:1,sh:1,fit:true});
 const gameplay=screen(chat);
 const shots=chat||player?[{start:at,end:clip.end,gameplay:screen(player)}]:[];
 const frameLayers=validatedLayers({layout:'camera',origin:clip.layout,background:'black',camera,gameplay,shots});
 if(!frameLayers)return wide;
 return {...wide,layout:'camera',camera:cam,frameLayers,gameTop:false,captionBottom:1920-seam};
}

function layout(clip,media,data){
 const r=clip?.screenReaction;
 if(!r||typeof r!=='object'||Array.isArray(r)||!media||clip.manual||clip.locked||clip.manualCrop||
    clip.protected||clip.private||clip.sensitive||clip.privacyReview||clip.trashedAt||clip.blocked||
    clip.keepOriginalEdit||clip.frameLayers||clip.camera||clip.tracking||clip.stageTrack||clip.cutaway||
    clip.export||clip.titleManualPosition||clip.gameTop||clip.captionX||clip.captionBottom||clip.revision>1||
    clip.layers?.length||clip.keepScreen||clip.preserveScreen||clip.narrative?.preserveScreen||
    clip.layout==='manual'||clip.layout==='crop'||clip.editorial||
    clip.outputRatio&&clip.outputRatio!=='9:16'||Object.values(clip.locks||{}).some(Boolean))return;
 const ratio=media.width*(media.sar??1)/media.height;
 if(!Number.isFinite(ratio)||ratio<1.3||media.height<=0)return;
 const wide={layout:'blur',hostCamera:null,trimFooter:0,shared:{x:0,w:1},inputMedia:media,
  wideBackdrop:'ink',titlePlacement:'overlay',captionBottom:Math.max(405,Math.round(960-540/ratio-116)),checkBeforeUse:true};
 const a=r.camera;
 if(Math.abs(ratio-W/H)>.02||!box(a)||
    a.cx!=null&&(!Number.isFinite(a.cx)||a.cx<a.x||a.cx>a.x+a.w)||
    a.cy!=null&&(!Number.isFinite(a.cy)||a.cy<a.y||a.cy>a.y+a.h))return wide;
 const measured=measure(data,a,clip);
 if(measured?.panels)return stacked(clip,media,wide,ratio,measured.panels);
 // Snap measured right and bottom edges to complete chroma samples on
 // the source, without bringing a strip of desktop into the panel.
 const inside=(fraction,size)=>Math.floor(fraction*size/2)*2/size;
 const cam=measured?{x:0,y:0,w:inside(measured.camera.w,media.width),h:inside(measured.camera.h,media.height)}:
  data?null:a;
 if(!cam||cam.w<.13||cam.w>.4||cam.h<.14||cam.h>.46||cam.w*ratio/cam.h<1.2||cam.w*ratio/cam.h>2)return wide;
 // Without a pixel pass accept only a central, independently detected player.
 const p=measured?.inset??(!data?r.inset:null);
 const screen=box(p)&&p.w>=.22&&p.w<=.52&&p.h>=.75&&Math.abs(p.x+p.w/2-.5)<.05&&
  (p.x>=cam.x+cam.w||p.x+p.w<=cam.x)?p:{x:0,y:0,w:1,h:1};
 const panel=(b,w,y,h)=>layer({x:(1080-w)/2,y,w,h,sx:b.x,sy:b.y,sw:b.w,sh:b.h,fit:true});
 // Bound enlargement by source pixels, including on 720p streams. Put
 // captions over the shared edge, without inserting a black subtitle band.
 const cw=even(Math.min(1080,media.width*cam.w*2.25)),ch=even(cw*cam.h/(ratio*cam.w));
 if(cw<480||ch<240||ch>830)return wide;
 const margin=clip.hideCaptions?0:(clip.captionSize??100)+(clip.captionOutline??8);
 const gh=Math.min(1920-ch,even(1080*screen.h/(ratio*screen.w)));
 const top=even((1920-ch-gh)/2),seam=top+ch;
 const zone=safeZone(clip);
 if(seam<zone.top+margin+4||seam>1920-zone.bottom-margin-4)return wide;
 const camera=panel(cam,cw,top,ch),player=panel(screen,1080,seam,gh);
 const shots=[];
 let gameplay=player;
 if(measured?.switchAt&&screen===p){
  gameplay=panel({x:0,y:0,w:1,h:1},1080,seam,even(1080/ratio));
  shots.push({start:measured.switchAt,end:clip.end,gameplay:player});
 }
 const frameLayers=validatedLayers({layout:'camera',origin:clip.layout,background:'black',camera,gameplay,shots});
 if(!frameLayers)return wide;
 // A fitted layer has no implied seam in captionPlacement. Store the
 // actual seam in the shared editor/encoder coordinate system.
 return {...wide,layout:'camera',camera:{x:cam.x,y:cam.y,w:cam.w,h:cam.h},
  frameLayers,gameTop:false,captionBottom:1920-seam};
}
module.exports={layout};
