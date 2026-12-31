'use strict';
const {isDeepStrictEqual}=require('node:util');
const {runs,durationOf}=require('../public/cut-order');
const {untouched}=require('./analysis-recovery');
const {callFraming}=require('./inset-video');
const {titleBands}=require('./short-captions');
const {discovered,callStory:supports}=require('./story-sequence');
const framing=require('../public/framing');
const {validatedLayers}=require('./frame-layers');

// These discoveries come from speech and start with a full-width focus
// shot. Rebuild that shot first so a manual edit can never be discarded.
function eligible(c,s){
 if(!supports(c?.storyEdit?.kind)||c.storyEdit.chapter!=='sequence'||c.storyEdit.visual||
    !untouched(c)||!s?.file||!s.id||s.id!==c.sourceId||!s.media?.audio||
    s.retained||s.protected||s.trashedAt||['live','upcoming','processing'].includes(s.liveStatus)||
    c.layout!=='blur'||c.fitInset===false||c.hookEnabled!==false||c.hook||c.captionX||
    c.layers?.length||c.inset||c.gameTop||c.screenReaction||c.narrative?.preserveScreen||
    c.shared&&!isDeepStrictEqual(c.shared,{x:0,w:1})||!Array.isArray(c.segments)||!c.segments.length||
    c.segments.some(p=>!p||p.manual||p.locked||p.private||p.sensitive||p.privacyReview)||
    durationOf(c)>120||!Array.isArray(c.captions)||!Number.isFinite(s.media.duration)||
    s.breaks?.some(b=>b.confirmed&&c.segments.some(p=>b.start<p.end&&b.end>p.start)))return false;
 const ratio=s.media.width*(s.media.sar||1)/s.media.height;
 if(!(ratio>=1.5&&ratio<=2.1))return false;
 const original=discovered({...c,storyEdit:undefined,frameLayers:undefined,captionBottom:0},s,c.storyEdit);
 return !!original&&isDeepStrictEqual(original.frameLayers,c.frameLayers)&&
  original.captionBottom===c.captionBottom&&isDeepStrictEqual(original.storyEdit,c.storyEdit);
}

function fixedPanels(samples){
 const p=samples?.[0]?.callPanels;
 if(p?.tall&&!p.partial&&samples.every(s=>isDeepStrictEqual(s.callPanels,p)))return p;
}
function selfView(faces,margin){
 const width=1-2*margin;
 return faces.find(f=>f.score>=.78&&f.h<.16&&f.y+f.h/2<.3&&
  Math.abs(f.x-.5)>width*.2&&Math.abs(f.x-.5)+f.w/2<width/2);
}
function samePanels(a,b){
 return a&&b&&a.right===b.right&&['margin','w','h'].every(k=>Math.abs(a[k]-b[k])<=.006);
}
function clearHost(faces,p,camera){
 const f=faces.find(f=>f.x<p.margin||f.x>1-p.margin);
 if(f&&f.score>=.78&&f.h>=.05&&f.x-f.w*.7>=camera.x&&f.x+f.w*.7<=camera.x+camera.w&&
    f.y-f.h*.7>=camera.y&&f.y+f.h*.7<=camera.y+camera.h)return f;
}
// Source-clock shots keep later extensions wide. Even when the phone
// pauses the host and the captions stay anchored at exactly the same place.
function fixedCall(draft,ratio,camera,margin,parts){
 const inset={x:margin,y:0,w:1-2*margin,h:1};
 const shot=framing.initialLayers({layout:'camera',camera,inset},ratio);
 const shots=parts.map(({start,end,paused})=>({start,end,...shot,
  gameplay:paused?{...shot.gameplay,hidden:true}:shot.gameplay}));
 const frameLayers=validatedLayers({layout:'camera',origin:'blur',...framing.initialLayers({layout:'blur'},ratio),shots});
 if(frameLayers)return {...draft,layout:'camera',frameLayers,captionBottom:1920-shot.gameplay.y};
}
// A caller turning away can interrupt the large face track. Only retry
// a fixed phone with its own small self-view, never a missing panel edge.
async function checkTurn(draft,s,coarse,ratio,signal){
 const first=fixedPanels(coarse);
 if(!first||coarse.length<32||Math.abs(coarse.length-4*(draft.end-draft.start))>=1||
    coarse.filter(g=>selfView(g.faces,first.margin)).length<coarse.length*.8)return;
 const grid=await require('./faces').track(s.file,s.media,draft.start,draft.end,signal,true,4,true);
 signal?.throwIfAborted();
 const p=fixedPanels(grid);
 if(!samePanels(first,p)||grid.length!==coarse.length)return;
 // Both ends must independently establish the full call. Between them
 // require the same host and self-view even when the guest is in profile.
 const head=callFraming({...draft,end:draft.start+4},grid.slice(0,16),ratio,false);
 const tail=callFraming({...draft,start:draft.end-4},grid.slice(-16),ratio,false);
 if(!head||!tail||head.sourceClipped||tail.sourceClipped)return;
 const {camera}=head,margin=Math.min(first.margin,p.margin)-(1-2*p.margin)*.01;
 let anchor,last,gap=0,visible=0,large=0;
 for(const {faces,motion} of grid){
  const host=clearHost(faces,p,camera);
  const small=selfView(faces,p.margin);
  if(!small||faces.length>3||!host)return;
  anchor??=small;
  if(Math.abs(small.x-anchor.x)>anchor.w/2||Math.abs(small.y-anchor.y)>anchor.h/2)return;
  const guest=faces.find(f=>f!==host&&f!==small);
  if(guest&&(guest.y<.3||Math.abs(guest.x-.5)+guest.w/2>.5-margin))return;
  const missing=!guest||guest.score<.78||guest.h<.1;
  if(missing||gap){
   // During a turn the phone must stay live, without a sudden screen change.
   const bins=motion?.length;
   if(!bins)return;
   const change=Math.max(...motion.slice(Math.floor(bins*p.margin),Math.ceil(bins*(1-p.margin))));
   if(!(change>.003&&change<.1))return;
  }
  if(missing){
   if(!last||++gap>12)return;
   continue;
  }
  if(gap&&(Math.abs(guest.x-last.x)>Math.min(guest.w,last.w)/2||
           Math.abs(guest.y-last.y)>Math.min(guest.h,last.h)/2))return;
  last=guest;gap=0;visible++;
  if(guest.h>=.16)large++;
 }
 if(gap||visible<grid.length*.8||large<grid.length*.6)return;
 return fixedCall(draft,ratio,camera,margin,[draft]);
}

const guest=r=>r.faces.find(f=>f.score>=.78&&f.h>=.16&&f.y>=.2&&Math.abs(f.x-.5)<.12);
// A paused call blurs abruptly, stays still underneath the self-view, then
// restores the same face. A normal glance away or a cut is not a pause.
function phonePause(rows,part,margin){
 const center=(r,test)=>{
  const mid=(r.motion?.length??0)/2;
  return mid>0&&Number.isInteger(mid)&&test(r.motion[mid-1])&&test(r.motion[mid]);
 };
 const step=r=>center(r,v=>v>.08);
 for(let i=4;i<rows.length-7;i++){
  const left=guest(rows[i-1]);
  if(!left||guest(rows[i])||!step(rows[i]))continue;
  let j=i+1;
  while(j<rows.length&&!guest(rows[j]))j++;
  if(j-i<4||j-i>8||j>rows.length-4||!step(rows[j]))continue;
  const right=guest(rows[j]);
  if(Math.abs(left.x-right.x)>Math.min(left.w,right.w)/3||Math.abs(left.y-right.y)>Math.min(left.h,right.h)/3||
     rows.slice(i,j).some((r,k)=>!selfView(r.faces,margin)||k&&!center(r,v=>v<=.01)))continue;
  const start=part.start+i/4,end=part.start+j/4;
  return [{start:part.start,end:start},{start,end,paused:true},{start:end,end:part.end}];
 }
}

// Retry a lost small webcam only after a stable low-resolution layout has
// passed the joint check. Re-read every retained part independently.
async function checkCuts(draft,s,parts,coarse,ratio,signal){
 const first=fixedPanels(coarse),grid=[],shots=[];
 if(!first)return;
 for(const part of parts){
  const rows=await require('./faces').track(s.file,s.media,part.start,part.end,signal,true,4,true);
  signal?.throwIfAborted();
  const p=fixedPanels(rows);
  if(!samePanels(first,p))return;
  const call=callFraming({...draft,...part},rows,ratio,false);
  if(!call||call.sourceClipped||rows.some(r=>!clearHost(r.faces,p,call.camera)))return;
  shots.push(...(phonePause(rows,part,p.margin)||[part]));
  grid.push(...rows);
 }
 const p=fixedPanels(grid);
 const call=callFraming({...draft,start:0,end:grid.length/4},grid,ratio,false);
 if(!p||!call||call.sourceClipped)return;
 return fixedCall(draft,ratio,call.camera,Math.min(first.margin,p.margin),shots);
}

// Check each continuous source range on its own. Never sample deleted
// footage or let a long call hide a short desktop shot after a jump cut.
async function measure(c,s,signal){
 signal?.throwIfAborted();
 const parts=runs(c.segments),grid=[];
 let draft={...c,layout:'viral',captionBottom:0},retry=false;
 delete draft.shared;
 delete draft.frameLayers;
 const ratio=s.media.width*(s.media.sar||1)/s.media.height,bands=titleBands(draft);
 const full=part=>part&&part.end-part.start>=3;
 for(const [i,part] of parts.entries()){
  const section=await require('./faces').track(s.file,s.media,part.start,part.end,signal,true,4,!!c.hostCamera?.detail);
  signal?.throwIfAborted();
  const bracketed=full(parts[i-1])&&full(parts[i+1]);
  const call=callFraming({...draft,...part},section,ratio,bands,bracketed);
  if(!call&&parts.length>1){
   const p=fixedPanels(section);
   if(retry||bands||c.hostCamera?.detail||!p||section.length<12||Math.abs(section.length-4*(part.end-part.start))>=1||
      section.some(g=>!guest(g)||!selfView(g.faces,p.margin))||
      section.filter(g=>g.faces.some(f=>f.x<p.margin||f.x>1-p.margin)).length>=section.length*.7)return;
   retry=true;
  }else if(!call){
   if(call!==null||parts.length!==1||bands||c.hostCamera?.detail||part.start!==c.start||part.end!==c.end)return;
   draft=await checkTurn(draft,s,section,ratio,signal);
   if(!draft)return;
  }
  grid.push(...section);
 }
 // Each section already passed its own duration check. Compare their
 // geometry on the sampled clock because each seek rounds independently.
 if(parts.length>1&&!callFraming({...draft,start:0,end:grid.length/4},grid,ratio,bands))return;
 if(retry)draft=await checkCuts(draft,s,parts,grid,ratio,signal);
 if(!draft||!eligible(c,s)||!isDeepStrictEqual(parts,runs(c.segments)))return;
 draft.storyEdit={...c.storyEdit,visual:'call'};
 return draft;
}
module.exports={supports,eligible,measure};
