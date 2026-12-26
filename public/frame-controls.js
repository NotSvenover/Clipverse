(() => {
 'use strict';
 const editor=window.cvEditor,F=window.clipFraming;
 if(!editor||!F)return;
 const {video,canvas}=editor,stage=document.getElementById('previewStage');
 const panel=document.createElement('details'),guide=document.createElement('div');
 const legacy=document.getElementById('hvFrame'),legacyCrop=document.getElementById('adjustCam').closest('details');
 const layoutChoice=document.querySelector('[data-setting="layout"]'),layoutHint=document.createElement('small');
 const cameraChoices=[layoutChoice,...legacy.querySelectorAll('[data-side],[data-cam-order]'),document.getElementById('adjustCam')];
 layoutHint.textContent='Ontgrendel de camera bij Versies om de beeldindeling te wijzigen.';
 layoutHint.hidden=true;
 layoutChoice.after(layoutHint);
 const names={camera:'Facecam',gameplay:'Spel / beeld'};
 const by=id=>panel.querySelector('#'+id);
 const fields=[['x','Links',0,1080],['y','Boven',0,1920],['w','Breedte',64,1080],['h','Hoogte',64,1920],
  ['sx','Links',0,98],['sy','Boven',0,98],['sw','Breedte',2,100],['sh','Hoogte',2,100]];
 function inputs(list){
  return list.map(([name,label,min,max])=>'<label>'+label+'<input type="number" min="'+min+'" max="'+max+
   '" step="'+(name.startsWith('s')?'.0001':'2')+'" data-frame-field="'+name+'" aria-label="'+
   (name.startsWith('s')?'Bron in procenten · ':'Beeldlaag in pixels · ')+label+'"></label>').join('');
 }
 panel.id='frameControls';
 panel.innerHTML=`
  <summary>Beeld verplaatsen</summary>
  <p id="frameNotice" role="status"></p>
  <div id="frameTools">
   <label>Pas aan voor<select id="frameScope"><option value="all">Hele clip</option><option value="part">Dit shot</option></select></label>
   <div id="frameEdit">
    <div class="framePair"><button type="button" data-frame-layer="camera">Facecam</button><button type="button" data-frame-layer="gameplay">Spel / beeld</button></div>
    <div class="framePair"><button type="button" id="frameHide">Verberg</button><button type="button" id="frameReset">Herstel laag</button></div>
    <label>Sleep in beeld<select id="frameAction"><option value="move">Laag verplaatsen</option><option value="pan">Uitsnede schuiven</option></select></label>
    <small>Sleep de hoeken om te schalen. Gebruik de pijltjes voor kleine stappen.</small>
    <details><summary>Precies instellen</summary>
     <p>Laag in pixels</p><div class="framePair">${inputs(fields.slice(0,4))}</div>
     <p>Bron in procenten</p><div class="framePair">${inputs(fields.slice(4))}</div>
     <label class="inline"><input type="checkbox" id="frameFit"> Hele uitsnede zichtbaar</label>
     <label>Achtergrond<select id="frameBackground"><option value="black">Zwart</option><option value="blur">Vervaagd</option></select></label>
    </details>
    <button type="button" id="frameGroup">Toon groep</button>
    <div class="framePair"><button type="button" id="framePair">Camera boven</button><button type="button" id="frameBelow">Camera onder</button></div>
    <button type="button" id="frameRestore">Herstel indeling</button>
   </div>
   <div id="frameTrack" hidden>
    <label>Focus links → rechts (%)<input type="number" min="0" max="100" step=".1" id="frameCenter"></label>
    <label class="inline"><input type="checkbox" id="frameCut"> Direct wisselen</label>
    <small>Sleep in de video om de focus te verplaatsen. Kies ‘Dit shot’ na een knip.</small>
    <button type="button" id="frameFollow">Opnieuw automatisch volgen</button>
   </div>
  </div>`;
 legacy.after(panel);
 guide.id='frameOutline';guide.hidden=true;guide.setAttribute('aria-hidden','true');
 guide.innerHTML='<i></i><i></i><i></i><i></i>';stage.append(guide);
 canvas.tabIndex=0;
 canvas.setAttribute('aria-label','Montagebeeld. Selecteer een laag en gebruik de pijltjestoetsen.');
 let state=null,selected=null,drag=null,painted=null;
 const clamp=(n,min,max)=>Math.min(max,Math.max(min,n));
 const visible=s=>s.selected&&!s.layers[s.selected].hidden;
 function deselect(){selected=null;guide.hidden=true;painted=null;}
 function message(text){by('frameNotice').textContent=text;}
 function hint(s){
  if(!s.portrait)return 'Vrij plaatsen is beschikbaar in 9:16. Andere formaten tonen de hele bron.';
  if(!s.part)return 'Zet de afspeelkop binnen een geselecteerd shot.';
  if(s.locked)return 'Ontgrendel de beeldlaag om die te bewerken.';
  if(s.track)return 'Volg de spreker of kies zelf een vaste focus.';
  if(s.frame.shots.length&&by('frameScope').value==='all')return 'Hele clip vervangt de wijzigingen aan deze laag in losse shots.';
  return s.layers[s.selected].hidden?names[s.selected]+' is verborgen.':'Tik een laag aan of sleep in het beeld.';
 }
 function paint(s){
  const showGuide=selected&&visible(s)&&s.portrait&&!s.track&&video.paused&&s.part&&panel.open;
  guide.hidden=!showGuide;
  if(showGuide){
   const p=s.layers[s.selected];
   const w=canvas.clientWidth,h=canvas.clientHeight,scale=Math.min(w/1080,h/1920);
   Object.assign(guide.style,{left:(w/2+(p.x-540)*scale)+'px',top:(h/2+(p.y-960)*scale)+'px',
    width:p.w*scale+'px',height:p.h*scale+'px'});
  }
  if(painted&&painted.doc===s.doc&&painted.part===s.part&&painted.layout===s.layout&&painted.selected===s.selected&&
    painted.shot===s.shot&&painted.trackCenter===s.trackCenter&&painted.open===panel.open&&painted.locked===s.locked)return;
  painted=s;
  legacy.classList.toggle('frameReplaced',s.custom||panel.open);
  legacyCrop?.classList.toggle('frameReplaced',s.custom||panel.open);
  by('frameTools').hidden=!s.portrait||!s.part;
  by('frameTrack').hidden=!s.track;by('frameEdit').hidden=s.track;
  by('frameScope').options[1].disabled=s.doc.segments.length<2;
  if(s.doc.segments.length<2)by('frameScope').value='all';
  message(hint(s));
  if(document.activeElement!==by('frameCenter'))by('frameCenter').value=+(s.trackCenter*100).toFixed(2);
  by('frameCenter').disabled=by('frameCut').disabled=s.locked;
  by('frameFollow').disabled=!s.doc.stageTrack||s.locked;
  by('frameRestore').hidden=!s.custom;
  if(s.track||!s.portrait)return;
  const p=s.layers[s.selected];
  for(const button of panel.querySelectorAll('[data-frame-layer]'))button.setAttribute('aria-pressed',String(button.dataset.frameLayer===s.selected));
  by('frameHide').textContent=p.hidden?'Toon laag':'Verberg laag';
  by('frameHide').disabled=s.locked||!p.hidden&&s.layers[s.selected==='camera'?'gameplay':'camera'].hidden;
  for(const input of panel.querySelectorAll('[data-frame-field]')){
   const key=input.dataset.frameField;
   input.value=key.startsWith('s')?+(p[key]*100).toFixed(4):p[key];
   input.disabled=p.hidden||s.locked;
  }
  by('frameFit').checked=p.fit;by('frameFit').disabled=s.locked||p.hidden;
  by('frameBackground').value=s.layers.background;
  by('frameReset').disabled=s.locked||!s.custom;
 }
 function prepare(info){
  const {doc,layout,clip,t,elapsed,camera,inset,shared,gold,tracking}=info;
  if(state?.clip.id!==clip.id){deselect();drag=null;by('frameScope').value='all';by('frameAction').value='move';}
  const ratio=video.videoWidth/video.videoHeight,custom=F.activeLayers(doc);
  const base=F.layoutModes.includes(layout)?layout:'blur';
  const initial=custom?doc.frameLayers.initial:F.initialLayers({...doc,layout:base,camera,inset,shared},ratio,gold);
  const frame=custom?doc.frameLayers:{layout:base,origin:doc.layout,...initial,initial,shots:[]};
  const layers=F.layersAt(frame,t);
  const part=doc.segments.find(p=>p.start<=t&&t<p.end);
  const key=selected||(layers.camera.hidden?'gameplay':'camera'),track=layout==='track';
  const locked=Boolean(doc.locks?.layout||doc.locks?.[track?'camera':key]);
  state={...info,ratio,frame,custom,layers,part,selected:key,track,locked,
   shot:frame.shots.find(p=>p.start<=t&&t<p.end),portrait:!doc.outputRatio||doc.outputRatio==='9:16',
   trackCenter:track?F.trackAt(tracking,elapsed):.5};
  paint(state);
 }
 function editFrame(s,changes){
  const part=by('frameScope').value==='part'?s.part:null;
  if(!s.part||!s.portrait)return null;
  if(s.doc.locks?.layout||Object.keys(changes).some(k=>s.doc.locks?.[k])){
   message('Ontgrendel de laag om die te bewerken.');return null;
  }
  const frame=F.override(s.frame,changes,part);
  if(!frame){message('Te veel verschillende uitsneden. Herstel een shot.');return null;}
  if([frame,...frame.shots].some(x=>(x.camera??frame.camera).hidden&&(x.gameplay??frame.gameplay).hidden)){
   message('Houd minstens één laag zichtbaar in elk shot.');return null;
  }
  return {...s.doc,layout:frame.layout,frameLayers:frame};
 }
 function editFocus(s,value){
  if(s.locked||!s.part||!s.portrait)return null;
  const speed=s.doc.speed??1;
  const duration=s.doc.segments.reduce((sum,p)=>sum+p.end-p.start,0)/speed;
  const part=by('frameScope').value==='part'?s.part:null;
  const start=part?Math.max(0,s.elapsed-(s.t-part.start)/speed):0;
  const end=part?start+(part.end-part.start)/speed:duration;
  const stageTrack=F.editTrack(s.tracking,start,duration,value,by('frameCut').checked,end);
  return {...s.doc,layout:'track',stageTrack};
 }
 function apply(changes){
  if(!state||editor.activeDraft()!==state.doc)return;
  video.pause();
  const next=editFrame(state,changes);
  if(next)editor.commit(next);
 }
 function update(key,value){
  if(!state)return;
  const which=state.selected;
  apply({[which]:F.layer({...state.layers[which],[key]:value})});
 }
 function pick(key){
  selected=key;panel.open=true;painted=null;editor.drawFrame();
 }
 for(const button of panel.querySelectorAll('[data-frame-layer]'))button.onclick=()=>pick(button.dataset.frameLayer);
 for(const input of panel.querySelectorAll('[data-frame-field]'))input.onchange=()=>{
  const key=input.dataset.frameField;
  if(!Number.isFinite(input.valueAsNumber)){painted=null;editor.drawFrame();return;}
  update(key,input.valueAsNumber/(key.startsWith('s')?100:1));
  painted=null;editor.drawFrame();
 };
 by('frameFit').onchange=e=>update('fit',e.target.checked);
 by('frameBackground').onchange=e=>apply({background:e.target.value});
 by('frameHide').onclick=()=>update('hidden',!state.layers[state.selected].hidden);
 by('frameReset').onclick=()=>apply({[state.selected]:by('frameScope').value==='part'?null:state.frame.initial[state.selected]});
 by('frameGroup').onclick=()=>{
  const layers=F.initialLayers({layout:'blur'},state.ratio);
  apply({...layers,camera:{...state.layers.camera,hidden:true}});
  pick('gameplay');
 };
 function pair(gameTop){
  const layers=F.initialLayers({...state.doc,layout:'camera',camera:state.camera||state.clip.hostCamera,gameTop},state.ratio,state.gold);
  // Flipping an existing split must keep its two independent source crops.
  if(state.custom&&!state.layers.camera.hidden&&!state.layers.gameplay.hidden){
   for(const name of ['camera','gameplay']){
    const {sx,sy,sw,sh,fit}=state.layers[name];
    Object.assign(layers[name],{sx,sy,sw,sh,fit});
   }
   layers.background=state.layers.background;
  }
  apply(layers);pick('camera');
 }
 by('framePair').onclick=()=>pair(false);
 by('frameBelow').onclick=()=>pair(true);
 by('frameRestore').onclick=()=>{
  if(!state?.custom||state.doc.locks?.layout||state.doc.locks?.camera||state.doc.locks?.gameplay)return message('Ontgrendel de beeldlagen om de indeling te herstellen.');
  deselect();editor.editDoc(doc=>{doc.layout=state.frame.origin||doc.layout;doc.frameLayers=null;});
 };
 by('frameScope').onchange=()=>{painted=null;editor.drawFrame();};
 by('frameCenter').onfocus=()=>video.pause();
 by('frameCenter').onchange=e=>{
  if(!Number.isFinite(e.target.valueAsNumber)){painted=null;editor.drawFrame();return;}
  const next=editFocus(state,e.target.valueAsNumber/100);
  if(next)editor.commit(next);
 };
 by('frameFollow').onclick=()=>{
  if(state.locked)return message('Ontgrendel de camera om de focus te wijzigen.');
  editor.editDoc(doc=>{doc.stageTrack=null;});
 };
 panel.ontoggle=()=>{
  if(panel.open&&stage.dataset.mode!=='edit')document.querySelector('#previewModes [data-mode=edit]').click();
  if(!panel.open)deselect();
  editor.drawFrame();
 };

 function anchor(event){
  const rect=canvas.getBoundingClientRect();
  const scale=Math.min(rect.width/1080,rect.height/1920);
  return {x:(event.clientX-rect.left-rect.width/2)/scale+540,y:(event.clientY-rect.top-rect.height/2)/scale+960,scale};
 }
 function handle(p,at){
  const hit=Math.min(13/at.scale,p.w/3,p.h/3);
  const x=Math.abs(at.x-p.x)<hit?'l':Math.abs(at.x-p.x-p.w)<hit?'r':'';
  const y=Math.abs(at.y-p.y)<hit?'t':Math.abs(at.y-p.y-p.h)<hit?'b':'';
  return x&&y?x+y:'';
 }
 function transform(p,dx,dy,corner,pan){
  if(corner){
   const left=corner.includes('l'),top=corner.includes('t');
   const maxW=left?p.x+p.w:1080-p.x,maxH=top?p.y+p.h:1920-p.y;
   const w=clamp(p.w+(left?-dx:dx),64,maxW),h=clamp(p.h+(top?-dy:dy),64,maxH);
   return F.layer({...p,x:left?p.x+p.w-w:p.x,y:top?p.y+p.h-h:p.y,w,h});
  }
  if(pan)return F.layer({...p,sx:p.sx-dx*p.sw/p.w,sy:p.sy-dy*p.sh/p.h});
  return F.layer({...p,x:p.x+dx,y:p.y+dy});
 }
 function pointer(event,enabled){
  if(event.type==='pointerdown'){
   if(!enabled||!state?.part||!state.portrait||event.button!==0||drag||state.doc!==editor.activeDraft())return;
   const at=anchor(event);
   let corner='';
   if(selected&&!guide.hidden)corner=handle(state.layers[selected],at);
   const target=corner?selected:['camera','gameplay'].find(k=>{
    // Keep handles on the editable frame, but let clicks through its transparent margins.
    const layer=state.layers[k],p=layer.fit?F.placed(layer,state.ratio):layer;
    return !p.hidden&&at.x>=p.x&&at.x<=p.x+p.w&&at.y>=p.y&&at.y<=p.y+p.h;
   });
   if(!target){deselect();return;}
   video.pause();
   pick(target);canvas.focus({preventScroll:true});
   if(state.locked)return;
   event.preventDefault();
   const pan=event.shiftKey||by('frameAction').value==='pan';
   drag={start:state,at,corner,pan,id:event.pointerId};
   canvas.setPointerCapture(event.pointerId);
   return;
  }
  if(!drag||drag.id!==event.pointerId)return;
  const {start,at,corner,pan}=drag;
  if(!enabled||start.doc!==editor.activeDraft()||event.type==='pointercancel'||event.type==='lostpointercapture'){
   drag=null;editor.drawFrame();return;
  }
  if(event.type==='pointermove'){
   const point=anchor(event),dx=point.x-at.x,dy=point.y-at.y;
   if(!drag.next&&Math.hypot(dx,dy)*at.scale<2)return;
   if(start.track){
    const span=Math.min(1,(start.doc.titlePlacement==='stage'?1080/1320:9/16)/start.ratio);
    if(span>=1)return message('De bron vult de hele breedte.');
    const center=clamp(start.trackCenter-dx*span/1080,span/2,1-span/2);
    drag.next=editFocus(start,center);
   }else{
    const p=start.layers[start.selected],next=transform(p,dx,dy,corner,pan);
    if(JSON.stringify(p)===JSON.stringify(next)){
     drag.next=null;editor.drawFrame();message(pan?'Verklein de bronuitsnede om te schuiven.':'Sleep een hoek om de laag eerst kleiner te maken.');return;
    }
    drag.next=editFrame(start,{[start.selected]:next});
   }
   editor.drawFrame();
  }else if(event.type==='pointerup'){
   const next=drag.next;drag=null;
   if(next)editor.commit(next);
  }
 }
 canvas.addEventListener('keydown',event=>{
  if(event.key==='Escape'){drag=null;deselect();editor.drawFrame();return;}
  if(!state||!selected||stage.dataset.mode!=='edit'||state.locked||!state.part||state.track||!visible(state))return;
  const step=event.shiftKey?20:2;
  const delta={ArrowLeft:[-step,0],ArrowRight:[step,0],ArrowUp:[0,-step],ArrowDown:[0,step]}[event.key];
  if(!delta)return;
  event.preventDefault();event.stopPropagation();
  apply({[selected]:transform(state.layers[selected],...delta,'',by('frameAction').value==='pan')});
 });
 window.addEventListener('cv-editor-paint',()=>{
  const cameraLocked=Boolean(editor.activeDraft()?.locks?.camera);
  for(const control of cameraChoices)control.disabled=cameraLocked;
  layoutHint.hidden=!cameraLocked;
  if(state?.clip.id!==editor.currentClip()?.id){
   state=null;deselect();drag=null;panel.open=false;
   by('frameTools').hidden=true;message('Open de bewerkte video om de positie aan te passen.');
   legacy.classList.remove('frameReplaced');legacyCrop?.classList.remove('frameReplaced');
  }
 });
 document.getElementById('previewModes')?.addEventListener('click',()=>{
  if(stage.dataset.mode!=='edit'){panel.open=false;deselect();drag=null;}
 });
 window.addEventListener('resize',()=>{if(state&&!guide.hidden)paint(state);});
 window.cvFrames={prepare,pointer,deselect,preview:()=>drag?.start.doc===editor.activeDraft()?drag?.next:null};
 if(editor.activeDraft())editor.drawFrame();
})();
