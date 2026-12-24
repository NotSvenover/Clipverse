
const video=$('#sourceVideo'), rendered=$('#renderVideo'), canvas=$('#liveCanvas');
const vaultFont=new FontFace('VaultTitle','url(/fonts/TikTokSans-Black.ttf)');
document.fonts.add(vaultFont);
vaultFont.load().then(()=>{if(activeDraft())drawFrame()}).catch(()=>console.warn('Titellettertype niet geladen'));
const ctx=canvas.getContext('2d'), stage=$('#previewStage'), tracks=$('#timelineTracks');
const settings=[...document.querySelectorAll('[data-setting]')];
const presetLabel=document.createElement('label'),studioPreset=document.createElement('select'),presetHint=document.createElement('small');
studioPreset.id='studioPreset';
presetHint.className='muted';
presetLabel.append('Montagestijl',studioPreset,presetHint);
$('#studioSettings').prepend(presetLabel);
const inspector=$('#studioSettings');
const hookField=inspector.querySelector('[data-setting="hook"]');
const titleCount=document.createElement('small');
hookField.after(titleCount);
const suggestTitle=document.createElement('button');
suggestTitle.type='button';
suggestTitle.textContent='Titel bedenken';
function drawTitleIcon(ctx,layers,size){
   for(const {shape,color,border} of layers){
    const path=new Path2D(shape.replace(/m/g,'M').replace(/b/g,'C').replace(/l/g,'L'));
    if(border){
     ctx.lineJoin='round';ctx.lineWidth=200*border/size;ctx.strokeStyle='#100A09';ctx.stroke(path);
    }
    ctx.fillStyle='#'+color;ctx.fill(path);
   }
}
const iconBar=document.createElement('div');
iconBar.style.cssText='display:flex;align-items:center;gap:6px';
suggestTitle.style.flex='1';
hookField.closest('label').after(iconBar);
iconBar.append(suggestTitle);
for(const [icon,name] of [['😭','Huilend gezicht'],['💀','Schedel']]){
 const button=document.createElement('button'),art=document.createElement('canvas');
 button.type='button';
 button.title=name+' toevoegen of verwijderen';
 button.setAttribute('aria-label',button.title);
 button.style.cssText='padding:4px;min-width:40px;min-height:40px';
 art.width=art.height=100;
 art.style.cssText='width:28px;height:28px;vertical-align:middle';
 drawTitleIcon(art.getContext('2d'),clipverseCaptions.titleEmoji(icon,0,0,100),100);
 button.append(art);
 button.onclick=()=>{
  const doc=activeDraft();
  if(!doc)return;
  const title=hookField.value.trim();
  const match=title.match(/(😭|💀)\uFE0F?$/u);
  const label=match?title.slice(0,match.index).trimEnd():title;
  const value=match?.[1]===icon?label:(label+' '+icon).trim();
  if(value.length>90){titleCount.textContent='Maak ruimte voor de emoji door de titel in te korten.';return}
  editDoc(d=>{d.hook=value;d.hookEnabled=true});
 };
 iconBar.append(button);
}
suggestTitle.title='Gebaseerd op de eerste 3 seconden. Blijft de hele clip zichtbaar in HypeVault.';
$('#newPairs').onclick=async e=>{
 const button=e.currentTarget,results=$('#pairResults');
 button.disabled=true;results.textContent='Nieuwe momenten zoeken in opnames met transcript…';
 try{
  const {clips}=await post('/api/platform-batch',{unusedOnly:$('#unusedOnly').checked});
  await refresh();
  results.textContent=clips.length?'Open een concept · ':'Geen nieuw volledig verhaal gevonden. Analyseer eerst meer opnames.';
  for(const clip of clips){
   const link=document.createElement('button');link.type='button';link.textContent=clip.title;
   link.onclick=()=>studioOpen(clip.id);results.append(link);
  }
 }catch(e){results.textContent=e.message}finally{button.disabled=false}
};
const titleChips=document.createElement('div');
titleChips.id='titleChips';
iconBar.after(titleChips);
const pairButton=document.createElement('button'),pairLinks=document.createElement('div'),noteField=document.createElement('input');
noteField.maxLength=52;noteField.placeholder='Extra tekst bij de reactie';noteField.hidden=true;
noteField.setAttribute('aria-label',noteField.placeholder);
noteField.oninput=()=>editDoc(doc=>{doc.noteText=noteField.value});
pairButton.type='button';pairButton.textContent='Maak TikTok + Short';
pairButton.title='Twee bewerkbare concepten. Behoudt je montage als extra context ontbreekt.';
titleChips.after(noteField,pairButton,pairLinks);
pairButton.onclick=async()=>{
 const entry=current;if(!entry)return;
 pairButton.disabled=true;pairLinks.replaceChildren();
 try{
  if(!await saveDraft(entry))throw Error('Sla de montage eerst op.');
  const result=await post('/api/clips/'+entry.id+'/platform-pair',{revision:entry.revision});
  await refresh();
  if(entry!==current)return;
  pairLinks.dataset.clip=entry.id;
  result.ids.forEach((id,i)=>{
   const button=document.createElement('button');button.type='button';
   button.textContent=i?'Open Short':'Open TikTok';button.onclick=()=>studioOpen(id);pairLinks.append(button);
  });
 }catch(e){error(e)}finally{pairButton.disabled=false}
};
function drawTitleChips(doc){
 titleChips.hidden=!['gold','vault'].includes(doc.titleStyle)||doc.hookEnabled===false||!doc.hook;
 if(titleChips.hidden)return;
 const marked=clipverseCaptions.titleWords(doc.hook,doc.hookAccent,doc.titleStyle);
 const key=w=>w.toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
 titleChips.replaceChildren();
 titleChips.style.setProperty('--titleTint','#'+clipverseCaptions.titleColor(doc.titleTint));
 const label=document.createElement('small');
 titleChips.classList.toggle('ice',doc.titleStyle==='vault');
 label.textContent=doc.titleStyle==='vault'?'Kies maximaal 3 accentwoorden':'Hele clip zichtbaar · kies de accentwoorden';
 titleChips.append(label);
 const add=(text,on,fn)=>{
  const button=document.createElement('button');
  button.type='button';button.textContent=text;
  button.setAttribute('aria-pressed',String(on));
  button.onclick=()=>editDoc(next=>{next.hookAccent=fn()});
  titleChips.append(button);
 };
 for(const word of doc.hook.split(/\s+/)){
  const token=key(word);if(!token)continue;
  add(word,marked.has(token),()=>{
   const words=new Set(doc.hook.split(/\s+/).map(key).filter(k=>marked.has(k)));
   if(words.has(token))words.delete(token);else if(doc.titleStyle!=='vault'||words.size<3)words.add(token);
   return [...words].join(',')||'-';
  });
 }
 add('Auto',!doc.hookAccent,()=>'');
 add('Alles wit',doc.hookAccent==='-',()=>'-');
}
suggestTitle.onclick=async()=>{
 const doc=activeDraft(),id=currentClip()?.id;
 if(!doc||!id)return;
 const {start,end,segments,captions,speed,hook}=doc;
 try{
  const result=await post('/api/clips/'+id+'/opening',{start,end,segments,captions,speed});
  if(currentClip()?.id!==id||activeDraft()?.hook!==hook)return;
  if(result.skip){titleCount.textContent='Probeer deze scène zonder titel. Zet daarvoor Titel tonen uit.';return}
  if(!result.hook){titleCount.textContent='Geen duidelijk onderwerp. Vul zelf een korte titel in.';return}
  editDoc(d=>{d.hook=result.hook;d.hookEnabled=true;if(d.hookAccent!=='-')d.hookAccent=result.hookAccent||''});
 }catch(e){titleCount.textContent=e.message}
};
function updateTitleCount(){
 const length=hookField.value.trim().length;
 titleCount.textContent=length>48?'Lange titel · probeer minder dan 49 tekens':length+' / 90 tekens';
 titleCount.style.color=length>48?'#ffd17f':'#a7a5bc';
}
hookField.addEventListener('input',updateTitleCount);
const extra=document.createElement('details');
extra.innerHTML='<summary>Meer instellingen</summary>';
inspector.append(extra);
extra.append(presetLabel);
for(const key of ['layout','hookAccent'])extra.append(inspector.querySelector('[data-setting="'+key+'"]').closest('label'));
extra.append($('#studioWatermark'));
$('#titleBelowTabs').onclick=()=>editDoc(doc=>{
 doc.titlePlacement='overlay';
 doc.titleY=clipverseCaptions.tiktokTitleY;
});
$('#hvApply').onclick=()=>editDoc(doc=>{
 const preset=studioPresets['viral-streamer'];
 if(!preset)return;
 const manual=doc.layout==='camera';
 Object.assign(doc,preset.settings,{preset:'viral-streamer',hookEnabled:true,hideCaptions:false,gameTop:false,titlePoster:true,titleStyle:'vault',titleTint:'claugh',titlePlacement:'overlay',titleY:768});
 if(manual)doc.layout='camera';
 if(doc.hook===source(currentClip()?.sourceId)?.name)doc.hook='';
});
for(const button of inspector.querySelectorAll('[data-cam-order]'))button.onclick=()=>editDoc(doc=>{
 const below=button.dataset.camOrder==='bottom';
 if(doc.gameTop===below&&doc.layout!=='blur'&&(below||!['vault','story','card','gold'].includes(doc.titleStyle)||doc.titleY===768))return;
 if(doc.layout==='blur')doc.layout='viral';
 doc.gameTop=below;
 if(['vault','story','card','gold'].includes(doc.titleStyle)){
  if(!below){doc.titlePlacement='overlay';doc.titleY=768}
  else if(doc.titleY===768)doc.titleY=330;
 }
});
for(const button of inspector.querySelectorAll('[data-side]'))button.onclick=()=>editDoc(doc=>{
 const side=button.dataset.side;
 if(side==='group')doc.layout='blur';
 else if(side==='auto')doc.layout='viral';
 else Object.assign(doc,{layout:'camera',cropX:side==='left'?.22:.78,cropY:.81,zoom:1.04,gameFocus:side==='left'?.76:.24,gameZoom:1.32});
});
$('#adjustCam').onclick=()=>editDoc(doc=>{
 const clip=currentClip(),box=clip?.export?.camera||clip?.hostCamera;
 if(!box)return;
 Object.assign(doc,{layout:'camera',cropX:box.x+box.w/2,cropY:box.y+box.h/2,zoom:clamp(.4/box.h,1,5)});
});
$('#hvApply').disabled=true;
const toggleClips=$('#toggleClips');
toggleClips.onclick=()=>{
 const hidden=$('.studio').classList.toggle('focusCut');
 toggleClips.textContent=hidden?'Clips tonen':'Clips verbergen';
 toggleClips.setAttribute('aria-expanded',String(!hidden));
 window.dispatchEvent(new Event('resize'));
};

studioPreset.add(new Option('Stijlen laden…',''));
let studioPresets={};
api('/api/short-presets').then(data=>{
 studioPresets=data;$('#hvApply').disabled=!data['viral-streamer'];
 studioPreset.replaceChildren(new Option('Bestaande instellingen',''));
 studioPreset.options[0].disabled=true;
 for(const [id,preset] of Object.entries(data))studioPreset.add(new Option(preset.label,id));
 paintStudioPreset();
}).catch(()=>{studioPreset.replaceChildren(new Option('Stijlen niet beschikbaar',''));});
function paintStudioPreset(){
 const draft=activeDraft(),id=draft?.preset;
 const preset=Object.hasOwn(studioPresets,id)?studioPresets[id]:null;
 studioPreset.value=preset?id:'';
 presetHint.textContent=preset?.description||'Kies een stijl om de beeld-, tekst- en audio-instellingen te wijzigen.';
 if(preset&&id!=='original'){
  const timed=draft.captions.some(segment=>clipverseCaptions.timedWords(segment));
  presetHint.textContent+=timed
   ? ' Maximaal '+(draft.wordsPerGroup||5)+' '+(draft.wordsPerGroup===1?'woord':'woorden')+' per groep bij woordtiming.'
   : ' Zonder woordtijdcodes blijft de tekst per segment in beeld.';
 }
}
studioPreset.onchange=()=>{
 const preset=studioPresets[studioPreset.value];
 if(activeDraft()&&preset)editDoc(doc=>Object.assign(doc,preset.settings,{preset:studioPreset.value}));
};
const defaults={cutawayExtra:0,hideCutaway:false,titleTint:'claugh',titlePoster:false,fitInset:true,titlePlacement:'bands',titleY:180,titleScale:1,gameY:.5,gameFocus:.5,gameZoom:1,gameTop:false,titleStyle:'classic',hideCaptions:false,eraseSubtitles:false,eraseY:72,eraseH:10,reducedMotion:false,accent:'DFCC4C',wordsPerGroup:5,cropX:.5,cropY:.5,zoom:1,blur:22,captionFont:'Arial',captionSize:76,captionOutline:7,captionBottom:0,safeInset:0,normalizeAudio:true,emphasis:false,denoise:false,hook:'',hookEnabled:true,hookAccent:'',safeZone:'tiktok',color:'FFFFFF',review:'pending'};
const drafts=new Map(), browserSelection=new Set(), projectSelection=new Set(), trashSelection=new Set();
let current=null, mode='edit', selectedPart=0, windowStart=0, windowEnd=0, drag=null, waveRequest=null, projectScope='';
const tabId=(()=> {
 try{
  const existing=sessionStorage.getItem('clipverse-editor-tab');
  if(existing)return existing;
  const id=crypto.randomUUID();sessionStorage.setItem('clipverse-editor-tab',id);return id;
 }catch{return crypto.randomUUID();}
})();
const draftPrefix=id=>'clipverse-editor:'+id+':';
const localKey=id=>draftPrefix(id)+tabId;
function loadLocalDraft(id){
 const preferred=JSON.parse(localStorage.getItem(localKey(id)));
 if(preferred)return {key:localKey(id),...preferred};
 const available=[];
 for(let i=0;i<localStorage.length;i++){
  const key=localStorage.key(i);
  if(!key?.startsWith(draftPrefix(id)))continue;
  const draft=JSON.parse(localStorage.getItem(key));
  if(draft?.doc)available.push({key,...draft});
 }
 return available.sort((a,b)=>b.changed-a.changed)[0];
}
function snapshot(item){
 return {noteAt:item.editorial?.at,noteText:item.editorial?.text,...Object.fromEntries(settings.map(el=>[el.dataset.setting,item[el.dataset.setting]??defaults[el.dataset.setting]])),captionStyle:item.captionStyle,captionProfile:item.captionProfile,
  gameTop:item.gameTop===true,layout:item.layout??'fit',preset:item.preset,outputRatio:item.outputRatio??'9:16',
  speed:item.speed??1,outputSize:item.outputSize,outputFps:item.outputFps,bitrate:item.bitrate,
  contrast:item.contrast,saturation:item.saturation,brightness:item.brightness,
  segments:structuredClone(item.segments??[{start:item.start,end:item.end}]),captions:structuredClone(item.captions||[])};
}
function activeDraft(entry=current){return entry?.doc;}
function readyDownload(){
 const clip=currentClip();
 return clip&&exported(clip)&&clip.revision===current.revision&&!current.dirty&&!current.pending&&!current.conflict;
}
function status(){
 $('#saveState').textContent=current?.message||'';
 $('#recoverDraft').hidden=!current?.conflict;
 $('#reloadDraft').hidden=!current?.conflict;
 const request=current?.requestedRender;
 const job=current&&state?.jobs?.find(j=>request?j.id===request.id:
  ['export','preview'].includes(j.type)&&j.clipIds?.includes(current.id)&&['queued','running'].includes(j.status));
 const busy=job&&['queued','running'].includes(job.status);
 const disabled=!current||Boolean(current.conflict||request||busy||current.submitting)||!currentClip();
 const label=(request?.kind||job?.type)==='preview'?'Rendercontrole':'Export';
 const progress=job?.status==='queued'?'In wachtrij…':'Bezig…';
 $('#studioExport').textContent=busy&&job.type==='export'?progress:current?.submitting?'Even wachten…':readyDownload()?'Download MP4':'Exporteer MP4';
 if(busy&&!current.conflict&&!current.dirty)$('#saveState').textContent=label+(job.status==='queued'?' wacht op een vrije plek in de wachtrij.':' wordt gemaakt…');
 $('#studioExport').disabled=disabled;$('#studioProof').disabled=disabled;
}
function store(entry){
 try{localStorage.setItem(entry.localKey,JSON.stringify({revision:entry.revision,doc:entry.doc,changed:Date.now()}));}
 catch{entry.message='Lokale opslag vol. Houd dit tabblad open tot het concept is opgeslagen.';}
}
function queueSave(entry){
 entry.dirty=true; entry.message='Concept wordt opgeslagen…';
 store(entry);status();
 clearTimeout(entry.timer);
 entry.timer=setTimeout(()=>void saveDraft(entry),450);
}
window.saveBeforeRestart=async()=>{
 for(const draft of drafts.values()){
  clearTimeout(draft.timer);
  if(draft.conflict||((draft.dirty||draft.pending)&&!await saveDraft(draft)))throw Error('Herstart gestopt. Controleer het niet-opgeslagen concept in de editor.');
 }
};
async function saveDraft(entry){
 clearTimeout(entry.timer);
 if(entry.pending){await entry.pending;return entry.dirty&&!entry.conflict?saveDraft(entry):!entry.conflict;}
 if(entry.conflict)return false;
 if(!entry.dirty)return true;
 const doc=structuredClone(entry.doc), revision=entry.revision;
 const body={...doc,start:doc.segments[0].start,end:doc.segments.at(-1).end,revision};
 entry.dirty=false;
 entry.pending=(async()=>{
  try{
   const response=await fetch('/api/clips/'+entry.id,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
   const result=await response.json().catch(()=>({}));
   if(response.status===409){entry.conflict=result.clip;throw Error('Conflict met een andere editor. Je concept is lokaal bewaard.');}
   if(!response.ok)throw Error(result.error||'Concept kon niet worden opgeslagen (HTTP '+response.status+').');
   entry.revision=result.revision;
   if(entry.dirty)store(entry);
   else{
    try{if(JSON.parse(localStorage.getItem(entry.localKey))?.revision===revision&&JSON.stringify(JSON.parse(localStorage.getItem(entry.localKey)).doc)===JSON.stringify(doc))localStorage.removeItem(entry.localKey);}catch{}
   }
   entry.message=entry.dirty?'Concept wordt opgeslagen…':'Concept opgeslagen';
   return true;
  }catch(problem){
   entry.dirty=true;entry.message=problem.message;store(entry);
   return false;
  }finally{status();}
 })();
 const ok=await entry.pending;
 entry.pending=null;
 if(ok&&entry.dirty)return saveDraft(entry);
 return ok;
}
function studioOpen(id){
 const clip=state?.clips.find(c=>c.id===id);
 if(!clip)return;
 if(current?.id===id&&!video.error){location.hash='edit';return;}
 if(current?.dirty)void saveDraft(current);
 video.pause();rendered.pause();
 let entry=drafts.get(id);
 if(!entry||(!entry.dirty&&!entry.pending&&clip.revision>entry.revision)){
  entry={id,localKey:localKey(id),revision:clip.revision,doc:snapshot(clip),undo:[],redo:[],message:'Concept opgeslagen'};
  try{
   const local=loadLocalDraft(id);
   if(local?.doc&&local.doc.segments?.length){
    entry.localKey=local.key;entry.doc=local.doc;entry.revision=local.revision;entry.dirty=true;
    if(local.revision!==clip.revision){entry.conflict=clip;entry.message='Opgeslagen concept conflicteert met de serverversie.';}
    else queueSave(entry);
   }
  }catch{}
  drafts.set(id,entry);
 }
 current=entry; selectedPart=0;
 $('#studioTitle').textContent=clip.title;
 $('#shortFromDraft').hidden=!clip.directDraft;
 $('#shortFromDraft button').dataset.shortSource=clip.sourceId;
 $('#studioSettings').disabled=false;
 const src=source(clip.sourceId);
 if(!src){error(Error('Bron niet beschikbaar. Open het project opnieuw.'));return;}
 const makeCopy=playSource(video,src,$('#previewStatus'));
 $('#forceProxy').onclick=async()=>{
  if(current!==entry)return;
  if(mode!=='edit')setMode('edit');
  if(video.getAttribute('src')?.includes('browser=1')){$('#previewStatus').textContent='Afspeelkopie is al actief.';return}
  const at=video.currentTime;
  video.pause();
  await makeCopy();
  if(current===entry&&video.getAttribute('src')?.includes('browser=1')){
   video.addEventListener('loadedmetadata',()=>{if(current===entry)seek(at)},{once:true});
  }
 };
 video.onloadedmetadata=()=>{video.playbackRate=(entry.doc.speed??1)*(+$('#previewSpeed').value||1);if(mode==='edit'||mode==='source')seek(entry.doc.segments[0].start)};
 $('#timelineZoom').value='context';
 windowStart=0;
 setMode(clip.captionProfile==='dynamic'&&clip.export?.revision===clip.revision&&!current.dirty?'export':'edit',entry.doc.segments[0].start);paintEditor();refreshBrowser();location.hash='edit';
}
function currentClip(){return state?.clips.find(c=>c.id===current?.id);}
$('#storyTrim').onclick=async()=>{
 const clip=currentClip(),note=$('#storyState'),button=$('#storyTrim');
 if(!clip||current.dirty||current.pending||current.conflict){note.textContent='Selecteer en bewaar eerst je clip.';return;}
 button.disabled=true;
 note.textContent='ClipsAI knipt de bron…';
 try{
  const r=await fetch('/api/clips/'+encodeURIComponent(clip.id)+'/story-source',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({revision:clip.revision})});
  if(!r.ok)throw Error(r.status===409?'Controleer de revisie en wacht tot ClipsAI vrij is.':'Knippen mislukt. Controleer de bron en ClipsAI-installatie.');
  const link=document.createElement('a');
  link.href=URL.createObjectURL(await r.blob());link.download='Clipverse-bron.mp4';link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),60000);
  note.textContent='Bronfragment klaar.';
 }catch(e){note.textContent=e.message;}
 finally{button.disabled=false;}
};
function srcInfo(){return source(currentClip()?.sourceId)?.media;}
function commit(next,previous){
 if(!current)return;
 const before=previous??current.doc;
 if(JSON.stringify(before)===JSON.stringify(next))return;
 current.undo.push(structuredClone(before));
 if(current.undo.length>100)current.undo.shift();
 current.redo=[];
 current.doc=next;queueSave(current);
 if(mode==='proof'||mode==='export')setMode('edit');
 paintEditor(false);
}
function restoreHistory(direction){
 if(!current||!current[direction].length)return;
 const other=direction==='undo'?'redo':'undo';
 current[other].push(current.doc);
 current.doc=current[direction].pop();queueSave(current);paintEditor();
}
function editDoc(change){
 const next=structuredClone(activeDraft());
 change(next);commit(next);
}
function paintEditor(rebuildCaptions=true){
 const doc=activeDraft();if(!doc)return;
 pairLinks.hidden=!!pairLinks.dataset.clip&&pairLinks.dataset.clip!==current.id;
 noteField.hidden=doc.noteText===undefined;
 if(document.activeElement!==noteField)noteField.value=doc.noteText||'';
 video.playbackRate=(doc.speed??1)*(+$('#previewSpeed').value||1);
 paintStudioPreset();
 window.dispatchEvent(new Event('cv-editor-paint'));
 for(const el of settings){
  const key=el.dataset.setting,value=doc[key]??defaults[key];
  if(document.activeElement===el)continue;
  if(el.type==='checkbox')el.checked=value;
  else el.value=el.type==='color'?'#'+value:value;
 }
 updateTitleCount();
 drawTitleChips(doc);
 $('#adjustCam').hidden=!(currentClip()?.export?.camera||currentClip()?.hostCamera);
 inspector.querySelector('[data-setting=titleY]').disabled=doc.titlePlacement!=='overlay'&&!clipverseCaptions.stageTitle(doc);
 for(const button of inspector.querySelectorAll('[data-cam-order]')){
  button.setAttribute('aria-pressed',String(doc.layout!=='blur'&&(button.dataset.camOrder==='bottom')===!!doc.gameTop));
 }
 $('#camNote').textContent=doc.layout==='blur'?'Groepsbeeld zonder aparte facecam':doc.layout==='viral'&&!currentClip()?.hostCamera&&!currentClip()?.export?.camera?'Geen camera gevonden? Open Uitsnede aanpassen.':doc.gameTop?'Gameplay boven · facecam onder':'Facecam boven · gameplay onder';
 $('#hvFrame').hidden=!['camera','viral','blur'].includes(doc.layout);
 const stageOption=inspector.querySelector('[data-setting=titlePlacement] option[value=stage]');
 stageOption.disabled=doc.layout!=='track'||doc.titleStyle!=='vault';
 inspector.querySelector('[data-setting=titleTint]').closest('label').hidden=doc.titleStyle!=='vault';
 inspector.querySelector('[data-setting=titlePoster]').closest('label').hidden=doc.titleStyle!=='gold';
 inspector.querySelector('[data-setting=hookAccent]').closest('label').hidden=['story','card'].includes(doc.titleStyle);
 if(srcInfo())paintTimeline();
 if(rebuildCaptions)paintCaptions();
 status();drawFrame();
}
for(const el of settings){
 let before;
 const change=()=>{
  const key=el.dataset.setting;
  if(!activeDraft()||(el.type==='number'&&!el.checkValidity()))return;
  const value=el.type==='checkbox'?el.checked:el.type==='range'||el.type==='number'?+el.value:el.type==='color'?el.value.slice(1):el.value;
  const apply=next=>{
   if(key==='layout'&&next.layout==='headline'&&value==='fit')next.hookEnabled=false;
   next[key]=value;
   if(key==='titlePlacement'&&value==='stage')next.titleY=348;
   if(next.titlePlacement==='stage'&&(next.layout!=='track'||next.titleStyle!=='vault'))next.titlePlacement='overlay';
   if(['gameFocus','gameY','gameZoom'].includes(key))next.fitInset=false;
   if(key==='titleStyle'&&['vault','card','story'].includes(value)){next.titleY=['camera','viral'].includes(next.layout)&&!next.gameTop?768:330;next.titlePlacement='overlay'}
   if(key==='layout'&&value==='headline')next.outputRatio='9:16';
   if(key==='outputRatio'&&value!=='9:16'&&next.layout==='headline'){
    next.layout='fit';next.hookEnabled=false;
   }
   if(key==='captionStyle'){
    if(value==='claugh')Object.assign(next,clipverseCaptions.claughCaptions);
    else next.captionSize=value==='minimal'?50:76;
   }
   if(['cropX','cropY','zoom'].includes(key)&&next.layout!=='camera')next.layout='manual';
   if(key==='blur'&&next.layout!=='headline')next.layout='blur';
  };
  if(el.type==='range'){
   before??=structuredClone(activeDraft());
   apply(current.doc);drawFrame();
  }else editDoc(apply);
 };
 el.addEventListener('input',()=>{if(el.type==='range'||el.type==='text')change();});
 el.addEventListener('change',()=>{
  if(el.type==='range'&&before){commit(structuredClone(current.doc),before);before=null;}
  else change();
 });
}
$('#recoverDraft').onclick=()=>{
 if(!current?.conflict||!confirm('De serverversie vervangen door je lokale concept?'))return;
 current.revision=current.conflict.revision;current.conflict=null;queueSave(current);
};
$('#reloadDraft').onclick=()=>{
 if(!current?.conflict||!confirm('Je lokale wijziging vervangen door de opgeslagen serverversie?'))return;
 current.revision=current.conflict.revision;current.doc=snapshot(current.conflict);current.conflict=null;current.dirty=false;
 current.undo=[];current.redo=[];current.message='Serverversie geladen';
 try{localStorage.removeItem(current.localKey);}catch{}
 paintEditor();
};
async function renderStudio(kind){
 const entry=current;if(!entry||entry.submitting||entry.requestedRender)return;
 entry.submitting=true;
 status();
 try{
  if(!await saveDraft(entry))return;
  const clip=currentClip();
  if(kind==='preview'&&clip?.id===entry.id&&clip.export?.revision===entry.revision)return setMode('export');
  if(kind==='preview'&&clip?.id===entry.id&&clip.preview?.revision===entry.revision)return setMode('proof');
  const job=await post('/api/clips/'+entry.id+'/'+kind,{revision:entry.revision});
  entry.requestedRender={id:job.id,kind,revision:entry.revision};
  entry.message=kind==='preview'?'Rendercontrole gestart':'Export gestart';
  await refresh();
 }catch(problem){entry.message=problem.message;}
 finally{entry.submitting=false;status();}
}
$('#studioPublish').onclick=()=>{
 if(current?.dirty||current?.pending||current?.conflict)return error(Error('Sla de wijzigingen op en exporteer opnieuw.'));
 const c=currentClip();
 if(c&&exported(c))window.openPublication(c.id);
};
$('#studioExport').onclick=()=>{
 if(!readyDownload())return renderStudio('export');
 const a=document.createElement('a');
 a.href=clipUrl(currentClip(),'download');
 a.download='';
 document.body.append(a);a.click();a.remove();
};
$('#studioProof').onclick=()=>renderStudio('preview');
function paintCaptions(){
 const list=$('#captionList'),doc=activeDraft();
 list.innerHTML=doc.captions.map((cue,i)=>'<div class="cue"><button class="cueTime" data-cue-seek="'+i+'">'+cue.start.toFixed(2)+' s</button><button data-cue-remove="'+i+'" aria-label="Verwijder zin">×</button><div class="studioPair"><label>Begin<input aria-label="Begin zin" data-cue="'+i+'" data-field="start" type="number" step=".01" min="0" value="'+cue.start+'"></label><label>Einde<input aria-label="Einde zin" data-cue="'+i+'" data-field="end" type="number" step=".01" min="0" value="'+cue.end+'"></label></div><textarea rows="2" maxlength="2000" aria-label="Zin" data-cue="'+i+'" data-field="text">'+esc(cue.text)+'</textarea></div>').join('');
}
$('#captionList').addEventListener('click',event=>{
 const seekIndex=event.target.dataset.cueSeek, removeIndex=event.target.dataset.cueRemove;
 if(seekIndex!==undefined)seek(activeDraft().captions[seekIndex].start);
 if(removeIndex!==undefined){editDoc(doc=>doc.captions.splice(+removeIndex,1));paintCaptions();}
});
function editCue(event){
 const {cue,field}=event.target.dataset;if(cue===undefined)return;
 const caption=activeDraft().captions[cue];
 const value=field==='text'?event.target.value:event.target.valueAsNumber;
 const next={...caption,[field]:value,manual:true};
 if(!Number.isFinite(next.start)||!Number.isFinite(next.end)||next.start<0||next.end<=next.start||next.end>srcInfo().duration){
  event.target.setCustomValidity('Gebruik geldige tijdcodes binnen de bron.');event.target.reportValidity();return;
 }
 event.target.setCustomValidity('');
 if(caption[field]===value)return;
 delete next.words;
 editDoc(doc=>{doc.captions[cue]=next;});
}
$('#captionList').addEventListener('change',editCue);
$('#captionList').addEventListener('input',event=>{event.target.setCustomValidity('');if(event.target.dataset.field==='text')editCue(event);});
$('#syncWords').onclick=async event=>{
 const button=event.currentTarget,entry=current,status=$('#captionRetryStatus');
 if(!entry)return;
 button.disabled=true;
 status.textContent='Woorden vergelijken met de opname…';
 try{
  if(!await saveDraft(entry))throw Error('Sla de huidige montage eerst op.');
  const revision=entry.revision;
  const result=await post('/api/clips/'+entry.id+'/sync-words',{revision});
  if(entry!==current)return;
  if(entry.dirty||entry.pending||entry.revision!==revision)throw Error('De montage is gewijzigd. Probeer opnieuw.');
  if(result.count)editDoc(doc=>{doc.captions=result.captions});
  status.textContent=[result.count?result.count+' tekstregels bijgewerkt.':'Geen betrouwbare aanpassingen gevonden.',...result.warnings].join(' ');
 }catch(e){if(entry===current)status.textContent=e.message}
 finally{button.disabled=false}
};
$('#retryCaptions')?.addEventListener('click',async event=>{
 const button=event.currentTarget,entry=current;
 if(!entry)return;
 button.disabled=true;
 const status=$('#captionRetryStatus');
 status.textContent='Lokale transcriptie wordt voorbereid…';
 try{
  if(!await saveDraft(entry))throw Error('Sla de huidige montage eerst op.');
  const result=await post('/api/clips/'+entry.id+'/transcribe',{revision:entry.revision,
    language:$('#captionLanguage').value,translate:$('#captionTranslate').checked});
  if(current!==entry){status.textContent='';return;}
  if(result.captions.length)editDoc(doc=>{
   const manual=doc.captions.filter(cue=>cue.manual);
   const fresh=result.captions.filter(cue=>!manual.some(item=>item.start<cue.end&&item.end>cue.start));
   doc.captions=[...manual,...fresh].sort((a,b)=>a.start-b.start);
  });
  status.textContent=[result.captions.length?'Nieuw transcript geladen.':'Geen bruikbare spraak gevonden. Controleer de bestaande tekst.',...result.warnings].join(' ');
 }catch(problem){status.textContent=problem.message;}
 finally{button.disabled=false;}
});
$('#addCaption').onclick=()=>{
 const start=Math.max(0,Math.min(video.currentTime,srcInfo().duration-.1));
 const end=Math.min(srcInfo().duration,start+2);
 editDoc(doc=>doc.captions.push({start,end,text:'',manual:true}));paintCaptions();
 $('#captionList textarea:last-child')?.focus();
};


const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));
function sourceAt(elapsed,segments){
 for(const part of segments){
  const length=part.end-part.start;
  if(elapsed<length)return part.start+elapsed;
  elapsed-=length;
 }
 return segments.at(-1).end;
}
function setMode(next,sourceTime){
 const clip=currentClip(),doc=activeDraft();
 const previous=mode==='proof'?clip?.preview:mode==='export'?clip?.export:null;
 const at=sourceTime??(previous?sourceAt(rendered.currentTime*(previous.speed??1),previous.sourceSegments??doc.segments):video.currentTime);
 mode=next;video.pause();rendered.pause();
 video.playbackRate=(mode==='edit'?doc.speed??1:1)*(+$('#previewSpeed').value||1);
 stage.dataset.mode=next;
 for(const el of document.querySelectorAll('[data-mode]'))if(el.tagName==='BUTTON')el.setAttribute('aria-pressed',el.dataset.mode===next);
 if(next==='export'||next==='proof'){
  const asset=next==='proof'?clip.preview:clip.export;
  const url=clipUrl(clip,next==='proof'?'proof':'last-export')+'?v='+asset.revision;
  const to=elapsedAt(at,asset.sourceSegments??doc.segments)/(asset.speed??1);
  if(rendered.getAttribute('src')!==url){rendered.onloadedmetadata=()=>{rendered.currentTime=Math.min(to,rendered.duration);};rendered.src=url;}
  else if(rendered.readyState)rendered.currentTime=Math.min(to,rendered.duration);
 }else if(previous&&video.readyState)video.currentTime=at;
 $('#previewStatus').textContent=next==='edit'?'Directe montagepreview · Rendercontrole toont de definitieve herkadrering, tekstanimatie en audio.':next==='export'?'Laatst gerenderde MP4':next==='proof'?'Controlepreview van het huidige concept':'Origineel bronbeeld';
 updatePosition();drawFrame();
}
$('#previewModes').onclick=event=>{const next=event.target.closest('button')?.dataset.mode;if(current&&next)setMode(next);};
function player(){return mode==='export'||mode==='proof'?rendered:video;}
function seek(t){
 if(mode==='export'||mode==='proof')setMode('edit');
 video.currentTime=clamp(t,0,srcInfo().duration);
 updatePosition();
}
function cover(x,y,w,h,panX=.5,panY=.5,zoom=1){
 const scale=Math.max(w/video.videoWidth,h/video.videoHeight)*zoom;
 const sw=w/scale,sh=h/scale;
 ctx.drawImage(video,(video.videoWidth-sw)*panX,(video.videoHeight-sh)*panY,sw,sh,x,y,w,h);
}
function fit(x,y,w,h,sx=0,sy=0,sw=video.videoWidth,sh=video.videoHeight){
 const scale=Math.min(w/sw,h/sh);
 ctx.drawImage(video,sx,sy,sw,sh,x+(w-sw*scale)/2,y+(h-sh*scale)/2,sw*scale,sh*scale);
}
function elapsedAt(t,segments){
 let elapsed=0;
 for(const part of segments){
  if(t<part.start)return elapsed;
  if(t<part.end)return elapsed+t-part.start;
  elapsed+=part.end-part.start;
 }
 return elapsed;
}
function drawFrame(){
 const doc=activeDraft();if(!doc||!video.videoWidth||video.readyState<2||mode!=='edit')return;
 const {segments}=doc,t=video.currentTime;
 const clip=currentClip();
 const framingAsset=[clip.preview,clip.export].find(asset=>asset?.revision===current.revision);
 const useFraming=Boolean(framingAsset)&&!current.dirty&&!current.pending&&clip.layout===doc.layout;
 const autoBox=doc.layout==='camera'&&clip.camera&&['cropX','cropY','zoom'].every(k=>doc[k]===(clip[k]??defaults[k]))?clip.camera:doc.layout==='viral'&&!clip.groupScene&&(!framingAsset||framingAsset.layout==='camera')&&(clip.export?.camera||clip.hostCamera);
 const layout=useFraming?framingAsset.layout:autoBox?'camera':doc.layout;
 const safe=Object.fromEntries(Object.entries(clipverseCaptions.safeZone(doc)).map(([key,value])=>[key,value/2]));
 Object.assign($('#safeGuide').style,{left:safe.left/5.4+'%',right:safe.right/5.4+'%',top:safe.top/9.6+'%',bottom:safe.bottom/9.6+'%'});
 ctx.fillStyle='#101014';ctx.fillRect(0,0,540,960);
 const gold=clipverseCaptions.titleBands(doc);
 if(layout==='camera'){
  const w=video.videoWidth,h=video.videoHeight;
  const box=clipFraming.fitBox(useFraming&&framingAsset.camera||autoBox||clipFraming.manual(doc,w/h),w/h,gold);
  const top=gold?99:0,gameHeight=gold?424:576,camHeight=gold?338:384;
  ctx.drawImage(video,w*box.x,h*box.y,w*box.w,h*box.h,0,top+(doc.gameTop?gameHeight:0),540,camHeight);
  const inset=doc.layout==='viral'&&doc.fitInset!==false&&(framingAsset||clip.export)?.inset;
  const panelY=top+(doc.gameTop?0:camHeight);
  if(inset){
   const rect=[w*inset.x,h*inset.y,w*inset.w,h*inset.h];
   ctx.save();ctx.beginPath();ctx.rect(0,panelY,540,gameHeight);ctx.clip();
   ctx.filter='blur(36px) brightness(.65)';ctx.drawImage(video,...rect,-40,panelY-40,620,gameHeight+80);
   ctx.restore();fit(0,panelY,540,gameHeight,...rect);
  }else cover(0,panelY,540,gameHeight,doc.gameFocus??.5,doc.gameY??.5,doc.gameZoom??1);
 }else if(layout==='blur'||layout==='headline'||layout==='viral'||layout==='speaker'){
  ctx.filter='blur('+(doc.blur??22)+'px) brightness(.77)';cover(-24,-24,588,1008);ctx.filter='none';
  if(layout==='headline')fit(0,240,540,480);
  else if(useFraming&&framingAsset.shared)fit(0,0,540,960,video.videoWidth*framingAsset.shared.x,0,video.videoWidth*framingAsset.shared.w,video.videoHeight);
  else fit(0,0,540,960);
 }else if(layout==='split'){
  fit(0,0,540,540);fit(0,540,540,420,video.videoWidth/2,video.videoHeight/2,video.videoWidth/2,video.videoHeight/2);
 }else if(layout==='manual')cover(0,0,540,960,doc.cropX,doc.cropY,doc.zoom);
 else if(layout==='track'){
  const framing=useFraming?framingAsset.framing:clip.tracking;
  const offset=framing?.interval?elapsedAt(t,segments)/(doc.speed??1)/framing.interval:0;
  const points=framing?.points||[],i=Math.min(Math.floor(offset),points.length-1);
  const center=points[i]===undefined?.5:framing?.cuts?.includes(i+1)?points[i]:points[i]+((points[i+1]??points[i])-points[i])*(offset-Math.floor(offset));
  const stage=clipverseCaptions.stageTitle(doc);
  const height=stage?660:960;
  const width=video.videoHeight*(1-(clip.trimFooter||0))*540/height,available=video.videoWidth-width;
  if((stage||clip.trimFooter)&&available>0)ctx.drawImage(video,clamp(video.videoWidth*center-width/2,0,available),0,width,video.videoHeight*(1-(clip.trimFooter||0)),0,stage?174:0,540,height);
  else cover(0,0,540,960,available>0?clamp((video.videoWidth*center-width/2)/available,0,1):.5);
 }else if(layout==='crop')cover(0,0,540,960);
 else fit(0,0,540,960);
 if(gold){
  ctx.save();ctx.filter='blur(18px) brightness(.46)';
  ctx.beginPath();ctx.rect(0,0,540,99);ctx.rect(0,861,540,99);ctx.clip();
  ctx.drawImage(video,0,0,video.videoWidth,video.videoHeight*.25,-32,-32,604,163);
  ctx.translate(0,960);ctx.scale(1,-1);
  ctx.drawImage(video,0,0,video.videoWidth,video.videoHeight*.25,-32,-32,604,163);
  ctx.restore();
 }
 const elapsed=elapsedAt(t,segments)/(doc.speed??1);
 const relevant=segments.some(p=>t>=p.start&&t<p.end);
 if(!relevant)return;
 const key=JSON.stringify([doc.noteText,doc.noteAt,layout,video.videoWidth,video.videoHeight,useFraming&&framingAsset.shared,doc.titlePlacement,doc.titleScale,doc.titleY,doc.gameTop,doc.titleStyle,doc.titleTint,doc.titlePoster,doc.hideCaptions,doc.wordsPerGroup,doc.accent,doc.outputRatio,doc.preset,doc.segments,doc.captions,doc.hook,doc.hookEnabled,doc.hookAccent,doc.speed,doc.safeZone,doc.safeInset,doc.captionBottom,doc.captionSize,doc.captionStyle,doc.emphasis,doc.captionProfile,doc.reducedMotion]);
 if(key!==captionPreview.key){
  const first=segments[0],last=segments.at(-1),cut=segments.some((p,i)=>i&&p.start>segments[i-1].end);
  const clip={...doc,editorial:{text:doc.noteText,at:doc.noteAt},layout,start:first.start,end:last.end,inputMedia:{width:video.videoWidth,height:video.videoHeight},shared:useFraming?framingAsset.shared:null};
  if(cut||(doc.speed??1)!==1){
   const speed=doc.speed??1;
   clip.start=0;clip.end=durationOf(doc)/speed;
   const scale=cue=>({...cue,start:cue.start/speed,end:cue.end/speed});
   clip.captions=clipverseCaptions.montageCaptions(doc).map(cue=>({...scale(cue),words:cue.words?.map(scale)}));
  }
  captionPreview={key,events:clipverseCaptions.captionsFor(clip).preview};
 }
 for(const cue of captionPreview.events){
  if(elapsed<cue.from||elapsed>=cue.to)continue;
  if(cue.style==='TitleEmoji'){
   ctx.save();
   ctx.translate(cue.x/2,(cue.y-cue.size/2)/2);
   ctx.scale(cue.size/200,cue.size/200);
   drawTitleIcon(ctx,cue.layers,cue.size);
   ctx.restore();continue;
  }
  const position=cue.text.match(/\\pos\((\d+),(\d+)\)\\fs(\d+)/);
  if(!position)continue;
  const [,px,py,fs]=position,x=px/2,y=py/2,size=fs/2,headline=cue.style==='Headline',hook=headline||cue.style==='Hook';
  const lines=cue.text.split('\\N');
  const growth=!hook&&cue.text.includes('\\t(')?Math.min(1,(elapsed-cue.from)/.12):1;
  ctx.save();
  ctx.translate(x,y);
  if(cue.style==='TitleCard'){
   const rows=lines.map(s=>s.replace(/\{[^}]*\}/g,''));
   ctx.font='bold '+size*.89+'px Arial';
   const width=Math.max(...rows.map(s=>ctx.measureText(s).width));
   ctx.textAlign='center';ctx.textBaseline='middle';
   ctx.fillStyle='white';ctx.fillRect(-width/2-7,-rows.length*size/2-7,width+14,rows.length*size+14);
   ctx.fillStyle='#101010';rows.forEach((s,i)=>ctx.fillText(s,0,(i-(rows.length-1)/2)*size));
   ctx.restore();continue;
  }
  const centered=!hook&&doc.captionStyle==='claugh';
  const dynamic=!centered&&!hook&&doc.captionProfile==='dynamic';
  if(dynamic){const scale=.98+.02*growth;ctx.scale(scale,scale);}
  else if(centered)ctx.scale(.82,1);
  else if(!hook)ctx.scale(.83+.04*growth,.96+.04*growth);
  if(headline&&doc.titleStyle==='vault'){
   ctx.font=(size/1.3)+'px VaultTitle, Arial';
   ctx.transform(.89,0,-.14,1,0,0);
   ctx.textBaseline='middle';ctx.textAlign='left';ctx.lineJoin='round';
   const ink=clipverseCaptions.titleInks(doc.titleTint);
   ctx.lineWidth=4;ctx.strokeStyle='#'+ink.outline;
   const runs=cue.text.split(/(\{[^}]*\})/);
   let left=-ctx.measureText(runs.filter(s=>!s.startsWith('{')).join('')).width/2;
   let highlighted=false;
   for(const s of runs){
    if(s.startsWith('{')){highlighted=/\\1c&H(?!FFFFFF|FEFEFE)[A-F0-9]{6}&/i.test(s);continue}
    ctx.fillStyle='#'+(highlighted?ink.accent:ink.base);
    ctx.strokeText(s,left,0);ctx.fillText(s,left,0);left+=ctx.measureText(s).width;
   }
   ctx.restore();continue;
  }
  if(headline&&['story','gold'].includes(doc.titleStyle)){
   if(!gold){ctx.shadowColor='#080812';ctx.shadowBlur=5;ctx.shadowOffsetY=1}
   const pieces=cue.text.split(/(\{\\b700\\1c&H18E9FF&\}|\{\\b0\\1c&HFFFFFF&\})/);
   let yellow=false;
   const runs=[];
   for(const part of pieces){
    if(part==='{\\b700\\1c&H18E9FF&}'){yellow=true;continue}
    if(part==='{\\b0\\1c&HFFFFFF&}'){yellow=false;continue}
    const text=part.replace(/\{[^}]*\}/g,'');
    if(!text)continue;
    ctx.font=doc.titlePoster&&doc.titleStyle==='gold'?'italic '+(size*.84)+'px Impact':(yellow?'700 ':'600 ')+(size*.76)+'px "Segoe UI"';
    runs.push({text,font:ctx.font,width:ctx.measureText(text).width,yellow});
   }
   if(doc.titleStyle==='story'){ctx.textBaseline='middle';ctx.lineJoin='round'}
   const total=runs.reduce((a,r)=>a+r.width,0);
   ctx.scale(Math.min(1,490/Math.max(1,total)),1);
   ctx.textAlign='left';
   let x=-total/2;
   for(const run of runs){
    ctx.font=run.font;
    if(!gold||doc.titleStyle==='story'){ctx.lineWidth=4;ctx.strokeStyle='#08080c';ctx.strokeText(run.text,x,0)}
    ctx.fillStyle=run.yellow?'#ffe918':'white';
    ctx.fillText(run.text,x,0);x+=run.width;
   }
   ctx.restore();continue;
  }
  ctx.font=(centered?'italic bold ':'bold ')+size+'px "'+(hook?'Arial':doc.captionFont||'Arial')+'"';
  ctx.textBaseline='middle';ctx.textAlign='left';ctx.lineJoin='round';
  if(hook&&!headline){
   const h=lines.length*33+18;
   ctx.fillStyle='#fff';ctx.beginPath();ctx.roundRect(safe.left+5-x,safe.top-y,540-safe.left-safe.right-10,h,12);ctx.fill();
  }
  lines.forEach((line,i)=>{
   const lineY=centered?(i-(lines.length-1)/2)*size*1.1:(hook||(!doc.captionBottom&&layout==='camera'&&(doc.gameTop||clipverseCaptions.goldTitle(doc)||doc.preset==='viral-streamer')))?(i-(lines.length-1)/2)*(headline?size:33):-(lines.length-i-.5)*size;
   const text=line.replace(/\{[^}]*\}/g,'');
   const left=-ctx.measureText(text).width/2;
   if(!hook&&doc.captionOutline!==0){
    ctx.strokeStyle='#000';ctx.lineWidth=doc.captionOutline??7;ctx.strokeText(text,left,lineY);
   }
   if(dynamic||headline||centered){
    ctx.shadowColor='rgba(0,0,0,.68)';ctx.shadowBlur=3;ctx.shadowOffsetY=2;
   }
   let offset=left;
   for(const [index,part] of line.replace(/\{(?!\\1c)[^}]*\}/g,'').split(/\{\\1c(?:&H[0-9A-Fa-f]{6}&)?\}/).entries()){
    ctx.fillStyle=headline?(index%2?'#ffde38':'#fff'):hook?'#101010':index%2?'#'+(doc.accent||'dfcc4c'):'#'+doc.color;
    ctx.fillText(part,offset,lineY);offset+=ctx.measureText(part).width;
   }
  });
  ctx.restore();
 }
}
let captionPreview={};
window.cvEditor={activeDraft,currentClip,srcInfo,editDoc,commit,restoreHistory,paintEditor,renderStudio,saveDraft:()=>current&&saveDraft(current),drawFrame,seek,video,canvas};
function updatePosition(){
 const t=player().currentTime||0;
 $('#playPosition').value=t.toFixed(2)+' s';
 const at=sourcePosition();
 if($('#timelineZoom').value==='context')$('#timelinePan').value=at;
 if(windowEnd>windowStart)$('#playhead').style.left=clamp(pct(at),0,100)+'%';
 $('#togglePlay').textContent=player().paused?'Afspelen':'Pauzeren';
}
function enforceSequence(){
 const doc=activeDraft(),t=video.currentTime;
 if(mode!=='edit'||video.paused||!doc)return;
 if(doc.segments.some(p=>p.start<=t&&t<p.end))return;
 const next=doc.segments.find(p=>p.start>t);
 if(next)video.currentTime=next.start;else video.pause();
}
for(const el of [video,rendered]){
 for(const event of ['timeupdate','seeked','play','pause','loadeddata'])el.addEventListener(event,()=>{updatePosition();drawFrame();});
}
function captureFrame(){
 enforceSequence();
 if(!video.paused){drawFrame();updatePosition();}
 if(!video.paused)requestAnimationFrame(captureFrame);
}
video.addEventListener('play',captureFrame);
async function togglePlayback(){
 if(!current)return;
 const el=player();
 if(!el.paused){el.pause();return;}
 if(mode==='edit'&&video.currentTime>=activeDraft().segments.at(-1).end)seek(activeDraft().segments[0].start);
 try{await el.play();}catch(problem){$('#previewStatus').textContent=problem.message;}
}
$('#togglePlay').onclick=togglePlayback;
function step(direction){
 if(!current)return;
 const el=player(),fps=(mode==='proof'?currentClip()?.preview?.media?.fps:mode==='export'?currentClip()?.export?.media?.fps:srcInfo()?.fps)||30;el.pause();
 el.currentTime=clamp(el.currentTime+direction/fps,0,Number.isFinite(el.duration)?el.duration:srcInfo().duration);
}
$('#stepBack').onclick=()=>step(-1);
$('#stepNext').onclick=()=>step(1);
$('#previewVolume').oninput=event=>{video.volume=rendered.volume=+event.target.value;};
$('#previewSpeed').onchange=event=>{rendered.playbackRate=+event.target.value;video.playbackRate=(activeDraft()?.speed??1)*rendered.playbackRate;};
$('#showSafe').onchange=event=>stage.classList.toggle('noGuide',!event.target.checked);
$('#studioFullscreen').onclick=()=>($('#previewWell').requestFullscreen?.()??Promise.resolve()).catch(error);
window.addEventListener('online',()=>{for(const entry of drafts.values())if(entry.dirty&&!entry.conflict)void saveDraft(entry);});
window.addEventListener('hashchange',()=>{if(location.hash!=='#edit'){video.pause();rendered.pause();}});
let cropDrag;
canvas.addEventListener('pointerdown',event=>{
 if(!activeDraft()||mode!=='edit')return;
 const doc=activeDraft();
 const box=doc.layout==='viral'&&!currentClip()?.groupScene&&(currentClip()?.export?.camera||currentClip()?.hostCamera);
 const split=box||doc.layout==='camera';
 const pos=(event.clientY-canvas.getBoundingClientRect().top)/canvas.clientHeight;
 const seam=clipverseCaptions.titleBands(doc)?1046/1920:.6;
 const game=split&&(doc.gameTop?pos<seam:pos>=1-seam);
 cropDrag={x:event.clientX,y:event.clientY,doc:structuredClone(doc),box,game};
 canvas.setPointerCapture(event.pointerId);
});
canvas.addEventListener('pointermove',event=>{
 if(!cropDrag)return;
 const dx=event.clientX-cropDrag.x,dy=event.clientY-cropDrag.y;
 if(Math.abs(dx)+Math.abs(dy)<2)return;
 const {box,doc,game}=cropDrag;
 if(game)Object.assign(activeDraft(),{fitInset:false,gameFocus:clamp(doc.gameFocus-dx/canvas.clientWidth,0,1),gameY:clamp(doc.gameY-dy/canvas.clientHeight,0,1)});
 else Object.assign(activeDraft(),{layout:box||doc.layout==='camera'?'camera':'manual',
  zoom:box?clamp(.4/box.h,1,5):doc.zoom,
  cropX:clamp((box?box.x+box.w/2:doc.cropX)-dx/canvas.clientWidth,0,1),
  cropY:clamp((box?box.y+box.h/2:doc.cropY)-dy/canvas.clientHeight,0,1)});
 paintEditor(false);
});
canvas.addEventListener('pointerup',()=>{if(cropDrag){commit(structuredClone(activeDraft()),cropDrag.doc);cropDrag=null;}});
canvas.addEventListener('pointercancel',()=>{if(cropDrag){current.doc=cropDrag.doc;cropDrag=null;paintEditor(false);}});
function sourcePosition(){
 const asset=mode==='export'?currentClip()?.export:mode==='proof'?currentClip()?.preview:null;
 if(asset)return sourceAt(rendered.currentTime*(asset.speed??1),asset.sourceSegments??activeDraft().segments);
 return video.readyState?video.currentTime:activeDraft()?.segments[0]?.start??0;
}
function showWindow(t){
 if($('#timelineZoom').value==='context')return;
 if(t<windowStart||t>=windowEnd){windowStart=Math.max(0,t-(+$('#timelineZoom').value)/4);paintTimeline();}
}
const pct=t=>100*(t-windowStart)/(windowEnd-windowStart);
function paintTimeline(){
 const doc=activeDraft(),duration=srcInfo().duration,clip=currentClip();
 const zoom=$('#timelineZoom').value,context=zoom==='context',pan=$('#timelinePan');
 if(context){
  // Keep the ruler stable while a trim handle is being dragged.
  const parts=drag?.before?.segments??doc.segments;
  windowStart=Math.max(0,parts[0].start-30);
  windowEnd=Math.min(duration,parts.at(-1).end+30);
 }else{
  const width=Math.min(+zoom,duration);
  windowStart=clamp(windowStart,0,Math.max(0,duration-width));
  windowEnd=Math.min(duration,windowStart+width);
 }
 const span=windowEnd-windowStart;
 const text=t=>t.toFixed(2)+' s';
 $('#sourceBounds').textContent='Bron '+text(windowStart)+' – '+text(windowEnd)+' · Montage '+text(durationOf(doc)/(doc.speed??1));
 $('#panLabel').textContent=context?'Afspeelpositie in dit venster':'Venster verplaatsen over de volledige bron';
 pan.min=context?windowStart:0;pan.max=context?windowEnd:Math.max(0,duration-span);
 pan.step=context?'0.001':'0.1';pan.value=context?sourcePosition():windowStart;
 const part=doc.segments[selectedPart]??doc.segments[selectedPart=0];
 if(document.activeElement!==$('#segmentStart'))$('#segmentStart').value=+part.start.toFixed(3);
 if(document.activeElement!==$('#segmentEnd'))$('#segmentEnd').value=+part.end.toFixed(3);
 $('#undoEdit').disabled=!current.undo.length;$('#redoEdit').disabled=!current.redo.length;
 $('#removeEdit').disabled=doc.segments.length<2;
 const stamp=Array.from({length:6},(_,i)=>windowStart+span*i/5);
 update('#rulerTrack',stamp.map(t=>'<span>'+t.toFixed(1)+'s</span>').join(''));
 const base='/api/sources/'+clip.sourceId;
 // Leave browser connections free for playback and seeking during timeline refreshes.
 const strip=$('#filmTrack');
 const markup=Array.from({length:8},(_,i)=>'<img draggable="false" alt="" decoding="async" fetchpriority="low" data-frame="'+base+'/frame?at='+(windowStart+span*(i+.22)/8).toFixed(4)+'">').join('');
 if(strip.rendered!==markup){
  update('#filmTrack',markup);
  const frames=[...strip.children];
  const next=()=>{
   const img=frames.shift();
   if(!img?.isConnected)return;
   img.onload=img.onerror=()=>{img.onload=img.onerror=null;next()};
   img.src=img.dataset.frame;
  };
  setTimeout(()=>{next();next()},250);
 }
 const bar=(start,end)=>'left:'+pct(Math.max(start,windowStart))+'%;width:'+(pct(Math.min(end,windowEnd))-pct(Math.max(start,windowStart)))+'%';
 update('#segmentTrack',doc.segments.map((p,i)=>p.end<=windowStart||p.start>=windowEnd?'':'<div class="segment '+(i===selectedPart?'chosen':'')+'" style="'+bar(p.start,p.end)+'"><button class="segmentName" data-part="'+i+'">Segment '+(i+1)+'</button>'+(p.start>=windowStart?'<button class="trim left" aria-label="Versleep begin" data-edge="start" data-part="'+i+'"></button>':'')+(p.end<=windowEnd?'<button class="trim right" aria-label="Versleep einde" data-edge="end" data-part="'+i+'"></button>':'')+'</div>').join(''));
 update('#subtitleTrack',doc.captions.map((c,i)=>c.end<=windowStart||c.start>=windowEnd?'':'<button style="'+bar(c.start,c.end)+'" title="'+esc(c.text)+'" data-seek="'+c.start+'">'+esc(c.text||'Zin '+(i+1))+'</button>').join(''));
 update('#markerTrack',clip.peak>=windowStart&&clip.peak<=windowEnd?'<button style="left:'+pct(clip.peak)+'%" data-seek="'+clip.peak+'">◆ Highlight</button>':'');
 const wave=base+'/waveform?from='+windowStart+'&to='+windowEnd;
 if(waveRequest?.url!==wave){
  waveRequest?.controller.abort();
  const controller=new AbortController();waveRequest={url:wave,controller};
  const graph=$('#waveTrack'),brush=graph.getContext('2d');
  brush.clearRect(0,0,graph.width,graph.height);
  // The waveform endpoint accepts at most 180 seconds per request.
  const count=Math.ceil(span/180);
  if(count>4)return updatePosition();
  const from=windowStart,to=windowEnd;
  Promise.all(Array.from({length:count},(_,i)=>api(base+'/waveform?from='+(from+span*i/count)+'&to='+(i===count-1?to:from+span*(i+1)/count),{signal:controller.signal}))).then(rows=>{
   const peaks=rows.flatMap(row=>row.peaks);
   if(controller.signal.aborted)return;
   brush.fillStyle='#94a4fc';
   for(const [i,peak] of peaks.entries()){
    const width=graph.width/peaks.length,h=peak*(graph.height-4);
    brush.fillRect(i*width,(graph.height-h)/2,Math.max(1,width-1),Math.max(1,h));
   }
  }).catch(()=>{});
 }
 updatePosition();
}
function edgeValue(doc,i,edge,time){
 const part=doc.segments[i],limit=srcInfo().duration;
 const total=durationOf(doc)-part.end+part.start+180*Math.max(0,1-(doc.speed??1));
 if(edge==='start')return clamp(time,Math.max(doc.segments[i-1]?.end??0,part.end-(180-total)),part.end-.05);
 return clamp(time,part.start+.05,Math.min(doc.segments[i+1]?.start??limit,part.start+(180-total)));
}
function pointerTime(event){
 const rect=tracks.getBoundingClientRect();
 return Math.round((windowStart+clamp((event.clientX-rect.left)/rect.width,0,1)*(windowEnd-windowStart))*1000)/1000;
}
tracks.onpointerdown=event=>{
 if(!current||!srcInfo()||event.button!==0)return;
 const button=event.target.closest('button');
 if(button?.dataset.part!==undefined){
  selectedPart=+button.dataset.part;
  const edge=button.dataset.edge;
  if(!edge){seek(activeDraft().segments[selectedPart].start);paintTimeline();return;}
  drag={edge,part:selectedPart,before:structuredClone(activeDraft())};
 }else{
  if(button?.dataset.seek!==undefined){seek(+button.dataset.seek);return;}
  drag={};seek(pointerTime(event));
 }
 video.pause();tracks.setPointerCapture(event.pointerId);
};
tracks.onclick=event=>{
 if(event.detail||!current)return;
 const data=event.target.closest('button')?.dataset;
 if(data?.seek!==undefined)seek(+data.seek);
 if(data?.part!==undefined){selectedPart=+data.part;seek(activeDraft().segments[selectedPart].start);paintTimeline();}
};
tracks.onpointermove=event=>{
 if(!drag)return;
 const t=pointerTime(event);
 if(drag.edge){
  const doc=activeDraft(),value=edgeValue(drag.before,drag.part,drag.edge,t);
  doc.segments[drag.part][drag.edge]=value;seek(value);paintTimeline();
 }else seek(t);
};
tracks.onpointerup=()=>{
 const previous=drag?.edge&&drag.before;
 drag=null;
 if(previous){commit(structuredClone(activeDraft()),previous);paintTimeline();}
};
tracks.onpointercancel=()=>{if(drag?.edge){current.doc=drag.before;drag=null;paintEditor();}drag=null;};
$('#timelineZoom').onchange=()=>{if(current&&srcInfo()){if($('#timelineZoom').value!=='context')windowStart=sourcePosition()-(+$('#timelineZoom').value)/2;paintTimeline();}};
$('#timelinePan').oninput=event=>{if(current&&srcInfo()){if($('#timelineZoom').value==='context')return seek(+event.target.value);windowStart=+event.target.value;paintTimeline();}};
for(const [id,edge] of [['#segmentStart','start'],['#segmentEnd','end']]){
 $(id).onchange=event=>{
  if(!current)return;
  const value=event.target.valueAsNumber;
  if(!Number.isFinite(value))return paintTimeline();
  const next=edgeValue(activeDraft(),selectedPart,edge,value);
  editDoc(doc=>{doc.segments[selectedPart][edge]=next;});event.target.value=+next.toFixed(3);
  seek(next);showWindow(next);
 };
}
function splitEdit(){
 const doc=activeDraft();if(!doc||doc.segments.length>=24)return;
 const at=Math.round(video.currentTime*1000)/1000;
 const index=doc.segments.findIndex(p=>at-p.start>=.05&&p.end-at>=.05);
 if(index<0)return;
 selectedPart=index+1;
 editDoc(next=>{const {start,end}=next.segments[index];next.segments.splice(index,1,{start,end:at},{start:at,end});});
}
function removeEdit(){
 const doc=activeDraft();if(!doc||doc.segments.length<2)return;
 const index=selectedPart;selectedPart=Math.min(index,doc.segments.length-2);
 editDoc(next=>next.segments.splice(index,1));
}
$('#undoEdit').onclick=()=>restoreHistory('undo');
$('#redoEdit').onclick=()=>restoreHistory('redo');
$('#splitEdit').onclick=splitEdit;
$('#removeEdit').onclick=removeEdit;
document.addEventListener('keydown',event=>{
 if(location.hash!=='#edit'||!current||event.target.closest('input,textarea,select,[contenteditable]')||event.defaultPrevented)return;
 const key=event.key.toLowerCase(),modifier=event.ctrlKey||event.metaKey;
 const action=modifier&&key==='z'?()=>restoreHistory(event.shiftKey?'redo':'undo'):
 modifier&&key==='y'?()=>restoreHistory('redo'):modifier?null:
 key===' '&&!event.target.closest('button')?togglePlayback:key==='arrowleft'?()=>step(-1):key==='arrowright'?()=>step(1):
 key==='s'?splitEdit:key==='delete'?removeEdit:null;
 if(action){event.preventDefault();action();}
});


function selectionTools(name,ids,selection,trash=false){
 const count=ids.filter(id=>selection.has(id)).length;
 return '<div class="actions collectionTools"><button data-all="'+name+'" '+(!ids.length?'disabled':'')+'>'+(count===ids.length&&count?'Deselecteer alles':'Selecteer alles')+'</button>'+
 (trash?'<button data-batch="restore" data-list="'+name+'" '+(!count?'disabled':'')+'>Herstel selectie</button><button data-batch="purge" data-list="'+name+'" '+(!count?'disabled':'')+'>Definitief verwijderen</button>':
 '<button data-batch="trash" data-list="'+name+'" '+(!count?'disabled':'')+'>Naar prullenbak</button><button data-batch="download" data-list="'+name+'" '+(!count?'disabled':'')+'>Download selectie</button>')+
 '<small>'+count+' geselecteerd</small></div>';
}
function browserClips(){
 const query=$('#studioSearch').value.toLocaleLowerCase().trim(), filter=$('#studioFilter').value, platform=$('#studioPlatform').value;
 return state.clips.filter(c=>{
  const src=source(c.sourceId);
  return (!platform||(src?.platform||'Lokaal')===platform)&&(!query||[c.title,src?.creator,src?.owner].filter(Boolean).join(' ').toLocaleLowerCase().includes(query))&&
   (filter==='favorite'?c.favorite:filter==='rendered'?exported(c):true);
 });
}
function clipRow(c,key){
 const src=source(c.sourceId), selection=selectionFor(key);
 const poster=c.export?clipUrl(c,'thumbnail'):thumbnail(src||{});
 return '<article class="studioClip'+(c.id===current?.id?' activeClip':'')+'"><input type="checkbox" aria-label="Selecteer '+esc(c.title)+'" data-collection="'+key+'" value="'+c.id+'" '+(selection.has(c.id)?'checked':'')+'><button class="clipOpen" data-edit="'+c.id+'">'+image(poster)+'<span><strong>'+esc(c.title)+'</strong>'+(c.breakReview?'<small>'+esc(c.breakReview)+'</small>':'')+'<small>'+esc(src?.creator||src?.owner||src?.platform||'Lokaal')+'</small><small>'+(durationOf(c)/(c.speed??1)).toFixed(1)+' s · '+(c.score==null?'Eigen montage':c.score+'/100')+'</small></span></button><button aria-label="Favoriet" aria-pressed="'+Boolean(c.favorite)+'" data-favorite="'+c.id+'">'+(c.favorite?'★':'☆')+'</button><details data-key="'+c.id+'"><summary>Meer</summary><div class="actions"><button data-rename="'+c.id+'">Hernoemen</button><button data-duplicate="'+c.id+'">Dupliceren</button>'+(c.sourceComedy&&!c.shortEnding?'<button data-recut="'+c.id+'">'+(c.recutOf?'Korter einde als kopie':'Opnieuw monteren als kopie')+'</button>':'')+'<button data-trash="'+c.id+'">Naar prullenbak</button>'+(exported(c)?'<a href="'+clipUrl(c,'download')+'">Download MP4</a>':'')+'</div></details></article>';
}
function selectionFor(key){
 return {studio:browserSelection,library:selected,project:projectSelection,trash:trashSelection}[key];
}
function idsFor(key){
 const clips=key==='studio'?browserClips():key==='library'?filtered(state.clips,'#clipFilters',true):key==='project'?state.clips.filter(c=>c.sourceId===projectScope):state.trash||[];
 return clips.map(c=>c.id);
}
function refreshBrowser(){
 if(!state)return;
 const ids=new Set(state.clips.map(c=>c.id)),trash=state.trash||[];
 for(const selection of [browserSelection,projectSelection,selected])for(const id of selection)if(!ids.has(id))selection.delete(id);
 for(const id of trashSelection)if(!trash.some(c=>c.id===id))trashSelection.delete(id);
 const browser=browserClips();
 update('#studioList',selectionTools('studio',browser.map(c=>c.id),browserSelection)+browser.map(c=>clipRow(c,'studio')).join('')+(browser.length?'':'<p>Geen clips gevonden.</p>'));
 update('#libraryTools',selectionTools('library',idsFor('library'),selected));
 update('#trashList',selectionTools('trash',idsFor('trash'),trashSelection,true)+trash.map(c=>'<div class="trashRow"><label class="inline"><input type="checkbox" data-collection="trash" value="'+c.id+'" '+(trashSelection.has(c.id)?'checked':'')+'> '+esc(c.title)+(c.breakReason?' · '+esc(c.breakReason):'')+'</label><button data-restore="'+c.id+'">Herstellen</button><button data-purge="'+c.id+'">Definitief verwijderen</button></div>').join('')+(trash.length?'':'<p>De prullenbak is leeg.</p>'));
 const projects=state.sources.filter(s=>state.clips.some(c=>c.sourceId===s.id));
 if(projectScope&&!projects.some(s=>s.id===projectScope))projectScope='';
 update('#projectClipPicker','<option value="">Kies een project</option>'+projects.map(s=>'<option value="'+s.id+'">'+esc(s.name)+'</option>').join(''));
 $('#projectClipPicker').value=projectScope;
 const project=state.clips.filter(c=>c.sourceId===projectScope);
 update('#projectClipList',projectScope?selectionTools('project',project.map(c=>c.id),projectSelection)+project.map(c=>clipRow(c,'project')).join(''):'');
 const clip=currentClip();
 $('#studioPublish').hidden=!clip||!exported(clip);
 if(current&&!clip){
  video.pause();rendered.pause();waveRequest?.controller.abort();waveRequest=null;current=null;$('#shortFromDraft').hidden=true;$('#studioSettings').disabled=true;$('#studioTitle').textContent='Kies een clip om te beginnen';
  delete video.dataset.loadId;video.removeAttribute('src');video.load();rendered.removeAttribute('src');rendered.load();ctx.clearRect(0,0,540,960);
  for(const id of ['rulerTrack','filmTrack','segmentTrack','subtitleTrack','markerTrack'])update('#'+id,'');
  $('#sourceBounds').textContent='';$('#captionList').replaceChildren();$('#waveTrack').getContext('2d').clearRect(0,0,960,44);
 }
 if(clip){
  $('#studioTitle').textContent=clip.title;
  if(!current.requestedRender){
   const running=state.jobs.find(j=>['export','preview'].includes(j.type)&&j.clipIds?.includes(clip.id)&&['queued','running'].includes(j.status));
   if(running)current.requestedRender={id:running.id,kind:running.type,revision:current.revision};
  }
  if(current.requestedRender){
   const {id,kind,revision}=current.requestedRender;
   const job=state.jobs.find(j=>j.id===id);
   if(['done','failed','cancelled'].includes(job?.status)){
    const target=kind==='preview'?'proof':'export',asset=clip[kind];
    current.requestedRender=null;
    const latest=asset?.revision===revision&&current.revision===revision&&!current.dirty;
    current.message=job.status==='done'?(latest?(kind==='preview'?'Controlepreview gereed':'Export gereed · Download je MP4'):'Montage gewijzigd · exporteer de nieuwe versie'):(job.error||'Render geannuleerd');
    if(job.status==='done'&&latest&&location.hash==='#edit')setMode(target);
   }
  }
 }
 $('#forceProxy').disabled=!clip;
 $('#previewModes [data-mode=proof]').disabled=!clip?.preview||clip.preview.revision!==current.revision||current.dirty;
 $('#previewModes [data-mode=export]').disabled=!clip?.export;
 if(clip?.export&&mode==='export'&&rendered.getAttribute('src')!==clipUrl(clip,'last-export')+'?v='+clip.export.revision)setMode('export');
 $('#downloadAll').textContent='Download alles';
 status();
}
$('#studioSearch').oninput=refreshBrowser;
$('#studioFilter').oninput=refreshBrowser;
$('#studioPlatform').oninput=refreshBrowser;
$('#clipFilters').addEventListener('input',refreshBrowser);
$('#projectClipPicker').onchange=event=>{projectScope=event.target.value;projectSelection.clear();refreshBrowser();};
document.addEventListener('change',event=>{
 const key=event.target.dataset.collection;
 if(key){
  const selection=selectionFor(key);
  if(event.target.checked)selection.add(event.target.value);else selection.delete(event.target.value);
  refreshBrowser();
 }else if(event.target.dataset.select)refreshBrowser();
});
function downloadClips(ids){
 const ready=ids.filter(id=>state.clips.some(c=>c.id===id&&exported(c)));
 if(!ready.length)throw Error('Geen actuele exports in deze selectie.');
 if(ready.length>250)throw Error('Selecteer maximaal 250 exports.');
 location.href='/api/downloads?ids='+encodeURIComponent(ready.join(','));
}
$('#downloadAll').onclick=()=>{try{downloadClips(state.clips.map(c=>c.id));}catch(problem){error(problem);}};
async function trashClips(ids){
 for(const id of ids){
  const draft=drafts.get(id);
  if(draft&&(draft.dirty||draft.pending)&&!await saveDraft(draft))throw Error('Sla het open concept op voordat je deze clip naar de prullenbak verplaatst.');
 }
 await post('/api/clips/trash',{ids});
}
document.addEventListener('click',async event=>{
 const button=event.target.closest('button');
 if(!button||!state)return;
 const data=button.dataset;
 if(data.projectClips){
  projectScope=data.projectClips;projectSelection.clear();refreshBrowser();$('#projectClipPicker').focus();return;
 }
 if(data.all){
  const selection=selectionFor(data.all),ids=idsFor(data.all),allSelected=ids.every(id=>selection.has(id));
  for(const id of ids)if(allSelected)selection.delete(id);else selection.add(id);
  renderCollections();refreshBrowser();return;
 }
 if(data.batch){
  const ids=idsFor(data.list).filter(id=>selectionFor(data.list).has(id));
  try{
   if(data.batch==='download')return downloadClips(ids);
   if(data.batch==='trash')await trashClips(ids);
   else if(data.batch==='purge'){
    if(!confirm(ids.length+' geselecteerde clip(s) en hun exports definitief verwijderen?'))return;
    await post('/api/clips/purge',{ids,confirm:ids});
   }else await post('/api/clips/restore',{ids});
   await refresh();
  }catch(problem){error(problem);}
  return;
 }
 let action;
 if(data.trash)action=()=>trashClips([data.trash]);
 if(data.restore)action=()=>post('/api/clips/restore',{ids:[data.restore]});
 if(data.recut)action=async()=>{
  const entry=drafts.get(data.recut);
  if(entry&&(entry.dirty||entry.pending)&&!await saveDraft(entry))throw Error('Sla de montage eerst op.');
  await post('/api/clips/'+data.recut+'/recut',{});
  location.hash='queue';
 };
 if(data.duplicate)action=async()=>{
  const entry=drafts.get(data.duplicate);
  if(entry&&(entry.dirty||entry.pending)&&!await saveDraft(entry))throw Error('Sla het concept eerst op.');
  return post('/api/clips/'+data.duplicate+'/duplicate',{});
 };
 if(data.rename){
  const title=prompt('Nieuwe cliptitel',state.clips.find(c=>c.id===data.rename)?.title||'');
  if(title?.trim())action=()=>post('/api/clips/'+data.rename+'/rename',{title});
 }
 if(data.purge&&confirm('Deze clip en alle bijbehorende exports definitief verwijderen?')){
  action=async()=>{
   await post('/api/clips/'+data.purge+'/purge',{confirm:data.purge});
   drafts.delete(data.purge);try{localStorage.removeItem(localKey(data.purge));}catch{}
  };
 }
 if(!action)return;
 button.disabled=true;
 try{await action();await refresh();}catch(problem){error(problem);}finally{button.disabled=false;}
});

