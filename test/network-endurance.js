'use strict';
// Opt-in accelerated checks. All clocks, transfer callbacks, recorder output
// and storage are private to the fixture. No sockets or media processes.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path').posix;
const crypto=require('node:crypto');
const {createBudget}=require('../lib/network-budget');
const {coverage}=require('../lib/live-retention');
const code=name=>fs.readFileSync(require.resolve('../lib/'+name),'utf8');
const flush=()=>new Promise(resolve=>setImmediate(resolve));
function clock(){
 let time=0;
 const timers=new Set(),now=()=>time;
 function schedule(ms,fire){
  const task={at:time+ms,fire};
  timers.add(task);
  return ()=>timers.delete(task);
 }
 function sleep(ms,_,{signal}={}){
  return new Promise((resolve,reject)=>{
   signal?.throwIfAborted();
   const cancel=schedule(ms,()=>{signal?.removeEventListener('abort',abort);resolve()});
   function abort(){cancel();reject(signal.reason)}
   signal?.addEventListener('abort',abort,{once:true});
  });
 }
 const signals={any:AbortSignal.any.bind(AbortSignal),timeout(ms){
  const controller=new AbortController();
  schedule(ms,()=>controller.abort(new DOMException('Deadline','TimeoutError')));
  return controller.signal;
 }};
 async function advance(end){
  assert.ok(end>=time);
  await flush();
  while(timers.size){
   let next=Infinity;
   for(const t of timers)next=Math.min(next,t.at);
   if(next>end)break;
   time=next;
   for(const t of [...timers].reverse())if(t.at===time&&timers.delete(t))t.fire();
   await flush();
  }
  time=end;
 }
 class Wall extends Date{
  constructor(...args){super(...(args.length?args:[Wall.now()]))}
  static now(){return 1800000000000+time}
 }
 return {now,sleep,advance,schedule,signals,Wall,timers};
}
function assertIdle(budget){
 const s=budget.snapshot();
 assert.deepEqual([s.captures,s.downloads,s.activeProbes,s.waitingProbes,s.reservedMbps],[0,0,0,0,0]);
}

function groupModule(c){
 const module={exports:{}};
 const ingest=require('../lib/ingest');
 vm.runInNewContext(code('live-five'),{module,Date:c.Wall,AbortSignal:c.signals,AbortController,
  require:id=>({'./ingest':{recognize:ingest.recognize},'node:crypto':crypto})[id],
  console:{warn:message=>assert.fail(message)},Math:Object.assign(Object.create(Math),{random:()=>.5})});
 return module.exports;
}

// Exercise the real metadata parser, admission, timeout settings and error
// classification. The substitute for yt-dlp consumes only virtual time.
function liveInspector(c,network,extract){
 const src=code('ingest'),recognize=require('../lib/ingest').recognize;
 const box={Date:c.Wall,network,recognize,resolveLink:async link=>recognize(link),
  sourceFailure:require('../lib/transfer-meter').sourceFailure,process:{execPath:'node'},ffmpeg:'mock',
  async extractor(args,{signal,timeout}){
   assert.equal(timeout,16000);
   assert.equal(args[args.lastIndexOf('--extractor-retries')+1],'0');
   const {ms,error,raw}=extract(args.at(-1).split('/').pop());
   await c.sleep(Math.min(ms,timeout),undefined,{signal});
   if(ms>=timeout)throw Error('Bronbewerking duurde te lang.');
   if(error)throw Error(error);
   return JSON.stringify(raw);
  }};
 vm.runInNewContext(src.slice(src.indexOf('const retryArgs='),src.indexOf('async function download(')),box);
 return box.inspect;
}

test('eight hours of group edits, network changes, application failures and restarts',async t=>{
 const c=clock(),network=createBudget(c);
 const config={channels:8,networkMbps:20,gamingMode:false};
 network.configure(()=>config);
 const names=Array.from({length:128},(_,i)=>'station'+String(i).padStart(3,'0'));
 const records=new Map(),monitors=new Map(),captures=new Map(),history=[],errors=[],seen=new Set();
 let send,calls=0,faults=[],peak=0,gamingPeak=0,bytes=0,outages=0,staleStarts=0;
 const durations=[],keyOf=url=>url.split('/').pop();
 let parts=0;
 // Debit one complete synthetic part for each lease at ten-second boundaries.
 function part(){
  const burst=Math.floor(c.now()/300000)%12===2&&c.now()%300000===10000;
  for(const lease of captures.values()){
   const size=(burst?2:1.5)*1250000;
   lease.received(size,10);bytes+=size;parts++;
  }
  if(c.now()<8*3600000)c.schedule(10000,part);
 }
 c.schedule(10000,part);
 function launch(m,opening){
  const key=keyOf(m.url);
  if(m.groupRun&&m.groupRun!==records.get('live-five').run)staleStarts++;
  if(captures.has(key)){errors.push('duplicate '+key);return}
  const lease=network.startCapture(opening.raw);
  if(lease.reason){errors.push(lease.reason);return}
  const controller=new AbortController();
  captures.set(key,lease);
  records.set(m.id,{...m,status:'live'});
  history.push({key,at:c.now()});
  monitors.set(m.id,controller);
  controller.signal.addEventListener('abort',()=>{
   lease.release();captures.delete(key);records.delete(m.id);monitors.delete(m.id);
  },{once:true});
 }
 const group=groupModule(c).register({get(){},post:(route,handler)=>send=handler},{
  all:()=>[...records.values()].filter(r=>r.url),get:id=>records.get(id),save:(kind,m)=>records.set(m.id,m),
  launch,network,monitors,limit:()=>config.channels,stopping:()=>false,optionsFor:x=>x,
  inspect:(url,signal)=>network.runProbe(signal,async()=>{
   const key=keyOf(url),start=c.now(),lag=75+(++calls*23)%100+(calls%13===0?490:0);
   const working=network.snapshot().activeProbes;
   peak=Math.max(peak,working);
   if(config.gamingMode)gamingPeak=Math.max(gamingPeak,working);
   const code=faults.shift();
   // Late results from a cancelled provider must never revive the old group.
   await c.sleep(lag);
   if(!signal.aborted){
    network.probe(c.now()-start,!code,'live',code);
    if(code){outages++;throw Object.assign(Error('fixture'),{code})}
    seen.add(key);durations.push(lag);
   }
   return {meta:{broadcastId:key,platform:'Twitch',liveStatus:'live'},raw:{channel_id:key,tbr:1500}};
  })
 });
 function post(body,status=200){
  let actual=200,response;
  send({body},{status(n){actual=n;return this},json(x){response=x}});
  assert.equal(actual,status);
  return response;
 }
 launch({id:'manual',url:'https://www.twitch.tv/independent',platform:'Twitch'},{raw:{tbr:1500}});
 const manual=captures.get('independent');
 const run=post({names,untilShutdown:true}).run;
 await c.advance(120000);
 assert.equal(captures.size,8);
 const protectedStream=captures.get(names[0]);
 assert.ok(protectedStream);
 const promoted=[];
 for(let sweep=1;sweep<96;sweep++){
  const base=sweep*300000,phase=sweep%12;
  await c.advance(base);
  if(phase===1){
   config.gamingMode=true;config.networkMbps=8;
   const remove=[...captures.keys()].filter(key=>key!==names[0]&&key!=='independent').slice(0,2);
   post({run,remove:true,names:remove});
   assert.equal(captures.size,6);
   const add=post({run,add:true,names:[...remove,remove[0].toUpperCase(),names[0]]});
   assert.equal(add.added.length,2);
   assert.equal(add.duplicates.length,1);
   await c.advance(base+3000);
  }
  if(phase===3)config.networkMbps=34;
  if(phase===4){config.networkMbps=20;config.gamingMode=false}
  if(phase===5)config.channels=5;
  if(phase===6)config.channels=8;
  if(phase===7)faults=['CLIPVERSE_NETWORK','CLIPVERSE_NETWORK'];
  if(phase===8)faults=['CLIPVERSE_RATE'];
  if(phase===9)group.startup(true);
  const before=history.length;
  const completed=Promise.all([group.tick(),group.tick()]);
  await c.advance(base+290000);
  await completed;
  assert.equal(faults.length,0);
  assert.equal(group.summary().names.length,128);
  assert.equal(captures.get('independent'),manual);
  assert.equal(captures.get(names[0]),protectedStream);
  assert.equal(captures.size,phase===1||phase===2?6:8);
  assert.equal(history.length-before,phase===3?2:0);
  if(phase===3)promoted.push(...history.slice(before).map(x=>x.key));
  assert.equal(network.snapshot().receivedBytes,bytes);
  assert.deepEqual(errors,[]);
 }
 await c.advance(8*3600000);
 assert.equal(network.snapshot().receivedBytes,bytes);
 assert.equal(seen.size,128);assert.equal(outages,24);
 assert.equal(network.snapshot().failedProbes,outages);
 assert.equal(peak,2);assert.equal(gamingPeak,1);
 assert.equal(new Set(promoted).size,16);
 assert.equal(parts,22080);assert.equal(bytes,41430000000);
 // Stop during a live probe, then deliberately send a stale action from the old UI.
 const watched=seen.size,checks=calls,last=group.tick();
 await c.advance(c.now()+20);
 assert.equal(network.snapshot().activeProbes,1);
 post({stop:true,run});
 const next=post({names:['fresh','other'],untilShutdown:true}).run;
 assert.notEqual(next,run);
 post({run,stop:true},409);
 await c.advance(c.now()+30000);await last;
 assert.equal(staleStarts,0);
 assert.deepEqual([...captures.keys()].sort(),['fresh','independent','other']);
 group.startup(false);
 assert.equal(captures.size,1);assert.equal(captures.get('independent'),manual);
 monitors.get('manual').abort();
 assertIdle(network);
 assert.equal(c.timers.size,0);
 durations.sort((a,b)=>a-b);
 t.diagnostic(JSON.stringify({hours:8,watched,checks,outages,peak,gamingPeak,promoted:promoted.length,
  parts,mediaBytes:bytes,syntheticP95Ms:durations[Math.ceil(durations.length*.95)-1]}));
});

test('saturated gaming mode, cancelled waiters, bounded waits and mixed work after recovery',async t=>{
 const c=clock(),network=createBudget(c),settings={networkMbps:5,gamingMode:true,channels:5};
 network.configure(()=>settings);
 const live=network.startCapture({tbr:2000});
 const cancelled=new AbortController(),active=new AbortController(),events=[];
 const blocked=signal=>[
  network.startDownload(signal),
  network.runProbe(signal,()=>assert.fail('metadata started without capacity'),{background:true}),
  network.consume(51,signal)
 ];
 const failed=Promise.allSettled([...blocked(cancelled.signal),
  network.runProbe(active.signal,()=>c.sleep(4000,undefined,{signal:active.signal})),
  network.runProbe(cancelled.signal,()=>assert.fail('cancelled ticket ran'))]);
 const timed=Promise.allSettled(blocked());
 const heartbeat=network.runProbe(undefined,()=>events.push(c.now()));
 await c.advance(450);
 cancelled.abort();active.abort();
 await c.advance(1000);
 await heartbeat;
 assert.deepEqual(events,[700]);
 const stopped=await failed;
 assert.equal(stopped.length,5);
 for(const result of stopped)assert.equal(result.reason.name,'AbortError');
 await c.advance(119999);
 assert.equal(network.snapshot().waitingProbes,1);
 await c.advance(120000);
 for(const result of await timed)assert.match(result.reason.message,/Netwerkbudget/);
 assert.equal(network.snapshot().receivedBytes,102);
 assert.equal(network.snapshot().waitingProbes,0);
 assert.equal(network.snapshot().captures,1);
 assert.equal(c.timers.size,0);

 settings.networkMbps=50;
 const lease=await network.startDownload();
 const controller=new AbortController();
 const second=network.startDownload(controller.signal);
 const jobs=[],starts=[];
 for(const kind of [...Array(20).fill('live'),...Array(3).fill('metadata')]){
  jobs.push(network.runProbe(undefined,async()=>{
   starts.push({kind,wait:c.now()-120000});
   assert.equal(network.snapshot().activeProbes,1);
   await c.sleep(180);
  },{background:kind==='metadata'}));
 }
 await c.advance(120500);
 assert.equal(network.snapshot().downloads,1);
 lease.received(5000);lease.release();lease.release();
 await c.advance(121000);
 const next=await second;
 next.received(1000);next.release();
 await c.advance(140000);await Promise.all(jobs);
 const metadata=starts.filter(x=>x.kind==='metadata').map(x=>x.wait);
 assert.equal(metadata.length,3);assert.equal(starts.length,23);
 assert.ok(metadata[0]>=8000&&metadata[0]<9000);
 assert.ok(metadata[2]<starts.at(-1).wait);
 for(let i=1;i<starts.length;i++)assert.ok(starts[i].wait-starts[i-1].wait>=700);
 assert.equal(network.snapshot().receivedBytes,6102);
 assert.equal(network.snapshot().failedProbes,0);
 live.release();assertIdle(network);
 assert.equal(c.timers.size,0);
 t.diagnostic(JSON.stringify({cancelled:stopped.length,timedOut:3,heartbeatMs:events[0],metadataMs:metadata}));
});

test('a queued group check recovers after another channel returns a rate limit',async t=>{
 const c=clock(),network=createBudget(c),starts=[];
 network.configure(()=>({networkMbps:20,channels:2,gamingMode:true}));
 let send,saved;
 const group=groupModule(c).register({get(){},post:(route,handler)=>send=handler},{
  all:()=>[],get:()=>saved,save:(kind,m)=>{saved=m},launch:assert.fail,network,monitors:new Map(),
  limit:()=>2,stopping:()=>false,optionsFor:x=>x,
  inspect:liveInspector(c,network,()=>{
   const first=!starts.length;
   starts.push(c.now());
   return first?{ms:100,error:'HTTP Error 429: Too Many Requests'}:
    {ms:6000,error:'The channel is not currently live'};
  })
 });
 send({body:{names:['limited','slow'],minutes:15}},{json(){}});
 await c.advance(30000);
 const [limited,slow]=group.summary().channels;
 assert.equal(limited.failure,'CLIPVERSE_RATE');
 assert.ok(starts[1]>=15100);
 assert.equal(slow.state,'offline','the queued probe gets its full read window after the 429 hold');
 assert.equal(slow.at,1800000000000+starts[1]+6000);
 assert.equal(network.snapshot().failedProbes,1);
 assertIdle(network);
 await c.advance(120000);
 const recovery=group.tick();
 await c.advance(170000);await recovery;
 assert.ok(group.summary().channels.every(row=>row.state==='offline'));
 group.stop();assertIdle(network);
 assert.equal(c.timers.size,0);
 t.diagnostic(JSON.stringify({secondStartMs:starts[1],secondResultMs:slow.at-1800000000000,
  secondState:slow.state,secondFailure:slow.failure,faults:network.snapshot().failedProbes}));
});

test('one-hour contention matrix uses the live parser and preserves all admitted streams',async t=>{
 for(const watched of [10,25,50])for(const count of [1,3,5]){
  const c=clock(),network=createBudget(c);
  const settings={networkMbps:25,channels:count,gamingMode:false};
  const machine={disk:8*2**30,ram:8*2**30,cpu:15};
  network.configure(()=>settings,()=>machine.disk,()=>machine.ram,()=>machine.cpu);
  const names=Array.from({length:watched},(_,i)=>'station'+i);
  const streams=[],monitors=new Map(),records=new Map(),faults=[],lost=[];
  const observations=[],probe=network.probe;
  network.probe=(ms,ok,...args)=>{
   observations.push({at:c.now(),ms,ok});
   return probe(ms,ok,...args);
  };
  let post,checks=0,peak=0,gamingPeak=0,bytes=0,parts=0,peakMbps=0,lossBytes=0;
  const inspect=liveInspector(c,network,key=>{
   const active=network.snapshot().activeProbes;
   peak=Math.max(peak,active);
   if(settings.gamingMode)gamingPeak=Math.max(gamingPeak,active);
   const i=names.indexOf(key),alias=i===watched-1;
   const ms=120+(++checks*37)%140+(checks%13===1?550:0);
   const error=faults.shift();
   if(error)return {ms:110,error};
   // A second name resolves to the first live broadcast throughout the hour.
   if(i>=count&&!alias)return {ms,error:'The channel is not currently live'};
   return {ms,raw:{is_live:true,id:String(1000+(alias?0:i)),channel_id:String(i+800),
    timestamp:1800000000,formats:[{protocol:'m3u8',vcodec:'h264',acodec:'aac',height:720,
     tbr:4000,url:'https://fixture.invalid/signed'}]}};
  });
  const group=groupModule(c).register({get(){},post:(route,handler)=>post=handler},{
   all:()=>[...records.values()].filter(r=>r.url),get:id=>records.get(id),save:(kind,m)=>records.set(m.id,m),
   inspect,network,monitors,limit:()=>settings.channels,stopping:()=>false,optionsFor:x=>x,
   launch(m,opening){
    const lease=network.startCapture(opening.raw),controller=new AbortController();
    assert.ok(!lease.reason);assert.equal(opening.meta.broadcastStarted,1800000000000);
    const monitor={...m,status:'live',analyzedSeconds:0};
    records.set(m.id,monitor);monitors.set(m.id,controller);
    streams.push({lease,monitor});
    controller.signal.addEventListener('abort',()=>{
     lease.release();monitors.delete(m.id);records.delete(m.id);
    },{once:true});
   }
  });
  // Two reads lose their final 80%. Charge partial bytes immediately. Only
  // the simulated refetch advances coverage, never the incomplete payload.
  function part(){
   const from=c.now()/1000-10;
   for(const [i,{lease,monitor}] of streams.entries()){
    const interrupted=i===0&&[1800,1810].includes(from);
    const size=interrupted?1000000:5000000;
    lease.received(size,interrupted?0:10);
    bytes+=size;parts++;
    monitor.capturedSeconds=from+10;
    coverage(monitor,from,from+10,!interrupted);
    if(interrupted){lost.push(from);lossBytes+=size}
   }
   peakMbps=Math.max(peakMbps,network.snapshot().receiveMbps);
   if(c.now()<3600000)c.schedule(10000,part);
  }
  c.schedule(10000,part);
  post({body:{names,untilShutdown:true}},{json(){}});
  for(let minute=0;minute<60;minute++){
   const base=minute*60000;
   await c.advance(base);
   if(minute===5){settings.gamingMode=true;settings.networkMbps=8}
   if(minute===8){settings.gamingMode=false;settings.networkMbps=25}
   if(minute===11)machine.disk=1024;
   if(minute===12)machine.disk=8*2**30;
   if(minute===15)faults.push('Connection timed out','Connection timed out');
   if(minute===18)faults.push('HTTP Error 429: Too Many Requests');
   if(minute===24)machine.cpu=99;
   if(minute===25)machine.cpu=15;
   if(minute===28)machine.ram=1024;
   if(minute===29)machine.ram=8*2**30;
   if(minute===30){settings.networkMbps=8;settings.gamingMode=true}
   if(minute===31){settings.networkMbps=35;settings.gamingMode=false}
   const sweep=Promise.all([group.tick(),group.tick()]);
   if(minute===24){
    for(let i=1;i<=3;i++){await c.advance(base+i*1000);network.snapshot()}
   }
   if([5,11,24,28,30].includes(minute)){
    await c.advance(base+4000);
    const message={5:/Netwerk/,11:/opslag/,24:/CPU/,28:/werkgeheugen/,30:/Netwerk/};
    assert.match(network.snapshot().reason,message[minute]);
    for(const s of streams){
     const r=s.lease.recovery();
     if(minute===11)assert.equal(r.seconds,0);
     else assert.equal(r.hold,[5,30].includes(minute)?'gaming':'pressure');
    }
    const cancel=new AbortController();
    const waiting=Promise.allSettled([network.startDownload(cancel.signal),
     network.runProbe(cancel.signal,assert.fail,{background:true})]);
    await c.advance(base+4600);cancel.abort();
    for(const item of await waiting)assert.equal(item.reason.name,'AbortError');
   }
   if(minute===31){
    const {monitor}=streams[0];
    assert.equal(monitor.missedSeconds,20);
    const repair=(async()=>{
     for(const from of lost){
      await network.waitForBackground();
      await network.consume(5000000);
      bytes+=5000000;
      coverage(monitor,from,from+10,true);
     }
    })();
    await c.advance(base+30000);await repair;
    assert.equal(monitor.missedSeconds,0);assert.equal(monitor.recoveredSeconds,20);
   }
   await c.advance(base+59999);await sweep;
   assert.equal(network.snapshot().captures,count);
   assert.equal(network.snapshot().receivedBytes,bytes);
   assert.equal(streams.length,count);
   assert.equal(faults.length,0);
   for(const s of streams)assert.ok(monitors.has(s.monitor.id));
   if(minute===0||minute===59){
    const state=group.summary();
    assert.equal(state.channels.length,watched);
    assert.equal(state.channels.at(-1).shared,true);
    assert.equal(state.recording,count);
    assert.ok(!JSON.stringify(state).includes('fixture.invalid'));
   }
  }
  await c.advance(3600000);
  const stats=network.snapshot();
  assert.equal(peak,2);assert.equal(gamingPeak,1);
  assert.equal(parts,count*360);assert.equal(stats.failedProbes,3);
  assert.equal(stats.receiveMbps,count*4);
  assert.equal(stats.receivedBytes,count*360*5000000+lossBytes);
  assert.equal(stats.receivedBytes,bytes);
  assert.ok(streams.every(s=>s.monitor.analyzedSeconds===3600&&!s.monitor.missedSeconds));
  assert.equal(checks,watched*60-count*59-1); // One delayed poll after a 429.
  assert.equal(observations.length,checks);
  const recent=observations.filter(item=>item.at>c.now()-60000);
  const latencies=recent.map(item=>item.ms);
  const adjacent=recent.map((item,i)=>Math.abs(item.ms-observations[observations.length-recent.length+i-1].ms));
  const p95=x=>x.sort((a,b)=>a-b)[Math.ceil(.95*x.length)-1];
  assert.equal(stats.p95Ms,p95(latencies));
  assert.equal(stats.jitterP95Ms,p95(adjacent));
  assert.equal(stats.reason,'');
  group.stop();assertIdle(network);assert.equal(c.timers.size,0);
  t.diagnostic(JSON.stringify({watched,count,checks,parts,bytes,peakMbps,steadyMbps:stats.receiveMbps,
   lastP95:stats.p95Ms,jitterP95:stats.jitterP95Ms,recovered:streams[0].monitor.recoveredSeconds}));
 }
});

test('legacy capture keeps context but loses the exact residual gaming gap',t=>exerciseCatchUp(t,false));
test('adaptive hold retains gaming gaps locally and catches up without extra transfers',t=>exerciseCatchUp(t,true));
test('closing a capture during gaming leaves one explicit VOD gap without a stuck recorder',t=>exerciseCatchUp(t,true,true));
async function exerciseCatchUp(t,adaptive,stayInGame=false){
 const caught=adaptive&&!stayInGame;
 const c=clock(),network=createBudget(c),settings={networkMbps:10,gamingMode:false,channels:2};
 network.configure(()=>settings);
 const recording=network.startCapture({tbr:1000});
 const folder='sim/tmp/rolling/hls-A',base=2400,rows=[],files=new Set(),db=new Map();
 const sources=new Map(),storage={
  mkdirSync(){},existsSync:file=>files.has(file),rmSync:file=>files.delete(file),
  linkSync(src,dst){
   // A missing physical part must stay visible after reopening the index.
   if(src.endsWith('part-000039.mp4')||!files.has(src))throw Error('missing');
   if(files.has(dst))throw Error('duplicate link');
   files.add(dst);
  }
 };
 const module={exports:{}};
 vm.runInNewContext(code('live-retention'),{module,require:key=>({
  'node:path':path,'node:crypto':crypto,'node:fs':storage
 })[key]});
 const open=()=>module.exports.create({DATA:'sim',all:()=>[...db.values()].map(x=>structuredClone(x)),
  get:id=>sources.get(id),save:(kind,row)=>db.set(row.id,structuredClone(row)),drop:(kind,id)=>db.delete(id)});
 const index=open(),timeline=index.session(folder,base);
 for(let i=0;i<120;i++)c.schedule((i+1)*10000,()=>{
  const file='part-'+String(i).padStart(6,'0')+'.mp4';
  rows.push([file,10*i,10*i+10].join(','));
  files.add(path.join(folder,file));
 });
 const io={
  readFile:async()=>rows.join('\n')+'\n',
  stat:async file=>{assert.ok(files.has(file));return {size:1250000}},
  rm:async file=>assert.ok(files.delete(file)),
  writeFile:async(file,data)=>{
   for(const [,part] of data.matchAll(/file '([^']+)'/g))assert.ok(files.has(path.join(folder,part)));
  }
 };
 const ingest=code('ingest'),sandbox={crypto,path,AbortController,AbortSignal:c.signals,Date:c.Wall,
  URL,delay:c.sleep,ffmpeg:'mock',fsp:io,command:async(_,args,{signal})=>{
   if(args.includes('-segment_list'))await c.sleep(1201000,undefined,{signal});
   else assert.ok(args.includes('concat'));
  }};
 vm.runInNewContext(ingest.slice(ingest.indexOf('const segmentPattern='),ingest.indexOf('function videoKey(')),sandbox);
 const monitor={id:'observer',url:'https://www.twitch.tv/observer',analyzedSeconds:base};
 const spans=[],busy=[],covered=new Uint8Array(1200);
 const journal=new Map(),opened=c.Wall.now();
 // Simulate the gap after a previous two-minute interruption. Recorder
 // seconds must not be used directly as offsets into the archived broadcast.
 const recovery=require('../lib/live-recovery');
 const meta={platform:'Twitch',broadcastId:'908751',broadcastStarted:opened-(base+120)*1000};
 const track=recovery.session({monitor,meta,base,opened,save:(kind,row)=>{
  assert.equal(kind,recovery.kind);
  journal.set(row.id,structuredClone(row));
 }});
 let maxLag=0,maxMissed=0,stalls=0,marker,held=0;
 const process=async(file,start,end,final,history,material,catchUp)=>{
  if(catchUp)assert.equal(settings.gamingMode,false);
  assert.equal(busy.length,0);busy.push(file);
  const id='source-'+spans.length;
  const source={id,liveWindow:{start:start+base,end:end+base}};
  sources.set(id,source);timeline.pin(source,material);
  if(!marker&&end>=180){
   marker={id,peak:180-start};
   assert.equal(index.summary(id,marker.peak).status,'pending');
  }
  spans.push({id,start,end,final,catchUp});
  if(!stalls&&end>=240){stalls++;await c.sleep(240000)}
  else if(stalls===1&&end>=720){
   stalls++;settings.gamingMode=true;
   await c.sleep(220000);
   if(!stayInGame)c.schedule(25000,()=>{settings.gamingMode=false});
  }
  covered.fill(1,start,end);
  coverage(monitor,base+start,base+end,true);
  track();
  maxMissed=Math.max(maxMissed,monitor.missedSeconds);
  busy.pop();
 };
 const capture=sandbox.capture({url:'https://fixture.invalid/list.m3u8',protocol:'m3u8'},folder,
  new AbortController().signal,1201,process,4,10,{timeline,retainSeconds:150,lookback:39,stride:4,
   received:recording.received,bufferSeconds:()=>85,catchUpSeconds:()=>settings.gamingMode?0:600,
   recovery:adaptive?()=>recording.recovery():undefined,
   progress:(buffer,end,backlog)=>{
    monitor.capturedSeconds=base+end;
    maxLag=Math.max(maxLag,base+end-monitor.analyzedSeconds);
    if(backlog.hold==='gaming')held=Math.max(held,backlog.seconds);
   }});
 const outcome=Promise.allSettled([capture]);
 await c.advance(1230000);
 assert.equal(c.timers.size,0);
 const [result]=await outcome;
 if(result.status==='rejected')throw result.reason;
 assert.equal(result.value,true);
 track(true);
 timeline.close();
 assert.equal(stalls,2);assert.equal(spans[0].start,0);
 assert.equal(spans.filter(s=>s.final).length,1);
 assert.equal(spans.at(-1).end,1200);
 assert.equal(monitor.analyzedSeconds,base+1200);
 assert.equal(maxLag,270);
 assert.equal(monitor.recoveredSeconds,caught?220:120);
 if(adaptive)assert.ok(held>=100);
 const gaps=[];
 for(let i=0;i<covered.length;i++)if(!covered[i]){
  if(gaps.at(-1)?.end===base+i)gaps.at(-1).end++;
  else gaps.push({start:base+i,end:base+i+1});
 }
 assert.deepEqual(gaps,caught?[]:[{start:base+720,end:base+820}]);
 assert.deepEqual(monitor.analysisGaps,gaps);
 assert.equal(monitor.missedSeconds,covered.filter(n=>!n).length);
 assert.equal(network.snapshot().receivedBytes,150000000);
 const reopened=open();
 const near=spans.find(s=>s.start<=420&&s.end>=420),tail=spans.at(-1);
 for(const service of [index,reopened]){
  const first=service.summary(marker.id,marker.peak);
  assert.equal(first.status,'complete');assert.ok(first.before>=150&&first.after>=150);
  const partial=service.summary(near.id,420-near.start);
  assert.equal(partial.status,'partial');
  assert.deepEqual(structuredClone(partial.gaps),[{start:base+390,end:base+400}]);
  assert.deepEqual(structuredClone(service.summary(tail.id,1195-tail.start).gaps),[{start:base+1200,end:base+1345}]);
 }
 for(const id of sources.keys())reopened.release(id);
 assert.equal(db.size,0);assert.ok(![...files].some(file=>file.startsWith('sim/live-context/')));
 recording.release();assertIdle(network);
 const misses=recovery.list(()=>[...journal.values()]);
 assert.equal(misses.length,caught?0:1);
 if(stayInGame)await restoreEndGap(t,structuredClone(journal),meta,spans,opened);
 t.diagnostic(JSON.stringify({segments:rows.length,windows:spans.length,backfills:spans.filter(s=>s.catchUp).length,
  maxLag,maxMissed,held,recovered:monitor.recoveredSeconds,residual:gaps,base}));
}

async function restoreEndGap(t,journal,meta,spans,opened){
 const service=require('../lib/archive-service'),discovery=require('../lib/archive-discovery');
 const archive=require('../lib/archive'),media=require('../lib/archive-media'),match=require('../lib/archive-match');
 const handlers=new Map(),records=new Map(),radarState={results:[],active:false},scans=[];
 const save=(kind,row)=>records.set(kind+':'+row.id,structuredClone(row));
 const get=(id,kind)=>structuredClone(records.get(kind+':'+id));
 const all=kind=>[...records.keys()].filter(key=>key.startsWith(kind+':')).map(key=>structuredClone(records.get(key)));
 for(const row of journal.values())save('live-gap',row);
 const draft={id:'previous',title:'Keep this edit',revision:7,segments:[{start:2,end:12}]};
 save('clip',draft);
 const row={id:'581023',user_id:'42',user_login:'observer',stream_id:meta.broadcastId,
  created_at:new Date(meta.broadcastStarted).toISOString(),duration:'4000s',viewable:'public'};
 const wrong={...row,id:'581024',stream_id:'908752'};
 let attempts=0,changed=false;
 const helix=async(resource,params)=>{
  if(resource==='users')return {data:[{id:'42',login:'observer'}]};
  assert.equal(resource,'videos');
  if(params.id)return {data:[changed?{...row,stream_id:wrong.stream_id}:row]};
  return {data:[wrong,row]};
 };
 const signal=new AbortController().signal;
 const {size,mtimeMs}=fs.statSync(__filename);
 service.register({get:(k,fn)=>handlers.set(k,fn),post:(k,fn)=>handlers.set(k,fn)},{
  save,get,all,radarState,controllers:new Map(),disk:{check(){}},sourceThumbnail:async()=>{},
  begin:()=>signal,finish(){},optionsFor:x=>x,
  catalog:(target,opts,used,signal,extra)=>discovery.lookup(target,opts,used,signal,{...extra,helix}),
  discover:(target,opts,used,signal)=>discovery.discover(target,opts,used,signal,{helix}),
  newJob:job=>({...job,id:'job'+all('job').length,clipIds:[]}),
  schedule:(job,fn)=>fn(signal),
  analyze:(job,s)=>save('job',{...job,status:'done',analysisSeconds:s.media.duration,radarAudit:{}}),
  radar:{async collect(vod,dir,signal,launch,{before}){
   attempts++;
   const playlist=['#EXTM3U'];
   for(let i=0;i<400;i++){
    if(attempts===1&&i===325)playlist.push('#EXT-X-GAP');
    playlist.push('#EXTINF:10,',i+'.ts');
   }
   const windows=media.split(media.segments(playlist.join('\n'),'https://fixture.invalid/list.m3u8'),vod.picks);
   for(const w of windows){
    await before();
    const id='piece'+scans.length,sha256='fixture-'+id;
    scans.push(w.core);
    await launch({id,file:__filename,sha256,platform:'Twitch',media:{duration:w.end-w.origin},
     radar:{version:archive.version,vod:vod.id,date:vod.date,streamId:vod.streamId,scan:w.core,mode:'gaps',
      origin:w.origin,mediaEnd:w.end,identity:{size,mtimeMs,sha256}}});
   }
   return {failed:[],absent:vod.picks.flatMap(p=>archive.missing(p,windows.map(w=>w.core)))};
  }}
 });
 async function api(endpoint,body={}){
  const res={once(){},set(){},json(x){this.value=structuredClone(x)},status(code){this.code=code;return this}};
  await handlers.get('/api/radar'+endpoint)({body,is:()=>true},res);
  assert.ok(!res.code||res.code===202,JSON.stringify(res.value));
  return res.value;
 }
 const [gap]=await api('/missed'),liveGap=gap.id;
 assert.equal(gap.end-gap.start,100000);
 const [preview]=await api('/preview',{liveGap});
 assert.equal(preview.vod,row.id);
 assert.deepEqual(preview.range,{start:3210,end:3370,mark:null});
 assert.equal(attempts,0);
 const body={source:row.id,mode:'gaps',liveGap,from:3210,to:3370};
 changed=true;await api('',body);changed=false;
 assert.equal(radarState.results[0].code,'identity');assert.equal(attempts,0);
 await api('',body);
 assert.deepEqual((await api('/coverage'))[0].gaps,[{start:3250,end:3260}]);
 await api('',body);
 assert.deepEqual(scans,[{start:3210,end:3250},{start:3260,end:3370},{start:3250,end:3260}]);
 const [report]=await api('/coverage');
 assert.equal(report.state,'complete');assert.equal(report.seconds.review,160);
 assert.equal((await api('/preview',{liveGap}))[0].estimate.windows,0);
 await api('',body);
 assert.equal(attempts,2);assert.equal(all('job').length,3);
 assert.deepEqual(get(draft.id,'clip'),draft);
 const window=spans.find(w=>w.start===820);
 assert.ok(window);
 const live={...meta,id:window.id,media:{duration:window.end-window.start},
  liveWindow:{estimatedStartedAt:opened+window.start*1000}};
 const timing=match.clock({sourceId:window.id,start:2,end:12},live,get('piece1','source'));
 assert.equal(timing.expected,80);
 assert.equal(match.classify([],timing).eligible,false);
 t.diagnostic(JSON.stringify({gapSeconds:100,vod:preview.range,scans,attempts,expectedShift:timing.expected}));
}
