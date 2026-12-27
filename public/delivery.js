(()=>{
 'use strict';
 function el(tag,text,cls){
  const node=document.createElement(tag);
  if(text!=null)node.textContent=text;
  if(cls)node.className=cls;
  return node;
 }
 function button(text,run,cls){
  const b=el('button',text,cls);
  b.type='button';
  b.onclick=run;
  return b;
 }
 function field(title,control){
  const label=el('label',title);
  label.append(control);
  return label;
 }
 const route=(id,action)=>'/api/delivery/'+encodeURIComponent(id)+'/'+action;
 function fileSize(bytes){
  if(!Number.isFinite(bytes)||bytes<0)return 'Grootte onbekend';
  if(bytes<1024)return bytes+' B';
  const unit=bytes<1048576?'kB':'MB';
  return (bytes/(unit==='kB'?1024:1048576)).toLocaleString('nl-NL',{maximumFractionDigits:1})+' '+unit;
 }
 function downloadUrl(clip){
  const receipt=clip.receipt||(clip.export?.delivery?.clipId===clip.id&&clip.export.delivery.token);
  const artifact=clip.export?clip.export.artifact??'':clip.artifact;
  return route(clip.id,'download')+'?revision='+encodeURIComponent(clip.revision)+
   (artifact!==undefined?'&artifact='+encodeURIComponent(artifact):'')+(receipt?'&receipt='+encodeURIComponent(receipt):'');
 }
 const dialog=el('dialog'),heading=el('h2','Bestandslocatie'),body=el('div'),notice=el('p');
 const top=el('div',null,'cvFileHead');
 dialog.id='cvDelivery';
 heading.id='cvDeliveryTitle';
 dialog.setAttribute('aria-labelledby',heading.id);
 notice.setAttribute('role','status');
 top.append(heading,button('Sluiten',()=>dialog.close()));
 dialog.append(top,notice,body);
 document.body.append(dialog);
 let session;
 function say(text,warn=false){
  notice.className=warn?'cvFileWarn':'';
  notice.textContent=text;
 }
 function release(){
  const video=body.querySelector('video');
  if(video){video.pause();video.removeAttribute('src');video.load()}
  body.replaceChildren();
 }
 dialog.addEventListener('keydown',event=>event.stopPropagation());
 dialog.addEventListener('close',()=>{
  if(dialog.open)return;
  session=null;
  release();
 });
 window.addEventListener('hashchange',()=>{if(dialog.open)dialog.close()});
 async function run(task,message,fn){
  if(task!==session||task.busy||!dialog.open)return;
  task.busy=true;
  body.inert=true;
  body.setAttribute('aria-busy','true');
  say(message);
  try{
   const result=await fn();
   if(task!==session||!dialog.open)return;
   if(result?.state)render(task,result);
   say(task.message||'');
   task.message='';
   return result;
  }catch(error){
   if(task!==session||!dialog.open)return;
   say(error.message||'De bestandsactie is mislukt.',true);
   if(!body.childElementCount)body.append(task.expected?
    button('Huidige versie bekijken',()=>open(task.id)):button('Opnieuw proberen',()=>open(task.id)));
  }finally{
   if(task===session){task.busy=false;body.inert=false;body.removeAttribute('aria-busy')}
  }
 }
 function call(task,action,params={}){
  const receipt=task.info?.receipt,artifact=task.info?.artifact;
  return post(route(task.id,action),{revision:task.info?.revision,...(receipt?{receipt}:{}),
   ...(artifact!==undefined?{artifact}:{}),...params});
 }
 function reveal(task){
  const info=task.info;
  if(!info?.canReveal||!info.path){
   say(info?.path?'Kopieer het pad hieronder of download de MP4.':'Bestand niet gevonden. Controleer de locatie hieronder.',true);
   return;
  }
  return run(task,'Bestand controleren…',async()=>{
   await call(task,'reveal',{library:info.external!=='verified'});
   task.message='Verkenner is aangeroepen. Je kunt ook het pad kopiëren.';
  });
 }
 function editAction(info,label='Bewerken'){
  const clip=typeof state==='undefined'?null:state?.clips?.find(c=>c.id===info.id);
  const src=clip&&state.sources?.find(s=>s.id===clip.sourceId);
  if(src?.missing&&window.relinkClipSource){
   body.append(el('p',src.sha256?'Koppel de oorspronkelijke bronvideo om deze montage te bewerken.':
    'De bronvideo ontbreekt. Je kunt een nieuwe video apart importeren.','cvFileWarn'));
   return button(src.sha256?'Bron koppelen':'Apart importeren',()=>{dialog.close();window.relinkClipSource(src.id)});
  }
  return button(label,()=>{dialog.close();studioOpen(info.id)});
 }
 function fileView(task,info){
  const row=el('div',null,'cvFileRow');
  const contents=el('div',null,'cvFileInfo'),actions=el('div',null,'cvFileActions');
  const edit=editAction(info);
  if(info.internal==='verified'){
   const player=el('video');
   player.controls=true;player.playsInline=true;player.preload='none';
   player.setAttribute('aria-label',info.title);
   const asset='/api/clips/'+encodeURIComponent(info.id);
   const version='?v='+info.revision+'&artifact='+encodeURIComponent(info.artifact??'');
   player.poster=asset+'/thumbnail'+version;
   player.src=asset+'/video'+version;
   const toggle=button('Afspelen',async()=>{
    if(!player.paused){player.pause();return}
    for(const id of ['sourceVideo','renderVideo'])document.getElementById(id)?.pause();
    try{await player.play()}
    catch{if(task===session)say('Start de video in de speler of download de MP4.',true)}
   },'primary');
   player.onplay=()=>toggle.textContent='Pauzeren';
   player.onpause=()=>toggle.textContent='Afspelen';
   player.onerror=()=>{if(task===session&&player.isConnected)say('De speler kan de MP4 niet openen. Probeer downloaden.',true)};
   task.play=()=>toggle.click();
   row.append(player);
   actions.append(toggle);
  }
  actions.append(edit);
  if(info.path){
   const filename=info.external==='verified'?info.filename:'Download · '+info.name;
   contents.append(el('strong',info.location),el('span',filename+' · '+fileSize(info.size)));
   if(info.canReveal)actions.append(button(info.external==='verified'||info.external==='off'?'Toon in map':'Toon lokale MP4',()=>reveal(task)));
   const download=el('a','Download MP4');
   download.href=downloadUrl(info);download.download='';
   actions.append(download);
   if(info.external==='verified'&&info.name!==info.filename)contents.append(el('span','Download als '+info.name));
  }
  contents.append(actions);
  if(info.path){
   const details=el('details'),path=el('input');
   path.value=info.path;path.readOnly=true;
   path.setAttribute('aria-label','Volledig bestandspad');
   const copy=button('Pad kopiëren',async()=>{
    try{await navigator.clipboard.writeText(info.path);say('Pad gekopieerd.')}
    catch{path.focus();path.select();say('Druk op Ctrl+C om het pad te kopiëren.')}
   });
   details.append(el('summary','Volledig pad'),path,copy);
   details.open=!info.canReveal;
   contents.append(details);
  }
  row.append(contents);body.append(row);
 }
 function recovery(task,info){
  const backupMissing=['missing','changed','unavailable','failed'].includes(info.external);
  if(backupMissing){
   const note={
    changed:'De kopie wijkt af van de export. Het bestaande bestand blijft staan.',
    missing:'De kopie staat niet meer in de gekozen map.',
    unavailable:'De gekozen map is niet bereikbaar.',
    failed:'Het is niet gelukt de extra kopie op te slaan.'
   };
   body.append(el('p',note[info.external]+(info.expectedLocation?' Laatste locatie · '+info.expectedLocation:''),'cvFileWarn'));
  }
  if(info.internal==='missing'&&info.external==='verified'){
   body.append(el('p','De MP4 ontbreekt in Mijn clips. Je kunt de gecontroleerde kopie terugzetten om de clip weer af te spelen.','cvFileWarn'));
   body.append(button('Herstel in Mijn clips',()=>run(task,'MP4 terugzetten…',async()=>{
    const restored=await call(task,'restore');
    task.message='De clip staat weer in Mijn clips.';
    void refresh();
    return restored;
   }),'primary'));
  }else if(info.internal==='changed'||info.internal==='unavailable'){
   body.append(el('p','De interne MP4 is gewijzigd of niet toegankelijk. Open de editor om een nieuwe versie te maken.','cvFileWarn'));
  }
  if(!info.canRelink){
   body.append(el('p','Het originele bestand ontbreekt en er zijn geen controlegegevens. Exporteer opnieuw vanuit de editor.'));
   return;
  }
  const box=el('details');
  const path=el('input');
  path.type='text';path.autocomplete='off';path.maxLength=1026;
  path.placeholder='Plak hier het pad van de MP4';
  const form=el('form');
  const link=el('button','Controleer en koppel');
  link.type='submit';path.required=true;
  form.append(field('Volledig bestandspad',path),link);
  form.onsubmit=event=>{
   event.preventDefault();
   run(task,'Inhoud vergelijken…',async()=>{
    const moved=await call(task,'relink',{path:path.value.trim().replace(/^"(.*)"$/,'$1')});
    task.message='De verplaatste MP4 is gecontroleerd en gekoppeld.';
    void refresh();
    return moved;
   });
  };
  box.open=info.state==='missing'||info.external==='missing';
  box.append(el('summary','Bestand zoeken'),el('p','Klik in Verkenner met rechts op de verplaatste MP4 en kies ‘Als pad kopiëren’. Alleen een identieke kopie wordt gekoppeld.'),form);
  body.append(box);
 }

 function settings(task,info){
  const box=el('details'),form=el('form'),mode=el('select'),name=el('input'),folder=el('input');
  box.open=['draft','stale'].includes(info.state)||info.external==='failed';
  box.append(el('summary',info.state==='ready'?'Naam en map voor volgende exports':'Naam en map'));
  const pre=el('p',info.planned+' › '+info.name,'cvFilePlan');
  if(info.desktop)mode.add(new Option('Mijn clips + Montages','desktop'));
  mode.add(new Option('Alleen in Mijn clips','library'));
  mode.value=info.choice.mode;
  name.type=folder.type='text';name.maxLength=folder.maxLength=72;
  name.value=info.choice.name;name.placeholder=info.defaultName.slice(0,-4);
  folder.value=info.choice.folder;folder.placeholder='Automatisch op datum en maker';
  const sub=field('Submap in Montages',folder);
  sub.hidden=mode.value!=='desktop';
  const submit=el('button','Instellingen bewaren','primary');
  submit.type='submit';
  const controls=el('div',null,'cvFileActions');
  controls.append(submit);
  let copy;
  if(info.internal==='verified'&&info.desktop&&info.choice.mode==='desktop'){
   copy=button('Maak nu een kopie',()=>run(task,'Kopie maken en controleren…',async()=>{
    const result=await call(task,'copy');
    task.message='De kopie is gecontroleerd. De vorige bestanden blijven staan.';
    void refresh();
    return result;
   }));
   controls.append(copy);
  }
  form.oninput=()=>{
   sub.hidden=mode.value!=='desktop';
   pre.textContent='Bewaar je keuze om de nieuwe locatie te zien.';
   if(copy)copy.disabled=true;
  };
  form.onsubmit=event=>{
   event.preventDefault();
   run(task,'Locatie bewaren…',async()=>{
    const updated=await call(task,'settings',{mode:mode.value,folder:folder.value.trim(),name:name.value.trim().replace(/\.mp4$/i,'')});
    updateHint(updated);
    task.message='Bewaard voor deze clip · '+updated.planned+' › '+updated.name;
    return call(task,'status');
   });
  };
  form.append(pre,field('Opslaan in',mode),sub,field('Bestandsnaam voor kopie en download · .mp4',name),
   el('small','Leeg laten voor een automatische naam. Bij een naamconflict krijgt de kopie een volgnummer.'),controls);
  box.append(form);body.append(box);
 }
 function render(task,info){
  task.info=info;task.play=null;
  release();
  const draft=['draft','stale'].includes(info.state);
  const foundCopy=info.internal==='missing'&&info.external==='verified';
  heading.textContent=draft?'Exportinstellingen':foundCopy?'Kopie gevonden':info.state==='ready'?'Je clip is klaar':'MP4 niet gevonden';
  body.append(el('h3',info.title));
  if(draft){
   body.append(el('p',info.state==='draft'?'Dit is een concept in Mijn clips. Je hebt nog geen MP4 gemaakt.':'De laatste MP4 hoort bij een eerdere versie. Exporteer je huidige montage opnieuw.'));
  }else{
   fileView(task,info);
   recovery(task,info);
  }
  settings(task,info);
  if(draft)body.append(editAction(info,location.hash==='#edit'&&window.cvEditor?.currentClip()?.id===info.id?'Terug naar de editor':'Bewerken'));
 }
 async function open(id,action,expected){
  if(!id)return;
  const task=session={id,expected};
  release();
  heading.textContent='Bestandslocatie';
  if(!dialog.open)dialog.showModal();
  dialog.scrollTop=0;
  const result=await run(task,'Bestand controleren…',()=>call(task,'status',expected));
  if(!result||task!==session||!dialog.open)return;
  if(action==='play')task.play?.();
  if(action==='reveal'){
   if(['verified','off'].includes(result.external))await reveal(task);
   else say('De gekozen map kon niet worden bevestigd. Bekijk de beschikbare opties hieronder.',true);
  }
 }
 function past({owner,pastExport,revision}){
  if(!owner||!pastExport||!Number.isSafeInteger(Number(revision)))return;
  const task=session={id:owner};
  release();
  heading.textContent='Eerdere export · versie '+revision;
  if(!dialog.open)dialog.showModal();
  dialog.scrollTop=0;
  const player=el('video',null,'cvPastExport');
  player.controls=true;player.playsInline=true;
  player.setAttribute('aria-label',heading.textContent);
  say('Eerdere MP4 controleren…');
  player.onloadedmetadata=()=>{if(task===session)say('Je bekijkt de eerdere export. Je huidige montage blijft bewaard.')};
  player.onerror=()=>{
   if(task!==session)return;
   player.hidden=true;
   say('Deze eerdere MP4 is niet meer beschikbaar of kon niet worden gecontroleerd.',true);
  };
  body.append(player,button('Naar de huidige versie',()=>open(owner)));
  player.src=route(owner,'history')+'/'+encodeURIComponent(pastExport);
  for(const id of ['sourceVideo','renderVideo'])document.getElementById(id)?.pause();
  player.play().catch(()=>{});
 }
 document.addEventListener('click',event=>{
  const trigger=event.target.closest('button[data-delivery],button[data-reveal],button[data-play-delivery],button[data-past-export]');
  if(!trigger)return;
  if(trigger.dataset.pastExport)return past(trigger.dataset);
  const {delivery,reveal,playDelivery,artifact,revision,receipt}=trigger.dataset;
  void open(delivery||reveal||playDelivery,reveal?'reveal':playDelivery?'play':null,artifact!==undefined?{artifact,revision:Number(revision),receipt}:undefined);
 });

 // One small, non-modal destination hint per selected edit. Refreshes of the
 // queue must not repeatedly read or hash files in the background.
 const editor=window.cvEditor;
 const exportButton=document.getElementById('studioExport');
 const hint=button('Bestandslocatie',()=>open(editor?.currentClip()?.id),'cvDeliveryHint');
 hint.hidden=true;
 document.getElementById('studioTitle')?.after(hint);
 let lastKey='',sequence=0;
 function updateHint(info){
  const clip=editor?.currentClip();
  if(!clip||clip.id!==info.id||clip.revision!==info.revision)return;
  const receipt=clip.export?.delivery;
  const ready=clip.export?.revision===clip.revision&&!clip.exportMissing&&receipt?.clipId===clip.id;
  hint.textContent=ready?'Je clip is klaar · '+receipt.location:'Opslaan in · '+info.planned;
  if(ready&&receipt.desktop==='failed')hint.textContent='Kopie mislukt · Open Mijn clips';
  if(clip.exportMissing)hint.textContent='Bestand zoeken';
  hint.title=ready?receipt.filename:info.name;
  hint.hidden=false;
 }
 async function sync(){
  const clip=editor?.currentClip();
  if(location.hash!=='#edit'||!clip){
   lastKey='';hint.hidden=true;sequence++;return;
  }
  const key=[clip.id,clip.revision,clip.export?.delivery?.token,clip.exportMissing].join('/');
  if(lastKey===key)return;
  lastKey=key;
  const request=++sequence;
  hint.hidden=false;hint.textContent='Bestandslocatie…';hint.title='';
  try{
   const next=await post(route(clip.id,'plan'),{});
   if(request===sequence)updateHint(next);
  }catch{if(request===sequence)hint.textContent='Bestandslocatie controleren'}
 }
 for(const event of ['cv-editor-paint','cv-state','hashchange'])window.addEventListener(event,sync);
 // Keep the editor's existing render handler for drafts, unsaved edits and
 // conflicts. A ready export uses the same verified download as the library.
 exportButton?.addEventListener('click',event=>{
  const clip=editor?.currentClip();
  if(!clip||typeof readyDownload!=='function'||!readyDownload())return;
  event.preventDefault();event.stopImmediatePropagation();
  const link=el('a');
  link.href=downloadUrl(clip);link.download='';
  document.body.append(link);link.click();link.remove();
 },true);
 window.clipDelivery={open,downloadUrl};
 sync();
})();
