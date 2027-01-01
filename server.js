if(require.main===module){
 require('./scripts/launcher').main();
 return;
}
const express=require('express');
const multer=require('multer');
const {Transform,pipeline}=require('node:stream');
const resources=require('./lib/resources');
const fs=require('node:fs');
const fsp=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const crypto=require('node:crypto');
const {DatabaseSync}=require('node:sqlite');
const intelligence=require('./lib/highlights');
const media=require('./lib/media');
const ingest=require('./lib/ingest');
const {transferClock}=require('./lib/transfer-meter');
const faces=require('./lib/faces');
const {framingFor,checkRender}=require('./lib/short-video');
const preferences=require('./lib/editorial-preferences');
const {durationOf,editSegments,studioOptions,withMontage}=require('./lib/editor');
const {suspectOutro,repairRepetition,cleanCues,streamerTitle,gameplayMoments,reactions}=require('./lib/stream-review');
const {openingQuestion,sparseSegment,draftName}=require('./lib/short-captions');
const {setTimeout:delay}=require('node:timers/promises');
const {analyzeSpeech}=require('./lib/semantic');
const discourse=require('./lib/discourse');
const {loadWhisper,speechPass,detectLanguage,estimateCues,assessTranscript,decodeSpeech}=require('./lib/speech');
const parakeet=require('./lib/parakeet');
const cinematic=require('./lib/cinematic');
const watermark=require('./lib/watermark');
const ROOT=__dirname;
const testRun=process.env.CLIPVERSE_TEST_RUN;
if(testRun&&!/^[a-z0-9-]+$/.test(testRun))throw Error('Ongeldige naam voor geïsoleerde testrun.');
const DATA=testRun?path.join(ROOT,'test-output',testRun,'api'):
 path.join(ROOT,process.env.CLIPVERSE_TEST_DATA==='viral'?'test-output/viral-streamer/api':process.env.CLIPVERSE_TEST_DATA==='1'?'data/test-integration':'data');
for(const p of ['uploads','exports','models','tmp','tmp/live-analysis','tmp/rolling']) fs.mkdirSync(path.join(DATA,p),{recursive:true});
let desktopRoot;
if(!testRun&&!process.env.CLIPVERSE_TEST_DATA){
 try{desktopRoot=JSON.parse(fs.readFileSync(path.join(DATA,'desktop-library.json'),'utf8')).root}
 catch(e){if(e.code!=='ENOENT')console.warn('Ongeldige instelling voor de bureaubladmap.')}
}
const db=new DatabaseSync(path.join(DATA,'clipverse.sqlite'));
const readerCache=require('./lib/reader-cache')(DATA);
db.exec('PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS records(id TEXT PRIMARY KEY, kind TEXT NOT NULL, body TEXT NOT NULL);');
const {all,get,save}=require('./lib/record-store').records(db);
const controllers=new Map(), monitors=new Map(), broadcasts=new Map(), liveAudience=new Map();
const settingsId='resource-settings';
let settings=resources.restoreSettings(get(settingsId,'settings')?.values);
const disk=resources.storage(DATA,()=>settings);
resources.network.configure(()=>settings,disk.writable,os.freemem,resources.cpuMeter());
const workSettings=()=>resources.effective(settings);
const rolling=path.join(DATA,'tmp','rolling');
const acquisitions=require('./lib/source-acquisition');
const sourceQuality=require('./lib/source-quality');
const transfers=acquisitions.sharedWork(),uploads=acquisitions.sharedWork();
const inspectVideo=acquisitions.videoInspector(ingest,transfers);
const {clearWork, importError} = require('./lib/task-recovery');
function removeScratch(parent,dir){
 const target=path.resolve(dir);
 if(path.dirname(target)!==parent)throw Error('Ongeldige map voor tijdelijke bestanden.');
 return fsp.rm(target,{recursive:true,force:true});
}

media.configure({mode:()=>workSettings().mode,analysisMode:()=>monitors.size?'eco':workSettings().mode,threads:()=>workSettings().mode==='eco'?Math.min(2,settings.cpuThreads):settings.cpuThreads,check:disk.check});
faces.configure(()=>workSettings().cpuThreads);
parakeet.configure(workSettings,()=>monitors.size>0);
const newest=(a,b)=>String(b.created||'').localeCompare(String(a.created||'')) || String(b.id).localeCompare(String(a.id));
const {presets,presetSettings}=require('./lib/short-presets');
const finishing=require('./lib/finishing');
const storyTools=require('./lib/story-tools');
const app=express();
const monitorResume=require('./lib/monitor-resume');
let ready=true, lifecycle;
app.use('/api',(req,res,next)=>ready?next():res.status(503).json({error:'CLIPVERSE herstelt de opgeslagen taken. Probeer het zo opnieuw.'}));
const restart=require('./lib/update-restart').restartControl(app,{
 get installation(){return lifecycle?.installation;},
 get managedInstance(){return lifecycle?.instance;},
 available:()=>Boolean(lifecycle?.connected()),
 shutdown:()=>lifecycle.shutdown(),
 interrupt:interruptForRestart,
 blockers:(now)=>({
  work:Number(scanning)||Number(storyTools.busy())||(now?0:controllers.size||activeAnalysis.size||queue.length)||Number(busy)||proxies.size||transfers.size()||uploads.size(),
  monitors:monitors.size,
  publishing:Number(publishing.busy()),
  due:!now&&Number(all('submission').some(job=>job.waiting&&!job.reminder&&job.at<=Date.now()+120000&&job.at>Date.now()-10000))
 })
});
app.use((req,res,next)=>{const origin=req.get('origin'); if(origin&&!(testRun&&/^http:\/\/127\.0\.0\.1:\d+$/.test(origin)&&origin==='http://'+req.get('host'))&&!['http://127.0.0.1:3212','http://localhost:3212','http://127.0.0.1:3211','http://127.0.0.1:3213'].includes(origin)) return res.status(403).json({error:'Andere origin geweigerd'});res.set('X-Content-Type-Options','nosniff'); next();});
app.use(express.json({limit:'2mb'}));
const versions=require('./lib/versions').register(app,{db,get});
const evidence=require('./lib/evidence').register(app,{get,save,all,DATA,desktopRoot,versions,db});
require('./lib/blind-review').register(app,{get,save,all,DATA});
require('./lib/comparison-art').register(app,{get,save,DATA,disk});
require('./lib/context-video').register(app,{get});
const preflight=require('./lib/preflight');
preflight.register(app,{get,save,all,DATA,media});
require('./lib/remake').register(app,{get,save,all,enqueue,localLines,inspectSourceTracks});
require('./lib/delivery').register(app,{DATA,get,save,desktopRoot,recordDownload,checkSpace:disk.check,allowReveal:!testRun&&!process.env.CLIPVERSE_TEST_DATA});
require('./lib/shorts-trial').register(app,{save,all});
require('./lib/calendar').register(app,{DATA,get,save,desktopRoot});
const dataAccount=testRun||process.env.CLIPVERSE_TEST_DATA?require('./lib/accounts').accounts(async()=>({}),async()=>{throw Error()}):require('./lib/accounts').accounts();
const five=require('./lib/five').register(app,{all,get,save,DATA,account:dataAccount,enabled:!testRun&&!process.env.CLIPVERSE_TEST_DATA});
const liveFive=require('./lib/live-five').register(app,{all,get,save,inspect:inspectLive,launch:launchMonitor,monitors,limit:()=>settings.channels,stopping:()=>restart.stopping()||!ready,optionsFor});
const publishing=require('./lib/publish').register(app,{get,save,all,DATA,probe:media.probe,port:testRun?0:3212,
 canPoll:()=>ready&&!restart.stopping(),
 account:dataAccount});
const twitchAccess=testRun||process.env.CLIPVERSE_TEST_DATA?null:require('./lib/twitch-access').access();
const vidiq=testRun||process.env.CLIPVERSE_TEST_DATA?null:require('./lib/vidiq-access').access();
vidiq?.register(app);
const cloudImport=vidiq&&require('./lib/vidiq-import').provider(vidiq,resources.network);
if(twitchAccess)app.post('/api/twitch/connect',twitchAccess.connect);
require('./lib/discovery').register(app,{get,save,all},twitchAccess?.get);
app.get('/title-reference.js',(_,res)=>{
 res.set('Cache-Control','no-store').type('js').send('globalThis.clipverseTitleArt='+JSON.stringify(require('./lib/title-reference').library())+';');
});
app.get('/studio-captions.js',(req,res)=>res.sendFile(path.join(ROOT,'lib','short-captions.js')));
app.get('/name-review.js',(req,res)=>res.sendFile(path.join(ROOT,'lib','name-review.js')));
app.get('/api/short-presets',(req,res)=>res.json(presets));
// Compare UI files as well as the service. No project, media or user files
// belong in the version signature sent to the desktop.
function studioVersion(){
 const files=[__filename];
 for(const dir of ['lib','public','public/motion']){
  const base=path.join(ROOT,dir);
  for(const name of fs.readdirSync(base).sort()){
   if(/\.(js|html|css)$/i.test(name))files.push(path.join(base,name));
  }
 }
 const signature=crypto.createHash('sha256');
 for(const file of files){
  const stat=fs.statSync(file);
  signature.update(JSON.stringify([path.relative(ROOT,file),stat.size,stat.mtimeMs]));
 }
 return signature.digest('hex');
}
const loadedVersion=studioVersion();
app.get('/api/studio-version',(req,res)=>res.set('Cache-Control','no-store').json({current:loadedVersion===studioVersion(),version:loadedVersion}));
app.get('/favicon.ico',(req,res)=>res.status(204).end());
for(const page of ['home','create','live','batch','projects','mine','library','insights','calendar','edit','cinematic','watermark','templates','queue','settings']){
 app.get('/'+page,(req,res)=>res.redirect('/#'+page));
}
app.use(express.static(path.join(ROOT,'public')));
const upload=multer({limits:{files:1},storage:{
 _handleFile(req,file,callback){
  const filename=crypto.randomUUID(), target=path.join(DATA,'uploads',filename);
  const output=fs.createWriteStream(target,{flags:'wx'});
  let received=0;
  const guard=new Transform({transform(chunk,encoding,done){
   try{
    received+=chunk.length;
    if(file.fieldname==='logo'&&received>8*1024**2)throw Error('Kies een PNG-logo van maximaal 8 MiB.');
    disk.check(chunk.length);done(null,chunk);
   }catch(error){done(error);}
  }});
  const abort=()=>guard.destroy(Error('Uploadverbinding gesloten.'));
  req.once('aborted',abort);
  pipeline(file.stream,guard,output,error=>{
   req.off('aborted',abort);
   if(error)fsp.rm(target,{force:true}).then(()=>callback(error),()=>callback(error));
   else callback(null,{path:target,filename,size:output.bytesWritten});
  });
 },
 _removeFile(req,file,callback){fs.rm(file.path,{force:true},callback);}
}});
const queue=[]; let busy=false, transcriber, whisperThreads, wordTimestamps=true;
function event(job,stage,detail,progress=null){if(stage!==job.stage)positions.clear(job.id);job.stage=stage;job.progress=progress;job.updated=new Date().toISOString();job.events.push({time:job.updated,stage,detail});if(job.events.length>100)job.events.shift();save('job',job);}
const ordering=new Map(all('ordering').map(item=>[item.jobId,item]));
const liveReview=require('./lib/live-review');
const privacy=require('./lib/privacy-cues');
const nextTask=liveReview.scheduler();
async function drain(){
 if(busy)return;
 busy=true;
 try{
  while(queue.length){
   const next=nextTask(queue,ordering,activeAnalysis);
   if(!next)break;
   queue.splice(queue.indexOf(next),1);
   await next.run();
  }
 }finally{busy=false;}
}
const liveAnalysis=require('./lib/live-analysis');
const liveLane=liveAnalysis.lane(),liveSpeech=liveAnalysis.rollingSpeech(),liveVisuals=liveAnalysis.rollingVisuals();
function enqueue(fn,id,kind,interactive=false){
 return new Promise((resolve,reject)=>{
  queue.push({id,kind,interactive,queuedAt:new Date().toISOString(),async run(){try{resolve(await fn());}catch(error){reject(error);}}});
  void drain();
 });
}
app.post('/api/jobs/:id/order',(req,res)=>{
 const job=get(req.params.id,'job');
 if(!job||job.type!=='analyze'||!['running','queued'].includes(job.status))throw Error('Alleen lopende bronanalyses kunnen worden ingepland.');
 const entry={id:'order-'+job.id,jobId:job.id,...ordering.get(job.id)};
 if(req.body.action==='pause'||req.body.action==='resume'){
  const paused=req.body.action==='pause';
  if(paused!==Boolean(entry.paused))entry.changedAt=new Date().toISOString();
  entry.paused=paused;
 }
 else if(req.body.action==='first')entry.priority=Date.now();
 else if(req.body.action==='last')entry.priority=-Date.now();
 else throw Error('Onbekende wachtrijopdracht.');
 save('ordering',entry);ordering.set(job.id,entry);void drain();res.json(entry);
});
async function loadTranscriber(job){
  if(!transcriber||whisperThreads!==workSettings().cpuThreads){
    await transcriber?.dispose();transcriber=undefined;
    whisperThreads=workSettings().cpuThreads;

    let size='small';
    try{transcriber=await loadWhisper(size,whisperThreads)}catch{size='tiny';transcriber=await loadWhisper(size,whisperThreads)}
    if(job)event(job,'Spraakmodel','Whisper '+size+' geladen.');
  }
  return transcriber;
}
async function transcribe(samples,job,language,warnings,translate=false,signal,onWindow){
  if(job)event(job,'Transcriptie','Lokale spraakherkenning gestart.');
  let announced=false;
  return decodeSpeech(samples,language,{
   onWindow:(offset,total)=>{
    onWindow?.(offset);
    if(job&&total>24*16000)event(job,'Transcriptie','Spraak verwerkt tot '+Math.floor(offset/16000)+' van '+Math.ceil(total/16000)+' s.');
   },
   signal,detect:async audio=>detectLanguage(await loadTranscriber(job),audio),
   onReview:message=>warnings.push(message),
   decode:(audio,detected,retry)=>parakeet.decode(audio,detected,retry,translate,signal,warnings,async()=>{
    signal?.throwIfAborted();
    await loadTranscriber(job);
    signal?.throwIfAborted();
    return decodeWindow(audio,detected,retry,job,warnings,translate,signal);
   },()=>{
    if(job&&!announced)event(job,'Spraakmodel','Parakeet verwerkt Engelse spraak met woordtijden.');
    announced=true;
   })
  });
}
async function decodeWindow(samples,detected,retry,job,warnings,translate,signal){
  const config={language:detected,task:translate?'translate':'transcribe',num_beams:retry?3:1,no_repeat_ngram_size:retry?3:0};
  let result;
  try{result=await speechPass(transcriber,samples,{...config,return_timestamps:wordTimestamps?'word':true},signal);}
  catch(error){
   if(!wordTimestamps||!/cross attentions|no `alignment_heads`/.test(error.message))throw error;
   wordTimestamps=false;
   if(job)event(job,'Transcriptie','Het lokale Whisper-model geeft tijdcodes per segment.');
   result=await speechPass(transcriber,samples,{...config,return_timestamps:true},signal);
  }
  const {segments:timed,confidence}=assessTranscript(result.chunks||[],samples,wordTimestamps);
  if(!wordTimestamps){
   if(estimateCues(timed,samples))warnings.push('Woordmarkering is geschat uit de segmenttijdcode en audiopauzes.');
   return {segments:timed,confidence};
  }
  const segments=[];
  let phrase;
  for(const {start,end,text} of timed){
   if(!phrase || start-phrase.end>.75 || phrase.words.length>=14 || /[.!?]$/.test(phrase.text)){
    phrase={start,end,text:'',words:[]};segments.push(phrase);
   }
   phrase.text+=(phrase.text?' ':'')+text;phrase.end=end;phrase.words.push({start,end,text});
  }
  return {segments,confidence};
}
function optionsFor(body={}){
 const limits={...Object.fromEntries(Array.from({length:30},(_,i)=>[i+1,i+1])),all:Infinity,auto:5};
 const range=['story','compact','auto','10-15','15-30','30-60','60-90','90-180'].includes(body.range)?body.range:'';
 const duration=range==='story'?60:range==='compact'?45:range==='auto'?60:range?Number(range.split('-')[1]):Math.min(180,Math.max(5,Number(body.duration)||30));
 return {...(body.bedCleared===true&&typeof body.bedId==='string'&&/^[a-zA-Z0-9_-]{1,96}$/.test(body.bedId)?{bedId:body.bedId,bedCleared:true}:{}),
   fastLive:body.fastLive===true,storyMix:body.storyMix===true&&body.humorOnly!==true,humorOnly:body.humorOnly===true,asr:body.asr!==false,reducedMotion:body.reducedMotion===true,language:['nl','en'].includes(body.language)?body.language:'auto',
   duration,range,platform:['tiktok','youtube'].includes(body.platform)?body.platform:undefined,threshold:Math.min(100,Math.max(0,Number(body.threshold)||0)),
   selection:Object.hasOwn(limits,body.selection)?body.selection:'auto',style:body.style==='minimal'?'minimal':'bold',preset:['context','speaker','auto','gaming','podcast','talking','reaction','funny','clean','original','high-energy','viral-streamer'].includes(body.preset)?body.preset:'auto', limits};
}
const breaks=require('./lib/interruptions');
const activeAnalysis=new Map(), autoRenders=new Map();
const readProgress=require('./lib/read-progress');
const positions=readProgress.positions();
const conflict=(job,c)=>job.breaks?.find(x=>x.confirmed&&breaks.overlap(x,c));
const describeBreak=x=>x.reason+' ('+x.start.toFixed(1)+'–'+x.end.toFixed(1)+' s)';
function assessClip(job,c){
 if(!c.autoGenerated||c.analysisJobId!==job.id||c.sourceId!==job.sourceId||c.trashedAt||
    c.protected||c.favorite||c.revision!==1||c.review!=='pending'||c.directDraft)return;
 const hit=conflict(job,c);
 if(hit){
  c.breakReason=describeBreak(hit);
  c.trashedAt=new Date().toISOString();
  job.removedCount=(job.removedCount||0)+1;
  job.clipIds=job.clipIds.filter(id=>id!==c.id);
  save('clip',c);
  autoRenders.get(c.id)?.abort();
 }else{
  const doubt=job.breaks?.find(x=>breaks.overlap(x,c));
  if(doubt){
   c.breakReview='Controleer '+describeBreak(doubt);
   save('clip',c);
  }
 }
}
function translateBreaks(items,from,to){
 const shift=from.start-to.start;
 return items.map(x=>({...x,start:Math.max(0,x.start+shift),end:Math.min(to.end-to.start,x.end+shift)})).filter(x=>x.end>x.start);
}
function adjacentWindows(job){
 const w=job.window;
 if(!w?.captureId)return [];
 return all('job').filter(j=>j.breakAware&&j.id!==job.id&&j.window?.captureId===w.captureId&&
  j.monitorId===job.monitorId&&breaks.overlap(w,j.window)).map(j=>activeAnalysis.get(j.id)||j);
}
function addEvidence(job,items){
 if(!settings.skipBreaks||!items.length)return;
 applyEvidence(job,items);
 for(const other of adjacentWindows(job))applyEvidence(other,translateBreaks(items,job.window,other.window));
}
function applyEvidence(job,items){
 if(!items.length||!settings.skipBreaks)return;
 job.breaks=breaks.merge([...(job.breaks||[]),...items]);
 db.exec('BEGIN IMMEDIATE');
 try{
  for(const c of all('clip'))assessClip(job,c);
  if(job.status==='done'&&!job.clipIds.length)job.stage='Geen bruikbare clips';
  if(job.status==='done')job.highlights=job.clipIds.length;
  save('job',job);
  db.exec('COMMIT');
 }catch(e){db.exec('ROLLBACK');throw e;}
}
// Provider adapters supply source-relative seconds, including for a live window.
app.post('/api/jobs/:id/breaks',(req,res)=>{
 const job=activeAnalysis.get(req.params.id)||get(req.params.id,'job');
 if(!job?.breakAware||!['analyze','live','url'].includes(job.type)||!job.sourceId)return res.sendStatus(404);
 if(!activeAnalysis.has(job.id)&&['queued','running'].includes(job.status))return res.sendStatus(409);
 if(!Array.isArray(req.body?.markers)&&!Array.isArray(req.body?.segments))return res.sendStatus(400);
 let items;
 try{
  items=breaks.markers(req.body.markers);
  if(req.body.segments!==undefined){
   const segments=req.body.segments;
   breaks.markers(segments);
   if(segments.some(s=>typeof s.text!=='string'||s.text.length>2000))return res.sendStatus(400);
   const duration=get(job.sourceId,'source')?.media?.duration;
   if(!duration)return res.sendStatus(409);
   items.push(...breaks.detect({segments:segments.sort((a,b)=>a.start-b.start),duration}));
  }
 }catch(e){return res.status(400).json({error:e.message});}
 addEvidence(job,items);
 res.json({count:job.breaks?.length||0,removed:job.removedCount||0});
});
function newJob(fields){
 const job={breakAware:true,id:crypto.randomUUID(),status:'queued',stage:'Wachtrij',events:[],clipIds:[],created:new Date().toISOString(),...fields};
 save('job',job);return job;
}
function finishError(job,error,signal){
 if(signal?.reason===restartReason){job.status='queued';delete job.error;event(job,'Wachtrij','Hervatten na herstart.');return;}
 job.status=signal?.aborted?'cancelled':'failed';job.error=signal?.aborted?undefined:error.message;job.errorCode=error.code;
 event(job,signal?.aborted?'Geannuleerd':'Fout',job.error||'Taak gestopt.');
}
const {relevantCut,reactionEnding}=require('./lib/relevance');
const comedySource=require('./lib/source-comedy');
const captionCache=path.join(DATA,'source-captions');
const {semanticAccent,situation,phrases,localReactions}=require('./lib/situation');
function sourceFiles(source){
 const key=ingest.captionKey(source.url);
 return {events:path.join(captionCache,key+'.en.json3'),hits:path.join(captionCache,key+'.laugh-v1.json')};
}
function localLines(source){
 return require('./lib/local-transcript').reader(db,get)(source);
}
function comedyPicks(source,events,hits,existing,batch=false,ranking,mixed=false){
 const model=evidence.selector(all);
 const rows=batch||mixed?events.length?comedySource.turns(events):localLines(source):[];
 const extra=batch||mixed?require('./lib/interest').indexed(rows,source,existing,model,hits):[];
 if(batch){
  const pool=require('./lib/comedy-four').select(source,rows,hits,existing,model);
  pool.push(...extra);
  const {topics}=ranking||five.context();
  return require('./lib/selection-five').rank(discourse.guard(pool,discourse.boundaries(rows)),source,topics);
 }
 const picks=require('./lib/comedy-picks').comedyPicks(source,events,hits,existing,events.length?[]:localLines(source),model);
 return extra.length?discourse.guard([...picks,...extra],discourse.boundaries(rows)).sort((a,b)=>b.score-a.score):picks;
}
function readIndex(source){
 try{
  const files=sourceFiles(source);
  const data=JSON.parse(fs.readFileSync(files.hits,'utf8'));
  if(data.duration!==source.media.duration||!Array.isArray(data.hits))return;
  const events=data.marked?JSON.parse(fs.readFileSync(files.events,'utf8')).events:[];
  if(data.marked&&!comedySource.validatedMarkers(events,source.media.duration))return;
  return {events,hits:data.hits};
 }catch{}
}
async function findComedy(job,source,signal){
 event(job,'Momentselectie','Engelse brontijden en reacties ophalen.',3);
 let index=readIndex(source);
 if(!index){
  let events=[];
  try{events=await ingest.youtubeCaptions(source.url,captionCache,signal)}
  catch(e){signal.throwIfAborted();if(!localLines(source).length)throw e}
  const marks=comedySource.validatedMarkers(events,source.media.duration);
  if(!marks)return [];
  if(!marks.length&&events.length){
   const dry=comedyPicks(source,events,[],all('clip').filter(c=>!c.trashedAt),job.comedyBatch,undefined,job.options?.storyMix);
   if(dry.length){
    await fsp.writeFile(sourceFiles(source).hits,JSON.stringify({duration:source.media.duration,marked:true,hits:[]}));
    return dry;
   }
  }
  if(!marks.length&&!localLines(source).length)return [];
  const hits=await comedySource.scan(source,signal,p=>event(job,'Lachdetectie','Reacties in de opname controleren.',Math.round(5+p*55)),marks.length?marks:null);
  index={events:marks.length?events:[],hits};
  if(hits.length)await fsp.writeFile(sourceFiles(source).hits,JSON.stringify({duration:source.media.duration,marked:!!marks.length,hits}));
 }
 return comedyPicks(source,index.events,index.hits,all('clip').filter(c=>!c.trashedAt),job.comedyBatch,undefined,job.options?.storyMix);
}
async function repairSpeech(job,source,clip,signal,warnings){
 try{
  const {data}=await media.run(['-ss',String(clip.start),'-i',source.file,'-t',String(clip.end-clip.start),'-vn','-ar','16000','-ac','1','-f','f32le','pipe:1'],undefined,undefined,undefined,signal);
  const {samples}=media.audioFeatures(data);
  // Check a separate transcription without trimming the recorded reaction.
  const model=await loadTranscriber(job);
  const {chunks}=await speechPass(model,samples,{language:'en',task:'transcribe',return_timestamps:true,no_repeat_ngram_size:3,num_beams:3},signal);
  let verified;
  if(clip.reviewVersion===4){
   verified=await require('./lib/caption-repair').checkSpeech(clip,chunks,samples,signal,async()=>{
    const extra=await media.run(['-ss',String(clip.start-.43),'-i',source.file,'-t',String(clip.end-clip.start+.61),'-vn','-ar','16000','-ac','1','-f','f32le','pipe:1'],undefined,undefined,undefined,signal);
    return (await speechPass(model,media.audioFeatures(extra.data).samples,{language:'en',task:'transcribe',return_timestamps:true,no_repeat_ngram_size:3,num_beams:3},signal)).chunks;
   });
  }else{
   verified=await require('./lib/caption-repair').repair(clip.captions,chunks,samples,clip.start,signal);
  }
  // The source comparison must succeed first. Synchronising a saved edit
  // is a separate operation and must never regenerate its transcript.
  if(!verified||!job||clip.segments?.length||clip.locks?.captions||clip.captionFlow!=='focus'||
   clip.sensitive||clip.privacyReview||clip.translated)return verified;
  return require('./lib/selected-speech').recover(verified,samples,clip.start,signal);
 }catch(error){
  signal.throwIfAborted();
  if(error.code==='CLIPVERSE_STORAGE')throw error;
  if(clip.reviewVersion===4)return null;
  warnings.push('Audiocontrole niet beschikbaar. Controleer de bronondertiteling.');
 }
 return clip.captions;
}
async function composeComedy(job,source,candidate,signal,warnings){
 const clip=await comedySource.compose(source,candidate,signal);
 event(job,'Ondertiteling','Woorden en spreektempo controleren met de audio.',70);
 const verified=await repairSpeech(job,source,clip,signal,warnings);
 if(!verified)return null;
 clip.captions=require('./lib/situation').movieNames(verified,source.name);
 if(job.comedyBatch&&!clip.interest&&require('./lib/reaction-beats').intent(clip)){
  event(job,'Beeldgrap','Passende stille reactie zoeken op Tenor.',74);
  clip.warnings=warnings;
  await require('./lib/reaction-beats').enrich(clip,all('clip'),signal);
 }
 return Object.assign(clip,{autoGenerated:true,analysisJobId:job.id,created:new Date().toISOString(),warnings,review:'pending',title:clip.hook,export:null});
}
const analysisRecovery=require('./lib/analysis-recovery');
const analysisClock=require('./lib/analysis-clock');
const reveals=require('./lib/reveal-stories');
const vodContext=require('./lib/vod-context');
const storyPass=require('./lib/story-pass');
const originals=require('./lib/original-montage');
const archiveStories=require('./lib/saved-archive-stories');
const archiveMontage=require('./lib/archive-story-job').service({get,all,save,DATA,newJob,schedule,enqueue,event,
 check:()=>disk.check(),recover:recoverAnalysis,autoRenders,render:exportClip});
const callbacks=require('./lib/callback-job').service({get,all,save,read:savedStories,DATA,newJob,event,schedule,enqueue,
 render:renderHighlights,check:n=>disk.check(n),recover:recoverAnalysis,thumbnail:sourceThumbnail,
 assemble:require('./lib/callback-media').assemble,beforeJoin:require('./lib/stream-panels').beforeJoin});
// Read the saved, complete transcript of the original analysis. Never
// silently substitute an incomplete retry, relinked file or retained piece.
function savedStories(source,origin){
 const issue=sourceIssue(source);
 if(issue)throw Error(issue);
 const window=source.radar&&archiveStories.read(source,get);
 const rows=window?.rows??localLines(source);
 const last=rows.at(-1)?.transcriptOrigin;
 const parent=window?.parent??(last?.scanComplete&&get(last.jobId,'job'));
 if(!parent||parent.sourceId!==source.id||!parent.analysisSource||parent.comedyBatch||
    parent.privacyReview||parent.sensitive||parent.extraStories||origin&&origin!==parent.id||
    !parent.options||!reveals.enabled(source,parent.options))
  throw Error('Hiervoor is een volledige automatische verhaalanalyse van een brede Engelstalige video nodig.');
 analysisRecovery.matchSource(parent,source);
 return window||{rows,parent};
}
function savedOriginal(source,parent,options,jobs){
 // Linking a video after a full scan reuses that scan's transcript. Its
 // job ID never changes, so the latest completed link can be a child job.
 const links=jobs.filter(j=>j.sourceId===source.id&&j.type==='analyze'&&
  j.extraStories===parent.id&&Object.hasOwn(j,'originalVod'));
 const latest=links.filter(j=>j.status==='done').sort(newest)[0];
 if(latest&&latest.analysisSource!==parent.analysisSource)
  throw Error('De gekoppelde zoekvideo is gewijzigd. Koppel de Twitch-opname opnieuw.');
 const linked=latest||parent;
 if(Object.hasOwn(linked,'originalVod'))return originals.request(linked.originalVod,source,options);
 if(links.length)throw Error('De koppeling is niet voltooid. Koppel de Twitch-opname opnieuw.');
}
async function recoverAnalysis(job,source,signal){
 const own=all('clip',job.originalVod?undefined:source.id).filter(c=>c.autoGenerated&&c.analysisJobId===job.id);
 for(const saved of own){
  const master=job.originalVod?get(saved.sourceId,'source'):source;
  if(job.originalVod&&!originals.direct(master,job.originalVod))continue;
  const blocked=c=>job.originalVod?master.breaks?.some(r=>r.confirmed&&breaks.overlap(r,c)):conflict(job,c);
  if((!analysisRecovery.untouched(saved)&&!analysisRecovery.committed(DATA,saved))||blocked(saved))continue;
  await enqueue(async()=>{
   signal.throwIfAborted();
   const clip=get(saved.id,'clip');
   if(!clip||blocked(clip))return;
   const committed=analysisRecovery.committed(DATA,clip);
   if(!committed&&!analysisRecovery.untouched(clip))return;
   event(job,'Analyse hervatten','Onderbroken montage controleren.');
   const recovered=committed?clip:analysisRecovery.restore(DATA,clip,save);
   if(recovered){
    if(!recovered.export.delivery&&!recovered.favorite&&!recovered.protected&&recovered.review==='pending'){
     try{await require('./lib/delivery').complete({DATA,get,save,desktopRoot},recovered,master)}
     catch{event(job,'Controle nodig','Video hersteld. Controleer de exportlocatie.')}
    }
    analysisRecovery.cleanup(DATA,get(saved.id,'clip'),save);
    return;
   }
   const controller=new AbortController();
   autoRenders.set(clip.id,controller);
   try{await exportClip(clip,master,AbortSignal.any([signal,controller.signal]))}
   catch(error){if(!controller.signal.aborted)throw error}
   finally{autoRenders.delete(clip.id)}
  },job.id);
 }
 job.clipIds=own.map(c=>c.id).filter(id=>{const c=get(id,'clip');return c&&!c.trashedAt&&c.export});
 save('job',job);
}
async function analyze(job,source,options,signal){
 const resuming=Boolean(job.started||job.checkpoint);
 const clock=analysisClock.attempt(job);
 const sourceSignals=job.signals??source.signals;
 activeAnalysis.set(job.id,job);
 job.started ||= new Date().toISOString();
 job.status='running';delete job.error;delete job.errorCode;save('job',job);
 try{
  signal?.throwIfAborted();
  if(job.window)for(const other of adjacentWindows(job)){
   applyEvidence(job,translateBreaks(other.breaks||[],other.window,job.window));
  }
  event(job,'Voorcontrole','Videostream en duur lezen.');
  await waitForStorage(job,signal,!source.liveWindow);
  await inspectSourceTracks(source,signal);
  if(job.extraStories&&source.radar)savedStories(source,job.extraStories);
  else save('source',source);
  const margin=Math.max(45,options.duration*.65),stride=150,span=stride+2*margin, long=source.media.duration>span;
  const checkpoint=analysisRecovery.checkpoint(job.checkpoint,source.media.duration,stride);
  analysisRecovery.matchSource(job,source);
  if(Object.hasOwn(job,'originalVod'))originals.request(job.originalVod,source,options);
  else if(job.extraStories&&!source.radar){
   // A saved queue entry can predate the link, even without a checkpoint.
   // Check before recovery can commit an earlier render of the search copy.
   const parent=get(job.extraStories,'job');
   if(!parent||parent.sourceId!==source.id||parent.analysisSource!==job.analysisSource)
    throw Error('De eerdere analyse hoort niet meer bij deze zoekvideo.');
   if(savedOriginal(source,parent,options,all('job')))
    throw Error('De zoekvideo is nu gekoppeld. Start opnieuw via Extra momenten.');
  }
  if(resuming)await recoverAnalysis(job,source,signal);
  const episode=require('./lib/episode'),episodes=!job.comedyBatch&&episode.automatic(options,source);
  const limit=episode.limit(options,source);
  const offline=require('./lib/offline-selection');
  const editorial=!source.liveWindow&&!source.temporary&&!options.fastLive&&!job.comedyBatch&&
   options.preset==='viral-streamer'&&options.selection==='auto';
  const lookup=editorial?preferences.build(source,{all,get,DATA}):null;
  const reserved=c=>c.sourceId===source.id&&c.autoGenerated&&
   (c.analysisJobId===job.id||!lookup?.retry(c));
  function rankAll(items,trace,blocked){
   if(editorial){
    items=items.map(p=>lookup(p,trace)).filter(Boolean);
   }
   return offline.ranked(items,trace,blocked,{editorial,minimum:options.threshold,storyMix:options.storyMix&&options.language!=='nl'});
  }
  const deferSelection=long&&!source.liveWindow&&(Number.isFinite(limit)||options.selection==='auto');
  async function finishStories(rows,insets,picks,used,trace,blocked,early){
   if(!storyPass.permitted(job,source,options))return;
   const state={rows,insets,picks,used,trace,blocked,source,options,job,event,signal,transcribe,readerCache,settings:workSettings(),current:workSettings};
   state.betweenReads=()=>nextTask.betweenReads(queue,ordering,activeAnalysis,signal);
   let sent=0;
   if(early&&limit===Infinity)state.beforeRead=async()=>{
    const before=job.clipIds.length;
    await early(picks.slice());
    sent=picks.length;
    const made=job.clipIds.length-before;
    if(made){
     job.stories.edited=job.clipIds.length;
     event(job,'Eerste clips',made+' klaar in Mijn clips. Ik zoek verder naar andere momenten.');
    }
   };
   const windows=await storyPass.search(state);
   state.settings={...workSettings(),localReader:job.stories.state==='ready'};
   if(!job.originalVod){
    // Keep the first pool as a duplicate guard until all fresh candidates
    // have been checked. Never submit the first batch for a second export.
    await storyPass.extend(state,windows);
    if(sent)picks.splice(0,sent);
    return sent;
   }
   await originals.match({job,source,windows,signal,DATA,check:n=>disk.check(n),event,all,get,save,
    accept:async(master,window)=>{
     // Never carry captions, transcript clocks or break positions from
     // the search copy over to the independently verified master.
     const blocked=p=>!!master.breaks?.some(r=>r.confirmed&&breaks.overlap(r,p));
     const used=all('clip',master.id).filter(c=>c.autoGenerated&&!c.trashedAt);
     const lookup=preferences.build(master,{all,get,DATA});
     const {picks,rows}=await storyPass.develop({...state,source:master,window,blocked,used,insets:new Set()});
     const approved=picks.map(p=>lookup(p,trace)).filter(Boolean);
     const ranked=offline.ranked(approved,trace,blocked,{editorial:true,minimum:options.threshold,storyMix:true});
     if(!ranked.length)return;
     const best={...ranked[0],sourceMatch:{referenceId:source.id,vod:job.originalVod,
      reference:window.reference,confidence:window.confidence}};
     await renderHighlights([best],job,master,options,signal,[],limit,false,rows,lookup);
    }});
  }
  if(job.extraStories){
   const trace=require('./lib/selection-trace').tracker(job);
   event(job,'Extra momenten','Eerdere antwoorden, onthullingen en reacties in de opgeslagen tekst vergelijken.');
   await enqueue(async()=>{
    signal.throwIfAborted();
    const saved=savedStories(source,job.extraStories);
    const {rows,parent,insets}=saved;
    job.breaks=breaks.merge([...(parent.breaks||[]),...(source.breaks||[]),...(saved.muted||[])]);
    const used=all('clip',source.id);
    const blocked=p=>conflict(job,p);
    let picks=reveals.scan(rows,{source,options,insets,used,trace,blocked});
    picks=await require('./lib/action-story').verify(picks,rows,{source,signal,blocked,insets,used,trace});
    if(source.radar&&picks.length){
     picks=await archiveStories.checkPictures(picks,source,saved,signal,faces.analysisFrames,trace);
     if(!require('node:util').isDeepStrictEqual(saved,savedStories(source,job.extraStories)))
      throw Error('De opgeslagen analyse is tijdens de controle gewijzigd.');
     const current=all('clip',source.id);
     picks=picks.filter(p=>!archiveStories.reserved(p,current)||trace.reject(p,'already_used'));
    }
    const submit=async batch=>{
     const best=rankAll(vodContext.complete(batch,rows,{job,source,options,insets,blocked,trace,used}),trace,blocked);
     await renderHighlights(best,job,source,options,signal,source.transcriptWarnings||[],limit,false,rows,lookup);
    };
    const sent=!source.radar&&await finishStories(rows,insets,picks,used,trace,blocked,submit);
    if(!job.originalVod&&(!sent||picks.length))await submit(picks);
    if(job.stories)storyPass.finish(job);
   },job.id);
   job.highlights=job.clipIds.length;
   job.status='done';
   event(job,job.highlights?'Gereed':'Geen extra momenten',job.highlights?
    job.highlights+' extra clips. De eerdere montages zijn bewaard.':'Geen nieuw afgerond verhaal gevonden. Alle clips blijven staan.',100);
   return;
  }
  const fullSearch=!source.liveWindow&&!source.temporary&&!options.fastLive&&!job.comedyBatch&&
   (!source.radar||!!source.radar.scan)&&options.preset==='viral-streamer'&&['story','auto'].includes(options.range);
  const transcript=[],warnings=[];
  const strict=options.preset==='viral-streamer'&&options.selection==='auto'&&options.asr&&options.language!=='nl'&&source.media.audio&&!job.comedyBatch&&!source.radar&&(options.humorOnly||['auto','story','compact',''].includes(options.range));
  // The explicit comedy batch has its own preselected caption index.
  const narrative=require('./lib/narrative'),includeStories=!job.comedyBatch&&narrative.enabled(options);
  if(!strict&&!includeStories&&!checkpoint.offset&&options.preset==='viral-streamer'&&options.range==='story'&&options.asr&&options.language!=='nl'&&source.platform==='YouTube'&&source.creator&&source.media.audio&&!source.liveWindow&&ingest.captionKey(source.url)){
   let picks=[];
   try{await enqueue(async()=>{picks=await findComedy(job,source,signal)},job.id)}
   catch(error){signal.throwIfAborted();if(error.code==='CLIPVERSE_STORAGE'||job.comedyBatch)throw error}
   signal.throwIfAborted();
   if(picks.length||job.comedyBatch){
    const suitable=picks.filter(c=>c.score>=options.threshold);
    await enqueue(()=>{
     // Other jobs can commit a matching excerpt while this one waits.
     if(!job.roundId)return renderHighlights(suitable,job,source,options,signal,warnings,limit);
     const existing=all('clip');
     const used=new Set(existing.flatMap(c=>phrases(c.captions||[])));
     const fresh=suitable.filter(c=>!phrases(c.captions).some(k=>used.has(k))&&!existing.some(k=>k.sourceId===source.id&&k.export&&intelligence.duplicate(k,c)));
     return renderHighlights(fresh,job,source,options,signal,warnings,limit);
    },job.id);
    job.highlights=job.clipIds.length;
    job.status='done';
    event(job,job.highlights?'Gereed':'Geen nieuw moment',job.highlights?job.highlights+(job.highlights===1?' clip':' clips')+' met bronondertiteling.':picks.length?'Geen nieuw moment dat aan de selectie voldoet.':'Geen nieuw sterk moment gevonden. Controleer of er Engelse ondertitels zijn.',100);
    return;
   }
   event(job,'Lokale analyse','Geen bruikbare bronreacties. Verder met lokale herkenning.');
  }
  for(let offset=checkpoint.offset;offset<source.media.duration;offset+=stride){
   await waitForStorage(job,signal,!source.liveWindow);
   // A sealed tail from the previous worker must not occupy the active live lane.
   const realtime=job.type==='live'&&source.liveWindow&&!source.liveWindow.handoff&&options.fastLive&&!long&&monitors.has(job.monitorId)&&get(job.monitorId,'monitor')?.captureId===source.liveWindow.captureId;
   const dispatch=realtime?liveLane:enqueue;
   try{await dispatch(async release=>{
     signal?.throwIfAborted();
     const blockStart=performance.now(),length=Math.min(span,source.media.duration-offset);
     const input=['-ss',String(offset),'-i',source.file,'-t',String(length)];
     job.totalAnalysisSeconds=source.media.duration;
     clock.enter(offset,source.media.duration,stride,span);
     event(job,'Beeld en audio','Bron analyseren vanaf '+Math.round(offset)+'s.');
     const useFaces=faces.available();
     const voiceRepair=includeStories&&options.asr&&options.preset==='viral-streamer'&&
      workSettings().mode!=='eco'&&(options.fastLive||['compact','story','auto'].includes(options.range));
     const cache=!source.liveWindow&&await require('./lib/window-cache').open(source,{
      stride,span,faces:useFaces,faceModel:faces.model,language:options.language,threads:workSettings().cpuThreads,wordTiming:()=>parakeet.timing(options.language,wordTimestamps),voiceRepair
     });
     let visualReuse=0,speechReuse=0,transcriptUntil=Infinity;
     const readingAt=start=>positions.track(job,'Beeld en audio',start);
     const archiveRead=!!source.radar?.scan&&source.platform==='Twitch'&&!source.liveWindow;
     const lowResolution=start=>readProgress.framesToClock(readingAt(start),64*36);
     async function readFrames(){
     if(cache){
      try{
       const result=await cache.visual(offset,length,async(start,duration)=>{
        if(!useFaces){
         const raw=await media.run(['-ss',String(start),'-i',source.file,'-t',String(duration),'-vf','fps=1,scale=64:36','-pix_fmt','gray','-f','rawvideo','-an','pipe:1'],undefined,undefined,undefined,signal,false,lowResolution(start));
         return {frames:raw.data,samples:[]};
        }
        const inputFrames=await faces.analysisFrames(source.file,source.media,start,duration,signal,false,readingAt(start),archiveRead);
        const samples=await faces.track(source.file,source.media,start,start+duration,signal,true,1,false,inputFrames);
        return {frames:inputFrames.frames,samples:samples||[]};
       },signal);
       visualReuse=result.reused;
       return {frames:{data:result.frames},liveFaces:result.samples};
      }catch(error){signal.throwIfAborted();if(error.code==='CLIPVERSE_STORAGE')throw error}
     }
     if(realtime&&faces.available()&&length>=30){
      try{
       const result=await liveVisuals.read(source.liveWindow,length,async(start,duration)=>{
        job.liveVisualSeconds=Math.round(duration);
        const inputFrames=await faces.analysisFrames(source.file,source.media,start,duration,signal,true);
        const samples=await faces.track(source.file,source.media,start,start+duration,signal,true,1,false,inputFrames);
        return {frames:inputFrames.frames,samples:samples||[]};
       });
       return {frames:{data:result.frames},liveFaces:result.samples};
      }catch(error){signal.throwIfAborted();if(error.code==='CLIPVERSE_STORAGE')throw error}
     }
     let prepared;
     if(!realtime&&faces.available()&&length>=30){
      try{prepared=await faces.analysisFrames(source.file,source.media,offset,length,signal,realtime,realtime?undefined:readingAt(offset),archiveRead)}
      catch(error){signal.throwIfAborted();if(error.code==='CLIPVERSE_STORAGE')throw error}
     }
     const frames=prepared?{data:prepared.frames}:await media.run([...input,'-vf','fps=1,scale=64:36','-pix_fmt','gray','-f','rawvideo','-an','pipe:1'],undefined,undefined,undefined,signal,false,realtime?undefined:lowResolution(offset));
     return {prepared,frames};
     }
     const reading=readFrames();
     if(realtime)reading.catch(()=>{});
     else await reading;
     let levels=[],segments=[],pulses=[],laughs=[],speechSamples;
     const voices=voiceRepair?[]:null;
     const reviewSequence=includeStories&&options.asr&&options.selection==='auto'&&options.range==='story'&&
      !options.fastLive&&options.language!=='nl';
     const sound=reviewSequence&&!source.liveWindow?[]:null;
     const reviewVoices=voices??(sound?[]:null);
     if(source.media.audio){
      const audio=await media.run([...input,'-vn','-ac','1','-ar','16000','-f','f32le','pipe:1'],undefined,undefined,undefined,signal);
      const features=media.audioFeatures(audio.data);levels=features.levels;pulses=intelligence.bursts(features.samples);
      if(options.preset==='viral-streamer'&&(options.fastLive||options.humorOnly||['compact','story','auto'].includes(options.range))){
       speechSamples=features.samples;
       try{laughs=await require('./lib/laughter').scan(features.samples,signal,reviewVoices,sound)}
       catch{signal.throwIfAborted();if(reviewVoices)reviewVoices.length=0;if(sound)sound.length=0;warnings.push('Lachdetectie mislukt. Selectie gebruikt de overige signalen.')}
      }
      if(options.asr&&levels.some(level=>level>.001)){
       const readSpeech=async(audio,notes,onWindow,freshFrom=0)=>{
        const decode=(input,progress)=>realtime?
         liveAnalysis.scan(input,options.language,workSettings().cpuThreads,signal):
         transcribe(input,job,options.language,notes,false,signal,progress);
        const report=positions.track(job,'Transcriptie',offset+freshFrom);
        const first=await decode(audio,at=>{onWindow?.(at);report?.(at/16000)});
        if(!voices?.length||workSettings().mode==='eco')return first;
        try{
         const result=await require('./lib/speech-gaps').restore({
          captions:first,samples:audio,frames:voices,offset:freshFrom,live:realtime,decode,signal
         });
         if(result.tried){
          const message=result.interrupted?'Een nieuw onderwerp begint tijdens de onderbreking. De twee stukken blijven apart.':result.inserted?
           'Ontbrekende spraak gevonden. Controleer de aangevulde woorden en timing.':
           'Mogelijk ontbreekt er spraak. Controleer de woorden en de reactie in de opname.';
          notes.push(message);
          event(job,'Spraakcontrole',Math.ceil(result.seconds)+' s opnieuw beluisterd · '+result.inserted+' tekstregels aangevuld.');
         }
         return require('./lib/speech-gaps').markRestart(result);
        }catch(error){
         signal.throwIfAborted();
         if(error.code==='CLIPVERSE_STORAGE')throw error;
         notes.push('De tweede decodeerpoging voor ontbrekende spraak is mislukt. De eerste versie is behouden.');
         return first;
        }
       };
       if(cache&&(!voiceRepair||voices?.length)){
        const result=await cache.speech(offset,features.samples,readSpeech,signal);
        segments=result.segments;
        speechReuse=result.reused;
        if(offset+length<source.media.duration&&result.count>=length*16000-1600)transcriptUntil=result.completeUntil;
        warnings.push(...result.warnings);
       }else segments=realtime?
       await liveSpeech.read(source.liveWindow,features.samples,(audio,freshFrom)=>{
        job.liveAudioSeconds=Math.round(audio.length/16000);
        return readSpeech(audio,warnings,undefined,freshFrom);
       }):await readSpeech(features.samples,warnings);
      }
      if(realtime)job.liveSignal=require('./lib/live-five').trigger(features.samples.subarray(-640000),laughs.filter(h=>h.time>length-40),source.signals?.audience?.some(a=>a.time>length-40));
      if(options.preset==='viral-streamer')segments=segments.map(cue=>repairRepetition(cue,features.samples,source.creator));
     }
     signal?.throwIfAborted();
     let {prepared,frames,liveFaces}=await reading;
     if(visualReuse||speechReuse)event(job,'Analyse hergebruikt',Math.floor(visualReuse)+' s beeld en '+Math.floor(speechReuse)+' s spraak. De volledige context telt mee.');
     const visuals=media.visualFeatures(frames.data);
     const counts=new Map();
     for(const segment of segments){
      segment.start=Math.min(length,segment.start);segment.end=Math.min(length,segment.end);
      const text=segment.text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
      if(text) counts.set(text,(counts.get(text)||0)+1);
     }
     segments=segments.filter(segment=>segment.end>segment.start && segment.text);
     if([...counts.values()].some(n=>n>=3)) warnings.push('Herhaalde ASR-tekst gevonden. Controleer de captions tegen de audio.');
     const usable=segments.filter(segment=>!sparseSegment(segment));
     if(usable.length!==segments.length)warnings.push('Lange onzekere tijdcodes tellen niet mee bij highlightselectie.');
     for(const segment of usable){
      const labels=sourceSignals?.speakers?.filter(s=>s.start<=offset+segment.start&&s.end>=offset+segment.end);
      if(labels?.length===1)segment.speaker=labels[0].id;
     }
     if(settings.skipBreaks)addEvidence(job,[
      ...breaks.detect({segments:usable,levels,visuals,raw:frames.data,duration:length,offset,platform:source.platform}),
      ...(offset===0?sourceSignals?.breaks||[]:[]),
      ...(offset===0?source.providerBreaks||[]:[])
     ]);
     let semantics=[];
     if(options.asr&&usable.length){
      try{semantics=await analyzeSpeech(usable,detail=>event(job,'Transcriptanalist',detail),{...workSettings(),storyReview:!!sound?.length});}
      catch{signal?.throwIfAborted();warnings.push('Semantische transcriptanalyse niet beschikbaar. Selectie gebruikt de overige signalen.');}
     }
     event(job,'Highlightselectie','Beeld, audio en transcriptgrenzen combineren.');
     const shifted=segment=>({...segment,start:offset+segment.start,end:offset+segment.end,
      ...(segment.words?{words:segment.words.map(word=>({...word,start:offset+word.start,end:offset+word.end}))}:{}),
      ...(segment.segments?.length?{segments:segment.segments.map(shifted)}:{})});
     const startLimit=Math.max(source.liveWindow?.historySeconds||0,source.liveWindow && !source.liveWindow.first ? options.duration*.35+2 : 0);
     const endLimit=source.liveWindow && !source.liveWindow.final ? length-(options.fastLive?4:options.duration*.65+2) : length;
     let samples=[];
     if(faces.available()){
      try{samples=liveFaces||await faces.track(source.file,source.media,offset,offset+length,signal,true,1,false,prepared)||[];}
      catch{signal?.throwIfAborted();warnings.push('Gezichtsanalyse niet beschikbaar bij selectie.');}
     }
     prepared=null;
     const anchor=options.preset==='viral-streamer'?source.radar:null;
     const audit=anchor?{seconds:0,signals:0,cuts:0,clear:0,stories:0}:null;
     const stats=intelligence.frameStats(frames.data);
     const reference=options.range==='story'?require('./lib/reference-timing').profile(source.creator):null;
     const picked=intelligence.inspect({fullSearch,storyMix:options.storyMix&&options.preset==='viral-streamer',audit,reference,guardInsets:options.preset==='viral-streamer',margin:anchor?2:0,excluded:job.breaks?.filter(x=>x.confirmed),levels,visuals,frames:stats,
      segments:usable,semantics,duration:length,target:options.duration,range:options.fastLive?'compact':options.range,threshold:options.threshold,offset,
      startLimit:Math.max(startLimit,offset?margin:0),endLimit:Math.min(endLimit,offset+length<source.media.duration?length-margin:length),faces:samples,pulses,
      hasChat:sourceSignals?.hasChat,audience:sourceSignals?.audience?.filter(a=>a.time>=offset&&a.time<offset+length).map(a=>({...a,time:a.time-offset}))});
     const reactionsFound=require('./lib/laughter').moments(laughs,usable,length,speechSamples);
     if((options.range==='story'||options.fastLive)&&reactionsFound.length){
      for(let i=0;i<picked.length;i++)picked[i]=require('./lib/laughter').reward(picked[i],reactionsFound);
     }
     const ranked=options.preset==='viral-streamer'?gameplayMoments(picked,visuals,options.threshold,offset):picked;
     const perScene=options.preset==='viral-streamer'&&!anchor&&length>60;
     let hostCamera=options.preset==='viral-streamer'&&!perScene?require('./public/framing').host(samples,source.media.width*(source.media.sar||1)/source.media.height,anchor?.side):null;
     if(anchor&&!hostCamera&&length<=125&&faces.available()){
      try{
       const detail=await faces.track(source.file,source.media,offset,offset+length,signal,true,1,true);
       hostCamera=require('./public/framing').host(detail||[],source.media.width*(source.media.sar||1)/source.media.height,anchor.side);
       if(hostCamera){hostCamera.detail=true;samples=detail}
      }catch{signal.throwIfAborted()}
     }
     const groupScene=options.preset==='viral-streamer'&&!perScene&&(!anchor?.side||anchor.side==='auto')&&require('./public/framing').groupScene(samples);
     if(groupScene)hostCamera=null;
     const bias=anchor?radar.preference(all('clip')):undefined;
     const pool=radar.rank(ranked,anchor,offset,bias);
     let dialogue=[];
     if(options.preset==='viral-streamer'&&(!pool.length||perScene)){
      dialogue=reactions(picked,samples,visuals,options.threshold);
      const matched=radar.rank(dialogue,anchor,offset,bias);
      const peaks=new Set(pool.map(p=>p.peak));
      pool.push(...matched.filter(p=>!peaks.has(p.peak)));
      event(job,'Reactieselectie',picked.length+' kandidaten voor controle, '+matched.length+' bruikbare reacties.');
     }
     if(laughs?.length){
      let dialogueBreaks;
      const comedy=reactionsFound.filter(p=>
       p.peak>=Math.max(startLimit,offset?margin:0)&&p.peak<=Math.min(endLimit,offset+length<source.media.duration?length-margin:length)&&
       (options.range!=='story'||p.end-p.start>=8)&&p.score>=options.threshold&&!conflict(job,shifted(p))&&
       !(dialogueBreaks??=breaks.detect({segments:usable,duration:length})).some(b=>b.confirmed&&breaks.overlap(b,p))&&
       stats.slice(Math.floor(p.start),Math.ceil(p.end)).some(f=>f.clarity>=12));
      pool.push(...radar.rank(comedy,anchor,offset,bias).filter(p=>p.score>=options.threshold));
     }
     if(audit){
      job.radarAudit={...audit,proposals:picked.length,gameplay:ranked.length,reactions:dialogue.length,matched:pool.length};
      event(job,'Radarselectie',radar.summary(job.radarAudit));
     }
     let model;
     if(options.preset==='viral-streamer'&&(strict||options.range==='story'||options.fastLive)){
      model=evidence.selector(all,options.platform);
     }
     if(model&&options.range==='story'){
      for(let i=0;i<pool.length;i++)pool[i]=require('./lib/comedy').tune(pool[i],{segments,laughs,levels,visuals,offset,model});
     }
     const trace=require('./lib/selection-trace').tracker(job,offset);
     const sourceTrace=require('./lib/selection-trace').tracker(job);
     for(let i=0;i<pool.length;i++)pool[i]=trace.propose(pool[i]);
     let used=[];
     const {screenMoments,screenFrom,screenRange}=require('./lib/live-context');
     const screenStart=screenFrom(options,source,startLimit);
     const last=offset+length>=source.media.duration;
     const sourceBreaks=[...(job.breaks||[]),...(source.breaks||[]),...(source.providerBreaks||[]),...(sourceSignals?.breaks||[]),
      ...(anchor?.muted||[]).map(r=>({start:r.start-anchor.origin,end:r.end-anchor.origin,confirmed:true}))];
     const inWindow=p=>{
      // Offline reactions already belong to a single block via screenRange.
      // Live windows retain their original overlap and late-response rules.
      if(source.liveWindow||!p.screenReaction){
       const from=Math.max(p.screenReaction?screenStart:startLimit,offset?margin:0);
       if(!(p.peak>=from&&p.peak<Math.min(endLimit,last?length:length-margin)))return trace.reject(p,'outside_window');
      }
      if(!(p.score>=options.threshold))return trace.reject(p,'below_threshold');
      if(conflict(job,shifted(p)))return trace.reject(p,'interruption');
      return true;
     };
     if(strict&&usable.some(c=>c.language==='en'||options.language==='en')){
      used=breaks.usedRanges(all('clip',source.id).filter(reserved),offset);
      const picks=await require('./lib/comedy-review').review({fullSearch,segments:usable,laughs,duration:length,used,levels,visuals,settings:workSettings(),signal,model,trace});
      // Strict dialogue review must not replace a complete challenge with its punch line.
      const stories=includeStories?pool.filter(p=>p.storyArc&&!breaks.alreadyUsed(p,used)):[];
      trace.retain(pool,stories,'strict_dialogue');
      pool.splice(0,pool.length,...stories,...picks.filter(inWindow));
      event(job,'Gesprekscontrole',pool.length+' nieuwe gesprekken met een reactie. Controle van spraak volgt.');
     }else if(options.preset==='viral-streamer'&&(options.humorOnly||options.storyMix)){
      const before=pool.length;
      for(let i=pool.length-1;i>=0;i--){
       const reason=require('./lib/comedy').evidence(pool[i],segments,laughs)||(options.storyMix&&require('./lib/story-arc').response(pool[i],segments,laughs));
       if(!reason){trace.reject(pool[i],'missing_response');pool.splice(i,1);}
       else {
        pool[i].comedyReason=reason;
        if(options.fastLive)pool[i].liveLaugh=(laughs||[]).some(h=>h.score>=.32&&h.time>=pool[i].peak&&h.time<Math.min(pool[i].end,pool[i].peak+3));
       }
      }
      if(job.radarAudit)job.radarAudit.afterHumor=pool.length;
      event(job,options.storyMix?'Meespelen, spanning en humor':'Humorcontrole',before+' kandidaten, '+pool.length+' met een reactie of ontknoping.');
     }
     if(includeStories){
      const stories=options.selection==='auto'&&options.language!=='nl'?
       offline.conversations(usable,length,{episodes,openEnd:offset+length<source.media.duration}):[];
      const audience=sourceSignals?.audience?.filter(a=>a.time>=offset&&a.time<offset+length).map(a=>({...a,time:a.time-offset}))||[];
      const arcs=options.language==='nl'?[]:narrative.scan(usable,length,{motion:visuals,audience,laughs:laughs||[],offset,levels,trace,
       episodes,sequenceRows:reviewSequence?segments:undefined,reactions:sound?.length?{sound,frames:frames.data,voices:reviewVoices,semantics}:undefined,
       openEnd:source.liveWindow?!source.liveWindow.final:offset+length<source.media.duration});
      const visual=require('./lib/offline-visual');
      const screen={frames:frames.data,motion:visuals,offset};
      const discover=visual.enabled(source,job,options);
      const verified=discover?trace.retain(arcs,arcs.filter(p=>visual.supported(p,screen)),'missing_turn'):arcs;
      const changes=discover?visual.scan(segments,length,{
       ...screen,levels,samples,openEnd:offset+length<source.media.duration,
       breaks:sourceBreaks
      }):[];
      const extra=(options.storyMix?require('./lib/interest').detect(usable,length,{fullSearch,motion:visuals,audience,trace}):[])
       .concat(changes)
       .concat(!source.liveWindow&&(!anchor||anchor.scan)&&options.asr&&options.selection==='auto'&&options.language!=='nl'&&options.range==='story'?
        require('./lib/reported-story').scan(segments,{episodes,offset,semantics,motion:visuals,openEnd:offset+length<source.media.duration}):[])
       .concat(stories).map(p=>trace.propose(p)).concat(verified)
       .filter(p=>{
        if(!inWindow(p))return false;
        if(breaks.alreadyUsed(p,used))return trace.reject(p,'already_used');
        if(source.liveWindow&&!source.liveWindow.final&&p.end>=length-.25){
         trace.mark(p,'deferred','awaiting_tail','context');return false;
        }
        return true;
       });
      if(extra.length){
       pool.push(...trace.retain(extra,radar.rank(extra,anchor,offset,bias),'outside_anchor'));
       event(job,'Meespelen en spanning',extra.length+' momenten met een aanleiding, uitkomst en reactie.');
      }
     }
     const sceneFor=candidate=>perScene?require('./public/framing').scene(samples,source.media.width*(source.media.sar||1)/source.media.height,candidate.start,candidate.end):{hostCamera,groupScene};
     if(options.fastLive&&source.liveWindow){
      const turns=require('./lib/comedy-four').select({...source,media:{...source.media,duration:length}},usable,laughs||[],[]);
      if(turns.length)event(job,'Livegesprek',turns.length+' extra kandidaten uit de dialoog.');
      for(const p of turns){
       if(p.peak<startLimit||p.peak>endLimit||(!source.liveWindow.final&&p.end>length-.25)||conflict(job,shifted(p)))continue;
       // The live path already has ASR and performs word alignment below.
       pool.push(trace.propose({...p,sourceComedy:false,fastTitle:p.hook,reviewVersion:5},'live'));
      }
     }
     if(includeStories&&pool.length){
      const chapters=discourse.boundaries(segments,{motion:visuals,semantics});
      if(chapters.length)pool.splice(0,pool.length,...discourse.guard(pool,chapters,trace));
      if(sound?.length&&speechSamples)for(const candidate of pool){
       if(candidate.narrative?.sequence!=='comeback')continue;
       const note=require('./lib/impact-tail').review({candidate,rows:segments,samples:speechSamples,sound,chapters,breaks:job.breaks??[],offset,source});
       if(note){
        const {nextVoice}=require('./lib/physical-response');
        candidate.narrative.warnings=[...candidate.narrative.warnings.filter(w=>w!==nextVoice&&w!==note),note];
       }
      }
     }
     if(source.liveWindow||(editorial&&episodes)){
      const screenBounds=source.liveWindow?
       {from:startLimit,until:endLimit,openEnd:!source.liveWindow.final}:
       screenRange({offset,length,stride,margin,last});
      const found=screenMoments(options,source,job,{
       segments,samples,visuals,levels,duration:length,...screenBounds,proposals:picked,
       breaks:sourceBreaks.map(b=>({...b,start:b.start-offset,end:b.end-offset}))
      });
      const reactions=radar.rank(found,anchor,offset).map(p=>trace.propose(p)).filter(inWindow);
      for(const p of reactions){
       if(breaks.alreadyUsed(p,used)){trace.reject(p,'already_used');continue}
       if(offset){
        p.screenReaction.anchor+=offset;
        p.screenReaction.response+=offset;
       }
       pool.push(p);
      }
      const total=pool.filter(p=>p.screenReaction).length;
      if(total)event(job,'Schermreacties',total+' keer een aanleiding en een reactie van de streamer herkend.');
     }
     if(options.fastLive&&model)for(const p of pool){
      p.learningAdjustment=model(durationOf(p),!!p.components?.laughter,segments,p.start);
      p.score+=p.learningAdjustment;
     }
     const candidates=pool.filter(p=>options.preset!=='viral-streamer'||!require('./lib/inset-video').brokenScene(samples.slice(Math.ceil(p.start),Math.ceil(p.end)))||trace.reject(p,'broken_scene')).map(candidate=>({...shifted(candidate),...(options.preset==='viral-streamer'?{...sceneFor(candidate),radar:!!anchor}:{}),peak:offset+candidate.peak,
      captions:(candidate.laughCut||candidate.review4?candidate.captions:segments).filter(cue=>cue.end>candidate.start&&cue.start<candidate.end&&
       (!sparseSegment(cue)||cue.start>=candidate.start&&cue.end<=candidate.end)).map(shifted),semantic:candidate.semantic?shifted(candidate.semantic):null}));
     if(!source.liveWindow&&options.preset==='viral-streamer'){
      for(const proposal of candidates){
       if(!proposal.narrative?.narrated)continue;
       const hint=require('./lib/portrait-shots').nominate(proposal,samples,source.media,offset);
       if(hint)proposal.portraitHint=hint;
      }
     }
     if(source.liveWindow&&(options.fastLive||candidates.some(p=>p.screenReaction))){
      if(source.temporary&&!long){
       source.reviewHints=liveReview.candidates({lines:usable,transcript:segments,
        visual:options.fastLive&&options.storyMix?require('./lib/interest').visualTurns(visuals,levels,usable,source.signals?.audience,frames.data):[],
        hits:options.fastLive?laughs||[]:[],picks:options.fastLive?[...candidates,...reactionsFound,...picked]:candidates.filter(p=>p.screenReaction),
        from:startLimit,screenFrom:screenStart,duration:length,breaks:job.breaks});
      }
     }
     if(options.fastLive&&source.liveWindow){
      const {contextualize}=require('./lib/live-context');
      const scoped=candidates.filter(c=>c.peak>=(c.screenReaction?screenStart:startLimit)+offset).map(c=>c.interest||c.narrative||c.screenReaction?c:contextualize(c,usable.map(shifted),levels,visuals)).filter(Boolean);
      event(job,'Contextcontrole',scoped.filter(c=>c.contextAdded).length+' keer de aanleiding teruggehaald. '+(candidates.length-scoped.length)+' onduidelijke of oudere momenten overgeslagen.');
      candidates.splice(0,candidates.length,...sourceTrace.retain(candidates,scoped,'missing_context'));
     }
     if(episodes&&options.language!=='nl'){
      const reviewed=candidates.map(require('./lib/exchange').review).filter(Boolean);
      candidates.splice(0,candidates.length,...sourceTrace.retain(candidates,reviewed,'unresolved_reaction','context'));
     }
     // Keep the entire selection context, but commit a trailing Whisper
     // window only after it has seen the continuation in the next block.
     const chunk=segments.filter(s=>s.end<=transcriptUntil+1e-6).map(shifted).filter(segment=>segment.start>=checkpoint.transcriptEnd-1e-6);
     const id=job.id+'-transcript-'+offset;
     if(long&&!deferSelection&&chunk.length)save('transcript',{id,jobId:job.id,sourceId:source.id,offset,segments:chunk});
     let committedWindows;
     // At a VOD edge the complete local transcript can fit into one block.
     // Use the same selection pass without persisting a second transcript.
     const edgeWindow=!long&&episodes&&anchor?.scan&&job.sourceId===source.id&&
      !job.private&&!job.protected&&!job.sensitive&&!job.privacyReview&&reveals.enabled(source,options);
     if(deferSelection||edgeWindow){
      const incoming=episodes&&options.language!=='nl'?
       sourceTrace.retain(candidates,candidates.map(require('./lib/viewer-check').qualify).filter(Boolean),'viewer_context'):candidates;
      for(const item of incoming)sourceTrace.mark(item,'deferred','window_rank');
      if(deferSelection)offline.stage(save,job,source,offset,chunk,incoming,samples);
      if(offset+length>=source.media.duration){
       const {rows,picks,pending,insets}=edgeWindow?
        {rows:chunk,picks:incoming,insets:new Set(samples.flatMap((s,i)=>s.inset?.w?[offset+i]:[]))}:
        offline.collect(get,job,source,offset,stride);
       const blocked=p=>conflict(job,p);
       const recoverStories=episodes&&options.language!=='nl'&&includeStories;
       const used=recoverStories?all('clip',source.id).filter(c=>reserved(c)&&!c.trashedAt&&c.analysisJobId!==job.id):[];
       if(recoverStories){
        if(!edgeWindow){
         const across=offline.joinStories(rows,{duration:source.media.duration,margin,stride,
          threshold:options.threshold,insets,anchor,trace:sourceTrace,blocked,used});
         for(const candidate of across)picks.push(candidate);
        }
        if(!job.privacyReview&&!job.sensitive&&(!edgeWindow||!hostCamera)&&reveals.enabled(source,options)){
         const eligible=picks.filter(p=>p.score+require('./lib/viewer-check').preference(p)>=Math.max(58,options.threshold));
         const more=reveals.scan(rows,{source,options,insets,trace:sourceTrace,blocked,used,provisional:eligible});
         const checked=await require('./lib/action-story').verify(more,rows,{source,signal,blocked,insets,used,trace:sourceTrace});
         for(const candidate of checked)picks.push(candidate);
        }
       }
       // Older interrupted jobs stored a partial ranking in the job itself.
       const staged=[...(checkpoint.best||[]),...picks];
       const submit=async batch=>{
        // Only the merged transcript can supply the other side of a block boundary.
        const contextual=recoverStories?vodContext.complete(batch,rows,{job,source,options,insets,blocked,trace:sourceTrace,used}):batch;
        const best=rankAll(contextual,sourceTrace,blocked);
        if(best.length)require('./lib/reported-story').plan(best,()=>rows);
        await renderHighlights(best,job,source,options,signal,[...new Set([...(source.transcriptWarnings||[]),...warnings])],limit,false,rows,lookup);
       };
       const sent=((recoverStories&&!source.radar)||job.originalVod)&&await finishStories(rows,insets,staged,used,sourceTrace,blocked,submit);
       if(!job.originalVod&&(!sent||staged.length))await submit(staged);
       if(job.stories)storyPass.finish(job);
       delete checkpoint.best;
       committedWindows=pending;
      }
     }else {
      if(realtime)release();
      if(!long)require('./lib/reported-story').plan(candidates,()=>chunk);
      const selected=editorial?rankAll(candidates,sourceTrace,p=>conflict(job,p)):narrative.preferComplete(candidates,sourceTrace);
      await renderHighlights(selected,job,source,options,signal,warnings,limit,realtime,long?segments.map(shifted):chunk,lookup);
     }
     if(!long)transcript.push(...chunk);
     checkpoint.transcriptEnd=chunk.at(-1)?.end??checkpoint.transcriptEnd;
     checkpoint.transcriptCount+=chunk.length;
     const complete=offset+length>=source.media.duration;
     checkpoint.offset=complete?source.media.duration:offset+stride;
     job.analysisSeconds=checkpoint.offset;
     const workMs=performance.now()-blockStart;
     checkpoint.workMs=(checkpoint.workMs||0)+workMs;
     checkpoint.blocks=(checkpoint.blocks||0)+1;
     job.analysisPercent=Math.round(job.analysisSeconds/source.media.duration*100);
     job.checkpoint=checkpoint;
     clock.saved({offset,total:source.media.duration,stride,span,workMs,visualReuse,speechReuse,
      deferredRender:deferSelection});
     if(!long){source.transcript=transcript;source.transcriptJobId=job.id;}
     source.transcriptWarnings=[...new Set([...(source.transcriptWarnings||[]),...warnings])];
     warnings.length=0;
     save('source',source);save('job',job);
     if(committedWindows)offline.clear(get,save,job,source,committedWindows);
   },job.id);}catch(error){
    if(error.code!=='CLIPVERSE_STORAGE'||source.liveWindow)throw error;
    offset-=stride;
    continue;
   }
   if(checkpoint.offset>=source.media.duration)break;
  }
  job.highlights=job.clipIds.length;
  job.status='done';event(job,job.highlights?'Gereed':'Geen bruikbare clips',job.clipIds.length+' clips · '+checkpoint.transcriptCount+' transcriptsegmenten.',100);
 }catch(error){finishError(job,error,signal);}
 finally{positions.clear(job.id);activeAnalysis.delete(job.id);}
}
async function waitForStorage(job,signal, pause=true){
 while(true){
  signal?.throwIfAborted();
  try{disk.check();return;}catch(error){
   if(error.code!=='CLIPVERSE_STORAGE'||!pause)throw error;
   if(job.stage!=='Opslagpauze')event(job,'Opslagpauze',error.message);
   await delay(2000,undefined,{signal});
  }
 }
}
async function syncWords(captions,source,start,end,signal,warnings,refine,candidate){
 if(candidate?.locks?.captions||!source.media.audio||!captions.some(require('./lib/alignment').canAlign))return captions;
 if(candidate?.discovery&&candidate.segments?.length){
  const aligned=[];
  for(const part of candidate.segments){
   signal?.throwIfAborted();
   const lines=captions.filter(r=>r.start>=part.start-.001&&r.end<=part.end+.001);
   aligned.push(...await syncWords(lines,source,part.start,part.end,signal,warnings,undefined,{reactionPass:true}));
  }
  // Persist cues on the source clock. Only the editor projects them
  // onto the playback clock, including a question moved to the front.
  return aligned.sort((a,b)=>a.start-b.start);
 }
 try{
  const onset=require('./lib/story-onset');
  const origin=onset.readFrom(start,captions,candidate);
  const {data}=await media.run(['-ss',String(origin),'-i',source.file,'-t',String(end-origin),'-vn','-ac','1','-ar','16000','-f','f32le','pipe:1'],undefined,undefined,undefined,signal);
  // Only new, continuous source selections opt into held-word refinement.
  // Manual synchronisation calls have no candidate and retain the original clock.
  const automatic=candidate&&!candidate.segments?.length&&!candidate.reactionPass;
  const alignment=require('./lib/alignment');
  const align=automatic&&candidate.narrative?(rows,samples,at,abort)=>
   require('./lib/speech-names').match(rows,source.title,samples,at,abort,alignment.alignAutomaticStory)
   :automatic?alignment.alignAutomatic:candidate?.reactionPass?alignment.alignReactions:undefined;
  const timed=await onset.clock({captions,start,origin,samples:media.audioFeatures(data).samples,signal,align});
  const measured=automatic&&!candidate.fastLive&&!candidate.monitorId&&!candidate.sensitive&&!candidate.privacyReview?
   await require('./lib/selected-speech').recover(timed.rows,timed.samples,timed.start,signal):timed.rows;
  let result=automatic?require('./lib/quiet-fragments').mark(measured,timed.samples,timed.start):timed.rows;
  if(automatic&&candidate.narrative?.episode==='call-answer'&&!candidate.fastLive&&!candidate.monitorId&&
     !candidate.sensitive&&!candidate.privacyReview&&!source.temporary&&!source.privacyReview){
   result=await require('./lib/dialogue-repair').recover(result,timed.samples,timed.start,signal);
  }
  if(result.some(c=>c.sourceSpelling))warnings.push('Naam gespeld volgens de brontitel en op spraak getimed. Controleer de spelling.');
  if(result.some(c=>c.spokenRepeat))warnings.push('Een herhaalde zin is herkend in de audio. Controleer de extra ondertitel.');
  if(result.some(c=>c.timing==='estimated'||c.words?.some(w=>w.estimated)))warnings.push('Niet alle woorden konden aan de audio worden gekoppeld. Controleer de geschatte tijden.');
  if(result.some(c=>c.words?.some(w=>w.checkText)))warnings.push('Beluister de gemarkeerde woorden bij Ondertiteling.');
  return refine?refine(result,timed.samples,timed.start):result;
 }catch(error){
  signal?.throwIfAborted();
  if(error.code==='CLIPVERSE_STORAGE')throw error;
  warnings.push('Extra woordcontrole niet beschikbaar. Controleer de tijden in de editor.');
  return captions;
 }
}
async function illustratedStory(clip,source,job,signal,previous,remaining){
 const search=clip.narrative.search;
 if(clip.narrative.continuity?.mode!=='check')return;
 if(!source.media.audio||source.liveWindow||!search||search.start<clip.end||search.end>source.media.duration+.01||
    search.end-search.start>26||search.end<=search.start||conflict(job,search))return;
 event(job,'Spraakcontrole','Later beeld uit dezelfde bron vergelijken met het gesprek.');
 const {data}=await media.run(['-ss',String(search.start),'-i',source.file,'-t',String(search.end-search.start),
  '-vn','-ac','1','-ar','16000','-f','f32le','pipe:1'],undefined,undefined,undefined,signal);
 const {samples}=media.audioFeatures(data);
 const rows=await transcribe(samples,job,'en',[],false,signal);
 const verified=await require('./lib/alignment').alignStory(rows,samples,0,signal);
 const result=require('./lib/reported-story').compare(clip,search,verified);
 if(!result||conflict(job,result))return;
 const part=result.narrative.report.illustration;
 if(previous.some(c=>c.sourceId===source.id&&breaks.overlap(c,part))||
    remaining.some(c=>c.selectionId!==clip.selectionId&&breaks.overlap(c,part)))return;
 return result;
}
function storyVersion(clip,source,job,spoken,privacyChecks,neighbours=[]){
 if(source.liveWindow||source.temporary||source.privacyReview||job?.sensitive||job?.privacyReview||
    !Array.isArray(spoken)||clip.preset!=='viral-streamer')return null;
 const extra=part=>neighbours.some(r=>r.selectionId!==clip.selectionId&&!r.trashedAt&&
  (part.start<clip.start&&r.start<clip.start&&r.end>part.start||
   part.end>clip.end&&r.end>clip.end&&r.start<part.end));
 const blocked=part=>!!(!job?.originalVod&&conflict(job||{},part)||extra(part)||source.breaks?.some(r=>r.confirmed&&breaks.overlap(r,part))||
  privacy.privacyRisk(spoken,part,privacyChecks));
 if(clip.discovery){
  if(!clip.segments?.length||clip.segments.some(blocked))return null;
  const detail={...clip.discovery};
  if(source.radar?.scan&&['physical-attempt','audience-reflection'].includes(detail.kind))
   detail.title=require('./lib/action-story').sceneTitle(source,get('archive-v2-'+source.radar.vod,'archive-search'));
  return require('./lib/story-sequence').discovered(clip,source,detail);
 }
 const sequence=require('./lib/story-sequence').build(clip,source,spoken,{blocked});
 return sequence||require('./lib/story-edit').build(clip,spoken,{duration:source.media.duration,blocked});
}
function checkSpokenNames(clip,source,job,spoken){
 if(!clip?.autoGenerated||clip.revision!==1||clip.checkedSpeech||clip.manual||clip.locked||clip.protected||
    clip.keepOriginalEdit||clip.private||clip.sensitive||clip.privacyReview||source.liveWindow||source.temporary||
    source.privacyReview||job?.sensitive||job?.privacyReview||Object.values(clip.locks||{}).some(Boolean))return;
 if(Array.isArray(clip.captions)){
  const first=clip.captions[0]?.text;
  clip.captions=require('./lib/spoken-names').correct(clip.captions,spoken,source);
  if(first&&clip.kind==='chat-response'&&clip.title===first)clip.title=clip.captions[0].text;
 }
}
async function renderHighlights(candidates,job,source,options,signal,warnings,limit,realtime=false,spoken=source.transcript,lookup){
 if(job.originalVod&&!originals.direct(source,job.originalVod))throw Error('Alleen het bevestigde Full HD-origineel mag worden gemonteerd.');
 const conflict=(j,c)=>(j.originalVod?source.breaks:j.breaks)?.find(r=>r.confirmed&&breaks.overlap(r,c));
 const trace=require('./lib/selection-trace').tracker(job);
 candidates=candidates.map(p=>p.selectionId?p:trace.propose(p));
 const live=source.liveWindow;
 const previous=all('clip').filter(clip=>clip.analysisJobId===job.id&&(!job.originalVod||clip.sourceId===source.id)||(!live&&clip.autoGenerated&&clip.sourceId===source.id&&!lookup?.retry(clip))||live && clip.monitorId===live.monitorId && clip.captureId===live.captureId);
 // An export committed before a restart also counts toward the original job.
 for(const clip of previous){
  if(clip.analysisJobId!==job.id)continue;
  if(!clip.trashedAt && clip.export && !job.clipIds.includes(clip.id))job.clipIds.push(clip.id);
 }
 let accepted=[];
 if(live&&options.fastLive){
  const {topics}=five.context();
  const votes=all('clip').filter(c=>c.editorialFeedback?.momentVerdict);
  candidates=trace.retain(candidates,require('./lib/selection-five').rank(candidates,source,topics,{live:true,votes}),'live_rank');
  limit=1;
 }
 for(const candidate of candidates.sort((a,b)=>b.score-a.score)){
  if(conflict(job,candidate)){trace.reject(candidate,'interruption');continue;}
  const recovered=previous.find(clip=>analysisRecovery.sameMoment(clip,job,source,candidate));
  if(recovered){
   if(!recovered.trashedAt&&recovered.export&&recovered.export.revision===recovered.revision)
    trace.mark(candidate,'rendered','recovered','render',{clipId:recovered.id});
   else trace.reject(candidate,'already_used');
   continue;
  }
  
  const timed=live?{...candidate,start:candidate.start+live.start,end:candidate.end+live.start}:candidate;
  if(previous.some(clip=>!clip.trashedAt&&clip.export&&intelligence.duplicate(live?{...clip,start:clip.liveStart,end:clip.liveEnd}:clip,timed))){
   trace.reject(candidate,'already_used');continue;
  }
  accepted.push(candidate);
 }
 if(options.preset==='viral-streamer'&&options.selection==='auto'){
  if(options.storyMix&&options.language!=='nl'){
   const viewer=require('./lib/viewer-check');
   accepted=trace.retain(accepted,accepted.map(viewer.qualify).filter(Boolean),'viewer_context')
    .map(p=>({...p,score:Math.min(100,p.score+viewer.preference(p))}));
  }
  const offline=!live&&!options.fastLive;
  const shortlist=require('./lib/reference-timing').shortlist(accepted,intelligence.duplicate,{offline,minimum:options.threshold});
  for(const p of accepted)if(!shortlist.includes(p)){
   const parent=shortlist.find(other=>intelligence.duplicate(p,other)||!offline&&Math.abs(other.peak-p.peak)<10);
   trace.reject(p,parent?'duplicate':'rank_cutoff','ranking',{parent:parent?.selectionId});
  }
  accepted=lookup?require('./lib/offline-selection').prioritize(shortlist):shortlist;
  event(job,'Automatische selectie',Math.max(0,Math.min(limit-job.clipIds.length,accepted.length))+' verschillende momenten na de kwaliteitscontrole.');
 }
 for(const p of accepted)trace.mark(p,'selected','shortlisted','ranking');
 job.highlights=Math.min(limit,job.clipIds.length+accepted.length);save('job',job);
 if((accepted.length||job.breaks?.some(x=>x.confirmed))&&source.temporary){
  const archive=path.join(DATA,'uploads',source.id+'.mp4');
  await fsp.rename(source.file,archive);
  source.file=archive;delete source.temporary;save('source',source);
 }
 if(realtime&&accepted.length)return enqueue(renderAccepted,job.id);
 return renderAccepted();
 async function renderAccepted(){
 signal?.throwIfAborted();
 const rendered=[];
 // Short sources persist their transcript only after rendering. Check the
 // whole conversation once for sensitive speech spanning a cut.
 const privacyChecks=accepted.length?privacy.privacyRisks(spoken):[];
 const context={source,spoken,archives:()=>all('archive-search')};
 for(let candidate of accepted){
   const analysisOrigin={start:candidate.start,end:candidate.end};
   if(job.clipIds.length>=limit){trace.mark(candidate,'deferred','render_limit','render');continue;}
   if(candidate.review4){
    event(job,'Spraakcontrole','Tweede transcriptie en woordgrenzen vergelijken.');
    let checked;
    try{checked=await require('./lib/comedy-review').recheck(candidate,source,transcribe,signal,trace);}
    catch(error){
     trace.mark(candidate,signal.aborted?'deferred':'failed',signal.aborted?'cancelled':'speech_failed','speech');
     throw error;
    }
    if(!checked||checked.end-checked.start<4||previous.some(c=>c.sourceId===source.id&&c.start<checked.end&&c.end>checked.start)){
     if(checked)trace.reject(checked,checked.end-checked.start<4?'too_short':'recheck_overlap','speech');
     event(job,'Overgeslagen','Onzekere spraak, timing of een eerder gebruikt fragment.');
     continue;
    }
    candidate=checked;
    trace.mark(candidate,'selected','aligned','speech');
   }
   if(conflict(job,candidate)){trace.reject(candidate,'interruption');continue;}
   if(job.roundId&&rendered.some(other=>{const used=new Set(phrases(other.captions));return phrases(candidate.captions).some(k=>used.has(k))})){
    trace.reject(candidate,'repeated_phrase');continue;
   }
   if(rendered.some(other=>!conflict(job,other)&&intelligence.duplicate(other,candidate))){trace.reject(candidate,'duplicate');continue;}
   signal?.throwIfAborted();
   disk.check();
   let clip;
   const clipWarnings=[...new Set([...warnings,...(candidate.narrative?.warnings||[])])];
   if(candidate.sourceComedy){
    clip=await composeComedy(job,source,candidate,signal,clipWarnings);
    if(!clip){
     trace.reject(candidate,'indexed_speech','speech');
     event(job,'Overgeslagen','De tweede transcriptie ontbreekt of wijkt te veel af.');
     continue;
    }
   }else{
   let captions=cleanCues(candidate.captions);
   if(candidate.discovery&&(!captions.length||captions.length!==candidate.captions.length)){
    trace.reject(candidate,'uncertain_outro','speech');
    continue;
   }
   if(options.asr&&source.media.audio&&(realtime||!captions.length||captions.length<candidate.captions.length)){
    const retryPlan=require('./lib/caption-retry');
    const gap=!live&&!realtime&&retryPlan.isolated(candidate,captions);
    const window=gap||candidate;
    event(job,'Transcriptie',gap?'Alleen de herhaalde woorden opnieuw beluisteren.':'Spraak in geselecteerd fragment opnieuw controleren.');
    try{
     const {data}=await media.run(['-ss',String(window.start),'-i',source.file,'-t',String(window.end-window.start),
      '-vn','-ac','1','-ar','16000','-f','f32le','pipe:1'],undefined,undefined,undefined,signal);
     const {samples,levels}=media.audioFeatures(data);
     if(levels.some(level=>level>.001)){
      const retry=await transcribe(samples,job,gap?'en':options.language,clipWarnings,false,signal);
      if(gap){
       const checked=await retryPlan.repair(gap,captions,samples,retry,signal);
       trace.mark(candidate,'selected',checked===captions?'repetition_unresolved':'repetition_confirmed','speech');
       clipWarnings.push(checked===captions?'Herhaling niet bevestigd. Controleer het ontbrekende stukje tekst.':
        'Snelle herhaling ingekort per hoorbare groep. Controleer het aantal woorden.');
       captions=checked;
      }else{
       const shift=cue=>({...cue,start:cue.start+candidate.start,end:cue.end+candidate.start});
       const revised=cleanCues(retry,samples,source.creator).filter(cue=>!sparseSegment(cue)).map(cue=>({...shift(cue),words:cue.words?.map(shift)}));
       if(revised.length)captions=revised;
      }
     }else if(gap)clipWarnings.push('Herhaling zonder duidelijke spraak. Controleer dit stuk in de editor.');
    }catch(error){
     signal?.throwIfAborted();
     if(error.code==='CLIPVERSE_STORAGE')throw error;
     clipWarnings.push('Transcriptie van dit fragment kon niet worden herhaald.');
    }
   }
   if(options.asr&&source.media.audio&&candidate.narrative?.gaps?.some(g=>g.kind==='audio')){
    try{
     const repair=await require('./lib/narrative').recover(captions,candidate,async(start,end)=>{
      event(job,'Spraakcontrole','Geluid zonder ondertiteling opnieuw beluisteren.');
      const {data}=await media.run(['-ss',String(start),'-i',source.file,'-t',String(end-start),
       '-vn','-ac','1','-ar','16000','-f','f32le','pipe:1'],undefined,undefined,undefined,signal);
      const {samples}=media.audioFeatures(data);
      const retry=await transcribe(samples,job,options.language,clipWarnings,false,signal);
      const clean=cleanCues(retry,samples,source.creator).filter(c=>!sparseSegment(c));
      return require('./lib/speech-gaps').corroborate(clean,samples,signal);
     });
     if(repair.interrupted){trace.reject(candidate,'gap_interruption','speech');continue;}
     if(repair.tried){
      captions=repair.captions;
      trace.mark(candidate,'selected',repair.inserted?'gap_recovered':'gap_unresolved','speech');
      if(repair.inserted)clipWarnings.push('Spraak aangevuld uit de opname. Controleer de nieuwe woorden.');
     }
    }catch(error){
     signal?.throwIfAborted();
     if(error.code==='CLIPVERSE_STORAGE')throw error;
     trace.mark(candidate,'selected','gap_retry_failed','speech');
     clipWarnings.push('Ontbrekende spraak kon niet opnieuw worden gecontroleerd.');
    }
   }
   if(options.preset==='viral-streamer'&&suspectOutro(captions,candidate.end-candidate.start)){
    trace.reject(candidate,'uncertain_outro','speech');
    event(job,'Transcriptcontrole','Alleen een onzekere standaardafsluiting herkend. Volgende kandidaat controleren.');
    continue;
   }
   const guided=['context','speaker'].includes(options.preset);
   if(options.preset==='viral-streamer'){
    event(job,'Woordtiming','Engelse woorden vergelijken met de opname.');
    const compareOpening=!live&&!source.temporary&&!source.privacyReview&&!source.protected&&
     !job.privacyReview&&!job.sensitive&&require('./lib/episode').automatic(options,source);
    captions=await syncWords(captions,source,candidate.start,candidate.end,signal,clipWarnings,candidate.narrative||compareOpening?(rows,samples,begin)=>{
     const adjusted=candidate.narrative?
      require('./lib/narrative').refine(require('./lib/story-onset').move(candidate,begin),rows,samples):
      require('./lib/opening-cut').refine(candidate,rows,samples,begin);
     if(adjusted.candidate!==candidate){
      candidate=adjusted.candidate;
      trace.mark(candidate,'selected','aligned_edges','speech');
     }
     return adjusted.captions;
    }:undefined,candidate);
    if(!live&&candidate.narrative&&!candidate.segments?.length){
     const ending=require('./lib/story-ending');
     if(candidate.narrative.narrated)candidate=require('./lib/reported-story').withNext(candidate,spoken,job.breaks);
     const inspect=candidate.narrative.narrated&&Number.isFinite(candidate.narrative.nextCueStart)?ending.refine:
      Number.isFinite(candidate.narrative.nextTurn)||candidate.narrative.episode==='repeat-question'?ending.refineTurn:null;
     if(inspect){
      const result=await inspect({candidate,captions,source,spoken,signal,warnings:clipWarnings});
      if(result.candidate!==candidate&&!conflict(job,result.candidate)&&
         !previous.some(c=>c.sourceId===source.id&&c.start>=candidate.end&&c.start<result.candidate.end)&&
         !privacy.privacyRisk(spoken,result.candidate,privacyChecks)){
       ({candidate,captions}=result);
       trace.mark(candidate,'selected','aligned_edges','speech');
      }
     }
    }
    if(conflict(job,candidate)){trace.reject(candidate,'interruption','speech');continue;}
   }
   const nativePortrait=Math.abs(source.media.width*(source.media.sar||1)/source.media.height-9/16)<.001;
   const layout=guided&&nativePortrait?'fit':guided?(options.preset==='speaker'?'speaker':'blur'):['viral-streamer','gaming'].includes(options.preset)?'viral':options.preset==='auto'?'auto':['talking','podcast','reaction'].includes(options.preset)?'track':'fit';
   clip={...candidate,captions,titleStyle:"gold",autoGenerated:true,id:crypto.randomUUID(),analysisJobId:job.id,sourceId:source.id,created:new Date().toISOString(),revision:1,layout,preset:options.preset,...(guided?{captionFont:'Arial',captionSize:options.style==='minimal'?50:76}:{}),hook:guided?(openingQuestion(captions,candidate.start,candidate.end)||'Moment op '+Math.floor(candidate.peak)+' s'):layout==='viral'?openingQuestion(captions,candidate.start,candidate.end):'',safeZone:'tiktok',emphasis:guided,color:options.preset==='funny'?'FFE491':'FFFFFF',review:'pending',captionStyle:guided?options.style:options.preset==='clean'?'minimal':'bold',denoise:['talking','podcast'].includes(options.preset),warnings:[...new Set(clipWarnings)],title:draftName(captions,candidate,source.name),
    export:null,
    ...(live?{monitorId:live.monitorId,captureId:live.captureId,liveStart:live.start+candidate.start,liveEnd:live.start+candidate.end}: {})};
   Object.assign(clip,presetSettings(options.preset,options.style));
   if(layout==='viral'&&!clip.hook)clip.hook=streamerTitle(captions,clip.start,clip.end);
   if(clip.hostCamera)clip.gameFocus=radar.focus(clip.hostCamera,source.media.width*(source.media.sar||1)/source.media.height,clip.gameZoom||1);
   if(options.preset==='viral-streamer'){
    clip.hook=radar.headline(captions,clip.start,clip.end,source.radar?.title,source.creator||'');
    const contextTitle=situation(captions,source.creator,source.name);
    if(contextTitle)Object.assign(clip,contextTitle);
    if(candidate.review4){
     const question=candidate.captions.map(c=>c.text).join(' ').match(/^([^?!.]{4,56}\?)/)?.[1];
     const setup=candidate.captions.filter(c=>c.start<clip.start+3).map(c=>c.text).join(' ');
     const creator=(source.creator||'').replace(/ Live$/i,'');
     const plan=setup.match(/\bwhen I can (run|play|walk|stream|drive|train|compete|travel|dance|sing|swim|jump) again\b/i);
     clip.hook=plan&&creator?creator+' just wants to '+plan[1]+' again':question||contextTitle?.hook||clip.hook;
     if(clip.hook)clip.title=clip.hook;
     if(plan)clip.hookAccent=creator+','+plan[1];
     clip.checkBeforeUse=true;
    }
    if(candidate.interest&&source.media.width/source.media.height>1.45){
     Object.assign(clip,{layout:'blur',inputMedia:source.media,shared:{x:0,w:1},trimFooter:0,captionBottom:0,titlePlacement:'overlay',checkBeforeUse:true});
    }
    if(candidate.viewerEvidence)clip.viewerEvidence=candidate.viewerEvidence;
    if(candidate.interest)Object.assign(clip,{hook:candidate.hook,title:candidate.hook,hookAccent:candidate.hookAccent,kind:candidate.kind});
    clip.hookAccent=semanticAccent(clip.hook||'',source.creator,clip.hookAccent);
    if(clip.sensitive)clip.warnings.push('Controleer op privégegevens voordat je deze clip gebruikt.');
    if(clip.unresolved)clip.warnings.push('Aankondiging zonder duidelijke afloop. Controleer het einde.');
    const repeated=captions.some(c=>c.repetitionDetected);
    if(repeated)clip.warnings.push('Herhaling in de audio gevonden. Controleer het aantal woorden.');
    clip.uncertainSpeech=captions.some(c=>c.loopAdjusted);
    if(clip.uncertainSpeech)clip.warnings.push('Herhaling in transcript ingekort. Controleer de spraak.');
    clip.uncertainSpeech||=repeated;
    Object.assign(clip,require('./lib/short-video').screenLayout(clip,source.media));
    if(clip.hostCamera&&!clip.screenReaction){
     try{
      const duration=clip.end-clip.start;
      const {data}=await media.run(['-ss',String(clip.start),'-t',String(duration),'-i',source.file,
       '-vf','fps=8/'+duration+',scale=384:216','-frames:v','8','-pix_fmt','gray','-f','rawvideo','-an','pipe:1'],undefined,1024*1024,undefined,signal);
      const ratio=source.media.width*(source.media.sar||1)/source.media.height;
      const composition=require('./lib/composition').analyse(data,clip.hostCamera,ratio,clip.gameFocus,clip.gameZoom,clip.hook);
      clip.hostCamera=composition.camera;
      // The title sits on the seam, outside the gameplay area analysed for clutter.
      clip.uncertainCamera=!!composition.uncertain;
      if(clip.uncertainCamera)clip.warnings.push('Controleer de cameraranden.');
     }catch{signal?.throwIfAborted();clip.uncertainCamera=true}
    }
   }
   if(guided&&nativePortrait)clip.layout='fit';
   if(['auto','context','speaker'].includes(options.preset))Object.assign(clip,{captionProfile:'dynamic',captionOutline:0,
    color:'FFFFFF',accent:'FFDE38',emphasis:true,wordsPerGroup:5,captionSize:options.style==='minimal'?50:62,
    reducedMotion:options.reducedMotion});
   }
   if((live&&options.fastLive)||clip.screenReaction){
    if(candidate.fastTitle){
     Object.assign(clip,{hook:candidate.fastTitle,title:candidate.fastTitle,hookAccent:candidate.hookAccent});
     if(candidate.dialogueContrast&&source.media.width/source.media.height>1.45){
      const {data}=await media.run(['-ss',String(clip.start),'-i',source.file,'-t',String(clip.end-clip.start),'-vf','fps=2,scale=320:180','-an','-pix_fmt','rgb24','-f','rawvideo','pipe:1'],undefined,undefined,undefined,signal);
      Object.assign(clip,{layout:'blur',inputMedia:source.media,titleY:300,trimFooter:Math.min(.18,comedySource.outlinedFooter(data))});
     }
    }
    if(privacy.markPrivacy(clip,spoken,privacyChecks)&&live&&Number.isFinite(clip.peak)){
     const {start,end,peak,privacyReview}=clip;
     (source.reviewHints??=[]).push({start,end,peak,privacyReview,sensitive:true,
      reason:privacyReview.message,quoteStatus:'check',quote:'',rank:0});
    }
    if(clip.sensitive||clip.unresolved){trace.reject(candidate,clip.sensitive?'sensitive':'unresolved');continue;}
    Object.assign(clip,{fastLive:options.fastLive,...require('./lib/short-captions').claughCaptions,review:'pending'});
    if(clip.screenReaction){
     // Keep the frame sampler on the continuous source clock. Shot changes
     // and captions follow the same cut list when the export is assembled.
     if(!job.sensitive&&!job.privacyReview&&!job.private&&!job.protected){
      const blocked=part=>!!conflict(job,part)||privacy.privacyRisk(spoken,part,privacyChecks);
      const edit=require('./lib/story-screen').build(clip,candidate,source,{blocked,spoken});
      if(edit){
       clip=edit;
       event(job,'Verhaalmontage',clip.storyEdit.reason);
      }
     }
     let frames;
     try{
      const duration=clip.end-clip.start;
      ({data:frames}=await media.run(['-ss',String(clip.start),'-t',String(duration),'-i',source.file,
       '-vf','fps=3,scale=384:216','-frames:v','540','-pix_fmt','gray','-f','rawvideo','-an','pipe:1'],undefined,46*1024*1024,undefined,signal));
     }catch(error){
      signal.throwIfAborted();
      if(error.code==='CLIPVERSE_STORAGE')throw error;
     }
     applyScreenLayout(clip,source.media,frames?.length?{fps:3,data:frames}:undefined);
     event(job,'Beeldindeling',clip.frameLayers?'Camera en scherm in aparte lagen.':'Controleer de schermuitsnede in de editor.');
    }
    if(clip.narrative?.preserveScreen)Object.assign(clip,require('./lib/short-video').screenLayout(clip,source.media));
   }
   if(clip.narrative?.report&&candidate.replyEvidence?.length<=90)clip.title=candidate.replyEvidence;
   if(clip.narrative?.search){
    try{
     const extended=await illustratedStory(clip,source,job,signal,previous,accepted);
     if(extended){
      clip=extended;
      event(job,'Montage','Bijpassend bronfragment toegevoegd. Het gesprek blijft aaneengesloten.');
     }
    }catch(error){
     signal.throwIfAborted();
     if(error.code==='CLIPVERSE_STORAGE')throw error;
     clip.warnings.push('Extra beeld kon niet worden gecontroleerd. Het oorspronkelijke gesprek blijft intact.');
    }
   }
   clip.analysisOrigin=analysisOrigin;
   require('./lib/scene-hook').apply(clip,{story:options.preset==='viral-streamer'});
   privacy.markPrivacy(clip,spoken,privacyChecks);
   if(clip.portraitHint){
    const hint=clip.portraitHint;
    delete clip.portraitHint;
    const frame=await require('./lib/portrait-shots').propose(clip,source,hint,signal);
    if(frame){
     clip.frameLayers=frame;
     event(job,'Beeldindeling','Staand beeld vergroot. Je kunt de uitsnede per shot aanpassen.');
    }
   }
   if(!live&&clip.preset==='viral-streamer'&&!clip.screenReaction){
    if(lookup){
     if(candidate.momentValue)clip.momentValue=candidate.momentValue;
     if(clip.momentValue)clip.momentSummary=require('./lib/moment-value').describe(clip.momentValue);
     preferences.apply(clip,lookup);
    }
    if(!options.fastLive&&['story','auto'].includes(options.range))clip.vodEditDuration=durationOf(clip);
    const story=storyVersion(clip,source,job,spoken,privacyChecks,[...previous,...accepted,...rendered]);
    if(candidate.discovery&&!story){
     trace.reject(candidate,'viewer_context','speech');
     continue;
    }
    if(story){
     clip=story;
     delete clip.discovery;
     if(!options.fastLive&&!job.sensitive&&!job.privacyReview&&!sourceIssue(source)){
      try{
       clip=await require('./lib/call-polish').prepare(clip,source,signal,transcribe);
      }catch(error){
       signal.throwIfAborted();
       if(error.name==='AbortError'||error.code==='CLIPVERSE_STORAGE')throw error;
       clip.warnings.push('Pauzes in het gesprek niet gecontroleerd. De oorspronkelijke timing is behouden.');
      }
     }
     event(job,'Verhaalmontage',clip.storyEdit.reason+(clip.storyEdit.extra?' Extra bronbeeld gebruikt.':''));
    }
    checkSpokenNames(clip,source,job,spoken);
    if(!options.fastLive&&!job.sensitive&&!job.privacyReview&&!sourceIssue(source)){
     try{
      const portrait=clip.storyEdit?.kind==='chat-response'&&
       await require('./lib/chat-portrait').propose(clip,source,signal);
      const split=portrait||await require('./lib/stream-panels').propose(clip,source,signal);
      if(split){
       clip=split;
       event(job,'Beeldindeling',clip.storyEdit.visual==='webcam'?'Alleen de webcam in beeld.':
        clip.storyEdit.visual==='scene'?'Spreker of handeling groter in beeld, met een vaste uitsnede per shot.':
        clip.storyEdit.visual==='review'?'Eerst het bord, daarna het advies en de reactie.':
        clip.storyEdit.visual==='call'?'Spreker en volledig telefoonbeeld onder elkaar.':
        portrait?'Spreker uitgelicht tijdens het antwoord aan de chat.':
        'Facecam en spelbeeld gescheiden met ondertiteling op de grens.');
      }
     }catch(error){
      signal.throwIfAborted();
      if(error.code==='CLIPVERSE_STORAGE')throw error;
      clip.warnings.push(clip.storyEdit?.kind==='chat-response'?'Uitsnede van de spreker onzeker. Breedbeeld behouden.':
       'Geen betrouwbare uitsnede gevonden. Breedbeeld behouden.');
     }
    }
    if(require('./lib/stream-panels').requiresView(clip)){
     // Never turn a screen-dependent setup into a webcam-only export.
     // Keep its source times in the review queue, without browser contents.
     if(clip.storyEdit?.kind==='chat-advice'||require('./lib/stream-panels').gameStory(clip))
      trace.mark(candidate,'deferred','screen_unverified','visual');
     else trace.reject(candidate,'broken_scene','speech');
     continue;
    }
    if(!source.temporary&&!source.privacyReview&&!job.sensitive&&!job.privacyReview&&
       !clip.sensitive&&!clip.privacyReview&&!options.fastLive&&!options.reducedMotion&&
       await require('./lib/automatic-reaction').apply(clip,source,signal))
     event(job,'Verhaalmontage',clip.storyEdit.reason);
    const automatic=await require('./lib/automatic-layers').apply(clip,{
     signal,context,
     blocked:part=>!!conflict(job,part)||!!privacy.privacyRisk(spoken,part,privacyChecks)||
      source.breaks?.some(r=>r.confirmed&&breaks.overlap(r,part)),
     skipChat:options.fastLive||live||options.reducedMotion,
     private:source.temporary||source.privacyReview||job.sensitive||job.privacyReview,
     bedId:options.bedCleared?options.bedId:undefined
    },{get,save,DATA,disk});
    signal.throwIfAborted();
    if(automatic.art)event(job,'Vergelijking','Twee illustraties toegevoegd bij de gesproken vergelijking.');
    if(automatic.rewind)event(job,'Terugblik','Vraag, antwoord en aftelling gekoppeld. Bewerkbare lagen toegevoegd ('+automatic.rewind+').');
    if(automatic.chat)event(job,'Streamchat','Originele chatberichten uit de opname als bewerkbare laag toegevoegd ('+automatic.chat+').');
    if(automatic.confirmation)event(job,'Momentbeeld','Het originele bevestigingsvenster staat bij de uitleg. Aanpasbaar in Lagen.');
    if(automatic.details)event(job,'Momentbeeld','Bewegend beeld uit dezelfde opname op het gesproken woord gezet ('+automatic.details+'). Aanpasbaar in Lagen.');
    if(automatic.linked){
     const {kind,creator,at}=automatic.linked;
     event(job,'Streams gekoppeld',(kind==='sync'?'Tweede camerahoek':'Terugblik')+' uit de stream van '+creator+
      ' op '+at.toFixed(1)+' s. Het oorspronkelijke gesprek blijft hoorbaar. Aanpasbaar in Lagen.');
    }
    if(automatic.click)event(job,'Geluid','Zachte klik bij de herhaling. Je kunt deze geluidslaag aanpassen of uitzetten.');
    if(automatic.bed)event(job,'Muziek','Muzieklaag toegevoegd met automatisch zachter geluid bij spraak.');
    else if(automatic.bedReason)event(job,'Geluid',automatic.bedReason);
   }
   if(clip.vodEditDuration!=null){
    clip.vodEditDuration=durationOf(clip);
    if(!live&&!job.sensitive&&!job.privacyReview&&!source.temporary&&!source.privacyReview&&
       require('./lib/episode').automatic(options,source)){
     const hint=require('./lib/opening-read').hint(clip);
     if(hint)clip.openingHint=hint;
    }
   }
   save('clip',clip);
   trace.mark(candidate,'rendering','render_started','render',{clipId:clip.id,warnings:clip.warnings?.length});
   job.renderStarted ||= Date.now();
   event(job,'Video-editor','Clip '+(job.clipIds.length+1)+' van '+job.highlights+' renderen.');
   assessClip(job,clip);
   const controller=new AbortController();
   autoRenders.set(clip.id,controller);
   try{
    const committed=await exportClip(clip,source,AbortSignal.any([signal,controller.signal]));
    if(controller.signal.aborted||!committed||get(clip.id,'clip')?.trashedAt){
     trace.mark(candidate,'deferred',controller.signal.aborted?'cancelled':'not_committed','render');continue;
    }
   }catch(error){
    if(controller.signal.aborted){trace.mark(candidate,'deferred','cancelled','render');continue;}
    trace.mark(candidate,signal.aborted?'deferred':'failed',signal.aborted?'cancelled':'render_failed','render');
    const latest=get(clip.id,'clip');
    if(latest?.analysisPending||latest?.analysisStages||!latest||!analysisRecovery.untouched(latest))throw error;
    db.prepare("DELETE FROM records WHERE kind='clip' AND id=?").run(clip.id);
    // Nothing reached exports without the pending marker above. Files
    // already present under those names do not belong to this failed pass.
    throw error;
   }finally{autoRenders.delete(clip.id);}
   trace.mark(candidate,'rendered','committed','render',{clipId:clip.id,warnings:clip.warnings?.length});
   rendered.push(candidate);
   job.clipIds.push(clip.id);
   job.renderEtaSeconds=Math.ceil((Date.now()-job.renderStarted)/1000/job.clipIds.length*(job.highlights-job.clipIds.length));save('job',job);
  }
}
}
// An editor can stay open while a drive disconnects. Check before enqueueing
// and again at execution, even when the previous track probe is still cached.
function sourceIssue(source){
 if(!source)return 'De bron van deze montage ontbreekt. Controleer Mijn clips.';
 try{
  const file=source.file&&fs.statSync(source.file,{throwIfNoEntry:false});
  if(file?.isFile()&&file.size>0)return;
  if(file)return 'Het bronbestand is leeg of ongeldig. Herstel het oorspronkelijke bestand en probeer opnieuw.';
 }catch{
  return 'Het bronbestand is niet bereikbaar. Controleer de schijf en probeer opnieuw.';
 }
 return source.sha256?'Het bronbestand ontbreekt. Ga naar Mijn clips en kies Bron koppelen.':
  'Het bronbestand ontbreekt. Zet het terug op de oorspronkelijke plek of kies Apart importeren in Mijn clips.';
}
function exportClip(clip,source,signal,preview=false,applyClaugh=false){
 const sourceSegments=clip.segments??[{start:clip.start,end:clip.end}];
 const director=require('./lib/dialogue-director');
 const first=!preview&&!applyClaugh&&!clip.dialoguePlan&&!clip.export&&clip.revision===1&&
  (autoRenders.has(clip.id)||clip.recutOf&&clip.storyEdit?.chapter==='call');
 const analysis=first&&clip.analysisJobId&&get(clip.analysisJobId,'job');
 const generate=first&&!analysis?.sensitive&&!analysis?.privacyReview&&director.eligible(clip,source);
 return inspectSourceTracks(source,signal).then(()=>
  withMontage(clip,source,path.join(DATA,'tmp'),signal,async(cut,input)=>{
   let direction,generated;
   if(generate||clip.dialoguePlan){
    try{
     if(generate)generated=await director.prepare(clip,cut,input,DATA,signal);
     direction=await director.resolve(generated?{...clip,dialoguePlan:generated}:clip,DATA,signal);
    }catch(error){
     signal?.throwIfAborted();
     if(!generate||error.code==='CLIPVERSE_STORAGE')throw error;
     if(analysis)event(analysis,'Telefoonmontage','Beeldcontrole niet gelukt. Gewone uitsnede behouden.');
    }
   }
   return encodeClip(cut,input,signal,preview,sourceSegments,null,clip.speed??1,applyClaugh,direction,direction&&generated);
  }));
}
app.post('/api/clips/:id/style-preview',async(req,res)=>{
 const item=get(req.params.id,'clip'),id=req.body?.preset;
 if(!item||item.trashedAt)return res.sendStatus(404);
 if(!Object.hasOwn(presets,id))return res.status(400).json({error:'Onbekende stijl.'});
 const source=get(item.sourceId,'source');
 if(!source)return res.status(404).json({error:'Bron ontbreekt.'});
 const issue=sourceIssue(source);
 if(issue)return res.status(409).json({error:issue});
 const part=item.segments?.[0]??item;
 const start=part.start,end=Math.min(part.end,start+5);
 if(end-start<.5)return res.status(400).json({error:'Kies een clip waarvan het eerste segment minstens een halve seconde duurt.'});
 const controller=new AbortController();
 res.once('close',()=>{if(!res.writableEnded)controller.abort()});
 const sample={titleStyle:item.titleStyle,id:item.id,revision:item.revision,preset:id,...presetSettings(id),start,end,
  peak:Math.max(start,Math.min(end,item.peak??start)),captions:item.captions||[],hook:item.hook||'',outputSize:720};
 await enqueue(async()=>{
  controller.signal.throwIfAborted();
  await inspectSourceTracks(source,controller.signal);
  await encodeClip(sample,source,controller.signal,false,null,file=>new Promise((resolve,reject)=>{
   res.set('Cache-Control','no-store').sendFile(file,err=>err?reject(err):resolve());
  }));
 });
});
async function encodeClip(clip,source,signal,preview,sourceSegments,serveSample,speed=1,applyClaugh=false,direction,generated){
 // Stage a recolor without invalidating the current download or changing the edit.
 const baseRevision=clip.revision;
 if(applyClaugh)clip={...clip,titleTint:'claugh',revision:baseRevision+1};
 disk.check();
 const revision=clip.revision;const begun=Date.now();
 if(clip.outputRatio&&clip.outputRatio!=='9:16')clip={...clip,layout:'fit'};
 const dir=path.join(DATA,'exports');
 // Ignore dormant manual layers before the automatic pass chooses a layout.
 if(clip.frameLayers&&!require('./public/framing').activeLayers(clip))clip={...clip,frameLayers:null};
 const adaptive=!direction&&['speaker','viral','auto'].includes(clip.layout)?await framingFor(source.file,source.media,clip,signal):null;
 const suggestedY=!preview&&autoRenders.has(clip.id)&&adaptive?.soloCaptionY;
 if(suggestedY)clip={...clip,soloCaptionY:suggestedY};
 const firstAuto=!preview&&!applyClaugh&&autoRenders.has(clip.id)&&analysisRecovery.untouched(clip);
 const firstCamera=firstAuto&&adaptive?.layout==='camera';
 let answerFrame=firstAuto&&require('./lib/answer-framing').onSource(adaptive?.answerFrame,sourceSegments,speed,clip);
 const answer=frameLayers=>({frameLayers,layout:'blur',captionBottom:540});
 const suggestedFocus=firstCamera&&adaptive.gameFocus;
 const suggestedFrame=firstCamera&&adaptive.frameLayers;
 if(suggestedFocus)clip={...clip,gameFocus:suggestedFocus};
 if(suggestedFrame)clip={...clip,frameLayers:suggestedFrame};
 let tracking=adaptive?.tracking || (clip.layout==='track'?clip.tracking??await faces.track(source.file,source.media,clip.start,clip.end,signal):null);
 if(clip.sourceComedy&&clip.layout==='track'&&!clip.stageTrack&&tracking&&/\b(?:photo|picture|poster|shirt|jersey)\b/i.test(clip.hook)){
  tracking=await comedySource.includeProp(source,clip,tracking,signal);
 }
 let layout=direction?'blur':adaptive?.layout || clip.layout;
 const stage=await fsp.mkdtemp(path.join(DATA,'tmp','render-'));
 const thumbnail=`${clip.id}-${revision}.jpg`;
 const posterFile=preview||serveSample?undefined:path.join(stage,thumbnail);
 const video=`clip-${clip.id}-${revision}.mp4`;
 const captions=`captions-${clip.id}-${revision}.ass`;
 let result,quality,tracked,trackingStage=false,wideBottom;
 const fixes=[...(adaptive?.warnings||[])];
 const encode=async()=>{
  const shared=adaptive?.shared??(clip.dialogueContrast&&layout==='blur'?clip.shared:undefined);
  wideBottom=firstAuto&&!answerFrame&&!direction&&layout==='blur'&&require('./lib/answer-framing').wideCaptionBottom(clip,source.media,shared);
  result=await media.render(source.file,{...clip,...(answerFrame?answer(adaptive.answerFrame):{}),...(wideBottom?{captionBottom:wideBottom}:{}),layout,tracking,shared,camera:adaptive?.camera??(layout==='camera'?clip.camera:undefined),inset:adaptive?.inset,inputMedia:source.media},stage,undefined,signal,get,direction);
  quality=await checkRender(path.join(stage,video),clip,result.addedAudio?{...source.media,audio:true}:source.media,signal,posterFile);
 };
 try{
  if(!preview&&!applyClaugh&&autoRenders.has(clip.id)){
   const current=get(clip.id,'clip');
   if(current&&analysisRecovery.untouched(current)){
    trackingStage=true;
    tracked=analysisRecovery.track(DATA,current,stage,save);
   }
  }
  try{await encode();}catch(error){
   signal?.throwIfAborted();
   if(error.code==='CLIPVERSE_STORAGE'||!generated&&!answerFrame&&(!adaptive||layout==='blur'))throw error;
   if(answerFrame)answerFrame=undefined;
   if(generated){direction=undefined;generated=undefined;}
   layout='blur';
   fixes.push('Uitsnede opnieuw opgebouwd met volledig bronbeeld.');
   // Preserve the file identity recorded before the first encode.
   if(posterFile){
    const stat=await fsp.lstat(posterFile).catch(e=>{if(e.code!=='ENOENT')throw e});
    if(stat?.isFile()&&stat.nlink===1&&stat.size)await fsp.truncate(posterFile);
   }
   await encode();
  }
  const {info}=quality;
  const expectedDuration=durationOf(clip);
  if(!finishing.matches(info,clip,source.media)||Math.abs(info.duration-expectedDuration)>.3){
   const expectedSize=finishing.dimensions(clip,source.media).join('×');
   throw Error(`Uitvoercontrole mislukt. Verwacht ${expectedSize}, ${expectedDuration.toFixed(2)} s. Ontvangen ${info.width}×${info.height}, ${info.duration.toFixed(2)} s.`);
  }
  if(serveSample)return await serveSample(path.join(stage,video));
  const inspection=await require('./lib/export-inspection').inspect({clip,quality,assFile:path.join(stage,captions),
   sourceSegments,speed,sourceCaptions:get(clip.id,'clip')?.captions,signal});
  const qualityWarnings=[...new Set([...(clip.warnings||[]),...fixes,...result.warnings,...quality.warnings,...inspection.warnings])];
  signal?.throwIfAborted();
  const latest=get(clip.id,'clip');
  if(latest?.trashedAt||latest?.revision!==baseRevision)return false;
  const framing=layout==='track'&&tracking?{points:tracking.points,cuts:tracking.cuts,interval:tracking.interval}:null;
  const meta={artifact:crypto.randomUUID(),revision,encoder:result.encoder,layout,framing,shared:adaptive?.shared??(clip.dialogueContrast&&layout==='blur'?clip.shared:undefined),camera:adaptive?.camera??(layout==='camera'?clip.camera:undefined),inset:adaptive?.inset,sourceSegments,speed,faceCoverage:adaptive?.coverage??tracking?.coverage??null,
   ...(result.dialogueBalance?.length?{dialogueBalance:result.dialogueBalance}:{}),
   sceneChanges:adaptive?.sceneChanges??null,speakerSamples:adaptive?.speakerSamples??null,inspection,warnings:qualityWarnings,needsReview:qualityWarnings.length>0,media:info,seconds:(Date.now()-begun)/1000};
  if(preview){
   const file='preview-'+video;
   fs.renameSync(path.join(stage,video),path.join(dir,file));
   const previous=latest.preview?.file;
   latest.preview={...meta,file};
   save('clip',latest);
   if(previous&&previous!==file)await fsp.rm(path.join(dir,previous),{force:true}).catch(()=>{});
  }else{
   // Commit only one validated revision. Keep a previous export until the replacement is ready.
   const beforeTint=applyClaugh&&{...latest};
   const journalFirstExport=autoRenders.has(clip.id)&&!applyClaugh&&analysisRecovery.untouched(latest);
   if(generated){
    latest.dialoguePlan=generated;
    latest.dialogueOptions={name:generated.badge?.name||''};
   }
   if(suggestedY&&layout==='track')latest.soloCaptionY=suggestedY;
   if(journalFirstExport&&answerFrame)Object.assign(latest,answer(answerFrame));
   if(journalFirstExport&&wideBottom)latest.captionBottom=wideBottom;
   if(journalFirstExport&&layout==='camera'){
    if(suggestedFocus)latest.gameFocus=suggestedFocus;
    if(suggestedFrame)Object.assign(latest,{layout:'camera',frameLayers:suggestedFrame});
   }
   if(applyClaugh)Object.assign(latest,{titleTint:'claugh',revision});
   latest.export={...meta,file:video,thumbnail,titleTint:clip.titleStyle==='vault'?clip.titleTint??'claugh':undefined};
   if(latest.radar||latest.preset==='viral-streamer')latest.checkBeforeUse=!!latest.screenReaction||!!latest.narrative?.episode||!!latest.narrative?.narrated||!!latest.narrative?.sequence||latest.sensitive||(!latest.hook&&latest.hookEnabled!==false)||latest.uncertainCamera||latest.uncertainSpeech||radar.review(meta);
   if(journalFirstExport){
    save('clip',analysisRecovery.journal({...latest,export:null},stage,latest.export,latest.checkBeforeUse));
    if(!fs.lstatSync(dir).isDirectory()||[captions,thumbnail,video].some(name=>fs.existsSync(path.join(dir,name))))
     throw Error('Uitvoer bestaat al. De montage en bestanden zijn bewaard.');
   }
   for(const file of [captions,thumbnail,video])fs.renameSync(path.join(stage,file),path.join(dir,file));
   delete latest.analysisPending;
   if(applyClaugh){
    if(!versions.commit(beforeTint,latest,{reason:'regenerate'}))return false;
   }else save('clip',latest);
   try{
    await require('./lib/delivery').complete({DATA,get,save,desktopRoot},latest,source);
   }catch(error){
    console.warn('Exportlocatie niet bevestigd',error.code);
    const saved=get(latest.id,'clip');
    if(saved?.export?.file===video&&!saved.trashedAt&&saved.revision===revision&&!saved.export.delivery){
     saved.export.warnings.push('De exportlocatie kon niet worden bevestigd. Controleer Bestandslocatie in Mijn clips.');
     save('clip',saved);
    }
   }
  }
  return {revision,artifact:meta.artifact};
 }finally{
  const saved=get(clip.id,'clip');
  if(tracked)analysisRecovery.cleanup(DATA,saved,save,saved?.export?undefined:tracked);
  else if(!trackingStage&&saved?.analysisPending?.stage!==path.basename(stage))await clearWork(path.join(DATA,'tmp'),stage);
 }
}
app.get('/api/hardware',async(req,res)=>res.json(await require('./lib/hardware').usage()));
app.post('/api/mine/visibility',(req,res)=>{
 const {id,hidden}=req.body||{};
 if(typeof id!=='string'||typeof hidden!=='boolean')return res.sendStatus(400);
 for(const kind of ['source','discovery-link']){
  const row=get(id,kind);
  if(row){save('mine-visibility',{id:'mine:'+id,hidden});return res.json({hidden})}
 }
 res.sendStatus(404);
});
app.get('/api/jobs/:id/selection',(req,res)=>{
 const job=get(req.params.id,'job');
 if(!job)return res.status(404).json({error:'Deze taak bestaat niet meer.'});
 res.set('Cache-Control','no-store').json(job.selectionTrace??{version:1,events:[],counts:{},stages:{},compacted:0});
});
app.get('/api/jobs/:id/history',(req,res)=>{
 const job=get(req.params.id,'job');
 if(!job)return res.status(404).json({error:'Deze taak bestaat niet meer.'});
 res.set('Cache-Control','no-store').json({events:job.events||[]});
});
const recordingCoverage=require('./lib/live-recovery').coverageIndex(all);
app.get('/api/state',(req,res)=>{
 const status=require('./lib/queue-state');
 const compact=req.get('X-CV-Layout')==='compact';
 if(status.conditional(req,res,{db,queue,monitors,liveAudience,radarState,storageEpoch:disk.epoch,readEpoch:positions.generation})){
  return res.json({unchanged:true,network:resources.network?.snapshot()});
 }
 const index=compact?require('./lib/state-index').create(db):null;
 index?.refresh();
 const records=index?index.list:all;
 const storage=compact?disk.overview():disk.snapshot(true);
 const jobs=records('job').sort(newest);
 positions.attach(jobs);
 status.annotate(jobs,queue,ordering,nextTask.preview(queue,ordering,activeAnalysis),id=>{
  const file=get(id,'source')?.file;
  return Boolean(file&&fs.existsSync(file));
 });
 const clips=records('clip').sort(newest);
 const {canTightenCall}=require('./lib/call-polish');
 const scenes=require('./lib/scene-framing');
 for(const clip of clips){
  if(clip.export?.file)clip.exportMissing=!fs.existsSync(path.join(DATA,'exports',clip.export.file));
  if(clip.storyEdit?.visual==='call')clip.canTightenCall=canTightenCall(clip);
  if(scenes.supports(clip.storyEdit?.kind)&&!clip.storyEdit.visual&&clip.export?.revision===clip.revision&&!clip.exportMissing)
   clip.canFrameScene=scenes.eligible(clip,get(clip.sourceId,'source'));
 }
 const monitorJobs=Map.groupBy(jobs,job=>job.monitorId);
 const monitorClips=Map.groupBy(clips.filter(clip=>clip.export&&!clip.trashedAt),clip=>clip.monitorId);
 const monitorRows=records('monitor').sort(newest);
 const connectionGaps=recordingCoverage(monitorRows);
 const monitorState=monitorRows.map(monitor=>{
  const now=Date.now(), active=monitors.has(monitor.id);
  const audience=liveAudience.get(monitor.id);
  const associated=monitorJobs.get(monitor.id)||[];
  const processing=associated.find(job=>['queued','running'].includes(job.status));
  return {...monitor,active,elapsedSeconds:Math.max(0,((active?now:monitor.finishedAt??now)-(monitor.startedAt??now))/1000),
   connectionGaps:connectionGaps(monitor.id),
   chatEventsAt:active&&audience?.captureId===monitor.captureId?audience?.eventsAt:undefined,
   uptimeSeconds:monitor.status==='live'&&monitor.streamStartedAt?Math.max(0,(now-monitor.streamStartedAt)/1000):null,
   processing:processing?.stage,highlights:associated.reduce((sum,job)=>sum+(job.highlights||0),0),
   clips:monitorClips.get(monitor.id)?.length||0};
 });
 const removed=new Set(records('mine-visibility').filter(row=>row.hidden).map(row=>row.id.slice(5)));
 const sources=(compact?index.list('source'):all('source').map(({file,transcript,signals,...info})=>({file,info})))
  .filter(row=>!row.info.temporary).sort((a,b)=>newest(a.info,b.info))
  .map(({file,info})=>({...info,mineHidden:removed.has(info.id),missing:!file||!fs.existsSync(file),
   ...(sourceQuality.resolution(info.media)?{fullHD:sourceQuality.fullHD(info.media)}:{})}));
 const savedLinks=records('discovery-link').sort((a,b)=>b.updated.localeCompare(a.updated)).map(r=>({...r.item,mineId:r.id,mineHidden:removed.has(r.id),savedAt:r.updated}));
 const downloads=records('download').sort(newest).slice(0,50);
 index?.finish();
 res.json({radar:radarState,savedLinks,sources,jobs,clips:clips.filter(c=>!c.trashedAt),trash:clips.filter(c=>c.trashedAt),
  monitors:monitorState,downloads,hardware:{cpu:os.cpus()[0].model,threads:os.availableParallelism(),ramGB:os.totalmem()/2**30,freeGB:os.freemem()/2**30},
  storage,settings,network:resources.network.snapshot(),storageBytes:storage.usedBytes,capabilities:{live:ingest.hasTool(),urls:ingest.hasTool(),asr:true,faces:faces.available()}});
});
app.put('/api/settings',(req,res)=>{
 const {runtime,saved}=resources.updateSettings(get(settingsId,'settings')?.values,req.body);
 save('settings',{id:settingsId,values:saved});settings=runtime;restoreWatchlist();
 res.json(settings);
});
app.post('/api/reference',upload.single('video'),async(req,res)=>{
 if(!req.file)throw Error('Kies een referentievideo.');
 const controller=new AbortController();
 res.on('close',()=>controller.abort());
 try{
  res.json(await enqueue(()=>require('./lib/reference').measure(req.file.path,controller.signal)));
 }finally{await fsp.rm(req.file.path,{force:true});}
});
const radar=require('./lib/radar');
let scanning=false,scanController;
const radarState={results:[],active:false};
require('./lib/archive-service').register(app,{get,save,all,DATA,ingest,radar,disk,schedule,analyze,optionsFor,newJob,controllers,
 storyPasses:()=>db.prepare(`SELECT body FROM records WHERE kind='job' AND (instr(body,'"extraStories"')>0 OR instr(body,'"callback"')>0)`).all().map(row=>JSON.parse(row.body)),
 sourceThumbnail,radarState,network:resources.network,enqueue,localLines,
 begin(){scanning=true;scanController=new AbortController();return scanController.signal},
 stop(){scanController?.abort()},
 finish(){scanning=false;scanController=null}
});
require('./lib/goals').register(app,{all,save,DATA});
require('./lib/learning').register(app,{all,get,save,db,DATA});
app.post('/api/radar/feedback',(req,res)=>{
 const c=get(req.body?.id,'clip');
 const {views,completion,comments}=req.body||{};
 if(!c?.radar||![views,comments].every(v=>Number.isSafeInteger(v)&&v>=0&&v<1e10)||!Number.isFinite(completion)||completion<0||completion>100)
  return res.status(400).json({error:'Controleer de cijfers.'});
 c.results={views,completion,comments};
 save('clip',c);
 res.json({ok:true});
});
app.post('/api/sources',upload.single('video'),async(req,res,next)=>{
 let committed=false;
 try{
  if(!req.file)return res.status(400).json({error:'Videobestand ontbreekt.'});
  const source={id:crypto.randomUUID(),file:req.file.path,name:req.file.originalname,platform:'Lokaal',created:new Date().toISOString()};
  if(req.body.authorized==='yes')source.authorization='user-confirmed';
  if(req.body.recording==='tab'){
   if(!source.authorization)throw Error('Bevestig dat je dit tabblad mag opnemen.');
   // Browser WebM streams usually have no duration or seek index. Copy
   // packets once without re-encoding before hashing the permanent file.
   disk.check(req.file.size);
   const indexed=source.file+'.webm';
   try{
    await media.run(['-n','-i',source.file,'-map','0:V:0','-map','0:a:0','-c','copy','-fflags','+bitexact','-f','webm',indexed]);
    await fsp.rename(indexed,source.file);
   }finally{await fsp.rm(indexed,{force:true});}
  }
  if(req.body.origin){
   if(!source.authorization)throw Error('Bevestig dat je dit bestand mag opslaan en bewerken.');
   const ref=require('./lib/discovery').identity(req.body.origin);
   source.attributionUrl=ref.url;
   source.originPlatform=ref.platform;
   source.creator=get(ref.platform+':'+ref.id,'discovery-link')?.item.creator;
  }
  const hash=crypto.createHash('sha256');for await(const chunk of fs.createReadStream(source.file))hash.update(chunk);source.sha256=hash.digest('hex');
  if(req.body.replace){
   const previous=get(req.body.replace,'source');
   if(!previous||previous.temporary||previous.file&&fs.existsSync(previous.file))throw Error('Alleen een ontbrekende bron kan opnieuw worden gekoppeld.');
   if(!previous.sha256||previous.sha256!==source.sha256)throw Error('Kies het oorspronkelijke, identieke bestand. Importeer een andere versie apart om je montage te behouden.');
   save('source',{...previous,file:source.file,authorization:source.authorization??previous.authorization});
   committed=true;
   return res.json({id:previous.id});
  }
  const reuse=req.body.reuse==='yes';
  const key=reuse?JSON.stringify([source.sha256,source.attributionUrl]):source.id;
  const saved=await uploads.join(key,null,async()=>{
   const same=reuse&&all('source').find(s=>s.sha256===source.sha256&&
    s.attributionUrl===source.attributionUrl&&!s.temporary&&!s.trashedAt&&s.file&&fs.existsSync(s.file));
   if(same)return same.id;
   source.media=await media.probe(source.file);
   // Explicit whole-file imports from a connected editor may be reused by
   // canonical YouTube ID. Ordinary attributed excerpts must never qualify.
   if(req.body.completeYouTube==='yes'){
    const ref=ingest.recognize(source.attributionUrl);
    if(ref.platform!=='YouTube'||ref.kind!=='video'||req.body.recording||!source.media.audio||
       !(Number(req.body.expectedSeconds)>0)||Math.abs(source.media.duration-Number(req.body.expectedSeconds))>2)
     throw Error('De complete YouTube-bron kon niet worden bevestigd.');
    source.originalUrl=ref.url;source.platform=ref.platform;source.importMethod='linked-file';
   }
   await sourceThumbnail(source);
   save('source',source);
   committed=true;
   return source.id;
  });
  if(saved!==source.id){
   await fsp.unlink(source.file);
   const same=get(saved,'source');
   if(!same)throw Error('De bron is verplaatst. Importeer het bestand opnieuw.');
   if(source.authorization&&!same.authorization)save('source',{...same,authorization:source.authorization});
   return res.json({id:same.id});
  }
  res.status(201).json({id:source.id});
 }catch(e){if(req.file&&!committed)await fsp.unlink(req.file.path).catch(()=>{});next(e);}
});
const refreshTrends=require('./lib/viral-feed').register(app,DATA,{getTwitch:twitchAccess?.get,store:{
 load:()=>get('viral-feed-cache','viral-feed')?.snapshot,
 save:snapshot=>save('viral-feed',{id:'viral-feed-cache',snapshot})
}});
app.post('/api/sources/:id/draft',(req,res)=>{
 const s=get(req.params.id,'source');
 if(!s||s.temporary||!fs.existsSync(s.file))return res.status(404).json({error:'Bronbestand ontbreekt. Importeer de video opnieuw.'});
 const found=all('clip',s.id).filter(c=>c.directDraft&&!c.trashedAt).sort(newest)[0];
 if(found&&!req.body?.newVersion)return res.json({id:found.id});
 const start=req.body?.start??0,end=req.body?.end??s.media.duration;
 if(!Number.isFinite(start)||start<0||end>s.media.duration||end-start>180||end-start<1)
  return res.status(400).json({error:'Kies een bereik van 1 tot 180 seconden binnen de bron.'});
 if(!Number.isFinite(end)||end<1)return res.status(400).json({error:'Video is te kort voor de editor.'});
 res.status(201).json({id:createDraft(s,start,end,req.body?.fromReview).id});
});
function applyScreenLayout(clip,media,frames){
 Object.assign(clip,{titleMode:'off',hookEnabled:false,hook:'',checkBeforeUse:true});
 Object.assign(clip,require('./lib/screen-reaction-layout').layout(clip,media,frames));
 clip.warnings.push('Controleer de reactie, het getoonde scherm en het geluid voordat je deelt.');
}
function createDraft(s,start,end,fromReview,peak,suggestion,exposure,screenReaction){
 const clip={id:crypto.randomUUID(),sourceId:s.id,created:new Date().toISOString(),directDraft:true,...presetSettings('viral-streamer'),titleY:330,titleMode:'auto',hookEnabled:false,revision:1,start,end,
  title:s.name||'Nieuwe montage',captions:[],warnings:[],review:'pending',hook:'',score:null,explanation:'Handmatig geïmporteerd',export:null,
  preset:'context',layout:s.media.width/s.media.height<.61?'fit':'blur',safeZone:'tiktok',color:'FFFFFF',outputRatio:'9:16'};
 if(s.liveWindow&&fromReview){
  const {captureId,monitorId,start:base}=s.liveWindow;
  Object.assign(clip,presetSettings('viral-streamer'),require('./lib/short-captions').claughCaptions,
   {captureId,monitorId,liveStart:base+start,liveEnd:base+end,peak},
   {creator:s.creator,inputMedia:s.media,layout:'blur',captions:(s.transcript||[]).filter(l=>l.start>=start&&l.end<=end),
    explanation:'Uit Live-momenten',hookEnabled:false});
  if(suggestion){
   const {segments,captions,reason}=suggestion;
   Object.assign(clip,{segments,captions,explanation:reason,checkBeforeUse:true,
    warnings:[reason],review:'pending',titleMode:'off',hookEnabled:false});
  }
  if(exposure)clip.privacyReview=exposure;
  else if(screenReaction&&!suggestion){
   clip.screenReaction=screenReaction;
   applyScreenLayout(clip,s.media);
  }
 }
 privacy.markPrivacy(clip,s.transcript);
 save('clip',clip);return clip;
}
const proxies=new Map(),trackProbes=new Map();
const sourceRetention=require('./lib/source-retention').create({
 db,DATA,get,save,disk,readLines:localLines,
 busy:source=>proxies.has(source.id)||trackProbes.has(source.file)||restart.stopping()||
  [...activeAnalysis.values()].some(j=>j.sourceId===source.id)
});
// Pre-upgrade files may have embedded artwork or alternate tracks. Refresh on
// first use. A cancelled client must not cancel inspection for another viewer.
async function inspectSourceTracks(source,signal){
 signal?.throwIfAborted();
 const issue=sourceIssue(source);
 if(issue)throw Error(issue);
 if(source.media?.streams?.version===media.streamVersion)return;
 const {file,id}=source;
 const known=id&&get(id,'source');
 if(known?.file===file&&known?.media?.streams?.version===media.streamVersion){
  source.media=known.media;return;
 }
 let pending=trackProbes.get(file);
 if(!pending){
  pending=media.probe(file,AbortSignal.timeout(60000)).finally(()=>trackProbes.delete(file));
  trackProbes.set(file,pending);
 }
 const info=await pending;
 signal?.throwIfAborted();
 source.media={...source.media,...info};
 const fresh=id&&get(id,'source');
 if(fresh?.file===file&&fresh?.media?.streams?.version!==media.streamVersion)save('source',{...fresh,media:{...fresh.media,...info}});
}
const browserFile=id=>path.join(DATA,'tmp','browser-tracks'+media.streamVersion+'-'+id+'.mp4');
app.post('/api/sources/:id/browser-copy',async(req,res)=>{
 const s=get(req.params.id,'source');
 if(!s||s.temporary||!fs.existsSync(s.file))return res.status(404).json({error:'Het originele videobestand ontbreekt.'});
 await inspectSourceTracks(s);
 const {duration,startTime,width,height,sar,fps,streams,audio,format,needsProxy}=s.media;
 const info={duration,startTime,width,height,sar,fps,streams,audio,format,needsProxy};
 if(req.body?.onlyIfNeeded===true&&!needsProxy)return res.json({url:'/api/sources/'+s.id+'/video',original:true,media:info});
 const out=browserFile(s.id),fallback=req.body?.forceTranscode===true&&needsProxy&&s.media.canRemux;
 if(!proxies.has(s.id)&&(fallback||!fs.existsSync(out))){
  const tmp=out+'.pending.mp4';
  const work=enqueue(()=>media.browserCopy(s.file,tmp,s.media,AbortSignal.timeout(Math.min(7200000,240000+duration*1000)),fallback),s.id,'preview')
   .then(async method=>{await fsp.rename(tmp,out);sourceRetention.trackProxy(s,out);return method}).finally(()=>{proxies.delete(s.id);return fsp.rm(tmp,{force:true})});
  proxies.set(s.id,work);
 }
 const method=await proxies.get(s.id);
 res.json({url:'/api/sources/'+s.id+'/video?browser=1'+(fallback?'&compat=1':''),multiAudio:streams?.audioCount>1,
  media:info,canRetry:!!(needsProxy&&s.media.canRemux&&!fallback&&method!=='transcode')});
});
app.post('/api/comedy-batch',(req,res)=>{
 const jobs=all('job'),active=jobs.filter(j=>['running','queued'].includes(j.status));
 if(active.some(j=>j.comedyBatch))return res.status(409).json({error:'De humorselectie loopt al. Bekijk de wachtrij.'});
 const count=s=>jobs.filter(j=>j.comedyBatch&&j.sourceId===s.id).length;
 const cached=s=>fs.existsSync(path.join(captionCache,ingest.captionKey(s.url)+'.en.json3'));
 const candidates=all('source').filter(s=>s.platform==='YouTube'&&s.creator&&s.media?.audio&&s.media.duration>=180&&!s.trashedAt&&!s.temporary&&!s.liveWindow&&
  !/league of legends/i.test(s.name)&&!/^nl/i.test(s.language)&&ingest.captionKey(s.url)&&fs.existsSync(s.file)&&!active.some(j=>j.sourceId===s.id));
 const existing=all('clip');
 const ranking=five.context();
 const rows=candidates.map(source=>{
  const index=readIndex(source);
  const picks=index&&comedyPicks(source,index.events,index.hits,existing,true,ranking);
  return {source,picks,rank:picks?(picks[0]?.score||0):60};
 });
 rows.sort((a,b)=>b.rank-a.rank||count(a.source)-count(b.source)||Number(cached(b.source))-Number(cached(a.source))||String(b.source.created).localeCompare(String(a.source.created)));
 const roundId=crypto.randomUUID(),ids=[];
 const plan=require('./lib/comedy-round').planRound(rows);
 for(const {source,picks} of plan){
  const options=optionsFor({preset:'viral-streamer',storyMix:true,selection:'all',range:'story',language:'en',threshold:58});
  const job=newJob({sourceId:source.id,type:'analyze',options,comedyBatch:true,roundId});
  schedule(job,signal=>analyze(job,source,options,signal),false);
  ids.push(job.id);
 }
 if(!ids.length)return res.status(400).json({error:'Geen nieuwe momenten gevonden. Voeg een Engelstalige YouTube-video van minstens 3 minuten toe.'});
 res.status(202).json({ids,roundId});
});
app.post('/api/sources/:id/archive-stories',(req,res)=>{
 const source=get(req.params.id,'source');
 if(!source?.radar||source.trashedAt)return res.sendStatus(404);
 res.json({jobs:archiveMontage.queue(source.id).map(j=>j.id)});
});
app.post('/api/sources/:id/analyze',(req,res)=>{
 const source=get(req.params.id,'source');if(!source)return res.sendStatus(404);
 const jobs=all('job');
 if(jobs.some(j=>j.sourceId===source.id&&['running','queued'].includes(j.status)))return res.status(409).json({error:'Analyse loopt al.'});
 if(Object.hasOwn(req.body||{},'originalVod')){
  const options=optionsFor({preset:'viral-streamer',selection:'auto',range:'story',storyMix:true,language:'en',asr:true,platform:'tiktok',threshold:25});
  let originalVod,parent;
  try{originalVod=originals.request(req.body.originalVod,source,options);}
  catch(error){return res.status(422).json({error:error.message});}
  try{({parent}=savedStories(source));}catch{/* No complete local transcript. Run the entire source. */}
  const job=newJob({type:'analyze',sourceId:source.id,originalVod,options,
   ...(parent?{extraStories:parent.id,analysisSource:parent.analysisSource}:{})});
  schedule(job,signal=>analyze(job,source,options,signal),false);
  return res.status(202).json(job);
 }
 if(req.body?.extraStories===true){
  let parent,options,originalVod;
  try{
   ({parent}=savedStories(source));
   options=optionsFor(parent.options);
   // The reference is still a search copy on a later pass. A broken
   // association must not silently turn it into the render source.
   originalVod=savedOriginal(source,parent,options,jobs);
  }
  catch(error){return res.status(422).json({error:error.message});}
  const job=newJob({type:'analyze',sourceId:source.id,extraStories:parent.id,
   analysisSource:parent.analysisSource,options,...(originalVod?{originalVod}:{})});
  schedule(job,signal=>analyze(job,source,options,signal),false);
  return res.status(202).json(job);
 }
 if(req.body?.signals){
  try{source.signals={...intelligence.signals(req.body.signals),breaks:breaks.markers(req.body.signals.breaks)};}
  catch(error){return res.status(400).json({error:error.message});}
 }
 const job=newJob({sourceId:source.id,type:'analyze',options:optionsFor(req.body)});
 schedule(job,signal=>analyze(job,source,optionsFor(job.options),signal),false);
 res.status(202).json(job);
});

function schedule(job,work,queued=true){
 const controller=new AbortController();
 controllers.set(job.id,controller);
 const run=async()=>{
  try{
   if(controller.signal.aborted)return;
   await work(controller.signal);
   if(!queued&&job.status==='done'&&(job.archiveVersion||job.extraStories)&&!controller.signal.aborted){
    // This is a separate, optional local montage. It never invalidates
    // finished archive coverage or retries a failed network import.
    try{callbacks.onComplete(get(job.sourceId,'source'))}
    catch{console.warn('Controle op terugkerende momenten overgeslagen. De vensters blijven bewaard.')}
    try{archiveMontage.queue(job.sourceId)}
    catch{console.warn('Controle op gekoppelde uitzendingen overgeslagen. De vensters blijven bewaard.')}
   }
   // Automatic analysis jobs enqueue their own work. Do not recurse into
   // the queue from a worker, or turn a storage failure into a failed export.
   if(!queued&&job.status==='done'&&['url','analyze'].includes(job.type)&&!job.prepareOnly&&!job.extraStories&&
      job.sourceId&&get('retain-download:'+job.sourceId,'retention-download')){
    try{await enqueue(()=>sourceRetention.finish(job,controller.signal),job.id,'storage')}
    catch{console.warn('Opslagcontrole onderbroken. De gemaakte clips blijven beschikbaar.')}
   }
  }catch(error){finishError(job,error,controller.signal);}
  finally{controllers.delete(job.id);}
 };
 if(queued)void enqueue(run,job.id,job.type,job.interactive===true);else void run();
}
async function sourceThumbnail(source){
 if(source.thumbnail)return;
 const name=source.id+'.jpg';
 try{
  await media.run(['-y','-ss',String(Math.min(3,source.media.duration*.25)),'-i',source.file,'-frames:v','1','-vf','scale=320:-2',path.join(DATA,'exports',name)]);
  source.localThumbnail=name;
 }catch{}
}
function cachedVideo(match){
 if(!['video','vod','clip'].includes(match.kind))return;
 const eligible=s=>{
  if(!s.originalUrl||s.retained||s.watermarkParent||s.temporary||s.trashedAt||s.liveWindow||s.radar||s.archive||!s.file||!fs.existsSync(s.file))return false;
  try{return ingest.videoKey(ingest.recognize(s.originalUrl))===ingest.videoKey(match)}catch{return false}
 };
 const sources=all('source');
 return sourceQuality.mayRefresh(match)?sourceQuality.bestLocal(sources.filter(eligible)):sources.find(eligible);
}
function urlJob(body,source){
 const match=ingest.recognize(body.url);
 const signals=body.signals?{...intelligence.signals(body.signals),breaks:breaks.markers(body.signals.breaks)}:undefined;
 if(!source){
  const identity=acquisitions.requestKey(match,{authorized:body.authorized,prepareOnly:body.prepareOnly},optionsFor(body),signals,ingest.videoKey);
  const existing=all('job').find(j=>{
   if(j.type!=='url'||!['running','queued'].includes(j.status)||controllers.get(j.id)?.signal.aborted)return false;
   try{return acquisitions.requestKey(ingest.recognize(j.url),j,optionsFor(j.options),j.signals,ingest.videoKey)===identity}
   catch{return false}
  });
  if(existing)return existing;
 }
 const job=newJob({type:'url',authorization:body.authorized===true?'user-confirmed':undefined,prepareOnly:body.prepareOnly===true,sourceId:source?.id,url:match.url,name:match.platform,options:optionsFor(body),progress:null,signals});
 event(job,'Link herkend',match.platform+' · '+match.kind);
 startUrlJob(job,source);
 return job;
}
function afterImport(job,source,signal){
 if(!job.prepareOnly)return analyze(job,source,optionsFor(job.options),signal);
 signal.throwIfAborted();
 job.status='done';event(job,'Bron gereed','Controleer de video en kies de stijl.',100);
}
function startUrlJob(job,source,refresh=false){
 schedule(job,async signal=>{
  job.status='running';job.started=new Date().toISOString();
  delete job.error;delete job.errorCode;delete job.downloadProgress;delete job.transfer;
  delete job.qualityLabel;delete job.qualityIssue;
  save('job',job);
  if(source)return afterImport(job,source,signal);
  event(job,'Video-informatie','Bronmetadata opvragen.');
  const link=await ingest.resolveLink(job.url,signal);
  const shared=await transfers.join(ingest.videoKey(link),signal,(sharedSignal,send)=>acquireSource(link,sharedSignal,send,refresh),update=>{
   if(update.name)job.name=update.name;
   if(update.transfer||update.stage!==job.stage){
    if(Number.isFinite(update.progress))job.downloadProgress=update.progress;
    else delete job.downloadProgress;
    if(update.transfer)job.transfer=update.transfer;
    else delete job.transfer;
   }
   if(update.stage&&job.stage!==update.stage)event(job,update.stage,update.detail);
   else if(update.transfer){
    job.updated=new Date(update.transfer.at).toISOString();
    save('job',job);
   }
  });
  signal.throwIfAborted();
  const item=get(shared.id,'source');
  if(!item||!fs.existsSync(item.file))throw Error('De opgehaalde bron is niet meer beschikbaar.');
  if(job.authorization&&!item.authorization){item.authorization=job.authorization;save('source',item)}
  job.sourceId=item.id;job.name=item.name;
  delete job.downloadProgress;delete job.transfer;
  const quality=sourceQuality.label(item.media);
  if(shared.issue)job.qualityIssue=shared.issue;
  event(job,'Video beschikbaar',(shared.reused?'Lokale bron hergebruikt':'Video opgehaald')+' · '+quality+'. '+(shared.issue||sourceQuality.warning(item)));
  if(shared.issue&&!job.prepareOnly){
   job.qualityLabel=quality;
   throw Object.assign(Error(shared.issue),{code:'SOURCE_QUALITY'});
  }
  await afterImport(job,item,signal);
 },false);
}
async function canImportWithVidiq(link,error){
 return !!vidiq&&link.platform==='YouTube'&&link.kind==='video'&&
  importError(error).code==='YOUTUBE_VERIFICATION'&&await vidiq.connected().catch(()=>false);
}
async function inspectImport(link,signal,refresh=false){
 try{return await inspectVideo(link.url,signal,refresh)}
 catch(error){
  if(signal.aborted||!await canImportWithVidiq(link,error))throw error;
  return {viaVidiq:true,meta:{...link,originalUrl:link.url,liveStatus:'video',
   title:'YouTube · '+new URL(link.url).searchParams.get('v')+' · via vidIQ'}};
 }
}
async function acquireSource(link,signal,send,refresh){
  const reuse=cachedVideo(link);
  if(reuse&&!sourceQuality.mayRefresh(link))return {id:reuse.id,reused:true};
  let expected;
  const local=item=>({id:item.id,reused:true,issue:sourceQuality.issue(link.platform,item.media,expected)});
  const dir=path.join(DATA,'tmp','import-'+crypto.randomUUID());
  await fsp.mkdir(dir,{recursive:true});
  let file,id;
  try{
   if(reuse)send({stage:'Bronkwaliteit',detail:'Controleren of '+link.platform+' een scherpere versie aanbiedt.'});
   const inspected=await inspectImport(link,signal,refresh);
   const {raw,viaVidiq}=inspected,meta={...inspected.meta};
   if(raw?.is_ad===true||raw?.is_advertisement===true||raw?.has_drm)
    throw Error('Deze bron is gemarkeerd als advertentie of beveiligde media. Open de originele post.');
   send({name:meta.title,stage:'Video-informatie opgehaald',detail:meta.title});
   if(['live','offline','upcoming','processing'].includes(meta.liveStatus))throw Error('Kies Live volgen voor een uitzending of wacht tot de opname beschikbaar is.');
   if(sourceQuality.mayRefresh(link))expected=sourceQuality.target(raw,link.platform);
   const cached=meta.originalUrl&&cachedVideo(ingest.recognize(meta.originalUrl));
   // A provider with one unlabelled rendition can change the file behind
   // the URL. Only a deliberate quality retry should re-fetch that file.
   const recheck=cached&&refresh&&!expected&&!sourceQuality.fullHD(cached.media);
   if(cached&&!recheck&&(!expected||sourceQuality.compare(expected,cached.media)<=0)){
    if(raw){cached.providerBreaks=breaks.providerBreaks(raw);save("source",cached);}
    return local(cached);
   }
   if(meta.platform==='TikTok'&&!ingest.tiktokDownloadAvailable(raw))throw Error('TikTok-downloadvariant ontbreekt. Gebruik de bronlink of upload een lokaal bestand waarvoor je toestemming hebt.');
   let acquired,usingCloud=viaVidiq;
   while(!acquired){
    signal.throwIfAborted();
    try{
     disk.check();
     // New consumers receive only the last message. A zero-percent tick (also
     // sent when switching from video to sound) must keep the stage intact.
     const downloading={name:meta.title,stage:'Video ophalen',detail:expected?'Hoogste bronkwaliteit ophalen · '+sourceQuality.label(expected):'Video wordt lokaal opgeslagen.'};
     send(downloading);
     const advance=transferClock();
     const report=(progress,sample)=>{
      const step=advance(progress,sample);
      if(step)send({...downloading,...step});
     };
     if(!usingCloud){
      try{acquired=await ingest.download(meta,dir,signal,report,disk.check)}
      catch(error){
       if(signal.aborted||reuse||!await canImportWithVidiq(link,error))throw error;
       usingCloud=true;
      }
     }
     if(!acquired){
      send({stage:'Import via vidIQ',detail:'YouTube beperkt de directe verbinding. De volledige video wordt opgevraagd.'});
      acquired=await cloudImport(link,dir,signal,disk.check,report);
      meta.importMethod='vidiq';
     }
    }catch(error){
     if(error.code!=='CLIPVERSE_STORAGE'||usingCloud)throw error;
     send({stage:'Opslagpauze',detail:error.message});
     await delay(2000,undefined,{signal});
    }
   }
   signal.throwIfAborted();
   const info=await media.verifyDownload(acquired,signal);
   if(expected?.acodec&&!info.audio)throw Error('Het gedownloade bestand mist de verwachte audio. Probeer opnieuw of koppel je eigen bestand.');
   if(meta.importMethod==='vidiq'){
    if(!info.audio)throw Error('De versie van vidIQ bevat geen geluid.');
    Object.assign(meta,{duration:meta.duration||info.duration,width:info.width,height:info.height});
   }
   if(meta.duration>0 && Math.abs(info.duration-meta.duration)>Math.max(3,meta.duration*.05))
    throw Error('De videoduur wijkt af van het origineel. Controleer de bron of kies een eigen bestand.');
   signal.throwIfAborted();
   id=crypto.randomUUID();file=path.join(DATA,'uploads',id+path.extname(acquired));
   await fsp.rename(acquired,file);
   signal.throwIfAborted();
   const duplicate=cachedVideo(link);
   if(duplicate&&(!sourceQuality.mayRefresh(link)||!info.audio||sourceQuality.compare(info,duplicate.media)<=0))
    return local(duplicate);
   const item={...meta,providerBreaks:breaks.providerBreaks(raw),id,file,name:meta.title,created:new Date().toISOString(),media:info};
   await sourceThumbnail(item);signal.throwIfAborted();
   sourceRetention.track(item);
   save('source',item);return {id,issue:sourceQuality.issue(link.platform,info,expected)};
  }catch(error){
   if(reuse&&!signal.aborted&&error.code!=='CLIPVERSE_STORAGE'&&cachedVideo(link)?.id===reuse.id)
    return local(reuse);
   throw link?.platform==='YouTube' && !signal.aborted ? importError(error) : error;
  }finally{
   try {
    if(file&&!get(id,'source'))await fsp.rm(file,{force:true});
   }finally{
    await clearWork(path.join(DATA,'tmp'),dir);
   }
  }
}

app.post('/api/urls/recognize',(req,res)=>res.json(ingest.recognize(req.body.url)));
app.post('/api/urls/inspect',async(req,res)=>{
 const abort=new AbortController();
 res.once('close',()=>abort.abort());
 const link=ingest.recognize(req.body.url);
 if(link.platform==='YouTube'&&link.kind==='video'){
  const local=cachedVideo(link);
  if(local)return res.json({...link,title:local.name,duration:local.media?.duration,liveStatus:'video'});
 }
 const {meta}=await inspectImport(link,abort.signal);res.json(meta);
});
app.post('/api/urls/generate',async(req,res)=>{
 const match=ingest.recognize(req.body.url);
 if(match.kind==='shortlink'){
  // Different short links to a post must share a single pending analysis.
  const final=await ingest.resolveLink(match.url,AbortSignal.timeout(12000));
  return res.status(202).json(urlJob({...req.body,url:final.url}));
 }
 res.status(202).json(urlJob(req.body));
});
app.post('/api/discovery/import',async(req,res)=>{
 if(req.body.authorized!==true)throw Error('Bevestig dat je deze post mag importeren.');
 const match=await ingest.resolveLink(req.body.url,AbortSignal.timeout(12000));
 require('./lib/discovery').identity(match.url);
 res.status(202).json(urlJob({url:match.url,authorized:true,prepareOnly:true}));
});
app.post('/api/jobs/:id/cancel',(req,res)=>{
 const job=get(req.params.id,'job'),controller=controllers.get(req.params.id);
 if(!job || !controller)return res.sendStatus(404);
 controller.abort();
 if(ordering.delete(job.id)){
  db.prepare("DELETE FROM records WHERE kind='ordering' AND id=?").run('order-'+job.id);void drain();
 }
 if(job.status==='queued')finishError(job,Error('Taak gestopt.'),controller.signal);
 res.json({id:job.id});
});
app.post('/api/jobs/:id/retry',(req,res)=>{
 const job=get(req.params.id,'job'),source=job&&get(job.sourceId,'source');
 if(!job||!['cancelled','failed'].includes(job.status))return res.sendStatus(404);
 if(controllers.has(job.id))return res.status(409).json({error:'De vorige poging wordt nog afgesloten.'});
 if(all('job').some(item=>item.id!==job.id && (source?item.sourceId===source.id:job.url&&item.url===job.url) && ['running','queued'].includes(item.status)))return res.status(409).json({error:'Analyse loopt al.'});
 if(job.type==='url'&&job.errorCode==='SOURCE_QUALITY'){
  if(req.body?.useAvailable===true&&source&&!source.trashedAt&&fs.existsSync(source.file)){
   startUrlJob(job,source);
  }else{
   delete job.sourceId;
   startUrlJob(job,undefined,true);
  }
  return res.status(202).json(job);
 }
 if(job.type==='url'&&!source){startUrlJob(job);return res.status(202).json(job);}
 if(job.type==='cinematic'&&source){
  startCinematic(job,source);return res.status(202).json(job);
 }
 if(job.type==='watermark'&&source){
  startWatermark(job,source);return res.status(202).json(job);
 }
 if(job.type==='montage'&&job.archiveStory){
  job.status='queued';delete job.error;save('job',job);
  archiveMontage.start(job);return res.status(202).json(job);
 }
 if(job.type==='montage')return res.status(400).json({error:'Start de montagecontrole opnieuw in de editor.'});
 if(!source || ['export','preview'].includes(job.type))return res.status(400).json({error:'Gebruik Opnieuw renderen bij de clip.'});
 job.status='queued';delete job.error;save('job',job);
 schedule(job,signal=>job.type==='live'?processLiveJob(job,source,signal):afterImport(job,source,signal),false);
 res.status(202).json(job);
});

function monitorStatus(monitor,status,detail){
 Object.assign(monitor,{status,detail,updated:new Date().toISOString()});save('monitor',monitor);
}
const reviewShelf=liveReview.shelf({db,DATA,all,get,save,createDraft,
 release:id=>liveRetention.release(id)});
let reviewDisk;
const idleReview=()=>!settings.gamingMode&&
 !busy&&!queue.length&&!activeAnalysis.size&&!liveLane.busy()&&!autoRenders.size&&!proxies.size&&!scanning&&!storyTools.busy();
const reviewStill=require('./lib/review-still').create({get,idle:idleReview});
const measureName=require('./lib/name-timing').create(idleReview);
app.get('/api/live-review/:id/poster',async(req,res)=>{
 const stop=new AbortController();
 res.once('close',()=>stop.abort());
 res.set('Cache-Control','private, no-store');
 const file=await reviewStill.poster(req.params.id,stop.signal);
 if(stop.signal.aborted)return;
 if(file)return res.type('jpeg').send(file);
 res.status(204).end();
});
app.get('/api/live-review',(req,res)=>{
 const rows=liveReview.ranked(all('live-review'));
 res.set('Cache-Control','no-store');
 if(req.query.limit===undefined)return res.json(rows.map(item=>liveReview.present(item)));
 if(rows.length&&(!reviewDisk||Date.now()-reviewDisk.at>30000)){
  reviewDisk={at:Date.now(),writable:disk.writable()};
 }
 const page=liveReview.page(rows,req.query,reviewDisk?.writable);
 const sources=new Map();
 page.items=page.items.map(item=>{
  if(!sources.has(item.sourceId))sources.set(item.sourceId,get(item.sourceId,'source'));
  const source=sources.get(item.sourceId);
  const shown=liveReview.present({...item,missing:!source?.file||!fs.existsSync(source.file)},source);
  if(reviewStill.available(shown,source))shown.posterAvailable=true;
  const version=reviewPass.version(item.id);
  if(version)shown.reviewVersion=version;
  return shown;
 });
 res.json(page);
});
const reviewPass=require('./lib/review-pass').create({get,save,enqueue,
 breaks:s=>get(s.transcriptJobId,'job')?.breaks??s.signals?.breaks??[]});
app.post('/api/live-review/:id/inspect',async(req,res)=>{
 const abort=new AbortController();
 res.once('close',()=>abort.abort());
 res.set('Cache-Control','no-store');
 const result=await reviewPass.inspect(req.params.id,abort.signal);
 res.json(result);
});
app.post('/api/live-review/:id/:action',(req,res)=>{
 const {id,action}=req.params;
 let suggestion;
 // A ticket authorizes only this server-generated edit. Keep the existing
 // decision idempotent if an earlier successful response was interrupted.
 if(action==='keep'&&req.body?.ticket!=null&&get(id,'live-review')){
  try{suggestion=reviewPass.accept(id,req.body.ticket)}
  catch{return res.status(409).json({error:'Controleer de afloop opnieuw. De bron of het voorstel is gewijzigd.'})}
 }
 const result=reviewShelf.choose(id,action,suggestion);
 if(!result.error)reviewPass.forget(id);
 res.status(result.status||200).json(result);
});
const activeLiveRecords=new Map();
async function processLiveJob(job,source,signal,capturing=false){
 await analyze(job,source,optionsFor(job.options),signal);
 if(job.status==='done'){
  const hints=source.reviewHints||(source.reviewHint?[source.reviewHint]:[]);
  if(hints.length)reviewShelf.collect(source,hints.filter(hint=>!conflict(job,hint)));
  if(!capturing)liveRecovery.complete(job,source,activeLiveRecords.get(job.monitorId)||get(job.monitorId,'monitor'),{get,save});
 }
 if(source.temporary&&!job.clipIds.length&&(job.status==='done'||job.status==='cancelled'||
    (source.liveWindow?.handoff&&job.status==='failed'&&job.errorCode!=='CLIPVERSE_STORAGE'))){
  reviewShelf.cleanup(source);
 }
}
const retention=require('./lib/live-retention');
const liveRecovery=require('./lib/live-recovery');
const liveRetention=retention.create({DATA,all,get,save,media,enqueue,db,newJob,check:disk.check,
 drop:(kind,id)=>db.prepare('DELETE FROM records WHERE kind=? AND id=?').run(kind,id)});
require('./lib/extend-source').register(app,{liveRetention,all,get,save,DATA});
reviewShelf.recover(conflict);
async function monitorStream(monitor,signal,opening,probe=ingest.inspect){
 const clock=resources.monitoringClock(monitor.resumeUntil?(monitor.resumeUntil-Date.now())/60000:monitor.minutes??null);
 const active=AbortSignal.any([signal,clock.signal]);
 activeLiveRecords.set(monitor.id,monitor);
 const status=(value,detail)=>{
  monitorStatus(monitor,value,detail);
  // An idle watcher keeps polling through the shared probe gate, but it
  // must not hold the last recording slot until somebody manually stops it.
  if(!monitor.groupRun&&!active.aborted&&['offline','upcoming','waiting','reconnecting'].includes(value))restoreWatchlist();
 };
 // A second interruption can arrive before the first local scan finishes.
 // Bound retained sessions independently of the single recording slot.
 const localDrains=new Set();
 let retry=2000, failures=0;
 try{
  while(!active.aborted){
   let dir, acquired, timeline, lease, recordGaps,detached=false;
   const closeLocal=async()=>{
    timeline?.close();
    if(dir&&!liveRetention.protects(dir))await removeScratch(rolling,dir);
   };
   try{
    disk.check();
    for(const job of all('job').filter(item=>item.monitorId===monitor.id && item.status==='failed' && item.errorCode==='CLIPVERSE_STORAGE')){
     const source=get(job.sourceId,'source');
     if(source){
      if(localDrains.size)await Promise.all(localDrains);
      active.throwIfAborted();
      await processLiveJob(job,source,active);
     }
    }
    monitor.lastProbeAttemptAt=new Date().toISOString();
    // A scheduled recheck is still waiting for the broadcaster. A probe
    // must not briefly claim the last recorder or flicker to "Verbinden".
    if(monitor.status==='upcoming')monitorStatus(monitor,'upcoming','Controleren of de geplande uitzending begonnen is.');
    else status('connecting','Verbinding met de stream controleren.');
    // Reuse only the live group's fresh probe of this exact broadcast.
    // Signed stream URLs and headers must never be attached to a saved monitor.
    const age=Date.now()-opening?.at;
    const reuse=monitor.groupRun&&opening?.raw&&age>=0&&age<5000&&
      opening.meta?.url===monitor.url&&opening.meta?.platform===monitor.platform&&
      opening.meta?.liveStatus==='live'&&monitor.probeBroadcastId&&
      String(opening.meta.broadcastId)===monitor.probeBroadcastId;
    const {meta,raw}=reuse?opening:await probe(monitor.url,active,true);
    opening=undefined;
    active.throwIfAborted();
    monitor.lastProbeAt=new Date().toISOString();
    monitor.meta=meta;
    if(meta.liveStatus!=='live'){
     if(monitor.groupRun){status('done','Kanaal is offline. Opnameplek vrijgegeven.');return}
     monitor.streamStartedAt=null;monitor.broadcastId=null;
     if(['video','replay','processing'].includes(meta.liveStatus)&&monitor.kind!=='channel'){
      status('done','De uitzending is afgelopen of de link verwijst naar een opname.');return;
     }
     retry=12000;failures=0;
     if(meta.liveStatus==='upcoming')status('upcoming','De uitzending is gepland. Clipverse controleert over '+retry/1000+' seconden opnieuw.');
     else status('offline','Wachten tot de uitzending live gaat.');
    }else{
     acquired=meta.platform+':'+(meta.broadcastId||meta.originalUrl);
     if(broadcasts.has(acquired)){
      status('reconnecting','Deze uitzending wordt al via een andere link opgenomen.');
      await delay(12000,undefined,{signal:active});continue;
     }
     if(broadcasts.size>=settings.channels){
      if(monitor.groupRun){status('waiting','Alle opnameplekken in gebruik.');return}
      status('waiting','Wacht op een vrije opnameplek.');
      await delay(12000,undefined,{signal:active});continue;
     }
     lease=resources.network.startCapture(raw);
     if(lease.reason){
      status('waiting',lease.reason);
      if(monitor.groupRun)return;
      await delay(12000,undefined,{signal:active});continue;
     }
     broadcasts.set(acquired,monitor.id);
     const previous=monitor.broadcastId===acquired;
     const captureId=previous?monitor.captureId:crypto.randomUUID();
     const base=previous?(monitor.capturedSeconds||0):0;
     Object.assign(monitor,{broadcastId:acquired,captureId,capturedSeconds:base,bufferSeconds:0,
      skippedSeconds:previous?monitor.skippedSeconds||0:0,
      streamStartedAt:meta.broadcastStarted||(previous&&monitor.streamStartedAt)||Date.now(),
      uptimeEstimated:!meta.broadcastStarted});
     dir=await fsp.mkdtemp(path.join(rolling,'hls-'));
     status('live','Stream opnemen en afgeronde vensters analyseren.');
     const fast=monitor.options.fastLive,step=fast?10:30,stride=fast?4:2;
     const size=fast?4:Math.ceil((monitor.options.duration+4)/step)+stride;
     timeline=liveRetention.session(dir,base);
     if(!previous)Object.assign(monitor,{analysisGaps:[],missedSeconds:0,recoveredSeconds:0,analyzedSeconds:0});
     const sessionStartedAt=Date.now();
     recordGaps=liveRecovery.session({monitor,meta,base,opened:sessionStartedAt,save,gaps:timeline.gaps,sourceClock:timeline.sourceClock});
     let captureEnd=base,analyzedTo=base;
     delete monitor.lastSegmentAt;
     // Snapshot predecessors now. A later disconnect must never make this
     // session wait on itself or let an earlier completion clear its owner.
     const previousDrain=localDrains.size?Promise.all(localDrains):null,disconnect=Promise.withResolvers();
     let capacity;
     function releaseClosed(error){
      if(!recordGaps||active.aborted||detached)return;
      if(localDrains.size>=2)return false;
      // Freeze this session's clock before the next connection starts.
      // Late completions may close analysis gaps only in their own journal.
      recordGaps(true);
      detached=true;
      disconnect.resolve({error});
     }
     const capture=ingest.capture(raw,dir,signal,6*3600,async(snapshot,start,end,final,historySeconds=0,parts,catchUp,handoff=false)=>{
      if(!handoff||signal.reason!==restartReason)signal.throwIfAborted();
      // Stop can be acknowledged while a restart is copying the closed segments.
      if(handoff&&monitor.status==='stopping')return;
      const id=crypto.randomUUID(),file=path.join(DATA,'tmp','live-analysis',id+'.mp4');
      const recoveryFrom=base+start+historySeconds;
      if(handoff)historySeconds=Math.max(0,historySeconds-(fast?4:monitor.options.duration*.65+2));
      else if(catchUp)historySeconds=0;
      else if(fast)historySeconds=require('./lib/interest').historyLimit(historySeconds,base+start,analyzedTo);
      const source={...meta,id,file,temporary:true,name:meta.title,created:new Date().toISOString(),
       liveWindow:{monitorId:monitor.id,captureId,historySeconds,catchUp:catchUp||handoff,recoveryId:recordGaps?.id,
        ...(handoff?{handoff,recoveryFrom}:{}),estimatedStartedAt:sessionStartedAt+(timeline.sourceTime?.(start)??start)*1000,
        start:base+start,end:base+end,first:base+start<1,final}};
      const audience=liveAudience.get(monitor.id);
      if(audience?.captureId===captureId)source.signals={hasChat:true,audience:audience.peaks
       .filter(peak=>peak.time>=base+start&&peak.time<base+end)
       .map(peak=>({...peak,time:peak.time-base-start}))};
      const scanAt=Date.now();
      const job=timeline.pin(source,parts,{snapshot,options:monitor.options});
      if(handoff){
       // The next worker owns this queued local scan. Until it succeeds,
       // keep reporting the unanalysed seconds in the recovery journal.
       if(!detached)retention.coverage(monitor,recoveryFrom,base+end,false);
       return;
      }
      // Pin first so a managed restart can recover the submitted window.
      if(previousDrain)await previousDrain;
      await processLiveJob(job,source,signal,true);
      if(detached){
       // An offline probe clears broadcastId while the last capture still owns its counters.
       const current=monitor.captureId===captureId&&(!monitor.broadcastId||monitor.broadcastId===acquired);
       if(job.status==='done')liveRecovery.complete(job,source,current?monitor:null,{get,save});
       else if(current)retention.coverage(monitor,base+start,base+end,false);
       return;
      }
      retention.coverage(monitor,base+start,base+end,job.status==='done');
      recordGaps?.();
      if(job.status==='done'){
       if(fast){
        monitor.scans=(monitor.scans||0)+1;
        monitor.lastSignal=job.liveSignal||'Gesprekscontrole';
        monitor.scanSeconds=Math.round((Date.now()-scanAt)/1000);
        save('monitor',monitor);
       }
       analyzedTo=Math.max(analyzedTo,base+end);
      }
     },size,step,{timeline,restartReason,retainSeconds:retention.target,received:lease.received,
      disconnected:releaseClosed,onTail:releaseClosed,
      recovery:fast?()=>{
       // A released network lease reports zero. The old files were already
       // budgeted. Never enlarge that allowance or ignore a new gaming hold.
       if(!detached)capacity=lease.recovery();
       else if(capacity.hold!=='pressure')capacity.hold=settings.gamingMode?'gaming':settings.mode==='eco'?'eco':null;
       if(!capacity.hold&&liveLane.busy())capacity.hold='analysis';
       return capacity;
      }:undefined,
      protectOpening:fast&&base===0,lookback:require('./lib/live-context').lookback(monitor.options),recordingDeadline:clock.signal,stride,check:disk.check,bufferSeconds:()=>fast?85:settings.bufferMinutes*60,
      skipped(seconds){if(!detached){monitor.skippedSeconds+=seconds;save('monitor',monitor);}},
      progress(buffer,end,backlog){
      if(detached)return;
      monitor.deferredSeconds=backlog.seconds;monitor.deferredReason=backlog.hold;
      if(clock.signal.aborted&&!signal.aborted&&monitor.status==='live'&&!monitor.detail.startsWith('Opname klaar.'))status('live','Opname klaar. Laatste clips monteren.');
      if(base+end>captureEnd)monitor.lastSegmentAt=Date.now();
      captureEnd=Math.max(captureEnd,base+end);
      monitor.bufferSeconds=buffer;monitor.capturedSeconds=captureEnd;
      monitor.analysisLagSeconds=Math.max(0,captureEnd-(monitor.analyzedSeconds||0));
      if(!active.aborted&&Date.now()-(monitor.bufferUpdatedAt||0)>=2000){
       monitor.bufferUpdatedAt=Date.now();save('monitor',monitor);
      }
     }});
     const interrupted=await Promise.race([disconnect.promise,capture.then(()=>null)]);
     if(interrupted){
      // Only a settled owner may release its scratch files and its place.
      // A full set defers the next disconnect notification until one settles.
      const finished=capture.catch(error=>{
       if(error!==interrupted.error&&!signal.aborted)console.warn('Lokale liveanalyse onderbroken',error?.code);
      }).finally(closeLocal).catch(error=>console.warn('Lokale opnamemap',error?.code))
       .finally(()=>localDrains.delete(finished));
      localDrains.add(finished);
      if(interrupted.error)throw interrupted.error;
     }
     if(active.aborted)break;
     // onTail already waited the normal hold while the last scan ran.
     retry=interrupted?0:2000;failures=0;
     status('reconnecting',interrupted?'Laatste deel wordt geanalyseerd. Uitzending opnieuw controleren.':'Capturesessie afgesloten. Uitzending opnieuw controleren.');
    }
   }catch(error){
    if(active.aborted)break;
    if(monitor.groupRun&&!detached&&error.code!=='CLIPVERSE_STORAGE'){status('failed','Groepscontrole probeert dit kanaal later opnieuw.');return}
    if(error.code==='CLIPVERSE_ACCESS'||/login|sign in|premium|subscriber|private|DRM|not available in your country|members.only/i.test(error.message)){
     monitor.enabled=false;status('failed',error.message);return;
    }
    retry=resources.retryDelay(++failures);
    if(error.code==='CLIPVERSE_RATE')retry=Math.round(90000+Math.random()*30000);
    status(error.code==='CLIPVERSE_STORAGE'?'paused':'reconnecting',
     error.message+' '+(error.code==='CLIPVERSE_STORAGE'?'Maak schijfruimte vrij. ':'')+
     'Volgende poging over '+Math.ceil(retry/1000)+' seconden.');
   }finally{
    lease?.release?.();
    if(acquired&&broadcasts.get(acquired)===monitor.id)broadcasts.delete(acquired);
    if(!detached)recordGaps?.(true);
    if(signal.aborted&&(!monitor.watchlist||signal.reason!==restartReason))monitor.enabled=false;
    monitor.bufferSeconds=0;monitor.deferredSeconds=0;monitor.deferredReason=null;save('monitor',monitor);
    if(!detached)await closeLocal();
   }
   await delay(retry,undefined,{signal:active});
  }
 }catch(error){if(!active.aborted)throw error;}
 finally{clock.close();await Promise.all(localDrains);activeLiveRecords.delete(monitor.id);}
 if(!monitor.watchlist||signal.reason!==restartReason)monitor.enabled=false;
 status(signal.aborted?'stopped':'done',signal.aborted?'Monitoring gestopt.':'Monitoringduur verstreken.');
}
function interruptForRestart(){
 scanController?.abort();
 // Hold new monitors until restart. Keep the original deadline of finite sessions.
 for(const [id,controller] of monitors){
  if(controller.signal.aborted)continue;
  const m=get(id,'monitor');
  // The group poller will reclaim its own channels on a managed restart.
  const ticket=m&&monitorResume.ticket(m,lifecycle?.instance);
  if(ticket)save('restart-monitor',ticket);
  controller.abort(restartReason);
 }
 for(const controller of controllers.values())controller.abort(restartReason);
}
const restartReason=new Error('Herstart aangevraagd');
// A manual recording can join a group check before its monitor exists.
// Share only concurrent reads. The signed result must never become a cache.
function inspectLive(url,signal){
 return transfers.join('live-probe:'+url,signal,active=>ingest.inspect(url,active,true));
}
function launchMonitor(monitor,opening){
 const controller=new AbortController();
 monitors.set(monitor.id,controller);
 monitor.startedAt=Date.now();delete monitor.finishedAt;delete monitor.resumeOnce;
 monitorStatus(monitor,'connecting','Verbinding met de stream controleren.');
 void monitorStream(monitor,controller.signal,opening,inspectLive).catch(error=>{
  monitor.enabled=false;monitorStatus(monitor,'failed',error.message);
 }).finally(()=>{
  delete monitor.resumeUntil;monitor.finishedAt=Date.now();save('monitor',monitor);monitors.delete(monitor.id);liveAudience.delete(monitor.id);liveSpeech.forget(monitor.id);liveVisuals.forget(monitor.id);
  restoreWatchlist();
 });
}
function restoreWatchlist(){
 if(restart.stopping()||!ingest.hasTool())return;
 const rows=all('monitor');
 let slots=availableMonitorSlots();
 for(const monitor of rows.filter(item=>item.watchlist&&item.enabled||item.resumeUntil||item.resumeOnce)){
  if(monitors.has(monitor.id))continue;
  if(monitor.resumeUntil&&monitor.resumeUntil<=Date.now()){delete monitor.resumeUntil;monitorStatus(monitor,'done','Monitoringduur verstreken.');continue;}
  if(slots>0){slots--;launchMonitor(monitor);}
 }
}
function availableMonitorSlots(){
 // Until a running watcher reports its state, reserve the slot. A stored
 // waiting row can describe an older request superseded by a new launch.
 let slots=settings.channels-monitors.size;
 for(const m of activeLiveRecords.values()){
  if(monitors.has(m.id)&&['offline','upcoming','waiting','reconnecting'].includes(m.status))slots++;
 }
 return slots;
}
app.post('/api/monitors',(req,res)=>{
 if(!ingest.hasTool())return res.status(400).json({error:'Installeer yt-dlp met npm run setup.'});
 const match=ingest.recognize(req.body.url);
 if(match.kind==='vod')return res.status(400).json({error:'Gebruik Generate Clips voor een VOD.'});
 const minutes=resources.monitorMinutes(req.body.minutes);
 const watchlist=req.body.watchlist??(match.kind==='channel'&&minutes===null);
 if(typeof watchlist!=='boolean'||watchlist&&(match.kind!=='channel'||minutes!==null)){
  return res.status(400).json({error:'Een volglijst gebruikt een kanaallink en loopt totdat je stopt.'});
 }
 const rows=all('monitor'),slots=availableMonitorSlots();
 const existing=rows.find(m=>m.url===match.url&&(monitors.has(m.id)||m.enabled||m.resumeOnce||m.resumeUntil>Date.now()));
 if(existing)return res.status(409).json({error:'Dit kanaal wordt al gemonitord of staat ingeschakeld in de volglijst.'});
 if(slots<=0&&!watchlist&&minutes===null)return res.status(409).json({error:'Alle opnameplekken zijn bezet. Kies een vaste duur om in de wachtrij te komen of gebruik een kanaallink voor de volglijst.'});
 const saved=watchlist&&rows.find(m=>m.url===match.url&&m.watchlist);
 const monitor={...saved,...match,id:saved?.id||crypto.randomUUID(),created:saved?.created||new Date().toISOString(),
  minutes,watchlist,enabled:watchlist,options:optionsFor(req.body)};
 if(slots>0)launchMonitor(monitor);
 else{
  // The chosen end time includes time spent in the queue. A finite request
  // must never become a persistent watchlist subscription after restart.
  if(minutes!==null)monitor.resumeUntil=Date.now()+minutes*60000;
  monitorStatus(monitor,'waiting',minutes===null?'Wacht op een vrije opnameplek.':'Wacht op een vrije opnameplek. De gekozen duur loopt al.');
 }
 res.status(202).json(monitor);
});
app.post('/api/monitors/:id/chat',(req,res)=>{
 const monitor=get(req.params.id,'monitor');
 if(!monitor||!monitors.has(monitor.id)||monitor.status!=='live')return res.sendStatus(404);
 const {captureId,start,events}=req.body;
 let {chat,emotes}=req.body;
 const length=events===undefined?Math.max(chat?.length??0,emotes?.length??0):req.body.length;
 if(captureId!==monitor.captureId||!Number.isSafeInteger(start)||start<0||!Number.isSafeInteger(length)||
  start+length>Math.ceil(monitor.capturedSeconds)+5)throw Error('Chatmetingen horen bij de huidige opname en gebruiken opnameseconden.');
 if(events!==undefined){
  if(!['127.0.0.1','::ffff:127.0.0.1','::1'].includes(req.socket.remoteAddress)||!req.is('application/json'))return res.sendStatus(403);
  if(monitor.kind!=='channel')throw Error('Gebruik platformevents bij een kanaal op de volglijst.');
  const channel=new URL(monitor.url).pathname.split('/').filter(Boolean)[0];
  ({chat,emotes}=require('./lib/chat-events').counts(monitor.platform,channel,start,length,events));
 }
 const batch=intelligence.signals({chat,emotes});
 if(!batch.hasChat)throw Error('Geef chattellingen of emotes per seconde op.');
 const current=liveAudience.get(monitor.id);
 const peaks=new Map((current?.captureId===captureId?current.peaks:[]).map(peak=>[peak.time,peak]));
 for(const {time,z} of batch.audience){
  const at=start+time;
  if((peaks.get(at)?.z??0)<z)peaks.set(at,{time:at,z});
 }
 const oldest=Math.max(0,monitor.capturedSeconds-7200);
 const eventsAt=events===undefined||!chat.some(Boolean)?
  (current?.captureId===captureId?current.eventsAt:undefined):new Date().toISOString();
 liveAudience.set(monitor.id,{captureId,eventsAt,peaks:[...peaks.values()].filter(peak=>peak.time>=oldest)});
 res.sendStatus(204);
});
app.post('/api/monitors/:id/stop',(req,res)=>{
 const monitor=activeLiveRecords.get(req.params.id)||get(req.params.id,'monitor'),controller=monitors.get(req.params.id);
 if(!monitor)return res.sendStatus(404);
 const hadTicket=db.prepare("DELETE FROM records WHERE kind='restart-monitor' AND id=?").run('resume-'+monitor.id).changes;
 if(!controller&&!monitor.enabled&&!monitor.resumeUntil&&!monitor.resumeOnce&&!hadTicket)return res.sendStatus(404);
 liveFive.exclude(monitor);monitor.enabled=false;delete monitor.resumeUntil;delete monitor.resumeOnce;
 monitorStatus(monitor,controller?'stopping':'stopped','Monitoring gestopt.');
 controller?.abort();res.json(monitor);
});

app.get('/story-title.js',(_,res)=>res.sendFile(path.join(ROOT,'lib','story-title.js')));
app.get('/api/clips/:id/name-evidence',async(req,res)=>{
 res.set('Cache-Control','no-store');
 const clip=get(req.params.id,'clip');
 if(!clip||clip.trashedAt)return res.sendStatus(404);
 const review=require('./lib/name-review');
 if(!review.needsEvidence(clip))return res.json({});
 const job=get(clip.analysisJobId,'job');
 if(!job||job.id!==clip.analysisJobId||(job.sourceId!==clip.sourceId&&!job.retainedSourceIds?.includes(clip.sourceId))||job.sensitive||job.privacyReview||
    job.checkpoint?.transcriptCount>25000)return res.json({});
 const source=get(clip.sourceId,'source'),evidence=review.sourceEvidence(clip,source,localLines);
 if(!evidence||req.query.timing!=='1')return res.json(evidence??{});
 const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),5000);
 res.once('close',()=>controller.abort());
 try{
  const clock=await measureName(clip,source,evidence,controller.signal);
  if(res.destroyed)return;
  // A save, move to trash or source replacement can race the optional audio read.
  const current=get(clip.id,'clip'),fresh=get(clip.sourceId,'source'),analysis=get(job.id,'job');
  if(!current||current.trashedAt||current.sensitive||current.privacyReview||current.revision!==clip.revision||
     current.sourceId!==source.id||current.analysisJobId!==job.id||!analysis||analysis.sensitive||analysis.privacyReview||
     !fresh||fresh.file!==source.file||fresh.trashedAt||fresh.sensitive||fresh.privacyReview||fresh.temporary)return res.json({});
  res.json(clock&&!controller.signal.aborted?{...evidence,clock}:evidence);
 }finally{clearTimeout(timeout)}
});
app.post('/api/clips/:id/opening',(req,res)=>{
 const c=get(req.params.id,'clip');
 if(!c||c.trashedAt)return res.sendStatus(404);
 const source=get(c.sourceId,'source');
 const {captions,segments,start,end,speed=1}=req.body||{};
 if(!Number.isFinite(start)||!Number.isFinite(end))return res.sendStatus(400);
 const parts=editSegments(segments,start,end,c,source,speed);
 if(!source||!parts||!Number.isFinite(speed)||speed<.5||speed>2||!Array.isArray(captions)||captions.length>500||
    captions.some(x=>!x||typeof x.text!=='string'||x.text.length>2000||!Number.isFinite(x.start)||!Number.isFinite(x.end)||
    x.words!=null&&(!Array.isArray(x.words)||x.words.length>100||x.words.some(w=>!w||typeof w.text!=='string'||!Number.isFinite(w.start)||!Number.isFinite(w.end)))))
  return res.sendStatus(400);
 res.json(require('./public/title-controls').review({segments:parts,captions,speed},c));
});
app.patch('/api/clips/:id',(req,res)=>{
 const c=get(req.params.id,'clip');if(!c||c.trashedAt)return res.sendStatus(404);const s=get(c.sourceId,'source');
 if(!s?.media||!Number.isSafeInteger(req.body?.revision))return res.status(400).json({error:'Controleer de bron en laad de huidige versie.'});
 if(s.retained&&req.body.sourceId!==s.id)return res.status(409).json({error:'De bron is ingekort. Open de clip opnieuw om de juiste tijdlijn te laden.',clip:c});
 if(req.body.revision!==c.revision)return res.status(409).json({error:'Een andere editor heeft deze clip gewijzigd.',clip:c});
 if(req.body.frameLayers!=null&&!require('./lib/editor').validatedLayers(req.body.frameLayers))return res.status(400).json({error:'Ongeldige beeldlagen. Controleer de positie en de shots.'});
 const options=studioOptions(req.body,c);
 const start=Number(req.body.start),end=Number(req.body.end);
 if(!Number.isFinite(start)||!Number.isFinite(end)||start<0||end> s.media.duration||end<=start)return res.status(400).json({error:'Kies een begin en einde binnen de bron.'});
 const segments=editSegments(req.body.segments,start,end,c,s,options.speed);
 if(!segments)return res.status(400).json({error:'Controleer de bron, snelheid en montageduur. Gebruik 1–24 stukken zonder overlap.'});
 const captions=req.body.captions;
 if(!Array.isArray(captions)||captions.length>500||captions.some(x=>!x||!Number.isFinite(x.start)||!Number.isFinite(x.end)||x.start<0||x.end<=x.start||x.end>s.media.duration||typeof x.text!=='string'||x.text.length>2000||(x.words!==undefined&&(!Array.isArray(x.words)||x.words.length>100||x.words.some(word=>!word||(word.checkText!==undefined&&typeof word.checkText!=='boolean')||!Number.isFinite(word.start)||!Number.isFinite(word.end)||typeof word.text!=='string'||word.text.length>200)))))return res.status(400).json({error:'Ongeldige captions. Gebruik bronseconden en eind > begin.'});
 if(captions.some(row=>row.position!==undefined&&!['top','bottom'].includes(row.position)))
  return res.status(400).json({error:'Kies voor de ondertitel Standaard, Bovenin of Onderin.'});
 if(req.body.hook!==undefined&&(typeof req.body.hook!=='string'||req.body.hook.length>90))return res.status(400).json({error:'Openingshook maximaal 90 tekens.'});
 const input=req.body,choice=(field,values,fallback)=>values.includes(input[field])?input[field]:c[field]??fallback;
 const next={...c,...options,start,end,segments,captions,revision:c.revision+1,
  preset:Object.hasOwn(presets,input.preset)?input.preset:choice('preset',['context','auto','gaming','talking','reaction']),
  hook:options.hook??input.hook??c.hook,safeZone:choice('safeZone',['reels','shorts','tiktok']),
  emphasis:typeof input.emphasis==='boolean'?input.emphasis:c.emphasis,
  layout:choice('layout',['speaker','viral','blur','headline','auto','crop','track','split','camera','manual','fit'],'fit'),
  color:/^[A-Fa-f0-9]{6}$/.test(input.color)?input.color:c.color??'FFFFFF',
  review:choice('review',['approved','rejected','pending'],'pending'),captionStyle:choice('captionStyle',['claugh','minimal','bold'],'bold'),
  denoise:typeof input.denoise==='boolean'?input.denoise:c.denoise===true,
  locks:require('./lib/versions').locksOf(input.locks??c.locks)};
 if(input.checkedSpeech!==undefined){
  const checked=require('./lib/short-captions').checkedAudio(input.checkedSpeech,c.narrative?.gaps);
  if(!checked)return res.status(400).json({error:'Onbekend luisterfragment. Open de huidige montage opnieuw.'});
  if(checked.length)next.checkedSpeech=checked;
  else delete next.checkedSpeech;
 }
 const moved=require('./lib/versions').clockChanged(c,next);
 const protectedTrack=require('./public/versions').trackRestriction(c,input.stageTrack===null?{...next,stageTrack:null}:next,c,moved);
 if(protectedTrack)return res.status(409).json({error:protectedTrack});
 const cameraLocked=c.locks?.camera&&next.locks.camera;
 if(cameraLocked&&next.layout!==(c.layout??'fit'))return res.status(409).json({error:'Ontgrendel eerst de camera bij Versies om de beeldindeling te wijzigen.'});
 if(moved||c.stageTrack&&(next.layout!=='track'||input.stageTrack===null)){delete next.tracking;delete next.stageTrack}
 if(input.stageTrack!=null&&next.layout==='track'&&!(moved&&JSON.stringify(input.stageTrack)===JSON.stringify(c.stageTrack))){
  const {stageTrack}=require('./lib/editor'),duration=durationOf({segments})/options.speed;
  const track=stageTrack(input.stageTrack,duration);
  if(!track)return res.status(400).json({error:'Ongeldige volgpunten.'});
  if(cameraLocked&&!require('node:util').isDeepStrictEqual(track,stageTrack(c.stageTrack,duration)))
   return res.status(409).json({error:'Ontgrendel eerst de camera bij Versies om de volgpunten te wijzigen.'});
  next.tracking=next.stageTrack=track;
 }
 if(c.camera&&['cropX','cropY','zoom'].some(k=>Number.isFinite(input[k])&&input[k]!== (c[k]??(k==='zoom'?1:.5))))delete next.camera;
 if(!versions.commit(c,next,{reason:input.editReason,target:input.historyTarget}))return res.status(409).json({error:'Een andere editor heeft deze clip gewijzigd.',clip:get(c.id,'clip')});
 res.json(next);
});
require('./lib/pause-review').register(app,{get,enqueue});
app.post('/api/clips/:id/sync-words',async(req,res)=>{
 const clip=get(req.params.id,'clip');
 if(!clip||clip.trashedAt)return res.sendStatus(404);
 if(clip.revision!==req.body?.revision)return res.status(409).json({error:'Sla de clip eerst op.'});
 if(clip.locks?.captions)return res.status(409).json({error:'Ontgrendel eerst de ondertiteling bij Versies.'});
 const source=get(clip.sourceId,'source');
 const speech=require('./lib/speech-parts'),parts=speech.ranges(clip);
 if(!source?.media?.audio||!parts)return res.status(400).json({error:'Kies samen maximaal 180 seconden aan fragmenten met audio.'});
 const controller=new AbortController(),warnings=[];
 res.on('close',()=>controller.abort());
 const check=parts.length===1&&clip.titleStyle==='vault'&&clip.end-clip.start<=28&&clip.captions.length&&
  clip.captions.every(c=>!c.manual&&(!c.language||c.language==='en')&&c.words?.length);
 const result=await enqueue(()=>check?repairSpeech(null,source,clip,controller.signal,warnings):
  speech.synchronize(clip.captions,parts,(rows,{start,end})=>syncWords(rows,source,start,end,controller.signal,warnings),
   warnings,controller.signal));
 const latest=get(clip.id,'clip');
 if(latest?.revision!==clip.revision||latest.trashedAt)return res.status(409).json({error:'De clip is tijdens het gelijkzetten gewijzigd.'});
 if(!result)return res.status(422).json({error:'Spraak en ondertiteling wijken te veel af. Controleer de tekst in de editor. Je bestaande ondertiteling is behouden.'});
 const count=result.filter((c,i)=>c!==clip.captions[i]).length;
 res.json({captions:result,count,warnings:[...new Set(warnings)]});
});
app.post('/api/clips/:id/transcribe',async(req,res)=>{
 const clip=get(req.params.id,'clip');
 if(!clip||clip.trashedAt)return res.sendStatus(404);
 const source=get(clip.sourceId,'source');
 if(!source?.media?.audio)return res.status(400).json({error:'Deze clip heeft geen audiospoor.'});
 if(clip.revision!==req.body?.revision)return res.status(409).json({error:'Laad de huidige revisie.'});
 if(clip.locks?.captions)return res.status(409).json({error:'Ontgrendel eerst de ondertiteling bij Versies.'});
 const speech=require('./lib/speech-parts'),ranges=speech.ranges(clip);
 if(!ranges)return res.status(400).json({error:'Kies samen maximaal 180 seconden aan fragmenten met audio.'});
 const language=['nl','en'].includes(req.body.language)?req.body.language:'auto';
 const abort=new AbortController();
 res.on('close',()=>abort.abort());
 try{
  const result=await enqueue(async()=>{
   const warnings=[];
   const read=async(start,end)=>{
    const {data}=await media.run(['-ss',String(start),'-i',source.file,'-t',String(end-start),
     '-vn','-ac','1','-ar','16000','-f','f32le','pipe:1'],undefined,undefined,undefined,abort.signal);
    return media.audioFeatures(data).samples;
   };
   const decode=audio=>transcribe(audio,null,language,warnings,req.body.translate===true,abort.signal);
   const measure=clip.preset==='viral-streamer'&&req.body.translate!==true?async(rows,samples)=>{
    try{
     return await require('./lib/speech-names').match(rows,source.title,samples,0,abort.signal,require('./lib/alignment').alignStory);
    }catch(error){
     abort.signal.throwIfAborted();
     if(error.code==='CLIPVERSE_STORAGE')throw error;
     warnings.push('Extra woordcontrole niet beschikbaar. Controleer de tijden in de editor.');
     return rows;
    }
   }:null;
   const captions=await speech.transcribe(ranges,read,decode,measure,abort.signal);
   if(captions.some(c=>c.sourceSpelling))warnings.push('Controleer de spelling van de naam uit de brontitel.');
   if(captions.some(c=>c.spokenRepeat))warnings.push('Een herhaalde zin is herkend. Controleer de extra ondertitel.');
   if(measure&&captions.some(c=>c.timing==='estimated'))warnings.push('Woorden met onzekere timing blijven wit. Controleer ze in de editor.');
   return {captions,warnings:[...new Set(warnings)]};
  });
  const latest=get(clip.id,'clip');
  if(latest?.revision!==clip.revision||latest.trashedAt)return res.status(409).json({error:'De clip is tijdens de transcriptie gewijzigd.'});
  res.json(result);
 }catch(error){if(!abort.signal.aborted)throw error;}
});
storyTools.register(app,get,DATA);
function requestRender(preview){
 return (req,res)=>{
  const c=get(req.params.id,'clip');if(!c||c.trashedAt)return res.sendStatus(404);
  if(req.body?.revision!==undefined&&req.body.revision!==c.revision)return res.status(409).json({error:'Laad de huidige revisie voor renderen.'});
  if(all('job').some(job=>['export','preview','montage'].includes(job.type)&&job.clipIds.includes(c.id)&&['queued','running'].includes(job.status)))return res.status(409).json({error:'Er loopt al een render of controle voor deze clip.'});
  const applyClaugh=req.body?.applyClaugh===true;
  if(applyClaugh&&c.locks?.title)return res.status(409).json({error:'Ontgrendel eerst de titel bij Versies.'});
  if(applyClaugh&&(preview||req.body.recompose||req.body.revision!==c.revision||c.titleStyle!=='vault'||c.export?.revision!==c.revision))return res.status(400).json({error:'Kies een actuele export met een bewerkbare CLAUGH-titel.'});
  const issue=sourceIssue(get(c.sourceId,'source'));
  if(issue)return res.status(409).json({error:issue});
  if(!applyClaugh){c.protected=true;save('clip',c);}
  const job=newJob({type:preview?'preview':'export',sourceId:c.sourceId,stage:preview?'Controlepreview':'Export',clipIds:[c.id],interactive:true});
  schedule(job,async signal=>{
   job.status='running';job.started=new Date().toISOString();
   event(job,'Video-editor',preview?'Controlepreview wordt opgebouwd.':'Export met huidige revisie gestart.');
   const source=get(c.sourceId,'source');
   let montage=c;
   if(req.body?.recompose===true&&c.sourceComedy&&c.revision===1&&!preview&&!c.captions.some(row=>row.manual)){
    if(!c.locks?.captions)c.captions=require('./lib/situation').movieNames(c.captions,source.name);
    const title=situation(c.captions,source.creator,source.name);
    const hook=c.kind&&!(title?.strength>=4)?c.hook:title?.hook||c.hook;
    const hookAccent=semanticAccent(hook,source.creator,title?.hookAccent);
    const fresh=await comedySource.compose(source,{start:c.start,end:c.end,peak:c.peak,kind:c.kind,hook,hookAccent,captions:c.captions},signal);
    const latest=get(c.id,'clip');
    if(!latest||latest.trashedAt||latest.revision!==c.revision)throw Error('Montage gewijzigd tijdens de analyse.');
    const next=require('./lib/versions').recompose(latest,fresh,hook,c.captions);
    if(!versions.commit(latest,next,{reason:'regenerate'}))throw Error('Montage gewijzigd tijdens de analyse.');
    montage=next;
   }
   const committed=await exportClip(montage,source,signal,preview,applyClaugh);
   if(committed)job.output=committed;
   job.status=committed?'done':'cancelled';
   event(job,committed?'Gereed':'Geannuleerd',committed?'MP4 gecontroleerd.':'De clip is tijdens het renderen gewijzigd.',100);
  });
  res.status(202).json(job);
 };
}
app.post('/api/clips/:id/export',requestRender(false));
const montageReview=require('./lib/creative-review').register(app,{DATA,get,disk,newJob,schedule,controllers,event,exportClip});
app.post('/api/clips/:id/preview',requestRender(true));
app.get('/api/clips/:id/proof',(req,res)=>{
 const c=get(req.params.id,'clip');
 if(!c||c.trashedAt||!c.preview||c.preview.revision!==c.revision)return res.sendStatus(404);
 res.sendFile(path.join(DATA,'exports',c.preview.file));
});
app.post('/api/clips/:id/favorite',(req,res)=>{
 const clip=get(req.params.id,'clip');if(!clip||clip.trashedAt)return res.sendStatus(404);
 clip.protected=true;clip.favorite=!clip.favorite;save('clip',clip);res.json(clip);
});
function changeTrash(ids,restore){
 if(!Array.isArray(ids)||!ids.length||ids.length>250||ids.some(id=>typeof id!=='string'))throw Error('Kies 1–250 clips.');
 const clips=[...new Set(ids)].map(id=>get(id,'clip'));
 if(clips.some(c=>!c||Boolean(c.trashedAt)!==restore))throw Error('De selectie is gewijzigd. Vernieuw de lijst.');
 db.exec('BEGIN IMMEDIATE');
 try{
  for(const clip of clips){
   if(restore){delete clip.trashedAt;clip.protected=true;if(clip.breakReason)clip.breakReview='Hersteld · '+clip.breakReason;}
   else clip.trashedAt=new Date().toISOString();
   save('clip',clip);
  }
  db.exec('COMMIT');
 }catch(error){db.exec('ROLLBACK');throw error;}
 return clips.map(c=>c.id);
}
app.post('/api/clips/trash',(req,res)=>res.json({ids:changeTrash(req.body.ids,false)}));
app.post('/api/clips/restore',(req,res)=>res.json({ids:changeTrash(req.body.ids,true)}));
app.delete('/api/clips/:id',(req,res)=>res.json({id:changeTrash([req.params.id],false)[0]}));
app.post('/api/clips/:id/rename',(req,res)=>{
 const c=get(req.params.id,'clip'),title=typeof req.body.title==='string'&&req.body.title.trim();
 if(!c||c.trashedAt)return res.sendStatus(404);
 if(!title||title.length>120)return res.status(400).json({error:'Gebruik een titel van 1–120 tekens.'});
 c.protected=true;c.title=title;save('clip',c);res.json(c);
});
app.post('/api/clips/:id/story-copy',(req,res)=>{
 const original=get(req.params.id,'clip');
 if(!original||original.trashedAt)return res.sendStatus(404);
 const refresh=req.body?.refreshCall===true;
 const reframe=original.storyEdit?.chapter==='sequence'&&(refresh||req.body?.splitScreen===true);
 if(refresh&&!reframe)return res.status(422).json({error:'Deze clip is geen automatische gespreksmontage.'});
 if(original.revision!==req.body?.revision||original.storyEdit&&!reframe||original.analysisPending)
  return res.status(409).json({error:'De clip is gewijzigd of nog bezig. Open hem opnieuw.'});
 const source=get(original.sourceId,'source');
 if(!source||source.trashedAt||!source.file||!fs.existsSync(source.file))return res.status(404).json({error:'De bron ontbreekt.'});
 const clips=all('clip');
 const existing=clips.find(c=>c.storyEdit&&c.recutOf===original.id&&c.parentRevision===original.revision&&!c.trashedAt);
 if(existing)return res.status(409).json({error:'De verhaalversie staat al in Mijn clips.'});
 const scene=reframe&&!refresh&&require('./lib/scene-framing').supports(original.storyEdit?.kind);
 const parent=scene&&original.recutOf&&get(original.recutOf,'clip');
 const inherits=parent&&!parent.trashedAt&&!parent.private&&!parent.sensitive&&!parent.privacyReview&&
   parent.revision===original.parentRevision&&parent.sourceId===original.sourceId;
 const analysis=get(original.analysisJobId||(inherits&&parent.analysisJobId)||'','job');
 if(reframe){
  const panels=require('./lib/stream-panels'),polish=require('./lib/call-polish');
  const permitted=(c,s)=>refresh?polish.available(c,s,get(c.analysisJobId||'','job'),all)&&
    c.export.file&&path.basename(c.export.file)===c.export.file&&
    fs.existsSync(path.join(DATA,'exports',c.export.file)):panels.eligible(c,s);
  if(!permitted(original,source)||sourceIssue(source)||analysis?.sensitive||analysis?.privacyReview||
     !analysis||analysis.status!=='done'||!original.export||original.export.revision!==original.revision)
   return res.status(422).json({error:'Controleer eerst de bron en de opgeslagen montage.'});
  if(all('job').some(j=>j.panelParent===original.id&&['running','queued','paused'].includes(j.status)))
   return res.status(409).json({error:'De beeldcontrole loopt al.'});
  const id=crypto.randomUUID();
  const job=newJob({type:'export',sourceId:source.id,clipIds:[],panelParent:original.id});
  schedule(job,async signal=>{
   job.status='running';job.started=new Date().toISOString();
   let draft=original;
   if(refresh){
    event(job,'Gesprek','Vraag, antwoord en pauzes controleren in de originele opname.');
    draft=polish.rebuild(original,source);
    if(!draft)throw Error('Geen veiligere montage gevonden. De bestaande versie blijft staan.');
    draft=await polish.prepare(draft,source,signal,transcribe);
    if(original.export.needsReview===false&&require('node:util').isDeepStrictEqual(draft.segments,original.segments))
     throw Error('Geen veilige knip tussen de woorden gevonden. De bestaande montage blijft staan.');
    checkSpokenNames(draft,source,analysis,draft.captions);
   }
   event(job,'Beeldindeling',refresh?'Spreker en telefoonbeeld controleren.':scene?'Positie en beweging per shot controleren.':'Facecam en spelbeeld controleren.');
   const prepared=await panels.propose(draft,source,signal);
   signal.throwIfAborted();
   if(!prepared)throw Error('Geen veilige uitsnede gevonden. De bestaande montage blijft staan.');
   const current=get(original.id,'clip'),fresh=get(source.id,'source');
   if(!require('node:util').isDeepStrictEqual(current,original)||!require('node:util').isDeepStrictEqual(fresh,source)||
      inherits&&!require('node:util').isDeepStrictEqual(parent,get(parent.id,'clip'))||
      !permitted(current,fresh)||sourceIssue(fresh)||
      all('clip').some(c=>!c.trashedAt&&c.storyEdit&&c.recutOf===original.id&&c.parentRevision===original.revision))
    throw Error('De bron of clip is veranderd. Open de montage opnieuw.');
   const copy=require('./lib/story-edit').copyOf(prepared,original,id);
   copy.title=original.title.slice(0,95)+(refresh?' · Gesprek':scene?' · Dichterbij':' · Facecam');
   save('clip',copy);
   job.clipIds=[id];
   event(job,'Verhaalmontage',copy.storyEdit.reason);
   const ok=await exportClip(copy,source,signal);
   job.status=ok?'done':'cancelled';event(job,ok?'Gereed':'Geannuleerd',ok?
    (refresh?'Nieuw gesprek in Mijn clips.':scene?'Nieuwe uitsnede in Mijn clips.':'Facecamversie in Mijn clips.'):'De montage is gewijzigd.',100);
  });
  return res.status(202).json({id,jobId:job.id});
 }
 const spoken=source.transcript?.length?source.transcript:localLines(source);
 const neighbours=clips.filter(c=>c.id!==original.id&&!c.recutOf&&c.sourceId===source.id&&c.analysisJobId===original.analysisJobId);
 const story=storyVersion({...original,protected:false,export:undefined,preview:undefined},source,analysis,spoken,undefined,neighbours);
 if(!story)return res.status(422).json({error:'Geen betrouwbare extra context gevonden. De clip blijft behouden. Kies een ander moment of voeg zelf een vergelijking toe.'});
 checkSpokenNames(story,source,analysis,spoken);
 if(req.body.reviewedCaptions!==undefined){
  const rows=require('./lib/story-sequence').reviewedCaptions(story,req.body.reviewedCaptions);
  if(!rows||privacy.privacyRisk(rows,story))return res.status(422).json({error:'Controleer de tekst en woordtijden van de nagekeken ondertitels.'});
  story.captions=rows;
 }
 const copy=require('./lib/story-edit').copyOf(story,original,crypto.randomUUID());
 save('clip',copy);
 const job=newJob({type:'export',sourceId:source.id,clipIds:[copy.id]});
 schedule(job,async signal=>{
  job.status='running';job.started=new Date().toISOString();
  event(job,'Verhaalmontage',copy.storyEdit.reason);
  const ok=await exportClip(copy,source,signal);
  job.status=ok?'done':'cancelled';event(job,ok?'Gereed':'Geannuleerd',ok?'Verhaalversie in Mijn clips.':'De montage is gewijzigd.',100);
 });
 res.status(202).json({id:copy.id,jobId:job.id});
});
app.post('/api/clips/:id/recut',(req,res)=>{
 const original=get(req.params.id,'clip');
 if(!original||original.trashedAt)return res.sendStatus(404);
 if(!original.sourceComedy||original.shortEnding||original.segments?.length>1)return res.status(400).json({error:'Kies een oorspronkelijke humorclip zonder losse knips.'});
 const source=get(original.sourceId,'source');
 if(!source||!fs.existsSync(source.file))return res.status(404).json({error:'Originele opname ontbreekt.'});
 const cut=original.recutOf?reactionEnding(original):relevantCut(original);
 if(cut===original)return res.status(422).json({error:'Geen veilige kortere montage gevonden. De clip blijft behouden.'});
 const existing=all('clip').find(c=>c.recutOf===original.id&&c.parentRevision===original.revision&&!c.trashedAt);
 if(existing)return res.status(409).json({error:'Deze versie is al opnieuw gemonteerd. Kijk bij Mijn clips.'});
 const copy={...cut,id:crypto.randomUUID(),created:new Date().toISOString(),title:original.title+(cut.shortEnding?' · Korte reactie':' · Nieuwe montage'),revision:1,review:'pending',favorite:false,recutOf:original.id,parentRevision:original.revision};
 for(const key of ['export','preview','analysisJobId','segments','protected','autoGenerated'])delete copy[key];
 save('clip',copy);
 const job=newJob({type:'export',sourceId:source.id,clipIds:[copy.id]});
 schedule(job,async signal=>{
  job.status='running';job.started=new Date().toISOString();
  event(job,'Automontage','De opbouw, grap en reactie als nieuwe clip opslaan.');
  const ok=await exportClip(copy,source,signal);
  job.status=ok?'done':'cancelled';event(job,ok?'Gereed':'Geannuleerd',ok?'Nieuwe montage gecontroleerd.':'De montage is gewijzigd.',100);
 });
 res.status(202).json({id:copy.id,jobId:job.id});
});
let selectingPairs=false;
app.post('/api/platform-batch',async(req,res)=>{
 if(selectingPairs)return res.status(409).json({error:'Er loopt al een selectie.'});
 selectingPairs=true;
 try{
 const existing=all('clip');
 const sources=all('source');
 const available=req.body?.unusedOnly===true?require('./lib/platform-edit').unusedSources(sources,existing):sources;
 const entries=available.sort(newest).filter(s=>!s.temporary&&!s.trashedAt&&s.media?.duration&&s.creator&&!/^summit1g$/i.test(s.creator.trim())&&s.file&&fs.existsSync(s.file));
 const local=require('./lib/local-transcript').reader(db,get);
 const pairs=require('./lib/platform-edit').select(entries.map(source=>{
  if(source.url){
   const key=ingest.captionKey(source.url);
   if(key&&/^[\w-]+$/.test(key)){
    const file=path.join(captionCache,key+'.en.json3');
    if(fs.existsSync(file))try{
     const rows=comedySource.turns(JSON.parse(fs.readFileSync(file,'utf8')).events);
     if(rows.length)return {source,rows};
    }catch{/* Fall back to the local transcript. */}
   }
  }
  const rows=source.transcript?.length?source.transcript:local(source);
  return {source,rows};
 }),existing);
 await require('./lib/platform-edit').prepare(pairs,AbortSignal.timeout(120000));
 const clips=pairs.flatMap(p=>p.clips);
 db.exec('BEGIN IMMEDIATE');
 try{for(const c of clips)save('clip',c);db.exec('COMMIT')}catch(e){db.exec('ROLLBACK');throw e}
 res.json({clips:clips.map(({id,title})=>({id,title}))});
 }catch(e){res.status(500).json({error:'Selectie mislukt. '+e.message})}
 finally{selectingPairs=false}
});
app.post('/api/clips/:id/platform-pair',(req,res)=>{
 const c=get(req.params.id,'clip');
 if(!c||c.trashedAt)return res.sendStatus(404);
 if(req.body?.revision!==c.revision)return res.status(409).json({error:'Herlaad de montage en probeer opnieuw.'});
 const source=get(c.sourceId,'source');
 if(!source||!fs.existsSync(source.file))return res.status(400).json({error:'Bron ontbreekt.'});
 const clips=require('./lib/platform-edit').variants(c,source.transcript||localLines(source),source);
 for(const item of clips)save('clip',item);
 res.json({ids:clips.map(item=>item.id)});
});
const youtubeCut=require('./lib/youtube-cut').create({db,get,save});
app.get('/api/clips/:id/youtube-copy',youtubeCut.plan);
app.post('/api/clips/:id/duplicate',(req,res)=>{
 if(req.body?.target!==undefined||req.body?.omitMusic!==undefined)return youtubeCut.copy(req,res);
 const original=get(req.params.id,'clip');
 if(!original||original.trashedAt)return res.sendStatus(404);
 const copy={...original,id:crypto.randomUUID(),title:(original.title||'Clip').slice(0,110)+' (kopie)',created:new Date().toISOString(),revision:1,favorite:false};
 delete copy.autoGenerated;delete copy.analysisJobId;delete copy.export;delete copy.preview;delete copy.editorialFeedback;
 const copied=[];
 try{
  if(original.export){
   for(const [key,file] of Object.entries({file:original.export.file,thumbnail:original.export.thumbnail})){
    const name=key==='file'?'clip-'+copy.id+'-1.mp4':copy.id+'-1.jpg';
    fs.copyFileSync(path.join(DATA,'exports',file),path.join(DATA,'exports',name));
    copied.push([key,name]);
   }
   copy.export={...original.export,...Object.fromEntries(copied),artifact:crypto.randomUUID(),revision:original.export.revision===original.revision?1:0};
   if(copy.export.inspection)copy.export.inspection={...copy.export.inspection,revision:copy.export.revision};
   delete copy.export.delivery;
  }
  save('clip',copy);
 }catch(error){
  for(const [,name] of copied)fs.rmSync(path.join(DATA,'exports',name),{force:true});
  throw error;
 }
 res.status(201).json(copy);
});
app.post('/api/mine/purge',(req,res)=>{
 const {id,confirm,versions:expected}=req.body||{};
 if(!id||typeof id!=='string'||confirm!==id||!get('mine:'+id,'mine-visibility')?.hidden)
  return res.status(400).json({error:'Verplaats dit item eerst naar de prullenbak en bevestig het verwijderen.'});
 const source=get(id,'source');
 if(!source&&!get(id,'discovery-link'))return res.sendStatus(404);
 const projects=source?all('clip'):[],children=projects.filter(c=>c.sourceId===id);
 if(JSON.stringify(expected)!==JSON.stringify(children.map(c=>c.id+'@'+c.revision).sort()))
  return res.status(409).json({error:'Montages gewijzigd. Vernieuw de pagina.'});
 if(source?.liveWindow){
  const monitorId=source.liveWindow.monitorId;
  if(children.length||monitors.has(monitorId)||activeLiveRecords.has(monitorId)||!liveRetention.canDiscard(source))
   return res.status(409).json({error:'Bewaar deze liveopname zolang de stream, een clip of een terugkijkmoment die gebruikt.'});
 }
 if(source&&(source.temporary||proxies.has(id)||all('job').some(j=>j.sourceId===id&&['running','queued','waiting'].includes(j.status))))
  return res.status(409).json({error:'Wacht tot de bronverwerking klaar is.'});
 if(source&&(versions.usesSource(id)||projects.some(c=>c.sourceId!==id&&require('./lib/layers').usesSource(c,id))))
  return res.status(409).json({error:'Een andere montage of eerdere versie gebruikt deze opname als tussenbeeld. Bewaar de opname om die versie te kunnen herstellen.'});
 purgeClips(children.map(c=>c.id),{id,source});
 res.json({id});
});
function purgeClips(ids,mine=null){
 if(!mine&&(!Array.isArray(ids)||!ids.length||ids.length>250||ids.some(id=>typeof id!=='string')))throw Error('Kies 1–250 clips.');
 const clips=[...new Set(ids)].map(id=>get(id,'clip'));
 if(all('submission').some(j=>ids.includes(j.clip)&&(j.running||j.waiting)))throw Error('Wacht tot de upload klaar is.');
 if(!mine&&clips.some(c=>!c?.trashedAt))throw Error('Alle clips moeten in de prullenbak staan.');
 if(all('job').some(job=>['queued','running'].includes(job.status)&&clips.some(c=>job.clipIds.includes(c.id)||(job.sourceId===c.sourceId&&job.type!=='export')))){
  throw Error('Wacht tot de clipverwerking klaar is.');
 }
 const dir=path.join(DATA,'exports');
 const prefixes=clips.flatMap(c=>[c.id+'-','clip-'+c.id+'-','captions-'+c.id+'-','preview-clip-'+c.id+'-']);
 const files=fs.readdirSync(dir).filter(name=>prefixes.some(prefix=>name.startsWith(prefix)));
 const paths=files.map(name=>path.join(dir,name));
 const details=require('./lib/context-video').purgeable(ids,{db,all,DATA});
 paths.push(...details.map(a=>a.file));
 if(mine?.source){
  const {id,file,localThumbnail}=mine.source;
  if(!/^[a-f0-9-]{36}$/i.test(id))throw Error('Ongeldige bron-ID.');
  if(file&&fs.existsSync(file)){
   if(path.dirname(path.resolve(file))!==path.join(DATA,'uploads')||!fs.lstatSync(file).isFile())throw Error('Deze bron valt buiten de lokale uploads.');
   if(!all('source').some(s=>s.id!==id&&s.file&&path.resolve(s.file)===path.resolve(file)))paths.push(file);
  }
  if(localThumbnail===id+'.jpg')paths.push(path.join(dir,localThumbnail));
  paths.push(path.join(DATA,'tmp','browser-'+id+'.mp4'),browserFile(id));
 }
 const stage=fs.mkdtempSync(path.join(DATA,'tmp','purge-'));
 const moved=[];
 try{
  db.exec('BEGIN IMMEDIATE');
  try{
   for(const file of paths){
    if(!fs.existsSync(file))continue;
    const dest=path.join(stage,String(moved.length));
    fs.renameSync(file,dest);moved.push({file,dest});
   }
   if(mine){
    const drop=db.prepare('DELETE FROM records WHERE kind=? AND id=?');
    drop.run('mine-visibility','mine:'+mine.id);
    drop.run(mine.source?'source':'discovery-link',mine.id);
    if(mine.source)for(const t of all('transcript',mine.id))drop.run('transcript',t.id);
   }
   for(const c of clips){
    versions.purge(c.id);
    db.prepare("DELETE FROM records WHERE kind='clip' AND id=?").run(c.id);
   }
   for(const rec of details)db.prepare("DELETE FROM records WHERE kind='context-video' AND id=?").run(rec.id);
   db.exec('COMMIT');
  }catch(error){
   db.exec('ROLLBACK');
   for(const {file,dest} of moved)fs.renameSync(dest,file);
   throw error;
  }
  if(mine?.source)liveRetention.release(mine.id);
  void montageReview.sweep({purge:clips.map(c=>c.id)}).catch(()=>{});
  for(const {dest} of moved)fs.rmSync(dest,{force:true});
 }finally{
  if(!fs.readdirSync(stage).length)fs.rmdirSync(stage);
 }
 return clips.map(c=>c.id);
}
app.post('/api/clips/purge',(req,res)=>{
 if(!Array.isArray(req.body.ids)||JSON.stringify(req.body.confirm)!==JSON.stringify(req.body.ids))return res.status(400).json({error:'Bevestig definitieve verwijdering.'});
 res.json({ids:purgeClips(req.body.ids)});
});
app.post('/api/clips/:id/purge',(req,res)=>{
 if(!get(req.params.id,'clip')?.trashedAt)return res.sendStatus(404);
 if(req.body.confirm!==req.params.id)return res.status(400).json({error:'Bevestig definitieve verwijdering.'});
 res.json({id:purgeClips([req.params.id])[0]});
});
app.get('/api/sources/:id/thumbnail',(req,res)=>{const s=get(req.params.id,'source');if(!s?.localThumbnail)return res.sendStatus(404);res.sendFile(path.join(DATA,'exports',s.localThumbnail));});
app.get('/api/sources/:id/download',async(req,res)=>{
 const s=get(req.params.id,'source');
 if(!s?.media||!fs.existsSync(s.file))return res.status(404).json({error:'Bestand ontbreekt. Koppel het opnieuw in Mijn clips.'});
 const info=await media.verifyDownload(s.file);
 const suffix=path.extname(s.file).toLowerCase();
 const type=info.format==='video/webm'&&suffix==='.mkv'?'video/x-matroska':
  info.format==='video/mp4'&&suffix==='.mov'?'video/quicktime':info.format;
 const ext={'video/webm':'.webm','video/x-msvideo':'.avi','video/x-matroska':'.mkv','video/quicktime':'.mov'}[type]||'.mp4';
 const title=String(s.title||s.name||'video').replace(/\.[a-z0-9]{2,5}$/i,'').replace(/[^a-zA-Z0-9_-]+/g,'-').slice(0,90);
 res.set('X-Content-Type-Options','nosniff').type(type).download(s.file,'Clipverse-'+title+ext);
});
app.get('/api/sources/:id/video',(req,res)=>{const s=get(req.params.id,'source');if(!s)return res.sendStatus(404);
 if(req.query.browser==='1')return res.type('video/mp4').sendFile(browserFile(s.id));
 const type=s.media.format||(/\.webm$/i.test(s.name)?'video/webm':/\.mov$/i.test(s.name)?'video/quicktime':'video/mp4');
 res.type(type).sendFile(s.file);});
function montageSource(id){
 const source=get(id,'source');
 if(!source || source.temporary)throw Error('Kies een opgeslagen videobron.');
 return source;
}
function montageMusic(id){
 if(!id)return null;
 const music=get(id,'music');
 if(!music)throw Error('Kies een opgeslagen muziektrack.');
 return music;
}
require('./lib/sound-library').register(app,{get,save,DATA});
const publicMusic=({file,...music})=>music;
const remeasureMusic=require('./lib/track-analysis').create({get,save,enqueue,readMusic:cinematic.readMusic});
app.post('/api/cinematic/music/:id/analyze',async(req,res)=>{
 const abort=new AbortController();
 res.once('close',()=>{if(!res.writableEnded)abort.abort()});
 const measured=await remeasureMusic(req.params.id,abort.signal);
 res.json(publicMusic(measured));
});
app.get('/api/cinematic/music',(req,res)=>res.json(all('music').sort(newest).map(publicMusic)));
app.get('/api/cinematic/music/:id',(req,res)=>{
 const music=montageMusic(req.params.id);
 res.type(music.name.match(/\.(wav|mp3|flac|ogg|aac|m4a|mp4)$/i)?.[1]||'application/octet-stream').sendFile(music.file);
});
app.post('/api/cinematic/music',upload.single('music'),async(req,res)=>{
 if(!req.file)throw Error('Kies eerst een lokaal muziekbestand.');
 try{
  const measured=await enqueue(()=>cinematic.readMusic(req.file.path,undefined,{effect:req.body.use==='effect'}));
  const music={id:crypto.randomUUID(),file:req.file.path,name:req.file.originalname,created:new Date().toISOString(),...measured};
  save('music',music);
  res.status(201).json(publicMusic(music));
 }catch(error){await fsp.rm(req.file.path,{force:true});throw error;}
});
app.post('/api/cinematic/suggest',async(req,res)=>{
 const source=montageSource(req.body.sourceId),music=montageMusic(req.body.musicId);
 const abort=new AbortController();
 res.on('close',()=>abort.abort());
 let captionWarning;
 try{
  const draft=await enqueue(()=>cinematic.suggest(source,req.body,music,abort.signal,async(from,to)=>{
   if(!req.body.asr || !source.media.audio)return [];
   try{
    const {data}=await media.run(['-ss',String(from),'-i',source.file,'-t',String(to-from),
     '-vn','-ac','1','-ar','16000','-f','f32le','pipe:1'],undefined,2*1024**2,undefined,abort.signal);
    const {samples}=media.audioFeatures(data);
    const warnings=[];
    const segments=await transcribe(samples,null,'auto',warnings);
    return segments.filter(segment=>!sparseSegment(segment)).map(segment=>({
     ...segment,start:segment.start+from,end:segment.end+from,
     words:segment.words?.map(word=>({...word,start:word.start+from,end:word.end+from}))
    }));
   }catch(error){
    abort.signal.throwIfAborted();
    if(error.code==='CLIPVERSE_STORAGE')throw error;
    captionWarning='Whisper kon dit fragment niet transcriberen. Voeg ondertitels handmatig toe.';
    return [];
   }
  }));
  if(req.body.framing && faces.available() && draft.shots.length>1){
   await enqueue(async()=>{
    for(const shot of draft.shots){
     abort.signal.throwIfAborted();
     try{
      const midpoint=(shot.start+shot.end)/2;
      const frames=await faces.track(source.file,source.media,Math.max(shot.start,midpoint-.4),
       Math.min(shot.end,midpoint+.4),abort.signal,true,3);
      const heights=frames?.flatMap(frame=>frame.faces.length===1 ? [frame.faces[0].h] : []) || [];
      if(heights.length && heights.length>=frames.length*.67){
       const size=heights.sort((a,b)=>a-b)[Math.floor(heights.length/2)];
       if(size>=.36)shot.framing='Close-up';
       if(size<=.20)shot.framing='Ruimer beeld';
      }
     }catch(error){
      abort.signal.throwIfAborted();
      if(error.code==='CLIPVERSE_STORAGE')throw error;
     }
    }
   });
  }
  res.json({...draft,captionWarning});
 }catch(error){if(!abort.signal.aborted)throw error;}
});
function startCinematic(job,source){
 job.status='queued';
 delete job.error;
 event(job,'Wachtrij','Cinematic Beat Edit ingepland.',0);
 schedule(job,async signal=>{
  job.status='running';
  event(job,'Montage opbouwen','Shotvolgorde, kleuren, ondertitels en audiomix voorbereiden.',10);
  const music=montageMusic(job.musicId);
  const parent=path.join(DATA,'tmp');
  const dir=await fsp.mkdtemp(path.join(parent,'cinematic-'));
  try{
   const output=await cinematic.render(source,music,job.plan,dir,signal,
    ()=>event(job,'Renderen','Montage en audiomix encoderen.',35));
   event(job,'Controleren','Gerenderde MP4 controleren.',90);
   const result=await media.probe(path.join(dir,'montage.mp4'),signal);
   if(result.width!==output.width || result.height!==output.height || !result.audio ||
     Math.abs(result.duration-job.plan.duration)>.25)throw Error('De export wijkt af van de montagetijdlijn.');
   signal.throwIfAborted();
   await fsp.rename(path.join(dir,'montage.mp4'),path.join(DATA,'exports',job.id+'-cinematic.mp4'));
   job.result={...output,duration:result.duration};
   job.status='done';
   event(job,'Gereed','Preview en MP4-download beschikbaar.',100);
  }finally{await removeScratch(parent,dir);}
 });
}
app.get('/api/cinematic/renders',(req,res)=>res.json(all('job').filter(job=>job.type==='cinematic').sort(newest)));
app.post('/api/cinematic/renders',(req,res)=>{
 const source=montageSource(req.body.sourceId),music=montageMusic(req.body.musicId);
 const plan=cinematic.prepare(source,req.body,music);
 if(all('job').some(job=>job.type==='cinematic'&&job.sourceId===source.id&&['queued','running'].includes(job.status))) {
  return res.status(409).json({error:'Voor deze bron loopt al een montagerender.'});
 }
 const job=newJob({type:'cinematic',sourceId:source.id,title:'Cinematic Beat Edit · '+source.name,musicId:music?.id,plan});
 startCinematic(job,source);
 res.status(202).json(job);
});
app.get('/api/cinematic/renders/:id/:asset',(req,res)=>{
 const job=get(req.params.id,'job');
 if(job?.type!=='cinematic'||job.status!=='done'||!['video','download'].includes(req.params.asset))return res.sendStatus(404);
 const file=path.join(DATA,'exports',job.id+'-cinematic.mp4');
 if(req.params.asset==='download')return res.download(file,'CLIPVERSE-Cinematic.mp4');
 res.type('mp4').sendFile(file);
});
app.get('/api/clips/:id/frame-times',async(req,res)=>{
 const clip=get(req.params.id,'clip'),{view,v,artifact}=req.query;
 if(!clip||clip.trashedAt)return res.sendStatus(404);
 const source=get(clip.sourceId,'source');
 let file,duration;
 if(view==='source'||view==='browser'){
  if(!source)return res.sendStatus(404);
  file=view==='browser'?browserFile(source.id):source.file;
  duration=source.media?.duration;
 }else if(view==='preview'||view==='export'){
  const asset=clip[view];
  if(!asset||view==='preview'&&asset.revision!==clip.revision||v!==String(asset.revision)||
     artifact!==(asset.artifact??''))return res.status(409).json({error:'De weergave is gewijzigd. Open de video opnieuw.'});
  file=path.join(DATA,'exports',asset.file);
  duration=asset.media?.duration??asset.duration;
 }else return res.sendStatus(400);
 const at=Number(req.query.at);
 if(!Number.isFinite(at)||at<0||!Number.isFinite(duration)||at>duration+.1)return res.sendStatus(400);
 const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),4000);
 res.on('close',()=>controller.abort());
 try{
  const result=await require('./lib/frame-times').frameTimes(file,at,duration,controller.signal);
  if(!res.destroyed)res.set('Cache-Control','no-store').json(result);
 }catch{
  if(!res.destroyed)res.status(422).json({error:'Kan de beeldtijd niet bepalen. Controleer of de video beschikbaar is.'});
 }finally{clearTimeout(timeout)}
});
app.get('/api/sources/:id/frame',(req,res,next)=>{
 const source=get(req.params.id,'source'),at=Number(req.query.at);
 if(!source)return res.sendStatus(404);
 if(!Number.isFinite(at)||at<0||at>=source.media.duration)return res.sendStatus(400);
 const controller=new AbortController();
 res.on('close',()=>controller.abort());
 return media.run(['-ss',String(at),'-i',source.file,'-frames:v','1','-vf','scale=160:-2','-f','image2pipe','-c:v','mjpeg','pipe:1'],undefined,1024**2,undefined,controller.signal)
  .then(result=>res.set('Cache-Control','private, max-age=86400').type('jpeg').send(result.data))
  .catch(error=>{if(!controller.signal.aborted)next(error);});
});
app.get('/api/sources/:id/waveform',async(req,res)=>{
 const source=get(req.params.id,'source');
 if(!source)return res.sendStatus(404);
 const from=Number(req.query.from),to=Number(req.query.to);
 if(!Number.isFinite(from)||!Number.isFinite(to)||from<0||to<=from||to>source.media.duration||to-from>180.01)return res.sendStatus(400);
 if(!source.media.audio)return res.json({peaks:[]});
 const controller=new AbortController();
 res.on('close',()=>controller.abort());
 try{
  const {data}=await media.run(['-ss',String(from),'-i',source.file,'-t',String(to-from),'-vn','-ac','1','-ar','8000','-f','s16le','pipe:1'],undefined,2*1024**2,undefined,controller.signal);
  const count=240, stride=Math.max(2,Math.ceil(data.length/2/count)*2);
  const peaks=Array.from({length:count},(_,i)=>{
   let peak=0;
   for(let p=i*stride;p<Math.min(data.length-1,(i+1)*stride);p+=2)peak=Math.max(peak,Math.abs(data.readInt16LE(p)));
   return peak/32768;
  });
  res.set('Cache-Control','private, max-age=86400').json({peaks});
 }catch(error){if(!controller.signal.aborted)throw error;}
});
function recordDownload(ids){for(const id of ids){const c=get(id,'clip');if(c){c.protected=true;save('clip',c);}}save('download',{id:crypto.randomUUID(),ids,created:new Date().toISOString()});}
const watermarkFile=id=>path.join(DATA,'exports','watermark-'+id+'.mp4');
const watermarkTaskId=id=>'watermark-task:'+id;
function startWatermark(job,source){
 job.status='queued';delete job.error;save('job',job);
 schedule(job,async signal=>{
  const task=get(watermarkTaskId(job.id),'watermark-task');
  if(!task)throw Error('Watermerkinstellingen ontbreken.');
  const file=watermarkFile(job.id);
  job.status='running';job.started=new Date().toISOString();
  event(job,'Watermerk','Controlepreview renderen.');
  try{
   const attribution=get(task.attributionId,'source')||source;
   const result=await watermark.render(source,task.edits,file,signal,attribution);
   const info=await media.probe(file,signal);
   signal.throwIfAborted();
   save('watermark-task',{...task,info});
   job.encoder=result.encoder;job.status='done';event(job,'Gereed','Controlepreview en aparte MP4 zijn beschikbaar.',100);
  }finally{
   if(job.status!=='done')await fsp.rm(file,{force:true});
  }
 });
}
app.post('/api/watermark/logo',upload.single('logo'),async(req,res,next)=>{
 try{
  if(!req.file||req.file.size>8*1024**2)throw Error('Kies een PNG-logo van maximaal 8 MiB.');
  const fd=await fsp.open(req.file.path,'r');
  const header=Buffer.alloc(24);
  try{await fd.read(header,0,24,0);}finally{await fd.close();}
  if(header.subarray(0,8).toString('hex')!=='89504e470d0a1a0a'||header.toString('ascii',12,16)!=='IHDR'||
   [header.readUInt32BE(16),header.readUInt32BE(20)].some(size=>size<1||size>4096))throw Error('Gebruik een geldig PNG-logo tot 4096 × 4096 pixels.');
  const id=crypto.randomUUID();
  save('watermark-logo',{id,file:req.file.path,name:req.file.originalname});
  res.status(201).json({id,name:req.file.originalname});
 }catch(error){if(req.file)await fsp.rm(req.file.path,{force:true});next(error);}
});
app.post('/api/watermark/renders',(req,res)=>{
 const attribution=get(req.body.attributionId||req.body.sourceId,'source');
 const source=get(req.body.sourceId,'source');
 if(!source||source.temporary||!attribution||attribution.temporary)return res.sendStatus(404);
 if(source.id!==attribution.id&&req.body.authorized!==true)throw Error('Bevestig dat je de schone bron als vervanging mag gebruiken.');
 const logo=req.body.logoId&&get(req.body.logoId,'watermark-logo');
 if(req.body.logoId&&!logo)throw Error('Logo is niet beschikbaar.');
 const edits=watermark.settings(req.body,source,logo);
 const job=newJob({type:'watermark',sourceId:source.id,name:attribution.name});
 const {operation,start,end,width,height,frames,logoId,logoName,logoX,logoY,logoSize,logoOpacity,logoStart,logoEnd}=req.body;
 save('watermark-task',{id:watermarkTaskId(job.id),copyId:crypto.randomUUID(),edits,attributionId:attribution.id,
  doc:{operation,start,end,width,height,frames,logoId,logoName,logoX,logoY,logoSize,logoOpacity,logoStart,logoEnd,sourceId:source.id,attributionId:attribution.id,authorized:false}});
 startWatermark(job,source);
 res.status(202).json(job);
});
app.get('/api/watermark/renders/:id/:asset',(req,res)=>{
 const job=get(req.params.id,'job');
 if(job?.type!=='watermark'||job.status!=='done')return res.sendStatus(404);
 const file=watermarkFile(job.id);
 if(req.params.asset==='video')return res.sendFile(file);
 if(req.params.asset==='download')return res.download(file,'clipverse-watermerk-'+job.id+'.mp4');
 res.sendStatus(404);
});
app.post('/api/watermark/renders/:id/project',(req,res)=>{
 const job=get(req.params.id,'job'), task=get(watermarkTaskId(req.params.id),'watermark-task');
 if(job?.type!=='watermark'||job.status!=='done'||!task?.info)return res.sendStatus(404);
 const existing=get(task.copyId,'source');
 if(existing)return res.json({id:existing.id});
 const attribution=get(task.attributionId,'source'), input=get(job.sourceId,'source');
 if(!attribution||!input)return res.sendStatus(404);
 const {name,platform,creator,originalUrl,url,published,attributionUrl}=attribution;
 const item={id:task.copyId,attributionUrl,name:name+' · Watermerk-kopie',platform,creator,originalUrl,url,published,
  file:watermarkFile(job.id),created:new Date().toISOString(),media:task.info,watermark:task.doc,
  watermarkParent:input.id,attributionSourceId:attribution.id};
 save('source',item);
 res.status(201).json({id:item.id});
});
require('./lib/selection-download').register(app,{DATA,get,recordDownload});
app.get('/api/clips/:id/:asset',(req,res)=>{
 const c=get(req.params.id,'clip'),{asset}=req.params;
 if(!c?.export||c.trashedAt||!['thumbnail','video','download','last-export'].includes(asset))return res.sendStatus(404);
 if(req.query.artifact!==undefined&&(req.query.artifact!==(c.export.artifact??'')||req.query.v!==String(c.export.revision)))
  return res.status(409).send('Deze export is vervangen.');
 if(!['thumbnail','last-export'].includes(asset)&&c.export.revision!==c.revision)
  return res.status(409).send('Export behoort bij eerdere revisie.');
 const file=asset==='thumbnail'?c.export.thumbnail:c.export.file;
 if(asset==='video'&&req.query.review!==undefined){
  res.set('Cache-Control','no-store');
  const stat=fs.lstatSync(path.join(DATA,'exports',file),{throwIfNoEntry:false});
  if(!preflight.matchesPlayback(c,stat,req.query.review))return res.status(409).send('Deze export is vervangen. Controleer de nieuwe versie.');
 }
 if(asset==='download'){
  res.on('finish',()=>{if(res.statusCode===200)recordDownload([c.id]);});
  res.download(path.join(DATA,'exports',file));
 }else res.sendFile(path.join(DATA,'exports',file));
});
app.use((err,req,res,next)=>{
 if(res.headersSent)return next(err);
 if(err.status===416){
  if(err.headers?.['Content-Range'])res.set('Content-Range',err.headers['Content-Range']);
  return res.status(416).end();
 }
 if(err.status===404||err.code==='ENOENT')return res.status(404).type('json').json({error:'Bestand niet gevonden.'});
 res.status(err.code==='CLIPVERSE_STORAGE'?507:400).type('json').json({error:err.message});
});
let recovery;
function recover(updating=false){
 return recovery??=recoverState(updating);
}
async function recoverState(updating){
 sourceRetention.recover();
 if(!updating){
  await montageReview.sweep({starting:true}).catch(()=>{});
  for(const entry of await fsp.readdir(rolling,{withFileTypes:true})){
   if(entry.isDirectory()&&/^hls-[a-zA-Z0-9]+$/.test(entry.name))await removeScratch(rolling,path.join(rolling,entry.name));
  }
  const liveScratch=path.join(DATA,'tmp','live-analysis');
  const liveFiles=new Set(all('source').filter(source=>source.temporary).map(source=>source.file));
  for(const entry of await fsp.readdir(liveScratch,{withFileTypes:true})){
   if(!entry.isFile()||!/^[a-f0-9-]{36}\.mp4$/.test(entry.name))continue;
   const file=path.join(liveScratch,entry.name);
   if(!liveFiles.has(file))await fsp.rm(file,{force:true});
  }
 }
 for(const job of all('job')){
  if(!['queued','running'].includes(job.status))continue;
  if(job.callback&&job.type==='analyze'){callbacks.start(job);continue;}
  if(job.archiveStory&&job.type==='montage'){archiveMontage.start(job);continue;}
  const source=get(job.sourceId,'source');
  if(source?.temporary&&!fs.existsSync(source.file)){
   const archive=path.join(DATA,'uploads',source.id+'.mp4');
   if(fs.existsSync(archive)){source.file=archive;delete source.temporary;save('source',source);}
  }
  if(source && job.type==='montage' && fs.existsSync(source.file)){
   job.status='queued';save('job',job);montageReview.start(job);
  }else if(source && job.type==='watermark' && fs.existsSync(source.file)){
   startWatermark(job,source);
  }else if(source && job.type==='cinematic' && fs.existsSync(source.file)){
   startCinematic(job,source);
  }else if(source && ['analyze','url','live'].includes(job.type) && fs.existsSync(source.file)){
   job.status='queued';save('job',job);
   schedule(job,signal=>job.type==='live'?processLiveJob(job,source,signal):afterImport(job,source,signal),false);
  }else if(job.type==='url'&&job.url){
   startUrlJob(job);
  }else{
   job.status='failed';job.error='Applicatie herstart. Start de taak opnieuw.';save('job',job);
  }
 }
 for(const monitor of all('monitor')){
  const pending=get('resume-'+monitor.id,'restart-monitor');
  const action=monitorResume.restore(monitor,pending,updating&&lifecycle?.previousInstance);
  if(pending)db.prepare("DELETE FROM records WHERE kind='restart-monitor' AND id=?").run('resume-'+monitor.id);
  if(action==='handoff')monitorStatus(monitor,'waiting','Opnieuw verbinden na herstart.');
  else if(action==='watchlist')monitorStatus(monitor,'waiting','Wacht op een vrije opnameplek.');
  else if(action==='expired')monitorStatus(monitor,'done','Monitoringduur verstreken.');
  else if(action==='interrupted'){
   monitor.enabled=false;
   monitor.finishedAt=Date.parse(monitor.updated)||Date.now();
   monitorStatus(monitor,'interrupted','Applicatie herstart.');
  }
 }
 restoreWatchlist();
}
function createServer(){
 return require('node:http').createServer({requestTimeout:0},app);
}
async function startManaged(options){
 lifecycle=options;
 ready=false;
 liveFive.startup(options.updating);
 await recover(options.updating);
 ready=true;
 if(!testRun&&!process.env.CLIPVERSE_TEST_DATA){
  let nextTrend=0;
  const tick=()=>{if(ready&&!restart.stopping()){
   if(Date.now()>nextTrend&&get('live-five','live-five')?.until>Date.now()){
    nextTrend=Date.now()+30*60000;
    void refreshTrends('auto').catch(e=>console.warn('Trends',e.message));
   }
   void liveFive.tick();void five.tick().catch(e=>console.warn('Meetmoment',e.message))}};
  tick();setInterval(tick,60000).unref();
 }
 // Catch exports made by the previous running version exactly once.
 if(desktopRoot){
  const marker=path.join(DATA,'desktop-library.pending');
  if(fs.existsSync(marker)){
   const sources=new Map(all('source').map(s=>[s.id,s]));
   const {archive}=require('./lib/desktop-library');
   for(const clip of all('clip')){
    try{await archive(desktopRoot,path.join(DATA,'exports'),clip,sources.get(clip.sourceId))}
    catch(error){if(error.code!=='ENOENT'){console.warn('Bureaubladmap niet bijgewerkt',error.code);return}}
   }
   await fsp.unlink(marker).catch(()=>{});
  }
 }
}
module.exports={app,db,recover,createServer,startManaged};
