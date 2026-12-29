'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {version}=require('../lib/archive');
const {identity}=require('../lib/archive-file');
const {key,kind}=require('../lib/archive-service');
const archiveStories=require('../lib/saved-archive-stories');
const offline=require('../lib/offline-selection');
const reveals=require('../lib/reveal-stories');
const breaks=require('../lib/interruptions');

function lines(at,...texts){
 return texts.map((text,i)=>{
  const start=at+i*2,end=start+1.6,words=text.split(' '),step=1.6/words.length;
  return {start,end,text,quality:.9,timing:'aligned',language:'en',
   words:words.map((text,k)=>({text,start:start+k*step,end:start+(k+1)*step-.01}))};
 });
}
function fixture(t,short=false){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'saved-vod-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const file=path.join(dir,'sample.mp4');
 fs.writeFileSync(file,'window');
 const sha256=require('node:crypto').createHash('sha256').update('window').digest('hex');
 const duration=short?210:450,origin=600,vod='123456789',streamId='13579',date='2026-01-10T00:00:00Z';
 const scan={start:origin+150,end:origin+duration};
 const source={id:'src',file,sha256,platform:'Twitch',broadcastId:streamId,
  media:{width:1920,height:1080,duration,audio:true},
  radar:{version,vod,streamId,date,origin,mediaEnd:origin+duration,scan,start:150,end:duration,
   identity:identity(fs.statSync(file),sha256),muted:[]}};
 const rows=lines(180,'Can I tell you a secret?','What?','I am not really a wizard.','I am your neighbor.','No way!','Sorry.');
 const options={preset:'viral-streamer',storyMix:true,language:'en',selection:'auto',range:'story',asr:true,threshold:58};
 const parent={id:'scan',type:'analyze',sourceId:source.id,options,status:'done',archiveVersion:version,
  analysisSource:source.id+':'+sha256,analysisSeconds:duration,totalAnalysisSeconds:duration,radarAudit:{seconds:150},
  checkpoint:{blocks:short?1:3,offset:duration,transcriptCount:rows.length,transcriptEnd:rows.at(-1).end}};
 const ref={sourceId:source.id,jobId:parent.id,scan:{...scan},sha256,version};
 const record={id:key(vod),version,vod,date,streamId,entries:[ref],muted:[]};
 const blocks=new Map(),clips=[];
 const save=(type,o)=>blocks.set(o.id,structuredClone(o));
 const get=(id,type)=>{
  const row=({source,job:parent,[kind]:record,transcript:blocks.get(id)})[type];
  return row?.id===id?structuredClone(row):null;
 };
 if(short)Object.assign(source,{transcriptJobId:parent.id,transcript:rows});
 else for(const offset of [0,150,300]){
  const id='scan-transcript-'+offset;
  blocks.set(id,{id,sourceId:source.id,jobId:parent.id,offset,segments:offset?[]:rows});
 }
 return {source,rows,parent,record,ref,get,save,blocks,clips};
}

// Exercise the actual route, validation and queued selection with a stub
// renderer. Neither normal source analysis nor ASR is available here.
const server=fs.readFileSync(require.resolve('../server.js'),'utf8');
function part(from,to){
 const i=server.indexOf(from),j=server.indexOf(to,i);
 assert.ok(i>=0&&j>i);
 return server.slice(i,j);
}
function request(f,analysisFrames=()=>assert.fail('unexpected image pass')){
 let handler,work,result;
 const app={post(route,fn){assert.equal(route,'/api/sources/:id/analyze');handler=fn}};
 const res={status(code){this.code=code;return this},json(body){this.body=body}};
 const api={app,fs,archiveStories,analysisRecovery:require('../lib/analysis-recovery'),reveals,breaks,
  vodContext:require('../lib/vod-context'),faces:{analysisFrames},get:f.get,
  require:name=>require(name.startsWith('node:')?name:'../'+name.slice(2)),all:type=>type==='job'?[f.parent]:f.clips,
  schedule:(job,fn)=>{work=()=>fn(new AbortController().signal)},
  newJob:data=>({...data,id:'new',clipIds:[]}),event(){},enqueue:fn=>fn(),limit:10,lookup:null,
  conflict:(job,p)=>job.breaks?.some(b=>b.confirmed&&breaks.overlap(b,p)),
  rankAll:(pool,trace,blocked)=>offline.ranked(pool,trace,blocked,{storyMix:true}),
  renderHighlights:(pool,job)=>{result=pool;job.clipIds=pool.map((_,i)=>String(i))}};
 const script=part('function sourceIssue(','function exportClip(')+
  part('function optionsFor(','const breaks=')+part('function savedStories(','async function recoverAnalysis(')+
  part("app.post('/api/sources/:id/analyze'","function schedule(")+
  'async function analyze(job,source,options,signal){'+part('if(job.extraStories){','const fullSearch=')+'}';
 Function(...Object.keys(api),script)(...Object.values(api));
 handler({params:{id:f.source.id},body:{extraStories:true,threshold:0,language:'nl'}},res);
 return {res,run:async()=>{await work();return result}};
}
function frames(length,inset=false){
 const width=160,height=96;
 const data=Buffer.alloc(width*height*3*length,125);
 if(inset)for(let y=0;y<height;y++){
  data.fill(0,y*width*3,(y*width+55)*3);
  data.fill(0,(y*width+105)*3,(y+1)*width*3);
 }
 return {data,width,height,fps:1};
}
test('a completed Twitch window uses only its owned transcript and the selected local pictures',async t=>{
 for(const short of [false,true]){
  const f=fixture(t,short),calls=[];
  const before=structuredClone([f.source,f.parent,f.record,f.blocks]);
  const {res,run}=request(f,(file,media,start,length)=>{
   assert.equal(file,f.source.file);
   calls.push([start,length]);return frames(length);
  });
  assert.equal(res.code,202);
  assert.equal(res.body.extraStories,f.parent.id);
  assert.equal(res.body.options.language,'en');
  assert.equal(res.body.options.threshold,58);
  assert.equal(res.body.archiveVersion,undefined);
  const picks=await run();
  assert.equal(res.body.status,'done');
  assert.equal(picks.length,1);
  assert.equal(picks[0].kind,'disclosure');
  assert.deepEqual(calls,[[179,13]]);
  assert.deepEqual([f.source,f.parent,f.record,f.blocks],before);
 }
});
test('an archive recheck never substitutes another analysis, partial or changed source',t=>{
 for(const change of [
  f=>f.parent.status='cancelled',f=>delete f.parent.radarAudit,f=>f.parent.type='live',
  f=>f.parent.analysisSource='changed',f=>f.parent.checkpoint.offset--,f=>f.parent.analysisSeconds--,
  f=>f.parent.checkpoint.transcriptCount++,f=>f.parent.checkpoint.transcriptEnd++,
  f=>f.parent.options.selection='all',f=>f.parent.options.language='fr',f=>f.parent.extraStories='other',f=>f.parent.sensitive=true,
  f=>f.source.locked=true,f=>f.source.radar.version='old',f=>delete f.source.radar.identity.stamp,
  f=>f.source.radar.muted.push({start:781,end:780}),f=>f.record.muted.push({end:795}),
  f=>f.ref.scan.start++,f=>f.ref.jobId='different',f=>f.ref.sha256='stale',f=>f.record.streamId='different',
  f=>f.record.entries.push({...f.ref}),f=>f.record.date='2026-01-11',f=>f.blocks.delete('scan-transcript-300'),
  f=>f.blocks.get('scan-transcript-150').sourceId='other',f=>f.blocks.get('scan-transcript-0').offset++,
  f=>f.blocks.get('scan-transcript-0').jobId='other',f=>f.blocks.get('scan-transcript-0').insets=[-1],
  f=>f.rows[0].words[0].protected=true,f=>f.rows[1].manual=true,f=>f.rows[2].start=NaN,
  f=>fs.appendFileSync(f.source.file,'changed')
 ]){
  const f=fixture(t);change(f);
  assert.equal(request(f).res.code,422,String(change));
 }
 const f=fixture(t,true);f.source.transcriptJobId='other';
 assert.equal(request(f).res.code,422);
});
test('muted handles are permitted, but neither an old nor updated mute can overlap a selected part',async t=>{
 for(const fromRecord of [false,true]){
  const f=fixture(t);
  const muted=fromRecord?f.record.muted:f.source.radar.muted;
  muted.push({start:600,end:700});
  assert.equal((await request(f,()=>frames(13)).run()).length,1);
  muted.push({start:786,end:787});
  assert.deepEqual(await request(f).run(),[]);
 }
});
test('a provider mute, manual edit or inset inside an omitted gap leaves both story parts available',async t=>{
 const f=fixture(t);
 const a=lines(10,'Here’s a tip.','If you want to open the box, good luck.');
 const b=lines(305,'Can I get another tip?','You have to be specific.','If you want to open the safe, turn the dial.','Just kidding.','You need the key!');
 f.blocks.get('scan-transcript-0').segments=a;
 f.blocks.get('scan-transcript-300').segments=b;
 f.blocks.get('scan-transcript-150').insets=[180];
 f.parent.checkpoint.transcriptCount=a.length+b.length;
 f.parent.checkpoint.transcriptEnd=b.at(-1).end;
 f.clips.push({sourceId:f.source.id,start:178,end:184,manual:true});
 f.record.muted.push({start:721,end:799});
 const reads=[];
 const picks=await request(f,(_,m,start,length)=>{reads.push([start,length]);return frames(length)}).run();
 assert.equal(picks.length,1);
 assert.equal(picks[0].segments.length,2);
 assert.deepEqual(reads,[[9,6],[304,12]]);
 f.record.muted.push({start:610,end:611});
 assert.deepEqual(await request(f).run(),[]);
});
test('future archive blocks keep the measured grid and release pending picks',async t=>{
 const f=fixture(t);
 for(const inset of [false,true]){
  const samples=Array.from({length:240},(_,i)=>({inset:inset&&i===185?{w:.35}:null}));
  offline.stage(f.save,f.parent,f.source,0,f.rows,[{score:83}],samples);
  offline.clear(f.get,f.save,f.parent,f.source,['scan-transcript-0']);
  const block=f.blocks.get('scan-transcript-0');
  assert.equal(block.pendingPicks,undefined);
  assert.equal(block.insetSamples,240);
  assert.deepEqual(block.insets,inset?[185]:[]);
  assert.equal((await request(f).run()).length,inset?0:1);
 }
 offline.stage(f.save,f.parent,{...f.source,platform:'YouTube'},0,f.rows,[],[{inset:{w:.35}}]);
 offline.clear(f.get,f.save,f.parent,f.source,['scan-transcript-0']);
 assert.equal(f.blocks.get('scan-transcript-0').insets,undefined);
});
test('a missing inset map cannot authorize a portrait inset, a short read or a replaced file',async t=>{
 const f=fixture(t);
 const inset=request(f,()=>frames(13,true));
 assert.deepEqual(await inset.run(),[]);
 assert.equal(inset.res.body.selectionTrace.events[0].reason,'broken_scene');
 await assert.rejects(request(f,()=>frames(12)).run(),/Twitch/);
 await assert.rejects(request(f,()=>{fs.appendFileSync(f.source.file,'x');return frames(13)}).run(),/Twitch/);
});
test('recheck reserves saved edits and handles concurrent changes during queue and frame inspection',async t=>{
 const f=fixture(t);
 const first=request(f);
 f.parent.status='failed';
 await assert.rejects(first.run(),/Twitch/);
 f.parent.status='done';
 const edit={sourceId:f.source.id,start:189,end:194,protected:true,manual:true};
 assert.deepEqual(await request(f,()=>{f.clips.push({...edit});return frames(13)}).run(),[]);
 assert.deepEqual(f.clips,[edit]);
 f.clips.length=0;
 f.parent.breaks=[{start:181,end:184,confirmed:true,reason:'Break'}];
 assert.deepEqual(await request(f).run(),[]);
});
