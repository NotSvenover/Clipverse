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
 // The preview and encoder share a 1080 x 1920 stage. Source rectangles stay
 // normalized so that switching to a smaller playback proxy changes no edits.
 const even=n=>Math.round(n/2)*2;
 const unit=n=>Math.round(n*1e6)/1e6;
 const layoutModes=['camera','fit','blur','split','manual','crop'];
 const layerKeys=['camera','gameplay','background'];
 const maxShots=48;
 function layer(value){
  const w=clamp(even(value.w),64,1080),h=clamp(even(value.h),64,1920);
  const sw=unit(clamp(value.sw,.02,1)),sh=unit(clamp(value.sh,.02,1));
  return {x:clamp(even(value.x),0,1080-w),y:clamp(even(value.y),0,1920-h),w,h,
   sx:unit(clamp(value.sx,0,1-sw)),sy:unit(clamp(value.sy,0,1-sh)),sw,sh,
   hidden:value.hidden===true,fit:value.fit===true};
 }
 function coverBox(ratio,target,zoom=1,x=.5,y=.5){
  const sw=Math.min(1,target/ratio)/zoom,sh=Math.min(1,ratio/target)/zoom;
  return {sx:(1-sw)*x,sy:(1-sh)*y,sw,sh};
 }
 function initialLayers(doc,ratio,bands=false){
  const layout=layoutModes.includes(doc.layout)?doc.layout:'fit';
  const split=layout==='camera',top=bands?198:0,ch=bands?676:768,gh=bands?848:1152;
  const box=fitBox(doc.camera||manual(doc,ratio),ratio,bands);
  const inset=doc.fitInset!==false&&doc.inset;
  let camera=layer({x:0,y:top+(doc.gameTop?gh:0),w:1080,h:ch,
   sx:box.x,sy:box.y,sw:box.w,sh:box.h,hidden:!split});
  let gameplay=layer({x:0,y:0,w:1080,h:1920,sx:doc.shared?.x??0,sy:0,sw:doc.shared?.w??1,sh:1,fit:true});
  if(split){
   const crop=inset?{sx:inset.x,sy:inset.y,sw:inset.w,sh:inset.h,fit:true}:
    coverBox(ratio,1080/gh,doc.gameZoom??1,doc.gameFocus??.5,doc.gameY??.5);
   gameplay=layer({x:0,y:top+(doc.gameTop?0:ch),w:1080,h:gh,...crop});
  }else if(layout==='split'){
   gameplay.h=1080;
   camera=layer({x:0,y:1080,w:1080,h:840,sx:.5,sy:.5,sw:.5,sh:.5,fit:true});
  }else if(layout==='manual'||layout==='crop'){
   const crop=layout==='manual'?coverBox(ratio,9/16,doc.zoom??1,doc.cropX??.5,doc.cropY??.5):coverBox(ratio,9/16);
   gameplay=layer({...gameplay,...crop,fit:false});
  }
  return {camera,gameplay,background:layout==='blur'&&doc.wideBackdrop!=='ink'||split&&inset?'blur':'black'};
 }
 function placed(value,ratio){
  const p={...value},src=ratio*p.sw/p.sh,dst=p.w/p.h;
  if(p.fit){
   const w=Math.min(p.w,Math.max(2,even(p.h*src))),h=Math.min(p.h,Math.max(2,even(p.w/src)));
   p.x+=even((p.w-w)/2);p.y+=even((p.h-h)/2);p.w=w;p.h=h;
  }else{
   const sw=Math.min(p.sw,p.sh*dst/ratio),sh=Math.min(p.sh,p.sw*ratio/dst);
   p.sx+=(p.sw-sw)/2;p.sy+=(p.sh-sh)/2;p.sw=sw;p.sh=sh;
  }
  return p;
 }
 function activeLayers(doc){
  return (!doc.outputRatio||doc.outputRatio==='9:16')&&doc.frameLayers?.layout===doc.layout&&layoutModes.includes(doc.layout);
 }
 // Ease only a measured, single-plane landscape shot.
 // The main image stays anchored at the caption edge (or the title edge for
 // a full-width view). No interpolation between unrelated camera scenes.
 function focusMotion(frame,shot,ratio){
  const p=shot?.gameplay,b=frame.gameplay;
  if(!(shot?.ease>0&&shot.ease<=.7&&Number.isFinite(shot.ease))||frame.layout!=='blur'||
     frame.background!=='black'||!frame.camera.hidden||shot.camera||shot.background||
     !p?.fit||p.hidden||p.sh!==1||p.sw<.75||p.w!==1080||!b.fit||b.hidden||b.sw!==1||b.sh!==1)return;
  const crop=p.sw<1;
  if(!ratio)ratio=crop?1080/(p.h*p.sw):b.w/b.h;
  if(!(ratio>=1.59&&ratio<=2.41))return;
  const base=placed(b,ratio),target=placed(p,ratio);
  if(crop?b.w!==1080||b.h!==1920||Math.abs(base.y+base.h-target.y-target.h)>3:
     b.w!==992||b.x!==44||Math.abs(base.y-target.y)>3)return;
  return {start:shot.motionFrom??shot.start,end:shot.motionUntil??shot.end,ease:shot.ease,
   from:base.w,to:1080/p.sw,pan:crop?clamp(p.sx/(1-p.sw),0,1):.5,
   edge:crop?base.y+base.h:base.y,crop,ratio};
 }
 function layersAt(frame,t,animate=true,ratio){
  const shot=frame.shots?.find(s=>s.start<=t&&t<s.end);
  const scene=Object.fromEntries(layerKeys.map(k=>[k,shot?.[k]??frame[k]]));
  const m=animate&&focusMotion(frame,shot,ratio);
  if(m){
   const phase=clamp(Math.min(t-m.start,m.end-t)/m.ease,0,1);
   const k=(1-Math.cos(Math.PI*phase))/2;
   const width=even(m.from+(m.to-m.from)*k),h=even(width/m.ratio);
   const x=even((1080-width)*m.pan);
   scene.gameplay=layer({...scene.gameplay,x:Math.max(0,x),y:m.crop?m.edge-h:m.edge,
    w:Math.min(width,1080),h,sx:Math.max(0,-x)/width,sw:Math.min(1,1080/width)});
  }
  return scene;
 }
 // Playback order is independent of source order. The unmodified intervals
 // between two custom crops are shots in their own right.
 function shotRanges(segments,shots=[]){
  if(!shots.length)return segments;
  const ranges=[];
  for(const part of segments){
   let start=part.start;
   for(const shot of shots){
    if(shot.end<=start)continue;
    if(shot.start>=part.end)break;
    if(start<shot.start)ranges.push({start,end:shot.start});
    const end=Math.min(part.end,shot.end);
    ranges.push({start:Math.max(start,shot.start),end});
    start=end;
   }
   if(start<part.end)ranges.push({start,end:part.end});
  }
  return ranges;
 }
 // Override only the selected property and only inside the chosen source
 // range. Splitting a previously edited shot must preserve both neighbours.
 function override(frame,changes,range=null,{keepShots=false}={}){
  const result={...frame},shots=frame.shots||[];
  const apply=(s,next)=>{
   if(layerKeys.some(k=>Object.hasOwn(changes,k)))delete s.ease;
   for(const key of layerKeys)if(Object.hasOwn(changes,key)){
    if(next[key]==null)delete s[key];else s[key]=next[key];
   }
  };
  if(!range)apply(result,changes);
  const edges=[...new Set([...shots,...(range?[range]:[])].flatMap(s=>[s.start,s.end]))].sort((a,b)=>a-b);
  result.shots=[];
  for(let i=1;i<edges.length;i++){
   const start=edges[i-1],end=edges[i];
   const prior=shots.find(s=>s.start<=start&&s.end>=end);
   const part={...prior,start,end};
   if(!range||start>=range.start&&end<=range.end)apply(part,range?changes:{});
   if(!layerKeys.some(k=>part[k]!==undefined)){
    if(!range||!keepShots||!prior)continue;
    // Resetting the last override should leave this shot selectable after
    // reload. Reuse an existing property with its inherited value.
    const key=layerKeys.find(k=>prior[k]!==undefined);
    part[key]=frame[key];
   }
   const last=result.shots.at(-1);
   if(!keepShots&&last?.end===start&&!last.ease&&!part.ease&&layerKeys.every(k=>JSON.stringify(last[k])===JSON.stringify(part[k])))last.end=end;
   else result.shots.push(part);
  }
  if(result.shots.length>maxShots)return null;
  return result;
 }
 function trackAt(track,time){
  if(!track?.points?.length)return .5;
  const offset=Math.max(0,time/(track.interval||1)),i=Math.min(Math.floor(offset),track.points.length-1);
  const from=track.points[i],next=track.points[i+1];
  return next===undefined||track.cuts?.includes(i+1)?from:from+(next-from)*(offset-i);
 }
 function editTrack(track,time,duration,center,cut=false,until){
  const interval=track?.interval>=.1&&track.interval<=1?track.interval:.25;
  const n=Math.max(1,Math.ceil(duration/interval)),i=clamp(Math.round(time/interval),0,n-1);
  const end=until===undefined?i+1:clamp(until>=duration-1e-6?n:Math.round(until/interval),i+1,n);
  const value=unit(clamp(center,0,1));
  const points=Array.from({length:n},(_,k)=>k>=i&&k<end?value:trackAt(track,k*interval));
  const cuts=(track?.cuts||[]).filter(k=>(k<i||k>=end)&&k>0&&k<n);
  if(cut&&i)cuts.push(i);
  if(cut&&end<n&&!cuts.includes(end))cuts.push(end);
  return {points,cuts:cuts.sort((a,b)=>a-b),interval};
 }
 const api={manual,detect,host,fitBox,groupScene,scene,layer,placed,initialLayers,
  activeLayers,layersAt,focusMotion,shotRanges,override,trackAt,editTrack,layoutModes,maxShots,layerKeys};
 if(typeof module!=='undefined')module.exports=api;
 else window.clipFraming=api;
})();
