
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
function titlePreviewSettings(doc){
 return [doc.titleFont,doc.titleOutline,doc.titleColor,doc.titleAccentColor,doc.titleX,
  doc.titleStart,doc.titleEnd,doc.titleManualPosition,doc.titleManualBreak,
  doc.titleEmojiScale,doc.titleEmojiX,doc.titleEmojiY];
}
const titleCount=document.createElement('small');
hookField.after(titleCount);
const suggestTitle=document.createElement('button');
suggestTitle.type='button';
suggestTitle.textContent='Titeladvies';
const titleBitmaps=new WeakMap();
function drawTitleIcon(ctx,layers,size){
   const art=layers[0];
   if(art?.rgba){
    if(!titleBitmaps.has(art)){
     const image=document.createElement('canvas');
     image.width=image.height=art.side;
     const pixels=Uint8ClampedArray.from(atob(art.rgba),c=>c.charCodeAt(0));
     image.getContext('2d').putImageData(new ImageData(pixels,art.side,art.side),0,0);
     titleBitmaps.set(art,image);
    }
    ctx.save();
    ctx.globalAlpha=1;
    ctx.imageSmoothingEnabled=true;
    ctx.imageSmoothingQuality='high';
    ctx.drawImage(titleBitmaps.get(art),0,0,100,100);
    ctx.restore();
    return;
   }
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
for(const [icon,name] of [['😭','Huilend gezicht'],['😂','Lachend gezicht'],['💀','Schedel']]){
 const button=document.createElement('button'),art=document.createElement('canvas');
 button.type='button';
 button.title=name+' toevoegen of verwijderen';
 button.setAttribute('aria-label',button.title);
 button.style.cssText='padding:4px;min-width:40px;min-height:40px';
 art.width=art.height=100;
 art.style.cssText='width:28px;height:28px;vertical-align:middle';
 const layers=clipverseCaptions.titleEmoji(icon,0,0,100);
 if(layers.length){
  drawTitleIcon(art.getContext('2d'),layers,100);
  button.append(art);
 }else{
  button.textContent=icon+' ⚠';
  button.title=button.ariaLabel=name+' ontbreekt. Herstel het lokale titelbestand of verwijder de emoji.';
 }
 button.onclick=()=>{
  const doc=activeDraft();
  if(!doc)return;
  const title=hookField.value.trim();
  const match=title.match(/(😭|💀|😂)\uFE0F?$/u);
  const label=match?title.slice(0,match.index).trimEnd():title;
  if(!layers.length&&match?.[1]!==icon){titleCount.textContent=button.title;return}
  const value=match?.[1]===icon?label:(label+' '+icon).trim();
  if(value.length>90){titleCount.textContent='Maak ruimte voor de emoji door de titel in te korten.';return}
  editDoc(d=>{d.hook=value;d.hookEnabled=true;d.titleMode='on'});
 };
 iconBar.append(button);
}
suggestTitle.title='Vergelijk de eerste drie seconden met de rest van de montage.';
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
noteField.id='reactionNote';pairLinks.id='pairLinks';pairButton.id='platformPair';
noteField.maxLength=52;noteField.placeholder='Extra tekst bij de reactie';noteField.hidden=true;
noteField.setAttribute('aria-label',noteField.placeholder);
noteField.oninput=()=>editDoc(doc=>{doc.noteText=noteField.value});
pairButton.type='button';pairButton.textContent='Maak TikTok + Short';
pairButton.title='Twee bewerkbare concepten. Behoudt je montage als extra context ontbreekt.';
$('#titleControls').after(noteField,pairButton,pairLinks);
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
 const selected=clipverseCaptions.titleWords(doc.hook,doc.hookAccent,doc.titleStyle);
 const key=w=>w.toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
 const present=new Set(doc.hook.split(/\s+/).map(key).filter(k=>selected.has(k)));
 const marked=doc.titleStyle==='vault'?new Set([...present].slice(0,3)):present;
 titleChips.replaceChildren();
 titleChips.style.setProperty('--titleTint','#'+(doc.titleAccentColor||clipverseCaptions.titleColor(doc.titleTint)));
 const label=document.createElement('small');
 titleChips.classList.toggle('ice',doc.titleStyle==='vault');
 label.textContent=doc.titleStyle==='vault'?'Kies maximaal 3 accentwoorden':'Hele clip zichtbaar · kies de accentwoorden';
 titleChips.append(label);
 const add=(text,on,fn,disabled=false)=>{
  const button=document.createElement('button');
  button.type='button';button.textContent=text;
  button.disabled=disabled;
  if(disabled)button.title='Haal eerst een accent weg.';
  button.setAttribute('aria-pressed',String(on));
  button.onclick=()=>editDoc(next=>{next.hookAccent=fn()});
  titleChips.append(button);
 };
 for(const word of doc.hook.split(/\s+/)){
  const token=key(word);if(!token)continue;
  add(word,marked.has(token),()=>{
   const words=new Set(marked);
   if(words.has(token))words.delete(token);else if(doc.titleStyle!=='vault'||words.size<3)words.add(token);
   return [...words].join(',')||'-';
  },doc.titleStyle==='vault'&&!marked.has(token)&&marked.size>=3);
 }
 add('Auto-accent',!doc.hookAccent,()=>'');
 add('Geen accent',doc.hookAccent==='-',()=>'-');
}
const titleReason=$('#titleReason'),titleAccept=document.createElement('button');
titleAccept.type='button';titleAccept.hidden=true;titleAccept.textContent='Advies gebruiken';
titleReason.after(titleAccept);
let titlePending=null;
async function adviseTitle(apply){
 const doc=activeDraft(),entry=current;
 if(!doc||!entry||doc.locks?.title||entry.conflict)return;
 const request=titlePending={entry,doc,content:JSON.stringify(doc)};
 const fresh=()=>titlePending===request&&current===entry&&activeDraft()===doc&&
  !entry.conflict&&!doc.locks?.title&&request.content===JSON.stringify(doc);
 titleAccept.hidden=true;
 titleReason.textContent='Opening en afloop vergelijken…';
 try{
  const result=await post('/api/clips/'+entry.id+'/opening',cvTitles.request(doc));
  if(!fresh())return;
  const accept=()=>{
   if(!fresh())return;
   titleAccept.hidden=true;
   const next=structuredClone(doc);
   if(!cvTitles.apply(next,result)){titleReason.textContent='Geen bruikbaar advies ontvangen.';return}
   if(result.enabled&&!doc.hook&&doc.titleStyle==='classic')cvTitles.resetStyle(next);
   commit(next);
   paintTitle(activeDraft());
  };
  if(apply)return accept();
  titleReason.textContent=(result.enabled?'Voorstel “'+result.hook+'”. ':'Zonder titel. ')+result.reason;
  titleAccept.hidden=false;titleAccept.onclick=accept;
 }catch(e){if(fresh())titleReason.textContent='Titeladvies mislukt. '+e.message}
}
suggestTitle.onclick=()=>adviseTitle(false);
for(const button of inspector.querySelectorAll('[data-title-mode]'))button.onclick=()=>{
 const selected=button.dataset.titleMode;
 if(selected==='auto')return adviseTitle(true);
 titlePending=null;
 editDoc(doc=>{doc.titleMode=selected;doc.hookEnabled=selected==='on'});
 paintTitle(activeDraft());
 if(selected==='on'&&!activeDraft().hook)hookField.focus();
};
function paintTitle(doc){
 const choice=cvTitles.mode(doc),locked=doc.locks?.title,auto=choice==='auto';
 const vault=doc.titleStyle==='vault',vertical=!doc.outputRatio||doc.outputRatio==='9:16';
 const duration=durationOf(doc)/(doc.speed??1);
 for(const button of inspector.querySelectorAll('[data-title-mode]')){
  button.setAttribute('aria-pressed',String(choice===button.dataset.titleMode));
  button.disabled=button.dataset.titleMode==='auto'&&!!locked;
 }
 suggestTitle.disabled=!!locked;titleAccept.hidden=true;
 const reason=auto?(doc.hookEnabled?'Met titel. ':'Zonder titel. ')+(doc.titleDecision?.reason||'Controleer de opening en de afloop.'):
  choice==='off'?'Zonder titel. Je tekst blijft bewaard.':doc.hook?'Je eigen titel blijft staan bij een nieuwe montage.':'Typ een titel of vraag advies.';
 titleReason.textContent=(locked?'Titel vergrendeld voor automatisch aanpassen. ':'')+reason;
 if(doc.hookEnabled&&doc.hook){
  if(doc.preset==='original')titleReason.textContent='De stijl Origineel verbergt tekstlagen.';
  else if(!vertical)titleReason.textContent='De volledige titelopmaak is beschikbaar in 9:16.';
 }
 const adjustable=vertical&&(vault||doc.titleStyle==='story');
 if(!doc.hook||!doc.hookEnabled||!adjustable)$('#titleSafety').textContent='';
 $('#titleAccentFields').hidden=!vault;
 $('#titleVault').hidden=$('#titleTimes').hidden=!adjustable;
 $('#titleEmojiPosition').hidden=!/[💀😭😂]/u.test(doc.hook);
 $('#titleAccentColor').value='#'+(doc.titleAccentColor||clipverseCaptions.titleColor(doc.titleTint));
 const tint=inspector.querySelector('[data-setting="titleTint"]');
 if(doc.titleAccentColor){
  if(!tint.querySelector('[value=custom]')){
   const custom=new Option('Eigen accent','custom');custom.disabled=true;tint.add(custom);
  }
  tint.value='custom';
 }
 $('#titleHeight').value=doc.titleY??330;
 $('#titleHeight').disabled=doc.titlePlacement==='bands';
 const split=$('#titleBreak');
 const words=(doc.hook||'').trim().replace(/[💀😭😂\uFE0F\s]+$/u,'').split(/\s+/);
 split.replaceChildren(new Option('Automatisch','0'));
 for(let i=1;i<words.length;i++)split.add(new Option('Vanaf “'+words[i]+'”',i));
 split.value=doc.titleManualBreak<words.length?doc.titleManualBreak:0;
 const start=$('#titleStart'),end=$('#titleEnd');
 start.max=end.max=String(Math.ceil(duration*100)/100);
 start.value=doc.titleStart??0;end.value=doc.titleEnd??'';
 checkTitleTimes();
}
function checkTitleTimes(){
 const start=$('#titleStart'),end=$('#titleEnd'),hint=$('#titleTimeHint');
 const valid=start.checkValidity()&&end.checkValidity()&&+start.value<+start.max&&(end.value===''||+end.value>+start.value);
 hint.classList.toggle('warning',!valid);
 hint.textContent=valid?'In de gemonteerde clip. Laat ‘Tot’ leeg om de titel tot het einde te tonen.':
  'Kies een begin vóór het einde en houd beide binnen '+start.max+' s.';
 return valid;
}
for(const key of ['titleStart','titleEnd'])$('#'+key).onchange=()=>{
 if(checkTitleTimes())editDoc(doc=>{
  doc.titleStart=+$('#titleStart').value;
  doc.titleEnd=$('#titleEnd').value===''?null:+$('#titleEnd').value;
 });
};
$('#titleAll').onclick=()=>{editDoc(doc=>{doc.titleStart=0;doc.titleEnd=null});paintTitle(activeDraft())};
$('#titleHeight').onchange=e=>{
 if(e.target.value&&e.target.checkValidity())editDoc(doc=>{doc.titleY=+e.target.value;doc.titleManualPosition=true});
 else e.target.value=activeDraft().titleY;
};
$('#titleAccentColor').onchange=e=>editDoc(doc=>{doc.titleAccentColor=e.target.value.slice(1)});
$('#titleBreak').onchange=e=>editDoc(doc=>{doc.titleManualBreak=+e.target.value});
$('#titleReset').onclick=()=>editDoc(cvTitles.resetStyle);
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
extra.append(inspector.querySelector('[data-setting="layout"]').closest('label'));
extra.append($('#studioWatermark'));
$('#titleBelowTabs').onclick=()=>editDoc(doc=>{
 doc.titlePlacement='overlay';
 doc.titleY=clipverseCaptions.titleBelowTabsY(doc,captionPreview.events);
 doc.titleManualPosition=true;
});
$('#hvApply').onclick=()=>editDoc(doc=>{
 const preset=studioPresets['viral-streamer'];
 if(!preset)return;
 const manual=doc.layout==='camera';
 cvTitles.preset(doc,{...preset.settings,preset:'viral-streamer',hideCaptions:false,gameTop:false});
 if(manual)doc.layout='camera';
 if(!doc.locks?.title&&!doc.titleMode&&doc.hook===source(currentClip()?.sourceId)?.name)doc.hook='';
});
for(const button of inspector.querySelectorAll('[data-cam-order]'))button.onclick=()=>editDoc(doc=>{
 const below=button.dataset.camOrder==='bottom';
 if(doc.gameTop===below&&doc.layout!=='blur'&&(below||!['vault','story','card','gold'].includes(doc.titleStyle)||doc.titleY===768))return;
 if(doc.layout==='blur')doc.layout='viral';
 doc.gameTop=below;
 if(!doc.locks?.title&&!doc.titleManualPosition&&['vault','story','card','gold'].includes(doc.titleStyle)){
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
 if(activeDraft()&&preset)editDoc(doc=>cvTitles.preset(doc,{...preset.settings,preset:studioPreset.value}));
 paintStudioPreset();
};
const defaults={captionFlow:'reveal',captionFit:false,captionCheckText:false,cutawayExtra:0,hideCutaway:false,titleTint:'claugh',titlePoster:false,fitInset:true,titlePlacement:'bands',titleY:180,titleScale:1,gameY:.5,gameFocus:.5,gameZoom:1,gameTop:false,titleStyle:'classic',hideCaptions:false,eraseSubtitles:false,eraseY:72,eraseH:10,reducedMotion:false,accent:'DFCC4C',wordsPerGroup:5,cropX:.5,cropY:.5,zoom:1,blur:22,captionFont:'Arial',captionSize:76,captionOutline:7,captionBottom:0,safeInset:0,normalizeAudio:true,emphasis:false,denoise:false,hook:'',hookEnabled:true,hookAccent:'',safeZone:'tiktok',color:'FFFFFF',review:'pending'};
Object.assign(defaults,cvTitles.defaults);
defaults.captionX=0;
const drafts=new Map(), browserSelection=new Set(), trashSelection=new Set();
let current=null, mode='edit', selectedPart=0, windowStart=0, windowEnd=0, drag=null, waveRequest=null;
// A duplicated tab inherits sessionStorage. Give each page its own recovery slot
// so that typing in another window cannot overwrite an unsaved edit here.
const tabId=crypto.randomUUID();
let previousTab;
try{
 previousTab=sessionStorage.getItem('clipverse-editor-tab');
 sessionStorage.setItem('clipverse-editor-tab',tabId);
}catch{}
const draftPrefix=id=>'clipverse-editor:'+id+':';
const localKey=id=>draftPrefix(id)+tabId;
function loadLocalDraft(id){
 const available=[];
 for(let i=0;i<localStorage.length;i++){
  const key=localStorage.key(i);
  if(!key?.startsWith(draftPrefix(id)))continue;
  try{
   const raw=localStorage.getItem(key),draft=JSON.parse(raw);
   if(Number.isSafeInteger(draft?.revision)&&Array.isArray(draft.doc?.segments)&&draft.doc.segments.length&&
      draft.doc.segments.every(s=>Number.isFinite(s?.start)&&s.end>s.start&&Number.isFinite(s.end))&&
      Array.isArray(draft.doc.captions)&&draft.doc.captions.every(c=>Number.isFinite(c?.start)&&Number.isFinite(c.end)&&typeof c.text==='string'))
    available.push({...draft,key,raw});
  }catch{} // A damaged recovery entry must not hide a different intact one.
 }
 return available.find(item=>item.key===draftPrefix(id)+previousTab)??available.sort((a,b)=>b.changed-a.changed)[0];
}
function releaseRecoveredCopy(entry){
 let item=entry.recovery;
 // Editing before choosing a recovery option can span several refreshes.
 // Follow only exact earlier writes. Stop if another tab changed a copy.
 while(item&&localStorage.getItem(item.key)===item.raw){
  localStorage.removeItem(item.key);
  const {key,writeId}=item.previous??{};
  if(typeof key!=='string'||!key.startsWith(draftPrefix(entry.id))||!writeId)break;
  const raw=localStorage.getItem(key);
  let older;
  try{older=JSON.parse(raw)}catch{break}
  if(!older||(older.writeId??older.changed)!==writeId)break;
  item={...older,key,raw};
 }
 delete entry.recovery;
}
function clearRecovery(entry){
 try{
  localStorage.removeItem(entry.localKey);
  releaseRecoveredCopy(entry);
 }catch{}
}
function snapshot(item,plan=item.dialoguePlan,clock=item){
 return {noteAt:item.editorial?.at,noteText:item.editorial?.text,...Object.fromEntries(settings.map(el=>[el.dataset.setting,item[el.dataset.setting]??defaults[el.dataset.setting]])),captionStyle:item.captionStyle,captionProfile:item.captionProfile,
  ...(plan?{dialogueOptions:window.DialogueControls.options(plan,item.dialogueOptions)}:{}),
  ...cvTitles.options(item,item,clock),locks:structuredClone(item.locks??{}),checkedSpeech:structuredClone(item.checkedSpeech??[]),
  frameLayers:structuredClone(item.frameLayers??null),stageTrack:structuredClone(item.stageTrack??null),
  layers:structuredClone(item.layers??[]),sourceAudio:structuredClone(item.sourceAudio??null),
  cutawayStart:item.cutawayStart??null,cutawayLimit:item.cutawayLimit??null,hideGroupShot:item.hideGroupShot??false,
  gameTop:item.gameTop===true,layout:item.layout??'fit',preset:item.preset,outputRatio:item.outputRatio??'9:16',
  speed:item.speed??1,outputSize:item.outputSize,outputFps:item.outputFps,bitrate:item.bitrate,
  contrast:item.contrast,saturation:item.saturation,brightness:item.brightness,
  segments:structuredClone(item.segments??[{start:item.start,end:item.end}]),captions:structuredClone(item.captions||[])};
}
function activeDraft(entry=current){return entry?.doc;}
function savedRevision(clip){
 return clip&&clip.revision===current.revision&&!current.dirty&&!current.pending&&!current.conflict;
}
function readyProof(clip=currentClip()){
 return savedRevision(clip)&&clip.preview?.revision===current.revision;
}
function readyDownload(){
 const clip=currentClip();
 return savedRevision(clip)&&exported(clip);
}
function status(){
 const clip=currentClip(),proof=readyProof(clip);
 syncContextPreviews();
 $('#previewModes [data-mode=proof]').disabled=!proof;
 if(mode==='proof'&&clip&&!proof)setMode('edit');
 $('#saveState').textContent=current?.message||'';
 $('#recoverDraft').hidden=!current?.conflict;
 $('#reloadDraft').hidden=!current?.conflict;
 const request=current?.requestedRender;
 const job=current&&state?.jobs?.find(j=>request?j.id===request.id:
  ['export','preview','montage'].includes(j.type)&&j.clipIds?.includes(current.id)&&['queued','running'].includes(j.status));
 const busy=job&&['queued','running'].includes(job.status);
 const disabled=!current||Boolean(current.conflict||request||busy||current.submitting)||!clip;
 const label=({preview:'Rendercontrole',montage:'Montagecontrole'})[request?.kind||job?.type]||'Export';
 const progress=job?.status==='queued'?'In wachtrij…':'Bezig…';
 $('#studioExport').textContent=busy&&job.type==='export'?progress:current?.submitting?'Even wachten…':readyDownload()?'Download MP4':'Exporteer MP4';
 if(busy&&!current.conflict&&!current.dirty)$('#saveState').textContent=label+(job.status==='queued'?' wacht op een vrije plek in de wachtrij.':' wordt gemaakt…');
 $('#studioExport').disabled=disabled;$('#studioProof').disabled=disabled;
 window.cvVersions?.status(current);
}
function store(entry){
 try{
  const prior=entry.conflict&&entry.recovery;
  const previous=prior?{key:prior.key,writeId:prior.writeId??prior.changed}:undefined;
  localStorage.setItem(entry.localKey,JSON.stringify({revision:entry.revision,sourceId:entry.sourceId,doc:entry.doc,
   changed:Date.now(),writeId:crypto.randomUUID(),previous}));
  // After explicit recovery, transfer ownership only once this tab has a
  // durable copy. A second offline restart must not resurrect the old one.
  if(!entry.conflict&&entry.recovery)releaseRecoveredCopy(entry);
 }
 catch{entry.message='Lokale opslag vol. Houd dit tabblad open tot het concept is opgeslagen.';}
}
function queueSave(entry,operation={}){
 entry.operation=operation;
 entry.dirty=true;entry.message=entry.conflict?'Kies welk concept je wilt gebruiken.':'Concept wordt opgeslagen…';
 store(entry);status();
 clearTimeout(entry.timer);
 if(!entry.conflict)entry.timer=setTimeout(()=>void saveDraft(entry),450);
}
window.saveBeforeRestart=async()=>{
 for(const draft of drafts.values()){
  clearTimeout(draft.timer);
  if(draft.conflict||((draft.dirty||draft.pending)&&!await saveDraft(draft)))throw Error('Herstart gestopt. Controleer het niet-opgeslagen concept in de editor.');
 }
};
async function saveDraft(entry){
 clearTimeout(entry.timer);
 if(entry.pending){
  if(!await entry.pending)return false;
  return saveDraft(entry);
 }
 if(entry.conflict)return false;
 if(!entry.dirty)return true;
 const doc=structuredClone(entry.doc), revision=entry.revision;
 const {restoreRevision,reason,element,target}=entry.operation||{};
 // Undo can return to an implicit (legacy) blur while an ink save is in
 // flight. Only send that default if the previous save actually set ink.
 if(!restoreRevision&&doc.wideBackdrop==null&&state?.clips.find(c=>c.id===entry.id)?.wideBackdrop==='ink')doc.wideBackdrop='blur';
 const body=restoreRevision?{revision,element,reason}:
  {...doc,...cvCut.bounds(doc.segments),sourceId:entry.sourceId,revision,editReason:reason,historyTarget:target};
 const url='/api/clips/'+entry.id+(restoreRevision?'/versions/'+restoreRevision+'/restore':'');
 entry.dirty=false;
 entry.pending=(async()=>{
  try{
   const response=await fetch(url,{method:restoreRevision?'POST':'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
   const result=await response.json().catch(()=>({}));
   if(response.status===409&&result.clip){entry.conflict=result.clip;throw Error('Deze clip is elders gewijzigd. Kies welk concept je wilt gebruiken.');}
   if(!response.ok)throw Error(result.error||'Concept kon niet worden opgeslagen (HTTP '+response.status+').');
   if(result.id!==entry.id||result.revision!==revision+1)throw Error('Opslaan niet bevestigd. Je concept blijft lokaal bewaard.');
   entry.revision=result.revision;
   const index=state?.clips.findIndex(clip=>clip.id===entry.id);
   if(index>=0&&state.clips[index].revision<=result.revision)state.clips[index]={...result,exportMissing:state.clips[index].exportMissing};
   if(entry.dirty)store(entry);
   else{
    if(restoreRevision)entry.doc=snapshot(result);
    clearRecovery(entry);
    entry.operation=null;
   }
   entry.message=entry.dirty?'Concept wordt opgeslagen…':'Concept opgeslagen';
   return true;
  }catch(problem){
   entry.dirty=true;
   entry.message=problem instanceof TypeError?'Opslaan mislukt. Houd dit tabblad open en controleer de verbinding.':problem.message;
   store(entry);
   return false;
  }
 })();
 const ok=await entry.pending;
 entry.pending=null;status();
 if(ok&&restoreRevision&&entry===current&&!entry.dirty)paintEditor();
 if(ok&&entry.dirty)return saveDraft(entry);
 return ok;
}
function studioOpen(id){
 const clip=state?.clips.find(c=>c.id===id);
 if(!clip)return;
 try{sessionStorage.setItem('clipverse-open-clip',clip.id)}catch{}
 if(current?.id===id&&current.sourceId===clip.sourceId&&!video.error&&(current.dirty||current.pending||clip.revision<=current.revision)){location.hash='edit';return;}
 if(current?.dirty)void saveDraft(current);
 video.pause();rendered.pause();
 let entry=drafts.get(id);
 if(!entry||entry.sourceId!==clip.sourceId||(!entry.dirty&&!entry.pending&&clip.revision>entry.revision)){
  entry={id,sourceId:clip.sourceId,localKey:localKey(id),revision:clip.revision,doc:snapshot(clip),undo:[],redo:[],message:'Concept opgeslagen'};
  try{
   const local=loadLocalDraft(id);
   if(local){
    if(local.sourceId&&local.sourceId!==clip.sourceId)entry.sourceId=local.sourceId;
    entry.recovery=local;entry.doc={...entry.doc,...local.doc};entry.revision=local.revision;entry.dirty=true;
    entry.conflict=clip;
    entry.message=local.revision===clip.revision?'Niet-opgeslagen concept gevonden. Kies welke versie je wilt gebruiken.':'Er is een nieuwere versie. Je ziet nu het lokale concept.';
   }
  }catch{}
  drafts.set(id,entry);
  if(!entry.conflict)void loadHistory(entry);
 }
 entry.editLimit=cvCut.editLimit(clip);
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
 void loadNameEvidence(entry);
 fullSourceOption.textContent=src.retained?'Hele bronstuk met extra tijd':'Volledige bron';
 $('#timelineZoom').value='context';
 windowStart=0;
 setMode(clip.captionProfile==='dynamic'&&clip.export?.revision===clip.revision&&!current.dirty?'export':'edit',entry.doc.segments[0].start);paintEditor();refreshBrowser();location.hash='edit';
}
function currentClip(){return state?.clips.find(c=>c.id===current?.id);}
function resumeOpenClip(){
 if(location.hash!=='#edit'||current||!state?.clips)return;
 let id;
 try{id=sessionStorage.getItem('clipverse-open-clip')}catch{}
 if(id&&state.clips.some(c=>c.id===id))studioOpen(id);
}
window.addEventListener('cv-state',resumeOpenClip);
window.addEventListener('hashchange',resumeOpenClip);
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
function historyItem(entry,doc){
 const revision=!entry.pending&&!entry.conflict&&!entry.dirty?entry.revision:undefined;
 return {revision,doc:structuredClone(doc)};
}
async function loadHistory(entry){
 const revision=entry.revision;
 try{
  const saved=await api('/api/clips/'+entry.id+'/versions');
  if(revision!==entry.revision||saved.revision!==revision||entry.conflict||drafts.get(entry.id)!==entry)return;
  const asEntry=revision=>({revision});
  const untouched=!entry.undo.length&&!entry.redo.length&&!entry.dirty;
  entry.undo=[...saved.undo.map(asEntry),...entry.undo].slice(-100);
  if(untouched)entry.redo=saved.redo.map(asEntry);
  if(entry===current){$('#undoEdit').disabled=!entry.undo.length;$('#redoEdit').disabled=!entry.redo.length}
 }catch{
  if(entry===current&&!entry.dirty){entry.message='Geschiedenis tijdelijk niet bereikbaar. Probeer Versies opnieuw.';status()}
 }
}
function commit(next,previous,operation={}){
 if(!current)return;
 const before=previous??current.doc;
 if(!operation.restoreRevision&&JSON.stringify(before)===JSON.stringify(next))return;
 const protectedPath=!operation.restoreRevision&&window.cvVersions?.trackRestriction?.(before,next,currentClip());
 if(protectedPath){
  current.doc=before;current.message=protectedPath;paintEditor();return;
 }
 if(!operation.restoreRevision&&before.stageTrack&&next.stageTrack&&
   (next.layout!=='track'||before.speed!==next.speed||JSON.stringify(before.segments)!==JSON.stringify(next.segments))){
  if(before.locks?.camera||!confirm('Deze wijziging zet handmatig volgen terug op automatisch. Je kunt dit ongedaan maken. Doorgaan?')){
   current.doc=before;current.message=before.locks?.camera?'Ontgrendel de camera bij Versies om de volgpunten te wijzigen.':'Volgpunten behouden.';
   paintEditor();return;
  }
  next.stageTrack=null;
 }
 if(!operation.restoreRevision&&!operation.keepTitle)cvTitles.recut(before,next,currentClip());
 current.undo.push(historyItem(current,before));
 if(current.undo.length>100)current.undo.shift();
 current.redo=[];
 current.doc=next;queueSave(current,operation);
 if(mode==='proof'||mode==='export')setMode('edit');
 paintEditor(false);
 if(before.locks?.captions!==next.locks?.captions||['captionStyle','captionFlow','captionCheckText'].some(k=>before[k]!==next[k])){
  for(const detail of $('#captionList').querySelectorAll('details[open][data-cue-options]')){
   const i=Number(detail.dataset.cueOptions);
   if(next.captions[i])refreshCueControls(detail.closest('.cue'),next.captions[i],i);
  }
 }
}
async function restoreHistory(direction){
 const entry=current,other=direction==='undo'?'redo':'undo';
 if(!entry||!entry[direction]?.length||entry.readingVersion)return;
 const item=entry[direction].at(-1),before=entry.doc;
 entry.readingVersion=true;
 try{
  const doc=item.doc??snapshot((await api('/api/clips/'+entry.id+'/versions/'+item.revision)).doc,currentClip()?.dialoguePlan,currentClip());
  if(entry!==current||entry.doc!==before||entry[direction].at(-1)!==item)return;
  entry[other].push(historyItem(entry,before));
  entry[direction].pop();
  entry.doc=doc;
  if(!entry.pending&&!entry.conflict&&item.revision===entry.revision){
   clearTimeout(entry.timer);clearRecovery(entry);entry.dirty=false;entry.operation=null;entry.message='Concept opgeslagen';
  }else{
   // Rapid edits can share a single autosave. If both sides of this step
   // were local, the server still holds the previous saved checkpoint.
   const fromSaved=entry[other].some(row=>row.revision===entry.revision);
   queueSave(entry,{reason:item.revision||fromSaved?direction:'autosave',restoreRevision:item.revision,target:item.revision});
  }
  if(mode!=='edit')setMode('edit');
  selectedPart=Math.min(selectedPart,doc.segments.length-1);paintEditor();
  if(item.revision&&entry.dirty)void saveDraft(entry);
 }catch(problem){entry.message=problem.message;status()}
 finally{entry.readingVersion=false}
}
window.cvVersionEditor={
 entry:()=>current,snapshot:item=>snapshot(item,currentClip()?.dialoguePlan,currentClip()),
 hasLocalChanges(clip){
  const entry=drafts.get(clip.id);
  if(entry&&(entry.dirty||entry.pending||entry.conflict||entry.revision!==clip.revision||entry.sourceId!==clip.sourceId))return true;
  try{return Boolean(loadLocalDraft(clip.id));}catch{return true;}
 },
 showFrame(){if(current)setMode('edit')},
 regenerate(key){
  if(!current||current.conflict||current.doc.locks?.[key])return;
  const control=key==='title'?suggestTitle:key==='captions'?$('#retryCaptions'):null;
  if(!control)return;
  const details=control.closest('details');
  if(details)details.open=true;
  window.cvWorkbench?.select(key==='title'?'title':'caption');
  control.focus();control.click();
 },
 async lock(key,enabled){
  if(!current||current.conflict)return false;
  const doc=structuredClone(current.doc);
  doc.locks??={};
  if(enabled)doc.locks[key]=true;
  else delete doc.locks[key];
  commit(doc,undefined,{reason:'lock'});
  return saveDraft(current);
 },
 async restore(item,element,entry,revision){
  if(current!==entry||entry.dirty||entry.pending||entry.conflict||entry.revision!==revision)return false;
  const doc=snapshot(item.doc,currentClip()?.dialoguePlan,currentClip());
  selectedPart=0;
  commit(doc,undefined,{reason:'restore',restoreRevision:item.revision,element});
  paintEditor();
  return saveDraft(entry);
 }
};
function editDoc(change){
 cancelListen();
 const next=structuredClone(activeDraft());
 change(next);commit(next);
}
function paintCaptionPlacement(doc,layout){
 const action=$('#captionInGame'),reset=$('#captionPositionReset');
 if(!action||!reset)return;
 const placement=doc.captionStyle==='claugh'&&!doc.hideCaptions&&layout==='camera'?
  clipverseCaptions.captionPlacement({...doc,layout}):{};
 const split=!!placement.game;
 const key=[split,placement.reserved,placement.game,doc.captionBottom,doc.captionX,!!doc.locks?.captions].join('/');
 if(action.dataset.state===key)return;
 action.dataset.state=key;
 action.hidden=!split;
 action.disabled=reset.disabled=Boolean(doc.locks?.captions);
 action.dataset.bottom=split?String(1920-placement.game):'';
 reset.textContent=split?'Op de grens':'Herstel tekstpositie';
 if(split){
  action.setAttribute('aria-pressed',String(doc.captionBottom===1920-placement.game));
  reset.setAttribute('aria-pressed',String(!doc.captionBottom&&!doc.captionX));
 }else{
  reset.removeAttribute('aria-pressed');
  action.removeAttribute('aria-pressed');
 }
 const help=$('#captionSplitNote');
 help.hidden=!split&&!placement.reserved;
 help.textContent=placement.reserved?'De titel staat op de grens. De ondertiteling blijft automatisch apart.':
  split?'Op de grens blijft de tekst tussen camera en spel. Sleep voor een eigen plek.':'';
}
function wideLayout(layout){return ['blur','viral','speaker'].includes(layout)}
function automaticCall(doc,clip){
 return doc.layout==='auto'&&!!clip?.dialoguePlan&&!DialogueLayout.reason({...clip,...doc,...cvCut.bounds(doc.segments)});
}
function canChooseBackdrop(doc,clip){
 return (!doc.outputRatio||doc.outputRatio==='9:16')&&!clipFraming.activeLayers(doc)&&(wideLayout(doc.layout)||automaticCall(doc,clip));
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
  if(key==='wideBackdrop'){
   el.closest('label').hidden=!canChooseBackdrop(doc,currentClip());
   el.value=value==='ink'?'ink':'blur';
   continue;
  }
  if(key==='captionCheckText')el.closest('label').hidden=doc.captionStyle!=='claugh'||doc.captionFlow!=='focus';
  if(key==='captionFlow'||key==='captionFit')el.closest('label').hidden=doc.captionStyle!=='claugh';
  if(document.activeElement===el)continue;
  if(el.type==='checkbox')el.checked=value;
  else el.value=el.type==='color'?'#'+value:value;
 }
 updateTitleCount();
 drawTitleChips(doc);
 paintTitle(doc);
 paintCaptionPlacement(doc,doc.layout);
 for(const field of inspector.querySelectorAll('[data-setting="captionX"],[data-setting="captionBottom"],#captionPositionReset')){
  field.disabled=Boolean(doc.locks?.captions);
 }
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
 else{
  if(!gapJump.hidden||currentClip()?.narrative?.gaps?.length||doc.captions.some(c=>c.gapAfter))paintGapChecks();
  paintSpellingChecks();
 }
 status();drawFrame();
}
for(const el of settings){
 let before;
 const change=()=>{
  const key=el.dataset.setting;
  if(!activeDraft()||(el.type==='number'&&!el.checkValidity()))return;
  const value=el.type==='checkbox'?el.checked:el.type==='range'||el.type==='number'?+el.value:el.type==='color'?el.value.slice(1):el.value;
  const apply=next=>{
   if(key==='hook'&&value!==next.hook){
    if(value&&!next.hook&&next.titleStyle==='classic')cvTitles.resetStyle(next);
    next.titleMode='on';next.hookEnabled=true;
   }
   if(key==='titleY')next.titleManualPosition=true;
   if(key==='titleTint')next.titleAccentColor=null;
   next[key]=value;
   if(key==='titlePlacement'&&value==='stage'&&!next.titleManualPosition)next.titleY=348;
   if(next.titlePlacement==='stage'&&(next.layout!=='track'||next.titleStyle!=='vault'))next.titlePlacement='overlay';
   if(['gameFocus','gameY','gameZoom'].includes(key))next.fitInset=false;
   if(key==='titleStyle'&&['vault','card','story'].includes(value)&&!next.titleManualPosition){next.titleY=['camera','viral'].includes(next.layout)&&!next.gameTop?768:330;next.titlePlacement='overlay'}
   if(key==='layout'&&value==='headline')next.outputRatio='9:16';
   if(key==='outputRatio'&&value!=='9:16'&&next.layout==='headline'){
    next.layout='fit';
   }
   if(key==='captionStyle'){
    if(value==='claugh')Object.assign(next,clipverseCaptions.claughCaptions);
    else next.captionSize=value==='minimal'?50:76;
   }
   if(['cropX','cropY','zoom'].includes(key)&&next.layout!=='camera')next.layout='manual';
   if(key==='blur'&&next.layout!=='headline'){
    if(!wideLayout(next.layout)&&!automaticCall(next,currentClip()))next.layout='blur';
    if(next.wideBackdrop==='ink')next.wideBackdrop='blur';
   }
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
function useSavedDraft(message){
 current.sourceId=current.conflict.sourceId;current.revision=current.conflict.revision;current.doc=snapshot(current.conflict);current.conflict=null;current.dirty=false;
 current.undo=[];current.redo=[];current.operation=null;current.message=message;
 clearRecovery(current);
 paintEditor();void loadHistory(current);
}
$('#recoverDraft').onclick=()=>{
 if(current?.conflict&&current.sourceId!==current.conflict.sourceId)return error(Error('De tijdlijn is gewijzigd. Laad de serverversie voordat je verdergaat.'));
 if(!current?.conflict||!confirm('Je lokale concept toepassen? De vorige montage blijft bij Versies staan.'))return;
 const saved=snapshot(current.conflict);
 // The PATCH may have committed just before the connection dropped. An
 // identical confirmed edit needs no extra revision or duplicate undo step.
 if(current.recovery&&!current.undo.length&&!current.redo.length&&current.conflict.revision>current.revision&&
    currentClip()?.revision===current.conflict.revision&&JSON.stringify(saved)===JSON.stringify(current.doc))
  return useSavedDraft('Concept was al opgeslagen');
 current.undo.push({revision:current.conflict.revision,doc:saved});current.redo=[];
 current.revision=current.conflict.revision;current.conflict=null;queueSave(current,{reason:'recover'});paintEditor();
};
$('#reloadDraft').onclick=()=>{
 if(!current?.conflict||!confirm('Je lokale wijziging vervangen door de opgeslagen serverversie?'))return;
 useSavedDraft('Serverversie geladen');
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
function cueSummary(cue){
 const words=clipverseCaptions.timedWords(cue);
 const estimated=cue.timing==='estimated'||words?.some(word=>word.estimated===true);
 const label=words?'Woorden aanpassen · '+words.length:'Woorden aanpassen';
 return label+(cue.speaker?' · '+esc(cue.speaker):'')+
  (words?.some(w=>w.checkText===true)?'<span class="cueEstimate">Controleer tekst</span>':'')+
  (!words?'<span class="cueEstimate">Alleen zinstijden</span>':estimated?'<span class="cueEstimate">Timing geschat</span>':'');
}
function cueBounds(item,attrs){
 return '<div class="studioPair">'+['start','end'].map(field=>{
  const name=field==='start'?'Begin':'Einde';
  return '<label>'+name+'<input type="number" step=".01" min="0" aria-label="'+name+(attrs.includes('data-word')?' woord':' zin')+'"'+attrs+
   ' data-field="'+field+'" value="'+Number(item[field].toFixed(4))+'"></label>';
 }).join('')+'</div>';
}
function cuePlay(i,j){
 const name=srcInfo()?.audio?'Luister':'Bekijk';
 const label=j==null?'zin '+(Number(i)+1):'woord '+(j+1)+' in zin '+(Number(i)+1);
 return '<button type="button" class="cuePlay" data-listen="'+i+'"'+(j==null?'':' data-listen-word="'+j+'"')+
  ' aria-label="'+name+' · '+label+'" title="Speel dit stukje met wat context af en ga terug naar het begin">'+name+'</button>';
}
// A short final word can share a sound with the next line. Only add a
// second listen if a neighbouring line contributes speech beyond both
// existing previews. All times stay on the original source clock.
function captionContextRange(doc,i,clip,recording,jobs){
 const unsafe=x=>!x||x.sensitive||x.privacyReview||x.blocked||x.excluded||x.interruption||x.locked||x.locks?.captions||
  x.manual||x.estimated||x.chapterStart||x.chapterEnd||x.gapAfter||x.beforeCut!=null||x.breakReview||x.breakReason;
 const valid=x=>Number.isFinite(x?.start)&&x.start>=0&&Number.isFinite(x.end)&&x.end>x.start;
 if(unsafe(doc)||unsafe(clip)||unsafe(recording)||unsafe(recording.media)||clip.autoGenerated!==true||!clip.analysisJobId||
    !recording.id||recording.id!==clip.sourceId||recording.missing||recording.temporary||recording.liveWindow||
    recording.media.audio!==true||!Number.isFinite(recording.media.duration)||recording.media.streams?.audioCount>1||
    doc.hideCaptions||doc.sourceAudio||clip.cutaway||
    doc.layers&&(!Array.isArray(doc.layers)||doc.layers.some(l=>!l||l.enabled&&l.kind!=='text'))||
    !Array.isArray(doc.segments)||doc.segments.length!==1||
    !Array.isArray(doc.captions)||!Array.isArray(jobs))return;
 const [part]=doc.segments,rows=doc.captions,cue=rows[i],word=Array.isArray(cue?.words)&&cue.words.at(-1);
 if(unsafe(part)||!valid(part)||part.end>recording.media.duration||part.start!==clip.start||part.end!==clip.end||
    part.sourceId&&part.sourceId!==recording.id||clip.segments&&(clip.segments.length!==1||unsafe(clip.segments[0])||
    clip.segments[0].start!==part.start||clip.segments[0].end!==part.end)||
    !valid(cue)||cue.start<part.start||cue.end>part.end||
    word?.checkText!==true||!valid(word)||word.start<cue.start||word.end>cue.end||word.end-word.start>.160001)return;
 const short=clipverseCaptions.auditionWindow(word,doc.segments),line=clipverseCaptions.auditionWindow(cue,doc.segments);
 if(!short||!line||short.partial||line.partial)return;
 const prev=rows[i-1],next=rows[i+1],gap=cue.start-prev?.end;
 const before=prev&&typeof prev.text==='string'&&cue.end-cue.start<=1&&gap>=0&&
  (gap<=.12||gap<=1.6&&!/[.!?…]["'”’)]*$/u.test(prev.text.trim()));
 const after=next&&next.start>=cue.end&&next.start-cue.end<=.12;
 if(!before&&!after)return;
 const start=Math.max(part.start,word.start-2.8,Math.min(short.start,(before?prev.start:cue.start)-.25));
 const end=Math.min(part.end,word.end+1.6,Math.max(short.end,after?next.end:cue.end+.45));
 // Leave room for the player's stop event. Never use an incomplete cue
 // or pull a neighbour across a trim, a chapter or an interruption.
 if(start>(before?prev.start:cue.start)||end<(after?next.end:cue.end)||end+.3>part.end)return;
 const near=x=>x.start<=end+.3&&x.end>=start;
 for(const [n,row] of rows.entries()){
  if(!valid(row)||n&&row.start<rows[n-1].end-.001)return;
  if(!near(row))continue;
  if(unsafe(row)||!['aligned','duration'].includes(row.timing)||row.translated||row.sparse||
     typeof row.text!=='string'||!row.text.trim()||!Array.isArray(row.words)||
     row.words.some(w=>unsafe(w)||typeof w.text!=='string'||!w.text.trim())||!clipverseCaptions.timedWords(row))return;
 }
 // Count timed words, not silence between them.
 const extra=(row,a,b)=>row.words.reduce((sum,w)=>sum+Math.max(0,Math.min(b,w.end)-Math.max(a,w.start)),0)>.250001;
 const moreThan=range=>before&&extra(prev,start,range.start)||after&&extra(next,range.end,end);
 if(!moreThan(line))return;
 const related=jobs.filter(j=>j?.sourceId===recording.id||j?.retainedSourceIds?.includes(recording.id));
 if(!related.some(j=>j.id===clip.analysisJobId&&j.status==='done'&&j.breakAware===true)||related.some(unsafe))return;
 const interrupted=spans=>spans!==undefined&&(!Array.isArray(spans)||spans.some(x=>!valid(x)||near(x)));
 const hints=recording.reviewHints;
 // Retained files carry the original jobs' interruptions on their own clock.
 if([clip,recording,...related.filter(j=>!j.retainedSourceIds)].some(x=>interrupted(x.breaks)||interrupted(x.signals?.breaks))||
    interrupted(recording.providerBreaks)||hints&&(!Array.isArray(hints)||hints.some(h=>unsafe(h)&&(!valid(h)||near(h)))))return;
 // Uncaptioned audio is distinct from a break in the recording. Only
 // bridge the exact interval the editor already offers for listening.
 const gaps=clip.narrative?.gaps;
 if(interrupted(gaps)){
  if(!before||!Array.isArray(gaps)||!gaps.every(valid))return;
  const touching=gaps.filter(near),audio=touching[0];
  if(touching.length!==1||unsafe(audio)||audio.kind!=='audio'||audio.start!==prev.end||audio.end!==cue.start)return;
  const offered=clipverseCaptions.missingSpeech(rows,gaps,doc.segments,doc.checkedSpeech)
   .find(g=>g.start===audio.start&&g.end===audio.end);
  const heard=clipverseCaptions.auditionWindow(offered,doc.segments);
  if(!heard||heard.partial||!moreThan(heard))return;
 }
 return {start,end,focus:short.focus};
}
function contextPreview(i){
 const clip=currentClip();
 if(!savedRevision(clip)||mode!=='edit'||state.settings?.skipBreaks!==true||video.readyState<1||
    video.error||video.srcObject||!Number.isFinite(video.duration)||video.src!==video.currentSrc)return;
 const path=location.origin+'/api/sources/'+clip.sourceId+'/video';
 if(![path,path+'?browser=1',path+'?browser=1&compat=1'].includes(video.currentSrc))return;
 const range=captionContextRange(activeDraft(),i,clip,source(clip.sourceId),state.jobs);
 if(range&&range.end+.3<=video.duration)return range;
}
function syncContextPreviews(root=$('#captionList')){
 for(const confirm of root.querySelectorAll('details[open] [data-confirm-spelling]')){
  const i=Number(confirm.closest('details').dataset.cueOptions),j=Number(confirm.dataset.confirmSpelling);
  const button=confirm.parentElement.querySelector('[data-listen-context]');
  const range=j===activeDraft()?.captions[i]?.words?.length-1&&contextPreview(i);
  if(!range){
   if(!button)continue;
   if(listening?.button===button)cancelListen();
   if(document.activeElement===button)confirm.parentElement.querySelector('[data-listen-word]').focus();
   button.remove();
  }else if(!button){
   const play=document.createElement('button');
   play.type='button';play.className='cuePlay';play.dataset.listenContext=i;
   play.textContent='Luister met context';
   play.setAttribute('aria-label','Luister met context · woord '+(j+1)+' in zin '+(i+1));
   play.title='Beluister de omringende tekst en keer terug naar het woord.';
   confirm.before(play);
  }
 }
}
function cuePositionLocked(cue){
 return activeDraft()?.locks?.captions||cue.locked||cue.locks?.captions;
}
function wordControls(cue,i){
 const words=clipverseCaptions.timedWords(cue);
 const base=' data-cue="'+i+'"';
 const selected=(field,option)=>field===option?' selected':'';
 const mark=(item,attrs)=>'<label>Nadruk<select'+attrs+' data-field="emphasis"><option value="">Standaard</option>'+
   '<option value="yes"'+selected(item.emphasis,true)+'>Aan</option><option value="no"'+selected(item.emphasis,false)+'>Uit</option></select></label>';
 const speaker='<label>Spreker (alleen in de editor)<input type="text" maxlength="48" placeholder="Naam"'+base+' data-field="speaker" value="'+esc(cue.speaker??'')+'"></label>';
 const position='<label>Positie van zin '+(Number(i)+1)+'<select'+base+' data-field="position"'+
  (cuePositionLocked(cue)?' disabled':'')+'><option value="">Standaard</option>'+
  '<option value="top"'+selected(cue.position,'top')+'>Bovenin</option>'+
  '<option value="bottom"'+selected(cue.position,'bottom')+'>Onderin</option></select></label>';
 if(!words)return speaker+position+(clipverseCaptions.estimateCaption(cue)?
  '<button type="button" data-estimate="'+i+'">Woordtijden schatten</button><small>Controleer de verdeling op gehoor.</small>':
  '<small>Vul een korte zin in om de woordtijden te verdelen.</small>');
 const grouping='<label>Groep<select'+base+' data-field="wordsPerGroup"><option value="">Standaard</option>'+
  Array.from({length:8},(_,n)=>'<option value="'+(n+1)+'"'+selected(cue.wordsPerGroup,n+1)+'>'+ (n+1)+(n?' woorden':' woord')+'</option>').join('')+'</select></label>';
 const names=nameGlossary.available()&&!cue.blocked&&!cue.sensitive&&!cue.privacyReview&&!words.some(w=>w.sensitive||w.privacyReview);
 return speaker+position+'<div class="studioPair">'+grouping+mark(cue,base)+'</div>'+words.map((word,j)=>{
  const attrs=base+' data-word="'+j+'"';
  const unsure=word.checkText===true;
  const focused=unsure&&activeDraft()?.captionStyle==='claugh'&&activeDraft()?.captionFlow==='focus';
  const masked=focused&&word.cutSound===true;
  const pending=focused&&!masked&&activeDraft()?.captionCheckText===true;
  return '<div class="cueWord'+(unsure?' checkText':'')+'"><div class="cueActions"><button type="button" class="cueTime" data-cue-seek="'+i+'" data-word="'+j+'">'+word.start.toFixed(2)+' s</button>'+cuePlay(i,j)+
    (unsure?'<button type="button" data-confirm-spelling="'+j+'" aria-label="'+(masked?'Toon het woord ':'Spelling klopt voor ')+esc(word.text)+'">'+(masked?'Toon woord':'Klopt zo')+'</button>':'')+
    (names?'<button type="button" data-add-name="'+j+'" aria-controls="nameGlossary" aria-label="Eigen naam bij woord '+(j+1)+' in zin '+(Number(i)+1)+'">Eigen naam</button>':'')+'</div>'+
    (masked?'<small data-cut-sound>Hier valt het geluid weg. Je ziet nu … in de video. Luister terug en verbeter het woord of kies Toon woord.</small>':'')+
    (pending?'<small data-check-color>Dit woord blijft wit. Verbeter het of kies Klopt zo.</small>':'')+
    (cue.timing==='estimated'||word.estimated===true?'<span class="cueEstimate">Geschat</span>':'')+
    '<div class="studioPair"><label>Woord '+(j+1)+'<input type="text" maxlength="200"'+attrs+' data-field="text" value="'+esc(word.text)+'"></label>'+mark(word,attrs)+'</div>'+
    cueBounds(word,attrs)+(j?'<label class="cueBreak"><input type="checkbox"'+attrs+' data-field="breakBefore"'+(word.breakBefore===true?' checked':'')+'>Nieuwe groep vanaf hier</label>':'')+'</div>';
 }).join('');
}
function refreshCueControls(row,cue,index){
 const details=row.querySelector('details');
 if(listening?.context&&details.contains(listening.button))cancelListen();
 details.querySelector('summary').innerHTML=cueSummary(cue);
 details.querySelector('.cueFields').innerHTML=details.open?wordControls(cue,index):'';
 if(details.open)syncContextPreviews(row);
}
function paintGapChecks(){
 const doc=activeDraft(),list=$('#captionList');
 const jump=$('#captionGaps');
 if(!doc||!list||!jump)return;
 let count=paintStorySpeech(doc);
 doc.captions.forEach((cue,i)=>{
  if(!cue.gapAfter&&jump.hidden)return;
  const panel=list.children[i]?.querySelector('.cueGap');
  if(!panel)return;
  const span=clipverseCaptions.speechGap(doc.captions,i,doc.segments);
  panel.hidden=!span;
  if(!span)return;
  panel.querySelector('small').textContent=displaySpan(span);
  count++;
 });
 jump.hidden=!count;
 jump.textContent=count===1?'Mogelijk ontbreekt een zin · Bekijk':count+' stukjes om te beluisteren';
}
function gapControls(i,source=false){
 return '<div class="cueGap" data-gap="'+i+'" hidden><strong>Hoor je hier nog iets?</strong><small></small>'+
  '<div><button type="button" data-check-gap="play">Luister</button>'+
  '<button type="button" data-check-gap="skip">Klopt zo</button></div>'+
  (source?'<small class="gapLock">Ontgrendel de ondertiteling bij Versies om dit te wijzigen.</small>'+
   '<details><summary>Alleen een deel kiezen</summary><div class="gapBounds">'+
   '<label>Begin in s<input type="number" step="any"></label><label>Einde in s<input type="number" step="any"></label></div></details>':'')+
  '<label>Ontbrekende tekst<input type="text" maxlength="240" placeholder="Wat hoor je?"></label>'+
  '<button type="button" data-check-gap="add">Zin invoegen</button></div>';
}
const gapJump=document.createElement('button');
gapJump.id='captionGaps';gapJump.type='button';gapJump.hidden=true;
$('#captionList').before(gapJump);
const storySpeech=document.createElement('div');
storySpeech.id='storySpeech';
storySpeech.hidden=true;
$('#captionList').before(storySpeech);
function storyQueue(doc){
 const clip=currentClip();
 if(!srcInfo()?.audio||doc.hideCaptions||!clip?.narrative?.gaps?.length)return [];
 return clipverseCaptions.missingSpeech(doc.captions,clip.narrative.gaps,doc.segments,doc.checkedSpeech);
}
function displaySpan(gap){
 return 'Bron '+gap.start.toFixed(2)+' – '+gap.end.toFixed(2)+' s';
}
function paintStorySpeech(doc){
 const queue=storyQueue(doc),locked=!!doc.locks?.captions;
 const key=JSON.stringify([current?.id,queue,locked]);
 if(storySpeech.dataset.state===key)return queue.length;
 storySpeech.dataset.state=key;
 storySpeech.hidden=!queue.length;
 if(listening?.button&&storySpeech.contains(listening.button))cancelListen();
 storySpeech.innerHTML=queue.map((gap,i)=>gapControls(i,true)).join('');
 [...storySpeech.children].forEach((panel,i)=>{
  const gap=queue[i];
  panel.hidden=false;
  panel.dataset.start=String(gap.start);
  panel.dataset.end=String(gap.end);
  panel.querySelector('small').textContent=displaySpan(gap);
  panel.querySelector('[data-check-gap="play"]').setAttribute('aria-label','Beluister '+displaySpan(gap));
  const bounds=panel.querySelectorAll('input[type=number]');
  for(const [j,field] of [...bounds].entries()){
   field.value=(j?gap.end:gap.start).toFixed(3);
   field.defaultValue=field.value;
  }
  for(const field of panel.querySelectorAll('input,button:not([data-check-gap="play"])'))field.disabled=locked;
  panel.querySelector('.gapLock').hidden=!locked;
 });
 return queue.length;
}
storySpeech.addEventListener('input',event=>event.target.setCustomValidity(''));
storySpeech.addEventListener('click',event=>{
 const action=event.target.dataset.checkGap;
 if(!action)return;
 const panel=event.target.closest('.cueGap');
 const doc=activeDraft(),offer=storyQueue(doc)[Number(panel.dataset.gap)];
 if(!offer||offer.start!==Number(panel.dataset.start)||offer.end!==Number(panel.dataset.end)){
  paintGapChecks();return;
 }
 const [a,b]=panel.querySelectorAll('input[type=number]');
 const invalid=(field,message)=>{field.setCustomValidity(message);field.reportValidity();field.setCustomValidity('')};
 const start=a.value===a.defaultValue?offer.start:a.valueAsNumber;
 const end=b.value===b.defaultValue?offer.end:b.valueAsNumber;
 if(!(start>=offer.start&&start<offer.end))return invalid(a,'Kies een begintijd in dit stukje.');
 if(!(end-start>=.1&&end<=offer.end))return invalid(b,'Kies een eindtijd in dit stukje, minimaal 0,1 s na het begin.');
 if(action==='play'){listenToCaption({start,end},event.target);return}
 if(doc.locks?.captions)return;
 const text=panel.querySelector('input[type=text]');
 if(action==='add'&&!text.value.trim())return invalid(text,'Vul eerst de ontbrekende woorden in.');
 const next=clipverseCaptions.reviewSpeech(doc,currentClip().narrative.gaps,offer,action==='skip'?null:text.value,{start,end});
 if(!next)return invalid(text,'Er passen maximaal 500 zinnen in een clip.');
 editDoc(d=>{
  if(next.captions)d.captions=next.captions;
  else d.checkedSpeech=next.checkedSpeech;
 });
 paintCaptions();
 if(next.captions){
  seek(start);
  $('#captionList textarea[data-cue="'+next.index+'"]')?.focus();
 }else (storySpeech.querySelector('[data-check-gap="play"]')||(!gapJump.hidden?gapJump:$('#addCaption'))).focus();
});
gapJump.onclick=()=>$('#storySpeech [data-check-gap="play"],#captionList .cueGap:not([hidden]) [data-check-gap="play"]')?.focus();
const spellingJump=document.createElement('button');
spellingJump.id='checkWords';spellingJump.type='button';spellingJump.hidden=true;
$('#captionList').before(spellingJump);
// The proposed spelling belongs to one source and the visible edit only.
// Recheck the live document before using it, including after a trim or undo.
const nameBox=document.createElement('section');
nameBox.id='nameReview';nameBox.hidden=true;
nameBox.setAttribute('aria-label','Namen nakijken');
nameBox.innerHTML='<small class="nameNote"></small><strong></strong><small class="nameOrigin"></small>'+
 '<div><button type="button" class="nameListen">Luister</button>'+
 '<button type="button" class="nameUse">Neem over</button>'+
 '<button type="button" class="nameNext">Volgende</button></div>';
$('#captionList').before(nameBox);
const nameListen=nameBox.querySelector('.nameListen');
const nameNext=nameBox.querySelector('.nameNext');
const nameUse=nameBox.querySelector('.nameUse');
let nameOffer,nameEvidence,nameRequest;
// This list lives in this browser only. Keep both inputs outside the caption
// controls, settings, undo history, autosaves and clip versions.
const nameGlossary=(()=>{
 const panel=document.createElement('details');
 panel.id='nameGlossary';panel.hidden=true;
 panel.innerHTML='<summary>Eigen namen <span></span></summary>'+
  '<small>Alleen in deze browser voor clips uit deze bron. Je kiest per voorstel.</small>'+
  '<label>Juiste naam<input id="glossaryName" type="text" maxlength="64" autocomplete="off" spellcheck="false"></label>'+
  '<label>Herkend als (optioneel)<input id="glossaryHeard" type="text" maxlength="64" autocomplete="off" spellcheck="false" aria-describedby="glossaryHelp"></label>'+
  '<small id="glossaryHelp">Typ de exacte spelling of laat leeg om op klank te zoeken.</small>'+
  '<div class="nameActions"><button type="button" class="nameSave">Naam bewaren</button>'+
  '<button type="button" class="nameCancel" hidden>Annuleren</button></div>'+
  '<small role="status"></small><button type="button" class="nameReset" hidden>Onleesbare lijst wissen</button>'+
  '<ul aria-label="Bewaarde namen"></ul>';
 nameBox.after(panel);
 const name=panel.querySelector('#glossaryName'),heard=panel.querySelector('#glossaryHeard');
 const save=panel.querySelector('.nameSave'),cancel=panel.querySelector('.nameCancel');
 const list=panel.querySelector('ul'),message=panel.querySelector('[role=status]'),clear=panel.querySelector('.nameReset');
 let saved,editing=-1,wordTarget;
 function available(){
  const clip=currentClip(),src=clip&&source(clip.sourceId);
  return Boolean(window.clipverseNameReview?.glossaryEntries&&src?.id&&!current.conflict&&
   !clip.sensitive&&!clip.privacyReview&&!src.sensitive&&!src.privacyReview&&!src.temporary);
 }
 function reset(){
  name.value=heard.value=message.textContent='';
  save.textContent='Naam bewaren';cancel.hidden=true;
  editing=-1;wordTarget=undefined;
 }
 function render(){
  const {entries,problem}=saved;
  panel.querySelector('summary span').textContent=entries.length?'· '+entries.length:'';
  save.disabled=name.disabled=heard.disabled=!!problem;
  clear.hidden=!problem||saved.raw==null;
  list.replaceChildren();
  for(const [index,entry] of entries.entries()){
   const row=document.createElement('li'),text=document.createElement('strong');
   text.textContent=entry.name;
   row.append(text);
   if(entry.heard){
    const alias=document.createElement('small');alias.textContent='Herkend als ‘'+entry.heard+'’';row.append(alias);
   }
   const actions=document.createElement('div');actions.className='nameActions';
   for(const [key,label] of [['editName','Wijzig'],['removeName','Verwijder']]){
    const button=document.createElement('button');button.type='button';
    button.textContent=label;button.dataset[key]=index;
    button.setAttribute('aria-label',label+' '+entry.name);
    actions.append(button);
   }
   row.append(actions);list.append(row);
  }
  if(problem)message.textContent=problem;
 }
 function sync(){
  if(!available()){
   if(saved){
    saved=undefined;reset();list.replaceChildren();panel.querySelector('summary span').textContent='';
    panel.open=false;panel.hidden=true;
    for(const button of $('#captionList').querySelectorAll('[data-add-name]'))button.hidden=true;
   }
   return;
  }
  const clip=currentClip(),sourceId=clip.sourceId,key='clipverse-names-v1:'+sourceId;
  let raw,problem,entries=[];
  try{raw=localStorage.getItem(key)}
  catch{problem='Deze browser blokkeert de lokale woordenlijst.'}
  const same=saved?.key===key&&saved.clipId===clip.id;
  if(same&&raw===saved.raw)return saved;
  if(raw!=null){
   try{
    const data=JSON.parse(raw);
    if(data?.sourceId!==sourceId)throw Error();
    entries=clipverseNameReview.glossaryEntries(data.entries,sourceId);
   }catch{problem='De lokale woordenlijst is onleesbaar. Je bewaarde gegevens blijven staan.'}
  }
  const draft=same&&(name.value||heard.value);
  if(draft){
   editing=-1;wordTarget=undefined;save.textContent='Naam bewaren';
   message.textContent='De lijst is elders gewijzigd. Controleer je invoer voor je die bewaart.';
  }else reset();
  if(!same)panel.open=false;
  saved={key,sourceId,clipId:clip.id,raw,entries,problem};
  if(panel.hidden)for(const button of $('#captionList').querySelectorAll('[data-add-name]'))button.hidden=false;
  panel.hidden=false;render();
  return saved;
 }
 function start(index,target){
  const state=sync();
  if(!state)return;
  panel.open=true;
  if(state.problem){panel.querySelector('summary').focus();return}
  if(name.value||heard.value||editing!==-1){
   message.textContent='Bewaar of annuleer eerst je invoer.';name.focus();return;
  }
  const word=target&&activeDraft()?.captions[target.i]?.words?.[target.j];
  const text=clipverseNameReview.glossaryWord(word?.text);
  if(text)index=state.entries.findIndex(e=>e.name===text||e.heard===text);
  const entry=state.entries[index];
  editing=entry?index:-1;wordTarget=target;
  name.value=entry?.name??text;
  heard.value=entry?.heard??(entry?'':text);
  save.textContent=entry?'Wijziging bewaren':'Naam bewaren';cancel.hidden=false;
  message.textContent='';name.focus();name.select();
 }
 function change(remove=-1){
  const before=saved,state=sync();
  if(!state||state.problem||state!==before)return;
  const rows=state.entries.slice(),index=editing<0?rows.length:editing,target=wordTarget;
  if(remove>=0){
   if(!rows[remove]||!confirm('Verwijder ‘'+rows[remove].name+'’ uit je eigen namen? Je ondertitels blijven staan.'))return;
   rows.splice(remove,1);
  }else rows[index]={name:name.value,heard:heard.value.trim()};
  let entries;
  try{entries=clipverseNameReview.glossaryEntries(rows,state.sourceId)}
  catch(error){message.textContent=error.message;return}
  try{
   // A storage event can arrive after a click in another tab.
   if(localStorage.getItem(state.key)!==state.raw){sync();paintNameChecks();return}
   if(entries.length)localStorage.setItem(state.key,JSON.stringify({sourceId:state.sourceId,
    entries:entries.map(({name,heard})=>({name,heard}))}));
   else localStorage.removeItem(state.key);
  }catch{message.textContent='Bewaren mislukt. Controleer de lokale opslag in deze browser.';return}
  reset();sync();
  const preferred=remove<0?{...target,name:entries[index].name}:undefined;
  const match=paintNameChecks(false,preferred);
  message.textContent=remove>=0?'Naam verwijderd. Je tekst blijft staan.':
   match?'Naam bewaard. Controleer het voorstel.':'Naam bewaard. Geen nieuw voorstel voor deze clip.';
  if(match&&target){message.textContent='';panel.open=false;nameListen.focus()}
  else name.focus();
 }
 function fromWord(i,j){
  const cue=activeDraft()?.captions[i];
  if(!cue?.words?.[j]||cue.blocked||cue.sensitive||cue.privacyReview||cue.words.some(w=>w.sensitive||w.privacyReview))return;
  start(-1,{i,j});
 }
 list.onclick=event=>{
  const before=saved;
  if(sync()!==before)return;
  const {editName,removeName}=event.target.dataset;
  if(editName!==undefined)start(Number(editName));
  if(removeName!==undefined){
   if(name.value||heard.value||editing!==-1){message.textContent='Bewaar of annuleer eerst je invoer.';name.focus();return}
   change(Number(removeName));
  }
 };
 panel.oninput=()=>{message.textContent='';cancel.hidden=!name.value&&!heard.value&&editing===-1};
 panel.onkeydown=event=>{
  if(event.isComposing||event.target!==name&&event.target!==heard)return;
  if(event.key==='Enter'){event.preventDefault();change()}
  if(event.key==='Escape'){event.preventDefault();reset();panel.querySelector('summary').focus()}
 };
 save.onclick=()=>change();
 cancel.onclick=()=>{reset();name.focus()};
 clear.onclick=()=>{
  const before=saved;
  if(sync()!==before||!before?.problem||before.raw==null||
     !confirm('Wis de onleesbare woordenlijst van deze bron in deze browser? Je ondertitels blijven staan.'))return;
  try{
   if(localStorage.getItem(before.key)===before.raw)localStorage.removeItem(before.key);
  }catch{message.textContent='Wissen mislukt. Controleer de lokale opslag in deze browser.';return}
  paintNameChecks();
 };
 window.addEventListener('storage',e=>{if(saved&&(e.key===null||e.key===saved.key))paintNameChecks()});
 window.addEventListener('cv-state',()=>{if(current&&available()!==Boolean(saved))paintNameChecks()});
 return {available,fromWord,entries:()=>sync()?.entries??[]};
})();
function nameContext(){
 const glossary=nameGlossary.entries();
 const clip=currentClip();
 if(!clip||clip.sensitive||clip.privacyReview||current.conflict)return;
 const recording=source(clip.sourceId);
 if(recording)return {sourceId:clip.sourceId,clipId:clip.id,source:recording,glossary,
  analysisJobId:clip.analysisJobId,modelEvidence:nameEvidence,savedClip:clip};
}
async function loadNameEvidence(entry){
 // Never cache source names in a draft or attach them to a saved clip.
 nameEvidence=undefined;
 const request=nameRequest={},ctx=nameContext();
 if(!ctx?.analysisJobId||ctx.source.sensitive||ctx.source.privacyReview||
    !window.clipverseNameReview?.needsEvidence(activeDraft()))return;
 try{
  const data=await api('/api/clips/'+encodeURIComponent(entry.id)+'/name-evidence?timing=1');
  if(request!==nameRequest||current!==entry||data?.clipId!==entry.id||data.sourceId!==ctx.sourceId||
     data.analysisJobId!==ctx.analysisJobId)return;
  nameEvidence=data;
  paintNameChecks();
 }catch{/* Title and creator review still work without a retained transcript. */}
}
function paintNameChecks(advance=false,preferred){
 const ctx=nameContext();
 const list=ctx&&window.clipverseNameReview?clipverseNameReview.suggestions(activeDraft(),ctx):[];
 nameBox.hidden=!list.length;
 if(!list.length){
  if(nameOffer&&listening?.button===nameListen)cancelListen();
  if(nameOffer){
   for(const node of nameBox.querySelectorAll('strong,small'))node.textContent='';
   nameListen.removeAttribute('aria-label');nameUse.removeAttribute('aria-label');
  }
  nameOffer=undefined;return;
 }
 const matches=x=>x.basis==='glossary'&&x.term===preferred?.name;
 const target=preferred?list.findIndex(x=>matches(x)&&x.i===preferred.i&&x.j===preferred.j):-1;
 const chosen=target>=0?target:preferred?list.findIndex(matches):-1;
 const index=list.findIndex(x=>x.stamp===nameOffer?.stamp);
 const i=chosen>=0?chosen:index===-1?0:(index+(advance?1:0))%list.length;
 const next=list[i];
 if(next.stamp!==nameOffer?.stamp&&listening?.button===nameListen)cancelListen();
 nameOffer=next;
 nameBox.querySelector('.nameNote').textContent=(next.join?'Hoor je hier één naam?':'Klopt deze naam?')+(list.length>1?' · '+(i+1)+' van '+list.length:'');
 nameBox.querySelector('strong').textContent=next.from+' → '+next.to;
 nameBox.querySelector('.nameOrigin').textContent=next.evidence+(next.clock?' · Op spraak getimed':next.retime?' · Woordgrens geschat':'');
 if(listening?.button!==nameListen)nameListen.setAttribute('aria-label','Luister naar '+next.from);
 nameUse.textContent=next.join?'Voeg samen':'Neem over';
 nameUse.setAttribute('aria-label',next.join?'Voeg samen tot '+next.to:'Neem '+next.to+' over');
 nameNext.hidden=list.length<2;
 return chosen>=0;
}
nameNext.onclick=()=>paintNameChecks(true);
nameListen.onclick=()=>{
 const offer=nameOffer;
 if(!offer)return;
 if(!clipverseNameReview.suggestions(activeDraft(),nameContext()).some(x=>x.stamp===offer.stamp)){
  paintNameChecks();return;
 }
 listenToCaption(offer,nameListen);
};
nameUse.onclick=()=>{
 const offer=nameOffer;
 const next=clipverseNameReview.apply(activeDraft(),nameContext(),offer);
 if(!next){paintNameChecks();$('#previewStatus').textContent='De tekst is gewijzigd. Controleer de naam opnieuw.';return}
 editDoc(d=>{d.captions=next});
 if(activeDraft()?.captions!==next)return;
 paintCaptions();
 $('#previewStatus').textContent='Naam aangepast.'+(offer.clock?' Beide regels volgen nu de stem.':offer.retime?' Controleer de geschatte woordgrens.':'');
 const row=$('#captionList').children[offer.i];
 if(row)row.querySelector('textarea').focus();
};
function paintSpellingChecks(){
 paintNameChecks();
 const doc=activeDraft();
 const count=doc?clipverseCaptions.spellingChecks(doc.captions,doc.segments).length:0;
 spellingJump.hidden=!count;
 spellingJump.textContent='Controleer '+count+(count===1?' woord':' woorden');
}
spellingJump.onclick=()=>{
 const doc=activeDraft();
 if(!doc)return;
 const first=clipverseCaptions.spellingChecks(doc.captions,doc.segments)[0];
 if(!first){paintSpellingChecks();return}
 const {i,j}=first;
 const row=$('#captionList').children[i],details=row.querySelector('details');
 details.open=true;
 refreshCueControls(row,doc.captions[i],i);
 const button=details.querySelector('[data-listen-word="'+j+'"]');
 button.focus();
 listenToCaption(doc.captions[i].words[j],button);
};
function paintCaptions(){
 const list=$('#captionList'),doc=activeDraft();
 if(listening?.context)cancelListen();
 list.innerHTML=doc.captions.map((cue,i)=>'<div class="cue"><div class="cueActions"><button type="button" class="cueTime" data-cue-seek="'+i+'">'+cue.start.toFixed(2)+' s</button>'+cuePlay(i)+'</div>'+
  '<button type="button" data-cue-remove="'+i+'" aria-label="Verwijder zin">×</button>'+cueBounds(cue,' data-cue="'+i+'"')+
  '<textarea rows="2" maxlength="2000" aria-label="Zin" data-cue="'+i+'" data-field="text">'+esc(cue.text)+'</textarea>'+
  '<details data-cue-options="'+i+'"><summary>'+cueSummary(cue)+'</summary><div class="cueFields"></div></details>'+(cue.gapAfter?gapControls(i):'')+'</div>').join('');
 paintGapChecks();
 paintSpellingChecks();
}
// A long transcript can contain thousands of words. Build only opened rows.
$('#captionList').addEventListener('toggle',event=>{
 const index=event.target.dataset.cueOptions;
 if(index===undefined||!event.target.isConnected)return;
 const item=activeDraft()?.captions[index];
 if(item&&(!event.target.open||!event.target.querySelector('.cueFields').childElementCount))
  refreshCueControls(event.target.closest('.cue'),item,index);
},true);
$('#captionList').addEventListener('click',event=>{
 const addName=event.target.dataset.addName;
 if(addName!==undefined){
  nameGlossary.fromWord(Number(event.target.closest('details').dataset.cueOptions),Number(addName));
  return;
 }
 const index=event.target.dataset.confirmSpelling;
 if(index!==undefined){
  const row=event.target.closest('.cue'),cue=Number(event.target.closest('details').dataset.cueOptions);
  const doc=activeDraft();
  if(doc.locks?.captions)return;
  const next=clipverseCaptions.editCaption(doc.captions[cue],'checkText',false,Number(index));
  if(!next)return;
  editDoc(d=>{d.captions[cue]=next});
  refreshCueControls(row,activeDraft().captions[cue],cue);
  paintSpellingChecks();
  if(!spellingJump.hidden)spellingJump.focus();
  else row.querySelector('summary').focus();
  return;
 }
 const action=event.target.dataset.checkGap;
 if(action){
  const panel=event.target.closest('.cueGap'),index=Number(panel.dataset.gap);
  const doc=activeDraft();
  const gap=clipverseCaptions.speechGap(doc.captions,index,doc.segments);
  if(!gap){paintGapChecks();return}
  if(action==='play'){listenToCaption(gap,event.target);return}
  const input=panel.querySelector('input');
  const next=clipverseCaptions.resolveGap(doc.captions,index,doc.segments,action==='skip'?null:input.value);
  if(!next){
   input.setCustomValidity(!input.value.trim()?'Vul eerst de ontbrekende woorden in.':'Er passen maximaal 500 zinnen in een clip.');
   input.reportValidity();
   return;
  }
  editDoc(d=>{d.captions=next});
  paintCaptions();
  if(action==='add')seek(gap.start);
  $('#captionList textarea[data-cue="'+(action==='add'?index+1:index)+'"]')?.focus();
  return;
 }
 const listen=event.target.dataset.listen;
 if(event.target.dataset.listenContext!==undefined){listenToCaption(null,event.target);return}
 if(listen!==undefined){
  const cue=activeDraft()?.captions[listen],word=event.target.dataset.listenWord;
  listenToCaption(word==null?cue:cue?.words?.[word],event.target);
  return;
 }
 const estimate=event.target.dataset.estimate;
 if(estimate!==undefined){
  const next=clipverseCaptions.estimateCaption(activeDraft().captions[estimate]);
  if(next){
   editDoc(doc=>{doc.captions[estimate]=next;});
   refreshCueControls(event.target.closest('.cue'),next,estimate);
  }
  return;
 }
 const seekIndex=event.target.dataset.cueSeek, removeIndex=event.target.dataset.cueRemove;
 if(seekIndex!==undefined){
  const cue=activeDraft().captions[seekIndex];
  seek(cue.words?.[event.target.dataset.word]?.start??cue.start);
 }
 if(removeIndex!==undefined){editDoc(doc=>doc.captions.splice(+removeIndex,1));paintCaptions();}
});
const initialCue=new WeakMap();
$('#captionList').addEventListener('focusin',event=>{
 const {cue,word,field}=event.target.dataset;
 if(cue!==undefined&&word===undefined&&field==='text')initialCue.set(event.target,activeDraft().captions[cue]);
});
function editCue(event){
 const {cue,field,word}=event.target.dataset;if(cue===undefined)return;
 const caption=activeDraft().captions[cue];
 const control=event.target;
 if(field==='position'){
  if(!caption||word!==undefined||cuePositionLocked(caption)||!['','top','bottom'].includes(control.value)){
   control.value=caption?.position??'';return;
  }
  if(control.value===(caption.position??''))return;
  cancelListen();
  const doc=structuredClone(activeDraft());
  if(control.value)doc.captions[cue].position=control.value;
  else delete doc.captions[cue].position;
  commit(doc,undefined,{keepTitle:true});
  return;
 }
 const value=field==='emphasis'?(control.value===''?undefined:control.value==='yes'):
  field==='wordsPerGroup'?(control.value?Number(control.value):undefined):
  field==='breakBefore'?control.checked:field==='speaker'||field==='text'?control.value:control.valueAsNumber;
 const item=word===undefined?caption:caption.words?.[word];
 if(!item||item[field]===value)return;
 const next=clipverseCaptions.editCaption(initialCue.get(event.target)??caption,field,value,word===undefined?undefined:+word);
 if(!next||next.end>srcInfo().duration){
  event.target.setCustomValidity(field==='text'?'Vul één woord in.':word===undefined?'Controleer de begin- en eindtijd van de zin.':'Houd de tijden binnen de zin en laat woorden niet overlappen.');
  event.target.reportValidity();event.target.value=item[field];event.target.setCustomValidity('');return;
 }
 event.target.setCustomValidity('');
 editDoc(doc=>{doc.captions[cue]=next;});
 paintGapChecks();
 paintSpellingChecks();
 const row=event.target.closest('.cue');
 if(field==='speaker'){
  row.querySelector('summary').innerHTML=cueSummary(next);
  control.value=next.speaker??'';
 }else if(['emphasis','wordsPerGroup','breakBefore'].includes(field))return;
 else if(word===undefined){
  refreshCueControls(row,next,cue);
  row.querySelector('.cueTime').textContent=next.start.toFixed(2)+' s';
 }else{
  row.querySelector('textarea').value=next.text;
  row.querySelector('button[data-word="'+word+'"]').textContent=next.words[word].start.toFixed(2)+' s';
  event.target.value=next.words[word][field];
  if(item.checkText===true&&!next.words[word].checkText){
   row.querySelector('summary').innerHTML=cueSummary(next);
   control.closest('.cueWord').classList.remove('checkText');
   control.closest('.cueWord').querySelector('[data-cut-sound],[data-check-color]')?.remove();
   row.querySelector('[data-confirm-spelling="'+word+'"]')?.remove();
  }
 }
}
$('#captionList').addEventListener('change',editCue);
$('#captionList').addEventListener('input',event=>{event.target.setCustomValidity('');if(event.target.tagName==='TEXTAREA')editCue(event);});
$('#syncWords').onclick=async event=>{
 const button=event.currentTarget,entry=current,status=$('#captionRetryStatus');
 if(!entry)return;
 button.disabled=true;
 status.textContent='Woorden vergelijken met de opname…';
 try{
  if(entry.doc.locks?.captions)throw Error('Ontgrendel de ondertiteling om de timing te vernieuwen.');
  if(!await saveDraft(entry))throw Error('Sla de huidige montage eerst op.');
  const revision=entry.revision;
  const result=await post('/api/clips/'+entry.id+'/sync-words',{revision});
  if(entry!==current)return;
  if(entry.dirty||entry.pending||entry.revision!==revision)throw Error('De montage is gewijzigd. Probeer opnieuw.');
  if(result.count){editDoc(doc=>{doc.captions=result.captions});paintCaptions();}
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
  if(entry.doc.locks?.captions)throw Error('Ontgrendel de ondertiteling om de tekst te vernieuwen.');
  if(!await saveDraft(entry))throw Error('Sla de huidige montage eerst op.');
  const revision=entry.revision;
  const result=await post('/api/clips/'+entry.id+'/transcribe',{revision,
    language:$('#captionLanguage').value,translate:$('#captionTranslate').checked});
  if(current!==entry)return;
  if(entry.dirty||entry.pending||entry.revision!==revision)throw Error('De montage is gewijzigd. Probeer opnieuw.');
  if(result.captions.length)editDoc(doc=>{
   doc.captions=clipverseCaptions.regeneratedCaptions(doc.captions,result.captions);
  });
  if(result.captions.length)paintCaptions();
  status.textContent=[result.captions.length?'Nieuw transcript geladen.':'Geen bruikbare spraak gevonden. Controleer de bestaande tekst.',...result.warnings].join(' ');
 }catch(problem){status.textContent=problem.message;}
 finally{button.disabled=false;}
});
$('#addCaption').onclick=()=>{
 const start=Math.max(0,Math.min(sourcePosition(),srcInfo().duration-.1));
 const end=Math.min(srcInfo().duration,start+2);
 editDoc(doc=>doc.captions.push({start,end,text:'',manual:true}));paintCaptions();
 [...document.querySelectorAll('#captionList textarea')].at(-1)?.focus();
};


const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));
function sourceAt(elapsed,segments){return cvCut.sourceAt(segments,elapsed);}
function setMode(next,sourceTime){
 if(next==='proof'&&!readyProof())return;
 if(mode!==next)window.dispatchEvent(new Event('cv-editor-seek'));
 cancelListen();
 const clip=currentClip(),doc=activeDraft();
 const previous=mode==='proof'?clip?.preview:mode==='export'?clip?.export:null;
 const at=sourceTime??(previous?sourceAt(rendered.currentTime*(previous.speed??1),previous.sourceSegments??doc.segments):video.currentTime);
 mode=next;video.pause();rendered.pause();
 video.playbackRate=(mode==='edit'?doc.speed??1:1)*(+$('#previewSpeed').value||1);
 stage.dataset.mode=next;
 syncContextPreviews();
 $('#showSafe').disabled=next!=='edit';
 for(const el of document.querySelectorAll('[data-mode]'))if(el.tagName==='BUTTON')el.setAttribute('aria-pressed',el.dataset.mode===next);
 if(next==='export'||next==='proof'){
  const asset=next==='proof'?clip.preview:clip.export;
  const url=clipUrl(clip,next==='proof'?'proof':'last-export')+'?v='+asset.revision;
  const to=elapsedAt(at,asset.sourceSegments??doc.segments)/(asset.speed??1);
  if(rendered.getAttribute('src')!==url){rendered.onloadedmetadata=()=>{rendered.currentTime=Math.min(to,rendered.duration);};rendered.src=url;}
  else if(rendered.readyState)rendered.currentTime=Math.min(to,rendered.duration);
 }else if(previous&&video.readyState)video.currentTime=at;
 $('#previewStatus').textContent=next==='edit'?'Snelle weergave. Controleer de exacte animatie en audio met Rendercontrole.':next==='export'?'Laatst gerenderde MP4':next==='proof'?'Controlepreview van het huidige concept':'Origineel bronbeeld';
 updatePosition();drawFrame();
}
$('#previewModes').onclick=event=>{const next=event.target.closest('button')?.dataset.mode;if(current&&next)setMode(next);};
function player(){return mode==='export'||mode==='proof'?rendered:video;}
rendered.addEventListener('timeupdate',()=>{
 if((mode==='proof'||mode==='export')&&activeDraft())
  followWindow(cvCut.position(activeDraft().segments,sourcePosition()).index);
});
function seek(t){
 window.dispatchEvent(new Event('cv-editor-seek'));
 cancelListen();
 if(mode==='export'||mode==='proof')setMode('edit');
 video.currentTime=clamp(t,0,srcInfo().duration);
 const parts=activeDraft().segments;
 playingPart=parts.findIndex(p=>video.currentTime>=p.start&&video.currentTime<p.end);
 followWindow(playingPart);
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
function draftCamera(doc,clip,asset){
 if(doc.layout==='camera'&&clip.camera&&['cropX','cropY','zoom'].every(k=>doc[k]===(clip[k]??defaults[k])))
  return {camera:clip.camera};
 if(doc.layout!=='viral'||asset&&asset.layout!=='camera')return {};
 const view=asset||clip.export;
 const inset=(doc.preset??clip.preset)==='viral-streamer'&&doc.fitInset!==false&&view?.layout==='camera'&&view.inset;
 // A title change should keep the measured phone and host together, even
 // if the earlier selection saw a group. Never reuse them over new cuts.
 if(inset&&view.sourceSegments&&(view.sourceSegments.length!==doc.segments.length||
    view.sourceSegments.some((p,i)=>p.start!==doc.segments[i].start||p.end!==doc.segments[i].end)))return {};
 if(clip.groupScene&&!(clip.autoGenerated&&inset))return {};
 return {camera:view?.camera||clip.hostCamera,inset:inset||undefined};
}
function elapsedAt(t,segments){return cvCut.position(segments,t).elapsed;}
// An encoded frame holds its text until the next output PTS. Keep the
// source seek, audio and variable-rate projects on their original clocks.
function captionFrameTime(elapsed,fps){
 return fps>0?Math.floor(elapsed*fps+1e-8)/fps:elapsed;
}
let textDrag=null,captionHits=[];
function drawFrame(docOverride,clipOverride){
 if(!docOverride)captionHits=[];
 const doc=docOverride??textDrag?.preview??window.cvFrames?.preview()??activeDraft();if(!doc||!video.videoWidth||video.readyState<2||mode!=='edit')return;
 const {segments}=doc,t=video.currentTime;
 const clip=clipOverride??currentClip();
 const framingAsset=[clip.preview,clip.export].find(asset=>asset?.revision===current.revision);
 const useFraming=!docOverride&&Boolean(framingAsset)&&!current.dirty&&!current.pending&&clip.layout===doc.layout;
 const {camera:autoBox,inset:inner}=draftCamera(doc,clip,framingAsset);
 const output=window.cvPreviewLayout?.prepare(doc,canvas,srcInfo(),Boolean(docOverride))??{w:540,h:960,sx:1,sy:1};
 const alternate=Boolean(doc.outputRatio&&doc.outputRatio!=='9:16');
 const custom=!alternate&&doc.frameLayers&&clipFraming.activeLayers(doc);
 const layout=alternate?'fit':custom?doc.layout:automaticCall(doc,clip)?'blur':useFraming?framingAsset.layout:autoBox?'camera':doc.layout;
 const contrastWide=!custom&&layout==='blur'&&clip.dialogueContrast;
 const trimFooter=contrastWide&&clip.trimFooter>0&&clip.trimFooter<.2?clip.trimFooter:0;
 const shared=useFraming?framingAsset.shared:contrastWide?clip.shared:undefined;
 if(!docOverride&&doc.layout!==layout)paintCaptionPlacement(doc,layout);
 const selector=$('#showSafe');
 const phone=!alternate&&(!doc.safeZone||doc.safeZone==='tiktok');
 for(const opt of selector.options)if(opt.value==='feed'||opt.value==='search')opt.disabled=!phone;
 if(!phone&&['feed','search'].includes(selector.value))selector.value='guides';
 const guide=selector.value;
 if(stage.dataset.guide!==guide){
  stage.dataset.guide=guide;
  stage.classList.toggle('noGuide',guide==='off');
  stage.style.setProperty('--cv-tiktok-head',clipverseCaptions.contextTop/19.2+'%');
 }
 const bounds=clipverseCaptions.safeZone(doc);
 if(guide==='feed'||guide==='search')bounds.top=clipverseCaptions.contextTopFor(doc);
 const safe=Object.fromEntries(Object.entries(bounds).map(([key,value])=>[key,value/2]));
 Object.assign($('#safeGuide').style,{left:safe.left/5.4+'%',right:safe.right/5.4+'%',top:safe.top/9.6+'%',bottom:safe.bottom/9.6+'%'});
 ctx.fillStyle=alternate?'#000':'#101014';ctx.fillRect(0,0,output.w,output.h);
 const gold=clipverseCaptions.titleBands(doc);
 const tracking=doc.stageTrack??(useFraming?framingAsset.framing:clip.tracking);
 const camera=useFraming&&framingAsset.camera||autoBox;
 if(!docOverride)window.cvFrames?.prepare({doc,clip,layout,camera,inset:inner,shared:useFraming&&framingAsset.shared,
  tracking,t,elapsed:elapsedAt(t,segments)/(doc.speed??1),gold});
 if(alternate)fit(0,0,output.w,output.h);
 else if(custom){
  const scene=clipFraming.layersAt(doc.frameLayers,t,!doc.reducedMotion,video.videoWidth/video.videoHeight);
  if(scene.background==='blur'){
   ctx.save();ctx.filter='blur(22px) brightness(.77)';cover(-24,-24,588,1008);ctx.restore();
  }else{ctx.fillStyle='#000';ctx.fillRect(0,0,540,960);}
  const w=video.videoWidth,h=video.videoHeight;
  for(const layer of [scene.gameplay,scene.camera]){
   if(layer.hidden)continue;
   const p=clipFraming.placed(layer,w/h);
   ctx.drawImage(video,w*p.sx,h*p.sy,w*p.sw,h*p.sh,p.x/2,p.y/2,p.w/2,p.h/2);
  }
 }else if(layout==='camera'){
  const w=video.videoWidth,h=video.videoHeight;
  const box=clipFraming.fitBox(useFraming&&framingAsset.camera||autoBox||clipFraming.manual(doc,w/h),w/h,gold);
  const top=gold?99:0,gameHeight=gold?424:576,camHeight=gold?338:384;
  ctx.drawImage(video,w*box.x,h*box.y,w*box.w,h*box.h,0,top+(doc.gameTop?gameHeight:0),540,camHeight);
  const inset=inner;
  const panelY=top+(doc.gameTop?0:camHeight);
  if(inset){
   const rect=[w*inset.x,h*inset.y,w*inset.w,h*inset.h];
   ctx.save();ctx.beginPath();ctx.rect(0,panelY,540,gameHeight);ctx.clip();
   ctx.filter='blur(36px) brightness(.65)';ctx.drawImage(video,...rect,-40,panelY-40,620,gameHeight+80);
   ctx.restore();fit(0,panelY,540,gameHeight,...rect);
  }else cover(0,panelY,540,gameHeight,doc.gameFocus??.5,doc.gameY??.5,doc.gameZoom??1);
 }else if(wideLayout(layout)||layout==='headline'){
  if(layout!=='headline'&&doc.wideBackdrop==='ink'){
   ctx.fillStyle='#0b0c10';ctx.fillRect(0,0,540,960);
  }else{
   ctx.filter='blur('+(doc.blur??22)+'px) brightness(.77)';cover(-24,-24,588,1008);ctx.filter='none';
  }
  if(layout==='headline')fit(0,240,540,480);
  else if(shared||trimFooter)fit(0,0,540,960,video.videoWidth*(shared?.x??0),0,video.videoWidth*(shared?.w??1),video.videoHeight*(1-trimFooter));
  else fit(0,0,540,960);
 }else if(layout==='split'){
  fit(0,0,540,540);fit(0,540,540,420,video.videoWidth/2,video.videoHeight/2,video.videoWidth/2,video.videoHeight/2);
 }else if(layout==='manual')cover(0,0,540,960,doc.cropX,doc.cropY,doc.zoom);
 else if(layout==='track'){
  const center=clipFraming.trackAt(tracking,elapsedAt(t,segments)/(doc.speed??1));
  const stage=clipverseCaptions.stageTitle(doc);
  const height=stage?660:960;
  const width=video.videoHeight*(1-(clip.trimFooter||0))*540/height,available=video.videoWidth-width;
  if((stage||clip.trimFooter)&&available>0)ctx.drawImage(video,clamp(video.videoWidth*center-width/2,0,available),0,width,video.videoHeight*(1-(clip.trimFooter||0)),0,stage?174:0,540,height);
  else cover(0,0,540,960,available>0?clamp((video.videoWidth*center-width/2)/available,0,1):.5);
 }else if(layout==='crop')cover(0,0,540,960);
 else fit(0,0,540,960);
 if(gold&&!custom&&layout==='blur'&&doc.wideBackdrop==='ink'){
  ctx.save();ctx.fillStyle='#0b0c10';ctx.fillRect(0,0,540,99);ctx.fillRect(0,861,540,99);ctx.restore();
 }else if(gold){
  ctx.save();ctx.filter='blur(18px) brightness(.46)';
  ctx.beginPath();ctx.rect(0,0,540,99);ctx.rect(0,861,540,99);ctx.clip();
  ctx.drawImage(video,0,0,video.videoWidth,video.videoHeight*.25,-32,-32,604,163);
  ctx.translate(0,960);ctx.scale(1,-1);
  ctx.drawImage(video,0,0,video.videoWidth,video.videoHeight*.25,-32,-32,604,163);
  ctx.restore();
 }
 const elapsed=elapsedAt(t,segments)/(doc.speed??1);
 const relevant=segments.some(p=>t>=p.start&&t<p.end);
 window.cvPreviewLayout?.colors(ctx,doc);
 window.cvLayers?.draw(ctx,doc,elapsed,relevant,Boolean(docOverride));
 if(!relevant)return;
 const {cutaway,soloCaptionY,storyEdit}=currentClip()??{};
 const textFrame={layout,inputMedia:{width:video.videoWidth,height:video.videoHeight},shared,dialogueContrast:contrastWide,trimFooter};
 const key=JSON.stringify([doc.wideBackdrop,soloCaptionY,doc.layers?.filter(l=>l.kind==='text'),doc.noteText,doc.noteAt,layout,doc.frameLayers,video.videoWidth,video.videoHeight,shared,trimFooter,doc.titlePlacement,doc.titleScale,doc.titleY,...titlePreviewSettings(doc),doc.gameTop,doc.titleStyle,doc.titleTint,doc.titlePoster,doc.hideCaptions,doc.wordsPerGroup,doc.accent,doc.outputRatio,doc.preset,doc.segments,doc.captions,doc.hook,doc.hookEnabled,doc.hookAccent,doc.speed,doc.safeZone,doc.safeInset,doc.captionX,doc.captionBottom,doc.captionSize,doc.captionStyle,doc.captionFlow,doc.captionFit,doc.captionCheckText,doc.emphasis,doc.captionProfile,doc.reducedMotion,doc.captionOutline,doc.captionFont,cutaway?.id,doc.hideCutaway]);
 if(key!==captionPreview.key){
  const first=segments[0],last=segments.at(-1),cut=segments.some((p,i)=>i&&p.start!==segments[i-1].end);
  const clip={...doc,...textFrame,editorial:{text:doc.noteText,at:doc.noteAt},start:first.start,end:last.end};
  if(cut||(doc.speed??1)!==1){
   const speed=doc.speed??1;
   clip.start=0;clip.end=durationOf(doc)/speed;
   clip.captions=clipverseCaptions.montageCaptions(doc,speed);
   clip.previewSourceAt=t=>sourceAt(t*speed,segments);
  }
  const {preview,titleWarnings}=clipverseCaptions.captionsFor({...clip,cutaway,soloCaptionY,storyEdit});
  captionPreview={key,events:preview,titleBox:preview.find(c=>c.titleBox)?.titleBox};
  if(!docOverride){
   $('#titleSafety').textContent=titleWarnings.join(' ');
   const warning=$('#cvLayerSafety');
   if(warning)warning.textContent=titleWarnings.filter(s=>/tekstlaag|voorbeeldtekst|kleine tekst/i.test(s)).join(' ');
  }
 }
 if(!docOverride&&captionPreview.titleBox){
  const {x,y}=captionPreview.titleBox;
  for(const [el,value] of [[titleHeightInput,y],[titleXInput,x],[titleYInput,y]]){
   if(document.activeElement!==el&&el.value!==String(value))el.value=value;
  }
 }
 const captionTime=captionFrameTime(elapsed,doc.outputFps);
 for(const cue of captionPreview.events){
  if(cue.style==='Explanation'||captionTime<cue.from||captionTime>=cue.to)continue;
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
  const growth=!hook&&cue.text.includes('\\t(')?Math.min(1,(captionTime-cue.from)/.12):1;
  ctx.save();
  ctx.translate(x*output.sx,y*output.sy);
  ctx.scale(output.sy,output.sy);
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
  if(headline&&cue.titleBox&&doc.titleStyle==='vault'){
   const font=clipverseCaptions.titleFont(doc.titleFont);
   ctx.font=(size/font.height)+'px "'+(font.name==='TikTok Sans Black'?'VaultTitle':font.name)+'", Arial';
   ctx.transform(.89,0,-.14,1,0,0);
   ctx.textBaseline='middle';ctx.textAlign='left';ctx.lineJoin='round';
   const ink=clipverseCaptions.titleInks(doc.titleTint,doc);
   ctx.lineWidth=doc.titleOutline??4;ctx.strokeStyle='#'+ink.outline;
   const runs=cue.text.split(/(\{[^}]*\})/);
   let left=-ctx.measureText(runs.filter(s=>!s.startsWith('{')).join('')).width/2;
   ctx.fillStyle='#'+ink.base;
   for(const s of runs){
    if(s.startsWith('{')){
     const color=s.match(/\\1c&H([A-F0-9]{6})&/i);
     if(color)ctx.fillStyle='#'+color[1].match(/../g).reverse().join('');
     continue;
    }
    if(doc.titleOutline!==0)ctx.strokeText(s,left,0);
    ctx.fillText(s,left,0);left+=ctx.measureText(s).width;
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
    ctx.font=doc.titlePoster&&doc.titleStyle==='gold'?'italic '+(size*.84)+'px Impact':(yellow?'700 ':'600 ')+(size*(doc.titleStyle==='story'?1/1.330078125:.76))+'px "Segoe UI"';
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
  const family=hook?'Arial':doc.captionFont||(centered?'Arial Black':'Arial');
  // ASS sizes use the full ascender + descender. Canvas uses em units.
  const fontHeight={'Arial Black':2888,'Arial Narrow':2350,Verdana:2489,Georgia:2327}[family]||2288;
  const em=headline?size:size*2048/fontHeight;
  ctx.font='bold '+em+'px "'+family+'"';
  const reserved=(cue.text+(cue.reserve||'')).replace(/\{[^}]*\}/g,'').split('\\N');
  ctx.textBaseline='middle';ctx.textAlign='left';ctx.lineJoin='round';
  // Canvas centers the em square, while ASS centers the complete line box.
  const metrics=headline?null:ctx.measureText('Mg');
  const baseline=Number.isFinite(metrics?.fontBoundingBoxAscent)&&Number.isFinite(metrics.fontBoundingBoxDescent)?
   (metrics.fontBoundingBoxAscent-metrics.fontBoundingBoxDescent)/2:0;
  if(hook&&!headline){
   // ASS drawings use script coordinates on both axes. Text retains its
   // natural glyph aspect even when this card spans a landscape output.
   const h=lines.length*33+18;
   ctx.save();ctx.scale(output.sx/output.sy,1);
   ctx.fillStyle='#fff';ctx.beginPath();ctx.roundRect(safe.left+5-x,-h/2,540-safe.left-safe.right-10,h,12);ctx.fill();
   ctx.restore();
  }
  lines.forEach((line,i)=>{
   const lineY=baseline+(centered?(i-(reserved.length-1)/2)*size:(hook||(!doc.captionBottom&&layout==='camera'&&(doc.gameTop||clipverseCaptions.goldTitle(doc)||doc.preset==='viral-streamer')))?(i-(lines.length-1)/2)*(hook?size:33):-(lines.length-i-.5)*size);
   const text=line.replace(/\{[^}]*\}/g,'');
   const left=-ctx.measureText(centered?reserved[i]:text).width/2;
   if(!docOverride&&cue.style==='Caption'&&text){
    const sx=(centered?.82:dynamic?.98+.02*growth:.83+.04*growth)*output.sy/output.sx;
    const sy=centered?1:dynamic?.98+.02*growth:.96+.04*growth;
    const from=x+left*sx,mid=y+lineY*sy;
    captionHits.push({left:from*2-8,right:(from+ctx.measureText(text).width*sx)*2+8,
     top:mid*2-size-6,bottom:mid*2+size+6,x:Number(px),y:Number(py),
     seamOffset:!centered&&!doc.captionBottom&&layout==='camera'&&(doc.gameTop||clipverseCaptions.goldTitle(doc)||doc.preset==='viral-streamer')?lines.length*size:0});
   }
   if(!hook&&doc.captionOutline!==0){
    ctx.strokeStyle='#000';ctx.lineWidth=doc.captionOutline??(centered?8:7);ctx.strokeText(text,left,lineY);
   }
   if(dynamic||headline||centered){
    ctx.shadowColor='rgba(0,0,0,.68)';ctx.shadowBlur=3;ctx.shadowOffsetY=2;
   }
   let offset=left;
   for(const [index,part] of line.replace(/\{(?!\\1c)[^}]*\}/g,'').split(/\{\\1c(?:&H[0-9A-Fa-f]{6}&)?\}/).entries()){
    ctx.fillStyle=headline?(index%2?'#ffde38':'#fff'):hook?'#101010':index%2?'#'+(doc.accent||(centered?'fff400':'dfcc4c')):'#'+(doc.color||'ffffff');
    ctx.fillText(part,offset,lineY);offset+=ctx.measureText(part).width;
   }
  });
  ctx.restore();
 }
 window.cvLayers?.drawText?.(ctx,doc,elapsed,Boolean(docOverride),textFrame);
 if(!docOverride&&video.paused){
  const hit=captionHits[0],note=$('#captionPositionNote');
  if(note)note.textContent=hit?'In beeld op '+hit.x+' px van links en '+(1920-hit.y)+' px van onder. 0 volgt de stijl.':'0 volgt de stijl. De veilige zone begrenst de positie.';
 }
}
let captionPreview={};
const titleHeightInput=$('#titleHeight'),titleXInput=inspector.querySelector('[data-setting="titleX"]'),
 titleYInput=inspector.querySelector('[data-setting="titleY"]');
// Hit-test the displayed title, including the two-line and emoji bounds.
// The temporary drag does not change the document until pointerup.
function titlePoint(event){
 const rect=canvas.getBoundingClientRect();
 if(window.cvPreviewLayout)return window.cvPreviewLayout.point(event.clientX,event.clientY,rect,canvas);
 const scale=Math.min(rect.width/1080,rect.height/1920);
 return {x:(event.clientX-rect.left-rect.width/2)/scale+540,y:(event.clientY-rect.top-rect.height/2)/scale+960};
}
// A tap opens the relevant text. Both kinds share capture, cancel and undo.
canvas.addEventListener('pointerdown',event=>{
 const doc=activeDraft(),at=video.currentTime;
 if(textDrag||event.button!==0||event.isPrimary===false||mode!=='edit'||!doc)return;
 const p=titlePoint(event),contains=b=>p.x>=b.left&&p.x<=b.right&&p.y>=b.top&&p.y<=b.bottom;
 let title;
 if(doc.hookEnabled&&['vault','story'].includes(doc.titleStyle)&&doc.segments.some(s=>at>=s.start&&at<s.end)){
  const t=captionFrameTime(elapsedAt(at,doc.segments)/(doc.speed??1),doc.outputFps);
  const events=(captionPreview.events||[]).filter(c=>t>=c.from&&t<c.to);
  const lines=events.filter(c=>c.titleBox).map(c=>c.titleBox);
  const emoji=events.find(c=>c.style==='TitleEmoji'&&p.x>=c.x&&p.x<=c.x+c.size&&Math.abs(p.y-c.y)<=c.size/2);
  title=lines.find(contains)||(emoji&&(lines[0]||{x:emoji.x+emoji.size/2,y:emoji.y}));
 }
 const hit=title||(!doc.hideCaptions&&captionHits.find(contains));
 if(!hit)return;
 event.stopImmediatePropagation();event.preventDefault();
 video.pause();window.cvFrames?.deselect();
 if(doc.locks?.[title?'title':'captions']){
  $('#previewStatus').textContent='Ontgrendel de '+(title?'titel':'ondertiteling')+' bij Versies om de tekst te wijzigen.';
  return;
 }
 canvas.setPointerCapture(event.pointerId);
 textDrag={id:event.pointerId,doc,p,hit,at,title:!!title};
},true);
for(const name of ['pointermove','pointerup','pointercancel','lostpointercapture']){
 canvas.addEventListener(name,event=>{
  const drag=textDrag;
  if(!drag||drag.id!==event.pointerId)return;
  event.stopImmediatePropagation();
  const {doc,hit,title}=drag;
  if(doc!==activeDraft()||mode!=='edit'||name==='pointercancel'||name==='lostpointercapture'){
   textDrag=null;drawFrame();return;
  }
  if(name==='pointermove'){
   const p=titlePoint(event),dx=p.x-drag.p.x,dy=p.y-drag.p.y;
   if(!drag.preview&&Math.hypot(dx,dy)<(title?5:6))return;
   if(title)drag.preview={...doc,titlePlacement:doc.titlePlacement==='bands'?'overlay':doc.titlePlacement,
    titleX:Math.round(clamp(hit.x+dx,0,1080)),titleY:Math.round(clamp(hit.y+dy,120,1100)),titleManualPosition:true};
   else{
    drag.preview={...doc};
    if(Math.abs(dx)>=4)drag.preview.captionX=Math.round(clamp(hit.x+dx,1,1080));
    if(Math.abs(dy)>=4)drag.preview.captionBottom=Math.round(clamp(1920-hit.y-dy-hit.seamOffset,1,1580));
   }
   drawFrame();return;
  }
  textDrag=null;
  if(drag.preview){
   const box=title?captionPreview.events.find(c=>c.titleBox)?.titleBox:captionHits[0];
   if(box&&title)drag.preview.titleX=box.x;
   if(box&&!title&&drag.preview.captionX!==doc.captionX)drag.preview.captionX=box.x;
   if(box&&!title&&drag.preview.captionBottom!==doc.captionBottom)drag.preview.captionBottom=1920-box.y;
   commit(structuredClone(drag.preview));return;
  }
  window.cvWorkbench?.select(title?'title':'caption');
  if(title){hookField.focus();return;}
  const i=doc.captions.findIndex(c=>drag.at>=c.start-.005&&drag.at<c.end+.005);
  const field=$('#captionList textarea[data-cue="'+i+'"]')||inspector.querySelector('[data-setting="captionBottom"]');
  const details=field?.closest('details');
  if(details)details.open=true;
  field?.focus();field?.select();
 },true);
}
canvas.addEventListener('keydown',event=>{
 if(event.key==='Escape'&&textDrag){textDrag=null;drawFrame();}
});
$('#captionInGame')?.addEventListener('click',event=>{
 const bottom=Number(event.currentTarget.dataset.bottom);
 if(bottom&&activeDraft()&&!activeDraft().locks?.captions)
  editDoc(doc=>{doc.captionX=0;doc.captionBottom=bottom;});
});
$('#captionPositionReset')?.addEventListener('click',()=>{
 if(activeDraft()&&!activeDraft().locks?.captions)editDoc(doc=>{doc.captionX=0;doc.captionBottom=0;});
});
function cutAction(action,index){
 const doc=activeDraft();
 if(!doc||!doc.segments[index])return;
 player().pause();
 if(action==='choose'){
  selectedPart=index;
  seek(doc.segments[index].start);showWindow(doc.segments[index].start);paintTimeline();return true;
 }
 const shorter=action==='shorter';
 const following=shorter?cvCut.shorter(doc,currentClip()):
  action==='replace'?cvCut.replace(doc.segments,index,sourcePosition(),srcInfo().duration,currentClip(),doc.speed??1):
  cvCut.move(doc.segments,index,action==='earlier'?-1:1);
 if(!following)return false;
 const previousPart=selectedPart;
 selectedPart=action==='replace'||shorter?index:index+(action==='earlier'?-1:1);
 editDoc(next=>{next.segments=following;});
 if(activeDraft().segments!==following){
  selectedPart=previousPart;paintTimeline();return false;
 }
 seek(following[selectedPart].start);
 if(shorter)showWindow(following[selectedPart].start);
 return true;
}
// A card may still be visible while the editor finishes an autosave. Only
// advance its displayed revision for a local save we can account for.
async function prepareExport(id,shown){
 const entry=drafts.get(id);
 const latest=()=>state?.clips.find(c=>c.id===id);
 const stale='De montage is gewijzigd. Controleer de nieuwste versie in Mijn clips.';
 if(!Number.isSafeInteger(shown)||!latest()||latest().revision!==shown)throw Error(stale);
 if(entry?.conflict)throw Error('Kies in de editor eerst welk concept je wilt gebruiken.');
 let revision=shown;
 if(entry?.dirty||entry?.pending){
  if(entry.revision!==shown||!await saveDraft(entry))throw Error('Open de editor en controleer of je wijzigingen zijn opgeslagen.');
  revision=entry.revision;
 }
 if(loadLocalDraft(id))throw Error('Er staat nog een lokaal concept klaar. Open eerst de editor om je wijzigingen te controleren.');
 if(!latest()||latest().revision!==revision||entry?.dirty||entry?.pending||entry?.conflict)throw Error(stale);
 return {revision};
}
window.cvEditor={matches:(id,v)=>current?.id===id&&current.revision===v&&!current.conflict&&!current.dirty&&!current.pending&&currentClip()?.revision===v,cutAction,activeDraft,currentClip,srcInfo,editDoc,commit,restoreHistory,paintEditor,renderStudio,prepareExport,saveDraft:()=>current&&saveDraft(current),drawFrame,seek,video,canvas,
 pausePreview:{ready:()=>mode==='edit'&&video.readyState>=1,play:listenToPause,stop:()=>{if(listening?.review)cancelListen()}}};

// The workbench moves the paired-platform control into Output during startup.
window.addEventListener('DOMContentLoaded',()=>{
 const button=document.createElement('button');
 button.id='makeYouTubeCopy';button.type='button';button.textContent='YouTube-kopie';
 button.setAttribute('aria-haspopup','dialog');
 button.onclick=()=>{if(current)void youtubeCopy(current.id,current.revision);};
 pairButton.before(button);
});
async function youtubeCopy(id,shown){
 if($('#youtubeCopy'))return;
 const origin=location.hash,opened=current,entry=drafts.get(id),path='/api/clips/'+encodeURIComponent(id);
 const dialog=document.createElement('dialog');
 dialog.id='youtubeCopy';
 dialog.style.maxWidth='min(540px,94vw)';
 dialog.style.overflowWrap='anywhere';
 dialog.setAttribute('aria-labelledby','youtubeCopyTitle');
 dialog.innerHTML='<h2 id="youtubeCopyTitle">YouTube-kopie</h2>'+
  '<p>Je krijgt een apart concept met dezelfde knippen en beeldlagen. Je origineel blijft intact.</p>'+
  '<div id="youtubeTracks"></div><p role="status" id="youtubeCopyStatus">Montage controleren…</p>'+
  '<div class="actions"><button type="button" class="primary" id="youtubeCopyMake" disabled>Maak kopie</button>'+
  '<button type="button" id="youtubeCopyCancel">Annuleren</button></div>';
 document.body.append(dialog);
 const list=$('#youtubeTracks'),make=$('#youtubeCopyMake'),note=$('#youtubeCopyStatus');
 const close=()=>dialog.close();
 $('#youtubeCopyCancel').onclick=close;
 window.addEventListener('hashchange',close);
 dialog.onclose=()=>{window.removeEventListener('hashchange',close);dialog.remove();};
 dialog.showModal();
 const active=()=>dialog.open&&location.hash===origin&&opened===current;
 const stale=revision=>entry?.conflict||entry?.dirty||entry?.pending||entry&&entry.revision!==revision||
  state.clips.find(c=>c.id===id)?.revision!==revision||loadLocalDraft(id);
 try{
  const {revision}=await prepareExport(id,shown);
  if(!active())return close();
  const plan=await api(path+'/youtube-copy?revision='+revision);
  if(!active())return close();
  if(plan.id!==id||plan.revision!==revision||stale(revision))throw Error('Open de nieuwste montage en probeer opnieuw.');
  const tracks=plan.tracks;
  const guidance=document.createElement('p');
  if(plan.locked&&tracks.length)guidance.textContent='Het geluid is beschermd bij Versies. Alle geluidssporen blijven behouden.';
  else if(tracks.length)guidance.textContent='Vink alleen de muziek aan die je wilt weglaten. Laat stemmen en effecten uitgevinkt.';
  else guidance.textContent='Geen losse geluidslaag beschikbaar.';
  if(plan.sourceAudio)guidance.textContent+=' Muziek in de opname kan niet apart worden verwijderd.';
  list.append(guidance);
  const selected=()=>Array.from(list.querySelectorAll('input:checked'),box=>box.value);
  const seconds=t=>Number(t.toFixed(3)).toLocaleString('nl-NL')+' s';
  if(!plan.locked)for(const [index,track] of tracks.entries()){
   const label=document.createElement('label'),box=document.createElement('input');
   label.className='inline';label.style.display='flex';label.style.minHeight='40px';
   box.type='checkbox';box.value=track.id;
   label.append(box,(index+1)+'. '+track.name+' · '+seconds(track.at)+' – '+seconds(track.at+track.duration));
   list.append(label);
   box.onchange=()=>{make.textContent=selected().length?'Kopie zonder deze muziek':'Maak kopie';};
  }
  note.textContent='Bij dezelfde keuze open je de bestaande kopie. Controleer de rechten voor YouTube apart.';
  make.disabled=false;
  make.onclick=async()=>{
   if(make.disabled||!active())return;
   const omitMusic=selected();
   make.disabled=true;
   const inputs=list.querySelectorAll('input');
   for(const input of inputs)input.disabled=true;
   try{
    if(stale(revision))throw Error('De montage is gewijzigd. Open de kopieeropties opnieuw.');
    note.textContent='Kopie voorbereiden…';
    const result=await post(path+'/duplicate',{target:'youtube',revision,omitMusic});
    await refresh();
    if(!state.clips.some(c=>c.id===result.id))await refresh();
    if(!active())return close();
    if(stale(revision)||!state.clips.some(c=>c.id===result.id)||
      opened&&opened!==entry&&(opened.dirty||opened.pending||opened.conflict)){
     note.textContent='Kijk in Mijn clips voor de kopie. Je huidige montage blijft open.';
     $('#youtubeCopyCancel').textContent='Sluiten';
     return;
    }
    close();
    studioOpen(result.id);
   }catch(problem){
    note.textContent=problem.message;
    make.disabled=false;
    for(const input of inputs)input.disabled=false;
   }
  };
 }catch(problem){note.textContent=problem.message;}
}
function updatePosition(){
 const el=player(),t=el.currentTime||0;
 const at=sourcePosition();
 const doc=activeDraft(),where=doc&&cvCut.position(doc.segments,at);
 const editTime=mode==='edit'&&where?.inCut?where.elapsed/(doc.speed??1):t;
 const stamp=editTime.toFixed(2)+' s',pos=$('#playPosition'),source=$('#sourceTime');
 pos.value=stamp;
 pos.title=(mode==='edit'&&!where?.inCut||mode==='source'?'Bron':'Montage')+' · '+stamp;
 if(source)source.textContent='Bron '+at.toFixed(2)+' s';
 if($('#timelineZoom').value==='context')$('#timelinePan').value=at;
 if(windowEnd>windowStart)$('#playhead').style.left=clamp(pct(at),0,100)+'%';
 const toggle=$('#togglePlay'),label=el.paused?'Afspelen':'Pauzeren';
 if(toggle.textContent!==label)toggle.textContent=label;
}
let playingPart=-1,listening;
function cancelListen(){
 if(!listening)return;
 const {button,label,name}=listening;
 if(listening.review)$('#previewStatus').textContent='Luisterproef gestopt.';
 if(listening.context){
  button.style.removeProperty('width');
  $('#previewStatus').textContent='Luisteren met context gestopt.';
 }
 listening=undefined;
 button.textContent=label;
 button.setAttribute('aria-label',name);
 video.pause();
}
// Use the editor player for both trials. The jump in the second trial is a
// preview only. A real user seek always invalidates a proposed cut.
function trialSeek(time){
 listening.target=time;
 video.currentTime=time;
 playingPart=listening.review.part;
 followWindow(playingPart);updatePosition();
}
video.addEventListener('seeking',()=>{
 if(listening?.context&&Math.abs(listening.range.start-video.currentTime)>.025)cancelListen();
 if(listening?.review&&Math.abs(listening.target-video.currentTime)<.025)return;
 window.dispatchEvent(new Event('cv-editor-seek'));
});
video.addEventListener('seeked',()=>{if(listening?.review)delete listening.target});
function pauseWindow(review,part){
 // Keep a reaction spanning several caption rows audible in both trials.
 // Bound the extra context and never play outside this retained part.
 const rows=activeDraft().captions.filter(c=>c.start>=part.start&&c.end<=part.end).sort((a,b)=>a.start-b.start);
 const left=rows.findLast(c=>c.end<=review.start);
 let through=review.end;
 for(const row of rows){
  if(row.start<review.end)continue;
  if(row.start-through>1.6||row.start>review.end+6.5)break;
  through=row.end;
  if(/[.!?]["'”’)]?$/u.test(row.text.trim()))break;
 }
 return {
  start:Math.max(part.start,review.start-4,Math.min(review.start-1.6,(left?.start??review.start)-.16)),
  end:Math.min(part.end,review.end+6.5,Math.max(review.end+2.2,through+.24))
 };
}
async function listenToPause(review,button,after){
 if(listening?.button===button){cancelListen();return}
 cancelListen();
 const part=activeDraft()?.segments[review.part],status=$('#previewStatus');
 if(!part||mode!=='edit'||video.readyState<1){status.textContent='Wacht tot de montage is geladen.';return}
 const range=pauseWindow(review,part);
 video.pause();
 const trial=listening={entry:current,review,after,button,range,label:button.textContent,name:button.getAttribute('aria-label')};
 button.textContent='Stop';button.setAttribute('aria-label','Stop de luisterproef');
 status.textContent=after?'Luisterproef met kortere pauze.':'Luisterproef met de hele pauze.';
 trialSeek(range.start);
 try{await video.play()}catch(problem){
  if(listening===trial){cancelListen();status.textContent=problem.message;}
 }
}
async function listenToCaption(item,button){
 if(!current)return;
 if(listening?.button===button){cancelListen();return}
 const context=button.dataset.listenContext!==undefined;
 const range=context?contextPreview(Number(button.dataset.listenContext)):clipverseCaptions.auditionWindow(item,activeDraft().segments);
 const status=$('#previewStatus');
 cancelListen();
 if(context&&!range){syncContextPreviews();status.textContent='Controleer de bron en montage voordat je opnieuw luistert.';return}
 if(!range){status.textContent='Deze tekst valt buiten de montage. Verleng eerst het fragment.';return}
 if(video.readyState<1){status.textContent='Wacht tot de bronvideo is geladen.';return}
 if(mode!=='edit')setMode('edit',range.start);
 video.pause();
 seek(range.start);
 const trial=listening={entry:current,button,range,context,label:button.textContent,name:button.getAttribute('aria-label')};
 if(context){
  trial.url=video.currentSrc;
  // Keep the adjacent confirmation button clear of a second click.
  button.style.width=button.getBoundingClientRect().width+'px';
 }
 button.textContent='Stop';
 button.setAttribute('aria-label',context?'Stop luisteren met context':'Stop dit stukje');
 status.textContent=context?'Je hoort het woord met de omringende tekst. De tekst blijft ongewijzigd.':
  range.partial?'De zin loopt door tot buiten dit fragment.':'Je hoort dit stukje met een korte aanloop en afloop.';
 if(!srcInfo()?.audio)status.textContent='Bekijk dit stukje. Deze bron heeft geen geluid.';
 try{await video.play()}catch(problem){
  if(listening===trial){cancelListen();status.textContent=problem.message;}
 }
}
function checkListen(ended=false){
 if(!listening)return false;
 const {entry,range,review}=listening;
 if(entry!==current||mode!=='edit'){cancelListen();return true}
 if(listening.context&&(!listening.button.isConnected||!listening.button.closest('details')?.open||
    video.currentTime<range.start-.001||video.src!==listening.url||video.currentSrc!==listening.url||
    !savedRevision(currentClip()))){
  cancelListen();return true;
 }
 if(review&&!ended&&!video.seeking&&listening.after&&video.currentTime>=review.start){
  listening.after=false;trialSeek(review.end);return true;
 }
 if(!ended&&(video.seeking||video.currentTime<range.end-.0001))return true;
 cancelListen();
 if(review){$('#previewStatus').textContent='Luisterproef afgelopen.';return true}
 seek(range.focus);
 $('#previewStatus').textContent=range.partial?'De zin loopt door tot buiten dit fragment.':'Terug bij de gekozen tekst.';
 return true;
}
video.addEventListener('pause',()=>{if(video.paused&&!video.ended)cancelListen()});
video.addEventListener('timeupdate',()=>{if(!video.ended)checkListen()});
video.addEventListener('error',cancelListen);
for(const name of ['loadedmetadata','error','emptied'])video.addEventListener(name,()=>syncContextPreviews());
document.addEventListener('visibilitychange',()=>{if(document.hidden)cancelListen()});
function enforceSequence(ended=false){
 if(checkListen(ended))return;
 const doc=activeDraft(),t=video.currentTime;
 if(mode!=='edit'||!doc||video.seeking||(!ended&&video.paused))return;
 const segments=doc.segments,playing=segments[playingPart];
 if(playing&&t>=playing.start-.002&&t<playing.end-.0001&&!ended)return;
 if(playing&&(ended||t>=playing.end-.0001)){
  const next=segments[playingPart+1];
  if(!next){
   video.pause();
   if(t>playing.end+.001)video.currentTime=playing.end;
   return;
  }
  playingPart++;
  followWindow(playingPart);
  if(ended||Math.abs(playing.end-next.start)>.0001||t>=next.end)video.currentTime=next.start;
  if(ended)video.play().catch(problem=>{$('#previewStatus').textContent=problem.message;});
  return;
 }
 const current=cvCut.position(segments,t);
 if(current.inCut)playingPart=current.index;
 else if(current.index>=0&&!ended)seek(segments[current.index].start);
 else video.pause();
}
video.addEventListener('ended',()=>enforceSequence(true));
// Only one playback loop, even if pause and play land between two screen
// refreshes. Check cuts every tick but paint each output frame just once.
let playbackTick,lastPaint;
function captureFrame(){
 playbackTick=undefined;
 enforceSequence();
 if(video.paused)return;
 const doc=activeDraft();
 if(doc&&!video.seeking&&video.readyState>=2){
  const edit=mode==='edit'&&!listening;
  const frame=edit?captionFrameTime(elapsedAt(video.currentTime,doc.segments)/(doc.speed??1),doc.outputFps||60):video.currentTime;
  if(frame!==lastPaint){
   lastPaint=frame;
   if(mode==='edit')drawFrame();
   updatePosition();
  }
 }
 playbackTick=requestAnimationFrame(captureFrame);
}
for(const name of ['play','pause','ended','emptied','seeked','loadeddata','timeupdate']){
 rendered.addEventListener(name,()=>{if(player()===rendered)updatePosition();});
 video.addEventListener(name,()=>{
  if(name==='timeupdate'&&!video.paused&&!document.hidden)return;
  if(name==='play'||name==='pause'||name==='ended'||name==='emptied'){
   if(playbackTick!==undefined)cancelAnimationFrame(playbackTick);
   playbackTick=lastPaint=undefined;
   if(!video.paused)return captureFrame();
  }
  if(player()===video){updatePosition();drawFrame();}
 });
}
async function togglePlayback(){
 if(!current)return;
 const el=player();
 if(!el.paused){el.pause();return;}
 if(mode==='edit'){
  const parts=activeDraft().segments;
  const pos=cvCut.position(parts,video.currentTime);
  if(!pos.inCut)seek(parts[pos.index>=0&&video.currentTime<parts[pos.index].start?pos.index:0].start);
  else playingPart=pos.index;
 }
 try{await el.play();}catch(problem){$('#previewStatus').textContent=problem.message;}
}
$('#togglePlay').onclick=togglePlayback;
let frameSteps;
function cancelFrameSteps(){
 frameSteps?.controller.abort();
 frameSteps=null;
}
function sameStepView(job){
 return job&&frameSteps===job&&current===job.entry&&mode===job.mode&&activeDraft()===job.doc&&
  currentClip()?.id===job.entry.id&&
  job.el.paused&&job.el.src===job.src&&Math.abs(job.el.currentTime-job.base)<1e-6;
}
for(const el of [video,rendered]){
 for(const name of ['emptied','play','seeking'])el.addEventListener(name,()=>{
  if(frameSteps?.el===el&&(name!=='seeking'||!sameStepView(frameSteps)))cancelFrameSteps();
 });
}
window.addEventListener('hashchange',cancelFrameSteps);
$('#previewModes').addEventListener('click',cancelFrameSteps);
async function stepTimes(job,at){
 const cached=job.cache.find(row=>at>=row.from&&at<=row.through);
 if(cached)return cached.times;
 const result=await api(job.url+'&at='+at,{signal:job.controller.signal});
 job.cache.unshift(result);
 if(job.cache.length>3)job.cache.pop();
 return result.times;
}
async function adjacentFrame(job,at,direction){
 const parts=job.parts;
 const last=async part=>{
  if(!part)return at;
  const times=await stepTimes(job,Math.max(part.start,part.end-.000001));
  return Math.max(part.start,times.findLast(t=>t<part.end)??part.start);
 };
 const index=parts.findIndex(p=>p.start<=at&&at<p.end);
 if(index<0){
  const end=parts.findIndex(p=>Math.abs(p.end-at)<1e-6);
  if(end>=0)return direction>0?parts[end+1]?.start??at:last(parts[end]);
  // A manual scrub may be in excluded footage. Enter the closest kept
  // range in the requested direction, then follow montage order.
  const sorted=[...parts].sort((a,b)=>a.start-b.start);
  return direction>0?sorted.find(p=>p.start>at)?.start??at:last(sorted.findLast(p=>p.end<at));
 }
 const part=parts[index],times=await stepTimes(job,at);
 const frame=times.findLastIndex(time=>time<=at+.0000005);
 if(direction>0){
  const next=times[frame+1];
  return next<part.end?next:parts[index+1]?.start??at;
 }
 if(frame===0&&times[0]>part.start)return last({start:part.start,end:times[0]});
 if(times[frame]>part.start)return Math.max(part.start,times[frame-1]);
 return last(parts[index-1]);
}
async function drainFrameSteps(job){
 job.busy=true;
 try{
  let target=job.base;
  while(job.queue.length){
   target=await adjacentFrame(job,target,job.queue.shift());
   if(!sameStepView(job))return;
  }
  if(target===job.base)return;
  if(job.el===video){
   seek(target);
   if(mode==='edit'&&playingPart>=0&&selectedPart!==playingPart){
    selectedPart=playingPart;paintTimeline();
   }
  }else job.el.currentTime=target;
  job.base=job.el.currentTime;
 }catch(problem){
  if(sameStepView(job)){
   $('#previewStatus').textContent=problem.message;
   cancelFrameSteps();
  }
 }finally{job.busy=false}
}
function step(direction){
 if(!current)return;
 const el=player(),clip=currentClip();
 if(!clip||!Number.isFinite(el.duration)||!el.src)return;
 el.pause();cancelListen();
 if(!sameStepView(frameSteps)){
  cancelFrameSteps();
  const params=new URL(el.src).searchParams;
  const view=el===rendered?(mode==='proof'?'preview':'export'):params.get('browser')==='1'?'browser':'source';
  const query=new URLSearchParams({view});
  if(el===rendered){
   const asset=clip[view];
   if(!asset||params.get('v')!==String(asset.revision))return;
   query.set('v',asset.revision);query.set('artifact',asset.artifact??'');
  }
  const doc=activeDraft();
  frameSteps={entry:current,mode,doc,el,src:el.src,base:el.currentTime,controller:new AbortController(),
   url:'/api/clips/'+clip.id+'/frame-times?'+query,cache:[],queue:[],
   parts:mode==='edit'?cvCut.runs(doc.segments):[{start:0,end:el.duration}]};
 }
 frameSteps.queue.push(direction);
 if(!frameSteps.busy)return drainFrameSteps(frameSteps);
}
$('#stepBack').onclick=()=>step(-1);
$('#stepNext').onclick=()=>step(1);
$('#previewVolume').oninput=event=>{video.volume=rendered.volume=+event.target.value;};
$('#previewSpeed').onchange=event=>{rendered.playbackRate=+event.target.value;video.playbackRate=(activeDraft()?.speed??1)*rendered.playbackRate;};
$('#showSafe').onchange=()=>drawFrame();
$('#studioFullscreen').onclick=()=>($('#previewWell').requestFullscreen?.()??Promise.resolve()).catch(error);
window.addEventListener('online',()=>{for(const entry of drafts.values())if(entry.dirty&&!entry.conflict)void saveDraft(entry);});
window.addEventListener('hashchange',()=>{if(location.hash!=='#edit'){video.pause();rendered.pause();}});
for(const name of ['pointerdown','pointermove','pointerup','pointercancel','lostpointercapture']){
 canvas.addEventListener(name,event=>window.cvFrames?.pointer(event,mode==='edit'&&!!activeDraft()));
}
function sourcePosition(){
 const asset=mode==='export'?currentClip()?.export:mode==='proof'?currentClip()?.preview:null;
 if(asset)return sourceAt(rendered.currentTime*(asset.speed??1),asset.sourceSegments??activeDraft().segments);
 return video.readyState?video.currentTime:activeDraft()?.segments[0]?.start??0;
}
function followWindow(index){
 if(index<0||drag||windowEnd<=windowStart||$('#timelineZoom').value!=='context')return;
 const parts=activeDraft()?.segments;
 if(!parts?.[index]||index===selectedPart)return;
 const limits=cvCut.contextBounds(parts,selectedPart);
 if(parts[index].start>=limits.start&&parts[index].end<=limits.end)return;
 selectedPart=index;
 paintTimeline();
}
function showWindow(t){
 if(['context','full'].includes($('#timelineZoom').value))return;
 if(t<windowStart||t>=windowEnd){windowStart=Math.max(0,t-(+$('#timelineZoom').value)/4);paintTimeline();}
}
const pct=t=>100*(t-windowStart)/(windowEnd-windowStart);
const fullSourceOption=new Option('Volledige bron','full');
$('#timelineZoom').add(fullSourceOption,1);
function paintTimeline(){
 const doc=activeDraft(),duration=srcInfo().duration,clip=currentClip();
 const zoom=$('#timelineZoom').value,context=zoom==='context',pan=$('#timelinePan');
 if(context){
  // Keep the ruler stable while a trim handle is being dragged.
  const parts=drag?.before?.segments??doc.segments;
  const limits=cvCut.contextBounds(parts,selectedPart);
  windowStart=Math.max(0,limits.start-30);
  windowEnd=Math.min(duration,limits.end+30);
 }else if(zoom==='full'){
  windowStart=0;windowEnd=duration;
 }else{
  const width=Math.min(+zoom,duration);
  windowStart=clamp(windowStart,0,Math.max(0,duration-width));
  windowEnd=Math.min(duration,windowStart+width);
 }
 const span=windowEnd-windowStart;
 const text=t=>t.toFixed(2)+' s';
 const retained=source(clip?.sourceId)?.retained;
 $('#sourceBounds').textContent='Bron '+text(windowStart)+' – '+text(windowEnd)+' · Montage '+text(durationOf(doc)/(doc.speed??1))+
  (retained?' · '+(zoom==='full'?'Bewaard uit het origineel vanaf '+text(retained.start):'Kies ‘Hele bronstuk’ voor meer tijd.'):'');
 $('#panLabel').textContent=context?'Afspeelpositie in dit venster':'Venster verplaatsen over de volledige bron';
 pan.closest('label').hidden=zoom==='full';
 pan.min=context?windowStart:0;pan.max=context?windowEnd:Math.max(0,duration-span);
 pan.step=context?'0.001':'0.1';pan.value=context?sourcePosition():windowStart;
 const part=doc.segments[selectedPart]??doc.segments[selectedPart=0];
 window.cvWorkbench?.segments?.(doc,selectedPart);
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
 update('#subtitleTrack',doc.captions.map((c,i)=>c.end<=windowStart||c.start>=windowEnd?'':'<button style="'+bar(c.start,c.end)+'" title="'+esc(c.text)+'" data-cue-index="'+i+'" data-seek="'+c.start+'">'+esc(c.text||'Zin '+(i+1))+'</button>').join(''));
 update('#markerTrack',clip.peak>=windowStart&&clip.peak<=windowEnd?'<button style="left:'+pct(clip.peak)+'%" data-seek="'+clip.peak+'">◆ Highlight</button>':'');
 window.cvLayers?.timeline(doc,windowStart,windowEnd);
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
 const other=durationOf(doc)-(part.end-part.start);
 const available=(current.editLimit??cvCut.editLimit())*Math.min(1,doc.speed??1)-other;
 const minimum=Math.min(.05,part.end-part.start);
 const {left,right}=cvCut.adjacent(doc.segments,i,limit);
 if(edge==='start')return clamp(time,Math.max(left,part.end-available),part.end-minimum);
 return clamp(time,part.start+minimum,Math.min(right,part.start+available));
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
  const value=event.target.valueAsNumber,part=selectedPart,before=activeDraft();
  if(!Number.isFinite(value)){
   event.target.value=+before.segments[part][edge].toFixed(3);
   return;
  }
  const next=edgeValue(before,part,edge,Math.round(value*1000)/1000);
  editDoc(doc=>{doc.segments[part][edge]=next;});
  // A locked track or declined reset keeps the original edit. Reflect the
  // committed value in the focused input and never seek to a rejected trim.
  const actual=activeDraft().segments[part][edge];
  event.target.value=+actual.toFixed(3);
  if(actual!==next)return;
  seek(actual);showWindow(actual);
 };
}
function splitEdit(){
 const doc=activeDraft();if(!doc||doc.segments.length>=24)return;
 const at=Math.round(sourcePosition()*1000)/1000;
 const index=doc.segments.findIndex(p=>at-p.start>=.05&&p.end-at>=.05);
 if(index<0){
  if(mode==='proof'||mode==='export')$('#previewStatus').textContent='Kies een moment binnen een huidig segment, minstens 0,05 s van de rand.';
  return;
 }
 const previousPart=selectedPart;
 selectedPart=index+1;
 editDoc(next=>{const {start,end}=next.segments[index];next.segments.splice(index,1,{start,end:at},{start:at,end});});
 if(activeDraft()===doc){selectedPart=previousPart;paintTimeline();}
}
function removeEdit(){
 const doc=activeDraft();if(!doc||doc.segments.length<2)return;
 const index=selectedPart;selectedPart=Math.min(index,doc.segments.length-2);
 editDoc(next=>next.segments.splice(index,1));
 if(activeDraft()===doc){selectedPart=index;paintTimeline();}
}
$('#undoEdit').onclick=()=>restoreHistory('undo');
$('#redoEdit').onclick=()=>restoreHistory('redo');
$('#splitEdit').onclick=splitEdit;
$('#removeEdit').onclick=removeEdit;
document.addEventListener('keydown',event=>{
 if(location.hash!=='#edit'||!current||event.target.closest('dialog,input,textarea,select,[contenteditable],#nameGlossary,#nameReview,[data-add-name]')||event.defaultPrevented)return;
 const key=event.key.toLowerCase(),modifier=event.ctrlKey||event.metaKey;
 const action=modifier&&key==='z'?()=>restoreHistory(event.shiftKey?'redo':'undo'):
 modifier&&key==='y'?()=>restoreHistory('redo'):modifier?null:
 key===' '&&!event.target.closest('button,summary,a[href]')?togglePlayback:key==='arrowleft'?()=>step(-1):key==='arrowright'?()=>step(1):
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
 return {studio:browserSelection,library:selected,trash:trashSelection}[key];
}
function idsFor(key){
 const clips=key==='studio'?browserClips():key==='library'?filtered(state.clips,'#clipFilters',true):state.trash||[];
 return clips.map(c=>c.id);
}
function refreshBrowser(){
 if(!state)return;
 const ids=new Set(state.clips.map(c=>c.id)),trash=state.trash||[];
 for(const selection of [browserSelection,selected])for(const id of selection)if(!ids.has(id))selection.delete(id);
 for(const id of trashSelection)if(!trash.some(c=>c.id===id))trashSelection.delete(id);
 const browser=browserClips();
 update('#studioList',selectionTools('studio',browser.map(c=>c.id),browserSelection)+browser.map(c=>clipRow(c,'studio')).join('')+(browser.length?'':'<p>Geen clips gevonden.</p>'));
 update('#trashList',selectionTools('trash',idsFor('trash'),trashSelection,true)+trash.map(c=>'<div class="trashRow"><label class="inline"><input type="checkbox" data-collection="trash" value="'+c.id+'" '+(trashSelection.has(c.id)?'checked':'')+'> '+esc(c.title)+(c.breakReason?' · '+esc(c.breakReason):'')+'</label><button data-restore="'+c.id+'">Herstellen</button><button data-purge="'+c.id+'">Definitief verwijderen</button></div>').join('')+(trash.length?'':'<p>De prullenbak is leeg.</p>'));
 const clip=currentClip();
 $('#studioPublish').hidden=!clip||!exported(clip);
 if(current&&!clip){
  video.pause();rendered.pause();waveRequest?.controller.abort();waveRequest=null;current=null;$('#shortFromDraft').hidden=true;$('#studioSettings').disabled=true;$('#studioTitle').textContent='Kies een clip om te beginnen';
  nameRequest=nameEvidence=undefined;paintNameChecks();
  delete video.dataset.loadId;video.removeAttribute('src');video.load();rendered.removeAttribute('src');rendered.load();ctx.clearRect(0,0,540,960);
  for(const id of ['rulerTrack','filmTrack','segmentTrack','subtitleTrack','markerTrack'])update('#'+id,'');
  $('#sourceBounds').textContent='';$('#captionList').replaceChildren();gapJump.hidden=true;$('#waveTrack').getContext('2d').clearRect(0,0,960,44);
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
    const latest=asset?.revision===revision&&current.revision===revision&&savedRevision(clip);
    current.message=job.status==='done'?(latest?(kind==='preview'?'Controlepreview gereed':'Export gereed · Download je MP4'):'Montage gewijzigd · exporteer de nieuwe versie'):(job.error||'Render geannuleerd');
    if(job.status==='done'&&latest&&location.hash==='#edit')setMode(target);
   }
  }
 }
 $('#forceProxy').disabled=!clip;
 $('#previewModes [data-mode=export]').disabled=!clip?.export;
 if(clip?.export&&mode==='export'&&rendered.getAttribute('src')!==clipUrl(clip,'last-export')+'?v='+clip.export.revision)setMode('export');
 status();
}
$('#studioSearch').oninput=refreshBrowser;
$('#studioFilter').oninput=refreshBrowser;
$('#studioPlatform').oninput=refreshBrowser;
$('#clipFilters').addEventListener('input',refreshBrowser);
document.addEventListener('change',event=>{
 const key=event.target.dataset.collection;
 if(key){
  const selection=selectionFor(key);
  if(event.target.checked)selection.add(event.target.value);else selection.delete(event.target.value);
  refreshBrowser();
 }else if(event.target.dataset.select)refreshBrowser();
});
function downloadClips(ids){
 window.clipLibrary.download(ids);
}
async function trashClips(ids){
 for(const id of ids){
  const draft=drafts.get(id);
  if(draft&&(draft.dirty||draft.pending)&&!await saveDraft(draft))throw Error('Sla het open concept op voordat je deze clip naar de prullenbak verplaatst.');
 }
 await post('/api/clips/trash',{ids});
}
const refreshingCalls=new Set();
document.addEventListener('click',async event=>{
 const button=event.target.closest('button');
 if(!button||!state)return;
 const data=button.dataset;
 if(data.projectClips){
  window.clipLibrary.open({sourceId:data.projectClips});return;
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
 if(data.storyCopy&&refreshingCalls.has(data.storyCopy))return;
 if(data.storyCopy)action=async()=>{
  const entry=drafts.get(data.storyCopy);
  if(entry&&(entry.dirty||entry.pending))throw Error('Sla de wijzigingen eerst op en open de clip opnieuw.');
  const url='/api/clips/'+data.storyCopy+'/story-copy',revision=Number(data.revision);
  if(!data.refreshCall){
   await post(url,{revision,...(data.splitScreen?{splitScreen:true}:{})});
   location.hash='queue';
   return;
  }
  const clip=state.clips.find(c=>c.id===data.storyCopy),origin=location.hash;
  if(!clip||clip.revision!==revision||!window.cvCollection.canRefreshCall(clip,source(clip.sourceId)))
   throw Error('De clip is gewijzigd of al in behandeling. Controleer Mijn clips.');
  const status=button.closest('[data-clip]')?.querySelector('[data-copy-status]');
  refreshingCalls.add(clip.id);
  if(status)status.textContent='Kopie aanvragen… Het origineel blijft bewaard.';
  try{
   const result=await post(url,{revision,refreshCall:true});
   if(!result?.id||!result.jobId)throw Error('Controleer de wachtrij voordat je opnieuw een kopie aanvraagt.');
   if(status)status.textContent='Kopie aangevraagd. Het origineel blijft bewaard.';
   if(location.hash===origin)queueView.openTask({id:result.jobId,type:'export'});
  }catch(problem){
   if(status)status.textContent='Aanvraag niet bevestigd. Het origineel blijft bewaard.';
   throw problem;
  }finally{refreshingCalls.delete(data.storyCopy);}
 };
 if(data.recut)action=async()=>{
  const entry=drafts.get(data.recut);
  if(entry&&(entry.dirty||entry.pending)&&!await saveDraft(entry))throw Error('Sla de montage eerst op.');
  await post('/api/clips/'+data.recut+'/recut',{});
  location.hash='queue';
 };
 if(data.youtubeCopy)return youtubeCopy(data.youtubeCopy,Number(data.revision));
 if(data.duplicate){
  const origin=location.hash;
  button.disabled=true;
  try{
   const entry=drafts.get(data.duplicate);
   if(entry&&(entry.dirty||entry.pending)&&!await saveDraft(entry))throw Error('Sla het concept eerst op.');
   const copy=await post('/api/clips/'+data.duplicate+'/duplicate',{});
   await refresh();
   if(location.hash!==origin)return;
   if(!state.clips.some(c=>c.id===copy.id))throw Error('De kopie is gemaakt. Ververs Mijn clips om de kopie te openen.');
   studioOpen(copy.id);
  }catch(problem){error(problem);}finally{button.disabled=false;}
  return;
 }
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

