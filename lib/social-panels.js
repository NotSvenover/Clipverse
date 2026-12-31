'use strict';
// A social reaction may move the webcam to the other side mid-call.
// Use the original source clock, and examine ONLY the played intervals.
const {layer,maxShots}=require('../public/framing');
const {validatedLayers}=require('./frame-layers');
const kinds=new Set(['target-return','doubted-goal','favor-price','chat-claim','retracted-post']);
const median=xs=>xs.sort((a,b)=>a-b)[Math.floor(xs.length/2)];
const fps=4;
function observe(sample){
 const faces=sample.faces.filter(f=>f.score>=.78&&f.h>.065);
 const corners=faces.filter(f=>f.y>=.08&&f.y<.265&&f.h<.17&&(f.x<.19||f.x>.8));
 const cam=corners.length===1?corners[0]:null;
 const center=faces.filter(f=>f.y>.39&&f.y<.67);
 const portrait=center.find(f=>f.h>.27&&f.x>.225&&f.x<.7);
 // A grid needs a second row and multiple columns. Ignore the profile
 // avatar and other thumbnails. Keep the counter below the leading tile.
 const row=center.filter(f=>f.h>.094).sort((a,b)=>a.x-b.x);
 const grid=row.length>=2&&row.at(-1).x-row[0].x>.17&&faces.some(f=>f.y>.74&&f.h>.08);
 const tile=grid&&row[0].x>.16&&row[0].x<.4?row[0]:null;
 return {cam,screen:tile||portrait,grid:!!tile};
}
function runs(values,field){
 const result=[];
 for(const [index,sample] of values.entries()){
  const v=sample[field];
  if(!v)continue;
  const last=result.at(-1);
  const same=last&& (field==='cam'?(v.x<.5)===(last.first.x<.5):sample.grid===last.grid);
  if(same){last.points.push(v);continue;}
  result.push({at:index,points:[v],first:v,grid:sample.grid});
 }
 return result;
}
function shots(part,samples,allowSolo,focusReaction){
 if(!samples?.length||Math.abs(samples.length-(part.end-part.start)*fps)>1)return;
 const obs=samples.map(observe);
 if(allowSolo){
  // The host may close the browser during the correction. Detect this
  // independently of the face on the video they were watching.
  const solo=samples.map(s=>s.faces.filter(f=>f.score>=.85&&f.h>.07))
   .map(fs=>fs.length===1&&fs[0].h>.22&&fs[0].h<.43&&Math.abs(fs[0].x-.5)<.1?fs[0]:null);
  const first=solo.findIndex(Boolean);
  if(first>=0&&solo.slice(first).every(Boolean)&&solo.length-first>=5&&first<=fps*1.5){
   const faces=solo.slice(first),cx=median(faces.map(f=>f.x));
   if(faces.some(f=>Math.abs(f.x-cx)+f.w*.7>.158))return;
   const camera=layer({x:0,y:0,w:1080,h:1920,sx:cx-.158203,sy:0,sw:.316406,sh:1});
   // Preserve the actual transition instead of showing an unrelated tile.
   const start=part.start+first/fps,frames=[];
   if(first){
    const before=obs.slice(0,first).map(f=>f.cam).filter(Boolean);
    if(before.length<first*.7)return;
    const x=median(before.map(f=>f.x));
    const prior=layer({...camera,sx:x-.045,sw:.09,sh:.284});
    frames.push({start:part.start,end:start,camera:prior,gameplay:{...prior,hidden:true}});
   }
   return [...frames,{start,end:part.end,camera,gameplay:{...camera,hidden:true}}];
  }
 }
 const camera=runs(obs,'cam'),screen=runs(obs,'screen');
 if(!camera.length||!screen.length||camera.length>2||screen.length>3||
    obs.filter(s=>s.cam).length<obs.length*.4||obs.filter(s=>s.screen).length<obs.length*.6)return;
 const shots=[];
 for(const run of [...camera,...screen]){
  if(run.points.length<2)return;
  run.cx=median(run.points.map(f=>f.x));
  if(run.points.some(f=>Math.abs(f.x-run.cx)>.067))return;
 }
 // Hold a stable crop between changes. Never chase each movement of a head.
 const indices=[...new Set([0,...camera.slice(1).map(r=>r.at),...screen.slice(1).map(r=>r.at)])].sort((a,b)=>a-b);
 for(const [i,t] of indices.entries()){
  const cam=camera.findLast(r=>r.at<=t)||camera[0],view=screen.findLast(r=>r.at<=t)||screen[0];
  const grid=view.grid;
  const h=grid? .337 : .48,w=h*1080/1110*9/16;
  const cy=grid? .533 : .55;
  const start=part.start+t/fps,end=i+1<indices.length?part.start+indices[i+1]/fps:part.end;
  if(end<=start)return;
  // When the returning shot is a profile grid, the reaction, not a row
  // of unrelated posters, carries the story. Keep the counter visible
  // on the actual milestone. Don't zoom through a camera switch.
  if(focusReaction&&grid&&camera.length===1&&
     cam.points.every(f=>Math.abs(f.x-cam.cx)+f.w*.56<.067)){
   const face=layer({x:0,y:310,w:1080,h:1300,sx:cam.cx-.068,sy:.004,sw:.136,sh:.29104});
   shots.push({start,end,camera:face,gameplay:{...face,hidden:true}});
   continue;
  }
  shots.push({start,end,
   camera:layer({x:0,y:0,w:1080,h:810,sx:cam.cx-.11,sy:.004,sw:.22,sh:.29333}),
   gameplay:layer({x:0,y:810,w:1080,h:1110,sx:view.cx-w/2,sy:cy-h/2,sw:w,sh:h})});
 }
 return shots;
}
// A profile may look empty while it loads. Identify the same profile
// across the cut and require the grid to have returned on the reveal.
// The header, thumbnails and camera come from the same source instant.
function profile(clip,sections){
 if(sections.length<2||sections.length>maxShots+1)return;
 const camera=[],avatar=[];
 for(const [i,group] of sections.entries()){
  const part=clip.segments[i],final=i===sections.length-1;
  if(!group?.length||Math.abs(group.length-(part.end-part.start)*fps)>1)return;
  let tiles=0;
  for(const sample of group){
   if(!Array.isArray(sample?.faces)||sample.faces.some(f=>!f||![f.x,f.y,f.h,f.w,f.score].every(Number.isFinite)))return;
   const v=sample.faces.filter(f=>f.x>=.75&&f.y>=.06&&f.y<=.28&&f.score>=.78&&f.h>=.046);
   const icon=sample.faces.filter(f=>f.x>.17&&f.x<.34&&f.y>.16&&f.y<.27&&f.h>.07&&f.h<.15&&f.score>=.8);
   if(v.length!==1||icon.length!==1||v[0].x-v[0].w*.6<.708||v[0].x+v[0].w*.6>1)return;
   camera.push(v[0]);avatar.push(icon[0]);
   if(observe(sample).grid)tiles++;
  }
  if(final?tiles<group.length*.85:tiles>0)return;
 }
 const anchor=avatar[0];
 if(avatar.some(f=>Math.abs(f.x-anchor.x)+Math.abs(f.y-anchor.y)+Math.abs(f.w-anchor.w)>.018)||
    camera.some(f=>Math.abs(f.x-.854)>.06)||Math.max(...camera.map(f=>f.y))-Math.min(...camera.map(f=>f.y))<.035)return;
 // Keep the header but not a wall of loading placeholders. Use the full
 // webcam when the host leans in and the actual tile returns at the end.
 const lead=camera.slice(0,-sections.at(-1).length);
 const cx=median(lead.map(f=>f.x));
 if(lead.some(f=>Math.abs(f.x-cx)+f.w*.62>.074))return;
 const view=layer({x:0,y:0,w:1080,h:1140,sx:cx-.077,sy:.002,sw:.154,sh:.29});
 const gameplay=layer({x:0,y:1140,w:1080,h:780,sx:anchor.x-.058,sy:anchor.y-.154,sw:.357,sh:.46});
 const last=clip.segments.at(-1),tile=observe(sections.at(-1).find(f=>observe(f).grid)).screen;
 const shots=[{start:last.start,end:last.end,
  camera:layer({x:0,y:0,w:1080,h:784,sx:.71,sy:.002,sw:.29,sh:.29}),
  gameplay:layer({x:0,y:784,w:1080,h:1136,sx:Math.max(0,tile.x-.079),sy:.33,sw:.26,sh:.487})}];
 const frameLayers=validatedLayers({layout:'camera',origin:'blur',background:'black',camera:view,gameplay,shots});
 if(!frameLayers)return;
 return {...clip,layout:'camera',camera:{x:view.sx,y:view.sy,w:view.sw,h:view.sh},gameTop:false,
  frameLayers,captionBottom:0,storyEdit:{...clip.storyEdit,visual:'panels',
   reason:clip.storyEdit.reason+' Het profiel blijft zichtbaar tot de video’s weer verschijnen.'}};
}
function compose(clip,sections){
 if(!kinds.has(clip.storyEdit?.kind)||!clip.segments?.length||sections.length!==clip.segments.length)return;
 if(clip.storyEdit.kind==='retracted-post')return profile(clip,sections);
 const edits=[];
 for(const [i,part] of clip.segments.entries()){
  const claim=clip.storyEdit.kind==='chat-claim';
  const focus=claim&&i===sections.length-2||clip.storyEdit.kind==='target-return'&&i===0&&
   sections[i]?.length&&observe(sections[i][0]).screen&&!observe(sections[i][0]).grid;
  const frames=shots(part,sections[i],claim&&i===sections.length-1,focus);
  if(!frames)return;
  edits.push(...frames);
 }
 if(edits.length>maxShots)return;
 const {camera,gameplay}=edits[0];
 if(gameplay.hidden)return;
 const frameLayers=validatedLayers({layout:'camera',origin:'blur',background:'black',camera,gameplay,shots:edits.slice(1)});
 if(!frameLayers)return;
 return {...clip,layout:'camera',camera:{x:camera.sx,y:camera.sy,w:camera.sw,h:camera.sh},
  gameTop:false,frameLayers,captionBottom:0,storyEdit:{...clip.storyEdit,visual:'panels',
   reason:clip.storyEdit.reason+' Webcam en video staan in aparte bewerkbare lagen.'}};
}
async function propose(c,s,signal,track=require('./faces').track){
 const sections=[];
 for(const p of c.segments){
  signal?.throwIfAborted();
  const frames=await track(s.file,s.media,p.start,p.end,signal,true,fps,true);
  if(!frames)return;
  sections.push(frames);
 }
 return compose(c,sections);
}
module.exports={supports:kind=>kinds.has(kind),compose,propose,observe};
