'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const resources=require('../lib/resources');
const {createBudget,bitrate}=require('../lib/network-budget');
const {downloadMeter,sourceFailure}=require('../lib/transfer-meter');

test('a saved CPU preference survives a temporarily smaller processor set',()=>{
 const cores=require('node:os').availableParallelism();
 const saved=Object.freeze({cpuThreads:cores+2,networkMbps:17,mode:'balanced'});
 const runtime=resources.restoreSettings(saved);
 assert.equal(runtime.cpuThreads,cores);
 assert.equal(runtime.networkMbps,17);
 assert.deepEqual(resources.restoreSettings(),resources.defaults);
 const changed=resources.updateSettings(saved,{gamingMode:true});
 assert.equal(changed.saved.cpuThreads,cores+2);
 assert.equal(changed.runtime.cpuThreads,cores);
 assert.equal(changed.runtime.gamingMode,true);
 assert.equal(resources.effective(changed.runtime).cpuThreads,Math.min(2,cores));
 const explicit=resources.updateSettings(changed.saved,{cpuThreads:1});
 assert.equal(explicit.saved.cpuThreads,1);
 assert.equal(explicit.runtime.cpuThreads,1);
 assert.equal(explicit.saved.networkMbps,17);
 assert.throws(()=>resources.updateSettings(saved,{cpuThreads:cores+1}),/cpuThreads/);
 for(const bad of [0,null,'2',-1,2.4,Infinity,Number.MAX_SAFE_INTEGER+1])
  assert.throws(()=>resources.restoreSettings({cpuThreads:bad}),/cpuThreads/);
 assert.throws(()=>resources.restoreSettings({...saved,networkMbps:0}),/networkMbps/);
});

function simulation(values={}) {
 const clock={time:0, advance(ms){this.time+=ms}};
 const machine={disk:10*1024**3,ram:8*1024**3};
 const config=resources.validate({channels:6,...values});
 const network=createBudget({now:()=>clock.time,sleep:async(ms,_,{signal})=>{
  signal?.throwIfAborted();clock.advance(ms);
 }});
 network.configure(()=>config,()=>machine.disk,()=>machine.ram);
 return {clock,machine,config,network};
}

test('catch-up pauses under local load and tolerates mode changes without eating disk reserves',()=>{
 const {clock,machine,config,network}=simulation({bufferMinutes:8});
 const cap=network.startCapture({tbr:1000});
 assert.deepEqual(cap.recovery(),{seconds:480,hold:null});
 config.mode='eco';assert.equal(cap.recovery().hold,'eco');
 config.gamingMode=true;assert.deepEqual(cap.recovery(),{seconds:480,hold:'gaming'});
 config.gamingMode=false;config.mode='balanced';
 machine.ram=500*1024**2;clock.advance(1000);
 assert.equal(cap.recovery().hold,'pressure');
 machine.ram=8*1024**3;machine.disk=64*1024**2+125000*320;clock.advance(1000);
 assert.deepEqual(cap.recovery(),{seconds:20,hold:null});
 machine.disk=24*1024**2;clock.advance(1000);
 assert.equal(cap.recovery().seconds,0);
 cap.release();assert.equal(cap.recovery().seconds,0);
});

test('existing settings receive a bounded budget and gaming leaves saved CPU/GPU choices intact',()=>{
 const old=resources.validate({gpu:true,mode:'quality'});
 assert.equal(old.networkMbps,25);assert.equal(old.gamingMode,false);
 for(const networkMbps of [0,.9,1001,NaN,null,'25'])assert.throws(()=>resources.validate({networkMbps}));
 for(const gamingMode of [1,'false',null])assert.throws(()=>resources.validate({gamingMode}));
 const game={...old,gamingMode:true},work=resources.effective(game);
 assert.ok(work.cpuThreads<=2);assert.equal(work.mode,'eco');assert.equal(work.gpu,false);
 assert.equal(game.gpu,true);assert.equal(game.mode,'quality');assert.equal(resources.effective(old),old);
});

test('one hard-linked source counts once even if two folders retain it',()=>{
 fs.mkdirSync(path.resolve('test-output'),{recursive:true});
 const dir=fs.mkdtempSync(path.resolve('test-output','budget-'));
 try{
  const file=path.join(dir,'source');
  fs.writeFileSync(file,Buffer.alloc(500));
  fs.mkdirSync(path.join(dir,'held'));
  fs.linkSync(file,path.join(dir,'held','pinned'));
  fs.writeFileSync(path.join(dir,'different'),Buffer.alloc(300));
  const cfg=resources.validate({maxStorageGiB:1000/1024**3,reserveGiB:.1});
  const disk=resources.storage(dir,()=>cfg);
  assert.equal(disk.snapshot().usedBytes,800);assert.equal(disk.writable(),200);
  assert.throws(()=>disk.check(200),{code:'CLIPVERSE_STORAGE'});disk.check(199);
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
});

test('a single CPU spike is ignored and sustained contention blocks new work only',()=>{
 let idle=0,user=0;
 const meter=resources.cpuMeter(()=>[{times:{idle,user}}]);
 assert.equal(meter(),null);
 const {network:n,config,clock}=simulation();
 n.configure(()=>config,undefined,undefined,meter);
 const a=n.startCapture({tbr:4000});
 for(let i=1;i<=3;i++){
  idle+=4;user+=96;clock.advance(1000);
  assert.equal(!!n.waitReason(),i===3);
 }
 assert.equal(n.snapshot().cpuPercent,96);assert.match(n.snapshot().reason,/CPU/);
 assert.equal(n.snapshot().captures,1);
 idle+=90;user+=10;clock.advance(1000);assert.equal(n.waitReason(),'');a.release();
});

test('changing load selects a lower HLS variant, keeping the existing recording alive',()=>{
 const {network:n,config}=simulation({networkMbps:10});
 const variants=[{height:720,tbr:3200},{height:360,tbr:800},{height:1080,tbr:6000}];
 const first=n.startCapture(n.chooseVariant(variants));
 assert.equal(n.snapshot().reservedMbps,6);
 assert.equal(n.chooseVariant(variants).height,360);
 config.gamingMode=true;
 assert.match(n.waitReason(variants[1]),/Netwerk/);
 assert.equal(n.snapshot().captures,1);
 first.release();first.release();
 assert.equal(n.chooseVariant(variants).height,720);
 const second=n.startCapture(variants[0]);
 assert.equal(n.chooseVariant(variants).height,360);
 second.release();assert.equal(n.snapshot().reservedMbps,0);
 assert.equal(bitrate(),7);assert.equal(bitrate({height:480}),2);
});

test('segment bytes replace a misleading bitrate, stale samples expire, and repeated release is safe',()=>{
 const {network:n,clock}=simulation({networkMbps:10});
 const a=n.startCapture({tbr:1000});
 a.received(37500000,30);
 assert.equal(n.snapshot().reservedMbps,10);
 assert.equal(n.snapshot().receiveMbps,10);
 assert.equal(n.snapshot().sendMbps,null);
 assert.ok(n.startCapture({height:360}).reason);
 clock.advance(30000);
 assert.equal(n.snapshot().receiveMbps,0);assert.equal(n.snapshot().reservedMbps,10);
 a.release();a.received(5000000,10);a.release();
 assert.equal(n.snapshot().receivedBytes,37500000);assert.equal(n.snapshot().reservedMbps,0);
});

test('memory and disk pressure stop admission and archive work without losing a current lease',async()=>{
 const {network:n,machine,clock}=simulation();
 const a=n.startCapture({tbr:6000});
 machine.disk=330*1024**2;clock.advance(1000);
 assert.match(n.waitReason({tbr:6000}),/vijf minuten/);
 machine.disk=5000;clock.advance(1000);
 await assert.rejects(n.waitForBackground(),/projectopslag/);
 assert.equal(clock.time,122000);
 machine.disk=10*1024**3;machine.ram=100;clock.advance(1000);
 assert.match(n.waitReason(),/werkgeheugen/);
 machine.ram=4*1024**3;clock.advance(1000);
 assert.equal(n.waitReason(),'');assert.equal(n.snapshot().captures,1);a.release();
});

test('new captures cannot all reserve the same free disk space, and smaller sources still fit',()=>{
 const {network:n,machine}=simulation();
 machine.disk=340000000;
 const high={height:1080,tbr:6000},low={height:480,tbr:2000};
 const first=n.startCapture(high);
 assert.match(n.startCapture(high).reason,/opslag/);
 assert.equal(n.chooseVariant([low,high]),low);
 first.release();assert.equal(n.chooseVariant([low,high]),high);
});

test('failed reads pause background work and restore only one new capture per recovery interval',async()=>{
 const {network:n,clock}=simulation();
 const primary=n.startCapture({tbr:6000});
 n.probe(100,false);n.probe(500,false);
 assert.ok(n.snapshot().throttled);assert.equal(n.snapshot().failedProbes,2);
 assert.equal(n.snapshot().p95Ms,null);assert.equal(n.snapshot().captures,1);
 await n.waitForBackground();assert.equal(clock.time,15000);
 const second=n.startCapture({tbr:3000});
 assert.match(n.startCapture({tbr:3000}).reason,/stapsgewijs/);
 clock.advance(5000);
 const third=n.startCapture({tbr:3000});
 assert.equal(n.snapshot().captures,3);
 clock.advance(30000);assert.equal(n.snapshot().throttled,false);
 for(const task of [primary,second,third])task.release();
});

test('latency and jitter compare like requests, separate from a raw packet loss measurement',()=>{
 const {network:n,clock}=simulation();
 for(let i=0;i<6;i++)n.probe(100+i*10,true,'archive');
 n.probe(6000,true,'live');n.probe(6000,true,'live');
 assert.equal(n.snapshot().throttled,false);
 n.probe(3000,true,'archive');n.probe(100,true,'archive');
 assert.equal(n.snapshot().throttled,true);
 assert.equal(n.snapshot().p95Ms,6000);assert.equal(n.snapshot().jitterP95Ms,2900);
 clock.advance(61000);assert.equal(n.snapshot().p95Ms,null);
});

test('a provider rate limit slows queued probes, abort is immediate, reconnect jitter stays bounded',async()=>{
 const {network:n,clock}=simulation();
 n.probe(100,false,'live','CLIPVERSE_RATE');
 await n.runProbe(null,async()=>assert.equal(clock.time,15000));
 const controller=new AbortController();controller.abort();
 await assert.rejects(n.runProbe(controller.signal,()=>assert.fail()),{name:'AbortError'});
 await assert.rejects(n.startDownload(controller.signal),{name:'AbortError'});
 for(const failures of [1,2,3,4,50,1000]){
  assert.ok(resources.retryDelay(failures,()=>1)<=30000);
  assert.ok(resources.retryDelay(failures,()=>0)>=3000);
  assert.ok(resources.retryDelay(failures,()=>0)<resources.retryDelay(failures,()=>1));
 }
});

test('download reservations and paced archive body reads share the live budget',async()=>{
 const {network:n,config,clock}=simulation();
 const active=n.startCapture({tbr:6000});
 const dl=await n.startDownload();
 assert.equal(dl.rate,1250000);assert.equal(n.snapshot().reservedMbps,16);
 assert.ok(n.waitReason({tbr:6000}));
 dl.received(125000);await n.consume(425000);
 assert.equal(clock.time,1000);assert.equal(n.snapshot().receivedBytes,550000);
 dl.release();active.release();
 config.gamingMode=true;
 const game=await n.startDownload();
 assert.equal(game.rate,312500);game.release();
 assert.equal(n.snapshot().downloads,0);
});

test('one percent interrupted archive reads charge partial payloads and successful retries once',async()=>{
 const {network:n,clock}=simulation({networkMbps:10});
 const live=n.startCapture({tbr:4000});
 const size=12500;
 for(let i=1;i<=1000;i++){
  if(i%100===0){
   await n.consume(size/2);
   n.probe(500,false);
  }
  await n.consume(size);
  n.probe(125,true);
 }
 const state=n.snapshot();
 assert.equal(state.receivedBytes,1005*size);
 assert.equal(state.failedProbes,10);
 assert.equal(state.captures,1);
 assert.ok(clock.time>=state.receivedBytes/425000*1000);
 assert.ok(clock.time<30000);
 live.release();
});

test('downloader processes wait for a free slot, especially while gaming',async()=>{
 for(const gamingMode of [true,false]){
  const {network:n}=simulation({gamingMode});
  const first=await n.startDownload();
  const second=gamingMode?null:await n.startDownload();
  await assert.rejects(n.startDownload(),/netwerkruimte/);
  assert.equal(n.snapshot().downloads,gamingMode?1:2);
  first.release();
  const next=await n.startDownload();
  second?.release();next.release();assert.equal(n.snapshot().downloads,0);
 }
});

test('meter does not double charge partial lines, repeated progress, or separate sound tracks',()=>{
 let bytes=0;
 const progress=[];
 const feed=downloadMeter(n=>bytes+=n,p=>progress.push(p));
 feed('CLIPVERSE: 20.0%|200|video\r\nCLIPVERSE:  40');
 feed('.0%|400|video\nCLIPVERSE:40%|400|video\n');
 feed('CLIPVERSE:NA|100|audio\nCLIPVERSE:10%|100|video\n');
 feed('unrelated\nCLIPVERSE:100%|200|audio\n');
 assert.equal(bytes,700);assert.deepEqual(progress,[20,40,10,100]);
});

test('offline, unavailable, authorization, timeout and rate limit are not interchangeable',()=>{
 for(const [text,code] of [
  ['This channel is currently offline','offline'],
  ['not currently live','offline'],
  ['ERROR: [twitch:stream] network: The channel is not currently live','offline'],
  ['HTTP Error 429: Too Many Requests','CLIPVERSE_RATE'],
  ['Sign in to confirm your age','CLIPVERSE_ACCESS'],
  ['DRM private stream','CLIPVERSE_ACCESS'],
  ['Network offline','CLIPVERSE_NETWORK'],
  ['Connection timed out','CLIPVERSE_TIMEOUT'],
  ['Bronbewerking duurde te lang.','CLIPVERSE_TIMEOUT'],
  ['Broken JSON',undefined]
 ])assert.equal(sourceFailure(Error(text)),code);
});

test('real extractor argument construction keeps retry counts bounded and releases failed download slots',async()=>{
 const lib=fs.readFileSync(require.resolve('../lib/ingest'),'utf8');
 const source=lib.slice(lib.indexOf('const retryArgs='),lib.indexOf('const segmentPattern='));
 const {network}=simulation({gamingMode:true});
 const match={platform:'Twitch',kind:'channel',url:'https://www.twitch.tv/one'};
 let phase='live',args;
 const context={network,process:{execPath:'node'},ffmpeg:'ffmpeg',resolveLink:async()=>match,
  recognize:()=>match,sourceFailure,downloadMeter,extractor:async(argv,options)=>{
   args=argv;
   if(phase==='offline')throw Error('ERROR: [twitch:stream] one: The channel is not currently live');
   if(phase==='timeout')throw Error('Connection timed out');
   if(phase==='download'){
    options.onOutput('CLIPVERSE:40.0%|1000|video\n');
    throw Error('Cancelled download');
   }
   return JSON.stringify({is_live:true,id:'live1',formats:[360,720,1080].map(height=>({
    height,url:'signed-sentinel',protocol:'m3u8',acodec:'aac',vcodec:'h264'}))});
  }};
 require('node:vm').runInNewContext(source,context);
 const option=name=>args[args.lastIndexOf(name)+1];
 const {raw,meta}=await context.inspect(match.url,undefined,true);
 assert.equal(raw.height,720);assert.equal(meta.height,720);
 assert.doesNotMatch(JSON.stringify(meta),/signed-sentinel/);
 assert.equal(option('--retries'),'0');assert.equal(option('--extractor-retries'),'0');
 phase='offline';assert.equal((await context.inspect(match.url,undefined,true)).meta.liveStatus,'offline');
 phase='timeout';await assert.rejects(context.inspect(match.url,undefined,true),{code:'CLIPVERSE_TIMEOUT'});
 assert.equal(network.snapshot().failedProbes,1);
 phase='download';await assert.rejects(context.download(match,'tmp'),/Cancelled download/);
 assert.equal(option('--limit-rate'),'312500');assert.equal(option('--fragment-retries'),'2');
 assert.ok(args.includes('--abort-on-unavailable-fragments'));
 assert.equal(network.snapshot().downloads,0);assert.equal(network.snapshot().receivedBytes,1000);
});

test('one simulated hour per watched/captured combination with a two-read outage',t=>{
 for(const watched of [10,25,50])for(const count of [1,3,5]){
  const {network:n,clock}=simulation();
  const active=Array.from({length:count},()=>n.startCapture({tbr:4000}));
  const expected=4*count;
  assert.equal(n.snapshot().reservedMbps,expected);
  if(count===5)assert.ok(n.startCapture({tbr:1000}).reason);
  let peak=0,probes=0,lastSweep;
  for(let minute=0;minute<60;minute++){
   for(let id=0;id<watched;id++){
    const dropped=minute===30&&id<2;
    n.probe(dropped?5000:80+((id*7+minute)%50),!dropped,'live');
    probes++;
   }
   lastSweep=n.snapshot();
   if(minute===30)assert.match(n.waitReason({tbr:1000}),/traag/);
   if(minute===31&&count<5)assert.equal(n.waitReason({tbr:1000}),'');
   for(let i=0;i<6;i++){
    clock.advance(10000);
    for(const lease of active)lease.received(5000000,10);
    const sample=n.snapshot();
    assert.equal(sample.captures,count);
    peak=Math.max(peak,sample.receiveMbps);
   }
  }
  const result=n.snapshot();
  assert.equal(clock.time,3600000);
  assert.equal(result.failedProbes,2);
  assert.equal(result.receivedBytes,count*1800000000);
  assert.equal(peak,expected);assert.equal(result.receiveMbps,expected);
  assert.equal(result.p95Ms,null); // A 60-second-old probe has expired.
  assert.ok(lastSweep.p95Ms>=110&&lastSweep.p95Ms<=129);
  t.diagnostic([watched+' watched',count+' recorded',probes+' probes',peak+' Mbps',
   lastSweep.p95Ms+' ms p95',lastSweep.jitterP95Ms+' ms jitter p95'].join(' / '));
  for(const lease of active)lease.release();
  assert.equal(n.snapshot().reservedMbps,0);
 }
});

test('concurrent probe starts are staggered, capped and released on failure',async()=>{
 for(const gamingMode of [true,false]){
  let time=0,active=0,peak=0;
  const alarms=[],starts=[];
  const wait=ms=>new Promise(resolve=>alarms.push({due:time+ms,resolve}));
  const n=createBudget({now:()=>time,sleep:wait});
  n.configure(()=>({gamingMode,channels:5,networkMbps:25}));
  const probes=Array.from({length:50},(_,i)=>n.runProbe(undefined,async()=>{
   starts.push(time);peak=Math.max(++active,peak);
   await wait(850);active--;if(i===4)throw Error('test failure');
  }));
  const done=Promise.allSettled(probes);
  for(let step=0;alarms.length;step++){
   assert.ok(step<1000);
   time=Math.min(...alarms.map(a=>a.due));
   for(let i=alarms.length-1;i>=0;i--)if(alarms[i].due===time)alarms.splice(i,1)[0].resolve();
   await new Promise(resolve=>setImmediate(resolve));
  }
  assert.equal((await done).filter(p=>p.status==='rejected').length,1);
  assert.equal(peak,gamingMode?1:2);
  assert.equal(starts.length,50);assert.equal(n.snapshot().activeProbes,0);
  assert.ok(starts.slice(1).every((s,i)=>s-starts[i]>=(gamingMode?700:300)));
 }
});

test('simultaneous wakeups cannot reverse probe admission or strand a cancelled ticket',async()=>{
 let time=0;
 const timers=[],started=[];
 const network=createBudget({now:()=>time,sleep:()=>new Promise(resolve=>timers.push(resolve))});
 network.configure(()=>resources.defaults);
 await network.runProbe(undefined,async()=>{}); // Reserve the first 300 ms.
 const cancel=new AbortController();
 const submit=(id,signal)=>network.runProbe(signal,async()=>started.push(id));
 const done=Promise.allSettled([submit('oldest'),submit('cancelled',cancel.signal),submit('second'),submit('third')]);
 cancel.abort();
 // Simulate an event loop stall. All deadlines have passed at once and the
 // latest timer callback happens to run first on every wakeup.
 for(let i=0;i<3;i++){
  time+=300;
  for(const fire of timers.splice(0).reverse())fire();
  await new Promise(resolve=>setImmediate(resolve));
 }
 assert.deepEqual(started,['oldest','second','third']);
 assert.equal((await done)[1].reason.name,'AbortError');
 assert.equal(network.snapshot().waitingProbes,0);
 assert.equal(network.snapshot().activeProbes,0);
});

test('monitor releases the live reservation, checks available capacity and reuses only a fresh matching probe',async()=>{
 // Exercise the server monitor loop with isolated sources and no sockets or
 // subprocesses. No production state, paths or access tokens are necessary.
 const server=fs.readFileSync(require.resolve('../server'),'utf8');
 const loop=server.slice(server.indexOf('async function monitorStream('),server.indexOf('function interruptForRestart('));
 for(const scenario of ['no-room','lost','stop','fresh','expired','different-source','different-id']){
  const {network,config}=simulation({networkMbps:scenario==='no-room'?5:25});
  const monitor={groupRun:'test',id:'stream',url:'https://www.twitch.tv/one',platform:'Twitch',probeBroadcastId:'live1',options:{fastLive:true}};
  const meta={liveStatus:'live',platform:'Twitch',url:monitor.url,broadcastId:'live1'};
  const opening={meta:{...meta},raw:{tbr:6000,url:'private-sentinel',http_headers:{test:'private-sentinel'}},at:Date.now()};
  if(scenario==='expired')opening.at-=30000;
  if(scenario==='different-source')opening.meta.url='https://www.twitch.tv/two';
  if(scenario==='different-id')opening.meta.broadcastId='later';
  const controller=new AbortController(),broadcasts=new Map();
  let calls=0,probes=0;
  const statuses=[];
  const context={resources:{...resources,network},activeLiveRecords:new Map(),restartReason:Symbol("restart"),AbortSignal,settings:config,workSettings:()=>config,
   disk:{check(){}},all:()=>[],monitorStatus:(m,status,detail)=>statuses.push([status,detail]),broadcasts,
   save(key,state){assert.doesNotMatch(JSON.stringify(state),/private-sentinel/)},rolling:'rolling',fsp:{mkdtemp:async()=>''},path,crypto:require('node:crypto'),
   liveRetention:{session:()=>({close(){}})},retention:{target:150},
   liveRecovery:require('../lib/live-recovery'),liveLane:{busy:()=>scenario==='fresh'},
   require:key=>{assert.equal(key,'./lib/live-context');return require('../lib/live-context')},
   ingest:{
    inspect:async()=>{probes++;return {meta,raw:{tbr:6000}}},
    async capture(raw,dir,signal,seconds,fn,size,step,controls){
     calls++;assert.equal(network.snapshot().captures,1);
     assert.equal(controls.restartReason,context.restartReason);
     assert.equal(context.activeLiveRecords.get(monitor.id),monitor);
     controls.received(7500000,10);
     assert.equal(controls.recovery().hold,scenario==='fresh'?'analysis':null);
     if(scenario==='lost')throw Error('Connection reset');
     controller.abort();
    }
   }};
  require('node:vm').runInNewContext(loop,context);
  const supplied=['fresh','expired','different-source','different-id'].includes(scenario);
  await context.monitorStream(monitor,controller.signal,supplied?opening:undefined);
  assert.equal(probes,scenario==='fresh'?0:1);
  assert.doesNotMatch(JSON.stringify(monitor),/private-sentinel/);
  assert.equal(calls,scenario==='no-room'?0:1);
  assert.equal(statuses.at(-1)[0],scenario==='no-room'?'waiting':scenario==='lost'?'failed':'stopped');
  assert.equal(broadcasts.size,0);
  assert.equal(context.activeLiveRecords.size,0,'released the record on every stop or failure path');
  assert.equal(network.snapshot().captures,0);
  assert.equal(network.snapshot().receivedBytes,calls*7500000);
 }
});

test('group passes the signed source only to launch and never serializes it in status or state',async()=>{
 const group=require('../lib/live-five');
 let post,launch;
 const records=new Map();
 const {network}=simulation();
 const api=group.register({get(){},post:(route,handler)=>post=handler},{
  all:()=>[],get:key=>records.get(key),save:(key,value)=>records.set(key,structuredClone(value)),
  inspect:async url=>({meta:{url,platform:'Twitch',broadcastId:'x',liveStatus:'live'},
   raw:{tbr:5000,url:'private-sentinel',http_headers:{test:'private-sentinel'}}}),
  launch:(monitor,opening)=>launch={monitor,opening},monitors:new Map(),limit:()=>1,
  stopping:()=>false,optionsFor:x=>x,network
 });
 post({body:{names:['one'],minutes:15}},{json(){}});
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(launch.opening.raw.url,'private-sentinel');
 assert.equal(launch.monitor.probeBroadcastId,'x');
 assert.doesNotMatch(JSON.stringify([launch.monitor,api.summary(),...records.values()]),/private-sentinel/);
});
