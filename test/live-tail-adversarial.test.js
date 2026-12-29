'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const vm=require('node:vm'),crypto=require('node:crypto');
const {DatabaseSync}=require('node:sqlite');
const ingest=require('../lib/ingest');
const retention=require('../lib/live-retention'),liveRecovery=require('../lib/live-recovery');
const liveReview=require('../lib/live-review'),monitorResume=require('../lib/monitor-resume');
const code=fs.readFileSync(require.resolve('../server.js'),'utf8');
function slice(from,to){
 const a=code.indexOf(from),b=code.indexOf(to,a+1);
 assert.ok(a>=0&&b>a,from);
 return code.slice(a,b);
}

// Only run the required server functions. No listener, provider or decoder.
function fixture(t){
 const DATA=fs.mkdtempSync(path.join(os.tmpdir(),'cv-tail-races-'));
 const db=new DatabaseSync(':memory:');
 t.after(()=>{db.close();fs.rmSync(DATA,{recursive:true,force:true})});
 const rolling=path.join(DATA,'tmp','rolling'),scratch=path.join(DATA,'tmp','live-analysis');
 fs.mkdirSync(rolling,{recursive:true});fs.mkdirSync(scratch);
 const dir=fs.mkdtempSync(path.join(rolling,'hls-'));
 db.exec('CREATE TABLE records (id TEXT PRIMARY KEY,kind TEXT,body TEXT)');
 const get=(id,kind)=>JSON.parse(db.prepare('SELECT body FROM records WHERE kind=? AND id=?').get(kind,id)?.body||'null');
 const all=kind=>db.prepare('SELECT body FROM records WHERE kind=?').all(kind).map(r=>JSON.parse(r.body));
 const save=(kind,r)=>db.prepare('INSERT OR REPLACE INTO records VALUES (?,?,?)').run(r.id,kind,JSON.stringify(r));
 const drop=(kind,id)=>db.prepare('DELETE FROM records WHERE kind=? AND id=?').run(kind,id);
 const context=vm.createContext({DATA,db,get,save,all,drop,rolling,crypto,path,fs,fsp:fs.promises,
  analysisClock:require('../lib/analysis-clock'),
  require:key=>{assert.equal(key,'./lib/live-context');return require('../lib/live-context')},
  liveRecovery,retention,monitorResume,AbortController,AbortSignal,activeAnalysis:new Map(),
  controllers:new Map(),monitors:new Map(),liveAudience:new Map(),broadcasts:new Map(),
  liveFive:{exclude(){}},app:{post(_,handler){context.stop=handler}},
  lifecycle:{instance:'worker-a'},scanController:null,optionsFor:o=>o,conflict:()=>false,
  positions:{clear(){}},adjacentWindows:()=>[],settings:{channels:1},disk:{check(){}},
  resources:{monitoringClock:()=>({signal:new AbortController().signal,close(){}}),
   network:{startCapture:()=>({release(){}})}},
  async removeScratch(parent,folder){
   assert.equal(parent,rolling);assert.equal(path.dirname(folder),rolling);
   await fs.promises.rm(folder,{recursive:true,force:true});
  }});
 vm.runInContext([
  slice('function event(job,','const ordering='),
  slice('function newJob(','const {relevantCut,'),
  slice('async function analyze(job,','async function syncWords('),
  slice('function monitorStatus(','const reviewShelf='),
  slice('const activeLiveRecords=',"const retention=require('./lib/live-retention')"),
  slice('async function monitorStream(','function launchMonitor('),
  slice("app.post('/api/monitors/:id/stop'","app.get('/story-title.js'")
 ].join('\n'),context);
 const load=overrides=>retention.create({DATA,db,get,save,all,drop,newJob:context.newJob,...overrides});
 context.liveRetention=load();
 context.reviewShelf=liveReview.shelf({DATA,db,get,save,all,release:id=>context.liveRetention.release(id)});
 const parts=[['part-000000.mp4',0,10],['part-000001.mp4',10,20]];
 for(const [name] of parts)fs.writeFileSync(path.join(dir,name),name);
 const timeline=context.liveRetention.session(dir,0);
 function pin(handoff=true){
  const id=crypto.randomUUID(),file=path.join(scratch,id+'.mp4');
  const snapshot=path.join(dir,crypto.randomUUID()+'.mp4');
  fs.writeFileSync(snapshot,id);
  const source={id,file,temporary:true,name:'offline',liveWindow:{
   monitorId:'m',captureId:'capture',start:0,end:20,final:true,handoff}};
  const job=timeline.pin(source,parts,{snapshot,options:{fastLive:true}});
  return {source,job};
 }
 return {context,get,save,all,pin,load,dir,parts,timeline,DATA};
}

test('a transient storage failure keeps the registered handoff available to the existing retry loop',async t=>{
 const {context,get,pin}=fixture(t),{job,source}=pin();
 context.disk.check=()=>{throw Object.assign(Error('quota'),{code:'CLIPVERSE_STORAGE'})};
 await context.processLiveJob(job,source,new AbortController().signal);
 const failed=get(job.id,'job');
 assert.equal(failed.status,'failed');
 assert.equal(failed.analysisClock.workMs,0,'storage rejection happens before any analysis block');
 assert.equal(failed.errorCode,'CLIPVERSE_STORAGE');
 assert.ok(get(failed.sourceId,'source'),'retry needs a registered source');
 assert.equal(fs.readFileSync(source.file,'utf8'),source.id);
 assert.ok(get('context-'+source.id,'live-context'));
});

test('a review and an overlapping retained source survive cleanup after restart',t=>{
 const {context,get,save,pin,load,timeline,DATA,parts}=fixture(t);
 const prior=pin(false),tail=pin();
 for(const {job} of [prior,tail])save('job',{...job,status:'done'});
 save('live-review',{id:'review',sourceId:tail.source.id});
 timeline.close();
 context.liveRetention=load();
 const links=()=>fs.readdirSync(path.join(DATA,'live-context')).sort();
 assert.equal(links().length,2);
 context.reviewShelf.cleanup(tail.source);
 assert.ok(fs.existsSync(tail.source.file));
 context.reviewShelf.cleanup(prior.source);
 assert.equal(get(prior.source.id,'source'),null);
 assert.deepEqual(links().map(file=>fs.readFileSync(path.join(DATA,'live-context',file),'utf8')),parts.map(([name])=>name));
 context.reviewShelf.choose('review','dismiss');
 assert.equal(fs.existsSync(tail.source.file),false);
 assert.deepEqual(links(),[]);
});

for(const owner of ['clip','job'])test('a separate '+owner+' retaining the same source vetoes failed-tail cleanup',async t=>{
 const {context,get,save,pin}=fixture(t),{job,source}=pin();
 const row={id:'other',sourceId:source.id,...(owner==='job'?{status:'waiting'}:{revision:7})};
 save(owner,row);
 context.inspectSourceTracks=async()=>{throw Error('local analyzer unavailable')};
 await context.processLiveJob(job,source,new AbortController().signal);
 assert.equal(get(job.id,'job').status,'failed');
 assert.deepEqual(get(row.id,owner),row);
 assert.ok(get(source.id,'source'));
 assert.equal(fs.readFileSync(source.file,'utf8'),source.id);
 assert.equal(get('context-'+source.id,'live-context').parts.length,2);
});

test('out-of-order completion preserves an earlier gap, newer scans and connection downtime',t=>{
 const {get,save}=fixture(t);
 const epoch=Date.UTC(2026,1,1);
 const monitor={id:'m',url:'https://www.twitch.tv/fixture',captureId:'x',scans:3,
  capturedSeconds:120,analyzedSeconds:60,analysisGaps:[{start:10,end:15},{start:60,end:120}],
  archiveClock:{streamId:'1234',channel:'fixture',end:epoch-40000}};
 const track=liveRecovery.session({monitor,meta:{platform:'Twitch',broadcastId:'1234'},base:60,opened:epoch,save});
 track(true);
 monitor.capturedSeconds=160;
 retention.coverage(monitor,120,160,true);
 const complete=(id,start,end,recoveryFrom)=>{
  const source={id,broadcastId:'1234',liveWindow:{monitorId:'m',captureId:'x',
   start,end,estimatedStartedAt:epoch+(start-60)*1000,recoveryId:track.id,
   ...(recoveryFrom?{recoveryFrom,handoff:true}:{})}};
  const job={status:'done',sourceId:id,monitorId:'m',options:{fastLive:true}};
  liveRecovery.complete(job,source,monitor,{get,save});
 };
 complete('tail',60,120,100);
 complete('tail',60,120,100);
 assert.equal(monitor.recoveredSeconds,20);
 assert.deepEqual(get(track.id,liveRecovery.kind).items,[
  {reason:'connection',start:epoch-40000,end:epoch},{reason:'analysis',start:epoch,end:epoch+40000}]);
 complete('prefix',60,100);
 complete('prefix',60,100);
 assert.equal(monitor.analyzedSeconds,160);
 assert.equal(monitor.recoveredSeconds,60);
 assert.equal(monitor.missedSeconds,5);
 assert.equal(monitor.scans,5);
 assert.deepEqual(monitor.analysisGaps,[{start:10,end:15}]);
 assert.deepEqual(get(track.id,liveRecovery.kind).items,[{reason:'connection',start:epoch-40000,end:epoch}]);
});

test('a retained tail larger than the available local budget never starts remuxing',async t=>{
 const {dir,parts,load}=fixture(t);
 const bytes=parts.reduce((sum,[name])=>sum+fs.statSync(path.join(dir,name)).size,0);
 const session=load({
  check(nextBytes=0){
   if(nextBytes>bytes-1)throw Object.assign(Error('quota'),{code:'CLIPVERSE_STORAGE'});
  },
  media:{run:async()=>assert.fail('disk budget exceeded')}
 }).session(dir,0);
 await assert.rejects(session.handoff(parts,4,39,()=>assert.fail('unexpected handoff')),{code:'CLIPVERSE_STORAGE'});
 assert.ok(!fs.existsSync(path.join(dir,'tail.ffconcat')));
});

test('manual stop records the last complete rows while never authorizing queued analysis',async t=>{
 const {dir,parts}=fixture(t);
 fs.writeFileSync(path.join(dir,'parts.csv'),parts.map(p=>p.join(',')+'\n').join('')+'part-000002.mp4,20,29');
 let edge=10,appended=0;
 // Pre-aborted signals never reach the recorder spawn.
 await assert.rejects(ingest.capture({url:'https://fixture.invalid/list.m3u8',protocol:'m3u8'},dir,
  AbortSignal.abort(),60,()=>assert.fail('unexpected scan'),4,10,{
   restartReason:Error('restart'),progress:(_,end)=>{edge=end},
   timeline:{append:rows=>{appended+=rows.length},handoff:()=>assert.fail('unexpected handoff')}
  }),{name:'AbortError'});
 assert.equal(appended,2);
 assert.equal(edge,20);
});

// A Stop request already accepted before the restart barrier can still be
// reading its JSON body when the restart handler aborts the recorder.
for(const first of ['stop','restart'])test('accepted Stop survives a managed restart, '+first+' handled first',async t=>{
 const {context,get,save}=fixture(t);
 const monitor={id:'m',platform:'Twitch',url:'https://www.twitch.tv/fixture',watchlist:true,
  enabled:true,startedAt:Date.now(),options:{fastLive:true},status:'live'};
 save('monitor',monitor);
 const controller=new AbortController();
 context.monitors.set(monitor.id,controller);
 let acknowledged=false;
 const stop=()=>context.stop({params:{id:monitor.id}},{json:m=>{acknowledged=m.enabled===false}});
 context.ingest={
  async inspect(){return {meta:{platform:'Twitch',broadcastId:'1234',liveStatus:'live'},raw:{}}},
  async capture(){
   if(first==='stop')stop();
   context.interruptForRestart();
   if(first==='restart')stop();
  }
 };
 await context.monitorStream(monitor,controller.signal);
 assert.ok(acknowledged);
 const saved=get(monitor.id,'monitor'),ticket=get('resume-'+monitor.id,'restart-monitor');
 assert.equal(ticket,null);
 assert.equal(saved.enabled,false,'the active monitor must not overwrite an acknowledged Stop');
 assert.notEqual(monitorResume.restore(saved,ticket,'worker-a'),'watchlist');
});

test('Stop acknowledged while the final local copy is pending vetoes a new one-off job',async t=>{
 const {context,get,save,load,parts,all}=fixture(t);
 const monitor={id:'m',platform:'Twitch',url:'https://www.twitch.tv/fixture',watchlist:false,
  enabled:false,startedAt:Date.now(),options:{fastLive:true},status:'live'};
 save('monitor',monitor);
 const controller=new AbortController();
 context.monitors.set(monitor.id,controller);
 let acknowledged=false;
 context.liveRetention=load({media:{
  async run(args){
   fs.writeFileSync(args.at(-1),'local snapshot');
   context.stop({params:{id:monitor.id}},{json:m=>{acknowledged=m.status==='stopping'}});
  },
  async probe(){return {duration:20}}
 }});
 context.ingest={
  async inspect(){return {meta:{platform:'Twitch',broadcastId:'1234',liveStatus:'live'},
   raw:{url:'https://fixture.invalid/list.m3u8',protocol:'m3u8'}}},
  async capture(raw,dir,signal,...args){
   for(const [name] of parts)fs.writeFileSync(path.join(dir,name),name);
   fs.writeFileSync(path.join(dir,'parts.csv'),parts.map(p=>p.join(',')+'\n').join(''));
   context.interruptForRestart();
   assert.ok(signal.aborted);
   return ingest.capture(raw,dir,signal,...args);
  }
 };
 await context.monitorStream(monitor,controller.signal);
 assert.ok(acknowledged);
 assert.equal(get('resume-'+monitor.id,'restart-monitor'),null);
 assert.equal(all('job').length,0,'a late handoff must not defeat an acknowledged Stop');
 assert.equal(all('source').length,0);
 assert.equal(liveRecovery.list(all).length,1);
});
