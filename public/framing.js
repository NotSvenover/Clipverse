(function(){
 const clamp=(v,l,h)=>Math.max(l,Math.min(v,h));
 function crop(ratio,x,y,height){
  const h=clamp(height,.08,Math.min(.7,ratio*768/1080));
  const w=h*1080/768/ratio;
  return {x:clamp(x-w/2,0,1-w),y:clamp(y-h/2,0,1-h),w,h};
 }
 function manual(doc,ratio){return crop(ratio,doc.cropX??.5,doc.cropY??.5,.4/(doc.zoom||1))}
 function detect(samples,ratio){
  if(ratio<1.2||samples.length<4)return null;
  const frames=samples.map(s=>s.faces.filter(f=>f.score>=.78&&f.h>=.05&&f.h<.39&&(f.x<.3||f.x>.7)));
  const median=v=>v.sort((a,b)=>a-b)[Math.floor(v.length/2)];
  const candidates=frames.flat().filter((_,i)=>i%Math.max(1,Math.floor(frames.length/40))===0);
  let group=[];
  for(const f of candidates){
   const matches=frames.map(list=>list.find(t=>Math.abs(t.x-f.x)<.055&&Math.abs(t.y-f.y)<.085&&Math.abs(t.h-f.h)<.1)).filter(Boolean);
   if(matches.length>group.length)group=matches;
  }
  if(group.length<Math.max(4,samples.length*.6))return null;
  const height=median(group.map(f=>f.h));
  return crop(ratio,median(group.map(f=>f.x)),median(group.map(f=>f.y))+height*.06,clamp(height*1.95,.16,.46))
 }
 function groupScene(samples){
  if(!samples||samples.length<4)return false;
  const shared=samples.filter(frame=>{
   const faces=frame.faces.filter(f=>f.score>=.8&&f.h>=.09);
   return faces.some(a=>faces.some(b=>Math.abs(a.x-b.x)>.21&&Math.abs(a.y-b.y)<.2&&Math.min(a.h,b.h)>.58*Math.max(a.h,b.h)));
  });
  return shared.length>=samples.length*.34;
 }
 function host(samples,ratio,side='auto'){
  if(ratio<1.2||samples.length<4)return null;
  const frames=samples.map(s=>s.faces.filter(f=>f.score>=(f.h<.11?.72:.78)&&f.h>=.045&&f.h<.46&&
   ((f.x<.32&&side!=='right')||(f.x>.68&&side!=='left'))));
  const groups=[];
  for(const frame of frames){
   for(const f of frame){
    if(groups.some(g=>Math.abs(g.x-f.x)<.065&&Math.abs(g.y-f.y)<.105))continue;
    const matches=frames.map(list=>list.find(t=>Math.abs(t.x-f.x)<.065&&Math.abs(t.y-f.y)<.105&&Math.abs(t.h-f.h)<.12));
    const visible=matches.filter(Boolean);
    if(visible.length<Math.max(4,frames.length*.42)||visible.filter(t=>t.score>=.78).length<Math.ceil(.2*visible.length))continue;
    const blocks=new Set(matches.flatMap((v,i)=>v?[Math.floor(i*4/frames.length)]:[]));
    if(blocks.size<3)continue;
    const median=k=>visible.map(t=>t[k]).sort((a,b)=>a-b)[Math.floor(visible.length/2)];
    const x=median('x'),y=median('y'),h=median('h');
    const score=visible.length/frames.length+blocks.size*.12+(.5-Math.min(x,1-x))*.65+Math.min(.24,h);
    groups.push({x,y,h,score});
   }
  }
  groups.sort((a,b)=>b.score-a.score);
  const g=groups[0];
  if(!g||groups.some(t=>t!==g&&Math.hypot(g.x-t.x,g.y-t.y)>.16&&g.score-t.score<.14))return null;
  return {...crop(ratio,g.x,g.y+g.h*.06,clamp(g.h*1.95,.18,.46)),cx:g.x,cy:g.y};
 }
 function fitBox(box,ratio,bands){
  const aspect=1080/(bands?676:768)/ratio;
  const h=Math.min(box.h,box.w/aspect),w=h*aspect;
  return {x:box.x+(box.w-w)/2,y:clamp((box.cy??box.y+box.h/2)-h/2,box.y,box.y+box.h-h),w,h};
 }
 function scene(samples,ratio,start,end){
  const frames=samples.slice(Math.ceil(start),Math.ceil(end));
  const group=groupScene(frames);
  return {groupScene:group,hostCamera:group?null:host(frames,ratio)};
 }
 const api={manual,detect,host,fitBox,groupScene,scene};
 if(typeof module!=='undefined')module.exports=api;
 else window.clipFraming=api;
})();
