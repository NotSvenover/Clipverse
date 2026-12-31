(()=>{
 'use strict';
 const endpoint='/api/state';
 const active=job=>['queued','running'].includes(job.status);
 const output=job=>['export','preview','watermark','cinematic','montage'].includes(job.type);
 const seconds=(end,start)=>{
  const from=Number.isFinite(start)?start:Date.parse(start);
  return Number.isFinite(from)&&Number.isFinite(end)&&end>=from?Math.floor((end-from)/1000):null;
 };
 const routes=new Set(('state jobs clips sources monitors settings live-five live-review downloads urls radar cancel order retry export preview analyze draft generate inspect recognize stop start feedback five favorite restore trash rename duplicate mine visibility cinematic watermark hardware reference check discovery import comedy-batch').split(' '));
 function safeRoute(url){
  if(typeof url!=='string'||!url.startsWith('/api/'))return 'overig';
  return '/api/'+url.slice(5).split(/[?#]/)[0].split('/').map(part=>routes.has(part)?part:':id').join('/');
 }
 function diagnostic(meta){
  const result=meta.status?'HTTP '+meta.status:'geen antwoord';
  return [meta.at,meta.method+' '+meta.route,result,meta.failure,meta.ms+' ms','Verzoek '+meta.id,
   meta.uptime!=null?'Studio actief sinds '+meta.uptime+' s':'',meta.queue!=null?meta.queue+' in de wachtrij':''].filter(Boolean).join(' · ');
 }
 // Keep diagnostics free of URLs, payloads, user identifiers and server error text.
 // No action, including a request whose outcome is unknown, is ever resubmitted.
 async function request(url,options={},meta={},send=fetch){
  const started=performance.now();
  Object.assign(meta,{id:crypto.randomUUID(),at:new Date().toISOString(),method:options.method||'GET',route:safeRoute(url)});
  let response;
  try{
   response=await send(url,{...options,headers:{...options.headers,'X-CV-Request-Id':meta.id}});
   meta.status=response.status;
   meta.uptime=response.headers.get('X-CV-Uptime');
   meta.queue=response.headers.get('X-CV-Queue');
   if(!response.ok)throw Error((await response.json().catch(()=>({}))).error||(response.status===404?
    'Deze bron of functie is niet beschikbaar. Controleer of de bron nog bestaat en of de studio is bijgewerkt.':'HTTP '+response.status));
   const body=await response.json();
   if(url===endpoint){
    meta.revision=response.headers.get('X-CV-State');
    const valid=body?.unchanged===true?meta.revision&&meta.revision===options.headers?.['X-CV-State']:
     [body?.jobs,body?.clips,body?.sources].every(rows=>Array.isArray(rows)&&rows.every(row=>row?.id))&&
     Number.isFinite(body.hardware?.ramGB)&&body.capabilities;
    if(!valid)throw Error('Onvolledige wachtrij ontvangen.');
   }
   return body;
  }catch(cause){
   if(cause.name==='AbortError'&&url!==endpoint)throw cause;
   const timeout=cause.name==='TimeoutError'||options.signal?.reason?.name==='TimeoutError';
   meta.failure=timeout?'Time-out':!response?'Verbindingsfout':response.ok?'Onvolledig antwoord':'';
   meta.ms=Math.round(performance.now()-started);
   const problem=!response||timeout?Error(meta.method==='GET'?'De studio geeft geen antwoord.':
    'Geen bevestiging van de studio. Controleer eerst of de actie is uitgevoerd.'):cause;
   if(url===endpoint)problem.message='Wachtrij tijdelijk niet bereikbaar';
   problem.request=meta;
   throw problem;
  }
 }
 async function readState(revision){
  const meta={};
  const headers={'X-CV-Layout':'compact'};
  if(revision)headers['X-CV-State']=revision;
  const body=await request(endpoint,{headers,cache:'no-store',signal:AbortSignal.timeout(10000)},meta);
  return {body,revision:meta.revision};
 }
 function delay(failures,status,busy,hidden,random=Math.random){
  if(failures){
   if(status>=400&&status<500&&![408,425,429].includes(status))return null;
   const base=Math.min(30000,2000*2**Math.min(4,failures-1));
   return Math.min(30000,Math.round(base*(.85+.30*random())));
  }
  return hidden?15000:busy?2000:8000;
 }
 // A visible update following a write needs a snapshot taken after that write.
 // Merge concurrent invalidations into one trailing read, never parallel polls.
 function synchronizer({apply,tick,notice,busy,report,hidden=()=>document.hidden,read=readState,
  clock=Date.now,later=setTimeout,clear=clearTimeout}){
  let pending,trailing,timer,lastGood=null,revision=null,failures=0,retryDelay;
  const background=()=>run(false).catch(report);
  async function execute(force){
   let result;
   try{result=await read(force?null:revision);}
   catch(problem){
    problem.stateRead=true;
    revision=null;failures++;
    retryDelay=delay(failures,problem.request?.status);
    notice({problem,lastGood,failures,retryAt:retryDelay===null?null:clock()+retryDelay});
    throw problem;
   }
   const now=clock(),delta=lastGood==null?0:Math.max(0,now-lastGood);
   failures=0;lastGood=now;revision=null;
   notice({lastGood});
   if(result.body.unchanged)tick(result.body,delta);
   else apply(result.body);
   revision=result.revision;
  }
  function run(force){
   if(pending){
    if(!force)return pending;
    if(!trailing)trailing=pending.catch(()=>{}).then(()=>{trailing=null;return run(true)});
    return trailing;
   }
   clear(timer);
   pending=execute(force).finally(()=>{
    pending=null;
    const wait=failures?retryDelay:delay(0,null,busy(),hidden());
    if(wait!==null&&!trailing)timer=later(background,wait);
   });
   return pending;
  }
  return {background,refresh:()=>run(true),retry:()=>pending||run(true)};
 }

 // Read-only panels use a delay after completion, never a second request
 // while the first is outstanding. Writes can request one fresh snapshot.
 function pollVisible(read,ms,{visible,page=document,host=window}={}){
  let pending,timer,trailing,stopped=false;
  const enabled=()=>!stopped&&!page.hidden&&(!visible||visible());
  function cancelTimer(){host.clearTimeout(timer);timer=undefined}
  function refresh(force=false){
   cancelTimer();
   if(!enabled())return Promise.resolve();
   if(pending){
    if(!force)return pending;
    if(!trailing)trailing=pending.catch(()=>{}).then(()=>{trailing=null;return refresh()});
    return trailing;
   }
   pending=Promise.resolve().then(()=>enabled()?read():undefined).finally(()=>{
    pending=null;
    if(!trailing&&enabled())timer=host.setTimeout(background,ms);
   });
   return pending;
  }
  function background(){refresh().catch(()=>{})}
  page.addEventListener('visibilitychange',background);
  host.addEventListener('online',background);
  if(visible)host.addEventListener('hashchange',background);
  background();
  return {afterWrite:()=>refresh(true),stop(){
   stopped=true;cancelTimer();
   page.removeEventListener('visibilitychange',background);
   host.removeEventListener('online',background);
   host.removeEventListener('hashchange',background);
  }};
 }

 function bucket(job){
  if(job.status==='failed'||job.status==='interrupted')return 'failed';
  if(!active(job))return 'finished';
  if(job.waitingForWorker?job.pauseRequested:job.stage==='Opslagpauze')return 'paused';
  return job.waitingForWorker||job.status==='queued'?'waiting':'running';
 }
 function progress(job,now=Date.now()){
  if(!active(job))return {};
  const measured=Number.isFinite;
  const clock=job.analysisClock;
  if(job.stage==='Video ophalen'&&(job.transfer||measured(job.downloadProgress))){
   const sample=job.transfer,age=seconds(now,sample?.at);
   const live=age!==null&&age<15&&sample.bytesPerSecond>0;
   const eta=live&&age<sample.etaSeconds?sample.etaSeconds-age:null;
   const label=sample?.part==='audio'?'van de audio':sample?.part==='video'?'van het beeld':'van dit downloaddeel';
   return {percent:job.downloadProgress,label,eta,estimate:'dit downloaddeel',speed:live?sample.bytesPerSecond:null};
  }
  if(job.stage==='Video-editor'&&job.highlights>0){
   const count=job.clipIds?.length||0;
   let eta=count>0&&count<job.highlights&&measured(job.renderStarted)&&job.renderEtaSeconds>0?job.renderEtaSeconds:null;
   if(clock&&eta){
    const elapsed=seconds(now,job.renderStarted);
    // The server's rate is cumulative from the first render. Prior
    // confirmed clips after a restart do not share this clock.
    const projected=Math.ceil(eta*job.highlights/(job.highlights-count));
    eta=clock.resumed||elapsed===null||elapsed>=projected?null:projected-elapsed;
   }
   return {percent:count/job.highlights*100,label:'van de clips gemaakt',eta,estimate:'renderen'};
  }
  if(['Beeld en audio','Highlightselectie','Transcriptanalist','Transcriptie'].includes(job.stage)&&measured(job.analysisPercent)){
   let eta=job.checkpoint?.blocks>0&&job.checkpoint.workMs>0&&job.analysisPercent>0&&job.analysisPercent<100&&job.analysisEtaSeconds>0?
    job.analysisEtaSeconds:null;
   if(clock){
    const used=seconds(now,clock.blockStartedAt);
    eta=eta&&used!==null&&eta>used?eta-used:null;
   }
   const partial=job.checkpoint?.offset<job.totalAnalysisSeconds;
   const percent=partial?Math.min(99,job.analysisPercent):job.analysisPercent;
   return {percent,label:'van de analyse opgeslagen',eta,estimate:'analyse, zonder wachten en montage'};
  }
  return measured(job.progress)?{percent:job.progress,label:'van deze stap'}:{};
 }
 function timing(job,now=Date.now()){
  const phase=bucket(job);
  const event=job.events?.at(-1);
  const boundary=job.analysisClock?.blockStartedAt??job.analysisClock?.startedAt;
  let start=job.events?.length-1;
  while(start>0&&job.events[start-1].stage===job.stage&&
   !(Date.parse(job.events[start-1].time)<boundary))start--;
  const saved=job.updated||event?.time||job.started||job.created;
  const last=seconds(now,job.readPosition?.at>Date.parse(saved)?job.readPosition.at:saved);
  const storage=phase==='paused'&&!job.waitingForWorker;
  return {
   elapsed:seconds(active(job)?now:Date.parse(job.updated),job.analysisClock?.startedAt??job.started??job.created),
   waiting:storage?seconds(now,event?.time):phase==='paused'?seconds(now,job.pausedAt):
    phase==='waiting'?seconds(now,job.queuedAt||(!job.started&&job.created)):null,
   stage:phase==='running'&&event?.stage===job.stage&&event?seconds(now,job.events[start].time):null,
   last,quiet:phase==='running'&&last>=300
  };
 }
 const matchesKind=(job,kind)=>kind==='all'||(kind==='output' ? output(job) : !output(job));
 function group(jobs,kind='all'){
  const groups={running:[],waiting:[],paused:[],failed:[],finished:[]};
  for(const job of jobs){
   if(!matchesKind(job,kind))continue;
   groups[bucket(job)].push(job);
  }
  groups.waiting.sort((a,b)=>(a.queuePosition??Infinity)-(b.queuePosition??Infinity));
  return groups;
 }
 function metrics(job,time,now,stale){
  const {percent,eta,estimate,speed,label:text}=progress(job,now);
  const {elapsed,waiting,stage,last,quiet}=timing(job,now);
  const phase=bucket(job),clock=job.analysisClock;
  const info=[],notes=[];
  if(phase==='running'&&job.stage&&job.stage!=='Wachtrij')info.push(job.stage);
  if(clock?.block&&clock.blocks>1){
   const next=clock.block+(phase!=='running'&&!Number.isFinite(clock.blockStartedAt)?1:0);
   if(next<=clock.blocks)info.push('Blok '+next+' van '+clock.blocks);
  }
  const position=job.readPosition;
  if(phase==='running'&&Number.isFinite(position?.seconds)&&position.total>0){
   const label=job.stage==='Transcriptie'?'Spraak':'Beeld';
   info.push(label+' tot '+time(position.seconds)+' van '+time(position.total));
  }
  if(Number.isFinite(waiting))info.push(time(waiting)+(phase==='paused'?' gepauzeerd':' in de wacht'));
  if(Number.isFinite(stage))info.push(time(stage)+' in deze stap');
  if(clock?.block&&Number.isFinite(clock.workMs)){
   const current=phase==='running'&&Number.isFinite(clock.blockStartedAt)?Math.max(0,now-clock.blockStartedAt):0;
   info.push(time(Math.floor((clock.workMs+current)/1000))+' gewerkt');
  }else if(Number.isFinite(elapsed)&&job.started)info.push(time(elapsed)+' sinds start');
  if(phase!=='running'&&job.checkpoint?.offset>0)info.push('Opgeslagen tot '+time(job.checkpoint.offset));
  if(phase==='running'&&Number.isFinite(percent)){
   const value=percent>99&&percent<100?99:Math.max(0,Math.min(100,Math.round(percent)));
   info.push(value+'% '+text);
  }
  if(phase==='running'&&!stale&&speed>0&&!job.pauseRequested){
   info.push(speed>=100000?(speed/1e6).toFixed(1).replace('.',',')+' MB/s':Math.max(1,Math.round(speed/1000))+' kB/s');
  }
  if(phase==='running'&&!stale&&!quiet&&!job.pauseRequested&&Number.isFinite(eta)&&eta>0){
   const rounded=clock||speed?Math.ceil(eta/10)*10:eta;
   notes.push('Laatste schatting · nog circa '+time(rounded)+' voor '+estimate);
  }
  if(quiet)notes.push('Al '+time(last)+' geen nieuwe voortgang gemeld. Controleer de stappen.');
  return {percent,info,notes};
 }

 const kindName={url:'Video importeren',analyze:'Analyse',live:'Opname analyseren',export:'MP4-export',preview:'Voorbeeld',montage:'Montagecontrole',cinematic:'Cinematic',watermark:'Watermerk'};
 const groupName={running:'Nu bezig',waiting:'Wachten',paused:'Gepauzeerd',failed:'Controleren',finished:'Afgerond'};
 const terminal={done:'Gereed',failed:'Mislukt',cancelled:'Geannuleerd',interrupted:'Onderbroken',stopped:'Gestopt'};
 function acceptsOriginal(job,source){
  if(job?.type!=='url'||job.status!=='failed'||job.errorCode!=='SOURCE_QUALITY'||!job.sourceId||
     job.retryBlocked||job.retryAvailable===false||job.sourceId!==source?.id||source.missing||source.retained||
     source.kind&&source.kind!=='video'||source.temporary||source.liveWindow||source.trashedAt||source.protected||
     source.private||source.privacyReview||source.sensitive||source.locked||source.blocked||source.manual||
     (source.platform||source.originPlatform||job.platform)!=='YouTube')return false;
  const {width,height,duration,audio}=source.media||{};
  return audio!==false&&Number.isFinite(duration)&&duration>240&&Number.isFinite(width)&&
   Number.isFinite(height)&&height>0&&width/height>1.45&&source.fullHD!==true&&(width<1920||height<1080);
 }
 function vodLink(value){
  const id=/^https?:\/\/(?:(?:www|m)\.)?twitch\.tv\/videos\/([1-9]\d{0,19})\/?(?:[?#]\S*)?$/i.exec(value.trim())?.[1];
  return id?'https://www.twitch.tv/videos/'+id:null;
 }
 function storySummary(job){
  const s=job.stories;
  if(!s)return '';
  const count=n=>Number.isSafeInteger(n)&&n>=0;
  const values=[[s.examined,'onderzocht'],[s.edited,'afgewerkt'],[s.held,'aangehouden']];
  if(job.originalVod)values.splice(1,0,[s.matched,'op Twitch gevonden']);
  const rows=values.filter(([n])=>count(n)).map(([n,label])=>'<span><b>'+n+'</b> '+label+'</span>');
  // The optional reader reports its final state only after the last block.
  const reading=job.stage==='Gesprekken lezen'&&bucket(job)==='running'&&count(s.read)&&count(s.total)&&s.read<s.total;
  const status=s.state==='interrupted'?'Verhaalcontrole onderbroken':
   reading?s.read+' van '+s.total+' tekstblokken gelezen':
   s.state==='off'?'Tweede verhaalcontrole uit':'';
  return (rows.length?'<p class="cvStories"><strong>Verhalen</strong>'+rows.join('')+'</p>':'')+
   (status?'<p class="cvStoryState">'+status+'</p>':'');
 }
 function label(job){
  if(job.status==='failed'&&job.errorCode==='SOURCE_QUALITY')return 'Kwaliteit controleren';
  if(!active(job))return terminal[job.status]||job.status||'Onbekend';
  if(bucket(job)==='paused')return job.waitingForWorker?'Gepauzeerd':'Wacht op opslagruimte';
  if(job.pauseRequested)return 'Pauze na dit blok';
  if(bucket(job)==='waiting')return job.queuePosition?'Plek '+job.queuePosition:'In de wacht';
  return 'Bezig';
 }
 function card(job,{esc,time,when,sources,clips,exported,cancelling,stale},now){
  const id=esc(job.id),phase=bucket(job);
  const items=(job.clipIds||[]).map(key=>clips.get(key)).filter(Boolean);
  const source=sources.get(items.length===1&&items[0].sourceId||job.sourceId);
  const scan=active(job)&&job.archiveVersion&&source?.radar?.mode==='full'&&source.radar.scan;
  const part=scan&&Number.isFinite(scan.start)&&scan.end>scan.start&&source.creator?
   source.creator+' · '+time(scan.start)+' – '+time(scan.end):'';
  const item=items[0],name=part||(output(job)&&item?.title)||job.title||job.name||source?.name||job.stage||'Taak';
  const live=job.window;
  const span=Number.isFinite(live?.start)&&live.end>live.start?' · vanaf opname '+time(live.start)+' – '+time(live.end):'';
  const original=/^[1-9]\d{0,19}$/.test(job.originalVod)?' · Twitch-opname '+job.originalVod:'';
  const heading=part?'Deelanalyse met extra beeld':(kindName[job.type]||'Taak')+span+original;
  const {percent,info,notes}=active(job)?metrics(job,time,now,stale||cancelling?.has(job.id)):{info:[],notes:[]};
  const actions=[],details=[];
  if(job.storageResult?.message)notes.push(job.storageResult.message);
  const btn=(data,key,title,more='')=>'<button type="button" data-'+data+'="'+esc(key)+'"'+more+'>'+esc(title)+'</button>';
  if(active(job)&&cancelling?.has(job.id)){
   actions.push(btn('cancel',job.id,'Annulering aangevraagd…',' disabled'));
  }else if(active(job)){
   const lastBlock=job.analysisClock?.block?job.analysisClock.block===job.analysisClock.blocks:job.stage==='Video-editor';
   if(job.type==='analyze'&&(job.waitingForWorker||phase!=='paused'&&!lastBlock)){
    const ready=phase==='waiting'||job.analysisClock&&!job.analysisClock.block;
    actions.push(btn('job',job.id,job.pauseRequested?(job.waitingForWorker?'Hervatten':'Pauze intrekken'):ready?'Pauzeren':'Pauze na dit blok',
     ' data-order="'+(job.pauseRequested?'resume':'pause')+'"'));
    if(!job.pauseRequested)details.push(btn('job',job.id,'Volgend blok vooraan',' data-order="first"'),btn('job',job.id,'Achteraan',' data-order="last"'));
   }
   if(['url','analyze','export','preview','cinematic','watermark','montage'].includes(job.type))actions.push(btn('cancel',job.id,'Annuleren'));
  }else{
   const {elapsed}=timing(job,now);
   if(job.updated||job.created)info.push(when(job.updated||job.created));
   if(Number.isFinite(elapsed)&&job.started)info.push(time(elapsed)+(job.analysisClock?' voor deze poging':' verstreken'));
   if(source?.missing){
    notes.push(source.sha256?'Bron ontbreekt. Kies het oorspronkelijke bestand.':'Bron ontbreekt. Zonder controlegegevens kun je alleen apart importeren.');
    actions.push(btn('replace',source.id,source.sha256?'Bron koppelen':'Apart importeren'));
   }else if(['failed','cancelled'].includes(job.status)&&job.type&&!['export','preview','montage'].includes(job.type)){
    const offset=job.checkpoint?.offset;
    const changed=job.analysisSource&&source?.sha256&&job.analysisSource!==source.id+':'+source.sha256;
    if(job.retryBlocked==='busy')notes.push('Er loopt al een taak voor deze bron.');
    else if(job.retryBlocked==='checkpoint'||changed){
     notes.push('Hervatten kan niet met dit opslagpunt. Controleer de bron.');
     if(source)actions.push(btn('analyze',source.id,'Bron bekijken'));
    }else if(job.retryAvailable===false)notes.push('Bron niet beschikbaar. Controleer het bestand.');
    else{
     const title=offset>0&&offset<job.totalAnalysisSeconds?'Hervatten vanaf '+time(offset):
      offset>0&&!job.totalAnalysisSeconds?'Hervatten vanaf laatste blok':'Opnieuw proberen';
     if(job.errorCode==='SOURCE_QUALITY'&&job.qualityLabel){
      const lower=source?.fullHD===false||parseInt(job.qualityLabel,10)<1080;
      actions.push(btn('retry',job.id,lower?'Opnieuw naar Full HD zoeken':'Hoogste kwaliteit opnieuw zoeken'),
       btn('retry',job.id,(lower?'Alleen proefmontage · ':'Doorgaan met ')+job.qualityLabel,' data-use-available="yes"'));
     }else actions.push(btn('retry',job.id,title));
     if(acceptsOriginal(job,sources.get(job.sourceId)))
      actions.push(btn('original-vod',job.id,'Gebruik Twitch-origineel',' aria-haspopup="dialog" aria-controls="originalSource"'));
    }
   }
   if(job.status==='done'&&!output(job)&&!job.prepareOnly&&!job.clipIds?.length){
    info.push(job.type==='live'?'Geen nieuwe clip in dit tijdvak':'Geen nieuw moment gevonden');
    if(source&&!source.missing)actions.push(btn('direct',job.sourceId,'Zelf knippen',' data-new="false"'));
   }else if(job.status==='done'&&job.prepareOnly&&source&&!source.missing)actions.push(btn('analyze',job.sourceId,'Bron bekijken'));
   if(job.type==='cinematic')actions.push('<a href="#cinematic">Open Cinematic</a>');
   if(job.type==='watermark')actions.push('<a href="#watermark">Open watermerk</a>');
   if(job.clipIds?.length&&!items.length)info.push('Clip niet meer in Mijn clips');
  }
  if(items.length>1){
   actions.push(btn('queue-clips',job.id,'Bekijk '+items.length+' clips'));
  }else if(item&&!active(job)){
   const current=exported(item);
   const render=job.type==='export'||job.type==='preview';
   const saved=render&&job.status==='done'&&job.output;
   const known=saved&&Number.isSafeInteger(saved.revision)&&saved.revision>0&&typeof saved.artifact==='string'&&saved.artifact;
   const same=known&&saved.artifact===item[job.type]?.artifact&&saved.revision===item[job.type]?.revision&&saved.revision===item.revision;
   const older=known&&saved.revision<item.revision;
   const reference=same?' data-artifact="'+esc(saved.artifact)+'" data-revision="'+saved.revision+'"':'';
   if(render&&job.status==='done'){
    info.push(!known?'Versie onbekend':older?'Eerdere versie · '+saved.revision:!same?'Deze versie is vervangen':
     job.type==='preview'?'Voorbeeld gereed':current?'MP4 beschikbaar · versie '+saved.revision:'MP4 ontbreekt');
    if(older&&job.type==='export')actions.push(btn('past-export',job.id,'Bekijk versie '+saved.revision,
     ' data-owner="'+esc(item.id)+'" data-revision="'+saved.revision+'"'));
   }
   if(job.type==='export'&&['failed','cancelled'].includes(job.status)&&source&&!source.missing)actions.push(btn('export',item.id,'Huidige versie exporteren',' data-revision="'+esc(item.revision)+'"'));
   if(current&&!['preview','montage'].includes(job.type))
    actions.push(btn('play-delivery',item.id,render&&!same?'Huidige versie bekijken':'Afspelen',reference));
   if(!source?.missing)actions.push(btn('edit',item.id,'Bewerken'));
   if(current&&!['preview','montage'].includes(job.type)&&(!render||same))actions.push(btn('reveal',item.id,'Toon in map',reference));
   else if(job.type==='export'&&!current)actions.push(btn('delivery',item.id,same?'Bestandslocatie':'Locatie huidige versie',reference));
  }
  if(job.roundId)actions.push(btn('queue-round',job.roundId,'Bekijk ronde'));
  if(job.selectionSummary?.stages?.proposal)actions.push(btn('explain-selection',job.id,'Waarom deze selectie?'));
  if(job.breaks?.length){
   details.push('<p>Onderbrekingen ('+job.breaks.length+') · '+Number(job.removedCount||0)+' clips naar prullenbak</p>');
   for(const pause of job.breaks)details.push('<p>'+time(pause.start)+' – '+time(pause.end)+' · '+esc(pause.reason)+' · '+(pause.confirmed?'Uitgesloten':'Controleer')+'</p>');
  }
  if(active(job)&&job.updated)details.push('<p>Laatste voortgang · '+esc(when(job.updated))+'</p>');
  if(job.retryBlocked!=='checkpoint'&&job.checkpoint?.offset>0&&job.checkpoint.offset<=job.totalAnalysisSeconds){
   details.push('<p>Opgeslagen tot '+time(job.checkpoint.offset)+' van '+time(job.totalAnalysisSeconds)+'</p>');
  }
  if(job.historyCount)details.push('<div data-history="'+id+'" data-count="'+Number(job.historyCount)+'" aria-live="polite"></div>');
  for(const event of job.events||[]){
   const local=event.time&&new Date(event.time).toLocaleTimeString('nl-NL');
   details.push('<p>'+esc(local)+' · '+esc(event.stage)+' · '+esc(event.detail)+'</p>');
  }
  return '<article class="job cvTask" data-task="'+id+'" data-phase="'+phase+'">'+
   '<div class="cvTaskHeading"><div><small>'+esc(heading)+'</small><h3>'+esc(name)+'</h3></div><span>'+esc(label(job))+'</span></div>'+
   (info.length||active(job)?'<p class="cvTaskMetrics">'+info.map(esc).join(' · ')+'</p>':'')+
   (active(job)&&phase==='running'?'<progress aria-label="Voortgang van '+esc(name)+'" max="100"'+(Number.isFinite(percent)?' value="'+Math.max(0,Math.min(100,percent))+'"':'')+'></progress>':'')+
   storySummary(job)+
   (notes.length||active(job)?'<p class="cvTaskNote"'+(notes.length?'':' hidden')+'>'+notes.map(esc).join(' · ')+'</p>':'')+
   (job.error?'<p class="problem">'+esc(job.error)+'</p>':'')+
   (actions.length?'<div class="cvTaskActions">'+actions.join('')+'</div>':'')+
   (details.length?'<details data-key="'+id+'"><summary>Verwerkingsstappen</summary>'+details.join('')+'</details>':'')+'</article>';
 }

 function view({$,esc,time,when,update,exported,api}){
  let state,kind='all',limits={},stale,ageTimer,arrival,arrivalAt;
  const cancelling=new Set();
  const context={esc,time,when,exported,cancelling};
  const noticeBox=$('#queueNotice'),list=$('#allJobs');
  $('#error').after(noticeBox);
  const history=new Map();
  async function reveal(box){
   if(!box||box.dataset.requested)return;
   box.dataset.requested='yes';
   const id=box.dataset.history,key=id+'@'+box.dataset.count;
   box.textContent='Verwerkingsstappen laden…';
   try{
    if(!history.has(key)){
     if(history.size>=20)history.delete(history.keys().next().value);
     history.set(key,api('/api/jobs/'+encodeURIComponent(id)+'/history'));
    }
    const body=await history.get(key);
    if(!box.isConnected)return;
    box.replaceChildren();
    for(const event of body.events){
     const p=document.createElement('p');
     p.textContent=[event.time&&new Date(event.time).toLocaleTimeString('nl-NL'),event.stage,event.detail].filter(Boolean).join(' · ');
     box.append(p);
    }
    if(!body.events.length)box.textContent='Geen stappen bewaard.';
   }catch{
    history.delete(key);
    delete box.dataset.requested;
    box.textContent='Laden mislukt. ';
    const again=document.createElement('button');
    again.type='button';again.textContent='Opnieuw laden';
    again.onclick=()=>reveal(box);box.append(again);
   }
  }
  list.addEventListener('toggle',event=>{
   if(event.target.open)void reveal(event.target.querySelector('[data-history]'));
  },true);
  function accept(value){
   state=value;
   context.pending=new Map(state.jobs.filter(active).map(job=>[job.id,job]));
   for(const id of cancelling)if(!context.pending.has(id))cancelling.delete(id);
   context.sources=new Map(state.sources.map(source=>[source.id,source]));
   context.clips=new Map(state.clips.map(clip=>[clip.id,clip]));
  }
  function jobCard(job){
   return card(job,context,stale?.lastGood??Date.now());
  }
  // An unchanged revision should not replace buttons, scroll positions or
  // open event history just to advance elapsed time.
  function tick(){
   if(arrival&&Date.now()-arrivalAt>=12000)draw();
   if(!context.pending?.size)return;
   const now=stale?.lastGood??Date.now();
   for(const node of document.querySelectorAll('.cvTask[data-task]')){
    const job=context.pending.get(node.dataset.task);
    if(!job)continue;
    const {info,notes}=metrics(job,time,now,stale||cancelling.has(job.id));
    const line=node.querySelector('.cvTaskMetrics'),note=node.querySelector('.cvTaskNote');
    // A hidden row may still be the finished snapshot of a retried task.
    if(!line||!note)continue;
    if(line.textContent!==info.join(' · '))line.textContent=info.join(' · ');
    if(note.textContent!==notes.join(' · '))note.textContent=notes.join(' · ');
    note.hidden=!notes.length;
   }
  }
  const locked=new Set();
  function controls(root){
   for(const button of root.querySelectorAll('.cvTask button[data-order],.cvTask button[data-cancel],.cvTask button[data-retry],.cvTask button[data-original-vod],.cvTask button[data-export]')){
    const id=button.closest('[data-task]').dataset.task;
    button.disabled=Boolean(stale)||locked.has(id)||cancelling.has(id);
    if(cancelling.has(id)&&button.dataset.cancel)button.textContent='Annulering aangevraagd…';
   }
  }
  function lock(id,busy){
   if(!id)return true;
   if(busy&&(stale||locked.has(id)||cancelling.has(id)))return false;
   if(busy)locked.add(id);else locked.delete(id);
   controls(document);
   return true;
  }
  // An accepted cancel request can precede the worker's terminal status.
  function cancelRequested(id){
   if(!context.pending?.has(id))return;
   cancelling.add(id);
   controls(document);
  }
  function chooseKind(next){
   kind=next;limits={};arrival=null;
   for(const el of $('#queueKinds').querySelectorAll('button'))el.setAttribute('aria-pressed',String(el.dataset.kind===kind));
  }
  function openTask(job){
   if(!matchesKind(job,kind))chooseKind('all');
   arrival=job.id;
   arrivalAt=Date.now();
   location.hash='queue';
  }
  function draw(){
   if(location.hash!=='#queue'){arrival=null;return;}
   if(!state)return;
   const groups=group(state.jobs,kind);
   const count=groups.running.length+groups.waiting.length+groups.paused.length;
   const waitingForSnapshot=arrival&&!state.jobs.some(job=>job.id===arrival);
   const delayed=waitingForSnapshot&&Date.now()-arrivalAt>=12000;
   const summary=(stale?'Laatst bekende stand · ':'')+(delayed?'Taak aangemaakt. De status ontbreekt nog. Controleer de verbinding.':
    waitingForSnapshot?'Nieuwe taak ophalen…':count?count+(count===1?' open taak':' open taken'):'Geen taken actief');
   // Once the owner has moved on, a late response must not steal focus.
   if(delayed)arrival=null;
   if($('#queueSummary').textContent!==summary)$('#queueSummary').textContent=summary;
   const html=[];
   for(const [phase,jobs] of Object.entries(groups)){
    if(!jobs.length)continue;
    let limit=limits[phase]||(phase==='failed'?3:10);
    if(arrival){
     const position=jobs.findIndex(job=>job.id===arrival)+1;
     if(position>limit)limits[phase]=limit=position;
    }
    const more=jobs.length>limit?'<button type="button" class="cvMore" data-more="'+phase+'">Meer tonen ('+(jobs.length-limit)+')</button>':'';
    html.push('<section class="cvQueueGroup"><h2>'+groupName[phase]+' <small>'+jobs.length+'</small></h2>'+
     jobs.slice(0,limit).map(jobCard).join('')+more+'</section>');
   }
   const focus=document.activeElement,task=focus?.closest('[data-task]');
   update('#allJobs',html.join('')||(waitingForSnapshot?'':'<div class="cvQueueEmpty"><h2>Nog geen taken</h2><p>Kies een video om een clip te maken.</p><a href="#home">Kies een video</a></div>'));
   controls(list);
   // The hash change and the first snapshot containing the job can arrive in either order.
   if(arrival&&!$('#queue').hidden){
    const row=[...list.querySelectorAll('[data-task]')].find(el=>el.dataset.task===arrival);
    if(row){
     arrival=null;
     row.tabIndex=-1;
     row.focus({preventScroll:true});
     row.scrollIntoView({block:'nearest'});
     return;
    }
   }
   if(!focus?.isConnected){
    const row=task&&[...list.querySelectorAll('[data-task]')].find(el=>el.dataset.task===task.dataset.task);
    if(row){
     // Never move keyboard focus from Cancel to Retry or Export at the same index.
     const same=[...row.querySelectorAll('button,a,summary')].find(el=>!el.disabled&&
      el.tagName===focus.tagName&&el.href===focus.href&&JSON.stringify(el.dataset)===JSON.stringify(focus.dataset));
     if(!same)row.tabIndex=-1;
     (same||row).focus({preventScroll:true});
    }else if(focus?.dataset.more){
     [...list.querySelectorAll('[data-more]')].find(el=>el.dataset.more===focus.dataset.more)?.focus({preventScroll:true});
    }
   }
  }
  function notice(snapshot){
   if(!snapshot.problem&&!stale)return;
   clearInterval(ageTimer);
   stale=snapshot.problem?snapshot:null;
   context.stale=Boolean(stale);
   noticeBox.hidden=!stale;controls(document);
   if(!stale)return;
   function age(){
    const elapsed=stale.lastGood==null?null:Math.max(0,Math.floor((Date.now()-stale.lastGood)/1000));
    const message=elapsed==null?'Nog geen status ontvangen.':'Laatste bekende stand · '+(elapsed<60?elapsed+' s':time(elapsed))+' geleden.';
    const status=stale.problem.request?.status;
    const retry=stale.retryAt===null?null:Math.ceil((stale.retryAt-Date.now())/1000);
    const action=retry===null?'Controleer de verbinding met de studio.':retry>0?'Nieuwe poging over '+retry+' s.':'Opnieuw verbinden…';
    $('#queueAge').textContent=message+' '+(status===401||status===403?'Toegang geweigerd.':action);
   }
   age();ageTimer=setInterval(age,1000);
   $('#queueDiagnostic').textContent=stale.problem.request?diagnostic(stale.problem.request):'Geen verzoekgegevens beschikbaar.';
   if(!state)$('#queueSummary').textContent='Status onbekend';
   draw();
  }
  $('#queueKinds').addEventListener('click',event=>{
   const button=event.target.closest('[data-kind]');
   if(!button)return;
   chooseKind(button.dataset.kind);
   draw();
  });
  document.addEventListener('click',event=>{
   const button=event.target.closest('button');
   if(!button)return;
   const data=button.dataset;
   if(data.queueTask){
    const job=state.jobs.find(row=>row.id===data.queueTask);
    if(job)openTask(job);
   }
   if(data.more&&list.contains(button)){
    const phase=data.more;
    limits[phase]=(limits[phase]||(phase==='failed'?3:10))+20;draw();
   }
   if(data.queueClips){
    const job=state.jobs.find(row=>row.id===data.queueClips);
    if(job?.clipIds?.length)window.clipLibrary.open({clipIds:job.clipIds,resultId:job.status==='done'?job.id:null});
   }
   if(data.queueRound)window.clipLibrary.open({roundId:data.queueRound});
  });
  window.addEventListener('hashchange',draw);
  return {accept,draw,tick,jobCard,notice,lock,cancelRequested,openTask};
 }
 const queue={view,request,pollVisible,synchronizer,readState,delay,timing,progress,group,card,bucket,diagnostic,acceptsOriginal,vodLink};
 if(typeof module!=='undefined'&&module.exports)module.exports=queue;
 else window.clipQueue=queue;
})();
