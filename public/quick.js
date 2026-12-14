async function freshState(){
 if(refreshing)await refreshing;
 await refresh();
}
function directButtons(id,range=false){
 const draft=state.clips.find(c=>c.directDraft&&c.sourceId===id);
 const long=source(id)?.media.duration>180;
 const button=(label,version=false)=>'<button type="button" data-direct="'+esc(id)+'" data-new="'+version+'">'+label+'</button>';
 const resume=draft?button('Verder bewerken'):'';
 if(long&&range)return resume+'<label>Van (s)<input id="rangeFrom" type="number" value="0" min="0" step="any"></label><label>Tot (s)<input id="rangeTo" type="number" value="180" step="any"></label>'+button('Bereik bewerken (max. 180 s)',true);
 return resume+button(draft?'Nieuwe versie':long?'Bereik kiezen':'Bewerken',!!draft);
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
 let tried=false;
 async function proxy(){
  if(generation!==player.dataset.loadId)return;
  if(tried){status.textContent='Deze video kan niet worden afgespeeld. Kies een eigen MP4.';return}
  tried=true;status.textContent='Afspeelkopie maken…';
  try{
   const copy=await post('/api/sources/'+item.id+'/browser-copy',{});
   if(generation===player.dataset.loadId){player.src=copy.url;status.textContent='Afspeelkopie gereed.'}
  }catch(e){if(generation===player.dataset.loadId)status.textContent=e.message}
 }
 player.onerror=()=>{if(player.error)void proxy()};
 if(item.media.needsProxy)void proxy();else player.src=original;
 return proxy;
}
function recoverLink(url,reason,prepareOnly=false){
 const message=/private|sign in|login|cookies|inloggen/i.test(reason)?'Dit platform vereist toegang of aanmelding.':
  /unavailable|not available|ERROR:|failed|timeout/i.test(reason)?'De video is niet openbaar beschikbaar of het platform reageert niet.':reason;
 $('#recognized').textContent=message+' Gebruik een eigen bestand als downloaden niet beschikbaar is.';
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
