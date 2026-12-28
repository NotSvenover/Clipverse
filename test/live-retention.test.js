'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {capture}=require('../lib/ingest');
const media=require('../lib/media');
const {create,coverage}=require('../lib/live-retention');

function fixture(t){
 const DATA=fs.mkdtempSync(path.join(os.tmpdir(),'live-context-'));
 t.after(()=>fs.rmSync(DATA,{recursive:true,force:true}));
 const dir=path.join(DATA,'rolling'),store=new Map();
 fs.mkdirSync(dir);
 fs.mkdirSync(path.join(DATA,'uploads'));
 const get=(id,kind)=>structuredClone(store.get(kind+id));
 const save=(kind,r)=>store.set(kind+r.id,structuredClone(r));
 const load=(check=()=>{})=>create({DATA,get,save,media,enqueue:fn=>fn(),check,
  all:kind=>[...store.keys()].filter(k=>k.startsWith(kind)).map(k=>structuredClone(store.get(k))),
  drop:(kind,id)=>store.delete(kind+id)});
 const source=(id,start,end)=>{
  const s={id,liveWindow:{start,end,captureId:'test',estimatedStartedAt:1000000+start*1000},
   transcript:[{start:1,end:3,words:[{start:1,end:1.5,text:'Look'}]}]};
  save('source',s);
  return s;
 };
 const names=()=>fs.readdirSync(path.join(DATA,'live-context'));
 const parts=n=>Array.from({length:n},(_,i)=>{
  const file='part-'+String(i).padStart(6,'0')+'.mp4';
  fs.writeFileSync(path.join(dir,file),'sample');
  return [file,10*i,10*(i+1)];
 });
 return {dir,load,get,source,parts,names,save,DATA};
}

test('only closed, unused live files inside the application can leave the bin',t=>{
 const {load,dir,parts,source,save,DATA}=fixture(t),service=load();
 const a=source('one',20,30);
 a.liveWindow.monitorId='channel';
 a.file=path.join(DATA,'uploads','one.mp4');
 const monitor=state=>save('monitor',{id:'channel',status:'stopped',enabled:false,...state});
 const eligible=()=>service.canDiscard(a);
 assert.equal(eligible(),false);
 monitor({enabled:true});assert.equal(eligible(),false);
 monitor({status:'reconnecting'});assert.equal(eligible(),false);
 monitor({});assert.equal(eligible(),true);
 for(const change of [{temporary:true},{protected:true},{favorite:true},{file:path.join(dir,'one.mp4')}]){
  assert.equal(service.canDiscard({...a,...change}),false);
 }
 const timeline=service.session(dir,0);
 timeline.pin(a,parts(5));assert.equal(eligible(),false);
 timeline.close();assert.equal(eligible(),true);
 save('live-review',{id:'keep',sourceId:a.id});assert.equal(eligible(),false);
});

test('Delayed detection, overlap, restart and cleanup preserve other live owners',t=>{
 const {load,dir,parts,source,names}=fixture(t);
 const rows=parts(46);
 let service=load();
 const timeline=service.session(dir,500);
 timeline.pin(source('one',670,710),rows.slice(0,27));
 assert.deepEqual(service.summary('one',10),{status:'pending',before:160,after:90,gaps:[{start:770,end:830}],target:150,canExtend:true});
 timeline.pin(source('two',710,750),rows.slice(0,27));
 timeline.append(rows.slice(27,34));
 assert.equal(service.summary('one',10).status,'complete');
 assert.equal(service.summary('two',10).status,'pending');
 assert.equal(names().length,32);
 fs.rmSync(dir,{recursive:true});
 service=load();
 assert.equal(service.summary('one',10).status,'complete');
 assert.equal(service.summary('two',10).status,'partial');
 service.release('one');
 assert.equal(names().length,28);
 assert.equal(service.summary('two',10).after,120);
 service.release('two');
 assert.deepEqual(names(),[]);
});

test('Boundaries, missing segments and reconnects are explicit, never bridged',t=>{
 const {load,dir,parts,source}=fixture(t);
 const service=load(),session=service.session(dir,0);
 const rows=parts(20);
 fs.unlinkSync(path.join(dir,rows[5][0]));
 session.pin(source('a',60,90),rows);
 session.close();
 service.session(dir,200).append(rows);
 const result=service.summary('a',10);
 assert.equal(result.status,'partial');
 assert.equal(result.before,10);
 assert.deepEqual(result.gaps,[{start:-80,end:0},{start:50,end:60},{start:200,end:220}]);
 assert.equal(service.summary('missing').status,'unavailable');
});

test('Coverage subtracts late history once, including overlap and failed scans',()=>{
 const monitor={};
 coverage(monitor,0,40,true);
 coverage(monitor,50,80,false);
 coverage(monitor,70,120,true);
 assert.equal(monitor.missedSeconds,30);
 coverage(monitor,30,80,true);
 coverage(monitor,30,80,true);
 assert.deepEqual(monitor.analysisGaps,[]);
 assert.equal(monitor.recoveredSeconds,40);
 assert.equal(monitor.analyzedSeconds,120);
});
test('repeated HLS lists do not duplicate source holes or join the retained sides',t=>{
 const {load,dir,parts,source,names}=fixture(t),service=load(),timeline=service.session(dir,500);
 const raw=parts(7).map(([name,a,b],i)=>{
  const offset=i<2?0:i<5?10:12;
  return [name,a+offset,b+offset];
 });
 const prefix=timeline.normalize(raw.slice(0,2));
 timeline.pin(source('left',500,520),prefix);
 const full=timeline.normalize(raw.slice());
 timeline.append(full.slice(2));
 timeline.pin(source('middle',520,540),full);
 timeline.pin(source('right',550,570),full);
 timeline.append(timeline.normalize(raw.slice()));
 timeline.close();
 assert.deepEqual(timeline.gaps,[{at:20,seconds:10},{at:50,seconds:2}]);
 assert.equal(timeline.sourceTime(50),62);
 assert.equal(service.summary('left',10).after,10);
 assert.equal(service.summary('middle',10).before,10);
 assert.equal(service.summary('middle',10).after,20);
 assert.equal(service.summary('right',10).before,10);
 assert.equal(names().length,7);
 service.release('middle');
 assert.equal(names().length,4);
});

async function mediaRows(dir,rows){
 const file=path.join(dir,rows[0][0]);
 await media.run(['-y','-f','lavfi','-i','color=blue:size=128x72:duration=10:rate=2',
  '-c:v','libx264','-bf','0','-threads','1',file],undefined,undefined,dir,undefined,true);
 for(const row of rows.slice(1))fs.copyFileSync(file,path.join(dir,row[0]));
 fs.writeFileSync(path.join(dir,'parts.csv'),rows.map(row=>row.join(',')).join('\n')+'\n');
}

test('Real stream-copy expansion keeps source, shifts transcript and supports a later tail',async t=>{
 const {dir,parts,load,source,get}=fixture(t);
 const rows=parts(40);
 await mediaRows(dir,rows);
 const service=load(),session=service.session(dir,0);
 session.pin(source('orig',170,210),rows.slice(0,25));
 const [a,b]=await Promise.all([service.expand('orig',20),service.expand('orig',20)]);
 assert.equal(a.offset,150);
 assert.equal(a.sourceId,b.sourceId);
 assert.equal(a.sourceId,(await service.expand('orig',20)).sourceId);
 const copy=get(a.sourceId,'source');
 assert.equal(copy.media.duration,230);
 assert.equal(copy.transcript[0].words[0].start,151);
 assert.equal(copy.liveWindow.estimatedStartedAt,1020000);
 assert.equal(get('orig','source').transcript[0].start,1);
 session.append(rows.slice(25));
 service.release('orig');
 const c=await service.expand(a.sourceId,170);
 assert.equal(c.offset,0);
 assert.equal(get(c.sourceId,'source').media.duration,340);
 await assert.rejects(service.expand(c.sourceId,170),{status:409});
});

test('a hole inside a scan closes the short prefix without discarding the suffix or mixing history',async t=>{
 const {dir,load,parts}=fixture(t),timeline=load().session(dir,0);
 const rows=parts(7).map(([name,a,b],i)=>i<3?[name,a,b]:[name,a+10,b+10]);
 await mediaRows(dir,rows);
 const windows=[];
 await capture({url:'http://127.0.0.1/fixture',protocol:'m3u8'},dir,new AbortController().signal,90,
  async(file,start,end,final,history)=>{
   windows.push([start,end,final,history,(await media.probe(file)).duration]);
  },4,10,{timeline,retainSeconds:150,lookback:39,stride:4,recordingDeadline:AbortSignal.abort()});
 timeline.close();
 assert.deepEqual(timeline.gaps,[{at:30,seconds:10}]);
 assert.deepEqual(windows,[[0,30,true,0,30],[30,70,true,0,40]]);
});

test('Deadline drains recent footage first and backfills skipped ranges on one lane',async t=>{
 const {dir,load,source,parts}=fixture(t);
 const rows=parts(12);
 await mediaRows(dir,rows);
 const service=load(),timeline=service.session(dir,0);
 const windows=[],monitor={};
 let bytes=0;
 // An already expired recording deadline prevents any network process starting.
 await capture({url:'https://example.invalid/fixture',protocol:'m3u8'},dir,new AbortController().signal,90,
  async(file,start,end,final,history,material,catchUp)=>{
   const id=String(windows.length);
   timeline.pin(source(id,start,end),material);
   windows.push({start,end,final,history,catchUp});
   coverage(monitor,start,end,true);
   assert.equal((await media.probe(file)).duration,end-start);
  },4,10,{timeline,retainSeconds:150,lookback:9,stride:4,recordingDeadline:AbortSignal.abort(),
   catchUpSeconds:()=>180,bufferSeconds:()=>40,received:n=>{bytes+=n}});
 timeline.close();
 assert.equal(bytes,12*fs.statSync(path.join(dir,rows[0][0])).size);
 assert.deepEqual(windows[0],{start:70,end:120,final:true,history:10,catchUp:false});
 assert.ok(windows.slice(1).every(w=>w.catchUp&&!w.final));
 assert.equal(monitor.recoveredSeconds,70);
 assert.equal(monitor.missedSeconds,0);
 assert.equal(service.summary('0',10).before,80);
});

test('protect the first fast window once under a burst, then return to the head without inventing gap coverage',async t=>{
 const {dir,load,source,parts}=fixture(t);
 const rows=parts(30);
 await mediaRows(dir,rows);
 const service=load(),timeline=service.session(dir,0),monitor={},windows=[];
 let reported=0;
 await capture({url:'https://example.invalid/fixture',protocol:'m3u8'},dir,new AbortController().signal,90,
  async(file,start,end,final,history,material,catchUp)=>{
   timeline.pin(source('burst'+windows.length,start,end),material);
   windows.push({start,end,final,history,catchUp});
   coverage(monitor,start,end,true);
   assert.equal((await media.probe(file)).duration,end-start);
  },4,10,{timeline,retainSeconds:150,lookback:39,stride:4,recordingDeadline:AbortSignal.abort(),
   protectOpening:true,recovery:()=>({seconds:0,hold:'gaming'}),bufferSeconds:()=>40,received:(n,s)=>{reported+=s}});
 timeline.close();
 assert.equal(reported,300);
 assert.deepEqual(windows,[
  {start:0,end:40,final:false,history:0,catchUp:false},
  {start:220,end:300,final:true,history:40,catchUp:false}
 ]);
 assert.equal(monitor.missedSeconds,180);
 assert.deepEqual(monitor.analysisGaps,[{start:40,end:220}]);
 // At 15 s there are 25 s left in the opening, plus 150 s of handles.
 assert.equal(service.summary('burst0',15).after,175);
 assert.equal(service.summary('burst1',0).before,150);
});

test('a protected opening stops at a source hole and only missing history is revisited on a free lane',async t=>{
 const {dir,load,parts}=fixture(t),timeline=load().session(dir,0);
 const rows=parts(14).map(([name,a,b],i)=>i<2?[name,a,b]:[name,a+10,b+10]);
 await mediaRows(dir,rows);
 const windows=[],monitor={};
 let active=0,peak=0;
 await capture({url:'https://example.invalid/fixture',protocol:'m3u8'},dir,new AbortController().signal,90,
  async(file,start,end,final,history,material,catchUp)=>{
   peak=Math.max(peak,++active);
   windows.push([start,end,final,history,catchUp]);
   coverage(monitor,start,end,true);
   assert.equal((await media.probe(file)).duration,end-start);
   active--;
  },4,10,{timeline,retainSeconds:150,lookback:39,stride:4,recordingDeadline:AbortSignal.abort(),
   protectOpening:true,recovery:()=>({seconds:180}),bufferSeconds:()=>40});
 timeline.close();
 assert.equal(peak,1);
 assert.deepEqual(timeline.gaps,[{at:20,seconds:10}]);
 assert.deepEqual(windows,[[0,20,true,0,false],[60,140,true,40,false],[20,60,false,0,true]]);
 assert.equal(monitor.recoveredSeconds,40);
 assert.equal(monitor.missedSeconds,0);
 assert.equal(timeline.sourceTime(140),150);
});

test('Constrained capture skips backfill without feeding full retained video to analysis',async t=>{
 const {dir,load,source,parts}=fixture(t);
 const rows=parts(30);
 await mediaRows(dir,rows);
 const service=load(),timeline=service.session(dir,0),monitor={},windows=[];
 let reported=0;
 await capture({url:'https://example.invalid/fixture',protocol:'m3u8'},dir,new AbortController().signal,90,
  async(file,start,end,final,history,material,catchUp)=>{
   timeline.pin(source('recent',start,end),material);
   windows.push({start,end,final,history,catchUp});
   coverage(monitor,start,end,true);
   assert.equal((await media.probe(file)).duration,80);
  },4,10,{timeline,retainSeconds:150,lookback:39,stride:4,recordingDeadline:AbortSignal.abort(),
   catchUpSeconds:()=>0,bufferSeconds:()=>40,received:(n,s)=>{reported+=s}});
 timeline.close();
 assert.equal(reported,300);
 assert.deepEqual(windows,[{start:220,end:300,final:true,history:40,catchUp:false}]);
 assert.equal(monitor.missedSeconds,220);
 assert.equal(service.summary('recent',0).before,150);
 assert.equal(service.summary('recent',0).status,'partial');
});

test('A disk reservation denial leaves source and shared media intact, then permits retry',async t=>{
 const {dir,parts,source,load,get,names}=fixture(t);
 const rows=parts(4);
 await mediaRows(dir,rows);
 let denied=true;
 const service=load(n=>{
  assert.ok(n>0);
  if(denied)throw Object.assign(Error('quota'),{code:'CLIPVERSE_STORAGE'});
 });
 service.session(dir,0).pin(source('test',10,20),rows);
 await assert.rejects(service.expand('test',5),{code:'CLIPVERSE_STORAGE'});
 assert.equal(names().length,4);
 assert.equal(get('test','source').liveWindow.start,10);
 denied=false;
 assert.equal((await service.expand('test',5)).offset,10);
});

// Run the capture worker in a short-lived child. Exiting between SQLite
// writes leaves the same WAL and filesystem state as an interrupted process.
function crashStore(DATA,stop){
 const {DatabaseSync}=require('node:sqlite');
 const db=new DatabaseSync(path.join(DATA,'live.sqlite'));
 db.exec('PRAGMA journal_mode=WAL;CREATE TABLE IF NOT EXISTS records(id TEXT PRIMARY KEY,kind TEXT,body TEXT)');
 const get=(id,kind)=>{
  const row=db.prepare('SELECT body FROM records WHERE kind=? AND id=?').get(kind,id);
  if(row)return JSON.parse(row.body);
 };
 const all=kind=>db.prepare('SELECT body FROM records WHERE kind=?').all(kind).map(r=>JSON.parse(r.body));
 const save=(kind,r)=>{
  if(stop==='linked'&&kind==='live-context'&&r.parts.length)process.exit(77);
  db.prepare('INSERT OR REPLACE INTO records VALUES (?,?,?)').run(r.id,kind,JSON.stringify(r));
  if((stop==='journal'||stop==='missing')&&r.pending&&!r.parts.length)process.exit(77);
  if(stop==='source'&&kind==='source')process.exit(77);
  if(stop==='before-commit'&&kind==='live-context'&&!r.pending)process.exit(77);
 };
 const newJob=fields=>{
  const job={status:'queued',...fields};
  save('job',job);
  return job;
 };
 const drop=(kind,id)=>db.prepare('DELETE FROM records WHERE id=? AND kind=?').run(id,kind);
 return {service:create({DATA,get,all,save,drop,db,newJob}),get,all,save,close:()=>db.close()};
}

test('A crash before/after pin and after a source write restores one job across reconnect and flags a missing scan',t=>{
 for(const stop of ['journal','linked','source','before-commit','committed','missing']){
  const DATA=fs.mkdtempSync(path.join(os.tmpdir(),'live-wal-'));
  t.after(()=>fs.rmSync(DATA,{recursive:true,force:true}));
  const folder=path.join(DATA,'tmp','rolling','hls-abc123');
  const analysis=path.join(DATA,'tmp','live-analysis');
  fs.mkdirSync(folder,{recursive:true});fs.mkdirSync(analysis);
  const rows=Array.from({length:26},(_,i)=>{
   const name='part-'+String(i).padStart(6,'0')+'.mp4';
   fs.writeFileSync(path.join(folder,name),'run-1 part '+i);
   return [name,i*10,(i+1)*10];
  });
  fs.writeFileSync(path.join(folder,'parts.csv'),rows.map(r=>r.join(',')).join('\n')+'\npart-000026.mp4,260,27');
  fs.writeFileSync(path.join(folder,'part-000026.mp4'),'unfinished');
  const id=require('node:crypto').randomUUID(),snapshot=path.join(folder,require('node:crypto').randomUUID()+'.mp4');
  fs.writeFileSync(snapshot,'finished scan');
  const source={id,file:path.join(analysis,id+'.mp4'),temporary:true,name:'test',
   liveWindow:{monitorId:'m',captureId:'broadcast',start:650,end:690,estimatedStartedAt:1234000}};
  const child=require('node:child_process').spawnSync(process.execPath,['-e',`
   const path=require('node:path');
   const {create}=require(${JSON.stringify(require.resolve('../lib/live-retention'))});
   const store=(${crashStore})(${JSON.stringify(DATA)},${JSON.stringify(stop)});
   store.save('monitor',{id:'m',capturedSeconds:690,captureId:'broadcast'});
   store.service.session(${JSON.stringify(folder)},500).pin(${JSON.stringify(source)},${JSON.stringify(rows.slice(0,19))},
    {snapshot:${JSON.stringify(snapshot)},options:{fastLive:true}});
   process.exit(77);
  `],{windowsHide:true,timeout:10000,encoding:'utf8'});
  assert.equal(child.status,77,stop+': '+child.stderr);
  if(stop==='missing')fs.unlinkSync(snapshot);
  let store=crashStore(DATA);
  const [job]=store.all('job');
  assert.equal(store.all('job').length,1,stop);
  assert.equal(job.sourceId,id);
  assert.equal(job.options.fastLive,true);
  assert.equal(job.status,stop==='missing'?'failed':'queued');
  assert.deepEqual(store.get(id,'source'),source);
  assert.equal(store.get('m','monitor').capturedSeconds,760);
  if(stop!=='missing')assert.equal(fs.readFileSync(source.file,'utf8'),'finished scan');
  const before=store.service.summary(id,20);
  assert.deepEqual(before,{before:170,after:90,canExtend:true,gaps:[{start:760,end:820}],status:'partial',target:150});
  store.save('clip',{id:'manual',sourceId:id,start:1,end:18,title:'Edited'});
  store.close();
  fs.rmSync(folder,{recursive:true});
  // A second launch and a new recorder run cannot become the missing tail.
  store=crashStore(DATA);
  assert.deepEqual(store.all('job'),[job]);
  assert.equal(store.all('source').length,1);
  assert.equal(store.get('manual','clip').title,'Edited');
  const next=path.join(DATA,'tmp','rolling','hls-def456');
  fs.mkdirSync(next);
  const resumed=store.service.session(next,760);
  for(const [name] of rows)fs.writeFileSync(path.join(next,name),'run-2');
  const nextId=require('node:crypto').randomUUID(),second=path.join(next,require('node:crypto').randomUUID()+'.mp4');
  fs.writeFileSync(second,'second scan');
  const nextSource={...source,id:nextId,file:path.join(analysis,nextId+'.mp4'),liveWindow:{...source.liveWindow,start:760,end:800}};
  resumed.pin(nextSource,rows.slice(0,4),{snapshot:second,options:{fastLive:true}});
  resumed.append(rows.slice(4));
  resumed.close();
  assert.deepEqual(store.service.summary(id,20),before);
  assert.equal(store.service.summary(nextId,20).before,20);
  assert.equal(store.all('job').length,2);
  assert.equal(fs.readdirSync(path.join(DATA,'live-context')).length,45);
  store.close();
 }
});
