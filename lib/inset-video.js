// A phone video playing inside a wide stream has two dark gutters above
// the webcam and sharp, matching edges. Darkness alone isn't a video.
// A platform footer is separated by a black rule, with text continuing
// beyond the portrait into a gutter. In-picture subtitles stay untouched.
function footer(data,offset,width,height,left,right){
 const value=(x,y)=>{
  const i=offset+(y*width+x)*3;
  return (data[i]+data[i+1]+data[i+2])/3;
 };
 const span=right-left;
 for(let y=Math.floor(height*.94);y>=height*.8;y--){
  if(value(width>>1,y)>10)continue;
  let dark=0;
  for(let x=left;x<right;x++)if(value(x,y)<10)dark++;
  if(dark<span*.97)continue;
  let textRows=0,panelRows=0;
  for(let row=y+1;row<height;row++){
   let text=0,panel=0,a=0,b=0;
   const base=value(left+Math.floor(span*.45),row);
   for(let x=left;x<right;x++){
    const v=value(x,row);
    if(v>140)text++;
    if(base>=12&&base<140&&Math.abs(v-base)<10)panel++;
   }
   if(panel>=.7*span)panelRows++;
   if(text<span*.15)continue;
   for(let j=1;j<=span*.25;j++){
    if(value(left-j,row)>105)a++;
    if(value(right+j,row)>105)b++;
   }
   if(Math.max(a,b)>span*.04)textRows++;
  }
  if(textRows<height*.009||textRows>height*.07||panelRows<height*.04)return null;
  while(y>height*.8&&value(width>>1,y-1)<10&&value(left+(span>>2),y-1)<10)y--;
  return y/height;
 }
 return null;
}
function classify(data,offset,width,height){
 if(width/height<1.4)return null;
 const x0=Math.floor(width*.15),x1=width-x0;
 const columns=new Uint16Array(width),rows=new Uint16Array(height);
 let middle=0,side=0,total=0;
 for(let y=0;y<height;y+=2)for(let x=x0;x<x1;x++){
  const i=offset+(y*width+x)*3;
  const bright=data[i]+data[i+1]+data[i+2]>54;
  if(x>=.365*width&&x<.635*width&&bright)rows[y]++;
  if(y<height*.16||y>height*.55)continue;
  if(bright)columns[x]++;
  if(x>=.39*width&&x<.61*width){total++;if(bright)middle++}
  else if(bright&&(x<width*.26||x>width*.74))side++;
 }
 if(!total||side>total*.045)return null;
 if(middle<total*.009)return {blank:true};
 if(middle<total*.18)return null;
 const first=columns.findIndex(n=>n>height*.036),last=columns.findLastIndex(n=>n>height*.036)+1;
 const w=(last-first)/width;
 if(w<.22||w>.42||Math.abs((last+first)/width-1)>.045)return null;
 const top=rows.findIndex(n=>n>width*.06),bottom=rows.findLastIndex(n=>n>width*.06)+2;
 return {x:first/width,w,top:top/height,bottom:bottom/height,footer:footer(data,offset,width,height,first,last)};
}
function detect(samples){
 const good=samples.map(s=>s.inset).filter(v=>v?.w);
 if(good.length<3||good.length<samples.length*.65)return null;
 const q=(key,n)=>good.map(v=>v[key]).sort((a,b)=>a-b)[Math.floor(n*good.length)];
 const w=q('w',.7),x=(1-w)/2;
 const y=Math.max(0,Math.min(.18,q('top',.15)-.01));
 let bottom=Math.min(1,Math.max(.82,q('bottom',.85)+.01));
 const bars=good.map(v=>v.footer).filter(Number.isFinite).sort((a,b)=>a-b);
 const edge=bars[Math.floor(bars.length/2)];
 if(bars.filter(v=>Math.abs(v-edge)<.012).length>=.8*samples.length)bottom=Math.min(bottom,edge);
 return {x,w,y,h:bottom-y};
}
// Never use one fixed crop for a phone video followed by a wide shot.
function brokenScene(samples){
 const count=samples.filter(s=>s.inset?.w).length;
 if(count<3)return false;
 return !detect(samples)||samples[0].inset?.blank||samples.at(-1).inset?.blank||
  samples.some((s,i)=>i>0&&!s.inset?.w&&!samples[i-1].inset?.w);
}

// A mirrored phone can have a webcam and chat across the upper gutters.
// Measure the phone and webcam separately. A narrow bright strip, a dark
// desktop, or a face alone must not establish either panel.
function callPanels(data,offset,width,height){
 if(width<256||height<128||width/height<1.4||offset+width*height*3>data.length)return;
 const brightness=(x,y)=>{
  const i=offset+(y*width+x)*3;
  return data[i]+data[i+1]+data[i+2];
 };
 const lit=(x,y)=>brightness(x,y)>54;
 // Ignore chat above the phone gutters and controls at the extreme sides.
 // A second replay in either gutter would be lost in a two-panel crop.
 const allowed=Math.ceil(width*.25/8)*Math.ceil(height*.5/8)*.02;
 let noise=0;
 for(let y=Math.floor(height*.4);y<height*.9;y+=8){
  for(let x=Math.floor(width*.08);x<width*.33;x+=8){
   if((lit(x,y)||lit(width-1-x,y))&&++noise>allowed)return;
  }
 }
 function edge(right){
  const d=right?-1:1;
  let partial;
  for(let col=Math.ceil(width*.34);col<=width*.39;col++){
   const x=right?width-1-col:col;
   let rise=0,top=0,bottom=0,noise=0;
   for(let y=2;y<height-2;y+=2){
    if(lit(x-2*d,y)||lit(x-8*d,y))noise++;
    // Exclude the faint halo that downsampling can leave one pixel out.
    const here=brightness(x,y),inside=brightness(x+d,y);
    if(here<=54||inside<=54||here<inside*.55)continue;
    rise++;
    if(y<height*.16)top++;
    if(y>height*.65)bottom++;
   }
   if(noise>=height*.025)continue;
   if(rise>height*.2&&top>height*.04&&bottom>height*.025)return {col};
   if(rise>height*.07&&(top>height*.04||bottom>height*.025))partial??={col,partial:true};
  }
  return partial;
 }
 const l=edge(false),r=edge(true);
 if(!l||!r||l.partial&&r.partial)return;
 const left=l.col,right=r.col;
 const partial=!!(l.partial||r.partial);
 if(Math.abs(left-right)>(partial?0:width*.009))return;
 // Measure the side first. A dark shirt can hide half the webcam base,
 // so test the horizontal step over its entire measured width.
 function corner(mirror){
  const pixel=(x,y)=>lit(mirror?width-1-x:x,y);
  for(let x=Math.ceil(width*.17);x<width*.31;x++){
   let side=0,outside=0;
   for(let y=2;y<height*.35;y++){
    if(pixel(x-1,y))side++;
    if(pixel(x+1,y)||pixel(x+5,y))outside++;
    if(y<height*.17||side<y*.55||outside>y*.06)continue;
    let base=0,below=0;
    for(let j=2;j<x-2;j++){
     if(pixel(j,y-1))base++;
     if(pixel(j,y+1)||pixel(j,y+5))below++;
    }
    if(base>x*.3&&below<x*.05)return {right:mirror,w:x/width,h:y/height};
   }
  }
 }
 const a=corner(false),b=corner(true);
 if((!a&&!b)||(a&&b))return;
 // Verify the lower phone image across the shot, including dark frames.
 let tail=0,checked=0;
 for(let y=Math.floor(height*.86);y<height*.98;y+=4){
  for(let x=left;x<width-right;x+=4){
   if(lit(x,y))tail++;
   checked++;
  }
 }
 return {...(a||b),margin:(Math.min(left,right)-1)/width,tall:tail>checked*.15,partial};
}

// Undefined leaves unrelated streamer footage alone. Once both speakers
// and panels establish a call, any screen switch must retain the wide shot.
function callFraming(clip,samples,ratio,bands,bracketed=false){
 // Exporting or renaming marks the project protected against cleanup.
 // Only explicit framing decisions should disable the automatic layout.
 // An automatic 1 Hz scene can mistake the phone's self-view for a group.
 const scene=clip.autoGenerated===true&&typeof clip.groupScene==='boolean';
 if(clip.preset!=='viral-streamer'||clip.layout!=='viral'||clip.fitInset===false||
    !scene&&(clip.hostCamera===null||clip.groupScene)||
    clip.manual||clip.manualCrop||clip.locked||clip.keepOriginalEdit||
    clip.locks?.layout||clip.locks?.camera||clip.locks?.gameplay||
    clip.frameLayers||clip.camera||clip.tracking||clip.stageTrack||clip.inset||clip.shared||
    clip.keepScreen||clip.preserveScreen||clip.narrative?.preserveScreen||clip.screenReaction||clip.privacyReview||
    clip.private||clip.sensitive||(clip.cropX??.5)!==.5||(clip.cropY??.5)!==.5||(clip.zoom??1)!==1||
    (clip.outputRatio??'9:16')!=='9:16'||!(ratio>=1.5&&ratio<=2.1))return;
 // On re-export the source range may have moved away from a verified call.
 // Keep the full frame instead of treating its desktop as a game.
 const fallback=clip.storyEdit?.visual==='call'?null:undefined;
 if(!samples?.length)return fallback;
 const guest=f=>f.score>=.78&&f.h>=.16&&f.y>=.2&&Math.abs(f.x-.5)<.12;
 const confirmed=samples.filter(s=>s.callPanels&&s.faces.some(guest)&&
  s.faces.some(f=>f.x<s.callPanels.margin||f.x>1-s.callPanels.margin));
 if(confirmed.length<3)return fallback;
 const {right,w,h,margin}=confirmed[0].callPanels;
 const n=samples.length;
 // Only between two independently checked full shots: a brief answer must
 // show both faces and the complete panel in every sample, with no gaps.
 if(n<12&&(!bracketed||n<6||confirmed.length!==n||samples.some(s=>!s.callPanels.tall||s.callPanels.partial)))return null;
 if(!(Math.abs(n-4*(clip.end-clip.start))<1)||
    samples.filter(s=>s.callPanels?.tall).length<n*.5||w*ratio/h<1.4||w*ratio/h>2.05)return null;
 let sw=w,sh=h,x=margin,partial=0;
 for(const [i,{callPanels:p}] of samples.entries()){
  if(!p||p.right!==right||Math.abs(p.w-w)>.008||Math.abs(p.h-h)>.01||Math.abs(p.margin-margin)>.006)return null;
  // A shadow may shorten one straight edge for one sample. Still require
  // a measured step at the same column between two complete observations.
  if(p.partial&&(!p.tall||++partial>Math.ceil(n*.03)||samples[i-1]?.callPanels?.partial||
     p.margin!==samples[i-1]?.callPanels?.margin||p.margin!==samples[i+1]?.callPanels?.margin))return null;
  sw=Math.min(sw,p.w);
  sh=Math.min(sh,p.h);
  x=Math.min(x,p.margin);
 }
 const F=require('../public/framing'),anchor=clip.hostCamera;
 const camera=F.fitBox({x:right?1-sw:0,y:0,w:sw,h:sh},ratio,bands);
 const host=F.host(samples,ratio);
 if(!host||anchor&&(Math.abs((anchor.cx??anchor.x+anchor.w/2)-host.cx)>.08||
    Math.abs((anchor.cy??anchor.y+anchor.h/2)-host.cy)>.12))return null;
 let hosts=0,missing=0,bridged=0,absent=0,moving=0,reacting=0,clipped=0,priorHost;
 for(const {faces,motion,callPanels} of samples){
  const outside=faces.filter(f=>f.x<x||f.x>1-x);
  const f=outside[0],visible=faces.some(guest);
  const activity=motion?.slice(right?12:0,right?16:4);
  const quiet=activity?.length===4&&activity.every(v=>v<.03);
  if(outside.length>1||callPanels.partial&&!f)return null;
  if(f){
   // Check every observed host against the actual crop used by the editor
   // and renderer. A guest in the phone's own self-view is never the host.
   if(!(f.score>=.72&&f.h>=.05&&f.w>0&&f.x-f.w*.65>=camera.x&&f.x+f.w*.65<=camera.x+camera.w&&
        f.y-f.h*.65>=camera.y&&f.y+f.h*.65<=camera.y+camera.h))return null;
   // A hand over the mouth can hide the host for several seconds.
   // Bridge only an interior gap with a quiet camera and overlapping faces.
   if(missing>8&&(!priorHost||!quiet||Math.abs(priorHost.x-f.x)>Math.min(priorHost.w,f.w)/2||
      Math.abs(priorHost.y-f.y)>Math.min(priorHost.h,f.h)/2))return null;
   if(missing>8)bridged+=missing;
   priorHost=f;
   hosts++;
   missing=0;
  }else{
   if(!visible||!quiet)priorHost=null;
   if(++missing>16)return null;
  }
  if(visible)absent=0;
  else if(++absent>8)return null;
  if(faces.some(g=>guest(g)&&(Math.abs(g.x-.5)+g.w/2>.51-x||Math.abs(g.y-.5)+g.h/2>.51)))clipped++;
  if(motion?.slice(6,10).some(v=>v>.01))moving++;
  if(activity?.some(v=>v>.003))reacting++;
 }
 // A trimmed edit can make a single supported obstruction disproportionately
 // long. Exclude only the verified interval, capped at 10% of the timeline.
 const observed=n-Math.min(bridged,n*.1);
 if(missing>8||hosts<observed*.7||confirmed.length<observed*.6||moving<n*.2||reacting<n*.1)return null;
 return {camera,inset:{x,y:0,w:1-2*x,h:1},sourceClipped:clipped>=4};
}
module.exports={classify,detect,brokenScene,callPanels,callFraming};
