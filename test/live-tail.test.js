'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),fsp=fs.promises,path=require('node:path'),os=require('node:os');
const vm=require('node:vm'),crypto=require('node:crypto');
const {DatabaseSync}=require('node:sqlite');
const ingest=require('../lib/ingest'),media=require('../lib/media'),retention=require('../lib/live-retention');
const liveRecovery=require('../lib/live-recovery'),monitorResume=require('../lib/monitor-resume');
const raw={url:'https://fixture.invalid/list.m3u8',protocol:'m3u8'};
const rows=n=>Array.from({length:n},(_,i)=>['part-'+String(i).padStart(6,'0')+'.mp4',10*i,10*i+10]);
const csv=parts=>parts.map(row=>row.join(',')).join('\n')+'\n';
const read=file=>fs.readFileSync(require.resolve('../'+file),'utf8');

function fixture(t){
 const DATA=fs.mkdtempSync(path.join(os.tmpdir(),'cv-live-tail-'));
 const rolling=path.join(DATA,'tmp','rolling');
 fs.mkdirSync(rolling,{recursive:true});
 fs.mkdirSync(path.join(DATA,'tmp','live-analysis'));
 const db=new DatabaseSync(':memory:');
 t.after(()=>{db.close();fs.rmSync(DATA,{recursive:true,force:true})});
 db.exec('CREATE TABLE records (id TEXT PRIMARY KEY,kind TEXT,body TEXT)');
 const all=kind=>db.prepare('SELECT body FROM records WHERE kind=?').all(kind).map(r=>JSON.parse(r.body));
 const get=(id,kind)=>JSON.parse(db.prepare('SELECT body FROM records WHERE id=? AND kind=?').get(id,kind)?.body||'null');
 const save=(kind,r)=>db.prepare('INSERT OR REPLACE INTO records VALUES (?,?,?)').run(r.id,kind,JSON.stringify(r));
 const drop=(kind,id)=>db.prepare('DELETE FROM records WHERE kind=? AND id=?').run(kind,id);
 const newJob=fields=>{
  const job={status:'queued',clipIds:[],...fields};
  save('job',job);return job;
 };
 const load=(check=()=>{})=>retention.create({DATA,db,get,save,all,newJob,drop,media,check});
 return {DATA,rolling,db,get,save,all,load};
}

test('managed restart saves the final 20 s once, then an actual local retry clears only its gap',async t=>{
 const f=fixture(t),{DATA,rolling,db,get,save,all,load}=f;
 const clip=path.join(DATA,'fixture.mp4');
 await media.run(['-f','lavfi','-i','color=blue:size=128x72:duration=10:rate=2',
  '-c:v','libx264','-bf','0','-threads','1',clip],undefined,undefined,DATA,undefined,true);
 const m={id:'monitor',platform:'Twitch',url:'https://www.twitch.tv/fixture',kind:'channel',startedAt:Date.now(),
  options:{fastLive:true,duration:26},broadcastId:'Twitch:1234',captureId:'capture-1',scans:3,
  capturedSeconds:2651.569277,analyzedSeconds:2651.569277,analysisGaps:[]};
 const meta={platform:'Twitch',url:m.url,broadcastId:'1234',liveStatus:'live',title:'Fixture'};
 const controller=new AbortController(),monitors=new Map([[m.id,controller]]);
 let scans=0,released=0,probes=0;
 const scheduled=[],server=read('server.js');
 // Exercise the real monitor callbacks, job recovery and SQLite journal.
 // The extractor and recorder are offline substitutes. The remux, probe,
 // hard links, replay of the queue and final cleanup use the real modules.
 const context=vm.createContext({...f,crypto,path,require:key=>require('../'+key),
  fs,fsp,AbortController,AbortSignal,monitors,liveRecovery,monitorResume,retention,
  sourceRetention:require('../lib/source-retention').create(f),
  lifecycle:{instance:'worker-a',previousInstance:'worker-a'},scanController:null,controllers:new Map(),
  liveAudience:new Map(),broadcasts:new Map(),settings:{channels:1},disk:{check(){}},
  liveRetention:load(),liveLane:{busy:()=>false},optionsFor:x=>x,conflict:()=>false,restoreWatchlist(){},
  resources:{monitoringClock:()=>({signal:new AbortController().signal,close(){}}),
   network:{startCapture:()=>({received(){},release(){released++},recovery:()=>({seconds:600})})}},
  monitorStatus(row,status,detail){Object.assign(row,{status,detail});save('monitor',row)},
  async removeScratch(parent,dir){assert.equal(path.dirname(dir),rolling);await fsp.rm(dir,{recursive:true,force:true})},
  schedule(job,work){scheduled.push({job,work})},
  async analyze(job,source){
   scans++;
   if(job.window.handoff){
    assert.equal((await media.probe(source.file)).duration,60);
    // Repeat an event already kept from the preceding window.
    source.reviewHints=[{start:22,end:42,peak:36,rank:75}];
   }
   job.status='done';save('job',job);
  },
  ingest:{
   async inspect(){probes++;return {meta,raw}},
   async capture(input,dir,signal,seconds,onWindow,size,step,controls){
    const parts=rows(6);
    for(const [name] of parts)fs.copyFileSync(clip,path.join(dir,name));
    const prefix=path.join(dir,crypto.randomUUID()+'.mp4');
    fs.copyFileSync(clip,prefix);
    controls.progress(40,40,{seconds:0,hold:null});
    await onWindow(prefix,0,40,false,0,parts.slice(0,4),false);
    // The final committed row has not reached the regular progress poll.
    // A torn row can have an apparently valid end time. Never use it.
    controls.progress(10,50,{seconds:0,hold:null});
    fs.writeFileSync(path.join(dir,'parts.csv'),csv(parts)+'part-000006.mp4,60,67');
    context.interruptForRestart();
    assert.equal(signal.aborted,true);
    // Pre-aborted before capture starts, so no HLS child can be launched.
    return ingest.capture(input,dir,signal,seconds,onWindow,size,step,controls);
   }
  }
 });
 context.reviewShelf=require('../lib/live-review').shelf({db,DATA,all,get,save,release:id=>context.liveRetention.release(id)});
 const slice=(a,b)=>server.slice(server.indexOf(a),server.indexOf(b,server.indexOf(a)));
 vm.runInContext([
  slice('const activeLiveRecords=',"const retention=require('./lib/live-retention')"),
  slice('async function monitorStream(','function launchMonitor('),
  slice('async function recoverState(','function createServer(')
 ].join('\n'),context);
 await context.monitorStream(m,controller.signal);
 assert.equal(scans,1);assert.equal(probes,1);assert.equal(released,1);
 assert.deepEqual(fs.readdirSync(rolling),[]);
 const [job]=all('job').filter(j=>j.status==='queued');
 assert.equal(all('job').length,2);
 assert.equal(job.window.final,true);assert.equal(job.window.handoff,true);
 assert.equal(job.window.historySeconds,36);
 assert.equal(job.window.recoveryFrom,2691.569277);
 assert.equal(m.capturedSeconds,2711.569277);assert.equal(m.analyzedSeconds,2691.569277);
 assert.deepEqual(m.analysisGaps,[{start:2691.569277,end:2711.569277}]);
 const before=liveRecovery.list(all);
 assert.equal(before.length,1);assert.equal(before[0].reason,'analysis');
 assert.equal(before[0].end-before[0].start,20000);
 const archived=get(job.sourceId,'source');
 assert.ok(fs.existsSync(archived.file));
 assert.ok(!JSON.stringify(archived).includes(raw.url));
 const previous={id:'protected',sourceId:'original',title:'Edited',revision:4,export:{revision:4},
  captureId:m.captureId,liveStart:2675.569277,liveEnd:2691.569277};
 save('clip',previous);
 context.liveRetention=load();
 await context.recoverState(true);
 assert.equal(scheduled.length,1);
 assert.equal(scheduled[0].job.id,job.id);
 const running=get(m.id,'monitor');
 running.capturedSeconds+=40;running.status='live';
 retention.coverage(running,2711.569277,running.capturedSeconds,true);
 context.running=running;vm.runInContext('activeLiveRecords.set(running.id,running)',context);
 await scheduled[0].work(new AbortController().signal);
 assert.equal(scans,2);assert.equal(probes,1);
 assert.equal(get(job.id,'job').status,'done');
 assert.equal(running.status,'live');
 assert.equal(running.analyzedSeconds,2751.569277);
 assert.equal(running.recoveredSeconds,20);
 assert.equal(running.missedSeconds,0);
 assert.equal(running.scans,5);
 assert.deepEqual(liveRecovery.list(all),[]);
 assert.deepEqual(all('live-review'),[]);
 assert.deepEqual(all('clip'),[previous]);
 assert.equal(get(job.sourceId,'source'),null);
 assert.equal(fs.existsSync(archived.file),false);
 assert.deepEqual(fs.readdirSync(path.join(DATA,'live-context')),[]);
 liveRecovery.complete(get(job.id,'job'),archived,running,{get,save});
 assert.equal(running.scans,5);
 assert.equal(running.recoveredSeconds,20);
});

test('an explicit user stop never queues work and a submitted range cannot create a second job',async t=>{
 const {rolling,load,all}=fixture(t),dir=fs.mkdtempSync(path.join(rolling,'hls-'));
 const restart=new Error('managed'),timeline=load().session(dir,0);
 const parts=rows(2);
 fs.writeFileSync(path.join(dir,'parts.csv'),csv(parts));
 const id=crypto.randomUUID(),snapshot=path.join(dir,crypto.randomUUID()+'.mp4');
 fs.writeFileSync(snapshot,'registered');
 const source={id,file:path.join(rolling,'..','live-analysis',id+'.mp4'),liveWindow:{start:0,end:20,monitorId:'owner'}};
 timeline.pin(source,parts,{snapshot,options:{}});
 await timeline.handoff(parts,4,39,()=>assert.fail('duplicate job'));
 let handedOff=false;
 await assert.rejects(ingest.capture(raw,dir,AbortSignal.abort(),60,()=>assert.fail('unexpected scan'),
  4,10,{restartReason:restart,timeline:{append(){},handoff(){handedOff=true}}}),{name:'AbortError'});
 assert.equal(handedOff,false);
 assert.equal(all('job').length,1);
});

// Simulate the HLS child and file writes while exercising the actual capture
// loop. A recorder that stalls stays open until the watchdog sends abort.
async function ending(mode,count){
 let now=0,ticks=0,stop,opened=0,remuxed=0;
 const deadline=new AbortController(),windows=[];
 const parts=rows(count);
 const env={path,crypto,URL,AbortSignal,AbortController,ffmpeg:'stub',Date:{now:()=>now},
  delay:async()=>{
   if(++ticks>15)throw Error('capture did not settle');
   now+=mode==='stall'?91000:500;
   if(ticks===2){
    if(mode==='timer')deadline.abort();
    if(mode==='eof')stop();
   }
   await new Promise(resolve=>setImmediate(resolve));
  },
  fsp:{readFile:async()=>csv(parts),writeFile:async()=>{},rm:async()=>{}},
  command:async(_,args,{signal})=>{
   if(args.includes('-segment_list')){
    opened++;
    await new Promise(resolve=>{stop=resolve;signal.addEventListener('abort',resolve,{once:true})});
    signal.throwIfAborted();
   }else{
    assert.ok(args.includes('concat'));assert.equal(args[args.indexOf('-protocol_whitelist')+1],'file');
    remuxed++;
   }
  }};
 const code=read('lib/ingest.js');
 vm.runInNewContext(code.slice(code.indexOf('const segmentPattern='),code.indexOf('function videoKey(')),env);
 const done=env.capture(raw,'local',new AbortController().signal,90,
  async(_,start,end,final,history,material,catchUp,handoff)=>{
   windows.push({start,end,final,history});
   assert.ok(!catchUp&&!handoff);
   if(mode==='error')throw Object.assign(Error('storage denied'),{code:'CLIPVERSE_STORAGE'});
  },4,10,{stride:4,lookback:39,retainSeconds:150,recordingDeadline:deadline.signal});
 if(mode==='stall')await assert.rejects(done,/Geen nieuwe videosegmenten/);
 else if(mode==='error')await assert.rejects(done,{code:'CLIPVERSE_STORAGE'});
 else assert.equal(await done,true);
 assert.equal(opened,1);
 assert.equal(remuxed,windows.length);
 return windows;
}
for(const mode of ['eof','timer','stall']){
 test(mode+' drains the remaining two closed parts locally exactly once',async()=>{
  assert.deepEqual(await ending(mode,2),[{start:0,end:20,final:true,history:0}]);
 });
}
test('natural EOF at an exact window boundary revisits the reserved end once',async()=>{
 const windows=await ending('eof',4);
 assert.equal(windows.filter(w=>w.final).length,1);
 assert.equal(windows.at(-1).end,40);
 assert.ok(windows.length<=2);
});

test('a stalled recorder never schedules a second pass of an unchanged window',async()=>{
 assert.deepEqual(await ending('stall',4),[{start:0,end:40,final:false,history:0}]);
});

test('a failed scan keeps its storage error and is not resubmitted as normal EOF',async()=>{
 assert.equal((await ending('error',4)).length,1);
});

test('a restored local tail uses the regular queue, even after the live recorder resumed',()=>{
 const code=read('server.js');
 const select=code.slice(code.indexOf('const realtime=job.type==='),code.indexOf('try{await dispatch('));
 const env={monitors:new Map([['m',{}]]),get:()=>({captureId:'first'}),options:{fastLive:true},
  long:false,liveLane:'live',enqueue:'normal',job:{type:'live',monitorId:'m'}};
 const choose=handoff=>vm.runInNewContext(select+'\ndispatch',{...env,source:{liveWindow:{captureId:'first',handoff}}});
 assert.equal(choose(false),'live');
 assert.equal(choose(true),'normal');
});

test('missing, disjoint or excessive material is never represented as a successful handoff',async t=>{
 const {rolling,load,all}=fixture(t),dir=fs.mkdtempSync(path.join(rolling,'hls-'));
 const timeline=load().session(dir,0);
 const reject=()=>assert.fail('an invalid tail reached the journal');
 const parts=rows(3);
 for(const [name] of parts)fs.writeFileSync(path.join(dir,name),'unused');
 await timeline.handoff([],4,39,reject);
 await timeline.handoff([parts[0],parts[2]],4,39,reject);
 await timeline.handoff([parts[0],[parts[1][0],11,20]],4,39,reject);
 await timeline.handoff([['../outside.mp4',0,10]],4,39,reject);
 await timeline.handoff(rows(21),21,39,reject);
 await timeline.handoff(rows(4),4,39,reject);
 const limited=load(()=>{throw Object.assign(Error('no room'),{code:'CLIPVERSE_STORAGE'})}).session(dir,0);
 await assert.rejects(limited.handoff(parts,4,39,reject),{code:'CLIPVERSE_STORAGE'});
 fs.writeFileSync(path.join(dir,parts[2][0]),'');
 await timeline.handoff(parts,4,39,reject);
 assert.equal(all('job').length,0);
});

test('a large suffix is rejected before any additional media or disk work',async()=>{
 const fsStub={existsSync:()=>false,mkdirSync(){},lstatSync:()=>({size:35*1024**2,isFile:()=>true})};
 const module={exports:{}};
 vm.runInNewContext(read('lib/live-retention.js'),{module,require:key=>key==='node:fs'?fsStub:require(key)});
 const store=module.exports.create({DATA:'local',all:()=>[],check:()=>assert.fail('expected early size check')});
 const run=store.session(path.join('local','tmp','rolling','hls-test'),0);
 await run.handoff(rows(3),4,39,()=>assert.fail('unexpected handoff'));
});

test('successful work touches only its original gap, even if the monitor now records another broadcast',t=>{
 const {get,save}=fixture(t),epoch=Date.UTC(2026,1,1);
 const id='live-gap-'+crypto.randomUUID();
 const row={id,monitorId:'one',captureId:'first',streamId:'1234',channel:'fixture',items:[
  {start:epoch-60000,end:epoch,reason:'connection'},
  {start:epoch,end:epoch+50000,reason:'analysis'}]};
 save(liveRecovery.kind,row);
 const source={id:'s',broadcastId:'1234',liveWindow:{monitorId:'one',captureId:'first',
  start:100,end:140,recoveryFrom:120,recoveryId:id,estimatedStartedAt:epoch,handoff:true}};
 const monitor={id:'one',captureId:'new',capturedSeconds:900,analyzedSeconds:885};
 const saved=structuredClone(monitor);
 const job={status:'done',sourceId:'s',monitorId:'one'};
 for(const status of ['queued','cancelled','failed'])liveRecovery.complete({...job,status},source,monitor,{get,save});
 liveRecovery.complete(job,{...source,broadcastId:'9876'},monitor,{get,save});
 assert.deepEqual(get(id,liveRecovery.kind),row);
 liveRecovery.complete(job,source,monitor,{get,save});
 assert.deepEqual(get(id,liveRecovery.kind).items,[
  row.items[0],{...row.items[1],end:epoch+20000},{...row.items[1],start:epoch+40000}]);
 assert.deepEqual(monitor,saved);
});
