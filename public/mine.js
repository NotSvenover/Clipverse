(()=>{
 const dialog=$('#addClip'), sample=$('#clipSample'), note=$('#clipNote'), choices=$('#clipChoices');
 const field=$('#clipLink'), file=$('#clipFile'), form=$('#checkClip');
 const origin=s=>s.attributionUrl||s.originalUrl||s.url;
 const original=s=>safeUrl(origin(s))?'<a target="_blank" rel="noopener noreferrer" href="'+safeUrl(origin(s))+'">Origineel openen ↗</a>':'';
 const name=s=>esc(s.retained?s.name:s.title||s.name||s.url);
 const info=s=>esc([s.originPlatform||s.platform,s.creator,s.retained?'Origineel '+time(s.retained.start)+' – '+time(s.retained.end):'',(s.media?.duration??s.duration)?time(s.media?.duration??s.duration):''].filter(Boolean).join(' · '));
 const download=s=>'<a download href="/api/sources/'+esc(s.id)+'/download">Downloaden</a>';
 window.downloadSource=s=>{
  const box=document.createElement('div');box.innerHTML=download(s);box.firstChild.click();
 };
 function key(url){
  if(!safeUrl(url))return '';
  let u;try{u=new URL(url)}catch{return ''}
  if(u.hostname==='youtu.be')return 'yt:'+u.pathname.slice(1);
  if(u.hostname.endsWith('.tiktok.com')&&u.pathname.includes('/video/'))return 'tt:'+u.pathname.split('/').filter(Boolean).pop();
  return u.hostname.endsWith('youtube.com')?'yt:'+(u.searchParams.get('v')||u.pathname.split('/').pop()):url;
 }
 function actions(s){
  const latest=state.clips.find(c=>c.sourceId===s.id&&c.directDraft);
  const mp4=latest&&exported(latest)?'<a download href="/api/clips/'+esc(latest.id)+'/download">Bewerkte MP4 downloaden</a>':'';
  return '<div class="actions">'+directButtons(s.id)+'<button data-place-source="'+esc(s.id)+'">Plaatsing voorbereiden</button>'+download(s)+mp4+'<button data-wmsource="'+esc(s.id)+'">Watermerk</button></div>';
 }
 const page=16;
 let limit=page,scope={};
 const normalize=v=>v.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
 // Only inspect jobs once for the current page. A caption-based selection,
 // an import or a render can finish without advancing a local scan.
 function analyses(page){
  const rows=new Map();
  for(const {source:s} of page){
   const r=s.radar;
   const window=s.platform==='Twitch'&&r?.version==='twitch-archive-2'&&r.identity?.stamp&&
    r.identity.sha256===s.sha256&&Number.isFinite(r.scan?.start)&&r.scan.start<r.scan.end&&
    r.origin>=0&&r.origin<=r.scan.start&&r.scan.end<=r.mediaEnd;
   if(s.id&&!s.liveWindow&&(!r||window)&&!s.missing&&!s.mineHidden&&!s.temporary&&
      Number.isFinite(s.media?.duration)&&s.media.duration>0)rows.set(s.id,{source:s});
  }
  if(!rows.size)return rows;
  const newer=(job,previous)=>!previous||(job.updated||job.created||'')>(previous.updated||previous.created||'');
  // savedOriginal orders links by creation time and ID, ignoring later edits.
  const linkOrder=(a,b)=>String(a.created||'').localeCompare(String(b.created||''))||String(a.id).localeCompare(String(b.id));
  for(const job of state.jobs||[]){
   const row=rows.get(job.sourceId);
   if(!row)continue;
   if(['running','queued','paused'].includes(job.status))row.busy=true;
   if(job.extraStories){
    if(job.type!=='analyze'||job.status!=='done'||!Object.hasOwn(job,'originalVod'))continue;
    row.links??=new Map();
    const previous=row.links.get(job.extraStories);
    if(!previous||linkOrder(job,previous)>0)row.links.set(job.extraStories,job);
    continue;
   }
   if(job.prepareOnly||job.callback||!['url','analyze'].includes(job.type))continue;
   const s=row.source,total=s.media.duration;
   if(s.radar?(s.radar.version!==job.archiveVersion||!job.radarAudit||!job.analysisSource||job.type!=='analyze'):job.archiveVersion)continue;
   if(job.analysisSource&&s.sha256&&job.analysisSource!==s.id+':'+s.sha256)continue;
   if(job.comedyBatch){
    if(newer(job,row.selection))row.selection=job;
    continue;
   }
   if(job.totalAnalysisSeconds!=null&&job.totalAnalysisSeconds!==total)continue;
   const end=job.analysisSeconds;
   if(end==null&&job.totalAnalysisSeconds==null)continue;
   if(end!=null&&(!Number.isFinite(end)||end<0||end>total))continue;
   if(job.checkpoint&&job.checkpoint.offset!==end)continue;
   if(end===total&&job.status==='done'&&newer(job,row.complete))row.complete=job;
   if(newer(job,row.scan))row.scan=job;
  }
  return rows;
 }
 // Only advertise the saved pass. The server verifies its private transcript
 // and checks whether any unused scenes remain before it starts a job.
 function canFindMore(row){
  if(!row?.complete||row.busy)return false;
  const {source:s,complete:job}=row,{duration,width,height,audio}=s.media,o=job.options;
  if(s.retained||s.archive||s.trashedAt||s.privacyReview||s.sensitive||s.private||job.privacyReview||job.sensitive||
     s.blocked||s.locked||s.manual||s.loopAdjusted||s.repetitionDetected||s.translated||s.unresolved||s.quality<.5)return false;
  return (duration>240||!!s.radar)&&!s.protected&&Number.isFinite(width)&&Number.isFinite(height)&&height>0&&width/height>1.45&&audio===true&&
   (!s.language||/^(en(-|$)|auto$)/i.test(s.language))&&
   o?.preset==='viral-streamer'&&o.selection==='auto'&&o.range==='story'&&o.storyMix&&o.asr&&!o.humorOnly&&!o.fastLive&&
   ['en','auto'].includes(o.language)&&job.checkpoint?.transcriptCount!==0;
 }
 const searching=new Set();
 async function findMore(button,id){
  if(searching.has(id))return;
  searching.add(id);
  button.disabled=true;
  const status=button.closest('article').querySelector('[data-extra-status]');
  status.textContent='Op zoek naar extra momenten…';
  try{
   const job=await post('/api/sources/'+encodeURIComponent(id)+'/analyze',{extraStories:true});
   status.textContent='';
   if(['#library','#mine','#projects'].includes(location.hash))queueView.openTask(job);
   await freshState();
  }catch(problem){
   if(status.isConnected&&!problem.stateRead)status.textContent=/^HTTP \d+$/.test(problem.message)?
    'Extra momenten zoeken is niet gelukt. Controleer de wachtrij en probeer het later opnieuw.':problem.message;
   else error(problem);
  }finally{
   searching.delete(id);
   button.disabled=false;
  }
 }
 function analysisInfo(row){
  const job=row?.scan||row?.selection;
  if(!job)return '';
  const status=({done:'afgerond',failed:'mislukt',cancelled:'geannuleerd',interrupted:'onderbroken',
   running:'bezig',queued:'in de wacht',paused:'gepauzeerd'})[job.status]||'onbekend';
  if(!row.scan)return '<p>Momentselectie '+esc(status)+'. Lokale analyse onbekend.</p>';
  const total=row.source.media.duration,end=job.analysisSeconds,point=job.checkpoint;
  if(end===total&&job.status==='done'){
   const part=row.source.radar?.scan;
   const link=row.links?.get(job.id)||job;
   if(link.analysisSource===job.analysisSource&&typeof link.originalVod==='string'&&/^[1-9]\d{0,19}$/.test(link.originalVod))
    return '<p>Zoekvideo onderzocht. Nieuwe clips komen uit de gekoppelde Twitch-opname in Full HD.</p>';
   return part?'<p>Twitch-fragment onderzocht van '+time(part.start)+' tot '+time(part.end)+'.</p>':'<p>Lokale analyse afgerond.</p>';
  }
  const label=row.complete?'Eerdere analyse afgerond. Heranalyse ':'Lokale analyse ';
  const saved=end>0?'Voortgang · '+time(end)+' van '+time(total)+'.':'Geen voortgang opgeslagen.';
  // The last cue may extend past the resume point because windows overlap.
  // It is neither the amount of speech nor proof of a complete transcript.
  const valid=Number.isSafeInteger(point?.transcriptCount)&&point.transcriptCount>=0&&
   Number.isFinite(point.transcriptEnd)&&point.transcriptEnd>=0&&point.transcriptEnd<=total+.001;
  const last=valid&&point.transcriptCount&&point.transcriptEnd>0?
   '<br>Laatste transcriptregel eindigt op '+time(point.transcriptEnd)+'.'+(point.transcriptEnd>end?' De blokken overlappen.':''):'';
  // Same 150 s stride as analyze and the recovery validator. Keep the
  // existing queue lock and retry route instead of starting another job.
  const resume=valid&&end>0&&end<total&&end%150===0&&!row.complete&&!row.busy&&
   job.id&&job.retryAvailable!==false&&['cancelled','failed'].includes(job.status);
  const button=resume?'<button type="button" data-task="'+esc(job.id)+'" data-retry="'+esc(job.id)+'">Analyse hervatten vanaf '+time(end)+'</button>':'';
  return '<p>'+label+(job.status==='done'?'gedeeltelijk':esc(status))+'.<br>'+saved+last+'</p>'+button;
 }
 function sourceCard(s,count,history){
  const id=esc(s.mineId||s.id),at=when(s.savedAt||s.created);
  const visible=s.mineHidden?'<button data-hide-source="'+id+'" data-restore-source>Terugzetten</button>':'<button data-hide-source="'+id+'">Naar prullenbak</button>';
  const type=s.media?(s.missing?'Bron ontbreekt':s.watermarkParent?'Watermerkkopie':'Lokaal beschikbaar'):'Alleen link';
  const meta='<small>'+type+' · '+esc(at)+'</small><h3>'+name(s)+'</h3><p>'+info(s)+'</p>';
  if(s.mineHidden)return '<article>'+meta+'<div class="actions">'+visible+
   '<button data-erase-mine="'+id+'">Definitief verwijderen</button></div></article>';
  const thumb=s.localThumbnail?'/api/sources/'+id+'/thumbnail':safeUrl(s.thumbnail);
  const image=thumb?'<img loading="lazy" alt="" referrerpolicy="no-referrer" src="'+thumb+'">':'';
  const clips=count?'<button data-project-clips="'+id+'">'+count+' '+(count===1?'clip':'clips')+' bekijken</button>':'';
  const preview=!s.media?'<button data-linkpreview="'+id+'">Link bekijken</button>':s.missing?
    '<button data-replace="'+id+'">'+(s.sha256?'Bestand zoeken':'Apart importeren')+'</button>':'<button data-watchsource="'+id+'">Afspelen</button>';
  const extra=canFindMore(history)?'<button type="button" data-extra-stories="'+id+'" title="Zoek in de eerdere analyse naar scènes die nog geen clip hebben.">Zoek extra momenten</button>':'';
  return '<article>'+image+meta+analysisInfo(history)+'<div class="actions">'+preview+clips+extra+'</div>'+
    (extra?'<small role="status" data-extra-status></small>':'')+
    (s.media&&!s.missing?'<div class="actions">'+directButtons(s.id)+'</div>':'')+
    '<details data-key="'+id+'"><summary>Meer opties</summary>'+
    '<p>Toestemming · '+(s.authorization==='user-confirmed'||s.authorized===true?'Bevestigd door gebruiker':'Niet vastgelegd')+'</p>'+
    '<div class="actions">'+original(s)+(s.media&&!s.missing?download(s)+'<button data-wmsource="'+id+'">Watermerk</button><button data-place-source="'+id+'">Plaatsing voorbereiden</button>':'')+
    visible+'</div></details></article>';
 }
 window.clearSourceFilters=()=>{
  limit=page;$('#mineSearch').value='';$('#mineSort').value='new';$('#mineAvailability').value='';
  for(const field of document.querySelectorAll('#projectFilters input'))field.value='';
  for(const field of document.querySelectorAll('#projectFilters select'))field.selectedIndex=0;
 };
 window.renderMine=(options=scope)=>{
  scope=options;
  const {trash=false,sourceId}=scope;
  const all=[...state.sources,...(state.savedLinks||[])];
  if(trash){
   const hidden=all.filter(s=>s.mineHidden);
   update('#sourceTrash',hidden.map(s=>sourceCard(s)).join('')||'<p>Geen verwijderde bronnen of links.</p>');
   return;
  }
  const query=normalize($('#mineSearch').value.trim()),words=query.split(/\s+/);
  const filter=$('#mineAvailability').value,sort=$('#mineSort').value;
  const counts=new Map();
  for(const c of state.clips){
   counts.set(c.sourceId,(counts.get(c.sourceId)||0)+1);
   const ref=c.sourceMatch?.referenceId;
   if(ref&&ref!==c.sourceId)counts.set(ref,(counts.get(ref)||0)+1);
  }
  const entries=[];
  const sources=typeof filtered==='function'?filtered(all,'#projectFilters',false):all;
  for(const s of sources){
   if(sourceId&&s.id!==sourceId&&s.mineId!==sourceId)continue;
   if(!sourceId&&s.mineHidden)continue;
   if(filter&&filter!==(s.media?(s.missing?'missing':'local'):'link'))continue;
   const text=normalize([s.title,s.name,s.creator,s.owner,s.platform,origin(s)].join(' '));
   if(words.every(w=>text.includes(w)))entries.push({source:s,rank:query?(normalize(s.title||s.name||'').startsWith(query)?3:text.includes(query)?2:1):0,at:Date.parse(s.savedAt||s.created)||0});
  }
  entries.sort((a,b)=>sort==='old'?a.at-b.at:(sort==='rank'?b.rank-a.rank:0)||b.at-a.at);
  $('#moreSources').hidden=entries.length<=limit;
  $('#clearSources').hidden=!(query||filter||sort!=='new'||[...document.querySelectorAll('#projectFilters select,#projectFilters input')].some(e=>e.value&&e.value!=='new'));
  const empty=!all.length?'Voeg een video of link toe om te beginnen.':'Geen bronnen gevonden. Controleer je filters of kijk in de prullenbak.';
  const visible=entries.slice(0,limit),history=analyses(visible);
  update('#mineList',visible.map(({source:s})=>sourceCard(s,counts.get(s.id),history.get(s.id))).join('')||'<p>'+empty+'</p>');
 };
 $('#mineSearch').oninput=$('#mineSort').onchange=$('#mineAvailability').onchange=()=>{limit=page;window.renderMine()};
 $('#moreSources').onclick=()=>{limit+=page;window.renderMine()};
 $('#clearSources').onclick=()=>{window.clearSourceFilters();window.renderMine()};
 let blob,item,replacement,busy=false;
 function reset(){
  sample.replaceChildren();choices.replaceChildren();note.textContent='';
  if(blob)URL.revokeObjectURL(blob);
  blob=null;
 }
 function local(s){
  reset();form.hidden=true;$('#clipDrop').hidden=true;
  sample.innerHTML='<h3>'+name(s)+'</h3>'+info(s)+' '+original(s)+'<video controls playsinline></video>';
  note.textContent='Opgeslagen in Mijn clips.';
  playSource(sample.querySelector('video'),s,note);
  choices.innerHTML=actions(s);
 }
 async function run(work,retry){
  if(busy)return;
  busy=true;
  const controls=[...dialog.querySelectorAll('input,button')];
  controls.forEach(b=>b.disabled=true);
  try{await work()}catch(e){
   note.textContent=e.message;
   if(retry?.isConnected)retry.textContent='Opnieuw proberen';
  }finally{busy=false;controls.forEach(b=>b.disabled=false)}
 }
 function platform(s){
  reset();item=s;field.value=s.url;
  sample.innerHTML='<h3>'+name(s)+'</h3><p>Alleen link · '+info(s)+'</p><p>'+ (s.authorization==='user-confirmed'?'Toestemming voor lokale bewerking vastgelegd.':'Toestemming nog niet vastgelegd.')+'</p>'+original(s);
  const twitch=/^https:\/\/clips\.twitch\.tv\/embed\?clip=[\w-]+$/.test(s.preview);
  const copy=state?.sources?.find(src=>src.media&&!src.missing&&!src.watermarkParent&&!src.retained&&key(origin(src))===key(s.url));
  if(copy){
   const player=document.createElement('video');player.controls=true;player.playsInline=true;
   sample.innerHTML='<h3>'+name(copy)+'</h3><p>Lokaal beschikbaar · '+info(copy)+'</p>'+original(s);
   sample.append(player);playSource(player,copy,note);
  }else if(twitch||/^https:\/\/www\.(youtube-nocookie\.com\/embed\/[\w-]{11}|tiktok\.com\/player\/v1\/\d+)$/.test(s.preview)){
   const frame=document.createElement('iframe');
   frame.src=twitch?s.preview+'&parent='+encodeURIComponent(location.hostname)+'&autoplay=false':s.preview;
   frame.title='Platformvoorbeeld';
   if(s.platform==='TikTok'){
    const embed=document.createElement('button');embed.type='button';embed.textContent='TikTok-speler openen';
    embed.onclick=()=>embed.replaceWith(frame);
    const watch=document.createElement('button');watch.type='button';watch.textContent='Video ophalen en hier kijken';
    watch.onclick=()=>run(async()=>{const result=await window.obtainVideo(s.url,note);if(result)local(result)},watch);
    sample.append(watch,embed)
   }else sample.append(frame);
  }
  if(!copy)note.textContent=(s.notes||[]).join(' ');
  choices.innerHTML='<button class="primary">Eigen bestand koppelen</button><button>Link opslaan</button>';
  choices.firstChild.onclick=()=>file.click();
  if(['YouTube','TikTok'].includes(s.platform)){
   const button=document.createElement('button');button.textContent='Downloaden';
   choices.insertBefore(button,choices.lastChild);
   button.onclick=()=>run(async()=>{
    if(copy&&s.platform==='TikTok')return window.downloadSource(copy);
    const result=await window.obtainVideo(s.url,note,true);
    if(result){local(result);window.downloadSource(result)}
   },button);
  }
  choices.lastChild.onclick=event=>{
   const button=event.currentTarget;
   return run(async()=>{
    note.textContent='Link opslaan…';await post('/api/discovery/save',{url:s.url,referenceOnly:true});await freshState();
    note.textContent='Link opgeslagen in Mijn clips. Er is nog geen lokale kopie aangemaakt.';
    button.textContent='Link opslaan';
   },button);
  };
 }
 window.addOwnClip=(s,pick=false)=>{
  reset();item=null;replacement=null;field.value='';file.value='';form.hidden=!s;$('#clipDrop').hidden=false;
  $('#addHeading').textContent=s?'Bronlink bekijken':'Bestand kiezen';
  dialog.showModal();
  if(s)platform(s);
  if(pick)file.click();
 };
 window.relinkClipSource=id=>{
  const src=source(id);
  if(!src?.missing)return;
  window.addOwnClip();
  if(!src.sha256){
   $('#addHeading').textContent='Apart importeren';
   note.textContent='Deze bron heeft geen controlegegevens. Een aparte import laat je bestaande montages ongewijzigd.';
   return;
  }
  $('#addHeading').textContent='Bron koppelen';
  replacement=id;
  note.textContent='Kies het oorspronkelijke bestand om je montages opnieuw te openen.';
  file.click();
 };
 dialog.oncancel=e=>{if(busy)e.preventDefault()};
 dialog.onclose=reset;
 $('#leaveClip').onclick=()=>dialog.close();
 field.oninput=()=>{reset();item=null;replacement=null;file.value=''};
 async function linkAction(attach){
  const url=$('#url').value.trim(),status=$('#linkStatus');
  if(!url){$('#url').focus();return}
  const authorized=$('#sourceConsent').checked;
  const buttons=[$('#saveLink'),$('#attachSource')];
  if(buttons.some(b=>b.disabled))return;
  buttons.forEach(b=>b.disabled=true);
  const same=()=>url===$('#url').value.trim()&&authorized===$('#sourceConsent').checked;
  try{
   status.textContent='Bronlink controleren…';
   const entry=await post('/api/urls/recognize',{url});
   const meta=entry.kind==='shortlink'?await post('/api/urls/inspect',{url}):entry;
   if(!same())return;
   if(attach){
    if(meta.kind==='channel')throw Error('Kies een link naar één video of opname.');
    status.textContent='';
    if(['','#home','#create'].includes(location.hash))window.addOwnClip(meta,true);
    return;
   }
   await post('/api/discovery/save',{url:meta.url,referenceOnly:true,authorized});
   await freshState();
   if(same())status.textContent='Link bewaard in Mijn clips › Bronvideo’s.';
  }catch(err){if(same())status.textContent=err.message}
  finally{
   buttons.forEach(b=>b.disabled=false);
   if(status.textContent==='Bronlink controleren…')status.textContent='';
  }
 }
 $('#saveLink').onclick=()=>linkAction(false);
 $('#attachSource').onclick=()=>linkAction(true);
 form.onsubmit=e=>{
  e.preventDefault();return run(async()=>{
   field.oninput();note.textContent='Link controleren…';
   platform(await post('/api/discovery/inspect',{url:field.value}));
  });
 };
 function choose(f){
  if(!f||busy)return;
  reset();blob=URL.createObjectURL(f);
  sample.innerHTML='<h3>'+esc(f.name)+'</h3>'+(item?'Bij bronlink '+original(item):'')+'<video controls playsinline></video>';
  const player=sample.querySelector('video');
  player.onerror=()=>{if(!busy&&player.isConnected)note.textContent='Geen browservoorbeeld. Na opslag kan de studio een afspeelkopie maken.'};
  player.src=blob;
  choices.innerHTML='<button class="primary">Opslaan in Mijn clips</button>';
  choices.firstChild.onclick=event=>run(async()=>{
   const body=new FormData();body.set('video',f);body.set('reuse','yes');
   if((item||replacement)&&!confirm('Bevestig dat je dit bestand mag opslaan en bewerken.'))return;
   if(replacement)body.set('replace',replacement);
   if(item)body.set('origin',item.url);
   if(item||replacement)body.set('authorized','yes');
   note.textContent='Bestand controleren en opslaan…';
   const result=await api('/api/sources',{method:'POST',body});
   await freshState();local(source(result.id));
  },event.currentTarget);
 }
 file.onchange=()=>choose(file.files[0]);
 dialog.ondragover=e=>e.preventDefault();
 dialog.ondrop=e=>{e.preventDefault();if(!$('#clipDrop').hidden)choose(e.dataTransfer.files[0])};
 document.addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b)return;
  const d=b.dataset;
  if(d.extraStories)return findMore(b,d.extraStories);
  if(d.eraseMine){
   const id=d.eraseMine,src=source(id);
   const versions=[...state.clips,...state.trash].filter(c=>c.sourceId===id).map(c=>c.id+'@'+c.revision).sort();
   const label=b.closest('article').querySelector('h3').textContent;
   if(!confirm((src?'De lokale video en alle bijbehorende montages ('+versions.length+'), inclusief exports en concepten':'Deze opgeslagen link')+' definitief verwijderen?\n\n'+label+'\n\nDit kan niet ongedaan worden gemaakt.'))return;
   b.disabled=true;
   post('/api/mine/purge',{id,confirm:id,versions}).then(freshState).then(()=>window.renderMine()).catch(err=>alert(err.message)).finally(()=>b.disabled=false);
   return;
  }
  if(d.hideSource||d.autoSource){
   b.disabled=true;
   (async()=>{
    if(d.autoSource){await post('/api/sources/'+d.autoSource+'/analyze',options());location.hash='queue'}
    else await post('/api/mine/visibility',{id:d.hideSource,hidden:!('restoreSource' in d)});
    await freshState();window.renderMine();
   })().catch(err=>alert(err.message)).finally(()=>b.disabled=false);
  }
  if('addclip' in d){
   location.hash='home';
   requestAnimationFrame(()=>$('#url').focus());
  }
  if(d.linkpreview)window.addOwnClip(state.savedLinks.find(s=>(s.mineId||s.id)===d.linkpreview));
  if(d.watchsource){window.addOwnClip();local(source(d.watchsource))}
  if(d.replace)window.relinkClipSource(d.replace);
  if(d.wmsource||(d.direct||d.shortSource||d.placeSource)&&dialog.contains(b))dialog.close();
  if(d.wmsource)window.openWatermarkSource(d.wmsource);
 });
 if(state)window.renderMine();
})();
