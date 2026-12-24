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
const gib=bytes=>(bytes/1024**3).toFixed(2)+' GiB';
let resourceFormReady=false;

const statuses={queued:'Wachtrij',running:'Bezig',done:'Gereed',failed:'Mislukt',cancelled:'Geannuleerd',offline:'Offline',connecting:'Verbinden',reconnecting:'Opnieuw verbinden',live:'Live',stopping:'Stoppen',stopped:'Gestopt',paused:'Opslagpauze',waiting:'Wacht op monitorslot',interrupted:'Onderbroken',replay:'Replay',video:'Video',upcoming:'Gepland',processing:'Replay in verwerking'};
const active=value=>['queued','running','connecting','reconnecting','live','offline','paused','waiting','stopping'].includes(value);
const source=id=>state.sources.find(item=>item.id===id);
const durationOf=clip=>clip.segments?.reduce((sum,p)=>sum+p.end-p.start,0)??(clip.end-clip.start);
const clipUrl=(clip,asset)=>'/api/clips/'+clip.id+'/'+asset+(['thumbnail','download'].includes(asset)&&clip.export?'?v='+clip.export.revision:'');
const exported=clip=>!!clip.export&&!clip.exportMissing&&clip.export.revision===clip.revision;
const options=()=>({reducedMotion:window.matchMedia?.('(prefers-reduced-motion: reduce)').matches??false,selection:$('#selection').value,threshold:+$('#threshold').value,range:$('#duration').value,duration:+($('#duration').value==='custom'?$('#customClipSeconds').value:$('#duration').value)||30,style:$('#styleChoice').value,preset:$('#preset').value,language:$('#language').value,asr:$('#asr').value==='yes'});
async function api(url,options={}){
 const response=await fetch(url,options);
 if(!response.ok)throw Error((await response.json().catch(()=>({}))).error||(response.status===404?'Deze bron of functie is niet beschikbaar. Controleer of de bron nog bestaat en of de studio is bijgewerkt.':'HTTP '+response.status));
 return response.json();
}
const post=(url,body,signal)=>api(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal});
function error(problem){$('#error').hidden=false;$('#error').textContent=problem.message;}
function update(selector,html){
 const element=$(selector);
 if(element.rendered!==html){
  const open=[...element.querySelectorAll('details[open][data-key]')].map(details=>details.dataset.key);
  element.innerHTML=html;element.rendered=html;
  for(const detail of element.querySelectorAll('details[data-key]'))detail.open=open.includes(detail.dataset.key);
 }
}
function go(){
 const views=[...document.querySelectorAll('.view')];
 const target=views.find(v=>v.id===location.hash.slice(1))||$('#home');
 if(location.hash&&target.id!==location.hash.slice(1))window.history.replaceState(null,'','#home');
 const groups=[{library:'Montages',mine:'Alle bestanden',projects:'Projecten'}];
 const group=groups.find(g=>Object.hasOwn(g,target.id));
 $('#sectionTabs').innerHTML=group?Object.entries(group).filter(([id])=>target.id!=='edit'||id!=='watermark').map(([id,name])=>'<a href="#'+id+'" '+(target.id===id?'aria-current="page"':'')+'>'+name+'</a>').join(''):'';
 const host=target.id==='home'?$('#homeInput'):$('#create');
 if($('#quickImport').parentElement!==host)host.prepend($('#quickImport'),$('#importProgress'));
 for(const section of views)section.hidden=section!==target;
 for(const a of document.querySelectorAll('nav a'))a.toggleAttribute('aria-current',a.hash==='#'+(group?Object.keys(group)[0]:target.id==='create'?'home':target.id));
 if($('#moreTools a[aria-current]'))$('#moreTools').open=true;
 if(!['home','create'].includes(target.id))$('#platformPreview').replaceChildren();
 if(target.id!=='mine')for(const v of document.querySelectorAll('#mine video'))v.pause();
 if(target.id!=='create')$('#originVideo')?.pause();
 if(target.id==='create'&&!$('#prepare').hidden)$('#prepare').scrollIntoView?.({block:'center'});
 else document.documentElement.scrollTop=0;
}
async function checkStudio(){
 try{
  const r=await fetch('/api/studio-version',{cache:'no-store'});
  if(!r.ok&&r.status!==404)return;
  const outdated=r.status===404||!(await r.json()).current;
  const notice=$('#versionNotice');
  if(outdated&&$('#restartNow').disabled){notice.hidden=true;return}
  if(outdated){
   const link=document.createElement('a');
   link.href='#settings';link.textContent='Nu herstarten';
   link.onclick=e=>{const b=$('#restartNow');if(b){e.preventDefault();b.click();}};
   notice.replaceChildren('Er staat een update klaar. ',link,'.');
  }
  else if(!notice.hidden){notice.textContent='Update actief. Ververs deze pagina zodra je wijzigingen zijn opgeslagen.';return}
  notice.hidden=!outdated;
 }catch{}
}
checkStudio();setInterval(checkStudio,60000);
window.addEventListener('hashchange',go);go();
const thumbnail=item=>safeUrl(item.thumbnail)||(item.localThumbnail?'/api/sources/'+item.id+'/thumbnail':'');
function image(url){return url?'<img loading="lazy" src="'+url+'" alt="" referrerpolicy="no-referrer">':'<div class="imagePlaceholder" aria-hidden="true">▸</div>';}
function projectCard(item,compact=false){
 const count=state.clips.filter(clip=>clip.sourceId===item.id).length;
 return `<article class="project">${image(thumbnail(item))}<div><small>${esc(item.platform||'Lokaal')} · ${time(item.media?.duration)} · ${when(item.created)}</small><h3>${esc(item.name)}</h3><p>${esc(item.creator||item.owner||'')}</p>${directButtons(item.id)}${compact?'':`<button data-analyze="${item.id}">Bron bekijken</button>${count?' <button data-project-clips="'+item.id+'">'+count+' '+(count===1?'clip':'clips')+'</button>':''}${safeUrl(item.originalUrl)?` <a href="${safeUrl(item.originalUrl)}" rel="noreferrer" target="_blank">Open origineel</a>`:''}`}</div></article>`;
}
function monitorCard(monitor){
 const stop=monitor.active??active(monitor.status);
 const mode=monitor.minutes==null?'Tot handmatig gestopt':time(monitor.minutes*60);
 const uptime=monitor.uptimeSeconds==null?'':` · Stream ${time(monitor.uptimeSeconds)}${monitor.uptimeEstimated?' (sinds detectie)':''}`;
 return `<article class="project">${image(thumbnail(monitor.meta||monitor))}<div><span class="tag">${esc(monitor.platform)} · ${esc(statuses[monitor.status]||monitor.status)}</span><h3>${esc(monitor.meta?.title||monitor.url)}</h3><p>${esc(monitor.detail)}</p>${monitor.lastProbeAt?`<p>Laatste geslaagde broncontrole · ${when(monitor.lastProbeAt)}</p>`:""}${monitor.lastProbeAttemptAt?`<p>Laatste poging · ${when(monitor.lastProbeAttemptAt)}</p>`:''}${monitor.chatEventsAt?`<p>Laatste chatevents · ${when(monitor.chatEventsAt)}</p>`:''}<p>${mode} · Verstreken ${time(monitor.elapsedSeconds)}${uptime}</p><p>Buffer ${time(monitor.bufferSeconds||0)}${monitor.skippedSeconds ? ' · Overgeslagen ' + time(monitor.skippedSeconds) : ''} · ${monitor.highlights||0} highlights · ${monitor.clips||0} clips${monitor.processing?' · '+esc(monitor.processing):''}</p>${stop||monitor.enabled?`<button data-stop="${monitor.id}">Stop monitoring</button>`:`<button data-restart="${monitor.id}">${monitor.watchlist?'Volgen inschakelen':'Opnieuw monitoren'}</button>`}</div></article>`;

}
function jobCard(job){
 if(job.type==='cinematic'){
  const pending=['queued','running'].includes(job.status);
  return `<article class="job"><strong>${esc(job.title)}</strong> <span class="tag">${esc(statuses[job.status]||job.status)}</span>
   <p>${esc(job.error||job.stage)}</p>${pending?`<progress max="100" value="${job.progress??0}"></progress> <button data-cancel="${job.id}">Annuleren</button>`:''}
   <a href="#cinematic">Open Cinematic Beat Edit</a>${['failed','cancelled'].includes(job.status)?` <button data-retry="${job.id}">Opnieuw proberen</button>`:''}</article>`;
 }
 const planning=job.type==='analyze'&&active(job.status)?
  '<button data-job="'+job.id+'" data-order="'+(job.pauseRequested?'resume':'pause')+'">'+
  (job.pauseRequested?(job.waitingForWorker?'Gepauzeerd · hervat':'Pauze na analyseblok · intrekken'):'Pauze na analyseblok')+'</button>'+
  '<button data-job="'+job.id+'" data-order="first">Volgend blok vooraan</button><button data-job="'+job.id+'" data-order="last">Achteraan</button>':'';
 const elapsed=(Date.parse(active(job.status)?new Date():job.updated||job.created)-Date.parse(job.started||job.created))/1000;
 const downloading=job.stage==='Video ophalen'&&Number.isFinite(job.downloadProgress);
 const analysing=['Beeld en audio','Highlightselectie','Transcriptanalist','Transcriptie'].includes(job.stage)&&Number.isFinite(job.analysisPercent);
 const eta=job.stage==='Video-editor'&&job.renderEtaSeconds>0?' · circa '+time(job.renderEtaSeconds)+' voor resterende renders':
 analysing&&job.status==='running'&&job.analysisEtaSeconds>0?' · analyse bij laatste meetpunt nog circa '+time(job.analysisEtaSeconds)+' van '+time(job.analysisTotalSeconds)+' rekentijd (excl. wachten en renderen)':'';
 const rendering=job.stage==='Video-editor'&&job.highlights>0;
 const stage=rendering?'Clips renderen · '+job.clipIds.length+' van '+job.highlights+' klaar':downloading?`${job.stage} · ${job.downloadProgress.toFixed(1)}% van huidig downloadonderdeel`:(analysing?job.stage+' · '+job.analysisPercent+'% van bron geanalyseerd':job.stage);
 const finished=job.status==='done'&&['analyze','url'].includes(job.type)&&!job.prepareOnly;
 const result=finished&&job.clipIds.length?'<a href="#library">Bekijk Mijn clips →</a>':
  finished&&source(job.sourceId)&&!source(job.sourceId).missing?'<p>Geen nieuw moment gevonden. Kies zelf een stukje of probeer een andere video.</p><button data-direct="'+esc(job.sourceId)+'" data-new="false">Zelf knippen</button> <a href="#home">Andere video</a>':'';
 return `<article class="job"><strong>${esc(job.name||source(job.sourceId)?.name||job.stage)}</strong> <span class="tag">${esc(statuses[job.status]||job.status)}</span><p>${esc(stage)} · ${time(elapsed)} verstreken · ${job.highlights??'—'} highlights · ${job.clipIds.length} clips${eta}</p>${result}${job.breaks?.length?`<details><summary>Onderbrekingen (${job.breaks.length}) · ${job.removedCount||0} clips naar prullenbak</summary>${job.breaks.map(x=>`<p>${time(x.start)} – ${time(x.end)} · ${esc(x.reason)} · ${x.confirmed?"Uitgesloten":"Controleer"}</p>`).join("")}</details>`:""}${rendering?`<progress max="${job.highlights}" value="${job.clipIds.length}"></progress>`:downloading?`<progress max="100" value="${job.downloadProgress}"></progress>`:''}${job.error?`<p class="problem">${esc(job.error)}</p>`:''}<details data-key="${job.id}"><summary>Verwerkingsstappen</summary>${job.events.map(event=>`<p>${esc(event.time.slice(11,19))} · ${esc(event.stage)} · ${esc(event.detail)}</p>`).join('')}</details>${planning}${active(job.status)&&['url','analyze','export','preview'].includes(job.type)?`<button data-cancel="${job.id}">Annuleren</button>`:''}${['failed','cancelled'].includes(job.status)&&job.type&&!['export','preview'].includes(job.type)?`<button data-retry="${job.id}">Opnieuw proberen</button>`:''}</article>`;
}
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
 $(target).innerHTML=`<div class="filterRow"><label>Sorteren<select name="sort"><option value="new">Nieuwste eerst</option><option value="old">Oudste eerst</option>${clip?'<option value="score">Hoogste score</option>':''}</select></label><label>Platform<select name="platform"><option value="">Alle</option><option>Lokaal</option><option>YouTube</option><option>TikTok</option><option>Twitch</option><option>Kick</option></select></label><label>Maker<input name="creator" type="search" placeholder="Alle makers"></label><label>Duur<select name="length"><option value="">Elke duur</option><option value="short">Tot 30 sec.</option><option value="long">Meer dan 30 sec.</option></select></label><label>Status<select name="status"><option value="">Alle</option><option value="running">Bezig</option><option value="done">Gereed</option><option value="failed">Mislukt</option>${clip?'<option value="favorite">Favorieten</option>':''}</select></label>${clip?'<label>Categorie<select name="category"><option value="">Alle</option><option>Funny</option><option>Shocking</option><option>Unexpected</option><option>Emotional</option><option>Argument</option><option>Reaction</option><option>Gaming</option><option>Storytime</option><option>Fail</option><option>Wholesome</option></select></label>':''}</div>`;
 $(target).addEventListener('input',renderCollections);
}
filters('#projectFilters',false);filters('#clipFilters',true);
function filtered(items,target,isClip){
 const value=name=>$(target+' [name='+name+']').value;
 const sort=value('sort'),platform=value('platform'),creator=value('creator').trim().toLowerCase(),length=value('length'),status=value('status');
 const jobBySource=new Map();
 for(const job of state.jobs)if(!jobBySource.has(job.sourceId))jobBySource.set(job.sourceId,job);
 const category=isClip&&value('category');
 const result=items.filter(item=>{
  if(isClip&&window.clipLibrary&&!window.clipLibrary.matches(item))return false;
  if(category&&!item.categories?.includes(category))return false;
  const src=isClip?source(item.sourceId):item;
  const duration=isClip?durationOf(item):src?.media?.duration;
  const current=isClip&&exported(item)?'done':jobBySource.get(src?.id)?.status;
  return (!platform||platform===(src?.platform||'Lokaal'))&&(!creator||(src?.creator||src?.owner||'').toLowerCase().includes(creator))&&(!length||(length==='short'?duration<=30:duration>30))&&(!status||(status==='favorite'?item.favorite:status===current||(status==='running'&&current==='queued')));
 });
 if(sort==='old')return result.reverse();
 return sort==='score'?result.sort((a,b)=>b.score-a.score):result;
}
function clipCard(clip){
 const src=source(clip.sourceId),available=exported(clip),original=safeUrl(src?.originalUrl);
 const description=clip.captions.find(segment=>segment.text.length>=8)?.text||src?.name||clip.title;
 const warnings=[...new Set([...(clip.warnings||[]),...(available?clip.export.warnings||[]:[])])];
 const hashtags='#TikTok'+(clip.layout==='split'?' #Gaming':'')+(src?.platform==='Twitch'?' #Twitch':'');
 return `<article class="clip">${available?`<video controls playsinline preload="none" poster="${clipUrl(clip,'thumbnail')}" src="${clipUrl(clip,'video')}?v=${clip.revision}"></video>`:'<div class="imagePlaceholder">Concept - nog geen actuele MP4</div>'}<div class="clipBody"><div class="heading"><span class="score" title="Selectiescore">${clip.score==null?'Eigen montage':clip.score+'<small>/100</small>'}</span><label class="selection"><input type="checkbox" data-select="${clip.id}" ${selected.has(clip.id)?'checked':''} > Selecteer</label></div><h3>${esc(clip.hookEnabled!==false&&clip.hook||clip.title)}</h3>${window.clipLibrary?.labels(clip.id)||''}<p>${esc(src?.platform||'Lokaal')} · ${esc(src?.creator||src?.owner||'')} · ${when(clip.created)}</p><p>${clip.monitorId?'Vanaf opname':'Bronpositie'} ${time(clip.liveStart??clip.start)} · ${Math.round(durationOf(clip))} sec.</p>${available&&clip.export.needsReview?'<p class="problem">Render controleren</p>':''}
 ${warnings.filter(w=>/watermerk/i.test(w)).map(w=>'<p class="problem">'+esc(w)+'</p>').join('')}
 ${clip.breakReview?`<p class="problem">${esc(clip.breakReview)}</p>`:""}<details data-key="${clip.id}"><summary>${clip.directDraft?"Montagegegevens":"Waarom geselecteerd?"}</summary><p>${esc(clip.explanation||'')}</p>${clip.selection5?'<p>Opening '+esc(clip.selection5.opening)+' · gesprekswaarde '+esc(clip.selection5.conversation)+' · leerbonus '+esc(clip.selection5.learned)+'</p>':''}<div class="actions">${[['keep','Sterk moment'],['reject','Niet leuk'],['clear','Wissen']].map(([value,label])=>`<button data-judge="${clip.id}" data-vote="${value}" aria-pressed="${clip.editorialFeedback?.momentVerdict===value}">${clip.editorialFeedback?.momentVerdict===value?'✓ ':''}${label}</button>`).join('')}</div>${clip.reviewVersion===4?`<p>Wending op ${esc(time(clip.peak-clip.start))} · ${esc(clip.turnEvidence)}</p>${clip.preference?`<p>Jouw eerdere beoordeling van dit type grap · ${clip.preference>0?"+":""}${esc(clip.preference)} punten</p>`:""}`:clip.components?`${reasons(clip)}<dl><dt>Audioverandering</dt><dd>${clip.components.audioChange??"—"}</dd><dt>Beeldverandering</dt><dd>${clip.components.visualChange}</dd><dt>Transcriptgelijkenis</dt><dd>${clip.components.semanticSimilarity??'—'}</dd></dl>`:""}<p>Titelvoorstel voor YouTube · ${esc(clip.title)}</p><p>Titelvoorstel voor TikTok · ${esc(clip.title.slice(0,75))}</p><p>${esc(description)} ${hashtags}</p>${warnings.length?`<p class="problem">${esc(warnings.join(' '))}</p>`:''}</details>
 <p>${available?(clip.layout==='speaker'&&clip.export.layout==='blur'?'Spreker onzeker · volledig beeld':clip.export.layout==='blur'?'Volledig beeld':clip.export.layout==='track'?'Gezichtsuitsnede':'MP4')+' · 1080 × 1920':'Nog niet geëxporteerd'}</p>
 <div class="actions"><button class="primary" data-edit="${clip.id}">Bewerken</button>${available?`<a href="${clipUrl(clip,'download')}">MP4 downloaden</a>`:''}${available?'<button data-rate="'+clip.id+'">Cijfers</button>':''}<button data-prepare="${clip.id}">Plaatsen</button></div><details><summary>Meer acties</summary><div class="actions"><button data-wmclip="${clip.id}">Watermerk</button>${Object.entries({hook:'Opening wijzigen',layout:'Herkadreren',timing:'Timing',captionStyle:'Stijl'}).map(([field,label])=>'<button data-edit="'+clip.id+'" data-focus="'+field+'">'+label+'</button>').join('')}<button data-favorite="${clip.id}" aria-pressed="${Boolean(clip.favorite)}">${clip.favorite?'★':'☆'} Favoriet</button><button data-export="${clip.id}">${available?'Opnieuw genereren':'MP4 exporteren'}</button><button data-trash="${clip.id}">Naar prullenbak</button><button data-rename="${clip.id}">Hernoemen</button><button data-duplicate="${clip.id}">Dupliceren</button>${clip.sourceComedy&&!clip.shortEnding?'<button data-recut="'+clip.id+'">'+(clip.recutOf?'Korter einde als kopie':'Opnieuw monteren als kopie')+'</button>':''}${original?`<a href="${original}" target="_blank" rel="noreferrer">Open origineel</a>`:''}</div></details></div></article>`;
}
function renderCollections(){
 if(!state)return;
 update('#sourceList',filtered(state.sources,'#projectFilters',false).map(item=>projectCard(item)).join('')||'<p>Geen projecten gevonden.</p>');
 window.renderMine?.();window.clipLibrary?.sync();
 const clips=filtered(state.clips,'#clipFilters',true);
 renderGrid($('#clips'),clips);
 window.clipLibrary?.counts(clips);
 if(!window.clipLibrary)$('#downloadAll').textContent=selected.size?'Download selectie ('+selected.size+')':'Download alles';
}
function renderGrid(library,clips){
 const existing=new Map([...library.children].map(element=>[element.dataset.clip,element]));
 if(!clips.length)update('#clips',$('#roundFilter').value?'<p>Nog geen zichtbare clips in deze ronde. Bekijk de voortgang hierboven of controleer je filters.</p>':state.clips.length?'<p>Geen montages gevonden. Wis de filters of zoekopdracht.</p>':'<p>Nog geen montages. Open Bronvideo’s en kies Maak een Short.</p>');
 else{
  for(const [id,element] of existing)if(!clips.some(clip=>clip.id===id)){element.remove();existing.delete(id);}
  clips.forEach((clip,index)=>{
   const html=clipCard(clip);
   let element=existing.get(clip.id);
   if(!element || (element.rendered!==html && (element.querySelector('video')?.paused!==false||!exported(clip)))){
    const template=document.createElement('template');template.innerHTML=html;
    const refreshed=template.content.firstElementChild;
    refreshed.rendered=html;refreshed.dataset.clip=clip.id;
    if(element?.querySelector('details')?.open)refreshed.querySelector('details').open=true;
    if(element)element.replaceWith(refreshed);
    element=refreshed;
   }
   const current=library.children[index];
   if(current!==element)library.insertBefore(element,current||null);
  });
  library.rendered=null;
 }
}
$('#comedyGo').onclick=async function(){
 this.disabled=true;
 try{
  const {ids,roundId}=await post('/api/comedy-batch',{});
  $('#comedyStatus').textContent=ids.length+' opnames in de wachtrij.';
  await refresh();
  if(!state.jobs.some(job=>job.roundId===roundId))await refresh();
  $('#clearFilters').click();
  $('#roundFilter').value=roundId;
  renderCollections();
  location.hash='library';
 }catch(error){$('#comedyStatus').textContent=error.message}
 finally{this.disabled=false}
};
async function refresh(){
 if(refreshing)return refreshing;
 refreshing=(async()=>{
  state=await api('/api/state');
  window.dispatchEvent(new Event('cv-state'));
  const queueCount=state.jobs.filter(j=>active(j.status)).length;
  $('#progressLink').textContent=queueCount?'Wachtrij · '+queueCount:'Wachtrij';
  const pending=state.jobs?.find(j=>j.id===pendingImport);
  if(pending?.status==='done'){pendingImport=null;
   $('#recognized').textContent=pending.prepareOnly?'Lokale video gereed.':pending.clipIds.length?pending.clipIds.length+' clips gerenderd.':'Geen geschikt hoogtepunt gevonden. Je kunt de bron zelf bewerken.';
   if(['','#create','#home'].includes(location.hash)){
    if(pending.prepareOnly)queueMicrotask(()=>quickOpen(pending.sourceId).catch(error));
    else if(pending.clipIds.length)location.hash='library';
    else if(pending.sourceId){location.hash='create';showSource(pending.sourceId);}
   }}
  if(pending&&['cancelled','failed'].includes(pending.status)){pendingImport=null;recoverLink(pending.url,pending.error||'Import gestopt.',pending.prepareOnly);}
  $('#generate').disabled=$('#prepareLink').disabled=Boolean(pendingImport);
  update('#importProgress',pending&&active(pending.status)?jobCard(pending):'');
  const compatible=Array.isArray(state.monitors);
  for(const key of ['monitors','downloads','jobs','sources','clips'])if(!Array.isArray(state[key]))state[key]=[];
  if(!compatible&&location.port==='3210'){location.replace('http://127.0.0.1:3212/'+location.hash);return;}
  const current=state.monitors.filter(item=>item.active??active(item.status));
  update('#recentProjects',state.sources.slice(0,3).map(item=>projectCard(item,true)).join('')||'<p>Je recente projecten verschijnen hier.</p>');
  update('#recentClips',state.clips.filter(exported).slice(0,3).map(clip=>`<button class="project" data-edit="${esc(clip.id)}">${image(clipUrl(clip,'thumbnail'))}<div><small>${clip.score==null?"Eigen montage":clip.score+"/100"} · ${when(clip.created)}</small><h3>${esc(clip.hook||clip.title)}</h3></div></button>`).join('')||'<p>Hier verschijnen je eerste clips.</p>');
  update('#monitors',state.monitors.filter(item=>!item.watchlist).map(monitorCard).join('')||'<p>Start monitoring met een stream- of kanaallink.</p>');
  update('#allJobs',state.jobs.map(jobCard).join('')||'<p>Er staat niets in de wachtrij.</p>');
  const running=state.jobs.filter(j=>active(j.status)&&j.id!==pendingImport);
  $('#currentWork').hidden=!running.length;
  update('#jobs',running.slice(0,3).map(jobCard).join(''));
  update('#downloads',state.downloads.map(download=>'<p>'+when(download.created)+' · '+download.ids.length+' clip(s)</p>').join('')||'<p>Er zijn nog geen downloads.</p>');
  update('#history',state.jobs.slice(0,50).map(jobCard).join('')||'<p>Er zijn nog geen taken.</p>');
  const storage=state.storage;
  update('#watchlist',state.monitors.filter(item=>item.watchlist).map(monitorCard).join('')||'<p>Er staan geen kanalen op de volglijst.</p>');
  $('#liveSummary').textContent=`Actieve monitors: ${current.length}${storage?' · '+gib(storage.freeBytes)+' vrij · '+gib(storage.writableBytes)+' beschikbaar voor verwerking':''}`;
  $('#hardware').textContent=`${state.hardware.threads} threads · ${state.hardware.ramGB.toFixed(1)} GB RAM · ${gib(state.storageBytes)} projectopslag${storage?' · '+gib(storage.freeBytes)+' vrij op schijf':''} · ${state.capabilities.urls?'Linkverwerking beschikbaar':'Installeer yt-dlp met npm run setup'}`;
  if(state.settings&&!resourceFormReady){
   const fields=$('#resourceForm').elements;
   fields.cpuThreads.max=state.hardware.threads;
   for(const name of ['reserveGiB','maxStorageGiB','cpuThreads','channels','bufferMinutes'])fields[name].value=state.settings[name]??10;
   fields.mode.value=state.settings.mode||'balanced';fields.skipBreaks.checked=state.settings.skipBreaks!==false;fields.gpu.checked=state.settings.gpu;resourceFormReady=true;
  }
  renderCollections();
  if(typeof refreshBrowser==='function')refreshBrowser();
  if(typeof cinematicStudio!=='undefined')cinematicStudio.refresh();
 })();
 try{await refreshing;}finally{refreshing=null;}
}
let lookupTimer,pendingImport,prepared,inputVersion=0;
function showSource(id){
 const item=source(id);
 if(!item)throw Error('Open de bron opnieuw via Projecten.');
 prepared=id;
 $('#prepare').hidden=false;
 $('#originName').textContent=item.name;
 $('#originInfo').textContent=[item.platform||'Lokaal',item.creator,time(item.media.duration),item.media.width&&item.media.height?item.media.width+'×'+item.media.height:'',item.media.fps?item.media.fps+' fps':'',item.media.audio===false?'Zonder audio':''].filter(Boolean).join(' · ');
 const originLink=safeUrl(item.originalUrl||item.url);
 if(originLink)$('#originInfo').insertAdjacentHTML('beforeend',' · <a href="'+originLink+'" target="_blank" rel="noopener noreferrer">Oorspronkelijke bron</a>');
 $('#originError').textContent='';
 $('#directActions').innerHTML=directButtons(id,true);
 playSource($('#originVideo'),item,$('#originError'));
 updateStyle();
 if(location.hash==='#create')$('#prepare').scrollIntoView?.({block:'center'});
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
 try{await post('/api/sources/'+prepared+'/analyze',options());$('#originVideo').pause();location.hash='queue';}
 finally{button.disabled=false;}
});
$('#clearUrl').onclick=()=>{
 const input=$('#url');input.value='';input.dispatchEvent(new Event('input'));input.focus();
};
$('#url').addEventListener('input',()=>{
 inputVersion++;pendingImport=null;
 $('#generate').disabled=$('#prepareLink').disabled=false;
 $('#importProgress').replaceChildren();$('#downloadStatus').replaceChildren();
 $('#downloadUrl').disabled=false;$('#downloadUrl').textContent='Downloaden';
 $('#prepare').hidden=true;$('#originVideo').pause();
 $('#platformPreview').replaceChildren();$('#recovery').hidden=true;clearTimeout(lookupTimer);lookup?.abort();recognized=null;$('#recognized').textContent='';
 const url=$('#url').value;
 if(!url)return;
 const controller=new AbortController();lookup=controller;
 lookupTimer=setTimeout(async()=>{
  try{
   const match=await post('/api/urls/recognize',{url},controller.signal);
   if(controller.signal.aborted)return;
   offerPreview(match);recognized=match;$('#recognized').textContent=match.platform+' · Videogegevens ophalen…';
   const meta=await post('/api/urls/inspect',{url},controller.signal);
   if(controller.signal.aborted)return;
   if(match.kind==='shortlink')offerPreview(meta);
   recognized=meta;
   $('#recognized').innerHTML=`<div class="metadata">${image(thumbnail(meta))}<div><small>${esc(meta.platform)} · ${esc(statuses[meta.liveStatus])} ${meta.duration?'· '+time(meta.duration):''}</small><strong>${esc(meta.title)}</strong><small>${esc(meta.creator)}</small><small>${esc([meta.width&&meta.height?meta.width+'×'+meta.height:'',meta.published?.slice(0,10),Number.isFinite(meta.views)?meta.views.toLocaleString('nl-NL')+' weergaven':'',meta.audioLanguages?.length?'Audio '+meta.audioLanguages.join(', '):'',meta.subtitleLanguages?.length?'Ondertitels '+meta.subtitleLanguages.join(', '):'',meta.autoCaptionLanguages?.length?meta.autoCaptionLanguages.length+' automatische ondertiteltalen':''].filter(Boolean).join(' · '))}</small></div></div>`;
  }catch(problem){if(!controller.signal.aborted)$('#recognized').textContent=recognized?'Geen aanvullende gegevens beschikbaar. Je kunt de import proberen.':problem.message;}
 },400);
});
async function submit(event,work){
 event.preventDefault();$('#error').hidden=true;
 const button=event.submitter; if(button)button.disabled=true;
 try{await work();await refresh();}catch(problem){error(problem);}finally{if(button)button.disabled=['generate','prepareLink'].includes(button.id)&&!!pendingImport;}
}
$('#linkForm').onsubmit=event=>submit(event,async()=>{
 if(pendingImport)return;
 const version=++inputVersion;
 $('#downloadUrl').disabled=false;
 const url=$('#url').value;
 const prepareOnly=event.submitter?.id==='prepareLink';
 lookup?.abort();clearTimeout(lookupTimer);
 const controller=lookup=new AbortController();
 const match=recognized||await post('/api/urls/recognize',{url},controller.signal).catch(e=>{if(!controller.signal.aborted)throw e});
 if(version!==inputVersion)return;
 const meta=match.liveStatus||match.kind==='channel'?match:await post('/api/urls/inspect',{url},controller.signal).catch(()=>match);
 if(version!==inputVersion)return;
 if(meta.kind==='channel'||['live','offline','upcoming'].includes(meta.liveStatus)){
  $('#liveUrl').value=meta.url;liveChoice();
  if(!prepareOnly)await post('/api/monitors',{...options(),url:meta.url,minutes:null,watchlist:false});
  if(version===inputVersion)location.hash='live';
  return;
 }
 $('#platformPreview').replaceChildren();
 $('#recognized').textContent='Video importeren…';
 const job=await post('/api/urls/generate',{...options(),url:meta.url,prepareOnly}).catch(e=>{if(version===inputVersion)throw e});
 if(version!==inputVersion)return;
 $('#recognized').textContent=meta.platform+' · '+(meta.title||meta.url);
 $('#recovery').hidden=true;
 pendingImport=job.id;$('#prepare').hidden=true;$('#originVideo').pause();
});
function isRecording(value){
 try{const u=new URL(value);return /^(?:(?:www|m)\.)?twitch\.tv$/i.test(u.hostname)&&/^\/videos\/\d+\/?$/.test(u.pathname)}catch{return false}
}
function monitorDuration(){
 const value=$('#minutes').value;
 if(value==='custom'){
  if(!$('#customMinutes').reportValidity())throw Error('Vul de aangepaste monitoringduur in.');
  return Number($('#customMinutes').value);
 }
 return value?Number(value):null;
}
function liveChoice(){
 const vod=isRecording($('#liveUrl').value)
 $('#liveForm button').textContent=vod?'Genereer clips uit opname':'Start monitoring'
 $('#minutes').disabled=vod
 $('#minutes').parentElement.hidden=vod
 const custom=!vod&&$('#minutes').value==='custom';
 $('#customDuration').hidden=!custom;
 $('#customMinutes').disabled=!custom;
}
$('#liveUrl').addEventListener('input',liveChoice);
$('#minutes').addEventListener('change',liveChoice);
$('#liveForm').onsubmit=event=>submit(event,async()=>{
 const url=$('#liveUrl').value.trim()
 if(isRecording(url)){
  await post('/api/urls/generate',{...options(),url})
  location.hash='create';$('#url').value=url;recognized=null;$('#recognized').textContent='Twitch-opname toegevoegd. Volg de voortgang bij Wachtrij.'
 }else await post('/api/monitors',{...options(),url,minutes:monitorDuration()})
});
liveChoice();
$('#import').onsubmit=event=>submit(event,async()=>{
 pendingImport=null;
 $('#uploadStatus').textContent='Importeren…';
 try{
  const result=await api('/api/sources',{method:'POST',body:new FormData(event.target)});
  $('#recovery').hidden=true;
  $('#recognized').textContent='';
  await freshState();window.autoShort(result.id);$('#uploadStatus').textContent='Bron geladen.';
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
 if(data.edit){
  studioOpen(data.edit);
  if(data.focus)requestAnimationFrame(()=>{
   const control=data.focus==='timing'?$('#segmentStart'):$('[data-setting="'+data.focus+'"]');
   const group=control.closest('details');if(group)group.open=true;
   control.focus();
  });
  return;
 }
 const action=data.judge?()=>post('/api/five/feedback',{id:data.judge,verdict:data.vote}):data.stop?()=>post('/api/monitors/'+data.stop+'/stop',{}):
 data.restart?()=>{const monitor=state.monitors.find(item=>item.id===data.restart);return post('/api/monitors',{...monitor.options,url:monitor.url,minutes:monitor.minutes,watchlist:monitor.watchlist});}:
 data.analyze?()=>{location.hash='create';pendingImport=null;showSource(data.analyze);}:
 data.order?()=>post('/api/jobs/'+data.job+'/order',{action:data.order}):
 data.cancel?()=>post('/api/jobs/'+data.cancel+'/cancel',{}):
 data.retry?async()=>{const job=await post('/api/jobs/'+data.retry+'/retry',{});if(job.type==='url')pendingImport=job.id;}:
 data.favorite?()=>post('/api/clips/'+data.favorite+'/favorite',{}):
 data.export?()=>post('/api/clips/'+data.export+'/export',{}):
 null;
 if(!action)return;
 button.disabled=true;
 try{await action();await refresh();}catch(problem){error(problem);}finally{button.disabled=false;}
});
$('#downloadAll').onclick=()=>{
 const ids=window.clipLibrary.downloadIds();
 if(ids.length)location.href='/api/downloads?ids='+encodeURIComponent(ids.join(','));
};
$('#resourceForm').onsubmit=event=>submit(event,async()=>{
 const fields=event.target.elements;
 const values=Object.fromEntries(['reserveGiB','maxStorageGiB','cpuThreads','channels','bufferMinutes'].map(name=>[name,Number(fields[name].value)]));
 await api('/api/settings',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({...values,mode:fields.mode.value,skipBreaks:fields.skipBreaks.checked,gpu:fields.gpu.checked})});
 resourceFormReady=false;
});
window.addEventListener('DOMContentLoaded',()=>{refresh().catch(error);setInterval(()=>refresh().catch(error),2000);},{once:true});

