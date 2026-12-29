// One history for autosaves, named versions, undo and individual layer resets.
(()=>{
'use strict';
// Share the editable property map with the server and automatic presets.
const groups={
 title:['hook','hookEnabled','hookAccent','titleMode','titleDecision','titleFont','titleOutline','titleColor','titleAccentColor',
  'titleX','titleY','titleStart','titleEnd','titleManualPosition','titleManualBreak','titleEmojiScale','titleEmojiX','titleEmojiY',
  'titleStyle','titleTint','titleScale','titlePlacement','titlePoster'],
 captions:['captions','checkedSpeech','captionStyle','captionFlow','captionFit','captionCheckText','captionProfile','wordsPerGroup','accent','color','captionSize','captionOutline','captionBottom','captionX',
  'captionFont','reducedMotion','emphasis','hideCaptions','eraseSubtitles','eraseY','eraseH'],
 camera:['cropX','cropY','zoom','camera','tracking','stageTrack'],
 gameplay:['gameFocus','gameY','gameZoom','fitInset'],
 layout:['layout','blur','wideBackdrop','gameTop','trimFooter','preset','safeZone','safeInset'],
 timeline:['start','end','speed','segments'],
 audio:['normalizeAudio','denoise','sourceAudio'],
 inserts:['cutawayExtra','hideCutaway','cutawayStart','cutawayLimit','hideGroupShot','editorial','dialogueOptions'],
 output:['outputRatio','outputSize','outputFps','bitrate','contrast','saturation','brightness'],
 review:['review']
};
const owners=new Map(Object.entries(groups).flatMap(([group,keys])=>keys.map(key=>[key,group])));
// A non-portrait export replaces the whole frame with a fit. Custom layers
// can also be active on a fit layout, including a hand-positioned facecam.
function framed(doc){return doc.layout!=='fit'||doc.frameLayers?.layout==='fit'}
function switchesFrame(before,next){
 return framed(before)&&((before.outputRatio??'9:16')==='9:16')!==((next.outputRatio??'9:16')==='9:16');
}
function isProtected(doc,key){
 const locks=doc?.locks;
 if(!locks)return false;
 if(key==='outputRatio'&&framed(doc)&&(locks.layout||locks.camera||locks.gameplay))return true;
 if(key==='layers')return !!(locks.inserts||locks.audio);
 if(['layout','frameLayers','gameTop'].includes(key))return !!(locks.layout||locks.camera||locks.gameplay);
 if(key==='preset'&&(locks.title||locks.captions))return true;
 return owners.has(key)&&locks[owners.get(key)]===true;
}
// Automatic paths live on the source record. A draft only needs to carry
// the manual points, so compare its clock against the saved record as well.
function trackRestriction(before,next,source=before,clockChanged=false){
 if(before?.locks&&next?.locks&&switchesFrame(before,next)){
  const protectedPart=['camera','gameplay','layout'].find(part=>before.locks[part]&&next.locks[part]);
  if(protectedPart)return 'Dit formaat wijzigt de beschermde '+(protectedPart==='layout'?'beeldindeling':protectedPart)+'. Ontgrendel dit onderdeel eerst bij Versies.';
 }
 if(!before?.locks?.camera||!next?.locks?.camera||!(before.stageTrack||source?.tracking))return;
 const parts=doc=>doc.segments??[{start:doc.start,end:doc.end}];
 const a=parts(before),b=parts(next);
 if(clockChanged||(before.speed??1)!==(next.speed??1)||a.length!==b.length||
    a.some((p,i)=>p.start!==b[i].start||p.end!==b[i].end)||
    before.stageTrack&&(next.layout!=='track'||next.stageTrack===null))
  return 'Deze wijziging wist de beschermde volgpunten. Ontgrendel eerst de camera bij Versies.';
}
const elements={all:'Hele montage',title:'Titel',captions:'Ondertiteling',camera:'Camera',gameplay:'Gameplay',
 layout:'Beeldindeling',timeline:'Tijdlijn',audio:'Geluid',inserts:'Tussenbeelden en effecten',output:'Uitvoer',review:'Beoordeling'};
if(typeof module==='object'){module.exports={groups,elements,isProtected,trackRestriction,switchesFrame};return}
const editor=window.cvEditor,history=window.cvVersionEditor;
const kinds={automatic:'Eerste automatische montage',original:'Eerste montage',legacy:'Oudste beschikbare montage',
 autosave:'Automatisch bewaard',restore:'Hersteld',recover:'Lokaal concept hersteld',regenerate:'Opnieuw gemaakt',
 undo:'Ongedaan gemaakt',redo:'Opnieuw toegepast',lock:'Bescherming gewijzigd'};
const button=document.createElement('button');
button.type='button';button.id='openVersions';button.textContent='Versies';
button.setAttribute('aria-haspopup','dialog');
document.getElementById('redoEdit').after(button);
const dialog=document.createElement('dialog');
dialog.id='versionPanel';dialog.setAttribute('aria-labelledby','versionTitle');
dialog.innerHTML=`
 <header><h2 id="versionTitle">Versies vergelijken</h2><button type="button" id="versionClose" autofocus>Sluiten</button></header>
 <div class="versionBody">
  <div class="versionControls">
   <label>Eerdere versie<select id="versionChoice"></select></label>
   <button id="versionOlder" hidden>Oudere versies laden</button>
   <label>Wat wil je terugzetten?<select id="versionPart"></select></label>
   <div class="versionTools">
    <button id="versionLock" hidden></button><button id="versionRegenerate" hidden></button>
   </div>
   <p id="versionLocks"></p>
   <button id="versionRestore" class="primary" disabled>Versie herstellen</button>
   <p>Herstellen maakt een nieuwe versie. Je bron en eerdere MP4 blijven bewaard.</p>
   <form id="versionNameForm">
    <label>Naam voor je huidige versie<input id="versionName" type="text" maxlength="60" required placeholder="Bijvoorbeeld Eerste ruwe montage"></label>
    <button type="submit">Naam bewaren</button>
   </form>
  </div>
  <div class="versionCompare">
   <div class="versionPair">
    <figure><figcaption id="versionThen"></figcaption><canvas width="540" height="960" id="versionBefore" aria-label="Voorbeeld van eerdere versie"></canvas><small id="versionOldSummary"></small></figure>
    <figure><figcaption id="versionNow"></figcaption><canvas width="540" height="960" id="versionAfter" aria-label="Voorbeeld van huidige versie"></canvas><small id="versionNewSummary"></small></figure>
   </div>
   <label>Zelfde bronmoment · <output id="versionTime" for="versionSeek"></output><input id="versionSeek" type="range" min="0" max="1" step=".01"></label>
   <p id="versionFrameNote">Je vergelijkt één beeld zonder geluid. Controleer beweging, geluid en definitieve kadrering met Rendercontrole.</p>
  </div>
 </div>
 <p id="versionMessage" role="status" aria-live="polite"></p>`;
document.body.append(dialog);
const by=id=>dialog.querySelector('#version'+id);
const choice=by('Choice'),part=by('Part'),name=by('Name'),seek=by('Seek'),message=by('Message');
for(const [key,label] of Object.entries(elements))part.add(new Option(label,key));
let entry,page,preview,returnFocus,serial=0;
const url=()=>'/api/clips/'+entry.id+'/versions';
const active=()=>dialog.open&&entry===history.entry();
const locked=()=>Boolean(entry?.doc?.locks?.[part.value]);
const canRestore=()=>preview&&!preview.restriction&&!locked()&&Number(choice.value)!==entry.revision;
function status(current){
 button.disabled=!current||!!current.conflict;
 button.title=current?.conflict?'Kies eerst je concept':'Vergelijken, beschermen en herstellen';
 if(dialog.open&&entry!==current)dialog.close();
}
window.cvVersions={status,isProtected,trackRestriction};
status(history.entry());
function busy(value){
 // Disabling a focused control moves focus to the document in WebView2.
 // Keep it across chained loads, but respect Tab to Close and Escape.
 if(value&&dialog.contains(document.activeElement)&&document.activeElement!==by('Close'))
  returnFocus=document.activeElement;
 dialog.setAttribute('aria-busy',String(value));
 for(const field of dialog.querySelectorAll('button:not(#versionClose),select,input'))field.disabled=value;
 if(!value){
  by('Restore').disabled=!canRestore();
  if(returnFocus&&active()&&document.activeElement===document.body){
   const target=returnFocus.disabled||returnFocus.hidden?part:returnFocus;
   target.focus({preventScroll:true});
  }
  returnFocus=null;
 }
}
function controls(){
 const key=part.value,lock=by('Lock'),regenerate=by('Regenerate');
 lock.hidden=key==='all'||key==='review';
 lock.textContent=locked()?'Ontgrendelen':'Beschermen';
 lock.setAttribute('aria-pressed',String(locked()));
 lock.title='Bescherm tegen automatische aanpassingen. Handmatig bewerken blijft mogelijk.';
 regenerate.hidden=!['title','captions'].includes(key);
 regenerate.textContent=key==='title'?'Titeladvies bekijken':'Ondertiteling vernieuwen';
 regenerate.disabled=locked();
 const names=Object.keys(elements).filter(k=>entry.doc.locks?.[k]).map(k=>elements[k]);
 by('Locks').textContent=key==='review'?'Alleen jouw keuze bij Review verandert. De beelden en het geluid blijven gelijk.':names.length?'Beschermd tegen automatisch aanpassen · '+names.join(', '):
  'Kies een onderdeel om het te beschermen tegen automatisch aanpassen.';
 by('Restore').textContent=key==='all'?'Hele versie herstellen':'Alleen '+elements[key].toLowerCase()+' herstellen';
}
function describe(item){
 const date=new Date(item.created);
 const when=Number.isFinite(date.getTime())?date.toLocaleString('nl-NL',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',second:'2-digit'}):'';
 const title=item.label||kinds[item.reason]||'Montage';
 return 'v'+item.revision+' · '+title+(when?' · '+when:'');
}
function choices(keep){
 const rows=[page.baseline,...page.versions.filter(row=>row.revision!==page.baseline.revision&&row.revision!==page.revision)];
 choice.replaceChildren(...rows.map(row=>new Option(describe(row),String(row.revision))));
 if(rows.some(row=>row.revision===keep))choice.value=String(keep);
 by('Older').hidden=!page.next;
 name.value=page.versions.find(row=>row.revision===page.revision)?.label||'';
}
function summary(doc){
 if(part.value==='review')return 'Review · '+({approved:'Goedgekeurd',rejected:'Afgewezen'}[doc.review]||'Nog beoordelen');
 const seconds=doc.segments.reduce((sum,p)=>sum+p.end-p.start,0)/(doc.speed||1);
 const title=doc.hookEnabled&&doc.hook?'“'+doc.hook+'”':'Zonder titel';
 return seconds.toFixed(2).replace('.',',')+' s · '+doc.captions.length+(doc.captions.length===1?' tekstregel':' tekstregels')+' · '+title;
}
function frame(){
 if(!active()||!preview)return;
 const {video,canvas}=editor,at=video.currentTime;
 const then=by('Before'),now=by('After');
 const inRange=doc=>doc.segments.some(segment=>at>=segment.start&&at<segment.end);
 const old=history.snapshot(preview.doc),live=entry.doc;
 by('Time').value=at.toFixed(2).replace('.',',')+' s';
 seek.value=at;
 const ready=video.readyState>=2&&video.videoWidth>0;
 const copy=(target,visible)=>{
  const ctx=target.getContext('2d');
  ctx.clearRect(0,0,target.width,target.height);
  if(visible&&ready){
   const scale=Math.min(target.width/canvas.width,target.height/canvas.height);
   const width=canvas.width*scale,height=canvas.height*scale;
   ctx.drawImage(canvas,(target.width-width)/2,(target.height-height)/2,width,height);
  }
  else{
   ctx.fillStyle='#cec8de';ctx.font='26px Arial';ctx.textAlign='center';
   ctx.fillText(!ready?'Bronbeeld niet beschikbaar':'Buiten deze montage',270,480);
  }
 };
 // The same renderer and decoded source frame feed both views. Never replace
 // the active draft or start an export just to compare a version.
 try{
  if(ready&&inRange(old)){
   const clip=editor.currentClip();
   editor.drawFrame(old,{...preview.doc,groupScene:clip.groupScene,hostCamera:clip.hostCamera,cutaway:clip.cutaway,dialoguePlan:clip.dialoguePlan});
  }
  copy(then,inRange(old));
 }finally{
  if(ready)editor.drawFrame();
  copy(now,inRange(live));
 }
}
async function compare(){
 const id=++serial;
 preview=null;busy(true);
 message.textContent='Versie laden…';
 try{
  const candidate=await api(url()+'/'+choice.value+'?element='+part.value);
  if(!active()||id!==serial)return;
  if(candidate.base!==entry.revision)throw Error('De montage is elders gewijzigd. Open de clip opnieuw.');
  preview=candidate;
  const old=history.snapshot(preview.doc),live=entry.doc;
  by('Then').textContent=part.value==='all'?'Versie '+preview.revision:'Met '+elements[part.value].toLowerCase()+' uit v'+preview.revision;
  by('Now').textContent='Huidig · v'+entry.revision;
  by('OldSummary').textContent=summary(old);by('NewSummary').textContent=summary(live);
  // The slider uses source time, independent of either montage's playback order.
  const segments=[...old.segments,...live.segments];
  seek.min=Math.min(...segments.map(p=>p.start));
  seek.max=Math.max(...segments.map(p=>p.end));
  frame();
  message.textContent=preview.restriction??(locked()?'Ontgrendel dit onderdeel om het terug te zetten.':
   preview.revision===entry.revision?'Dit is je eerste versie. Nieuwe wijzigingen worden automatisch bewaard.':
   page.baseline.reason==='legacy'&&preview.revision===page.baseline.revision?'Eerdere wijzigingen uit de oude editor zijn niet beschikbaar.':'');
 }catch(problem){
  if(active()&&id===serial){
   preview=null;message.textContent=problem.message;
   for(const target of [by('Before'),by('After')])target.getContext('2d').clearRect(0,0,540,960);
  }
 }finally{if(active()&&id===serial){busy(false);controls()}}
}
async function perform(action){
 const id=++serial;
 busy(true);
 try{
  const result=await action();
  if(!active()||id!==serial)return;
  const keep=Number(choice.value);
  page=result??await api(url());
  if(!active()||id!==serial)return;
  if(page.revision!==entry.revision)throw Error('De montage is elders gewijzigd. Open de clip opnieuw.');
  choices(keep);await compare();
 }catch(problem){
  if(active()&&id===serial){
   message.textContent=problem.message;preview=null;busy(false);
   if(!page)for(const field of dialog.querySelectorAll('button:not(#versionClose),select,input'))field.disabled=true;
  }
 }
}
button.onclick=()=>{
 entry=history.entry();if(!entry||entry.conflict)return;
 page=preview=null;choice.replaceChildren();part.value='all';name.value='';
 for(const key of ['OldSummary','NewSummary','Then','Now','Locks'])by(key).textContent='';
 for(const target of [by('Before'),by('After')])target.getContext('2d').clearRect(0,0,540,960);
 history.showFrame();dialog.showModal();message.textContent='Versies ophalen…';
 void perform(async()=>{if(!await editor.saveDraft())throw Error(entry.message)});
};
choice.onchange=part.onchange=compare;
by('Older').onclick=()=>perform(async()=>{
 const older=await api(url()+'?before='+page.next);
 return {...older,versions:[...page.versions,...older.versions]};
});
by('NameForm').onsubmit=event=>{
 event.preventDefault();
 void perform(()=>post(url(),{revision:entry.revision,label:name.value.trim()}));
};
by('Lock').onclick=()=>perform(async()=>{
 if(!await history.lock(part.value,!locked()))throw Error(entry.message);
});
by('Regenerate').onclick=()=>{
 if(locked())return;
 dialog.close();
 history.regenerate(part.value);
};
by('Restore').onclick=async()=>{
 if(!active()||!canRestore())return;
 if(part.value==='all'&&!confirm('Hele versie '+preview.revision+' herstellen, inclusief de bescherming van onderdelen? Je huidige montage blijft bewaard.'))return;
 busy(true);
 if(await history.restore(preview,part.value,entry,preview.base))dialog.close();
 else{message.textContent=entry.message||'Open de versies opnieuw.';busy(false);controls()}
};
seek.oninput=()=>{editor.video.currentTime=+seek.value};
for(const event of ['seeked','loadeddata'])editor.video.addEventListener(event,frame);
window.addEventListener('cv-layer-frame',frame);
by('Close').onclick=()=>dialog.close();
dialog.addEventListener('keydown',event=>event.stopPropagation());
dialog.addEventListener('close',()=>{serial++;preview=returnFocus=null});
})();
