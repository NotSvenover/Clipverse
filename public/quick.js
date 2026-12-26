async function freshState(){
 if(refreshing)await refreshing;
 await refresh();
}
function directButtons(id,range=false){
 const draft=state.clips.find(c=>c.directDraft&&c.sourceId===id);
 const long=source(id)?.media.duration>180;
 const button=(label,version=false)=>'<button type="button" data-direct="'+esc(id)+'" data-new="'+version+'">'+label+'</button>';
 const resume=draft?button('Verder bewerken'):'';
 const automatic='<button type="button" class="primary" data-short-source="'+esc(id)+'">Maak een Short</button>';
 if(long&&range)return automatic+resume+'<label>Van (s)<input id="rangeFrom" type="number" value="0" min="0" step="any"></label><label>Tot (s)<input id="rangeTo" type="number" value="180" step="any"></label>'+button('Bereik bewerken (max. 180 s)',true);
 return automatic+resume+button(draft?'Nieuwe versie':long?'Bereik kiezen':'Bewerken',!!draft);
}
async function quickOpen(id,newVersion=false,range=null){
 const item=source(id);
 if(!item)throw Error('Bron niet gevonden. Open Bibliotheek opnieuw.');
 const draft=state.clips.find(c=>c.directDraft&&c.sourceId===id);
 if(!range&&((draft&&!newVersion)||item.media.duration>180)){
  location.hash='create';showSource(id);return;
 }
 const result=await post('/api/sources/'+id+'/draft',{newVersion,...range});
 await freshState();
 if(!state.clips.some(c=>c.id===result.id))throw Error('Concept niet beschikbaar. Open het project in Bibliotheek.');
 studioOpen(result.id);
}
document.addEventListener('click',async event=>{
 const button=event.target.closest('[data-direct]');
 if(!button)return;
 button.disabled=true;
 try{
  const id=button.dataset.direct;
  const draft=state.clips.find(c=>c.directDraft&&c.sourceId===id);
  if(draft&&button.dataset.new==='false')return studioOpen(draft.id);
  const range=button.closest('#directActions')&&$('#rangeFrom')?{start:$('#rangeFrom').valueAsNumber,end:$('#rangeTo').valueAsNumber}:null;
  await quickOpen(id,button.dataset.new==='true',range);
 }catch(e){if(button.closest('#directActions'))$('#originError').textContent=e.message;else error(e)}
 finally{button.disabled=false}
});
function playSource(player,item,status){
 const original='/api/sources/'+item.id+'/video';
 const generation=player.dataset.loadId=crypto.randomUUID();
 player.onerror=null;player.pause();player.removeAttribute('src');player.load();
 let tried=false,canRetry=false;
 async function proxy(verify=false,forceTranscode=false){
  if(generation!==player.dataset.loadId)return;
  if(tried&&!forceTranscode){status.textContent='Deze video kan niet worden afgespeeld. Kies een eigen MP4.';return}
  tried=true;canRetry=false;status.textContent=verify===true?'Videobeeld controleren…':'Afspeelkopie maken…';
  try{
   const copy=await post('/api/sources/'+item.id+'/browser-copy',{onlyIfNeeded:verify===true,forceTranscode});
   if(generation===player.dataset.loadId){
    if(copy.media)Object.assign(item.media,copy.media);
    canRetry=copy.canRetry===true&&!forceTranscode;
    if(copy.original)tried=false;
    player.src=copy.url;status.textContent=copy.original?'':copy.multiAudio?'Afspeelkopie gereed. Je hoort het eerste audiospoor.':'Afspeelkopie gereed.';
   }
  }catch(e){if(generation===player.dataset.loadId)status.textContent=e.message}
 }
 player.onerror=()=>{if(player.error)void proxy(false,canRetry)};
 if(item.media.needsProxy)void proxy();
 else if(item.media.streams?.version!==2)void proxy(true);
 else player.src=original;
 return proxy;
}
function recoverLink(url,reason,prepareOnly=false){
 const message=/private|sign in|login|cookies|inloggen/i.test(reason)?'Dit platform vereist toegang of aanmelding.':
  /unavailable|not available|ERROR:|failed|timeout/i.test(reason)?'De video is niet openbaar beschikbaar of het platform reageert niet.':reason;
 $('#recognized').textContent=message.startsWith('YouTube vraagt om verificatie')?message:message+' Gebruik een eigen bestand als downloaden niet beschikbaar is.';
 const box=$('#recovery');box.hidden=false;
 box.querySelector('a').href=url;
 box.querySelector('button').onclick=()=>{
  $('#url').value=url;$('#url').dispatchEvent(new Event('input'));$('#linkForm').requestSubmit($(prepareOnly?'#prepareLink':'#generate'));
 };
 box.lastElementChild.onclick=()=>$('#import input[type=file]').click();
}
$('#pasteLink').onclick=async()=>{
 const input=$('#url');input.focus();
 const version=inputVersion;try{const value=await navigator.clipboard.readText();if(version!==inputVersion)return;input.value=value;input.dispatchEvent(new Event('input'))}
 catch{$('#recognized').textContent='Plak de link in het veld met Ctrl+V of houd het veld ingedrukt.'}
};
const quickFile=$('#import input[type=file]');
quickFile.onchange=()=>{if(quickFile.files.length)$('#import').requestSubmit($('#import button'))};
$('#quickImport').ondragover=e=>e.preventDefault();
$('#quickImport').ondrop=e=>{
 e.preventDefault();
 if(e.dataTransfer.files.length>1)return error(Error('Sleep één video tegelijk naar dit veld.'));
 if(e.dataTransfer.files.length){quickFile.files=e.dataTransfer.files;quickFile.onchange()}
 else {$('#url').value=e.dataTransfer.getData('text/plain');$('#url').dispatchEvent(new Event('input'))}
};

function offerPreview(match){
 const box=$('#platformPreview');
 box.replaceChildren();
 const link=new URL(match.originalUrl||match.url);
 const id=link.searchParams.get('v')||link.pathname.split('/').pop();
 const embed=match.platform==='YouTube'&&/^[\w-]{11}$/.test(id)?'https://www.youtube-nocookie.com/embed/'+id:
  match.platform==='TikTok'&&/^\d{10,25}$/.test(id)?'https://www.tiktok.com/player/v1/'+id:null;
 if(!embed)return;
 const toggle=document.createElement('button');
 toggle.type='button';toggle.textContent='Platformvoorbeeld bekijken';
 toggle.onclick=()=>{
  const frame=document.createElement('iframe');
  frame.title='Platformvoorbeeld van '+match.platform;
  frame.src=embed;frame.referrerPolicy='strict-origin-when-cross-origin';
  box.replaceChildren('Platformvoorbeeld · Bewerken vereist een lokale kopie.',frame);
 };
 box.append(toggle);
}

// Keep the source and older edits intact. All cuts use source timestamps.
(()=>{
 const box=document.createElement('dialog');
 box.id='shortWizard';
 box.innerHTML=`<form class="grid" style="grid-template-columns:1fr">
 <small>CLAUGH &nbsp; / &nbsp; 9:16</small><h2>Maak een Short</h2>
 <p data-about></p><label>Doel<select name="platform"><option value="">Beide platforms</option><option value="tiktok">TikTok</option><option value="youtube">YouTube Shorts</option></select></label>
 <div data-auto>
 <label>Hoeveel clips?<select name="count"><option value="auto" selected>Automatisch</option><option value="1">De beste clip</option><option value="3">Tot 3 clips</option><option value="5">Tot 5 clips</option></select></label>
 <label>Selectie<select name="humorOnly"><option value="mixed">Meespelen, spanning en humor</option><option value="funny">Alleen humor</option><option value="any">Alle momenten</option></select></label>
 <label>Lengte<select name="pace"><option value="story">Automatisch per moment</option><option value="compact">Extra kort</option></select></label>
 <p>Je ziet de voortgang in Wachtrij. De clips komen in Mijn clips. Je origineel blijft bewaard.</p>
 </div>
 <label class="inline" data-whole><input name="whole" type="checkbox"> Hele video houden en zelf instellen</label>
 <div data-custom hidden><label>Beeld<select name="style"><option value="auto">Automatisch</option><option value="viral">CLAUGH · gameplay en facecam</option><option value="speaker">Spreker volgen</option><option value="blur">Volledig beeld met blur</option></select></label>
 <div data-short>
 <label>Titel in beeld (optioneel)<input name="intro" maxlength="90" placeholder="Wat valt jou op aan dit moment?"></label>
 <label>Ondertiteling<select name="speech"><option value="auto">Taal herkennen</option><option value="nl">Nederlands</option><option value="en">Engels</option><option value="off">Geen nieuwe ondertitels</option></select></label>
 <label><input type="checkbox" name="trim"> Lange spreekpauzes inkorten</label>
 </div></div>
 <p role="status"></p><button class="primary" type="submit">Maak mijn Short</button><div class="actions"><button type="button">Annuleren</button><button type="button" data-manual>Zelf knippen</button></div>
 </form>`;
 document.body.append(box);
 const form=box.querySelector('form'),fields=form.elements,note=box.querySelector('[role=status]');
 let item,working=false;
 box.querySelector('[type=button]').onclick=()=>box.close();
 box.querySelector('[data-manual]').onclick=async()=>{
  if(working)return;
  try{await quickOpen(item.id);box.close()}catch(err){note.textContent=err.message}
 };
 box.oncancel=e=>{if(working)e.preventDefault()};
 window.autoShort=id=>{
  if(working)return;
  item=source(id);
  if(!item?.media)throw Error('Koppel eerst het videobestand.');
  form.reset();note.textContent='';
  const tiny=item.media.duration<8;
  fields.whole.checked=tiny;fields.platform.value=$('#cvTarget').value;
  fields.style.value=item.platform==='Twitch'?'viral':'auto';
  box.querySelector('[data-whole]').hidden=tiny||item.media.duration>180;
  fields.whole.onchange=fields.count.onchange=()=>{
   const whole=fields.whole.checked;
   fields.platform.closest("label").hidden=whole;
   box.querySelector('[data-auto]').hidden=whole;
   box.querySelector('[data-custom]').hidden=!whole;
   box.querySelector('[type=submit]').textContent=whole?'Open in de editor':fields.count.value==='1'?'Maak mijn Short':'Maak mijn Shorts';
   box.querySelector('[data-about]').textContent=whole?'Je houdt alle '+Math.ceil(item.media.duration)+' seconden. Je kiest zelf de titel en het beeld.':'Clipverse zoekt complete momenten en maakt ondertitels. Je kunt alles daarna aanpassen.';
  };
  fields.whole.onchange();
  box.showModal();
 };
 function cut(cues,duration){
  const parts=[];let start=0;
  for(let i=1;i<cues.length&&parts.length<23;i++){
   const prev=cues[i-1].end,next=cues[i].start;
   if(next-prev>=2&&next-prev<=6&&prev>start&&next<duration){
    parts.push({start,end:prev+.35});start=next-.35;
   }
  }
  return [...parts,{start,end:duration}];
 }
 form.onsubmit=async e=>{
  e.preventDefault();if(working)return;
  working=true;
  const {id,media}=item,style=fields.style.value,language=fields.speech.value;
  const preset=style==='viral'?'viral-streamer':style==='speaker'?'speaker':style==='blur'?'podcast':'clean';
  for(const el of fields)el.disabled=true;
  try{
   note.textContent='Montage voorbereiden…';
   if(!fields.whole.checked){
    await post('/api/sources/'+id+'/analyze',{...options(),platform:fields.platform.value,preset:'viral-streamer',humorOnly:fields.humorOnly.value==='funny',storyMix:fields.humorOnly.value==='mixed',selection:fields.count.value,asr:true,range:fields.pace.value,style:'bold',language:'auto',threshold:25});
    box.close();location.hash='queue';return;
   }
   const draft=await post('/api/sources/'+id+'/draft',{newVersion:true});
   const url='/api/clips/'+draft.id;
   let captions=[],warning='';
   if(media.audio&&language!=='off'){
    note.textContent='Spraak en woordtiming lokaal analyseren…';
    try{
     const result=await post(url+'/transcribe',{revision:1,language});
     captions=result.captions;
     warning=result.warnings?.join(' ')||(!captions.length?'Geen spraak herkend.':'');
    }catch(err){warning='Ondertiteling mislukt. '+err.message}
   }
   const hook=fields.intro.value.trim();
   const layout=style==='auto'?(media.width/media.height<.61?'fit':item.platform==='Twitch'?'viral':'auto'):style;
   const segments=cut(fields.trim.checked?captions:[],media.duration);
   await api(url,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({
    revision:1,start:0,end:media.duration,segments,captions,layout,preset,hook,titlePoster:true,titleStyle:"vault",hookEnabled:!!hook,titlePlacement:"overlay",titleY:330,
    outputRatio:'9:16',safeZone:'tiktok',safeInset:24,captionSize:64,captionOutline:2,captionStyle:'bold',
    emphasis:true,wordsPerGroup:4,accent:'FFDE38',color:'FFFFFF',normalizeAudio:true,blur:24,
    ...(layout==='viral'?{gameTop:false,titleY:768,gameZoom:1.32,preset:'viral-streamer',...clipverseCaptions.claughCaptions}:{}),
    reducedMotion:matchMedia('(prefers-reduced-motion: reduce)').matches
   })});
   await freshState();box.close();studioOpen(draft.id);
   if(warning)alert(warning);
  }catch(err){note.textContent=err.message}
  finally{working=false;for(const el of fields)el.disabled=false}
 };
 document.addEventListener('click',e=>{
  const button=e.target.closest('[data-short-source]');
  if(button){button.closest('dialog')?.close();window.autoShort(button.dataset.shortSource)}
 });
})();
