let state,recognized,lookup,refreshing;
const selected=new Set();
const $=selector=>document.querySelector(selector);
const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const safeUrl=url=>typeof url==='string' && /^https:\/\//.test(url)?esc(url):'';
const when=value=>value?new Date(value).toLocaleString('nl-NL',{dateStyle:'medium',timeStyle:'short'}):'';
function time(value){
 if(!Number.isFinite(value))return '—';
 const seconds=Math.floor(Math.max(0,value));
 return [Math.floor(seconds/3600),Math.floor(seconds/60)%60,seconds%60].map(part=>String(part).padStart(2,'0')).join(':');
}
const gib=bytes=>Number.isFinite(bytes)?(bytes/1024**3).toFixed(2)+' GiB':'—';
function showNetworkBudget(net){
 if(!net)return;
 const mbps=n=>n.toLocaleString('nl-NL',{maximumFractionDigits:2})+' Mbps';
 const mode=net.gamingMode?'Gamemodus · ':net.ecoMode?'Spaarstand · ':'';
 const live=net.receiveBasis==='includes-live-files'
  ?' · Live is geschat uit opgeslagen MP4-delen. Het werkelijke netwerkverbruik kan hoger zijn.'
  :net.captures>0?' · Live telt pas mee na het opslaan van een MP4-deel.':'';
 $('#prefReceived').textContent='≈ '+mbps(net.receiveMbps);
 $('#prefReserved').textContent=mode+'budget '+mbps(net.limitMbps);
 $('#networkBudget').textContent=mode+'Media over '+(net.receiveWindowSeconds||30)+' s ≈ '+mbps(net.receiveMbps)+
  ' · gereserveerd '+mbps(net.reservedMbps)+' van '+mbps(net.limitMbps)+(net.reason?' · '+net.reason:'')+live;
}

const statuses={queued:'Wachtrij',running:'Bezig',done:'Gereed',failed:'Mislukt',cancelled:'Geannuleerd',offline:'Offline',connecting:'Verbinden',reconnecting:'Opnieuw verbinden',live:'Live',stopping:'Stoppen',stopped:'Gestopt',paused:'Opslagpauze',waiting:'Wacht op monitorslot',interrupted:'Onderbroken',replay:'Replay',video:'Video',upcoming:'Gepland',processing:'Replay in verwerking'};
const active=value=>['queued','running','connecting','reconnecting','live','offline','upcoming','paused','waiting','stopping'].includes(value);
const source=id=>state.sources.find(item=>item.id===id);
const durationOf=clip=>clip.segments?.reduce((sum,p)=>sum+p.end-p.start,0)??(clip.end-clip.start);
const clipUrl=(clip,asset)=>'/api/clips/'+clip.id+'/'+asset+(['thumbnail','download'].includes(asset)&&clip.export?'?v='+clip.export.revision:'');
const exported=clip=>!!clip.export&&!clip.exportMissing&&clip.export.revision===clip.revision;
function options(){
 const range=$('#duration').value,moments=$('#momentChoice').value;
 const bedId=$('#preset').value==='viral-streamer'&&$('#cvBed')?.value;
 return {...(bedId?{bedId,bedCleared:true}:{}),platform:$('#cvTarget').value,storyMix:moments==='mixed',humorOnly:moments==='funny',
  reducedMotion:window.matchMedia?.('(prefers-reduced-motion: reduce)').matches??false,
  selection:$('#selection').value,threshold:+$('#threshold').value,range,
  duration:+(range==='custom'?$('#customClipSeconds').value:range)||30,
  style:$('#styleChoice').value,preset:$('#preset').value,language:$('#language').value,asr:$('#asr').value==='yes'};
}
async function api(url,options={}){
 return window.clipQueue.request(url,options);
}
const post=(url,body,signal)=>api(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal});
function error(problem){
 if(problem.stateRead||problem.liveRead)return;
 $('#error').hidden=false;
 $('#error').textContent=problem.message;
 if(problem.request){
  const details=document.createElement('details'),summary=document.createElement('summary');
  summary.textContent='Verzoekgegevens';
  details.append(summary,window.clipQueue.diagnostic(problem.request));
  $('#error').append(details);
 }
}
function update(selector,html){
 const element=$(selector);
 if(element.rendered!==html){
  const open=[...element.querySelectorAll('details[open][data-key]')].map(details=>details.dataset.key);
  element.innerHTML=html;element.rendered=html;
  for(const detail of element.querySelectorAll('details[data-key]'))detail.open=open.includes(detail.dataset.key);
 }
}
function go(){
 const views=[...document.querySelectorAll('main > .view')];
 const raw=location.hash.slice(1);
 const id=['mine','projects'].includes(raw)?'library':raw;
 const target=views.find(v=>v.id===id)||$('#home');
 if(id&&target.id!==id)history.replaceState(null,'','#home');
 const host=target.id==='home'?$('#homeInput'):$('#create');
 if($('#quickImport').parentElement!==host)host.prepend($('#quickImport'),$('#importProgress'));
 if(target.id==='home')sourceMode(false);
 for(const section of views){
  section.hidden=section!==target;
  if(section.hidden)for(const video of section.querySelectorAll('video,audio'))if(!video.paused)video.pause();
 }
 const tab=target.id==='create'?'home':target.id;
 for(const a of document.querySelectorAll('#primaryNav a')){
  if(a.hash==='#'+tab)a.setAttribute('aria-current','page');
  else a.removeAttribute('aria-current');
 }
 $('#moreTools').open=false;
 document.body.dataset.view=target.id;
 document.title=(document.querySelector('#primaryNav a[aria-current]')?.textContent.trim()||'Start')+' · Clipverse';
 if(!['home','create'].includes(target.id))$('#platformPreview').replaceChildren();
 if(target.id==='create'&&!$('#prepare').hidden)$('#prepare').scrollIntoView?.({block:'start'});
 else document.documentElement.scrollTop=0;
}
let pageVersion;
async function checkStudio(){
 try{
  const r=await fetch('/api/studio-version',{cache:'no-store',signal:AbortSignal.timeout(10000)});
  if(!r.ok&&r.status!==404)return;
  const status=r.status===404?{}:await r.json();
  const outdated=!status.current;
  pageVersion??=status.version;
  const notice=$('#versionNotice');
  if(outdated&&$('#restartNow').disabled){notice.hidden=true;return}
  if(outdated){
   const link=document.createElement('a');
   link.href='#settings';link.textContent='Nu herstarten';
   link.onclick=e=>{const b=$('#restartNow');if(b){e.preventDefault();b.click();}};
   notice.replaceChildren('Er staat een update klaar. ',link,'.');
  }
  else if(pageVersion&&status.version&&pageVersion!==status.version){
   if(notice.querySelector('[data-refresh-studio]'))return;
   const refresh=document.createElement('button');
   refresh.type='button';refresh.dataset.refreshStudio='';refresh.textContent='Nieuwe versie openen';
   refresh.onclick=async()=>{
    refresh.disabled=true;
    try{await window.saveBeforeRestart?.();location.reload()}
    catch(problem){refresh.disabled=false;error(problem)}
   };
   notice.replaceChildren('Update actief. Bewaar eerst je wijzigingen. ',refresh);
   notice.hidden=false;
   return;
  }
  else if(!notice.hidden){notice.textContent='Update actief. Ververs deze pagina zodra je wijzigingen zijn opgeslagen.';return}
  notice.hidden=!outdated;
 }catch{}
}
window.clipQueue.pollVisible(checkStudio,60000);
window.addEventListener('hashchange',go);go();
const thumbnail=item=>safeUrl(item.thumbnail)||(item.localThumbnail?'/api/sources/'+item.id+'/thumbnail':'');
function image(url){return url?'<img loading="lazy" src="'+url+'" alt="" referrerpolicy="no-referrer">':'<div class="imagePlaceholder" aria-hidden="true">▸</div>';}
function monitorCard(monitor){
 const stop=(monitor.active??active(monitor.status))||monitor.enabled||monitor.resumeOnce||monitor.resumeUntil>Date.now();
 const mode=monitor.minutes==null?'Tot handmatig gestopt':time(monitor.minutes*60);
 const uptime=monitor.uptimeSeconds==null?'':` · Stream ${time(monitor.uptimeSeconds)}${monitor.uptimeEstimated?' (sinds detectie)':''}`;
 const view=window.liveChannels.monitorView({state:monitor.status},monitor);
 return `<article class="project">${image(thumbnail(monitor.meta||monitor))}<div><span class="tag">${esc(monitor.platform)} · ${esc(view.state==='checking'?'Controleren':statuses[monitor.status]||monitor.status)}</span><h3>${esc(monitor.meta?.title||monitor.url)}</h3><p>${esc(view.reason||monitor.detail)}</p>${monitor.lastProbeAt?`<p>Laatste geslaagde broncontrole · ${when(monitor.lastProbeAt)}</p>`:""}${monitor.lastProbeAttemptAt?`<p>Laatste poging · ${when(monitor.lastProbeAttemptAt)}</p>`:''}${monitor.chatEventsAt?`<p>Laatste chatevents · ${when(monitor.chatEventsAt)}</p>`:''}<p>${mode} · Verstreken ${time(monitor.elapsedSeconds)}${uptime}</p><p>Buffer ${time(monitor.bufferSeconds||0)}${view.measurements.map(info=>' · '+esc(info)).join('')} · ${monitor.highlights||0} highlights · ${monitor.clips||0} clips${monitor.processing?' · '+esc(monitor.processing):''}</p>${monitor.platform==='Twitch'&&(monitor.connectionGaps?.count||monitor.lastGapCount)?'<button data-archive-missed="'+esc(monitor.id)+'">Gemiste stukken</button>':''}${stop||monitor.enabled?`<button data-stop="${monitor.id}">Stop monitoring</button>`:`<button data-restart="${monitor.id}">${monitor.watchlist?'Volgen inschakelen':'Opnieuw monitoren'}</button>`}</div></article>`;

}
const queueView=window.clipQueue.view({$,esc,time,when,update,exported,api});
const jobCard=queueView.jobCard;
function reasons(c){
 if(!c.weights)return '';
 const names={hook:'Opening',entertainment:'Entertainment',emotion:'Emotionele impact',story:'Verhaal',independence:'Zelfstandig te volgen',clarity:'Beeldcontrast',sharing:'Deelbaarheid'};
 return '<p>'+esc(c.categories.join(' · ')||'Geen zekere categorie')+'</p><p>Redactionele schatting · zekerheid '+esc(c.confidence)+' · '+c.weightUsed+'% van het gewicht beschikbaar</p><dl>'+
 Object.entries(c.weights).map(([k,w])=>'<dt>'+names[k]+' ('+w+'%)</dt><dd>'+(c.components[k]??'—')+'</dd>').join('')+
 '</dl><p>Bronvenster '+c.context.map(time).join(' – ')+' · piek '+time(c.peak)+'</p>'+
 [...c.evidence,...(c.measurements||[])].map(e=>'<p>'+esc(e.role)+' '+time(e.time)+' · '+esc(e.text)+'</p>').join('')+
 '<p>Ontbreekt · '+esc(c.missing.join(', '))+'</p><strong>Titelsuggesties</strong><ol>'+c.titles.map(t=>'<li>'+esc(t)+'</li>').join('')+'</ol>';
}
function filters(target,clip){
 $(target).innerHTML=`<div class="filterRow">${clip?'<label>Sorteren<select name="sort"><option value="new">Nieuwste eerst</option><option value="old">Oudste eerst</option><option value="score">Hoogste score</option></select></label>':''}<label>Platform<select name="platform"><option value="">Alle</option><option>Lokaal</option><option>YouTube</option><option>TikTok</option><option>Twitch</option><option>Kick</option></select></label><label>Maker<input name="creator" type="search" placeholder="Alle makers"></label><label>Duur<select name="length"><option value="">Elke duur</option><option value="short">Tot 30 sec.</option><option value="long">Meer dan 30 sec.</option></select></label><label>Status<select name="status"><option value="">Alle</option><option value="running">Bezig</option><option value="done">Gereed</option><option value="failed">Mislukt</option>${clip?'<option value="favorite">Favorieten</option>':''}</select></label>${clip?'<label>Categorie<select name="category"><option value="">Alle</option><option>Funny</option><option>Shocking</option><option>Unexpected</option><option>Emotional</option><option>Argument</option><option>Reaction</option><option>Gaming</option><option>Storytime</option><option>Fail</option><option>Wholesome</option></select></label>':''}</div>`;
 $(target).addEventListener('input',renderCollections);
}
filters('#projectFilters',false);filters('#clipFilters',true);
function filtered(items,target,isClip){
 const value=name=>$(target+' [name='+name+']').value;
 const sort=isClip?value('sort'):'new',platform=value('platform'),creator=value('creator').trim().toLowerCase(),length=value('length'),status=value('status');
 const sources=isClip?new Map(state.sources.map(src=>[src.id,src])):null;
 const matches=isClip&&window.clipLibrary?.predicate(sources);
 const jobBySource=new Map(),jobByClip=new Map();
 if(status)for(const job of state.jobs){
  if(!jobBySource.has(job.sourceId))jobBySource.set(job.sourceId,job);
  if(isClip&&job.type!=='preview')for(const id of job.clipIds||[])if(!jobByClip.has(id))jobByClip.set(id,job);
 }
 const category=isClip&&value('category');
 const result=items.filter(item=>{
  if(matches&&!matches(item))return false;
  if(category&&!item.categories?.includes(category))return false;
  const src=isClip?sources.get(item.sourceId):item;
  const duration=isClip?(exported(item)&&item.export.media?.duration||durationOf(item)/(item.speed||1)):src?.media?.duration??src?.duration;
  const current=isClip?(exported(item)?'done':jobByClip.get(item.id)?.status):jobBySource.get(src?.id)?.status;
  if(isClip&&status==='done'&&!exported(item))return false;
  return (!platform||platform===(src?.originPlatform||src?.platform||'Lokaal'))&&(!creator||(src?.creator||src?.owner||'').toLowerCase().includes(creator))&&(!length||(length==='short'?duration<=30:duration>30))&&(!status||(status==='favorite'?item.favorite:status===current||(status==='running'&&current==='queued')));
 });
 if(sort==='old')return result.reverse();
 return sort==='score'?result.sort((a,b)=>(b.score??-1)-(a.score??-1)):result;
}
function renderCollections(){
 if(state)window.clipLibrary?.render();
}
$('#comedyGo').onclick=async function(){
 this.disabled=true;
 try{
  const {ids,roundId}=await post('/api/comedy-batch',{});
  $('#comedyStatus').textContent=ids.length+' opnames in de wachtrij.';
  await refresh();
  if(!state.jobs.some(job=>job.roundId===roundId))await refresh();
  window.clipLibrary.open({roundId});
 }catch(error){$('#comedyStatus').textContent=error.message}
 finally{this.disabled=false}
};
function applyStudioState(snapshot){
  state=snapshot;
  queueView.accept(state);
  window.dispatchEvent(new Event('cv-state'));
  const queueCount=state.jobs.filter(j=>active(j.status)).length;
  $('#progressLink').textContent=queueCount?'Wachtrij · '+queueCount:'Wachtrij';
  const pending=state.jobs?.find(j=>j.id===pendingImport);
  if(pending?.status==='done'){pendingImport=null;
   $('#recognized').textContent=pending.prepareOnly?'Lokale video gereed.':pending.clipIds.length?(pending.clipIds.length===1?'1 clip gemaakt.':pending.clipIds.length+' clips gemaakt.'):'Geen geschikt hoogtepunt gevonden. Je kunt de bron zelf bewerken.';
   if(['','#create','#home'].includes(location.hash)){
    if(pending.prepareOnly)queueMicrotask(()=>quickOpen(pending.sourceId).catch(error));
    else if(pending.clipIds.length)window.clipLibrary.open({clipIds:pending.clipIds,resultId:pending.id});
    else if(pending.sourceId){location.hash='create';showSource(pending.sourceId);}
   }}
  if(pending&&['cancelled','failed'].includes(pending.status)){
   pendingImport=null;
   if(pending.errorCode==='SOURCE_QUALITY'){
    qualityReview=pending.id;
    $('#recognized').textContent='Controleer de bronkwaliteit.';
   }else recoverLink(pending.url,pending.error||'Import gestopt.',pending.prepareOnly);
  }
  const review=state.jobs?.find(j=>j.id===qualityReview&&j.errorCode==='SOURCE_QUALITY');
  syncImportButtons();
  update('#importProgress',pending&&active(pending.status)?jobCard(pending):review?jobCard(review):'');
  const compatible=Array.isArray(state.monitors);
  for(const key of ['monitors','downloads','jobs','sources','clips'])if(!Array.isArray(state[key]))state[key]=[];
  if(!compatible&&location.port==='3210'){location.replace('http://127.0.0.1:3212/'+location.hash);return;}
  const current=state.monitors.filter(item=>item.active??active(item.status));
  window.clipLibrary?.recent();
  update('#monitors',state.monitors.filter(item=>!item.watchlist).map(monitorCard).join('')||'<p>Start monitoring met een stream- of kanaallink.</p>');
  queueView.draw();
  const running=state.jobs.filter(j=>active(j.status)&&j.id!==pendingImport);
  $('#currentWork').hidden=!running.length;
  update('#jobs',running.slice(0,3).map(jobCard).join(''));
  update('#downloads',state.downloads.map(download=>'<p>'+when(download.created)+' · '+download.ids.length+' clip(s)</p>').join('')||'<p>Er zijn nog geen downloads.</p>');
  const storage=state.storage;
  $('#prefUsed').textContent=storage?.measuring&&state.storageBytes==null?'Bezig…':gib(state.storageBytes);
  $('#prefFree').textContent=storage?gib(storage.freeBytes)+' vrij op schijf':'Vrije ruimte onbekend';
  $('#prefChannels').textContent=new Set(state.monitors.filter(m=>m.active&&m.status==='live'&&!m.sharedWith).map(m=>m.captureId||m.id)).size+' / '+(state.settings?.channels??'—');
  update('#watchlist',state.monitors.filter(item=>item.watchlist).map(monitorCard).join('')||'<p>Er staan geen kanalen op de volglijst.</p>');
  $('#liveSummary').textContent=`Actieve monitors: ${current.length}${storage?' · '+gib(storage.freeBytes)+' vrij · '+gib(storage.writableBytes)+' beschikbaar voor verwerking':''}`;
  $('#hardware').textContent=`${state.hardware.threads} threads · ${state.hardware.ramGB.toFixed(1)} GB RAM · ${gib(state.storageBytes)} projectopslag${storage?' · '+gib(storage.freeBytes)+' vrij op schijf':''} · ${state.capabilities.urls?'Linkverwerking beschikbaar':'Installeer yt-dlp met npm run setup'}`;
  showNetworkBudget(state.network);
  renderCollections();
  if(typeof refreshBrowser==='function')refreshBrowser();
  if(typeof cinematicStudio!=='undefined')cinematicStudio.refresh();
}
function updateStudioClocks(snapshot,delta){
 if(snapshot.network){state.network=snapshot.network;showNetworkBudget(state.network);}
 for(const monitor of state.monitors){
  if(!monitor.active)continue;
  if(Number.isFinite(monitor.elapsedSeconds))monitor.elapsedSeconds+=delta/1000;
  if(Number.isFinite(monitor.uptimeSeconds))monitor.uptimeSeconds+=delta/1000;
 }
 if(location.hash==='#live'){
  update('#monitors',state.monitors.filter(item=>!item.watchlist).map(monitorCard).join('')||'<p>Start monitoring met een stream- of kanaallink.</p>');
  update('#watchlist',state.monitors.filter(item=>item.watchlist).map(monitorCard).join('')||'<p>Er staan geen kanalen op de volglijst.</p>');
 }
 queueView.tick();
}
const studioSync=window.clipQueue.synchronizer({
 apply:applyStudioState,tick:updateStudioClocks,notice:queueView.notice,report:error,
 busy:()=>Boolean(pendingImport||state?.radar?.active||state?.jobs.some(job=>active(job.status))||
  state?.monitors.some(monitor=>monitor.active)||state?.network?.reservedMbps)
});
async function refresh(){
 const current=refreshing=studioSync.refresh();
 try{await current;}finally{if(refreshing===current)refreshing=null;}
}
let lookupTimer,pendingImport,qualityReview,prepared,inputVersion=0;
const prepareHint=$('#prepareHint').textContent;
function sourceMode(preparing){
 $('#prepare').hidden=!preparing;
 $('#quickImport').hidden=preparing;
 const host=$(preparing?'#prepareControls':'#intakeOptions');
 if($('#options').parentElement!==host)host.append($('#options'));
 if(!preparing)$('#originVideo').pause();
}
function showSource(id){
 const item=source(id);
 if(!item?.media||item.missing)throw Error('Koppel de video opnieuw bij Mijn clips › Bronvideo’s.');
 prepared=id;
 sourceMode(true);
 $('#prepareOptions').open=$('#intakeOptions').open;
 $('#wholeSource').hidden=item.media.duration>180;
 $('#wholeSource').textContent=item.media.audio===false?'Hele video opmaken':'Hele video met titel en ondertitels';
 $('#prepareHint').textContent=item.media.duration<8?'Deze video is korter dan acht seconden. Je kunt hem direct bewerken.':
  item.media.audio===false?'Deze video heeft geen geluid. Clipverse zoekt naar opvallende beelden.':
  prepareHint;
 $('#createSet').hidden=$('#prepareOptions').hidden=item.media.duration<8;
 $('#savedSource').onclick=()=>window.clipLibrary.open({view:'sources',sourceId:id});
 $('#originName').textContent=item.name;
 $('#originName').title=item.name;
 $('#originInfo').textContent=[item.platform||'Lokaal',item.creator,time(item.media.duration),item.media.width&&item.media.height?item.media.width+'×'+item.media.height:'',item.media.fps?item.media.fps+' fps':'',item.media.audio===false?'Zonder audio':''].filter(Boolean).join(' · ');
 const originLink=safeUrl(item.attributionUrl||item.originalUrl||item.url);
 if(originLink)$('#originInfo').insertAdjacentHTML('beforeend',' · <a href="'+originLink+'" target="_blank" rel="noopener noreferrer">Oorspronkelijke bron</a>');
 $('#originError').textContent='';
 $('#directActions').innerHTML=directButtons(id,true);
 playSource($('#originVideo'),item,$('#originError'));
 updateStyle();
 if(location.hash==='#create')$('#prepare').scrollIntoView?.({block:'start'});
}
$('#originVideo').onerror=()=>{$('#originError').textContent='Deze browser kan de bron niet afspelen. Je kunt wel clips genereren.';};
function updateStyle(){
 const preset=$('#preset');
 for(const button of document.querySelectorAll('[data-preset]'))button.setAttribute('aria-pressed',String(button.dataset.preset===preset.value));
 $('#chosen').textContent='Montage · '+preset.querySelector('option[value="'+preset.value+'"]').textContent;
 const enabled=$('#asr').value==='yes';
 $('#sampleText').hidden=!enabled;
 $('#sampleText').classList.toggle('compact',$('#styleChoice').value==='minimal');
 $('#wordHint').textContent=enabled?'Stijlvoorbeeld · woordmarkering volgt de beschikbare of geschatte woordtijdcodes.':'Transcriptie staat uit. Geen automatische ondertiteling.';
}
for(const button of document.querySelectorAll('[data-preset]'))button.onclick=()=>{$('#preset').value=button.dataset.preset;updateStyle();};
for(const key of ['preset','asr','styleChoice'])$('#'+key).onchange=updateStyle;
$('#createSet').onclick=event=>submit(event,async()=>{
 const button=$('#createSet');button.disabled=true;
 try{
  const invalid=$('#options input:invalid');
  if(invalid){$('#prepareOptions').open=true;invalid.reportValidity();return}
  const job=await post('/api/sources/'+prepared+'/analyze',options());
  $('#originVideo').pause();
  queueView.openTask(job);
 }
 finally{button.disabled=false;}
});
function originalSourceDialog(){
 const box=$('#originalSource'),form=$('#originalForm'),link=$('#originalLink');
 const status=$('#originalStatus'),hint=status.textContent,start=$('#originalStart'),cancel=$('#originalCancel');
 let task;
 const available=id=>{
  const job=state.jobs.find(row=>row.id===id),item=job&&source(job.sourceId);
  return window.clipQueue.acceptsOriginal(job,item)?item:null;
 };
 function message(text,problem=false){
  status.textContent=text;
  status.classList.toggle('problem',problem);
 }
 cancel.onclick=()=>box.close();
 box.oncancel=event=>{if(start.disabled)event.preventDefault()};
 link.oninput=()=>{link.removeAttribute('aria-invalid');message(hint)};
 form.onsubmit=async event=>{
  event.preventDefault();
  if(start.disabled)return;
  const originalVod=window.clipQueue.vodLink(link.value);
  if(!originalVod){
   link.setAttribute('aria-invalid','true');link.focus();
   return message('Plak de link naar een Twitch-opname, bijvoorbeeld https://www.twitch.tv/videos/123456789.',true);
  }
  const item=available(task);
  if(!item||!queueView.lock(task,true))return message('De taak is gewijzigd of de studio is offline. Controleer de wachtrij.',true);
  start.disabled=cancel.disabled=link.readOnly=true;
  message('Analyse aanvragen…');
  try{
   const next=await post('/api/sources/'+encodeURIComponent(item.id)+'/analyze',{originalVod},AbortSignal.timeout(30000));
   if(!next?.id)throw Error('Geen taaknummer ontvangen. Controleer eerst de wachtrij.');
   if(qualityReview===task){
    qualityReview=null;
    $('#recognized').textContent='Controle van de Twitch-opname staat in de wachtrij.';
   }
   box.close();
   queueView.openTask(next);
   await refresh();
  }catch(problem){
   if(box.open){message(problem.message,true);link.focus()}
   else error(problem);
  }finally{
   start.disabled=cancel.disabled=link.readOnly=false;
   queueView.lock(task,false);
  }
 };
 return id=>{
  const item=available(id);
  if(!item||box.open||start.disabled)return;
  task=id;
  $('#originalName').textContent=item.name||item.title||'YouTube-video';
  form.reset();
  link.removeAttribute('aria-invalid');
  message(hint);
  box.showModal();
 };
}
const showOriginal=originalSourceDialog();
$('#clearUrl').onclick=()=>{
 const input=$('#url');input.value='';input.dispatchEvent(new Event('input'));input.focus();
};
$('#url').addEventListener('input',()=>{
 inputVersion++;pendingImport=null;qualityReview=null;
 syncImportButtons();
 $('#importProgress').replaceChildren();$('#downloadStatus').replaceChildren();
 $('#downloadUrl').disabled=false;$('#downloadUrl').textContent='Downloaden';
 if(!$('#prepare').hidden)sourceMode(false);
 $('#sourceConsent').checked=false;$('#linkStatus').replaceChildren();
 $('#linkActions').hidden=!$('#url').value.trim();
 $('#platformPreview').replaceChildren();$('#recovery').hidden=true;clearTimeout(lookupTimer);lookup?.abort();recognized=null;$('#recognized').textContent='';
 const url=$('#url').value;
 if(!url)return;
 const controller=new AbortController(),version=inputVersion;lookup=controller;
 lookupTimer=setTimeout(async()=>{
  try{
   const match=await post('/api/urls/recognize',{url},controller.signal);
   if(controller.signal.aborted)return;
   offerPreview(match);recognized=match;$('#recognized').textContent=match.platform+' · Videogegevens ophalen…';
   controller.metadata=post('/api/urls/inspect',{url},controller.signal);
   const meta=await controller.metadata;
   if(controller.signal.aborted||version!==inputVersion)return;
   if(match.kind==='shortlink')offerPreview(meta);
   recognized=meta;
   $('#recognized').innerHTML=`<div class="metadata">${image(thumbnail(meta))}<div><small>${esc(meta.platform)} · ${esc(statuses[meta.liveStatus])} ${meta.duration?'· '+time(meta.duration):''}</small><strong>${esc(meta.title)}</strong><small>${esc(meta.creator)}</small><small>${esc([meta.width&&meta.height?meta.width+'×'+meta.height:'',meta.published?.slice(0,10),Number.isFinite(meta.views)?meta.views.toLocaleString('nl-NL')+' weergaven':'',meta.audioLanguages?.length?'Audio '+meta.audioLanguages.join(', '):'',meta.subtitleLanguages?.length?'Ondertitels '+meta.subtitleLanguages.join(', '):'',meta.autoCaptionLanguages?.length?meta.autoCaptionLanguages.length+' automatische ondertiteltalen':''].filter(Boolean).join(' · '))}</small></div></div>`;
  }catch(problem){
   if(controller.signal.aborted||version!==inputVersion)return;
   if(recognized?.platform==='YouTube'&&problem.message.startsWith('YouTube vraagt om verificatie'))return recoverLink(recognized.url,problem.message);
   $('#recognized').textContent=recognized?'Geen aanvullende gegevens beschikbaar. Je kunt de import proberen.':problem.message;
  }finally{delete controller.metadata}
 },400);
});
async function submit(event,work){
 event.preventDefault();$('#error').hidden=true;
 const button=event.submitter; if(button)button.disabled=true;
 try{await work();await refresh();}catch(problem){error(problem);}finally{if(button)button.disabled=['generate','prepareLink'].includes(button.id)&&!!pendingImport;}
}
// A status poll can arrive while the server is still assigning a job ID.
// Both submit buttons share that request, but typing a new link supersedes it.
let submittingLink;
function syncImportButtons(){
 $('#generate').disabled=$('#prepareLink').disabled=!!pendingImport||submittingLink===inputVersion;
}
$('#linkForm').onsubmit=event=>{
 if(pendingImport||submittingLink===inputVersion){event.preventDefault();return;}
 const version=submittingLink=++inputVersion;
 syncImportButtons();
 return submit(event,()=>startImport(event,version)).finally(()=>{
  if(submittingLink===version)submittingLink=null;
  syncImportButtons();
 });
};
async function startImport(event,version){
 $('#downloadUrl').disabled=false;
 const url=$('#url').value;
 const prepareOnly=event.submitter?.id==='prepareLink';
 const settings=options(),authorized=$('#sourceConsent').checked;
 clearTimeout(lookupTimer);
 // Let the server share an in-flight metadata read with the submit request.
 const reuseLookup=recognized?.platform==='YouTube'&&recognized.kind==='video'&&lookup&&!lookup.signal.aborted;
 if(!reuseLookup)lookup?.abort();
 const controller=reuseLookup?lookup:(lookup=new AbortController());
 const match=recognized||await post('/api/urls/recognize',{url},controller.signal).catch(e=>{if(!controller.signal.aborted)throw e});
 if(version!==inputVersion)return;
 const meta=match.liveStatus||match.kind==='channel'?match:await (controller.metadata||post('/api/urls/inspect',{url},controller.signal)).catch(problem=>{
  if(match.platform==='YouTube'&&problem.message.startsWith('YouTube vraagt om verificatie')){
   if(version===inputVersion)recoverLink(match.url,problem.message,prepareOnly);
   return null;
  }
  return match;
 });
 if(version!==inputVersion||!meta)return;
 if(meta.kind==='channel'||['live','offline','upcoming'].includes(meta.liveStatus)){
  window.liveChannels.prefill(meta.url);
  if(version===inputVersion)location.hash='live';
  return;
 }
 $('#platformPreview').replaceChildren();
 $('#recognized').textContent='Video importeren…';
 const job=await post('/api/urls/generate',{...settings,url:meta.url,prepareOnly,authorized}).catch(problem=>{
  if(version!==inputVersion)return;
  const status=problem.request?.status;
  $('#recognized').textContent=status>=400&&status<500&&status!==408?
   'Import niet gestart. Controleer de melding en probeer opnieuw.':
   'Geen bevestiging van de import. Kijk eerst in de wachtrij voordat je opnieuw begint.';
  throw problem;
 });
 if(version!==inputVersion)return;
 $('#recognized').textContent=meta.platform+' · '+(meta.title||meta.url);
 $('#recovery').hidden=true;
 qualityReview=null;pendingImport=job.id;$('#prepare').hidden=true;$('#originVideo').pause();
}
$('#liveForm').onsubmit=event=>submit(event,()=>window.liveChannels.start(options()));
$('#import').onsubmit=event=>submit(event,async()=>{
 if($('#uploadStatus').textContent==='Importeren…')return;
 const version=++inputVersion;
 lookup?.abort();clearTimeout(lookupTimer);
 pendingImport=null;
 $('#uploadStatus').textContent='Importeren…';
 try{
  const result=await api('/api/sources',{method:'POST',body:new FormData(event.target)});
  await freshState();
  const opening=version===inputVersion&&['','#home','#create'].includes(location.hash);
  $('#uploadStatus').textContent=opening?'':'Video bewaard bij Mijn clips › Bronvideo’s.';
  if(!opening)return;
  $('#recovery').hidden=true;
  $('#recognized').textContent='';
  window.autoShort(result.id);
 }catch(problem){$('#uploadStatus').textContent='';throw problem;}
 finally{event.target.reset();}
});
document.addEventListener('change',event=>{
 if(!event.target.matches('[data-select]'))return;
 const id=event.target.dataset.select;if(event.target.checked)selected.add(id);else selected.delete(id);
 window.clipLibrary?.counts(filtered(state.clips,'#clipFilters',true));
});
document.addEventListener('click',async event=>{
 const button=event.target.closest('button');
 if(!button)return;
 const data=button.dataset;
 if(data.originalVod)return showOriginal(data.originalVod);
 if(data.edit){
  studioOpen(data.edit);
  if(data.focus)requestAnimationFrame(()=>{
   const tool=({hook:'title',layout:'frame',timing:'cut',captionStyle:'caption'})[data.focus];
   if(!tool||location.hash!=='#edit')return;
   window.cvWorkbench?.select(tool);
   const control=data.focus==='timing'?$('#segmentStart'):$('[data-setting="'+data.focus+'"]');
   if(!control)return;
   for(let group=control.closest('details');group;group=group.parentElement?.closest('details'))group.open=true;
   const target=control.disabled||!control.getClientRects().length?document.querySelector('[data-tool="'+tool+'"]'):control;
   target?.focus({preventScroll:true});
   target?.scrollIntoView({block:'nearest',inline:'nearest'});
  });
  return;
 }
 const action=data.judge?()=>post('/api/five/feedback',{id:data.judge,verdict:data.vote,draftRevision:Number(data.revision)}):data.stop?()=>post('/api/monitors/'+data.stop+'/stop',{}):
 data.archiveMissed?()=>window.archivePicker.showGaps(data.archiveMissed):
 data.restart?()=>{const monitor=state.monitors.find(item=>item.id===data.restart);window.liveChannels.prefill(monitor.url,monitor.minutes,monitor.options);}:
 data.analyze?()=>{location.hash='create';pendingImport=null;showSource(data.analyze);}:
 data.order?()=>post('/api/jobs/'+data.job+'/order',{action:data.order}):
 data.cancel?async()=>{
  await post('/api/jobs/'+data.cancel+'/cancel',{});
  queueView.cancelRequested(data.cancel);
 }:
 data.retry?async()=>{const job=await post('/api/jobs/'+data.retry+'/retry',data.useAvailable==='yes'?{useAvailable:true}:{});if(job.type==='url')pendingImport=job.id;}:
 data.favorite?()=>post('/api/clips/'+data.favorite+'/favorite',{}):
 data.export?async()=>{
  const body=await window.cvEditor.prepareExport(data.export,Number(data.revision));
  return post('/api/clips/'+data.export+'/export',body);
 }:
 null;
 if(!action)return;
 const task=button.closest('[data-task]')?.dataset.task;
 if(!queueView.lock(task,true))return;
 button.disabled=true;
 try{await action();await refresh();}catch(problem){error(problem);}finally{button.disabled=false;queueView.lock(task,false);}
});
$('#downloadAll').onclick=()=>{
 try{window.clipLibrary.download(window.clipLibrary.downloadIds())}catch(problem){error(problem)}
};
$('#queueRetry').onclick=async function(){
 this.disabled=true;
 try{await studioSync.retry();}catch(problem){error(problem);}finally{this.disabled=false;}
};
window.addEventListener('DOMContentLoaded',()=>{
 studioSync.background();
 const bed=$('#cvBed'),key='claugh.localMusic.v1';
 if(bed){
  bed.onchange=()=>{try{localStorage.setItem(key,bed.value);}catch{}};
  const refreshTracks=async()=>{
   try{
    const tracks=await api('/api/cinematic/music');
    let choice=bed.value;
    try{choice=localStorage.getItem(key)??choice;}catch{}
    bed.options.length=1;
    for(const track of tracks)if(!track.trashedAt&&track.duration>=5)
     bed.add(new Option(track.name+' ('+Math.floor(track.duration)+' s)',track.id));
    bed.value=choice;
    if(bed.selectedIndex<0)bed.selectedIndex=0;
   }catch{$('#cvBedHint').textContent='Muzieklijst niet geladen. Je kunt zonder muziek starten.';}
  };
  refreshTracks();
  $('#intakeOptions').addEventListener('toggle',event=>{if(event.target.open)refreshTracks();});
 }
 window.addEventListener('online',studioSync.background);
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)studioSync.background();});
},{once:true});

