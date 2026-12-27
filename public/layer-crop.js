// Coordinates refer to the unscaled decoded image after orientation and before
// pixel aspect correction. Canvas previews may use a much smaller proxy.
(()=>{
 'use strict';
 const even=v=>Math.round(v/2)*2;
 const clamp=(n,lo,hi)=>Math.max(lo,Math.min(hi,n));
 const keys=['left','top','width','height'];
 const whole=n=>Number.isSafeInteger(n)&&n>=2&&n<=65536;
 const sizeOK=m=>whole(m?.width)&&whole(m?.height);
 const err='Kies een uitsnede binnen het bronbeeld, met even pixels.';
 function validate(value,media){
  if(!value||typeof value!=='object'||Array.isArray(value))throw Error(err);
  const {sourceWidth,sourceHeight,left,top,width,height}=value;
  if(!whole(sourceWidth)||!whole(sourceHeight)||!whole(width)||!whole(height)||
     !keys.every(k=>Number.isInteger(value[k])&&value[k]>=0&&value[k]%2===0)||
     width>sourceWidth-left||height>sourceHeight-top)throw Error(err);
  if(media&&(sourceWidth!==media.width||sourceHeight!==media.height))
   throw Error('De afmetingen van de bron zijn veranderd. Kies de uitsnede opnieuw.');
  return {sourceWidth,sourceHeight,left,top,width,height};
 }
 function bounds(m){
  if(!sizeOK(m))throw Error('De afmetingen van dit beeld zijn onbekend.');
  return {sourceWidth:m.width,sourceHeight:m.height,left:0,top:0,width:m.width-m.width%2,height:m.height-m.height%2};
 }
 function full(r){
  return !r.left&&!r.top&&r.width===r.sourceWidth-r.sourceWidth%2&&r.height===r.sourceHeight-r.sourceHeight%2;
 }
 // Round the translated edges once, relative to the beginning of a gesture.
 function move(base,edge,dx,dy){
  const r={...base},w=base.sourceWidth-base.sourceWidth%2,h=base.sourceHeight-base.sourceHeight%2;
  dx=even(dx);dy=even(dy);
  if(edge==='move'){
   r.left=clamp(r.left+dx,0,w-r.width);r.top=clamp(r.top+dy,0,h-r.height);
  }else{
   if(edge.includes('w')){
    const right=r.left+r.width;r.left=clamp(r.left+dx,0,right-2);r.width=right-r.left;
   }else if(edge.includes('e'))r.width=clamp(r.width+dx,2,w-r.left);
   if(edge.includes('n')){
    const bottom=r.top+r.height;r.top=clamp(r.top+dy,0,bottom-2);r.height=bottom-r.top;
   }else if(edge.includes('s'))r.height=clamp(r.height+dy,2,h-r.top);
  }
  return validate(r);
 }
 function project(crop,m,vw,vh){
  const r=validate(crop,m);
  const x=vw/r.sourceWidth,y=vh/r.sourceHeight;
  return {sx:r.left*x,sy:r.top*y,sw:r.width*x,sh:r.height*y,w:r.width*(m.sar||1),h:r.height};
 }
 const geometry={validate,bounds,full,move,project,sizeOK};
 if(typeof module!=='undefined'&&module.exports){module.exports=geometry;return;}
 window.cvLayerCrop={...geometry,open};
 function open({media,crop,url,from,to,at,kind,apply,load}){
  if(document.querySelector('#cvCrop'))return;
  const base=bounds(media);
  const origin={width:media.width,height:media.height};
  if(![from,to,at].every(Number.isFinite)||to<=from||from<0||to>media.duration+.002)
   throw Error('Kies een fragment dat binnen de bron past.');
  let region=crop?validate(crop,media):base,drag=null,valid=true,loaded=false;
  const modal=document.createElement('dialog');
  modal.id='cvCrop';modal.setAttribute('aria-labelledby','cvCropTitle');
  modal.innerHTML=`
   <header><div><small></small><h2 id="cvCropTitle">Beeld bijsnijden</h2></div>
    <button class="cvCropBack" type="button" aria-label="Sluiten zonder opslaan">×</button></header>
   <div class="cvCropBody">
    <p id="cvCropHelp">Sleep een hoek om te knippen. Sleep het kader om te verplaatsen.</p>
    <div class="cvCropStage">
     <video muted playsinline preload="auto" aria-hidden="true"></video>
     <div class="cvCropArea">
      <button type="button" data-edge="move" aria-label="Kader verplaatsen met de pijltjestoetsen" aria-describedby="cvCropHelp"></button>
      <button type="button" data-edge="nw" aria-label="Hoek linksboven aanpassen"></button>
      <button type="button" data-edge="ne" aria-label="Hoek rechtsboven aanpassen"></button>
      <button type="button" data-edge="sw" aria-label="Hoek linksonder aanpassen"></button>
      <button type="button" data-edge="se" aria-label="Hoek rechtsonder aanpassen"></button>
     </div>
    </div>
    <label class="cvCropSeek">Bekijk moment<input type="range" min="0" step="any" value="0" aria-label="Ander moment bekijken"><output></output></label>
    <div class="cvCropTools">
     <button type="button" data-full>Volledig beeld</button>
     <output aria-live="polite" data-size></output>
    </div>
    <details><summary>Precies instellen</summary>
     <div class="cvCropNumbers">
      <label>Links<input type="number" step="2" min="0" required></label>
      <label>Boven<input type="number" step="2" min="0" required></label>
      <label>Breedte<input type="number" step="2" min="2" required></label>
      <label>Hoogte<input type="number" step="2" min="2" required></label>
     </div>
     <small>Gebruik even pixels. Met Shift en de pijltjestoetsen verplaats je het kader in grotere stappen.</small>
    </details>
    <p role="status"></p>
   </div>
   <footer><button type="button" data-cancel>Annuleren</button><button type="button" data-ok>Toepassen</button></footer>`;
  const el=q=>modal.querySelector(q),area=el('.cvCropArea'),stage=el('.cvCropStage'),v=el('video');
  const msg=el('[role=status]'),accept=el('[data-ok]'),scrub=el('input[type=range]');
  const fields=[...modal.querySelectorAll('input[type=number]')];
  el('header small').textContent=kind==='replay'?'Herhaling':'Reactiebeeld';
  const aspect=media.width*(media.sar||1)/media.height;
  stage.style.aspectRatio=String(aspect);stage.style.setProperty('--sWidth',aspect*44+'dvh');
  function paint(value,write=true){
   region=value;valid=true;
   if(loaded)msg.textContent='';
   area.classList.toggle('cvCropSmall',region.width/base.sourceWidth<.33||region.height/base.sourceHeight<.42);
   area.style.left=100*region.left/base.sourceWidth+'%';area.style.top=100*region.top/base.sourceHeight+'%';
   area.style.width=100*region.width/base.sourceWidth+'%';area.style.height=100*region.height/base.sourceHeight+'%';
   if(write)fields.forEach((f,i)=>{f.value=region[keys[i]]});
   el('[data-size]').value=(full(region)?media.width+' × '+media.height:region.width+' × '+region.height)+' px';
   accept.disabled=!loaded;
  }
  function stop(){
   window.removeEventListener('hashchange',leave);
   delete v.dataset.loadId;
   v.onloadedmetadata=v.onloadeddata=v.onseeked=v.onerror=null;
   v.pause();v.removeAttribute('src');v.load();modal.remove();
  }
  const leave=()=>modal.close();
  window.addEventListener('hashchange',leave);
  modal.addEventListener('close',stop,{once:true});
  el('[data-cancel]').onclick=el('.cvCropBack').onclick=()=>modal.close();
  el('[data-full]').onclick=()=>paint(base);
  accept.onclick=()=>{
   if(!valid||!loaded)return;
   try{apply(full(region)?undefined:validate(region,media));modal.close()}
   catch(e){msg.textContent=e.message}
  };
  fields.forEach((f,i)=>{
   f.max=String((i%2?base.height:base.width)-(i<2?2:0));
   f.oninput=()=>{
    try{paint(validate({...base,...Object.fromEntries(fields.map((n,k)=>[keys[k],n.valueAsNumber]))},media),false)}
    catch{valid=false;accept.disabled=true;msg.textContent=err}
   };
  });
  const dir={ArrowUp:[0,-1],ArrowDown:[0,1],ArrowLeft:[-1,0],ArrowRight:[1,0]};
  area.onkeydown=e=>{
   const vector=dir[e.key],key=e.target.dataset.edge;
   if(!Array.isArray(vector)||!key||e.metaKey||e.ctrlKey||e.altKey)return;
   e.preventDefault();
   const step=e.shiftKey?20:2;paint(move(region,key,vector[0]*step,vector[1]*step));
  };
  area.onpointerdown=e=>{
   const edge=e.target.dataset.edge;
   if(!edge||drag||e.button!==0)return;
   const box=stage.getBoundingClientRect();
   drag={edge,id:e.pointerId,x:e.clientX,y:e.clientY,region,box};
   e.target.setPointerCapture(e.pointerId);
  };
  area.onpointermove=e=>{
   if(drag?.id!==e.pointerId)return;
   paint(move(drag.region,drag.edge,(e.clientX-drag.x)*media.width/drag.box.width,(e.clientY-drag.y)*media.height/drag.box.height));
  };
  area.onpointerup=area.onlostpointercapture=e=>{if(drag?.id===e.pointerId)drag=null;};
  area.onpointercancel=e=>{if(drag?.id===e.pointerId){paint(drag.region);drag=null}};
  function seek(){
   const t=Number(scrub.value);
   el('.cvCropSeek output').value=t.toLocaleString('nl-NL',{minimumFractionDigits:2,maximumFractionDigits:2})+' s';
   v.currentTime=from+t;
  }
  const fail=()=>{
   loaded=false;accept.disabled=true;scrub.disabled=true;
   msg.textContent='Geen voorbeeld beschikbaar. Controleer het bronbestand en de gekozen tijd.';
  };
  v.muted=true;scrub.disabled=true;
  v.onloadedmetadata=()=>{
   if(!Number.isFinite(v.duration)||from>=v.duration||to>v.duration+.1||
      origin.width!==media.width||origin.height!==media.height){fail();return;}
   scrub.max=String(Math.max(0,Math.min(to,v.duration)-from-.001));
   scrub.value=String(clamp(at-from,0,Number(scrub.max)));scrub.oninput=seek;
   seek();
  };
  v.onloadeddata=v.onseeked=()=>{
   if(!modal.open||v.readyState<2||v.currentTime<from-.001||v.currentTime>=to+.001)return;
   loaded=true;scrub.disabled=false;accept.disabled=!valid;
   if(valid)msg.textContent='';
  };
  msg.textContent='Voorbeeld laden…';
  paint(region);document.body.append(modal);modal.showModal();
  if(load)load(v,msg);
  else{v.onerror=fail;v.src=url;}
 }
})();
