'use strict';
const fs=require('node:fs'),path=require('node:path');
const {setTimeout:delay}=require('node:timers/promises');
const archive=require('./archive');
const discovery=require('./archive-discovery');
const missed=require('./live-recovery');
const gapStatus=require('./archive-gap-status');
const {coverage,summary,busy,transcript,matches}=require('./archive-coverage');

const key=id=>'archive-v2-'+id;
const kind='archive-search';
// Quick search has a shared 20 minute transfer budget. Waiting on the local
// analysis slots spends only the outer (one day) deadline. A stop still wins.
function searchBudget(parent,quick,ms=1200000,now=()=>performance.now()){
 const limit=new AbortController();
 const signal=AbortSignal.any([parent,limit.signal]);
 let remaining=ms,started,timer;
 function pause(){
  if(!timer)return;
  clearTimeout(timer);timer=null;
  remaining-=now()-started;
 }
 function resume(){
  if(!quick||timer||signal.aborted)return;
  started=now();
  const expire=()=>limit.abort(new DOMException('Search timed out','TimeoutError'));
  if(remaining<=0)return expire();
  timer=setTimeout(expire,remaining);
  timer.unref();
 }
 resume();
 return {signal,pause,resume};
}
const ready=s=>!!s?.file&&!s.trashedAt&&!s.temporary&&fs.existsSync(s.file);
const overview=vod=>({vod:vod.id,name:vod.host,login:vod.login,date:vod.date,duration:vod.duration,streamId:vod.streamId,
 title:vod.title,mode:vod.mode,range:vod.range,muted:vod.muted,anchorState:vod.anchorState,marks:vod.marks});
function localCues(vod,entries,get){
 const proposals=[];
 for(const ref of entries){
  const source=get(ref.sourceId,'source');
  if(!matches(source,ref,vod.id)||source.radar.mediaEnd<=vod.range.start||source.radar.origin>=vod.range.end)continue;
  const job=get(ref.jobId,'job');
  if(!job||job.status!=='done')continue;
  const {origin,muted}=source.radar;
  const silences=archive.union([...(muted||[]),...(vod.muted||[])]);
  const lines=transcript(source,job,get).filter(line=>archive.valid(line)&&
   !silences.some(m=>m.end>line.start+origin&&m.start<line.end+origin));
  if(lines.length<2)continue;
  for(const p of require('./narrative').scan(lines,source.media.duration)){
   proposals.push({at:source.radar.origin+p.peak,score:p.score});
  }
 }
 return proposals.sort((a,b)=>b.score-a.score).map(p=>p.at);
}
function youtubeState(jobs,sources,canonical){
 const seen=new Set(),pending=new Set(),retry=new Map(),latest=new Set(),available=new Set();
 for(const s of sources)if(s.platform==='YouTube'&&ready(s)){
  available.add(s.id);
  const url=canonical(s.originalUrl||s.url);
  if(url)seen.add(url);
 }
 for(const j of jobs.filter(j=>j.type==='url'&&j.url).sort((a,b)=>String(b.created).localeCompare(String(a.created)))){
  const url=canonical(j.url);
  if(!url)continue;
  if(busy(j)){seen.add(url);pending.add(url);retry.delete(url)}
  if(j.prepareOnly||latest.has(url)||pending.has(url))continue;
  latest.add(url);
  if(['failed','cancelled'].includes(j.status)&&(!j.sourceId||available.has(j.sourceId))){
   if(j.sourceId)seen.delete(url);
   if(!seen.has(url))retry.set(url,j.id);
  }
 }
 return {seen,pending,retry};
}
function register(app,services){
 require('./archive-match').register(app,services);
 const {get,save,all,DATA,ingest,radar,disk,schedule,analyze,optionsFor,newJob,controllers,sourceThumbnail,
  radarState,begin,finish,stop,network}=services;
 const dependencies={get,rendered:c=>!!c.export?.file&&fs.existsSync(path.join(DATA,'exports',c.export.file))};
 const catalog=services.catalog||discovery.lookup;
 const discover=services.discover||discovery.discover;
 const canonical=value=>{try{const m=ingest.recognize(value);if(m.platform==='YouTube')return m.url}catch{}};
 const active=id=>radarState.active&&radarState.results.some(r=>r.vod===id);
 const running=new Set();
 app.post('/api/radar/stop',(req,res)=>{
  if(!req.is('application/json'))return res.sendStatus(400);
  stop();res.json({ok:true});
 });
 app.post('/api/radar/youtube',async(req,res)=>{
  if(!req.is('application/json'))return res.sendStatus(400);
  try{
   const {seen,pending,retry}=youtubeState(all('job'),all('source'),canonical);
   const {handle,kind,limit,includeSeen}=req.body;
   const signal=AbortSignal.timeout(30000);
   await network.waitForBackground(signal);
   const rows=await ingest.archive(handle,signal,{kind,limit,seen:includeSeen===true?undefined:seen});
   res.json(rows.map(r=>({...r,queued:pending.has(r.url),processed:seen.has(r.url),retryJobId:retry.get(r.url)})));
  }catch{res.status(400).json({error:'Geen YouTube-archief gevonden. Controleer de kanaalnaam of probeer later opnieuw.'})}
 });
 app.get('/api/radar/coverage',(_,res)=>{
  res.set('Cache-Control','no-store');
  const records=all(kind).sort((a,b)=>b.updated.localeCompare(a.updated));
  const extras=records.length?require('./archive-coverage').rechecks(services.storyPasses?.()??all('job')):null;
  res.json(records.map(r=>summary(r,{...dependencies,extras},active(r.vod))));
 });
 app.get('/api/radar/missed',(_,res)=>{
  res.set('Cache-Control','no-store');
  res.json(gapStatus.list(all,dependencies,active));
 });
 app.post('/api/radar/preview',async(req,res)=>{
  if(!req.is('application/json'))return res.sendStatus(400);
  const controller=new AbortController();
  res.once('close',()=>controller.abort());
  function estimate(vod){
   const prior=get(key(vod.id),kind);
   const covered=prior?coverage({...prior,date:vod.date,streamId:vod.streamId},dependencies,vod.range).covered:[];
   return archive.estimate(archive.plan(vod,covered));
  }
  try{
   const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(60000)]);
   const id=req.body?.liveGap;
   if(id!==undefined){
    const vod=await missed.preview(id,{get,catalog,signal});
    return res.json([{...overview(vod),liveGap:id,estimate:estimate(vod)}]);
   }
   const opts=archive.request(req.body),target=opts.targets[0];
   if(opts.targets.length!==1)archive.fail('Kies één kanaal of opnamelink.');
   const rows=await catalog(target,opts,new Set(),signal,{list:true});
   const choices=rows.map(vod=>{
    try{
     vod.range=archive.bounds(vod.duration,opts,target.mark);
     vod.mode=opts.mode;vod.marks=opts.marks;
     return {...overview(vod),estimate:estimate(vod)};
    }catch(error){return {...overview(vod),...archive.category(error)}}
   });
   res.json(choices);
  }catch(error){res.status(400).json(archive.category(error))}
 });
 async function run(t,opts,body,used,budget,row){
  const {signal}=budget;
  let record;
  function persist(status='fetching'){
   record={...record,...row,status,updated:new Date().toISOString()};
   save(kind,record);
  }
  async function capacity(){
   // At most two archive analyses in flight. Captures and the shared worker
   // queue keep their own priority. Stopping collection leaves launched jobs.
   while(true){
    for(const id of running)if(!busy(get(id,'job')))running.delete(id);
    if(running.size<2)break;
    signal.throwIfAborted();row.waiting=true;
    budget.pause();
    try{await delay(1000,undefined,{signal})}finally{budget.resume()}
   }
   delete row.waiting;
   signal.throwIfAborted();disk.check();
  }
  async function launch(source,prior){
   const retry=prior?.job;
   if(retry&&controllers.has(retry.id))archive.fail('De vorige poging wordt nog afgesloten. Hervat straks.','busy');
   signal.throwIfAborted();disk.check();
   if(!prior){
    await sourceThumbnail(source);
    signal.throwIfAborted();
    source.radar.side=['left','right'].includes(body.sides?.[t.name])?body.sides[t.name]:'auto';
    save('source',source);
    Object.defineProperty(source,'committed',{value:true});
   }
   const job=retry||newJob({sourceId:source.id,type:'analyze',archiveVersion:archive.version,
    options:optionsFor({preset:'viral-streamer',humorOnly:body.humorOnly===true,storyMix:body.storyMix??(body.humorOnly==null),
     range:['15-30','compact'].includes(body.range)?body.range:'story',language:body.language,
     threshold:opts.count==='auto'?58:0,asr:true,selection:opts.count==='auto'?'auto':String(opts.count),style:'bold'})});
   if(retry){job.status='queued';delete job.error;delete job.errorCode;save('job',job)}
   const ref={sourceId:source.id,jobId:job.id,scan:source.radar.scan,sha256:source.sha256,version:archive.version};
   if(body.liveGap)ref.liveGap=body.liveGap;
   if(prior)Object.assign(prior.ref,ref);
   else record.entries.push(ref);
   row.jobs.push(job.id);
   running.add(job.id);
   persist();
   schedule(job,s=>analyze(job,source,optionsFor(job.options),s),false);
  }
  try{
   disk.check();
   const cached=body.liveGap===undefined&&t.id&&opts.mode==='gaps'&&get(key(t.id),kind);
   const vod=cached?{id:cached.vod,host:cached.name,login:cached.login,duration:cached.duration,streamId:cached.streamId,title:cached.title,
    date:cached.date,muted:cached.muted,mode:'gaps',count:opts.count,range:archive.bounds(cached.duration,opts,t.mark)}:
    await discover(t,opts,used,signal);
   if(body.liveGap!==undefined)missed.verify(body.liveGap,opts,vod,get);
   used.add(vod.id);
   const id=key(vod.id),previous=get(id,kind);
   record={id,version:archive.version,vod:vod.id,streamId:vod.streamId,date:vod.date,range:vod.range,entries:previous?.entries||[]};
   Object.assign(row,overview(vod),{total:0,bytes:0,reused:0});
   const {covered,reusable}=coverage(record,dependencies,vod.range);
   if(vod.mode==='quick'&&vod.range.mark==null)vod.cues=localCues(vod,record.entries,get);
   const pending=archive.plan(vod,covered);
   for(const prior of reusable){
    const core=prior.source.radar.scan;
    if(!pending.some(p=>archive.valid(archive.clip(core,p)))||!archive.missing(core,covered).length)continue;
    await capacity();
    await launch(prior.source,prior);
    covered.push(core);row.reused++;
   }
   vod.picks=archive.plan(vod,covered);
   if(vod.picks.length&&vod.mode==='quick'&&vod.range.mark==null){
    if(!vod.inspection)await network.waitForBackground(signal);
    const inspection=vod.inspection||await ingest.inspect(discovery.url(vod.id),signal);
    discovery.verify(inspection,vod.id,vod.fixedWindow?vod.range:undefined);
    if(!vod.inspection)Object.defineProperty(vod,'inspection',{value:inspection});
    vod.cues.push(...(inspection.raw.chapters||[]).map(c=>c.start_time).filter(Number.isFinite));
    vod.picks=archive.searchOrder(vod,archive.plan(vod,covered));
   }
   row.estimate=archive.estimate(vod.picks);
   row.total=vod.picks.length+row.reused;
   persist();
   if(!vod.picks.length){
    row.cached=true;
   }else{
    vod.quality=body.quality==='scan'?'scan':'edit';
    const result=await radar.collect(vod,DATA,signal,launch,{check:disk.check,before:capacity,update(change){
     Object.assign(row,change);
     if(change.total!=null)row.total=change.total+row.reused;
     if(change.bytes==null)persist();
    }});
    if(result?.failed.length||result?.absent.length)row.partial=true;
    if(!row.jobs.length)archive.fail('Geen bruikbare videovensters. Gebruik een eigen opname of hervat later.','missing');
   }
   persist(row.partial?'partial':'collected');
  }catch(error){
   if(signal.aborted){
    row.error=signal.reason?.name==='TimeoutError'?'Zoektijd verstreken. Hervat de gemiste stukken.':'Ophalen gestopt. Gestarte analyses lopen door.';
    row.code='stopped';
   }else Object.assign(row,archive.category(error));
   if(record)persist(signal.aborted?'stopped':'failed');
  }
 }
 app.post('/api/radar',async(req,res)=>{
  if(!req.is('application/json'))return res.sendStatus(400);
  let opts;
  try{
   opts=archive.request(req.body);
   if(req.body.liveGap!==undefined){
    missed.locate(req.body.liveGap,get);
    if(opts.mode!=='gaps'||opts.targets.length!==1||!opts.targets[0].id)archive.fail('Controleer eerst de opname voor dit gemiste stuk.');
   }
  }catch(error){return res.status(400).json(archive.category(error))}
  if(radarState.active)return res.status(409).json({error:'Radar is nog bezig.'});
  const budget=searchBudget(AbortSignal.any([begin(),AbortSignal.timeout(86400000)]),opts.mode==='quick');
  const {signal}=budget;
  const results=[];
  Object.assign(radarState,{results,active:true,stopped:false});
  res.status(202).json({started:true});
  try{
   for(const job of all('job'))if(job.archiveVersion&&busy(job))running.add(job.id);
   const used=new Set(all('source').filter(ready).map(s=>s.radar?.vod||/-(\d{8,})-\d+\.mp4$/.exec(s.name)?.[1]||/videos\/(\d+)/.exec(s.attributionUrl)?.[1]));
   for(const t of opts.targets){
    if(signal.aborted)break;
    const row={name:t.name||t.id,jobs:[]};results.push(row);
    await run(t,opts,req.body,used,budget,row);
    if(['storage','limit'].includes(row.code)||row.anchorState==='limit')break;
   }
  }finally{budget.pause();radarState.active=false;radarState.stopped=signal.aborted;finish()}
 });
}
module.exports={register,overview,youtubeState,key,kind,searchBudget};
