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
  <div id="frameShots" hidden>
   <div class="frameJump">
    <button type="button" id="framePrev" aria-label="Vorig shot" title="Vorig shot"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg></button>
    <select id="frameShot" aria-label="Ga naar een shot"></select>
    <button type="button" id="frameNext" aria-label="Volgend shot" title="Volgend shot"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg></button>
   </div>
   <small id="frameShotTime"></small>
  </div>
  <p id="frameNotice" role="status"></p>
  <div id="frameTools">
   <label>Pas aan voor<select id="frameScope"><option value="all">Hele clip</option><option value="part">Dit shot</option><option value="segment" hidden disabled>Dit stuk</option></select></label>
   <div id="frameEdit">
    <div class="framePair"><button type="button" data-frame-layer="camera">Facecam</button><button type="button" data-frame-layer="gameplay">Spel / beeld</button></div>
    <button type="button" id="frameGroup">Toon groep</button>
    <div class="framePair"><button type="button" id="frameHide">Verberg</button><button type="button" id="frameReset">Herstel laag</button></div>
    <label>Sleep in beeld<select id="frameAction"><option value="move">Laag verplaatsen</option><option value="pan">Uitsnede schuiven</option></select></label>
    <small>Sleep de hoeken om te schalen. Gebruik de pijltjes voor kleine stappen.</small>
    <details><summary>Precies instellen</summary>
     <p>Laag in pixels</p><div class="framePair">${inputs(fields.slice(0,4))}</div>
     <p>Bron in procenten</p><div class="framePair">${inputs(fields.slice(4))}</div>
     <label class="inline"><input type="checkbox" id="frameFit"> Hele uitsnede zichtbaar</label>
     <label>Achtergrond<select id="frameBackground"><option value="black">Zwart</option><option value="blur">Vervaagd</option></select></label>
    </details>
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
 let state=null,selected=null,drag=null,painted=null,comparison=null;
 const scope=by('frameScope'),action=by('frameAction'),jump=by('frameShot');
 let chosenScope=false,chosenAction=false;
 const clamp=(n,min,max)=>Math.min(max,Math.max(min,n));
 const visible=s=>s.selected&&!s.layers[s.selected].hidden;
 function deselect(){selected=null;guide.hidden=true;painted=null;}
 function message(text){by('frameNotice').textContent=text;}
 function shotName(s,range){
  const {camera,gameplay}=F.layersAt(s.frame,range.start,false);
  if(!camera.hidden)return gameplay.hidden?'Facecam':'Twee lagen';
  if(gameplay.fit&&gameplay.sw===1&&gameplay.sh===1)return 'Volledig';
  return s.ratio*gameplay.sw<gameplay.sh?'Staand':'Uitsnede';
 }
 function markShot(index,ranges){
  jump.selectedIndex=index;
  by('framePrev').disabled=index===0;
  by('frameNext').disabled=index===ranges.length-1;
  const time=t=>t.toFixed(2).replace('.',','),range=ranges[index];
  by('frameShotTime').textContent=range?
   (index+1)+' van '+ranges.length+' · Bron '+time(range.start)+' – '+time(range.end)+' s':
   'Kies een shot in de montage.';
 }
 function showShots(s){
  by('frameShots').hidden=!s.portrait||!s.hasShots||s.ranges.length<2;
  if(by('frameShots').hidden)return;
  if(!painted||painted.doc!==s.doc||painted.ranges!==s.ranges){
   jump.replaceChildren(...s.ranges.map((range,i)=>new Option(
    'Shot '+(i+1)+' · '+shotName(s,range),String(i))));
  }
  markShot(s.index,s.ranges);
 }
 function goToShot(index){
  if(!state||editor.activeDraft()!==state.doc||!state.ranges[index])return;
  const {start,end}=state.ranges[index];
  video.pause();scope.value='part';chosenScope=true;chosenAction=false;
  selected=null;painted=null;markShot(index,state.ranges);
  editor.seek((start+end)/2);
  editor.drawFrame();
 }
 by('framePrev').onclick=()=>goToShot(jump.selectedIndex<0?jump.options.length-1:jump.selectedIndex-1);
 by('frameNext').onclick=()=>goToShot(jump.selectedIndex+1);
 jump.onchange=()=>goToShot(jump.selectedIndex);
 function autoCrop(s){
  return s.hasShots&&s.frame.layout==='blur'&&s.selected==='gameplay';
 }
 function editableBox(s){
  const p=s.layers[s.selected];
  // A full-width fitted landscape image can still move vertically. Its
  // visible corners, not the transparent margins, are the resize handles.
  return autoCrop(s)&&p.fit&&p.sw===1&&p.sh===1&&p.w===1080&&p.h===1920?F.placed(p,s.ratio):p;
 }
 function scopeRange(s){
  return scope.value==='all'?null:scope.value==='segment'?s.part:s.range;
 }
 function canReset(s,keys){
  const range=scopeRange(s);
  if(!range)return s.custom;
  return s.frame.shots.some(p=>p.start<range.end&&range.start<p.end&&
   keys.some(k=>p[k]!==undefined&&JSON.stringify(p[k])!==JSON.stringify(s.frame[k])));
 }
 function cropHint(s){
  if(!s.custom||s.selected!=='gameplay'||!s.layers.camera.hidden||!visible(s))return;
  // Filling a box can crop the source a second time. Measure what the
  // viewer actually sees, excluding the decorative blurred background.
  const {sx,sy,sw,sh}=F.placed(s.layers.gameplay,s.ratio);
  const edges=[['boven',sy],['onder',1-sy-sh],['links',sx],['rechts',1-sx-sw]];
  const parts=[];
  for(const [side,fraction] of edges){
   const percent=Math.round(fraction*1000)/10;
   if(percent>0)parts.push(side+' '+String(percent).replace('.',',')+'%');
  }
  if(parts.length)return 'Buiten beeld · '+parts.join(', ');
 }
 function hint(s){
  if(!s.portrait)return 'Vrij plaatsen is beschikbaar in 9:16. Andere formaten tonen de hele bron.';
  if(!s.part)return 'Zet de afspeelkop binnen een geselecteerd shot.';
  if(s.locked)return 'Ontgrendel de beeldlaag om die te bewerken.';
  if(s.track)return 'Volg de spreker of kies zelf een vaste focus.';
  if(s.hasShots&&scope.value==='all')return 'Hele clip vervangt de wijzigingen aan deze laag in losse shots.';
  if(scope.value==='segment')return 'Je wijzigt deze laag in alle shots van dit stuk.';
  const crop=cropHint(s);
  if(crop)return crop;
  if(autoCrop(s)&&action.value==='pan')return 'Sleep in beeld om de uitsnede te verschuiven.';
  return s.layers[s.selected].hidden?names[s.selected]+' is verborgen.':'Tik een laag aan of sleep in het beeld.';
 }
 function paint(s){
  const showGuide=selected&&visible(s)&&s.portrait&&!s.track&&video.paused&&s.part&&panel.open;
  guide.hidden=!showGuide;
  if(showGuide){
   const p=editableBox(s);
   const w=canvas.clientWidth,h=canvas.clientHeight,scale=Math.min(w/1080,h/1920);
   Object.assign(guide.style,{left:(w/2+(p.x-540)*scale)+'px',top:(h/2+(p.y-960)*scale)+'px',
    width:p.w*scale+'px',height:p.h*scale+'px'});
  }
  if(painted&&painted.doc===s.doc&&painted.part===s.part&&painted.layout===s.layout&&painted.selected===s.selected&&
    painted.index===s.index&&painted.ranges===s.ranges&&painted.trackCenter===s.trackCenter&&painted.open===panel.open&&painted.locked===s.locked)return;
  showShots(s);
  painted=s;
  legacy.classList.toggle('frameReplaced',s.custom||panel.open);
  legacyCrop?.classList.toggle('frameReplaced',s.custom||panel.open);
  by('frameTools').hidden=!s.portrait||!s.part;
  by('frameTrack').hidden=!s.track;by('frameEdit').hidden=s.track;
  const canSegment=s.divided&&s.doc.segments.length>1;
  scope.options[2].hidden=scope.options[2].disabled=!canSegment;
  scope.options[1].disabled=!s.hasShots&&s.doc.segments.length<2;
  if(!s.hasShots)chosenScope=false;
  if(scope.options[1].disabled)scope.value='all';
  else if((!chosenScope&&s.hasShots)||(scope.value==='segment'&&!canSegment))scope.value='part';
  const layer=s.layers[s.selected];
  if(!chosenAction)action.value=autoCrop(s)&&layer.w===1080&&layer.h===1920&&(layer.sw<1||layer.sh<1)?'pan':'move';
  message(hint(s));
  if(document.activeElement!==by('frameCenter'))by('frameCenter').value=+(s.trackCenter*100).toFixed(2);
  by('frameCenter').disabled=by('frameCut').disabled=s.locked;
  by('frameFollow').disabled=!s.doc.stageTrack||s.locked;
  by('frameRestore').hidden=!s.custom;
  if(s.track||!s.portrait)return;
  const locks=s.doc.locks??{},both=Boolean(locks.layout||locks.camera||locks.gameplay);
  const reset={all:'Herstel hele indeling',part:'Herstel dit shot',segment:'Herstel dit stuk'};
  by('frameRestore').textContent=reset[scope.value];
  by('frameRestore').disabled=both||!canReset(s,F.layerKeys);
  for(const name of ['frameGroup','framePair','frameBelow'])by(name).disabled=both;
  by('frameBackground').disabled=!!locks.layout;
  const p=editableBox(s);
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
  by('frameReset').title=scope.value==='all'?'Herstel deze laag in de hele clip':
   scope.value==='segment'?'Herstel deze laag in dit stuk':'Herstel deze laag in dit shot';
  by('frameReset').disabled=s.locked||!canReset(s,[s.selected]);
 }
 function prepare(info){
  const {doc,layout,clip,t,elapsed,camera,inset,shared,gold,tracking}=info;
  const changed=state?.clip.id!==clip.id||state?.clip.sourceId!==clip.sourceId;
  if(changed){deselect();drag=null;scope.value='all';action.value='move';chosenScope=chosenAction=false;}
  // A temporary look at the source must not lose the selected layer.
  // Never carry that selection into another draft or a reloaded video.
  if(comparison){
   if(!changed&&comparison.doc===doc&&comparison.src===video.currentSrc){
    selected=comparison.selected;panel.open=true;painted=null;
   }
   comparison=null;
  }
  const ratio=video.videoWidth/video.videoHeight,custom=F.activeLayers(doc);
  const base=F.layoutModes.includes(layout)?layout:'blur';
  const initial=custom?doc.frameLayers.initial:F.initialLayers({...doc,layout:base,camera,inset,shared},ratio,gold);
  const frame=custom?doc.frameLayers:{layout:base,origin:doc.layout,...initial,initial,shots:[]};
  const layers=F.layersAt(frame,t,!doc.reducedMotion,ratio);
  const part=doc.segments.find(p=>p.start<=t&&t<p.end);
  const key=selected||(layers.camera.hidden?'gameplay':'camera'),track=layout==='track';
  const locked=Boolean(doc.locks?.layout||doc.locks?.[track?'camera':key]);
  const hasShots=Boolean(custom&&!track&&frame.shots.length);
  // Segment edges can move in place while dragging a timeline handle.
  const bounds=hasShots?doc.segments.map(p=>p.start+'-'+p.end).join('/'):'';
  const ranges=!hasShots?doc.segments:state?.frame.shots===frame.shots&&state.bounds===bounds?
   state.ranges:F.shotRanges(doc.segments,frame.shots);
  const index=ranges.findIndex(p=>p.start<=t&&t<p.end),divided=ranges.length>doc.segments.length;
  if(changed&&divided)panel.open=true;
  state={...info,ratio,frame,custom,layers,part,selected:key,track,locked,hasShots,bounds,open:panel.open,
   ranges,index,range:ranges[index],divided,portrait:!doc.outputRatio||doc.outputRatio==='9:16',
   trackCenter:track?F.trackAt(tracking,elapsed):.5};
  paint(state);
 }
 function editFrame(s,changes){
  const part=scopeRange(s);
  if(!s.part||!s.portrait)return null;
  if(s.doc.locks?.layout||Object.keys(changes).some(k=>s.doc.locks?.[k])){
   message('Ontgrendel de laag om die te bewerken.');return null;
  }
  const frame=F.override(s.frame,changes,part,{keepShots:scope.value==='part'&&s.divided});
  if(!frame){message('Maximaal '+F.maxShots+' aangepaste shots. Je eerdere uitsneden zijn bewaard.');return null;}
  if([frame,...frame.shots].some(x=>(x.camera??frame.camera).hidden&&(x.gameplay??frame.gameplay).hidden)){
   message('Houd minstens één laag zichtbaar in elk shot.');return null;
  }
  return {...s.doc,layout:frame.layout,frameLayers:frame};
 }
 function editFocus(s,value){
  if(s.locked||!s.part||!s.portrait)return null;
  const speed=s.doc.speed??1;
  const duration=s.doc.segments.reduce((sum,p)=>sum+p.end-p.start,0)/speed;
  const part=scope.value==='part'?s.part:null;
  const start=part?Math.max(0,s.elapsed-(s.t-part.start)/speed):0;
  const end=part?start+(part.end-part.start)/speed:duration;
  const stageTrack=F.editTrack(s.tracking,start,duration,value,by('frameCut').checked,end);
  return {...s.doc,layout:'track',stageTrack};
 }
 function apply(changes){
  if(!state||editor.activeDraft()!==state.doc||video.seeking)return;
  video.pause();
  const next=editFrame(state,changes);
  if(next)editor.commit(next);
 }
 function update(key,value){
  if(!state)return;
  const which=state.selected;
  const p=['x','y','w','h'].includes(key)?editableBox(state):state.layers[which];
  apply({[which]:F.layer({...p,[key]:value})});
 }
 function pick(key){
  selected=key;
  if(state?.hasShots)window.cvWorkbench?.select('frame');
  panel.open=true;painted=null;editor.drawFrame();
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
 by('frameReset').onclick=()=>apply({[state.selected]:scope.value==='all'?state.frame.initial[state.selected]:null});
 by('frameGroup').onclick=()=>{
  const layers=F.initialLayers({layout:'blur',wideBackdrop:state.doc.wideBackdrop},state.ratio);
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
  if(scope.value!=='all')return apply({camera:null,gameplay:null,background:null});
  deselect();editor.editDoc(doc=>{doc.layout=state.frame.origin||doc.layout;doc.frameLayers=null;});
 };
 scope.onchange=()=>{chosenScope=true;painted=null;editor.drawFrame();};
 action.onchange=()=>{chosenAction=true;message(hint(state));};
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
   if(!enabled||!state?.part||!state.portrait||event.button!==0||drag||state.doc!==editor.activeDraft()||video.seeking)return;
   const at=anchor(event);
   let corner='';
   if(selected&&!guide.hidden)corner=handle(editableBox(state),at);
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
   const pan=event.shiftKey||action.value==='pan';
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
    const p=pan?start.layers[start.selected]:editableBox(start),next=transform(p,dx,dy,corner,pan);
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
  if(!state||(!selected&&!(state.hasShots&&panel.open))||stage.dataset.mode!=='edit'||!state.part||state.track)return;
  const step=event.shiftKey?20:2;
  const delta={ArrowLeft:[-step,0],ArrowRight:[step,0],ArrowUp:[0,-step],ArrowDown:[0,step]}[event.key];
  if(!delta)return;
  event.preventDefault();event.stopPropagation();
  if(state.locked||!visible(state)||video.seeking)return;
  selected=state.selected;
  const pan=action.value==='pan',p=pan?state.layers[selected]:editableBox(state);
  const next=transform(p,...delta,'',pan);
  if(JSON.stringify(next)!==JSON.stringify(p))apply({[selected]:next});
 });
 window.addEventListener('cv-editor-paint',()=>{
  const cameraLocked=Boolean(editor.activeDraft()?.locks?.camera);
  for(const control of cameraChoices)control.disabled=cameraLocked;
  layoutHint.hidden=!cameraLocked;
  const current=editor.currentClip();
  if(state?.clip.id!==current?.id||state?.clip.sourceId!==current?.sourceId){
   state=null;comparison=null;deselect();drag=null;panel.open=false;
   by('frameShots').hidden=by('frameTools').hidden=true;message('Open de bewerkte video om de positie aan te passen.');
   legacy.classList.remove('frameReplaced');legacyCrop?.classList.remove('frameReplaced');
  }
 });
 video.addEventListener('emptied',()=>{comparison=null;});
 document.getElementById('previewModes')?.addEventListener('click',()=>{
  if(stage.dataset.mode==='edit')return;
  if(stage.dataset.mode!=='source')comparison=null;
  else if(panel.open&&state&&state.doc===editor.activeDraft()&&video.currentSrc)
   comparison={doc:state.doc,src:video.currentSrc,selected};
  panel.open=false;deselect();drag=null;
 });
 window.addEventListener('resize',()=>{if(state&&!guide.hidden)paint(state);});
 window.cvFrames={prepare,pointer,deselect,preview:()=>drag?.start.doc===editor.activeDraft()?drag?.next:null};
 if(editor.activeDraft())editor.drawFrame();
})();
