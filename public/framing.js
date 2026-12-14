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
 const api={manual,detect};
 if(typeof module!=='undefined')module.exports=api;
 else window.clipFraming=api;
})();
