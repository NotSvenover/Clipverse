'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const {createBudget}=require('../lib/network-budget');

function harness(initial={}){
 let now=0;
 const settings={networkMbps:10,channels:5,mode:'balanced',...initial};
 const network=createBudget({now:()=>now,sleep:async ms=>{now+=ms}});
 network.configure(()=>settings);
 return {network,settings,advance:ms=>{now+=ms},now:()=>now};
}

test('a remux is an output-size estimate, never evidence to shrink the live reservation',async()=>{
 const {network:n,advance}=harness();
 const capture=n.startCapture({tbr:6000});
 for(let i=0;i<5;i++){
  advance(10000);
  capture.received(1250000,10,'live-file');
 }
 assert.equal(n.snapshot().reservedMbps,6);
 assert.match(n.startCapture({tbr:3000}).reason,/netwerkruimte/);
 assert.equal(n.snapshot().liveFileMbps,1);
 const dl=await n.startDownload();
 dl.received(3750000);
 dl.release();
 const current=n.snapshot();
 assert.equal(current.liveFileBytes,6250000);
 assert.equal(current.receivedBytes,10000000);
 assert.equal(current.receiveMbps,2);
 assert.equal(current.receiveBasis,'includes-live-files');
 advance(30000);
 await n.consume(500);
 assert.equal(n.snapshot().receiveBasis,'reported-media');
 assert.equal(n.snapshot().liveFileMbps,0);
 assert.equal(n.snapshot().liveFileBytes,6250000);
 capture.received(11250000,10,'live-file');
 assert.equal(n.snapshot().reservedMbps,9);
 assert.match(n.waitReason({tbr:300}),/Netwerkbudget/);
 capture.release();
 capture.received(1250000,10,'live-file');
 assert.equal(n.snapshot().liveFileBytes,17500000);
 assert.equal(n.snapshot().reservedMbps,0);
});

test('Eco and game choose leaner renditions on admission and never reconfigure a running recorder',()=>{
 for(const changes of [{mode:'eco'},{gamingMode:true}]){
  const {network:n,settings}=harness({networkMbps:25});
  const variants=[{height:720,tbr:3200},{height:480,tbr:1300},{height:720,tbr:2100},{height:1080,tbr:5000}];
  const current=n.startCapture(n.chooseVariant(variants));
  Object.assign(settings,changes);
  assert.equal(n.snapshot().reservedMbps,5);
  assert.equal(n.chooseVariant(variants),variants[1]);
  assert.equal(n.snapshot().captures,1);
  current.release();
  assert.equal(n.chooseVariant(variants),variants[2]);
  assert.equal(n.chooseVariant([{height:1080,tbr:5800},{height:1080,tbr:4200}]).tbr,4200);
  assert.equal(n.chooseVariant([]),undefined);
  const next=n.startCapture(n.chooseVariant(variants));
  Object.assign(settings,{mode:'balanced',gamingMode:false});
  assert.equal(n.snapshot().reservedMbps,2.1);
  assert.equal(n.snapshot().captures,1);
  next.release();
  assert.equal(n.chooseVariant(variants),variants[3]);
 }
});

test('a conservative network reservation does not shorten recovery of already stored footage',()=>{
 function simulate(source){
  let free=1e9,now=0;
  const n=createBudget({now:()=>now});
  n.configure(()=>({channels:3,networkMbps:10,bufferMinutes:8}),()=>free);
  const lease=n.startCapture({tbr:6000});
  for(let i=0;i<15;i++){
   now+=10000;
   lease.received(1250000,10,source);
  }
  free=130000000;
  now+=1000;
  return {reserve:n.snapshot().reservedMbps,recovery:lease.recovery()};
 }
 const disk=simulate(),live=simulate('live-file');
 assert.equal(live.reserve,6);
 assert.ok(disk.reserve<2);
 assert.ok(disk.recovery.seconds>0);
 assert.deepEqual(live.recovery,disk.recovery);
});

test('Eco paces archives and caps only new background downloads',async()=>{
 const {network:n,settings,now}=harness({networkMbps:25});
 const prior=await n.startDownload();
 settings.mode='eco';
 assert.equal(prior.rate,1250000);
 await assert.rejects(n.startDownload(),/download/);
 assert.equal(n.snapshot().downloads,1);
 prior.release();
 const current=await n.startDownload();
 assert.equal(current.rate,625000);
 current.release();
 const before=now();
 await n.consume(1250000);
 assert.equal(now()-before,1750);
 assert.equal(n.snapshot().downloads,0);
 assert.equal(n.snapshot().liveFileBytes,0);
});

test('one recorder reads each closed part once, excluding holes and missing files',async()=>{
 const code=fs.readFileSync(require.resolve('../lib/ingest'),'utf8');
 let time=0,commands=0,stats=0;
 const rows='part-000000.mp4,0,10\npart-000001.mp4,40,50\npart-000002.mp4,50,60\n';
 const env={path,URL,AbortSignal,AbortController,ffmpeg:'stub',Date:{now:()=>time},
  delay:async()=>{time+=500;assert.ok(time<10000);await new Promise(r=>setImmediate(r))},
  fsp:{readFile:async()=>rows,writeFile:async()=>{},rm:async()=>{},stat:async file=>{
   stats++;
   if(file.endsWith('000002.mp4'))throw Object.assign(Error(),{code:'ENOENT'});
   return {size:7500000};
  }},
  crypto:{randomUUID:()=>'dummy'},command:async(_,args)=>{
   if(!args.includes('-segment_list'))return;
   commands++;
   // Serial downloads can lose parts from a rolling live playlist.
   assert.equal(args.includes('-http_multiple'),false);
   assert.equal(args.includes('-http_persistent'),false);
   assert.equal(args[args.indexOf('-loglevel')+1],'error');
  }};
 vm.runInNewContext(code.slice(code.indexOf('const segmentPattern='),code.indexOf('function videoKey(')),env);
 const calls=[];
 assert.ok(await env.capture({url:'https://fixture.invalid/list.m3u8',protocol:'m3u8'},
  'fixture',new AbortController().signal,90,async()=>{},3,10,{received:(...a)=>calls.push(a)}));
 assert.equal(stats,3);
 assert.equal(commands,1);
 assert.deepEqual(calls,[[15000000,20,'live-file']]);
});

test('settings distinguish recent live files from the actual network budget',()=>{
 const code=fs.readFileSync(path.resolve(__dirname,'../public/app.js'),'utf8');
 const entries={},env={$:id=>entries[id]??={}};
 vm.runInNewContext(code.slice(code.indexOf('function showNetworkBudget('),code.indexOf('const statuses=')),env);
 const state={receiveMbps:2,reservedMbps:4,limitMbps:8,receiveWindowSeconds:30};
 env.showNetworkBudget({...state,receiveBasis:'includes-live-files'});
 assert.match(entries['#prefReceived'].textContent,/≈/);
 assert.match(entries['#networkBudget'].textContent,/30 s.*MP4.*hoger/);
 env.showNetworkBudget({...state,captures:1,ecoMode:true});
 assert.match(entries['#networkBudget'].textContent,/Spaarstand.*pas mee.*MP4/);
 env.showNetworkBudget(state);
 assert.doesNotMatch(entries['#networkBudget'].textContent,/MP4/);
});
