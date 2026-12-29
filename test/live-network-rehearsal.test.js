'use strict';
// Cold-start rehearsal with a private clock, resource counters, provider,
// recorder and analysis doubles. The monitor loop, budget, retention and
// SQLite journal run locally without a socket or application instance.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const vm=require('node:vm'),crypto=require('node:crypto');
const {DatabaseSync}=require('node:sqlite');
const {createBudget}=require('../lib/network-budget');
const resources=require('../lib/resources'),retention=require('../lib/live-retention');
const liveReview=require('../lib/live-review'),liveRecovery=require('../lib/live-recovery');
const monitorResume=require('../lib/monitor-resume'),{recognize}=require('../lib/ingest');
const read=file=>fs.readFileSync(require.resolve('../'+file),'utf8');
const server=read('server.js');
const url=name=>'https://www.twitch.tv/'+name;
const flush=()=>new Promise(resolve=>setImmediate(resolve));
function section(source,first,last){
 const a=source.indexOf(first),b=source.indexOf(last,a+1);
 assert.ok(a>=0&&b>a,first);
 return source.slice(a,b);
}
function clock(){
 let time=0;
 const tasks=new Set();
 const now=()=>time;
 class Wall extends Date{
  constructor(...args){super(...(args.length?args:[Wall.now()]))}
  static now(){return Date.UTC(2026,1,1)+time}
 }
 function setTimeout(fn,ms){const task={fn,at:time+ms};tasks.add(task);return task}
 function clearTimeout(task){tasks.delete(task)}
 function sleep(ms,_,{signal}={}){
  return new Promise((resolve,reject)=>{
   signal?.throwIfAborted();
   const task=setTimeout(()=>{signal?.removeEventListener('abort',cancel);resolve()},ms);
   function cancel(){clearTimeout(task);reject(signal.reason)}
   signal?.addEventListener('abort',cancel,{once:true});
  });
 }
 async function advance(ms){
  const end=time+ms;
  await flush();
  while(tasks.size){
   const next=Math.min(...[...tasks].map(t=>t.at));
   if(next>end)break;
   time=next;
   for(const t of [...tasks])if(t.at===next&&tasks.delete(t))t.fn();
   await flush();
  }
  time=end;
 }
 return {now,Wall,setTimeout,clearTimeout,sleep,advance,tasks};
}

function fixture(t){
 const DATA=fs.mkdtempSync(path.join(os.tmpdir(),'cv-network-rehearsal-'));
 const rolling=path.join(DATA,'tmp','rolling'),scratch=path.join(DATA,'tmp','live-analysis');
 fs.mkdirSync(rolling,{recursive:true});fs.mkdirSync(scratch);
 const db=new DatabaseSync(':memory:');
 db.exec('CREATE TABLE records (id TEXT PRIMARY KEY,kind TEXT,body TEXT)');
 const get=(id,kind)=>JSON.parse(db.prepare('SELECT body FROM records WHERE id=? AND kind=?').get(id,kind)?.body||'null');
 const all=kind=>db.prepare('SELECT body FROM records WHERE kind=? ORDER BY rowid').all(kind).map(r=>JSON.parse(r.body));
 const save=(kind,r)=>db.prepare('INSERT OR REPLACE INTO records VALUES (?,?,?)').run(r.id,kind,JSON.stringify(r));
 const drop=(kind,id)=>db.prepare('DELETE FROM records WHERE kind=? AND id=?').run(kind,id);
 const c=clock(),network=createBudget(c),settings={channels:1,networkMbps:25,bufferMinutes:10};
 const machine={disk:8*1024**3,ram:8*1024**3,cpu:15,online:true,latency:100};
 const disk={writable:()=>machine.disk,check(n=0){if(machine.disk<=n)throw Object.assign(Error('quota'),{code:'CLIPVERSE_STORAGE'})}};
 network.configure(()=>settings,disk.writable,()=>machine.ram,()=>machine.cpu);
 const states=new Map(),rates=new Map(),calls=[],starts=[],feeds=new Map(),routes={};
 const reader={Date:c.Wall,network,recognize,videoKey:require('../lib/ingest').videoKey,resolveLink:async u=>recognize(u),
  sourceFailure:require('../lib/transfer-meter').sourceFailure,process:{execPath:'node'},ffmpeg:'mock',
  async extractor(args,{signal}){
   const name=args.at(-1).split('/').pop();
   calls.push({name,at:c.now(),probes:network.snapshot().activeProbes});
   await c.sleep(machine.latency,undefined,{signal});
   if(!machine.online||states.get(name)==='outage')throw Error('Network unreachable');
   const id=states.get(name);
   if(id instanceof Error)throw id;
   if(!id)throw Error('Channel is offline');
   return JSON.stringify({is_live:true,id,title:name,channel_id:name,
    formats:[{protocol:'m3u8',url:'https://fixture.invalid/private-sentinel',height:720,tbr:rates.get(name)||4000}]});
  }};
 vm.runInNewContext(section(read('lib/ingest.js'),'const retryArgs=','async function download('),reader);
 const app={get(){},post:(route,handler)=>{routes[route]=handler}};
 const monitors=new Map(),broadcasts=new Map();
 let shuttingDown=false;
 const env=vm.createContext({DATA,rolling,db,get,save,all,disk,network,settings,app,
  monitors,broadcasts,liveReview,retention,liveRecovery,crypto,path,fs,Date:c.Wall,
  sourceRetention:require('../lib/source-retention').create({db,DATA,get,save,disk}),
  transfers:require('../lib/source-acquisition').sharedWork(),
  AbortSignal,AbortController,delay:c.sleep,optionsFor:x=>x,restart:{stopping:()=>shuttingDown},
  require:key=>require('../'+key),liveAudience:new Map(),liveSpeech:{forget(){}},liveVisuals:{forget(){}},
  liveLane:{busy:()=>false},montageReview:{sweep:async()=>{}},conflict:()=>false,
  monitorResume:{...monitorResume,restore:(...args)=>monitorResume.restore(...args,c.Wall.now())},
  resources:{...resources,network,retryDelay:n=>resources.retryDelay(n,()=>0),
   monitoringClock:min=>resources.monitoringClock(min,c.Wall.now,c)},
  fsp:{readdir:fs.readdirSync,mkdtemp:fs.mkdtempSync,rm:fs.rmSync},
  async removeScratch(parent,dir){
   assert.equal(parent,rolling);assert.equal(path.dirname(dir),rolling);
   fs.rmSync(dir,{recursive:true,force:true});
  },
  async analyze(job,source){
   job.status='done';save('job',job);
   source.media={duration:source.liveWindow.end-source.liveWindow.start};
   source.reviewHints=[{start:10,end:27,peak:20,rank:70}];
   save('source',source);
  },
  ingest:{hasTool:()=>true,recognize,inspect:reader.inspect,
   async capture(raw,dir,signal,seconds,onWindow,size,step,controls){
    const name=raw.title,done=Promise.withResolvers();
    const feed={name,opened:c.Wall.now(),controls,onWindow,dir,
     fail:()=>done.reject(Object.assign(Error('Network unreachable'),{code:'CLIPVERSE_NETWORK'}))};
    const stop=()=>done.resolve();
    feeds.set(name,feed);starts.push(feed);
    signal.addEventListener('abort',stop,{once:true});
    controls.recordingDeadline.addEventListener('abort',stop,{once:true});
    try{await done.promise}
    finally{feeds.delete(name);signal.removeEventListener('abort',stop);controls.recordingDeadline.removeEventListener('abort',stop)}
   }}
 });
 vm.runInContext([
  section(server,'function newJob(','function finishError('),
  section(server,'function monitorStatus(','const reviewShelf='),
  section(server,'const activeLiveRecords=',"const retention=require('./lib/live-retention')"),
  section(server,'async function monitorStream(',"app.post('/api/monitors/:id/chat'"),
  section(server,"app.post('/api/monitors/:id/stop'","app.get('/story-title.js'"),
  section(server,'async function recoverState(','function createServer(')
 ].join('\n'),env);
 const group={exports:{}};
 vm.runInNewContext(read('lib/live-five.js'),{module:group,AbortController,AbortSignal,Date:c.Wall,console,
  Math:Object.assign(Object.create(Math),{random:()=>.5}),require:key=>key==='./ingest'?{recognize}:require(key)});
 const live=group.exports.register(app,{all,get,save,launch:env.launchMonitor,inspect:env.inspectLive,
  network,monitors,limit:()=>settings.channels,stopping:env.restart.stopping,optionsFor:x=>x});
 env.liveFive=live;
 const store=()=>retention.create({DATA,db,get,all,save,drop,newJob:env.newJob,check:disk.check});
 async function cold(){
  env.liveRetention=store();
  env.reviewShelf=liveReview.shelf({db,DATA,get,all,save,release:id=>env.liveRetention.release(id)});
  env.reviewShelf.recover(env.conflict);
  live.startup(false);
  await env.recoverState(false);
 }
 function post(body){
  let code=200,response;
  routes['/api/live-five']({body},{status(n){code=n;return this},json(data){response=data}});
  assert.equal(code,200);return response;
 }
 function manual(name,fields={},expected=202){
  let code=0,response;
  routes['/api/monitors']({body:{url:url(name),fastLive:true,...fields}},
   {status(n){code=n;return this},json(data){response=data}});
  assert.equal(code,expected);return response;
 }
 function stop(id){
  let response;
  routes['/api/monitors/:id/stop']({params:{id}},{json:data=>{response=data}});
  return response;
 }
 async function sweep(ms=6000){
  let done=false;
  const pending=live.tick().then(()=>{done=true});await c.advance(ms);
  assert.ok(done,'virtual sweep ran out of time');await pending;
 }
 async function window(name){
  const feed=feeds.get(name);assert.ok(feed,'expected active '+name);
  const {controls,dir,onWindow}=feed;
  const rows=Array.from({length:4},(_,i)=>['part-'+String(i).padStart(6,'0')+'.mp4',i*10,i*10+10]);
  for(const [file] of rows)fs.writeFileSync(path.join(dir,file),file);
  const snapshot=path.join(dir,crypto.randomUUID()+'.mp4');
  fs.writeFileSync(snapshot,'snapshot');
  controls.received(20000000,40);
  controls.progress(40,40,{seconds:0,hold:null});
  await onWindow(snapshot,0,40,false,0,rows,false);
 }
 t.after(async()=>{
  shuttingDown=true;live.stop();
  for(const controller of monitors.values())controller.abort();
  await flush();
  db.close();fs.rmSync(DATA,{recursive:true,force:true});
  assert.equal(monitors.size,0);
  assert.equal(broadcasts.size,0);
  assert.equal(env.transfers.size(),0);
  const s=network.snapshot();
  assert.deepEqual([s.captures,s.waitingProbes,s.activeProbes,s.downloads,s.reservedMbps],[0,0,0,0,0]);
 });
 return {DATA,rolling,scratch,settings,machine,c,live,feeds,starts,states,rates,network,calls,
  post,manual,stop,sweep,window,all,save,get,env,store,cold};
}

test('scheduled YouTube session releases its slot, checks again after 12 s and starts once',async t=>{
 const f=fixture(t),{c,manual,get,states,calls,network,live}=f;
 await f.cold();
 const key='watch?v=abcdefghijk';
 states.set(key,Error('ERROR: [youtube] abcdefghijk: This live event will begin in a few moments.'));
 const {id}=manual('',{url:'https://youtube.com/live/abcdefghijk'});
 const monitor=()=>get(id,'monitor');
 await c.advance(100);
 assert.equal(monitor().status,'upcoming');
 assert.equal(monitor().meta.liveStatus,'upcoming');
 assert.match(monitor().detail,/gepland.*12 seconden/);
 assert.equal(monitorResume.restore(monitor(),null,'previous'),'interrupted');
 assert.equal(network.snapshot().failedProbes,0);
 assert.equal(network.snapshot().captures,0);
 assert.equal(f.env.availableMonitorSlots(),1);
 assert.equal(live.summary().manual[0].state,'upcoming');
 await c.advance(11999);
 assert.equal(calls.length,1);
 states.set(key,'abcdefghijk');
 await c.advance(51);
 assert.equal(monitor().status,'upcoming');
 assert.equal(live.summary().manual[0].state,'upcoming');
 assert.equal(f.env.availableMonitorSlots(),1);
 assert.equal(network.snapshot().captures,0);
 await c.advance(50);
 assert.deepEqual(calls.map(call=>call.at),[0,12100]);
 assert.equal(monitor().status,'live');
 assert.equal(network.snapshot().captures,1);
 assert.equal(f.starts.length,1);
});

test('YouTube outage, scheduling, offline and access denial retain different retry behavior',async t=>{
 const f=fixture(t),{c,manual,get,states,calls}=f;
 await f.cold();
 const key='watch?v=abcdefghijk';
 states.set(key,'outage');
 const {id}=manual('',{url:'https://www.youtube.com/'+key});
 const status=()=>get(id,'monitor').status;
 await c.advance(100);assert.equal(status(),'reconnecting');
 states.set(key,Error('This live event is scheduled for tomorrow.'));
 await c.advance(3100);assert.equal(status(),'upcoming');
 states.set(key,'outage');
 await c.advance(12100);assert.equal(status(),'reconnecting');
 states.delete(key);
 await c.advance(3100);assert.equal(status(),'offline');
 states.set(key,Error('Sign in to view this private event.'));
 await c.advance(12100);assert.equal(status(),'failed');
 await c.advance(60000);
 assert.deepEqual(calls.map(call=>call.at),[0,3100,15200,18300,30400]);
});

test('cold start with no internet lets a queued finite request use a slot after its neighbour goes offline',async t=>{
 const f=fixture(t),{c,save,get,states,machine,network,calls}=f;
 const m={kind:'channel',platform:'Twitch',options:{fastLive:true},startedAt:c.Wall.now()-60000};
 save('monitor',{...m,id:'quiet',url:url('quiet'),status:'live',watchlist:true,enabled:true});
 save('monitor',{...m,id:'event',url:url('event'),status:'waiting',watchlist:false,enabled:false,
  minutes:2,resumeUntil:c.Wall.now()+120000});
 machine.online=false;states.set('event','1234');
 await f.cold();
 await c.advance(1000);
 assert.equal(get('quiet','monitor').status,'reconnecting');
 assert.equal(network.snapshot().captures,0);
 machine.online=true;
 await c.advance(60000);
 const first=get('quiet','monitor'),second=get('event','monitor');
 t.diagnostic(JSON.stringify({offline:first.status,queued:second.status,checks:calls.map(p=>p.name),
  captures:network.snapshot().captures,seconds:61}));
 assert.equal(first.status,'offline');
 assert.equal(second.status,'live','a non-recording offline watch cannot permanently starve a live finite request');
 assert.equal(network.snapshot().captures,1);
 await c.advance(60000);
 assert.equal(get('event','monitor').status,'done');
 assert.equal(network.snapshot().captures,0);
});

test('a different verified broadcast seen during resource pressure invalidates the earlier clock',async t=>{
 const f=fixture(t),{c,post,sweep,window,feeds,states,all,live,machine}=f;
 await f.cold();
 states.set('channel','1234');
 post({names:['channel'],minutes:10});await sweep(40100);await window('channel');
 const [first]=all('monitor');
 feeds.get('channel').fail();await flush();
 states.set('channel','4321');machine.ram=128*1024**2;
 await c.advance(1000);await sweep();
 assert.equal(live.summary().channels[0].state,'waiting');
 assert.equal(live.summary().channels[0].broadcastId,'4321');
 states.set('channel','1234');machine.ram=8*1024**3;
 await c.advance(45000);await sweep(40100);await window('channel');
 const current=f.get(live.summary().channels[0].monitorId,'monitor');
 assert.notEqual(current.captureId,first.captureId);
 assert.equal(current.capturedSeconds,40);
 assert.equal(liveRecovery.list(all).length,0);
});


test('same group broadcast reconnects after a transport failure with an explicit gap and preserved review',async t=>{
 const f=fixture(t),{states,post,sweep,c,window,feeds,all,live,network}=f;
 states.set('channel','1234');
 await f.cold();
 post({names:['channel'],minutes:10});await sweep(40100);
 const first=feeds.get('channel');
 await window('channel');
 first.fail();await flush();
 assert.equal(network.snapshot().captures,0);
 assert.equal(live.summary().channels[0].state,'error');
 const [original]=all('live-review');
 assert.ok(original);
 await c.advance(45000);await sweep(40100);
 const next=feeds.get('channel');
 await window('channel');
 const rows=liveRecovery.list(all),gapMs=next.opened-first.opened-40000;
 const saved=all('live-review');
 t.diagnostic(JSON.stringify({gapMs,reported:rows.map(g=>g.end-g.start),reviews:saved.length,
  clocks:all('monitor').map(m=>m.capturedSeconds)}));
 assert.deepEqual(saved.find(r=>r.id===original.id),original);
 assert.equal(saved.length,2);
 assert.equal(network.snapshot().receivedBytes,40000000);
 assert.equal(rows.length,1,'a transient group recording failure cannot erase the connection gap');
 assert.equal(rows[0].reason,'connection');assert.equal(rows[0].start,first.opened+40000);
 assert.equal(rows[0].end,next.opened);
 assert.equal(rows[0].monitorId,live.summary().channels[0].monitorId);
});

test('a finite group survives a cold offline start, delayed checks, local pressure and a later same-broadcast restart',async t=>{
 const f=fixture(t),{c,save,get,states,machine,live,sweep,network,window,all}=f;
 const until=c.Wall.now()+600000,oldEdge=c.Wall.now()-60000;
 save('monitor',{id:'saved',kind:'channel',url:url('fixture'),platform:'Twitch',status:'live',
  groupRun:'run',captureId:'old',broadcastId:'Twitch:8888',meta:{broadcastId:'8888'},
  archiveClock:{streamId:'8888',channel:'fixture',end:oldEdge},capturedSeconds:320,analyzedSeconds:320,
  scans:8,watchlist:false,enabled:false,minutes:12,resumeUntil:until,options:{fastLive:true}});
 save('live-five',{id:'live-five',run:'run',until,names:['fixture'],status:{fixture:{
  state:'connecting',monitorId:'saved',broadcastId:'8888'}}});
 const dir=fs.mkdtempSync(path.join(f.rolling,'hls-')),id=crypto.randomUUID();
 const parts=Array.from({length:32},(_,i)=>['part-'+String(i).padStart(6,'0')+'.mp4',i*10,i*10+10]);
 for(const [name] of parts)fs.writeFileSync(path.join(dir,name),name);
 fs.writeFileSync(path.join(dir,'parts.csv'),parts.map(p=>p.join(',')+'\n').join('')+'part-000032.mp4,320,327');
 const prior={id,name:'fixture',temporary:true,file:path.join(f.scratch,id+'.mp4'),media:{duration:320},
  liveWindow:{monitorId:'saved',captureId:'old',start:0,end:320,estimatedStartedAt:oldEdge-320000}};
 fs.writeFileSync(prior.file,'previous recording');save('source',prior);
 // A crash left the last 16 rows only in the recorder's CSV.
 f.store().session(dir,0).pin(prior,parts.slice(0,16));
 const shelf=liveReview.shelf({...f.env,release:()=>assert.fail('read removed a review')});
 shelf.collect(prior,Array.from({length:13},(_,i)=>({start:i*24+1,end:i*24+19,peak:i*24+10,rank:75-i})));
 const reviews=all('live-review');
 assert.equal(reviews.length,13);
 const orphan=path.join(f.scratch,crypto.randomUUID()+'.mp4');
 fs.writeFileSync(orphan,'unreferenced');
 machine.online=false;states.set('fixture','8888');
 await f.cold();await sweep();
 assert.equal(live.summary().channels[0].failure,'CLIPVERSE_NETWORK');
 assert.equal(get('saved','monitor').status,'interrupted');
 assert.equal(network.snapshot().captures,0);
 assert.equal(fs.existsSync(orphan),false);
 assert.equal(fs.existsSync(dir),false);
 assert.equal(fs.readFileSync(prior.file,'utf8'),'previous recording');
 assert.equal(f.env.liveRetention.summary(id,160).status,'complete');
 assert.equal(get('context-'+id,'live-context').parts.length,32);
 assert.equal(fs.readdirSync(path.join(f.DATA,'live-context')).length,32);
 machine.online=true;machine.disk=32*1024**2;
 await c.advance(30000);await sweep();
 assert.match(live.summary().channels[0].waitReason,/opslag/);
 const pages=[0,5,10].map(offset=>liveReview.page(liveReview.ranked(all('live-review')),{limit:5,offset},machine.disk));
 assert.deepEqual(pages.flatMap(x=>x.items),reviews);
 assert.ok(pages.every(x=>x.total===13&&x.warning&&x.bytes===fs.statSync(prior.file).size));
 assert.deepEqual(all('live-review'),reviews);
 machine.disk=8*1024**3;await c.advance(1000);await sweep(40100);
 await window('fixture');
 const [row]=liveRecovery.list(all),saved=get('saved','monitor');
 assert.equal(saved.captureId,'old');
 assert.equal(saved.capturedSeconds,360);
 assert.equal(saved.analyzedSeconds,360);
 assert.equal(saved.scans,9);
 assert.equal(live.summary().until,until);
 assert.deepEqual([row.reason,row.start,row.end],['connection',oldEdge,f.feeds.get('fixture').opened]);
 assert.equal(all('live-review').length,14);
 assert.deepEqual(all('live-review').filter(r=>r.sourceId===id),reviews);
 assert.equal(f.env.liveRetention.summary(id,160).status,'complete');
 assert.equal(fs.readdirSync(path.join(f.DATA,'live-context')).length,36);
 assert.doesNotMatch(JSON.stringify([...all('monitor'),...all('source'),live.summary()]),/private-sentinel/);
 t.diagnostic(JSON.stringify({retainedBefore:reviews.length,retainedAfter:all('live-review').length,
  linkedParts:36,reconnectedAfterMs:row.end-row.start,capturedSeconds:saved.capturedSeconds}));
});

for(const mode of ['changed broadcast','removed then re-added','new run'])test(mode+' starts with an independent media clock',async t=>{
 const f=fixture(t),{states,post,sweep,c,window,feeds,all,live,network}=f;
 states.set('channel','1234');
 await f.cold();
 const {run}=post({names:['channel','away'],minutes:10});await sweep(40100);
 await window('channel');
 const [first]=all('monitor');
 feeds.get('channel').fail();await flush();
 await c.advance(45000);
 if(mode==='changed broadcast')states.set('channel','9876');
 if(mode==='removed then re-added'){
  post({run,remove:true,names:['channel']});await sweep();
  assert.ok(!feeds.has('channel'));
  post({run,add:true,names:['channel']});
 }
 if(mode==='new run'){
  post({run,stop:true});await sweep();
  assert.equal(network.snapshot().captures,0);
  post({names:['channel'],minutes:10});
 }
 await sweep(40100);await window('channel');
 const current=f.get(live.summary().channels.find(ch=>ch.name==='channel').monitorId,'monitor');
 assert.notEqual(current.id,first.id);assert.notEqual(current.captureId,first.captureId);
 assert.equal(current.capturedSeconds,40);assert.equal(current.scans,1);
 assert.equal(liveRecovery.list(all).length,0);
 assert.equal(all('live-review').length,2);
});

test('a busy group grows from 2 to 32 names while memory, CPU, disk and the network recover independently',async t=>{
 const f=fixture(t),{c,settings,machine,states,live,feeds,post,sweep,network,calls,starts}=f;
 machine.latency=500;
 states.set('head','1001');states.set('mirror','1001');
 const added=Array.from({length:30},(_,i)=>'station'+i);
 for(const [i,name] of added.entries())states.set(name,String(2000+i));
 await f.cold();
 const {run,until}=post({names:['head','mirror'],minutes:15});await sweep();
 const head=feeds.get('head');
 assert.ok(head);
 assert.equal(live.summary().channels[1].shared,true);
 assert.equal(network.snapshot().captures,1);
 settings.channels=4;machine.ram=512*1024**2;
 await c.advance(1000);
 const before=calls.length;
 const update=post({run,add:true,names:[...added,'station0','HEAD']});
 assert.equal(update.added.length,30);
 assert.equal(update.duplicates.length,1);
 await Promise.all([live.tick(),live.tick(),sweep(12000)]);
 const after=calls.slice(before);
 assert.equal(after.length,30);
 assert.equal(new Set(after.map(v=>v.name)).size,30);
 assert.equal(Math.max(...after.map(v=>v.probes)),2);
 assert.equal(head.controls.recovery().hold,'pressure');
 assert.equal(network.snapshot().captures,1);
 assert.ok(live.summary().channels.slice(2).every(ch=>/werkgeheugen/.test(ch.waitReason)));
 machine.ram=8*1024**3;machine.cpu=99;
 for(let i=0;i<3;i++){await c.advance(1100);network.snapshot()}
 await sweep(12000);
 assert.equal(network.snapshot().captures,1);
 assert.match(network.snapshot().reason,/CPU/);
 machine.cpu=20;machine.disk=32*1024**2;await c.advance(1100);
 await sweep(12000);
 assert.equal(head.controls.recovery().seconds,0);
 assert.match(network.snapshot().reason,/opslag/);
 assert.equal(feeds.get('head'),head);
 machine.disk=8*1024**3;settings.gamingMode=true;await c.advance(1100);
 const gameAt=calls.length;
 await sweep(25000);
 assert.equal(Math.max(...calls.slice(gameAt).map(v=>v.probes)),1);
 assert.equal(network.snapshot().captures,2);
 assert.equal(network.snapshot().reservedMbps,8);
 assert.equal(network.snapshot().limitMbps,10);
 assert.equal(head.controls.recovery().hold,'gaming');
 machine.online=false;
 const faultAt=calls.length;
 await sweep(115000);
 assert.equal(calls.length-faultAt,30);
 assert.equal(network.snapshot().failedProbes,30);
 assert.equal(network.snapshot().captures,2);
 assert.equal(live.summary().channels[1].shared,true);
 assert.equal(live.summary().channels[1].failure,'CLIPVERSE_NETWORK');
 assert.equal(live.summary().channels.filter(ch=>ch.state==='error').length,29);
 machine.online=true;settings.gamingMode=false;
 await c.advance(60000);await sweep(12000);
 assert.equal(network.snapshot().captures,4);
 assert.equal(network.snapshot().reservedMbps,16);
 assert.equal(head.controls.recovery().hold,null);
 assert.equal(live.summary().channels.filter(ch=>ch.state==='error').length,0);
 settings.networkMbps=6;settings.channels=2;await sweep(12000);
 assert.equal(network.snapshot().captures,4);
 assert.match(network.snapshot().reason,/Netwerkbudget/);
 assert.equal(feeds.get('head'),head);
 assert.equal(starts.length,4);
 assert.equal(new Set(starts.map(s=>s.name)).size,4);
 assert.equal(live.summary().until,until);
 post({run,stop:true});await flush();
 assert.equal(network.snapshot().captures,0);
 assert.equal(feeds.size,0);
 t.diagnostic(JSON.stringify({checks:calls.length,failures:network.snapshot().failedProbes,
  admitted:starts.map(s=>s.name),remaining:network.snapshot().captures}));
});

test('a confirmed Stop on an offline watch and a queued request is final after capacity changes',async t=>{
 const f=fixture(t),{manual,stop,c,get,states,settings,feeds,network,calls}=f;
 await f.cold();
 const quiet=manual('quiet');
 await c.advance(1000);
 assert.equal(get(quiet.id,'monitor').status,'offline');
 states.set('running','1111');states.set('queued','2222');
 const running=manual('running',{watchlist:false});
 await c.advance(1000);
 assert.equal(network.snapshot().captures,1);
 const queued=manual('queued',{minutes:4});
 assert.equal(queued.status,'waiting');
 manual('queued',{minutes:5},409);
 assert.equal(stop(queued.id).status,'stopped');
 assert.equal(stop(quiet.id).status,'stopping');
 await flush();
 settings.channels=4;states.set('quiet','3333');f.env.restoreWatchlist();
 await c.advance(160000);
 assert.deepEqual([...feeds.keys()],['running']);
 assert.deepEqual(calls.map(x=>x.name),['quiet','running']);
 assert.equal(get(quiet.id,'monitor').enabled,false);
 assert.equal(get(queued.id,'monitor').resumeUntil,undefined);
 assert.equal(stop(running.id).status,'stopping');
 await flush();assert.equal(network.snapshot().captures,0);
});

test('a concurrent group check and a manual recording for the same URL share one live probe',async t=>{
 const f=fixture(t),{manual,post,states,c,network,calls,live}=f;
 await f.cold();
 states.set('same','7777');f.machine.latency=800;
 const {run}=post({names:['same'],minutes:5});
 await c.advance(100);
 const row=manual('same',{watchlist:false});
 await c.advance(2500);
 assert.equal(network.snapshot().captures,1);
 assert.equal(live.summary().channels[0].manual,true);
 assert.equal(live.summary().channels[0].monitorId,row.id);
 assert.deepEqual(calls.map(x=>x.name),['same']);
 post({run,stop:true});
 await flush();assert.equal(network.snapshot().captures,1);
});

for(const stopWho of ['group','manual','both'])test('cancelling '+stopWho+' during a shared live probe releases only that interest',async t=>{
 const f=fixture(t),{c,manual,post,stop,calls,network,states,live,starts,get}=f;
 await f.cold();
 states.set('shared','3210');f.machine.latency=800;
 const {run}=post({names:['shared'],minutes:5});await c.advance(100);
 const m=manual('shared',{watchlist:false});await c.advance(100);
 if(stopWho!=='manual')post({run,stop:true});
 if(stopWho!=='group')stop(m.id);
 await c.advance(2500);
 assert.deepEqual(calls.map(x=>x.name),['shared']);
 assert.equal(network.snapshot().failedProbes,0);
 assert.equal(network.snapshot().activeProbes,0);
 assert.equal(network.snapshot().captures,stopWho==='both'?0:1);
 assert.equal(starts.length,stopWho==='both'?0:1);
 assert.equal(get(m.id,'monitor').status,stopWho==='group'?'live':'stopped');
 if(stopWho==='manual'){
  const groupRow=live.summary().channels[0];
  assert.equal(groupRow.state,'live');assert.equal(groupRow.manual,false);
  assert.notEqual(groupRow.monitorId,m.id);
 }
 if(stopWho==='both'){
  await f.sweep();
  assert.equal(starts.length,0);
  const next=manual('shared',{watchlist:false});await c.advance(1200);
  assert.equal(calls.length,2,'a fresh request must obtain fresh source metadata');
  assert.equal(get(next.id,'monitor').status,'live');
 }
});

test('a budget-blocked HD watch yields to a smaller live source until capacity returns',async t=>{
 const f=fixture(t),{manual,c,states,rates,settings,get,network,feeds,starts,stop}=f;
 await f.cold();
 settings.networkMbps=3;
 states.set('heavy','3333');states.set('light','4444');rates.set('light',1000);
 const heavy=manual('heavy'),light=manual('light',{minutes:4});
 assert.equal(light.status,'waiting');
 await c.advance(1000);
 assert.equal(get(heavy.id,'monitor').status,'waiting');
 assert.match(get(heavy.id,'monitor').detail,/netwerkruimte/);
 assert.equal(get(light.id,'monitor').status,'live');
 assert.equal(network.snapshot().reservedMbps,1);
 settings.networkMbps=25;
 await c.advance(25000);
 assert.deepEqual([...feeds.keys()],['light']);
 assert.equal(starts.length,1);
 stop(light.id);await c.advance(15000);
 assert.deepEqual([...feeds.keys()],['heavy']);
 assert.equal(starts.length,2);
 assert.equal(network.snapshot().reservedMbps,4);
});
