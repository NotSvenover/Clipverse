'use strict';
// Preserve the editor's bound controls. Move each control to its one visible home.
(()=>{
 const studio=document.querySelector('#edit .studio'),editor=window.cvEditor;
 if(!studio||!editor)return;
 const $=s=>document.querySelector(s),settings=$('#studioSettings'),inspector=$('#edit .inspector');
 const field=k=>settings.querySelector('[data-setting="'+k+'"]');
 const tag=(type,cls,txt)=>{
  const e=document.createElement(type);
  if(cls)e.className=cls;
  if(txt)e.textContent=txt;
  return e;
 };
 function symbol(path){
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  for(const [k,v] of Object.entries({width:20,height:20,viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-width':1.8,'stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true'}))svg.setAttribute(k,v);
  const p=document.createElementNS(svg.namespaceURI,'path');p.setAttribute('d',path);svg.append(p);return svg;
 }
 function iconButton(control,icon,label,only=false){
  if(!control)return;
  control.setAttribute('aria-label',label);
  if(!control.title)control.title=label;
  const text=tag('span',only?'wbTextOnly':'',label);
  control.replaceChildren(symbol(icon),text);
 }
 function act(txt,fn,cls){
  const b=tag('button',cls,txt);
  b.type='button';b.addEventListener('click',fn);
  return b;
 }
 const heading=$('#edit .studioHeader'),actions=heading.querySelector('.actions');
 const exit=tag('a','wbReturn');exit.href='#library';exit.dataset.libraryReturn='true';
 iconButton(exit,'M10 5 3 12l7 7 M3 12h18','Mijn clips');
 heading.prepend(exit);
 const title=$('#studioTitle');
 title.parentElement.classList.add('wbProject');
 title.parentElement.querySelector('h1').className='wbTextOnly';
 const history=$('#openVersions');
 for(const item of [$('#undoEdit'),$('#redoEdit'),history])if(item)actions.insertBefore(item,$('#studioProof'));
 iconButton($('#undoEdit'),'M10 5 4 11l6 6M4 11h10a6 6 0 0 1 6 6v2','Ongedaan maken',true);
 iconButton($('#redoEdit'),'M14 5l6 6-6 6m6-6H10a6 6 0 0 0-6 6v2','Opnieuw',true);
 iconButton(history,'M2 12a10 10 0 1 0 3-7L2 8 M2 3v5h5 M12 7v5l3 2','Versies');
 iconButton($('#studioProof'),'M4 4h16v16H4z M9 12l2 2 4-5','Rendercontrole');
 if(history)history.dataset.tool='history';
 const tabs=tag('div','wbTools');tabs.setAttribute('role','group');tabs.setAttribute('aria-label','Bewerken');
 const rail=tag('div','wbRail'),preview=tag('div','wbSource'),image=tag('img'),description=tag('div'),name=tag('strong'),meta=tag('small');
 image.alt='';image.hidden=true;
 description.append(name,meta);
 preview.append(image,description);
 rail.append(preview,tabs);
 studio.prepend(rail);
 const empty=tag('div','wbEmpty');
 const choose=tag('a','button primary','Kies een clip');choose.href='#library';
 const upload=tag('a','button','Nieuwe clip maken');upload.href='#home';
 empty.append(tag('h2',null,'Welke clip wil je bewerken?'),tag('p',null,'Open een opgeslagen clip of begin met een nieuwe video.'),choose,upload);
 studio.before(empty);
 const toolTitle=inspector.querySelector('h2');
 toolTitle.id='wbStep';
 const labels=[
  ['frame','Beeld','M3 5h13v14H3z M16 10l5-3v10l-5-3'],
  ['title','Titel','M4 7V4h16v3 M12 4v16 M8 20h8'],
  ['caption','Ondertitels','M2 5h20v14H2z M5 11h7m3 0h4M5 15h3m3 0h8'],
  ['cut','Knippen','M3 3l18 18 M21 3 3 21 M5 4a3 3 0 1 1-1 0M5 14a3 3 0 1 1-1 0'],
  ['layers','Lagen','M2 8l10-5 10 5-10 5z M2 12l10 5 10-5M2 16l10 5 10-5'],
  ['audio','Geluid','M3 9h4l5-5v16l-5-5H3z M16 8q4 4 0 8 M19 5q7 7 0 14'],
  ['output','Uitvoer','M4 15v5h16v-5M12 3v12M7 10l5 5 5-5'],
  ['extra','Meer','M3 6h6m4 0h8M3 18h10m4 0h4M3 12h2m4 0h12M9 4v4h4V4zM5 10v4h4v-4zM13 16v4h4v-4z']
 ];
 const panels=new Map();
 for(const [key,text,path] of labels){
  const b=act(text,()=>select(key));
  b.dataset.tool=key;iconButton(b,path,text);tabs.append(b);
  const panel=tag('div','wbPanel');
  panel.id='wb-'+key;
  b.setAttribute('aria-controls',panel.id);
  panel.setAttribute('role','group');panel.setAttribute('aria-label',text);
  settings.append(panel);panels.set(key,panel);
 }
 // Keep all buttons tabbable. Arrow navigation must not step the video.
 tabs.addEventListener('keydown',event=>{
  if(event.defaultPrevented||event.ctrlKey||event.metaKey||event.altKey||event.shiftKey)return;
  const buttons=[...tabs.children],i=buttons.indexOf(event.target);
  if(i<0)return;
  const index={Home:0,End:buttons.length-1,ArrowLeft:i-1,ArrowUp:i-1,ArrowRight:i+1,ArrowDown:i+1}[event.key];
  if(!Number.isInteger(index))return;
  event.preventDefault();
  const button=buttons[(index+buttons.length)%buttons.length];
  select(button.dataset.tool);
  button.focus();
 });
 function group(key,...rows){
  const panel=panels.get(key);
  for(const row of rows){
   const el=typeof row==='string'?$(row):row;
   if(el)panel.append(el);
  }
  return panel;
 }
 function disclose(label,...items){
  const d=tag('details');d.append(tag('summary',null,label),...items.filter(Boolean));return d;
 }
 function primary(details){
  if(!details)return;
  details.open=true;details.classList.add('wbPrimary');
  const summary=details.querySelector(':scope > summary');
  if(summary)summary.hidden=true;
  return details;
 }
 const camera=$('#adjustCam').closest('details');
 camera.open=false;
 const layout=field('layout').closest('label');
 const preset=$('#studioPreset').closest('details');
 group('frame',layout,field('wideBackdrop').closest('label'),window.DialogueControls.create(editor),'#hvFrame','#frameControls',camera);
 const ratio=$('#outputControls')?.closest('details');
 const extras=ratio?.parentElement;
 group('title','#titleControls','#reactionNote');
 const marker=field('accent').closest('details');
 const caption=primary($('#captionList').closest('details'));
 const formatting=disclose('Stijl en positie');
 const adjust=disclose('Timing en taal');
 const raw=field('eraseSubtitles')?.closest('details');
 for(const el of [...caption.children]){
  if(el.tagName==='SUMMARY'||el.matches('#addCaption,#captionList,#captionGaps,#storySpeech,#nameReview,#nameGlossary,#checkWords'))continue;
  if(el.contains(field('cutawayExtra'))||el.contains(field('hideCutaway')))group('layers',el);
  else if(el.matches('#syncWords,#retryCaptions,#captionRetryStatus')||el.querySelector('#captionTranslate,#captionLanguage'))adjust.append(el);
  else if(el!==raw)formatting.append(el);
 }
 caption.prepend(tag('small','wbIntro','Klik op een zin of kies een woord om de timing aan te passen.'));
 caption.append(formatting,adjust);
 if(raw)caption.append(raw);
 group('caption',caption,marker);
 const positions=tag('div','wbPair');
 positions.append($('#segmentStart').closest('label'),$('#segmentEnd').closest('label'));
 const timeline=$('#edit .timeline'),strip=timeline.querySelector('.heading');
 const cutBar=tag('div','wbTimelineTools');
 cutBar.append($('#timelineZoom').closest('label'),$('#splitEdit'));
 const jump=tag('select','wbJump');
 jump.setAttribute('aria-label','Ga naar een stuk in je montage');
 jump.hidden=true;
 jump.onchange=()=>editor.cutAction('choose',Number(jump.value));
 $('#sourceBounds').before(jump);
 strip.append(cutBar);
 const stripButtons=timeline.querySelectorAll(':scope > .actions');
 const ranges=$('#timelinePan').closest('label');
 ranges.classList.add('wbPan');
 const sequence=tag('div','wbSequence');
 const sequenceStatus=tag('small','wbIntro');sequenceStatus.setAttribute('role','status');
 const clock=tag('span');clock.id='sourceTime';
 const replacements=act('Vervang vanaf afspeelkop',()=>{
  const ok=editor.cutAction('replace',partIndex);
  sequenceStatus.textContent=ok?'Stuk vervangen. Controleer de ondertitels op de nieuwe plek.':'Kies een vrije plek op de bron waar het hele stuk past.';
 });
 const shorter=act('',()=>{
  if(!editor.cutAction('shorter',0))return;
  sequenceStatus.textContent='Begin ingekort. Met Ongedaan krijg je de aanloop terug.';
  $('#undoEdit').focus({preventScroll:true});
 });
 shorter.hidden=true;
 shorter.id='shorterOpening';
 let partKey,partIndex;
 function segments(doc,index){
  partIndex=index;
  // Re-evaluate the offer even when two clips share the same source bounds.
  const proposal=cvCut.shorter(doc,editor.currentClip());
  shorter.hidden=!proposal;
  if(proposal){
   const seconds=(proposal[0].start-doc.segments[0].start)/(doc.speed??1);
   shorter.textContent='Begin '+seconds.toFixed(2).replace('.',',')+' s inkorten';
   shorter.title='Het einde blijft hetzelfde. Je kunt dit ongedaan maken.';
  }
  const key=index+JSON.stringify(doc.segments)+(doc.speed||1);
  if(key===partKey)return;
  partKey=key;sequence.replaceChildren();sequenceStatus.textContent='';
  const range=cvCut.bounds(doc.segments),local=cvCut.contextBounds(doc.segments,index);
  jump.hidden=range.start===local.start&&range.end===local.end;
  if(!jump.hidden){
   if(jump.options.length!==doc.segments.length){
    jump.replaceChildren(...doc.segments.map((_,i)=>new Option('Stuk '+(i+1)+'/'+doc.segments.length,i)));
   }
   jump.value=String(index);
  }
  const speed=doc.speed||1;
  for(const [i,p] of doc.segments.entries()){
   const row=tag('div');
   const start=cvCut.offset(doc.segments,i)/speed;
   const move=direction=>{
    const action=direction===-1?'earlier':'later';
    const b=act('',()=>{
     if(!editor.cutAction(action,i))return;
     sequenceStatus.textContent='Volgorde aangepast. Controleer tekst, lagen en geluid.';
     const after=sequence.children[i+direction];
     (after.querySelector('[data-move="'+action+'"]:enabled')||after.querySelector('button')).focus({preventScroll:true});
    });
    b.dataset.move=action;
    iconButton(b,direction===-1?'M5 10 12 3l7 7M12 3v18':'M5 14l7 7 7-7M12 21V3','Stuk '+(i+1)+(direction===-1?' eerder':' later'),true);
    b.disabled=!doc.segments[i+direction];return b;
   };
   const choose=act('Stuk '+(i+1)+' · '+start.toFixed(2)+' s',()=>editor.cutAction('choose',i));
   choose.title='Bron '+p.start.toFixed(2)+' – '+p.end.toFixed(2)+' s';
   choose.setAttribute('aria-pressed',String(i===index));
   row.append(choose,move(-1),move(1));sequence.append(row);
  }
  sequence.hidden=doc.segments.length<2;
 }
 const cut=group('cut',tag('p','wbIntro','Sleep de randen op de tijdlijn of vul de tijden in seconden in.'),positions,shorter,sequence,'#removeEdit',clock,ranges,replacements,sequenceStatus);
 const guidance=tag('small','wbIntro','Kies een segment op de tijdlijn om alleen dat deel te veranderen.');
 cut.append(guidance);
 if(stripButtons.length)stripButtons[0].classList.add('wbExtend');
 const sourceReview=[...inspector.querySelectorAll('.storyCheck')];
 group('cut',sourceReview[0]);
 const effects=$('#cvLayers');
 if(effects)panels.get('layers').prepend(primary(effects));
 const audio=primary(field('denoise').closest('details'));
 group('audio',audio,tag('p','wbIntro','Achtergrondgeluid of een effect toevoegen? Kies een geluidslaag.'),act('Naar lagen',()=>select('layers')));
 const mode=field('review').closest('label');
 const proof=act('Controleer voor plaatsing',()=>{
  const id=editor.currentClip()?.id;if(id)window.cvPreflight?.open(id);
 });
 const feedback=act('Jouw beoordeling',()=>{
  const id=editor.currentClip()?.id;if(id)window.cvEvidence?.review(id);
 });
 const review=act('Bekijk de montage',()=>window.cvMontage?.open(editor.currentClip()?.id),'wbReview');
 review.id='montageReview';
 review.title='Controleer de opening, de knippen en het einde. Vergelijk met de bron.';
 group('output',review,primary(ratio),'#platformPair','#pairLinks',proof,mode,'#copySheet',feedback,sourceReview[1],'#studioPublish');
 const exportHint=$('.cvDeliveryHint');if(exportHint)panels.get('output').prepend(exportHint);
 group('extra','#shortFromDraft','#hvApply',preset,extras,'#forceProxy');
 const legacy=$('#hvQuick');if(legacy&&!legacy.childElementCount)legacy.remove();
 const list=$('#edit .browser');
 const change=$('#toggleClips');
 change.textContent='Wissel clip';
 const fromList=act('Terug naar bewerken',()=>change.click());
 list.prepend(fromList);
 const links=tag('div','wbOther');links.append(change);
 rail.append(links);
 const small=window.matchMedia('(max-width:970px)');
 function placeSwitch(){
  if(small.matches){
   heading.insertBefore(change,actions);
   iconButton(change,'M3 7h17l-4-4 M21 17H4l4 4','Wissel clip',true);
  }else{
   links.append(change);
   change.textContent=studio.classList.contains('focusCut')?'Wissel clip':'Terug';
  }
 }
 small.addEventListener('change',placeSwitch);
 placeSwitch();
 const settingsTitle=tag('small','wbTextOnly','Bekijk de definitieve montage met Rendercontrole.');
 const expand=$('#studioFullscreen');
 iconButton(expand,'M3 9V3h6 M15 3h6v6 M21 15v6h-6 M9 21H3v-6','Volledig scherm',true);
 const transport=$('#edit .transport');
 const speed=$('#previewSpeed').closest('label'),volume=$('#previewVolume').closest('label');
 speed.firstChild.textContent='Tempo ';
 const monitor=$('#edit .monitor');
 const options=disclose('Afspelen instellen',volume,speed,settingsTitle);options.classList.add('wbListening');
 iconButton(options.querySelector('summary'),'M3 9h4l5-5v16l-5-5H3z M16 8q4 4 0 8 M19 5q7 7 0 14','Volume en tempo',true);
 transport.insertBefore(options,expand);
 const modes=$('#previewModes');
 modes.append($('#previewStatus'));
 const modeNote=$('#previewStatus');
 const note=()=>{
  modeNote.title=modeNote.textContent;
  modeNote.classList.toggle('wbTextOnly',/^(Snelle weergave|Controlepreview van het huidige|Origineel bronbeeld|Laatst gerenderde)/.test(modeNote.textContent));
 };
 new MutationObserver(note).observe(modeNote,{childList:true});
 note();
 document.addEventListener('click',e=>{if(!options.contains(e.target))options.open=false});
 document.addEventListener('keydown',e=>{if(e.key==='Escape')options.open=false;});
 const current=()=>editor.currentClip();
 let active;
 function select(key){
  if(key==='history')return history?.click();
  if(!panels.has(key))return;
  const changing=active!==key;
  if(changing&&active==='frame'&&$('#frameControls'))$('#frameControls').open=false;
  active=key;
  for(const button of tabs.children)button.setAttribute('aria-pressed',String(button.dataset.tool===key));
  const chosen=tabs.querySelector('[aria-pressed=true]');
  if(chosen&&rail.scrollWidth>rail.clientWidth){
   const area=rail.getBoundingClientRect(),where=chosen.getBoundingClientRect();
   if(where.right>area.right||where.left<area.left)rail.scrollLeft+=(where.right+where.left-area.left-area.right)/2;
  }
  for(const [k,field] of panels)field.hidden=k!==key;
  toolTitle.textContent=labels.find(([k])=>k===key)[1];
  if(changing)inspector.scrollTop=0;
  if(key==='layers'&&effects)effects.open=true;
  if(effects&&key!=='layers')effects.open=false;
  if(changing&&editor.activeDraft())editor.drawFrame();
 }
 select('frame');
 const switchPanel=()=>{
  const hidden=studio.classList.contains('focusCut');
  const label=hidden?'Wissel clip':'Terug naar de editor';
  if(small.matches)iconButton(change,'M3 7h17l-4-4 M21 17H4l4 4',label,true);
  else change.textContent=hidden?'Wissel clip':'Terug';
  change.title=label;change.setAttribute('aria-label',label);
  if(!hidden)$('#studioSearch').focus();
 };
 change.addEventListener('click',switchPanel);
 $('#subtitleTrack').addEventListener('click',e=>{
  const id=e.target.closest('button')?.dataset.cueIndex;
  if(id==null)return;
  select('caption');
  const cue=$('#captionList textarea[data-cue="'+id+'"]');
  cue?.focus({preventScroll:true});cue?.scrollIntoView({block:'nearest'});
 });
 $('#segmentTrack').addEventListener('click',e=>{if(e.target.closest('[data-part]'))select('cut')});
 let clipId;
 function refresh(){
  const clip=current();
  const absent=!clip;studio.hidden=absent;empty.hidden=!absent;
  heading.classList.toggle('wbInactive',absent);
  if(!clip||clipId===clip.id)return;
  clipId=clip.id;
  const src=source(clip.sourceId);
  image.hidden=!src?.localThumbnail;
  if(!image.hidden)image.src='/api/sources/'+encodeURIComponent(src.id)+'/thumbnail';
  else image.removeAttribute('src');
  name.textContent=clip.creator||src?.creator||src?.name||'Eigen video';
  name.title=name.textContent;
  meta.textContent=[src?.platform,src?.media?.duration&&Math.floor(src.media.duration/60)+':'+String(Math.floor(src.media.duration)%60).padStart(2,'0')].filter(Boolean).join(' · ');
  if(!studio.classList.contains('focusCut'))change.click();
  inspector.scrollTop=0;
  if(options.open)options.open=false;
 }
 for(const evt of ['hashchange','cv-editor-paint','cv-state'])window.addEventListener(evt,refresh);
 refresh();
 window.cvWorkbench={select,segments};
})();
