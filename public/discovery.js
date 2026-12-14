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
   summary.textContent=platform+' ? '+source.count+' bevestigd ? '+source.shown+' getoond'+
    (source.retained?' ('+source.retained+' behouden)':'')+' ? '+source.message;
   section.append(summary);
   const detail=document.createElement('p');
   detail.textContent=source.succeeded+' van '+source.checked+' controles geslaagd.'+
    (source.lastSuccessfulAt?' Laatste succesvolle controle: '+when(source.lastSuccessfulAt)+'.':'');
   section.append(detail);
   for(const failure of source.failures||[]){
    const row=document.createElement('p');row.textContent=failure.count+' ? '+failure.message;section.append(row);
   }
   if(source.checks?.length){
    const checks=document.createElement('ul');
    for(const check of source.checks){
     const row=document.createElement('li');
     row.textContent=[check.source,check.stage,check.id,checkNames[check.status],check.count+(check.count===1?' resultaat':' resultaten')].filter(Boolean).join(' ? ');
     checks.append(row);
    }
    section.append(checks);
   }
   sourceChecks.append(section);
  }
 }
 const twitchButton=$('#testViralTwitch'),twitchStatus=$('#viralTwitchStatus');
 twitchButton.onclick=async()=>{
  twitchButton.disabled=true;twitchStatus.textContent='Helix controleren?';
  try{const data=await api('/api/viral/twitch/test');twitchStatus.textContent=data.message;}
  catch{twitchStatus.textContent='Verbindingstest mislukt. Controleer of de lokale studio bereikbaar is.';}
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
    '<div><button data-editviral="'+i+'">Bewerken</button><button data-markviral="'+i+'">Watermerk</button><button class="primary" data-placeviral="'+i+'">Plaatsen</button></div></div>';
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
    status.textContent=items.length?items.length+' clips':'Geen openbare of opgeslagen clips gevonden.';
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
 function show(item,mode='edit'){
  if(importing){detail.scrollIntoView?.();return}
  detail.hidden=false;
  detail.innerHTML='<div class="viralDetail"><div class="discovery-embed"></div><div><button data-close>Sluiten ×</button><h2 id="discoverTitle">'+esc(item.title||item.creator||item.platform)+'</h2><p>'+esc(item.creator||item.platform)+'</p><p><a target="_blank" rel="noopener noreferrer" href="'+safeUrl(item.url)+'">Open originele video ↗</a></p><p data-preview-info>Platformvoorbeeld · Bewerken vereist een lokale kopie. Geen beeld? De maker kan insluiten of downloaden hebben uitgezet.</p><div class="actions"><button data-mode="'+mode+'">'+(mode==='mark'?'Open watermerkstudio':'Bewerken')+'</button><button data-mode="download">Downloaden</button><button data-mode="place">Plaatsen</button><button data-save>Opslaan</button></div><p data-note role="status"></p><button data-file>Eigen videobestand kiezen</button></div></div>';
  const context=document.createElement('p');
  context.textContent=[...contextFor(item),item.ranking,item.classification,item.language,...(item.notes||[])].filter(Boolean).join(' · ');
  detail.querySelector('h2').after(context);
  const localSource=()=>state?.sources?.find(s=>s.media&&!s.missing&&!s.watermarkParent&&item.url&&[s.originalUrl,s.url,s.attributionUrl].includes(item.url));
  const area=detail.querySelector('.discovery-embed'),info=detail.querySelector('[data-preview-info]');
  function playLocal(id){
   const video=document.createElement('video');
   video.controls=true;video.playsInline=true;video.preload='metadata';
   video.style.cssText='width:100%;max-height:65vh;background:#080810;border-radius:12px';
   video.onerror=()=>{info.textContent='Deze lokale video kan niet worden afgespeeld. Open het origineel of kies een ander bestand.'};
   video.src='/api/sources/'+encodeURIComponent(id)+'/video';
   area.replaceChildren(video);
   info.textContent='Lokale video · afspelen zonder TikTok-venster';
   detail.querySelector('[data-mode="preview"]')?.remove();
  }
  const tik=item.platform?.toLowerCase()==='tiktok'||item.preview?.startsWith('https://www.tiktok.com/');
  const saved=tik&&localSource();
  const clipPreview=/^https:\/\/clips\.twitch\.tv\/embed\?clip=[\w-]+$/.test(item.preview);
  const kickPreview=item.platform==='Kick'&&item.preview===item.url&&
   /^https:\/\/kick\.com\/[\w-]+\/clips\/clip_[\w-]+$/.test(item.preview);
  if(saved)playLocal(saved.id);else if(/^https:\/\/www\.(youtube-nocookie\.com\/embed\/[\w-]{11}|tiktok\.com\/player\/v1\/\d+)$/.test(item.preview)||clipPreview||kickPreview){
   const frame=document.createElement('iframe');
   frame.title='Preview '+item.platform;
   frame.src=clipPreview?item.preview+'&parent='+encodeURIComponent(location.hostname)+'&autoplay=false':item.preview;
   frame.allowFullscreen=true;
   frame.referrerPolicy='strict-origin-when-cross-origin';
   detail.querySelector('.discovery-embed').append(frame);
  }
  if(tik&&!saved){
   info.textContent='Zie je alleen “Nu kijken”? Importeer de video als je toestemming hebt, of open het origineel op TikTok.';
   const button=document.createElement('button');button.dataset.mode='preview';
   button.textContent='Importeren en hier kijken';info.after(button);
  }
  detail.scrollIntoView?.({block:'start'});
  detail.onclick=async e=>{
   const b=e.target.closest('button');if(!b)return;
   const msg=detail.querySelector('[data-note]');
   if(b.hasAttribute('data-close')){if(!importing){detail.replaceChildren();detail.hidden=true}return}
   if(b.hasAttribute('data-file')){window.addOwnClip(item,true);return}
   if(importing)return;
   b.disabled=true;
   try{
    if(b.hasAttribute('data-save')){await post('/api/discovery/save',{url:item.url});msg.textContent='Link opgeslagen in Mijn clips.';await freshState();return}
    if(!b.dataset.mode||importing)return;
    const existing=state?.sources.find(s=>!s.missing&&!s.watermarkParent&&(s.originalUrl===item.url||s.url===item.url));
    if(b.dataset.mode==='preview'){
     const local=localSource();
     if(!local&&!confirm('Mag je deze clip als lokale kopie opslaan?'))return;
     importing=true;msg.textContent='Video voorbereiden…';
     const id=local?.id||await importItem(item.url,msg,'save');
     if(!id)throw Error('Geen videobestand gevonden. Open het origineel op TikTok.');
     if(location.hash==='#discover'){playLocal(id);msg.textContent='Druk op afspelen.'}
     return;
    }
    if(b.dataset.mode==='place')return await window.prepareClip({item});
    if(existing)return await editSource(existing.id,b.dataset.mode);
    const action=b.dataset.mode;
    if(!confirm('Mag je deze video importeren en bewerken?'))return;
    importing=true;msg.textContent='Videobestand ophalen…';
    await importItem(item.url,msg,action);
   }catch(err){msg.textContent=err.message;if(b.dataset.mode)b.textContent='Opnieuw proberen'}finally{if(b.dataset.mode)importing=false;b.disabled=false}
  };
 }
 grid.onclick=e=>{
  const b=e.target.closest('button');
  if(!b){const card=e.target.closest('.viralCard');if(card)show(items[card.dataset.index]);return}
  if(b.dataset.placeviral!==undefined)return window.prepareClip({item:items[b.dataset.placeviral]});
  const {look,editviral,markviral}=b.dataset;
  show(items[Number(look??editviral??markviral)],markviral!==undefined?'mark':'edit');
 };
 $('#savedClips').onclick=()=>{
  const saved=search.elements.feed.value==='saved';
  search.elements.feed.value=saved?'popular':'saved';
  $('#savedClips').textContent=saved?'Opgeslagen':'Terug naar viral clips';
  paintItems([]);load();
 };
 more.onclick=next;refreshButton.onclick=()=>load('1');
 window.importViral=importItem;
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
   if(['failed','cancelled','interrupted'].includes(current.status))throw Error((current.error||'Import geannuleerd.')+' Open de bron of upload een lokaal bestand.');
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
