'use strict';
// Drive both production loops with a virtual clock. All provider, recorder,
// storage and decoder I/O stays in memory. A test never opens a socket.
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto');
const resources=require('../lib/resources'),liveRecovery=require('../lib/live-recovery');
const {createBudget}=require('../lib/network-budget'),{lane}=require('../lib/live-analysis');
const read=file=>fs.readFileSync(require.resolve('../'+file),'utf8');
function slice(code,a,b){
 const start=code.indexOf(a),end=code.indexOf(b,start+1);
 assert.ok(start>=0&&end>start,a);
 return code.slice(start,end);
}
const server=read('server.js');
const worker=[
 slice(read('lib/ingest'),'const segmentPattern=','function videoKey('),
 slice(server,'function monitorStatus(','const reviewShelf='),
 slice(server,'const activeLiveRecords=',"const retention=require('./lib/live-retention')"),
 slice(server,'async function monitorStream(','function interruptForRestart(')
].join('\n');

function clock(){
 const epoch=Date.UTC(2026,0,1),tasks=new Set();
 let t=0;
 class Wall extends Date{
  constructor(...args){super(...(args.length?args:[epoch+t]));}
  static now(){return epoch+t;}
 }
 function later(fn,ms){const task={fn,at:t+ms};tasks.add(task);return task;}
 function clear(task){tasks.delete(task);}
 function sleep(ms,_,{signal}={}){
  return new Promise((resolve,reject)=>{
   signal?.throwIfAborted();
   const task=later(()=>{signal?.removeEventListener('abort',cancel);resolve();},ms);
   function cancel(){clear(task);reject(signal.reason);}
   signal?.addEventListener('abort',cancel,{once:true});
  });
 }
 async function run(pending){
  let done=false,error;
  pending.then(()=>{done=true;},e=>{done=true;error=e;});
  for(let i=0;i<2000;i++){
   await new Promise(resolve=>setImmediate(resolve));
   if(done){if(error)throw error;return;}
   assert.ok(tasks.size,'monitor deadlock');
   t=Math.min(...[...tasks].map(task=>task.at));
   for(const task of [...tasks])if(task.at===t&&tasks.delete(task))task.fn();
  }
  assert.fail('monitor did not settle');
 }
 return {epoch,Wall,now:()=>t,setTimeout:later,clearTimeout:clear,sleep,run};
}

async function trial({count=3,scanMs=96000,restMs=250,total=2,stopAt,restart=false,clocked=false,delays,
                      group=false,changed=false,ptsJump,failed=false,deadline,stall=false,gameUntil,offline=false,natural=false}={}){
 const c=clock(),network=createBudget(c),liveLane=lane(),controller=new AbortController();
 const settings={...resources.defaults,channels:1},restartReason=Error('managed restart');
 network.configure(()=>settings,()=>8*1024**3,()=>8*1024**3,()=>10);
 if(gameUntil){
  settings.gamingMode=true;
  c.setTimeout(()=>{settings.gamingMode=false;},gameUntil);
 }
 if(stopAt)c.setTimeout(()=>controller.abort(restart?restartReason:undefined),stopAt);
 const DATA=path.resolve('virtual'),rolling=path.join(DATA,'tmp','rolling'),files=new Map(),records=new Map();
 const save=(kind,r)=>records.set(kind+'/'+r.id,{kind,row:structuredClone(r)});
 const all=kind=>[...records.values()].filter(r=>r.kind===kind).map(r=>r.row);
 const get=(id,kind)=>records.get(kind+'/'+id)?.row;
 const drop=(kind,id)=>records.delete(kind+'/'+id);
 const take=p=>{assert.ok(files.has(p),'premature cleanup of '+path.basename(p));return files.get(p);};
 const put=(p,v)=>files.set(p,v);
 const memfs={mkdirSync(){},existsSync:p=>files.has(p),rmSync:p=>files.delete(p),writeFileSync:put,
  lstatSync:p=>files.has(p)?{isFile:()=>true,size:100}:undefined,
  linkSync:(a,b)=>put(b,take(a)),renameSync:(a,b)=>{put(b,take(a));files.delete(a);}};
 const lib={exports:{}};
 vm.runInNewContext(read('lib/live-retention'),{module:lib,AbortSignal,require:key=>{
  if(key==='node:fs')return memfs;
  assert.ok(['node:path','node:crypto'].includes(key));return require(key);
 }});
 const retention=lib.exports;
 const store={DATA,all,get,save,drop,db:{exec(){}},
  media:{async run(args){
   const manifest=take(args[args.indexOf('-i')+1]);
   const duration=[...manifest.matchAll(/duration ([\d.]+)/g)].reduce((s,m)=>s+Number(m[1]),0);
   put(args.at(-1),{duration});
  },async probe(p){return take(p);}},
  newJob:j=>{j.status??='queued';j.clipIds=[];save('job',j);return j;},check(){}};
 const liveRetention=retention.create(store);
 const monitor={id:'fixture',url:'https://www.twitch.tv/fixture',platform:'Twitch',kind:'channel',
  options:{fastLive:true,duration:30},minutes:deadline?deadline/60000:null,watchlist:!group,enabled:!group,
  ...(group?{groupRun:'fixture',probeBroadcastId:'111'}:{})};
 const starts=[],scans=[],transport=Error('closed HLS recorder');
 let folders=0,open=0,recorders=0,analyzers=0,probes=0,fault,maxOpen=0,maxRecorders=0,maxAnalyzers=0;
 const env={DATA,rolling,crypto,path,Date:c.Wall,URL,AbortSignal,AbortController,ffmpeg:'stub',delay:c.sleep,
  all,get,save,settings,liveRecovery,liveRetention,retention,liveLane,liveAudience:new Map(),optionsFor:x=>x,
  disk:{check(){}},broadcasts:new Map(),restartReason,restoreWatchlist(){},
  resources:{...resources,network,retryDelay:n=>resources.retryDelay(n,()=>0),
   monitoringClock:min=>resources.monitoringClock(min,c.Wall.now,c)},
  require:key=>{
   if(key==='./lib/live-context')return require('../lib/live-context');
   assert.equal(key,'./lib/interest');return require('../lib/interest');
  },
  fsp:{
   async mkdtemp(prefix){maxOpen=Math.max(maxOpen,++open);return prefix+(++folders);},
   async readFile(p){return take(p);},async writeFile(p,v){put(p,v);},
   async stat(p){take(p);return {size:1250000};},async rm(p){files.delete(p);}
  },
  async removeScratch(parent,dir){
   assert.equal(parent,rolling);assert.equal(path.dirname(dir),parent);
   open--;
   for(const p of files.keys())if(path.dirname(p)===dir)files.delete(p);
  },
  async command(_,args,{cwd,signal,onSourceStart}){
   if(!args.includes('-segment_list')){
    const manifest=take(path.join(cwd,args[args.indexOf('-i')+1]));
    for(const row of manifest.split('\n'))if(row.startsWith('file '))take(path.join(cwd,row.slice(6,-1)));
    put(args.at(-1),'snapshot');return;
   }
   const first=!starts.length,csv=path.join(cwd,'parts.csv');
   starts.push(c.now());maxRecorders=Math.max(maxRecorders,++recorders);
   if(clocked)onSourceStart(1000+c.now());
   else if(ptsJump!=null)onSourceStart(1000+(first?0:count*10000+ptsJump));
   put(csv,'');
   try{
    for(let i=0;i<(first?count:4);i++){
     await c.sleep(10000,null,{signal});
     const name='part-'+String(i).padStart(6,'0')+'.mp4';
     put(path.join(cwd,name),'part');
     put(csv,take(csv)+[name,i*10,i*10+10].join(',')+'\n');
    }
    if(first&&stall)await c.sleep(360000,null,{signal});
    if(!natural&&starts.length<total)throw transport;
   }finally{recorders--;}
  },
  reviewShelf:{cleanup(s){liveRetention.release(s.id);drop('source',s.id);files.delete(s.file);}},
  async analyze(job,source,options,signal){
   if(!signal.aborted){
    maxAnalyzers=Math.max(maxAnalyzers,++analyzers);
    try{
     take(source.file);scans.push(source.liveWindow);
     const duration=delays?.[scans.length-1]??(scans.length===1?scanMs:restMs);
     await liveLane(()=>c.sleep(duration,null,{signal}));
     take(source.file);
     for(const part of get('context-'+source.id,'live-context').parts)take(path.join(DATA,'live-context',part.file));
    }catch(error){if(!signal.aborted)throw error;}
    finally{analyzers--;}
   }
   job.status=signal.aborted?(signal.reason===restartReason?'queued':'cancelled'):failed&&scans.length===1?'failed':'done';
   save('job',job);
  }};
 vm.runInNewContext(worker,env);
 env.ingest={async inspect(){
  if(offline&&probes||natural&&probes===total)return {meta:{liveStatus:'offline'}};
  assert.ok(++probes<=total);
  return {meta:{platform:'Twitch',broadcastId:changed&&probes>1?'222':'111',liveStatus:'live',broadcastStarted:c.epoch-600000},
   raw:{url:'https://fixture.invalid/live.m3u8',protocol:'m3u8',height:360,tbr:1000}};
 },async capture(...args){
  const index=starts.length;
  try{return await env.capture(...args);}
  catch(e){
   if(e!==controller.signal.reason&&e!==transport&&e.message!=='Geen nieuwe videosegmenten ontvangen.')fault??=e;
   throw e;
  }finally{if(!stopAt&&!deadline&&index===total-1)controller.abort();}
 }};
 await c.run(env.monitorStream(monitor,controller.signal));
 if(fault)throw fault;
 assert.equal(maxRecorders,1);assert.equal(maxAnalyzers,1);assert.ok(maxOpen<=Math.min(total,3));
 assert.equal(network.snapshot().captures,0);assert.equal(env.broadcasts.size,0);
 assert.equal(open,0);assert.equal(liveLane.busy(),false);
 const markers=()=>all('live-gap').flatMap(liveRecovery.rows).map(g=>[g.reason,g.start-c.epoch,g.end-c.epoch,g.evidence]);
 const prior=markers(),queued=all('job').filter(j=>j.status==='queued');
 if(restart){
  const restored=retention.create(store);
  for(const job of queued.toReversed()){
   const source=get(job.sourceId,'source');
   take(source.file);
   assert.ok(get('context-'+job.sourceId,'live-context').parts.length);
   for(let i=0;i<2;i++)liveRecovery.complete({...job,status:'done'},source,monitor,{get,save});
   restored.release(source.id);
  }
 }else assert.equal(queued.length,0);
 return {starts,scans,monitor,markers:markers(),prior,restored:queued.length,maxOpen};
}

test('a failed recorder releases its slot before a slow local scan, including a group owner',async()=>{
 for(const options of [{scanMs:250},{},{group:true},{count:5}]){
  const r=await trial(options);
  assert.deepEqual(r.starts,[0,(options.count||3)*10000+3500]);
  assert.deepEqual(r.markers,[]);
  assert.equal(r.monitor.analyzedSeconds,r.monitor.capturedSeconds);
  assert.equal(r.monitor.capturedSeconds,(options.count||3)*10+40);
 }
});
test('a clean playlist boundary rechecks the channel without waiting for a long local scan',async()=>{
 for(const group of [false,true]){
  const r=await trial({natural:true,group,scanMs:96000,clocked:true});
  assert.equal(r.starts.length,2);
  assert.ok(r.starts[1]>=32000&&r.starts[1]<=33000,'recheck after the normal two-second hold');
  assert.equal(r.maxOpen,2);
  assert.equal(r.monitor.analyzedSeconds,70);
  assert.equal(r.monitor.capturedSeconds,70);
  assert.equal(r.monitor.scans,2);
  assert.deepEqual(r.markers,[['connection',30000,r.starts[1],'source']]);
 }
});
test('clean playlist boundaries keep normal completion for a fast scan, stop and deadline',async()=>{
 const fast=await trial({natural:true,scanMs:250});
 assert.equal(fast.maxOpen,1);
 assert.ok(fast.starts[1]>=32000&&fast.starts[1]<=34500);
 const stopped=await trial({natural:true,stopAt:31000});
 assert.deepEqual(stopped.starts,[0]);
 const done=await trial({natural:true,deadline:31500});
 assert.deepEqual(done.starts,[0]);
 assert.equal(done.monitor.analyzedSeconds,30);
});
test('an offline reply to a clean boundary drains once without reopening the old broadcast',async()=>{
 const r=await trial({natural:true,group:true,offline:true,scanMs:96000});
 assert.deepEqual(r.starts,[0]);
 assert.equal(r.monitor.analyzedSeconds,30);
 assert.equal(r.monitor.scans,1);
 assert.deepEqual(r.markers,[]);
});
test('closed backlog survives releasing the lease',async()=>{
 const backlog=await trial({count:20,scanMs:163000,restMs:30000});
 assert.deepEqual(backlog.starts,[0,203500]);
 assert.equal(backlog.scans.filter(s=>s.catchUp).length,1);
 assert.equal(backlog.monitor.recoveredSeconds,40);assert.equal(backlog.monitor.missedSeconds,0);
 assert.deepEqual(backlog.markers,[]);
});
test('a second error releases the recorder while both prior sources remain available',async()=>{
 for(const group of [false,true]){
  const retry=await trial({total:3,group,clocked:true});
  assert.deepEqual(retry.starts,[0,33500,80000]);
  assert.equal(retry.maxOpen,3);
  assert.equal(retry.monitor.capturedSeconds,110);assert.equal(retry.monitor.analyzedSeconds,110);
  assert.equal(retry.monitor.missedSeconds,0);
  assert.deepEqual(retry.markers,[['connection',30000,33500,'source'],['connection',73500,80000,'source']]);
 }
});
test('a third interruption waits for a slot only while two earlier sessions are draining',async()=>{
 const blocked=await trial({total:4,scanMs:206000});
 assert.deepEqual(blocked.starts,[0,33500,80000,249500]);
 assert.deepEqual(blocked.markers,[['connection',120000,249500,undefined]]);
 const released=await trial({total:4,scanMs:66000});
 assert.deepEqual(released.starts,[0,33500,80000,132500]);
 assert.deepEqual(released.markers,[['connection',120000,132500,undefined]]);
 const sequence=await trial({total:6,delays:[206000,60000,60000]});
 assert.deepEqual(sequence.starts,[0,33500,80000,249500,381000,444000]);
 assert.equal(sequence.monitor.capturedSeconds,230);assert.equal(sequence.monitor.analyzedSeconds,230);
 assert.equal(sequence.monitor.missedSeconds,0);
});
test('Stop, a finite deadline and restart each settle all three session owners',async()=>{
 const pending={total:3,scanMs:196000};
 const stopped=await trial({...pending,stopAt:110000});
 assert.deepEqual(stopped.markers,[['analysis',0,30000,undefined],['analysis',33500,73500,undefined],['analysis',80000,100000,undefined]]);
 assert.equal(stopped.scans.length,1);
 const restored=await trial({...pending,stopAt:110000,restart:true});
 assert.deepEqual(restored.prior,stopped.markers);
 assert.equal(restored.restored,3);assert.equal(restored.monitor.recoveredSeconds,90);
 assert.deepEqual(restored.markers,[]);
 const ended=await trial({...pending,deadline:110000});
 assert.equal(ended.monitor.analyzedSeconds,90);assert.deepEqual(ended.markers,[]);
});
test('late completion cannot clear a source jump, a failed scan or a different broadcast',async()=>{
 assert.deepEqual((await trial({ptsJump:3500})).markers,[['connection',30000,33500,'source']]);
 assert.deepEqual((await trial({failed:true})).markers,[['analysis',0,30000,undefined]]);
 const changed=await trial({changed:true,count:5});
 assert.equal(changed.monitor.capturedSeconds,40);
 assert.equal(changed.monitor.analyzedSeconds,40);
 assert.deepEqual(changed.markers,[]);
 const ended=await trial({offline:true,stopAt:150000});
 assert.equal(ended.monitor.analyzedSeconds,30);
 assert.equal(ended.monitor.analysisLagSeconds,0);
 assert.deepEqual(ended.markers,[]);
});
test('a local backlog observes both an ongoing gaming hold and its release after reconnect',async()=>{
 const pending={count:20,scanMs:163000,restMs:30000};
 const held=await trial({...pending,gameUntil:300000});
 assert.equal(held.monitor.missedSeconds,40);
 assert.deepEqual(held.markers,[['analysis',40000,80000,undefined]]);
 const resumed=await trial({...pending,gameUntil:220000});
 assert.equal(resumed.monitor.missedSeconds,0);
 assert.equal(resumed.monitor.recoveredSeconds,40);
 assert.deepEqual(resumed.markers,[]);
});
test('Stop cancels both owners, whereas a recording deadline finishes the closed tail',async()=>{
 assert.deepEqual((await trial({stopAt:31000})).starts,[0]);
 const stopped=await trial({stopAt:55000});
 assert.equal(stopped.scans.length,1);
 assert.deepEqual(stopped.markers,[['analysis',0,30000,undefined],['analysis',33500,53500,undefined]]);
 const ended=await trial({deadline:55000});
 assert.equal(ended.monitor.analyzedSeconds,50);assert.deepEqual(ended.markers,[]);
});
test('a managed restart keeps both closed tails and recovers out of order exactly once',async()=>{
 const r=await trial({count:5,stopAt:76000,restart:true});
 assert.deepEqual(r.prior,[['analysis',0,50000,undefined],['analysis',53500,73500,undefined]]);
 assert.equal(r.restored,3);assert.equal(r.monitor.recoveredSeconds,70);
 assert.deepEqual(r.markers,[]);
});
test('a stalled recorder waits for the watchdog but skips a duplicate tail scan',async()=>{
 const r=await trial({stall:true,count:4,scanMs:190000});
 assert.deepEqual(r.starts,[0,133500]);
 assert.equal(r.scans.filter(w=>w.start<40).length,1);
 assert.deepEqual(r.markers,[['connection',40000,133500,undefined]]);
});
