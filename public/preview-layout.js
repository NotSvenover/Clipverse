// Match the output canvas, not the shape of the monitor. ASS anchor coordinates
// stay on the 1080 x 1920 script grid across all supported output sizes.
(()=>{
 'use strict';
 const ratios={'9:16':9/16,'16:9':16/9,'4:5':4/5,'4:3':4/3,'1:1':1};
 const even=n=>Math.max(2,2*Math.round(n/2));
 function size(ratio,source={}){
  const native=source.width*(source.sar||1)/source.height;
  const aspect=ratio==='original'&&Number.isFinite(native)&&native>0?native:ratios[ratio]||9/16;
  const w=even(960*Math.min(1,aspect)),h=even(960/Math.max(1,aspect));
  return {w,h,sx:w/540,sy:h/960};
 }
 // Round the overlay against the actual encoded raster, particularly for
 // low resolution videos displayed at several times their original size.
 function raster(doc,source={}){
  if(doc.outputRatio==='original'&&source.width>0&&source.height>0)
   return {w:even(source.width),h:even(source.height)};
  const aspect=ratios[doc.outputRatio]||9/16;
  const side=doc.outputSize||1080;
  return {w:even(side*Math.max(1,aspect)),h:even(side/Math.min(1,aspect))};
 }
 function point(x,y,bounds,canvas){
  const scale=Math.min(bounds.width/canvas.width,bounds.height/canvas.height);
  return {x:(x-bounds.left-bounds.width/2)*1080/(canvas.width*scale)+540,
   y:(y-bounds.top-bounds.height/2)*1920/(canvas.height*scale)+960};
 }
 // Color controls act on the base recording before the inserted media.
 function matrix(doc){
  const {brightness=0,contrast=1,saturation=1}=doc;
  if(!brightness&&contrast===1&&saturation===1)return '';
  const weights=[.299,.587,.114];
  const offset=((1-contrast)*112+255*brightness)/219;
  const values=[];
  for(let i=0;i<3;i++){
   for(let j=0;j<3;j++)values.push((i===j?saturation:0)+(contrast-saturation)*weights[j]);
   values.push(0,offset);
  }
  return [...values,0,0,0,1,0].join(' ');
 }
 if(typeof module==='object'&&module.exports){
  module.exports={size,raster,point,matrix};return;
 }
 const well=document.querySelector('#previewWell'),stage=document.querySelector('#previewStage');
 let ratio=0;
 function resize(){
  if(!ratio||!well.clientWidth)return;
  stage.style.setProperty('--cv-stage-height','min(100%, '+well.clientWidth/ratio+'px)');
 }
 if(window.ResizeObserver)new ResizeObserver(resize).observe(well);
 else window.addEventListener('resize',resize);
 function prepare(doc,canvas,source,comparison){
  const dims=size(doc.outputRatio,source);
  const {w,h}=dims;
  if(canvas.width!==w)canvas.width=w;
  if(canvas.height!==h)canvas.height=h;
  if(!comparison&&w/h!==ratio){
   ratio=w/h;
   stage.style.setProperty('--cv-aspect',w+'/'+h);
   resize();
  }
  return dims;
 }
 let colorFilter,cached,temporary;
 function previewColor(doc,key,value){
  temporary=doc?{doc,key,value}:null;
 }
 function colors(ctx,doc){
  if(ctx.filter===undefined)return;
  const values=matrix(temporary?.doc===doc?{...doc,[temporary.key]:temporary.value}:doc);
  if(!values)return;
  if(!colorFilter){
   const svg=tag=>document.createElementNS('http://www.w3.org/2000/svg',tag);
   const root=svg('svg'),filter=svg('filter');
   root.setAttribute('width','0');root.setAttribute('height','0');
   root.style.position='absolute';root.setAttribute('aria-hidden','true');
   filter.id='cvPreviewColor';filter.setAttribute('color-interpolation-filters','sRGB');
   colorFilter=svg('feColorMatrix');
   colorFilter.setAttribute('type','matrix');filter.append(colorFilter);
   root.append(filter);document.body.append(root);
  }
  if(cached!==values){
   colorFilter.setAttribute('values',values);cached=values;
  }
  ctx.save();ctx.filter='url(#cvPreviewColor)';ctx.drawImage(ctx.canvas,0,0);ctx.restore();
 }
 window.cvPreviewLayout={prepare,point,colors,previewColor,raster};
})();
