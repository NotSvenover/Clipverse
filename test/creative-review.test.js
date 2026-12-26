'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const {randomUUID}=require('node:crypto');
const express=require('express');
const {register,identity,checkedFiles}=require('../lib/creative-review');
const {plan,sourceAt,mark,film,opening}=require('../lib/creative-timeline');
const {environment}=require('../lib/creative-process');

function timeline(){
 return plan({segments:[{start:12,end:16},{start:5,end:7}],speed:2},{duration:3},25);
}
test('source coverage and the playback clock are independent after a reorder and speed change',()=>{
 const p=timeline();
 assert.deepEqual(p.edl.keep_ranges,[{start:3,end:5},{start:10,end:14}]);
 assert.equal(p.edl.removed,11);
 assert.deepEqual([0,1.5,2,2.7].map(t=>sourceAt(p,t)),[12,15,5,6.4]);
 const marks=mark(p,{scenes:[.21,2.02],silences:[[1.4,1.9],[-8,-5],[2.5,3.8],[null,1]]});
 assert.deepEqual(marks.map(m=>m.kind),['end','scene','pause','cut','pause']);
 assert.equal(marks.at(-1).end,3);
 const f=film(p,marks,{width:640,height:360});
 assert.deepEqual(f.clips.map(c=>[c.at,c.speed,c.time]),[[0,2,[10,14]],[2,2,[3,5]]]);
 assert.equal(f.markers[3].t,2);
});
test('replays count the same source frames once and never report negative removed time',()=>{
 const p=plan({segments:[{start:0,end:3},{start:0,end:2}]},{duration:5},3);
 assert.equal(p.edl.removed,0);
 assert.equal(sourceAt(p,3),0);
});
test('a gapped VOD never requires a full copy and a drifting edit never invents source times',()=>{
 const clip={segments:[{start:1,end:3},{start:9301,end:9304}]};
 const p=plan(clip,{duration:5},9306);
 assert.equal(p.compare,false);
 assert.equal(film(p,[],{width:360,height:640}).clips[0].src,'montage.mp4');
 assert.equal(sourceAt(p,3),9302);
 const drift=plan(clip,{duration:9},9306);
 assert.equal(sourceAt(drift,1),null);assert.equal(drift.compare,false);
 assert.ok(mark(drift,{scenes:[2]}).every(m=>m.source===null));
 assert.throws(()=>plan({start:-1,end:7},{duration:8},14));
});
test('the mobile overlay has no remote dependencies or untrusted copy, and uses the selected platform',()=>{
 const html=opening({hook:'</script><script>leak()',safeZone:'shorts'},3);
 assert.doesNotMatch(html,/leak|https?:|@latest/);
 assert.notEqual(html,opening({safeZone:'tiktok'},3));
 assert.throws(()=>opening({safeInset:'</style>'},3));
 const env=environment({node:'node',ffmpeg:'ffmpeg',browser:'browser',ffprobe:'probe'},
  {API_KEY:'secret',TOKEN:'secret',NODE_OPTIONS:'--require malicious',PYTHONPATH:'local'});
 assert.doesNotMatch(JSON.stringify(env),/secret|malicious|PYTHONPATH/);
 assert.equal(env.HYPERFRAMES_NO_TELEMETRY,'1');
});
async function fixture(t){
 const DATA=await fs.mkdtemp(path.join(os.tmpdir(),'cv-montage-'));
 const dir=path.join(DATA,'exports');await fs.mkdir(dir);
 const source={id:'a',file:path.join(DATA,'src.mp4'),media:{duration:20}};
 const clip={id:'123',sourceId:'a',revision:2,start:3,end:8};
 const file='preview-clip-123-2.mp4';
 await fs.writeFile(source.file,'source');
 const records=new Map([[clip.id,clip],[source.id,source]]);
 const app=express(),controllers=new Map(),pending=[];
 app.use(express.json());
 const preview=async()=>{
  await fs.writeFile(path.join(dir,file),'proof');clip.preview={file,revision:2};return true;
 };
 const env={get:id=>records.get(id),DATA,controllers,exportClip:preview,disk:{check(){}},
  newJob:fields=>{
   const job={id:randomUUID(),status:'queued',...fields};records.set(job.id,job);return job;
  },
  schedule(job,fn){
   const ac=new AbortController();controllers.set(job.id,ac);
   pending.push(async()=>{try{await fn(ac.signal);}finally{controllers.delete(job.id);}});
  },
  event(job,stage,_,progress){Object.assign(job,{stage,progress});},
  discover:()=>({local:true}),
  async generate({stage,check}){
   check();
   const files=['montage.mp4','opening.mp4','film.html','.openfilm/markers.json','marks.json','LEES-MIJ.txt'];
   await fs.mkdir(path.join(stage,'.openfilm'));
   for(const name of files)await fs.writeFile(path.join(stage,name),name);
   return {files,marks:[],seconds:5};
  }
 };
 const api=register(app,env);
 const server=await new Promise(r=>{const s=app.listen(0,'127.0.0.1',()=>r(s));});
 t.after(async()=>{
  server.closeAllConnections();await new Promise(r=>server.close(r));
  await fs.rm(DATA,{force:true,recursive:true});
 });
 const base='http://127.0.0.1:'+server.address().port+'/api/clips/123/montagecheck';
 const post=()=>fetch(base,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({revision:2})});
 return {base,post,clip,source,DATA,dir,preview,controllers,pending,api,records};
}
test('concurrent checks share a job and completed files stay bound to the exact render',async t=>{
 const f=await fixture(t);
 const [first,again]=await Promise.all([f.post(),f.post()]);
 assert.equal(first.status,202);
 const job=(await first.json()).jobId;
 assert.equal((await again.json()).jobId,job);
 assert.equal(f.pending.length,1);
 await f.pending.shift()();
 const cached=await (await f.post()).json();
 const poll=await fetch(f.base+'?revision=2&job='+job);
 assert.equal(poll.status,200);assert.deepEqual(await poll.json(),cached);
 assert.equal(f.pending.length,0);
 const route=f.base+'/'+cached.key+'/';
 assert.equal((await fetch(route+'result.json')).status,404);
 assert.equal((await fetch(route+'film.html')).status,404);
 assert.equal(await (await fetch(route+'montage.mp4')).text(),'montage.mp4');
 assert.ok((await (await fetch(route+'project.zip')).arrayBuffer()).byteLength>100);
 await fs.writeFile(path.join(f.dir,f.clip.preview.file),'different preview');
 assert.equal((await fetch(route+'montage.mp4')).status,404);
 assert.equal((await f.post()).status,202);
});
test('review does not open unrelated files or a path stored in an old preview',async t=>{
 const f=await fixture(t);await f.preview();
 const exact=identity(f.DATA,f.clip,f.source);assert.ok(exact);
 f.clip.preview.file='../src.mp4';
 assert.equal(identity(f.DATA,f.clip,f.source),undefined);
 assert.ok(!checkedFiles(f.dir,['../src.mp4']));
 f.clip.revision=5;
 assert.equal((await f.post()).status,409);
 assert.equal(f.pending.length,0);
});
test('a cancelled or stale job cannot generate a preview for another revision',async t=>{
 const f=await fixture(t);
 const req=await (await f.post()).json();
 f.controllers.get(req.jobId).abort();
 await assert.rejects(f.pending.shift()(),{name:'AbortError'});
 await f.post();f.clip.revision++;
 await assert.rejects(f.pending.shift()(),/gewijzigd/);
 assert.equal(f.clip.preview,undefined);
});
test('restart removes abandoned private stages only and purge drops review proxies alone',async t=>{
 const f=await fixture(t);
 await f.post();await f.pending.shift()();
 const root=path.join(f.DATA,'tmp','montagechecks');
 const orphan=await fs.mkdtemp(path.join(root,'work-'));
 const unrelated=path.join(root,'personal');await fs.mkdir(unrelated);
 await f.api.sweep({starting:true});await assert.rejects(fs.stat(orphan));
 assert.equal((await f.post()).status,200);
 await f.api.sweep({purge:[f.clip.id]});
 assert.deepEqual(await fs.readdir(root),['personal']);
 assert.equal(await fs.readFile(f.source.file,'utf8'),'source');
 assert.equal(await fs.readFile(path.join(f.dir,f.clip.preview.file),'utf8'),'proof');
});
