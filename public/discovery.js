(()=>{
 const links=$('#discoverLinks'),batch=$('#discoverBatch'),detail=$('#discoverDetail'),grid=$('#discoverResults'),status=$('#discoverStatus'),more=$('#moreViral');
 const search=$('#discoverSearch'),providers=$('#discoverProviders');
 search.onsubmit=event=>{event.preventDefault();load()};
 search.onreset=()=>setTimeout(load,0);
 const identifier=x=>x.platform+':'+x.id;
 let busy=false,items=[],offset=0,loading=0,detailRequest,importing=false;
 const number=new Intl.NumberFormat('nl-NL');
 const date=new Intl.DateTimeFormat('nl-NL',{dateStyle:'long'});
 const relative=new Intl.RelativeTimeFormat('nl-NL',{numeric:'always'});
 const refreshMs=15*60000, recentMs=7*86400000;
 let timer,lastRecentFetch=0,lastSuccessfulAt,newIds=new Set(),shownFeed;
 const refreshButton=$('#viralRefresh'),sourcePanel=$('#viralSources'),sourceChecks=$('#viralSourceChecks');
 const checkNames={ok:'Gecontroleerd',empty:'Geen resultaat',rate_limit:'Limiet bereikt',outage:'Onbereikbaar',
  timeout:'Time-out',budget:'Controlebudget verstreken',access:'Toegang geweigerd',not_found:'Pagina of kanaal ontbreekt',format:'Onbekend formaat',auth:'Koppeling geweigerd'};
 function paintSources(diagnostics){
  sourceChecks.replaceChildren();
  for(const [platform,source] of Object.entries(diagnostics||{})){
   const section=document.createElement('details'),summary=document.createElement('summary');
   summary.textContent=platform+' · '+source.count+' gevonden · '+source.shown+' getoond'+
    (source.retained?' ('+source.retained+' behouden)':'')+' · '+source.message;
   section.dataset.platform=platform;
   if(platform==='Twitch'){
    sourceChecks.dataset.twitch=source.status;
    if(connected&&source.status==='missing')continue;
   }
   section.append(summary);
   const detail=document.createElement('p');
   detail.textContent=source.succeeded+' van '+source.checked+' controles geslaagd.'+
    (source.lastSuccessfulAt?' Laatste succesvolle controle: '+when(source.lastSuccessfulAt)+'.':'');
   section.append(detail);
   for(const failure of source.failures||[]){
    const row=document.createElement('p');row.textContent=failure.count+' · '+failure.message;section.append(row);
   }
   if(source.checks?.length){
    const checks=document.createElement('ul');
    for(const check of source.checks){
     const row=document.createElement('li');
     row.textContent=[check.source,check.stage,check.id,checkNames[check.status],check.count+(check.count===1?' resultaat':' resultaten')].filter(Boolean).join(' · ');
     checks.append(row);
    }
    section.append(checks);
   }
   if(source.failures?.length){
    const retry=document.createElement('button');
    retry.type='button';retry.textContent='Bronnen opnieuw controleren';
    retry.onclick=()=>load('1');
    section.append(retry);
   }
   sourceChecks.append(section);
  }
 }
 const twitchButton=$('#testViralTwitch'),twitchStatus=$('#viralTwitchStatus');
 $('#helixConnect').onclick=async e=>{
  const button=e.currentTarget;button.disabled=true;
  twitchStatus.textContent='Twitch controleren…';
  try{
   await post('/api/twitch/connect',{clientId:$('#helixId').value.trim(),secret:$('#helixSecret').value.trim()});
   await twitchButton.onclick();
   if(search.elements.feed.value==='popular')void load('1');
  }catch(err){twitchStatus.textContent=err.message}
  finally{$('#helixSecret').value='';button.disabled=false}
 };
 const badge=$('#twitchState'),summary=$('#twitchSummary'),back=$('#backViral');
 let connected=false;
 badge.onclick=()=>{
  if(sourcePanel.hidden)back.click();
  sourcePanel.open=true;summary.parentElement.open=true;summary.scrollIntoView({block:'center'});
 };
 function selectFeed(creator){
  search.elements.platform.value=creator?'Twitch':'';
  search.elements.creator.value=creator;
  search.elements.feed.value=creator?'provider':'popular';
  search.elements.sort.value=creator?'published':'';
  back.hidden=!creator;$('#savedClips').textContent='Opgeslagen';
  void load();
 }
 $('#twitchBrowse').onsubmit=e=>{e.preventDefault();selectFeed(e.currentTarget.querySelector('input').value.replace(/^@/,''))};
 back.onclick=()=>selectFeed('');
 twitchButton.onclick=async()=>{
  twitchButton.disabled=true;twitchStatus.textContent='Helix controleren?';
  try{
   const data=await api('/api/viral/twitch/test');
   connected=data.status==='ok';
   badge.textContent=connected?'Twitch · Verbonden':data.status==='missing'?'Twitch instellen':'Twitch controleren';
   summary.textContent=connected?'Twitch · Verbonden · Gegevens wijzigen':'Twitch instellen';
   twitchStatus.textContent=data.message;
   if(connected&&sourceChecks.dataset.twitch==='missing')sourceChecks.querySelector('[data-platform="Twitch"]')?.remove();
  }
  catch{badge.textContent='Twitch-status onbekend';twitchStatus.textContent='Verbindingstest mislukt. Controleer of de lokale studio bereikbaar is.';}
  finally{twitchButton.disabled=false;}
 };
 function isRecent(item){
  const at=Date.parse(item.published),now=Date.now();
  return Boolean(item.category)&&at<=now&&now-at<=recentMs;
 }
 function published(item){
  const at=Date.parse(item.published);
  if(!Number.isFinite(at))return '';
  const hours=Math.max(0,Math.floor((Date.now()-at)/3600000));
  const minutes=Math.max(0,Math.floor((Date.now()-at)/60000));
  const age=hours>=24?relative.format(-Math.floor(hours/24),'day'):
   hours>=1?relative.format(-hours,'hour'):minutes?relative.format(-minutes,'minute'):'Zojuist';
  return age+' · Geplaatst op '+date.format(at);
 }
 function matchesSource(s,item){
  return [s.originalUrl,s.url,s.attributionUrl].some(url=>{
   if(!url)return false;
   if(url===item.url)return true;
   if(item.platform!=='YouTube')return false;
   try{
    const videoId=value=>{
     const ref=new URL(value);
     if(ref.hostname==='youtu.be')return ref.pathname.split('/')[1];
     if(!/^(?:(?:www|m)\.)?youtube\.com$/.test(ref.hostname))return null;
     const [,kind,id]=ref.pathname.split('/');
     return kind==='watch'?ref.searchParams.get('v'):['shorts','live','embed'].includes(kind)?id:null;
    };
    const id=videoId(item.url);
    return /^[\w-]{11}$/.test(id||'')&&videoId(url)===id;
   }catch{return false;}
  });
 }
 const linked=item=>state?.sources?.find(s=>s.media&&!s.watermarkParent&&matchesSource(s,item)&&!s.missing);
 const missingSource=item=>state?.sources?.find(s=>s.missing&&!s.watermarkParent&&matchesSource(s,item));
 const availability=item=>linked(item)?'Lokaal beschikbaar':
  missingSource(item)?'Lokaal bestand ontbreekt':twitchSlug(item)?'Twitch · Voorbeeld en download':'Alleen link';
 const viewCount=item=>Number.isFinite(item.views)?number.format(item.views)+' weergaven':'Weergaven onbekend';
 const contextFor=item=>[item.category,item.platform,item.creator,published(item),viewCount(item)].filter(Boolean);
 function next(){
  for(const item of items.slice(offset,offset+24)){
   const i=offset++,card=document.createElement('article');
   card.className='viralCard';card.dataset.index=i;
   card.innerHTML='<button data-look="'+i+'" class="viralPoster" aria-label="Bekijk '+esc(item.title)+'"><span>'+esc(item.creator)+'</span>'+
    (safeUrl(item.thumbnail)?'<img referrerpolicy="no-referrer" loading="lazy" src="'+safeUrl(item.thumbnail)+'" alt="">':'')+
    '<span class="platformName">'+esc(item.platform)+'</span><span class="viralPlay" aria-hidden="true">&#9654;</span></button>'+
    '<div class="viralBody"><small>'+esc([item.category,item.platform,item.creator].filter(Boolean).join(' · '))+'</small>'+
    '<h3>'+esc(item.title||item.creator)+'</h3><small>'+esc([published(item),viewCount(item)].filter(Boolean).join(' · '))+'</small>'+
    (shownFeed==='popular'&&newIds.has(identifier(item))?'<p class="viralBadge">Nieuw</p>':'')+
    (item.retained?'<p class="viralBadge">Eerder gecontroleerd</p>':'')+
    (item.badge?'<p class="viralBadge">'+esc(item.badge)+'</p>':'')+
    '<p>'+availability(item)+'</p><div>'+(downloadable(item)?'<button data-get="'+i+'">Downloaden</button>':'')+'<button data-look="'+i+'">Voorbeeld openen</button><button data-saveviral="'+i+'">Link opslaan</button></div></div>';
   const img=card.querySelector('img');if(img)img.onerror=()=>img.remove();
   grid.append(card);
  }
  more.hidden=offset>=items.length;
 }
 function paintItems(nextItems){
  items=nextItems;offset=0;grid.replaceChildren();next();
 }
 async function load(refreshMode){
  const ticket=++loading;
  const params=new URLSearchParams(new FormData(search));
  const feed=search.elements.feed.value||'popular';
  const recent=feed==='popular';
  sourcePanel.hidden=!recent;
  if(shownFeed!==feed){paintItems([]);shownFeed=feed;}
  refreshButton.disabled=recent;
  refreshButton.textContent=recent?'Bronnen controleren?':'Vernieuwen';
  status.textContent=recent?'Recente clips ophalen…':'Opgeslagen of openbare clips ophalen…';
  if(feed==='saved')params.set('savedOnly','1');
  if(refreshMode&&recent)params.set('refresh',refreshMode);
  let progress;
  if(recent&&!items.length){
   const check=async()=>{
    if(ticket!==loading||location.hash!=='#discover')return;
    const partial=await api('/api/viral?partial=1').catch(()=>null);
    if(ticket!==loading||!progress||location.hash!=='#discover')return;
    const ready=partial?.items?.filter(isRecent)||[];
    if(ready.length){
     paintItems(ready);
     status.textContent=ready.length+' clips beschikbaar · overige bronnen controleren…';
    }else progress=setTimeout(check,4000);
   };
   progress=setTimeout(check,4000);
  }
  try{
   const data=await api((recent?'/api/viral?':'/api/discovery?')+params);
   if(ticket!==loading)return;
   providers.textContent=[...Object.values(data.providers||{}),...(data.errors||[])].join(' · ');
   if(recent){
    newIds=new Set(data.newIds||[]);
    paintSources(data.diagnostics);
   }
   paintItems(recent?(data.items||[]).filter(isRecent):data.items||[]);
   if(!recent){
    status.textContent=feed==='provider'&&search.elements.platform.value==='Twitch'?
     (data.errors?.join(' ')||items.length+' Twitch-clips van '+search.elements.creator.value):
     items.length?items.length+' clips':'Geen openbare of opgeslagen clips gevonden.';
    return;
   }
   lastRecentFetch=Date.now();
   lastSuccessfulAt=data.lastSuccessfulAt||lastSuccessfulAt;
   const missing=['Streams','Films','Series'].filter(category=>!items.some(item=>item.category===category));
   const added=data.added||0;
   status.textContent=[
    items.length?items.length+' bevestigde recente clips':'Geen bevestigde clips uit de afgelopen 7 dagen beschikbaar.',
    refreshMode&&data.successful?(added?added+(added===1?' nieuwe clip toegevoegd':' nieuwe clips toegevoegd'):'Geen nieuwe clips gevonden in de bereikbare bronnen.'):null,
    data.successful===false?'Vernieuwen kon geen bron bevestigen. Beschikbare eerdere resultaten blijven zichtbaar.':null,
    lastSuccessfulAt?'Laatste succesvolle controle '+when(lastSuccessfulAt):null,
    missing.length?'Geen bevestigde clips voor '+missing.join(', ')+'.':null,
    ...(!data.diagnostics?Object.values(data.sources||{}):[])
   ].filter(Boolean).join(' ? ');
  }catch(e){
   if(ticket!==loading)return;
   if(recent){
    paintItems(items.filter(isRecent));
    lastRecentFetch=Date.now();
   }
   status.textContent=recent?'Clips ophalen mislukt. Eerdere recente resultaten blijven zichtbaar.'+
    (lastSuccessfulAt?' Laatste succesvolle controle '+when(lastSuccessfulAt)+'.':''):'Clips ophalen mislukt.';
  }finally{
   clearTimeout(progress);progress=null;
   if(ticket===loading){refreshButton.disabled=false;refreshButton.textContent='Vernieuwen';}
  }
 }
 async function editSource(id,mode='edit'){
  if(!state||!source(id))await refresh();
  if(!source(id))throw Error('Bron niet gevonden. Controleer de import bij Projecten.');
  if(mode==='download')return window.downloadSource(source(id));
  if(mode==='mark'){window.openWatermarkSource(id);return}
  if(typeof quickOpen==='function'){
   const draft=state.clips.find(c=>c.directDraft&&c.sourceId===id);
   return draft?studioOpen(draft.id):quickOpen(id);
  }
  if(source(id).media.duration>180){location.hash='create';showSource(id);return}
  const version=await fetch('/api/studio-version',{cache:'no-store'});
  if(!version.ok){
   const existing=state.clips.find(c=>c.sourceId===id);
   if(existing){studioOpen(existing.id);return}
   location.hash='create';showSource(id);
   $('#originError').textContent='De video is binnen. Herstart CLIPVERSE voor direct bewerken of kies nu Clips genereren.';
   return;
  }
  const draft=await post('/api/sources/'+id+'/draft',{});
  if(refreshing)await refreshing;
  await refresh();
  if(!state.clips.some(c=>c.id===draft.id))throw Error('Concept kon niet worden geladen.');
  studioOpen(draft.id);
 }
 function twitchSlug(item){
  return item.platform==='Twitch'&&/^clip-[\w-]{1,150}$/.test(item.id)?item.id.slice(5):null;
 }
 function downloadable(item){
  return ['YouTube','TikTok'].includes(item.platform)||Boolean(twitchSlug(item));
 }
 function show(item){
  const slug=twitchSlug(item);
  if(slug)item={...item,preview:'https://clips.twitch.tv/embed?clip='+slug};
  if(importing){detail.scrollIntoView?.();return}
  detail.hidden=false;
  const saved=linked(item),missing=missingSource(item);
  detail.innerHTML='<div class="viralDetail"><div class="discovery-embed"></div><div><button data-close>Sluiten ×</button><h2 id="discoverTitle">'+esc(item.title||item.creator||item.platform)+'</h2><p>'+esc(item.creator||item.platform)+'</p><p><a target="_blank" rel="noopener noreferrer" href="'+safeUrl(item.url)+'">Open originele video ↗</a></p><p data-preview-info>'+availability(item)+'</p><p>Toestemming: '+(saved?.authorization==='user-confirmed'||saved?.authorized===true?'Bevestigd door gebruiker':'Niet vastgelegd')+'</p><div class="actions">'+(saved||downloadable(item)?'<button data-mode="short">Automontage 9:16</button>':'')+(saved?'<button data-mode="edit">Bewerken</button><button data-mode="mark">Watermerk</button><button data-mode="download">Downloaden</button><button data-mode="place">Plaatsing voorbereiden</button>':downloadable(item)?'<button class="primary" data-mode="download">Downloaden</button>':'')+'<button data-save>Link opslaan</button></div><p data-note role="status"></p><button data-file>Eigen bestand koppelen</button></div></div>';
  if(missing&&!saved)detail.querySelector('[data-file]').textContent='Bestand opnieuw koppelen';
  const context=document.createElement('p');
  context.textContent=[...contextFor(item),item.ranking,item.classification,item.language,...(item.notes||[])].filter(Boolean).join(' · ');
  detail.querySelector('h2').after(context);
  const area=detail.querySelector('.discovery-embed'),info=detail.querySelector('[data-preview-info]');
  function playLocal(id){
   const video=document.createElement('video');
   video.controls=true;video.playsInline=true;video.preload='metadata';
   video.style.cssText='width:100%;max-height:65vh;background:#080810;border-radius:12px';
   video.onerror=()=>{info.textContent='Deze lokale video kan niet worden afgespeeld. Open het origineel of kies een ander bestand.'};
   video.src='/api/sources/'+encodeURIComponent(id)+'/video';
   area.replaceChildren(video);
   info.textContent='Lokaal beschikbaar';
  }
  const clipPreview=/^https:\/\/clips\.twitch\.tv\/embed\?clip=[\w-]+$/.test(item.preview);
  const kickPreview=item.platform==='Kick'&&item.preview===item.url&&
   /^https:\/\/kick\.com\/[\w-]+\/clips\/clip_[\w-]+$/.test(item.preview);
  if(saved)playLocal(saved.id);else if(/^https:\/\/www\.(youtube-nocookie\.com\/embed\/[\w-]{11}|tiktok\.com\/player\/v1\/\d+)$/.test(item.preview)||clipPreview||kickPreview){
   const frame=document.createElement('iframe');
   frame.title='Preview '+item.platform;
   frame.src=clipPreview?item.preview+'&parent='+encodeURIComponent(location.hostname)+'&autoplay=false':item.preview;
   frame.allowFullscreen=true;
   if(clipPreview){
    frame.style.cssText='width:100%;aspect-ratio:16/9;min-height:240px;border:0';
    frame.allow='autoplay; fullscreen; picture-in-picture';
    const local=document.createElement('button');
    local.dataset.mode='watch';local.textContent='Geen beeld? Lokaal afspelen';
    info.after(local);
   }
   frame.referrerPolicy='strict-origin-when-cross-origin';
   if(item.platform==='TikTok'){
    const watch=document.createElement('button');watch.dataset.mode='watch';watch.textContent='Video ophalen en hier kijken';watch.className='primary'
    const embed=document.createElement('button');embed.type='button';embed.textContent='TikTok-speler openen';embed.onclick=()=>area.replaceChildren(frame)
    area.append(watch,embed)
   }else area.append(frame);
  }
  detail.scrollIntoView?.({block:'start'});
  detail.onclick=async e=>{
   const b=e.target.closest('button');if(!b)return;
   const msg=detail.querySelector('[data-note]');
   if(b.hasAttribute('data-close')){if(!importing){detail.replaceChildren();detail.hidden=true}return}
   if(b.hasAttribute('data-file')){
    if(missing&&!linked(item))window.relinkClipSource(missing.id);
    else window.addOwnClip(item,true);
    return;
   }
   if(importing)return;
   b.disabled=true;
   try{
    if(b.hasAttribute('data-save')){await post('/api/discovery/save',{url:item.url,referenceOnly:true});msg.textContent='Link opgeslagen in Mijn clips.';await freshState();return}
    if(!b.dataset.mode||importing)return;
    const existing=linked(item);
    if(b.dataset.mode==='short'){
     importing=true;
     const clip=existing||await window.obtainVideo(item.url,msg);
     if(clip)window.autoShort(clip.id);
     return;
    }
    if(b.dataset.mode==='watch'){
     importing=true;
     const clip=existing||await window.obtainVideo(item.url,msg);
     if(clip&&location.hash==='#discover'){importing=false;show(item);detail.querySelector('video')?.play().catch(()=>{})}
     return;
    }
    if(!existing&&b.dataset.mode==='download'){
     importing=true;
     const result=await window.obtainVideo(item.url,msg);
     if(result){importing=false;show(item);window.downloadSource(result)}
     return;
    }
    if(!existing)throw Error('Koppel eerst het lokale bestand.');
    if(b.dataset.mode==='place')return await window.prepareClip({id:existing.id});
    await editSource(existing.id,b.dataset.mode);
   }catch(err){msg.textContent=err.message;if(b.dataset.mode)b.textContent='Opnieuw proberen'}finally{if(b.dataset.mode)importing=false;b.disabled=false}
  };
 }
 grid.onclick=e=>{
  const b=e.target.closest('button');
  if(!b){const card=e.target.closest('.viralCard');if(card)show(items[card.dataset.index]);return}
  if(b.dataset.get!==undefined){
   if(importing)return;
   show(items[b.dataset.get]);
   detail.querySelector('[data-mode="download"]').click();
   return;
  }
  if(b.dataset.saveviral!==undefined){
   b.disabled=true;
   post('/api/discovery/save',{url:items[b.dataset.saveviral].url,referenceOnly:true})
    .then(()=>{b.textContent='Link opgeslagen';return freshState()})
    .catch(problem=>{status.textContent=problem.message})
    .finally(()=>{b.disabled=false});
   return;
  }
  if(b.dataset.look!==undefined)show(items[b.dataset.look]);
 };
 $('#savedClips').onclick=()=>{
  if(!back.hidden){back.hidden=true;search.elements.platform.value='';search.elements.creator.value='';search.elements.sort.value=''}
  const saved=search.elements.feed.value==='saved';
  search.elements.feed.value=saved?'popular':'saved';
  $('#savedClips').textContent=saved?'Opgeslagen':'Terug naar viral clips';
  paintItems([]);load();
 };
 more.onclick=next;refreshButton.onclick=()=>load('1');
 window.importViral=importItem;
 window.obtainVideo=async(url,message)=>{
  const local=linked({url,platform:/^https:\/\/(?:www\.)?youtube\.com\//.test(url)?'YouTube':null});
  if(local){message.textContent='Lokaal beschikbaar.';return local}
  if(!confirm('Bevestig dat je deze video mag downloaden en lokaal opslaan volgens de platformvoorwaarden.'))return;
  message.textContent='Bron controleren…';
  const id=await importItem(url,message,'save');
  message.textContent='Opgeslagen in Mijn clips.';
  return source(id);
 };
 $('#downloadUrl').onclick=async event=>{
  const button=event.currentTarget,input=$('#url'),version=inputVersion;
  if(!input.reportValidity())return;
  const message=document.createElement('span');
  $('#downloadStatus').replaceChildren(message);button.disabled=true;
  let match;
  try{
   match=await post('/api/urls/recognize',{url:input.value});
   if(version!==inputVersion)return;
   const result=await window.obtainVideo(match.url,message);
   if(result&&version===inputVersion)window.downloadSource(result);
  }catch(e){
   if(version!==inputVersion)return;
   message.textContent=e.message;button.textContent='Opnieuw proberen';
   if(match){
    const link=document.createElement('a');link.href=match.url;link.target='_blank';link.rel='noreferrer';link.textContent='Origineel openen voor officiële download';
    const choose=document.createElement('button');choose.type='button';choose.textContent='Eigen bestand kiezen';choose.onclick=()=>window.addOwnClip(null,true);
    message.append(' ',link,choose);
   }
  }finally{if(version===inputVersion)button.disabled=false}
 };
 async function importItem(url,message,edit=false) {
  if(!edit&&!links.elements.authorized.checked)throw Error('Bevestig eerst dat je deze video mag importeren en bewerken.');
  const job=await post('/api/discovery/import',{url,authorized:true});
  for(;;){
   await freshState();
   const current=state.jobs.find(entry=>entry.id===job.id);
   if(current?.status==='done'){
    if(edit==='save')return current.sourceId;
    message.textContent='Bron lokaal beschikbaar. ';
    const button=document.createElement('button');button.textContent=edit==='download'?'Downloaden':edit==='mark'?'Watermerk':'Open montage';
    button.onclick=()=>editSource(current.sourceId,edit).catch(error);message.append(button);
    if(edit==='download')message.prepend('Opgeslagen in Mijn clips. ');
    if(edit&&location.hash==='#discover'&&message.isConnected)await editSource(current.sourceId,edit);
    return;
   }
   if(!current)throw Error('Importtaak ontbreekt. Controleer Mijn clips en probeer opnieuw.');
   if(['failed','cancelled','interrupted'].includes(current.status)){
    const reason=current.error||'Import geannuleerd.';
    const explanation=/sign in|cookies|private video|login/i.test(reason)?'Dit platform vereist aanmelding of toegang.':
     /requested format|no video formats/i.test(reason)?'Geen toegestane downloadvariant gevonden.':
     /unavailable|not available|removed/i.test(reason)?'De video is niet meer openbaar beschikbaar.':reason;
    throw Error(explanation+' Open het origineel voor de officiële download of koppel je eigen bestand.');
   }
   message.textContent=[current?.stage||'In wachtrij',current?.downloadProgress!=null?Math.round(current.downloadProgress)+'%':''].filter(Boolean).join(' · ');
   const cancel=document.createElement('button');
   cancel.type='button';cancel.textContent='Annuleren';
   cancel.onclick=()=>post('/api/jobs/'+job.id+'/cancel',{}).catch(error);
   message.append(' ',cancel);
   await new Promise(resolve=>setTimeout(resolve,1500));
  }
 }

 links.onsubmit=async event=>{
  event.preventDefault();
  if(busy)return;
  detailRequest?.abort();
  const list=[...new Set(links.elements.links.value.split(/\s*\r?\n\s*/).map(link=>link.trim()).filter(Boolean))];
  if(!list.length){status.textContent='Plak minimaal één videolink.';return;}
  if(list.length>20){status.textContent='Gebruik maximaal 20 links per batch.';return;}
  const importing=event.submitter?.value==='import';
  if(importing&&!links.elements.authorized.checked){status.textContent='Bevestig eerst toestemming voor de batch.';return;}
  busy=true;batch.replaceChildren();
  const seen=new Set();
  try{
   for(const url of list){
    if(importing&&!links.elements.authorized.checked){status.textContent='Batch gestopt omdat de toestemming is ingetrokken.';break;}
    const row=document.createElement('li'), message=document.createElement('span');
    row.append(document.createTextNode(url+' · '),message);batch.append(row);
    message.textContent='Controleren…';
    try{
     const item=await post('/api/discovery/inspect',{url});
     const id=identifier(item);
     if(seen.has(id)){message.textContent='Dubbele post overgeslagen.';continue;}
     seen.add(id);
     if(importing&&item.importable){await importItem(item.url,message);continue;}
     message.textContent=(item.title||item.platform)+' · '+(item.importable?'Import beschikbaar':item.notes.join(' ')||'Media niet beschikbaar')+' ';
     const button=document.createElement('button');button.type='button';button.textContent='Open resultaat';
     button.onclick=()=>{show(item);detail.scrollIntoView?.({block:'start'});};message.append(button);
    }catch(problem){message.textContent=problem.message;}
   }
  }finally{busy=false;}
 };
 $('#discoverUpload').onsubmit=event=>submit(event,async()=>{
  const result=await api('/api/sources',{method:'POST',body:new FormData(event.target)});
  await freshState();await editSource(result.id);event.target.reset();
 });
 function updatePage(){
  if(location.hash==='#discover'){
   if(!twitchButton.disabled)void twitchButton.onclick();
   void load();
   timer??=window.setInterval(()=>{
    if(!document.hidden&&search.elements.feed.value==='popular')void load('auto');
   },refreshMs);
  }else{
   if(timer!=null){window.clearInterval(timer);timer=null;}
   detail.querySelector('video')?.remove();detail.querySelector('iframe')?.remove();
   if(!importing)detail.hidden=true;
  }
 }
 document.addEventListener('visibilitychange',()=>{
  if(!document.hidden&&location.hash==='#discover'&&search.elements.feed.value==='popular'&&
     Date.now()-lastRecentFetch>=refreshMs)void load('auto');
 });
 window.addEventListener('hashchange',updatePage);
 if(location.hash==='#discover')updatePage();
})();
