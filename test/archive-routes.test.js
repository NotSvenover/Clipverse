'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const service=require('../lib/archive-service'),archive=require('../lib/archive');
const discovery=require('../lib/archive-discovery'),media=require('../lib/archive-media');
const matches=require('../lib/archive-match');
const stat=fs.statSync(__filename);
const id='47289912',date='2024-01-02T21:15:00Z';
const base={id,host:'Example',streamId:'1234',date,duration:900,muted:null};
const signal=new AbortController().signal;
function source(n,scan){
 const origin=Math.max(0,scan.start-150),mediaEnd=Math.min(base.duration,scan.end+150);
 return {id:'source'+n,sha256:'hash'+n,file:__filename,platform:'Twitch',media:{duration:mediaEnd-origin},radar:{
  origin,mediaEnd,scan,streamId:base.streamId,date,vod:id,format:'480p',mode:'full',version:archive.version,
  identity:{size:stat.size,mtimeMs:stat.mtimeMs,sha256:'hash'+n}}};
}
function application(overrides={}){
 const handlers=new Map(),records=new Map(),scheduled=[],radarState={results:[],active:false};
 let acquisitions=0,pages=0,controller;
 const app={post:(key,handler)=>handlers.set(key,handler),get:(key,handler)=>handlers.set(key,handler)};
 const save=(k,v)=>records.set(k+':'+v.id,structuredClone(v));
 const get=(id,k)=>structuredClone(records.get(k+':'+id));
 const all=k=>[...records.keys()].filter(x=>x.startsWith(k+':')).map(x=>structuredClone(records.get(x)));
 const dependencies={get,save,all,radarState,DATA:__dirname,optionsFor:opts=>opts,controllers:new Map(),
  enqueue:fn=>fn(),localLines:()=>[],sourceThumbnail:async()=>{},disk:{check(){}},network:{waitForBackground:async()=>{}},
  begin(){controller=new AbortController();return controller.signal},stop(){controller.abort()},finish(){},
  async catalog(){return [{...base}]},
  async discover(t,opts){
   pages++;
   return {...base,mode:opts.mode,range:archive.bounds(base.duration,opts,t.mark)};
  },
  newJob(fields){
   const job={id:'job'+all('job').length,status:'queued',clipIds:[],...fields};
   save('job',job);return job;
  },
  schedule(job,fn){scheduled.push(job.id);fn(signal)},
  analyze(job,s){
   Object.assign(job,{status:'done',analysisSeconds:s.media.duration,radarAudit:{seconds:s.media.duration},checkpoint:{blocks:1}});
   s.transcriptJobId=job.id;s.transcript=[{start:1,end:3,text:'These words were transcribed'}];
   save('job',job);save('source',s);
  },
  radar:{async collect(vod,DATA,signal,launch,{update,before}){
   update({total:vod.picks.length,format:'480p',bytes:1000});
   for(const p of vod.picks){await before();await launch(source(acquisitions++,{start:p.start,end:p.end}))}
   return {failed:[],absent:[]};
  }},
  ...overrides};
 service.register(app,dependencies);
 async function api(endpoint,body={},json=true){
  const res={statusCode:200,status(code){this.statusCode=code;return this},json(value){this.value=structuredClone(value)},set(){},once(){},sendStatus(n){this.statusCode=n}};
  await handlers.get('/api/radar'+endpoint)({body,is:()=>json},res);
  return {code:res.statusCode,value:res.value};
 }
 return {get,save,all,api,radarState,scheduled,get acquisitions(){return acquisitions},get pages(){return pages}};
}
test('recover a live session from the exact VOD clock only after preview, never redo a covered interval',async()=>{
 const app=application(),recovery=require('../lib/live-recovery');
 const active={id:'watcher',url:'https://twitch.tv/Example',capturedSeconds:410,analyzedSeconds:410,analysisGaps:[{start:230,end:312}]};
 const capture=recovery.session({monitor:active,meta:{platform:'Twitch',broadcastId:'1234',broadcastStarted:Date.parse(date)},
  base:120,opened:Date.parse(date)+254000,save:app.save});
 capture(true);
 const list=(await app.api('/missed')).value;
 assert.equal(list.length,1);assert.equal(list[0].channel,'example');
 assert.equal(list[0].streamId,undefined);
 const liveGap=list[0].id;
 const preview=await app.api('/preview',{liveGap});
 assert.equal(preview.code,200);
 const [row]=preview.value;
 assert.equal(row.vod,id);assert.deepEqual(row.range,{start:334,end:476,mark:null});
 assert.ok(row.estimate.transferMB>0);
 assert.equal(app.scheduled.length,0);assert.equal(app.acquisitions,0);
 assert.equal((await app.api('',{source:id,liveGap})).code,400);
 const confirm={source:id,mode:'gaps',from:334,to:476,liveGap};
 const changed=await app.api('',{...confirm,to:477});
 assert.equal(changed.code,202);
 assert.equal(app.radarState.results[0].code,'changed');
 assert.equal(app.acquisitions,0);
 await app.api('',confirm);assert.equal(app.acquisitions,1);
 assert.equal((await app.api('/preview',{liveGap})).value[0].estimate.windows,0);
 await app.api('',confirm);assert.equal(app.acquisitions,1);
 active.analysisGaps=[];capture(true);
 assert.equal((await app.api('/preview',{liveGap})).code,400);
 assert.equal((await app.api('',confirm)).code,400);
 assert.equal((await app.api('/missed')).value.length,0);
});
function gapFixture(app){
 const liveStart=Date.parse(date);
 const item={start:liveStart+364000,end:liveStart+461000,reason:'connection',evidence:'source'};
 const journal={id:'live-gap-'+require('node:crypto').randomUUID(),channel:'example',monitorId:'watcher',
  streamId:base.streamId,liveStart,items:[item]};
 app.save('live-gap',journal);
 const liveGap=journal.id+'_'+item.start+'_'+item.end;
 return {journal,item,request:{source:id,mode:'gaps',from:334,to:491,liveGap},
  status:async()=> (await app.api('/missed')).value[0].archiveStatus};
}
test('97-second interruption stays in the live journal while the exact archive pass queues, fails, retries and finishes',async()=>{
 const app=application(),{journal,request,status}=gapFixture(app);
 assert.equal(await status(),'open');
 await app.api('',request);
 const job=app.get('job0','job');
 for(const state of ['queued','running','paused','failed']){
  app.save('job',{...job,status:state});
  assert.equal(await status(),state);
  const estimate=(await app.api('/preview',{liveGap:request.liveGap})).value[0].estimate;
  assert.equal(estimate.windows,state==='failed'?1:0);
 }
 await app.api('',request);
 assert.equal(await status(),'complete');
 assert.equal(app.acquisitions,1);
 assert.deepEqual(app.scheduled,['job0','job0']);
 assert.deepEqual(app.get(journal.id,'live-gap'),journal);
 const result=(await app.api('/missed')).value[0];
 assert.deepEqual(Object.keys(result).sort(),['archiveStatus','channel','end','evidence','id','monitorId','reason','start']);
 const record=app.get(service.key(id),service.kind);
 app.save(service.kind,{...record,status:'fetching',entries:[]});
 app.radarState.active=true;
 assert.equal(await status(),'fetching');
 app.radarState.active=false;
 assert.equal(await status(),'interrupted');
 app.save(service.kind,{...record,status:'stopped',entries:[]});
 assert.equal(await status(),'interrupted');
 app.save(service.kind,{...record,status:'failed',entries:[]});
 assert.equal(await status(),'failed');
 app.save(service.kind,record);
 app.save('job',{...job,status:'cancelled'});
 assert.equal(await status(),'interrupted');
 await app.api('',request);
 assert.equal(await status(),'complete');
 assert.equal(app.acquisitions,1);
 assert.deepEqual(app.scheduled,['job0','job0','job0']);
});
test('a revised gap, different stream, shifted clock or stale local file cannot inherit a completed pass',async()=>{
 const app=application(),{journal,item,request,status}=gapFixture(app);
 await app.api('',request);
 assert.equal(await status(),'complete');
 for(const change of [{streamId:'999'},{channel:'other'},{liveStart:null},{liveStart:journal.liveStart-30001}]){
  app.save('live-gap',{...journal,...change});
  assert.equal(await status(),'open');
 }
 app.save('live-gap',{...journal,items:[{...item,start:item.start+1}]});
 assert.equal(await status(),'changed');
 app.save('live-gap',journal);
 const source=app.get('source0','source'),r=source.radar;
 for(const change of [{file:__filename+'.absent'},{trashedAt:Date.now()},{temporary:true},{sha256:'other'},
   {radar:{...r,identity:{...r.identity,mtimeMs:0}}},{radar:{...r,date:new Date(journal.liveStart+1).toISOString()}},
   {radar:{...r,streamId:'other'}},{radar:{...r,scan:{start:330,end:500}}},{radar:{...r,mediaEnd:r.scan.end-1}}]){
  app.save('source',{...source,...change});
  assert.equal(await status(),'stale');
  assert.equal((await app.api('/preview',{liveGap:request.liveGap})).value[0].estimate.windows,1);
 }
 app.save('source',source);
 const job=app.get('job0','job');
 for(const change of [{analysisSeconds:job.analysisSeconds-1},{radarAudit:null},{sourceId:'x'},{archiveVersion:'old'}]){
  app.save('job',{...job,...change});
  assert.equal(await status(),'failed');
 }
 app.save('job',job);
 assert.equal(await status(),'complete');
 const record=app.get(service.key(id),service.kind);
 app.save(service.kind,{...record,id:service.key('9000'),vod:'9000'});
 assert.equal(await status(),'open');
});
test('separate scans must cover the gap and both margins without counting the surrounding editable media',async()=>{
 const app=application(),{request,status}=gapFixture(app);
 await app.api('',{source:id,mode:'full',from:364,to:461});
 assert.equal(await status(),'partial');
 const first=app.get('job0','job');
 app.save('job',{...first,status:'queued'});
 assert.equal(await status(),'partPending');
 app.save('job',first);
 await app.api('',request);
 assert.equal(await status(),'complete');
 assert.equal(app.acquisitions,3);
 const last=app.get('job2','job');
 app.save('job',{...last,status:'queued'});
 assert.equal(await status(),'queued');
 app.save('job',{...last,status:'failed'});
 assert.equal(await status(),'partial');
 app.save('job',last);
 await app.api('',{source:id,mode:'full',from:650,to:800});
 assert.equal(await status(),'complete');
});
test('only overlapping files are checked once per refresh and even a millisecond of missing margin remains open',async()=>{
 const app=application(),{journal,item,request,status}=gapFixture(app);
 await app.api('',{source:id,mode:'full'});
 const items=Array.from({length:20},(_,i)=>({...item,start:item.start+i*10000,end:item.start+i*10000+2000}));
 app.save('live-gap',{...journal,items});
 const reads=[];
 const result=require('../lib/archive-gap-status').list(app.all,{
  get(key,kind){reads.push(kind+':'+key);return app.get(key,kind)}
 },()=>false);
 assert.equal(result.length,20);
 assert.ok(result.every(row=>row.archiveStatus==='complete'));
 assert.deepEqual(reads,['source:source1','job:job1']);
 app.save('live-gap',journal);
 const middle=app.get('source1','source'),record=app.get(service.key(id),service.kind);
 record.entries[1].scan.start=middle.radar.scan.start=request.from+.001;
 app.save('source',middle);app.save(service.kind,record);
 assert.equal(await status(),'partial');
 assert.equal((await app.api('/preview',{liveGap:request.liveGap})).value[0].estimate.windows,1);
});
test('preview has no media side effects, validates input and rejects concurrent runs',async()=>{
 const app=application();
 assert.equal((await app.api('',{},false)).code,400);
 assert.equal((await app.api('',{source:'example',from:150,to:25})).code,400);
 const {value:[row]}=await app.api('/preview',{source:id,mode:'full'});
 assert.equal(row.estimate.windows,3);assert.equal(app.acquisitions,0);
 app.radarState.active=true;
 assert.equal((await app.api('',{names:['example']})).code,409);
});
test('default preview and analysis cover the entire VOD once with automatic story selection',async()=>{
 const app=application(),body={source:id};
 const [row]=(await app.api('/preview',body)).value;
 assert.equal(row.mode,'full');
 assert.deepEqual(row.estimate,{windows:3,seconds:900,analysisSeconds:1500,transferMB:225,storageMB:375});
 assert.equal(app.scheduled.length,0);
 await app.api('',body);
 assert.equal(app.acquisitions,3);
 for(const {options} of app.all('job')){
  assert.equal(options.range,'story');assert.equal(options.selection,'auto');
  assert.equal(options.storyMix,true);assert.equal(options.humorOnly,false);
 }
 const [report]=(await app.api('/coverage')).value;
 assert.equal(report.state,'complete');assert.equal(report.seconds.review,900);
 assert.deepEqual(report.gaps,[]);
 await app.api('',body);
 assert.equal(app.scheduled.length,3);
});
test('manual duration, count and time range stay explicit and a later default scan fills only missing seconds',async()=>{
 const app=application();
 await app.api('',{source:id,count:'3',range:'compact',from:280,to:570,humorOnly:true});
 const {options}=app.get('job0','job');
 assert.equal(options.range,'compact');assert.equal(options.selection,'3');
 assert.equal(options.humorOnly,true);assert.equal(options.storyMix,false);
 assert.deepEqual(app.get('source0','source').radar.scan,{start:280,end:570});
 await app.api('',{source:id});
 const [row]=(await app.api('/coverage')).value;
 assert.equal(row.state,'complete');assert.equal(row.seconds.review,900);
 assert.equal(archive.duration(row.windows.map(w=>w.core)),900);
 assert.equal(app.get('job0','job').options.selection,'3');
});
test('completed extra stories update the result without extending or double counting the scan',async()=>{
 const app=application();
 await app.api('',{source:id});
 const parent=app.get('job0','job'),src=app.get(parent.sourceId,'source');
 const analysisSource=src.id+':'+src.sha256;
 app.save('job',{...parent,analysisSource});
 const pass={id:'extra',type:'analyze',sourceId:src.id,extraStories:parent.id,status:'done',analysisSource,clipIds:['result']};
 const clip={id:'result',analysisJobId:pass.id,sourceId:src.id,start:22,end:29,revision:1,autoGenerated:true};
 const first=async()=> (await app.api('/coverage')).value[0];
 app.save('clip',clip);
 for(const patch of [{status:'running'},{extraStories:'other'},{analysisSource:'stale'},{sourceId:'changed'}]){
  app.save('job',{...pass,...patch});
  assert.equal((await first()).seconds.rejected,900);
 }
 app.save('job',pass);
 const row=await first();
 assert.equal(row.seconds.rejected,900-(src.radar.scan.end-src.radar.scan.start));
 assert.equal(row.seconds.render,0);
 assert.equal(row.seconds.review,900);
 assert.equal(row.windows.find(w=>w.jobId===parent.id).state,'reviewed');
 for(const patch of [{trashedAt:'today'},{autoGenerated:false},{analysisJobId:'other'},{sourceId:'other'}]){
  app.save('clip',{...clip,...patch});
  assert.equal((await first()).seconds.rejected,900);
 }
});
test('joined callbacks credit played shots on each original clock, never handles or gaps',async()=>{
 const app=application();
 await app.api('',{source:id});
 const imports=['job0','job1','job2'].map(job=>{
  const source=app.get(app.get(job,'job').sourceId,'source');
  return {id:source.id,job,origin:source.radar.origin,hash:source.sha256};
 });
 const callback={version:1,identity:'proof',from:100,to:840,vod:id,imports};
 app.save('source',{id:'derived',sha256:'checksum',callback});
 app.save('job',{id:'join',type:'analyze',callback,sourceId:'derived',status:'done',analysisSource:'derived:checksum',clipIds:['out']});
 app.save('clip',{id:'out',analysisJobId:'join',revision:1,autoGenerated:true,sourceId:'derived',
  start:3,end:610,segments:[{start:3,end:7},{start:590,end:610}]});
 const first=async()=> (await app.api('/coverage')).value[0];
 const row=await first();
 assert.equal(row.seconds.review,900);
 assert.equal(row.seconds.rejected,300);
 assert.equal(row.seconds.render,0);
 app.save('source',{id:'derived',sha256:'replaced',callback});
 assert.equal((await first()).seconds.rejected,900);
});
test('estimate uses only completed, unmuted windows of this run and ignores waiting or missing baselines',()=>{
 const {estimate}=require('../lib/archive-coverage');
 const windows=Array.from({length:5},(_,i)=>({jobId:i,core:{start:i*250,end:(i+1)*250}}));
 const report={windows,seconds:{review:1000,pending:250}};
 const row={mode:'full',jobs:[0,1,2,3,4],status:'fetching',range:{start:0,end:7000}};
 const get=id=>({status:id===4?'running':'done',analysisClock:{workMs:id===2?1200000:75000}});
 assert.equal(estimate(row,report,get),30);
 for(const change of [{mode:'quick'},{jobs:[0,0,1,4]},{partial:true},{status:'interrupted'},
  {muted:[{start:0,end:501}]},{error:'offline'}])assert.equal(estimate({...row,...change},report,get),undefined);
 assert.equal(estimate(row,report,i=>i===4?{status:'paused'}:get(i)),undefined);
 assert.equal(estimate(row,{...report,seconds:{review:7000}},get),undefined);
});
test('resume reuses verified files after restart, leaves pending work alone and retries failed checkpoints',async()=>{
 const app=application();
 const reply=await app.api('',{source:id,mode:'full',count:'auto',storyMix:true,humorOnly:false});
 assert.equal(reply.code,202);
 assert.equal(app.acquisitions,3);assert.equal(app.pages,1);
 const [first]=(await app.api('/coverage')).value;
 assert.equal(first.seconds.review,900);assert.equal(first.seconds.media,900);
 assert.equal(first.seconds.speech,6);assert.equal(first.seconds.render,0);
 assert.equal(first.seconds.rejected,900);assert.equal(first.state,'complete');
 const old=app.get('job1','job');
 assert.equal(old.options.selection,'auto');
 assert.equal(old.options.storyMix,true);
 const record=app.get(service.key(id),service.kind);
 app.save(service.kind,{...record,status:'fetching'});
 assert.equal((await app.api('/coverage')).value[0].status,'interrupted');
 app.save('job',{...old,status:'running'});
 await app.api('',{source:id,mode:'gaps'});
 assert.equal(app.pages,1);assert.equal(app.acquisitions,3);assert.equal(app.scheduled.length,3);
 const [waiting]=(await app.api('/coverage')).value;
 assert.equal(waiting.seconds.pending,300);assert.equal(waiting.seconds.review,600);
 app.save('job',{...old,status:'failed',checkpoint:{offset:150}});
 await app.api('',{source:id,mode:'gaps'});
 assert.equal(app.pages,1);assert.equal(app.acquisitions,3);
 assert.deepEqual(app.scheduled,['job0','job1','job2','job1']);
 assert.equal(app.all('job').length,3);assert.equal(app.all('source').length,3);
 assert.equal((await app.api('/coverage')).value[0].seconds.review,900);
 const stale=app.get('source1','source');
 stale.radar.identity.mtimeMs++;
 app.save('source',stale);
 const [changed]=(await app.api('/coverage')).value;
 assert.deepEqual(changed.gaps,[{start:300,end:600}]);
 assert.equal(changed.seconds.stale,300);
 await app.api('',{source:id,mode:'gaps'});
 assert.equal(app.acquisitions,4);assert.equal(app.pages,1);
 assert.equal((await app.api('/coverage')).value[0].state,'complete');
});
test('stopping collection does not cancel the job already scheduled and never counts a missing tail',async()=>{
 let app;
 app=application({radar:{async collect(vod,dir,signal,launch){
  await launch(source(0,{start:0,end:300}));
  await app.api('/stop');signal.throwIfAborted();
 }}});
 await app.api('',{source:id,mode:'full'});
 assert.equal(app.radarState.active,false);assert.equal(app.radarState.stopped,true);
 assert.equal(app.get('job0','job').status,'done');
 const [row]=(await app.api('/coverage')).value;
 assert.deepEqual(row.gaps,[{start:300,end:900}]);assert.equal(row.status,'stopped');
 assert.equal(row.seconds.review,300);assert.equal(row.seconds.media,450);
});
test('YouTube uploads and previous streams omit active jobs and identify failed imports for retry',async()=>{
 const active='https://www.youtube.com/watch?v=abcdefghijk',failed='https://www.youtube.com/watch?v=abcdefghij2';
 const app=application({ingest:{recognize:url=>({platform:'YouTube',url}),archive:async(h,s,{seen})=>[active,failed].filter(x=>!seen?.has(x)).map(url=>({url}))}});
 app.save('job',{id:'busy',url:active,type:'url',status:'running'});
 app.save('job',{id:'retry',url:failed,type:'url',status:'failed'});
 for(const kind of ['videos','streams']){
  const rows=(await app.api('/youtube',{kind})).value;
  assert.equal(rows.length,1);assert.equal(rows[0].retryJobId,'retry');
  const all=(await app.api('/youtube',{kind,includeSeen:true})).value;
  assert.equal(all[0].queued,true);
 }
});
test('a later successful YouTube import supersedes a stale failed task',()=>{
 const url='https://www.youtube.com/watch?v=abcdefghijk';
 const row={url,type:'url',sourceId:'src'};
 const sources=[{id:'src',platform:'YouTube',originalUrl:url,file:__filename}];
 const failed={...row,created:'2025-01-02',id:'failed',status:'failed'};
 const done={...row,created:'2025-01-03',id:'done',status:'done'};
 const partial=service.youtubeState([failed],sources,x=>x);
 assert.equal(partial.retry.get(url),'failed');assert.ok(!partial.seen.has(url));
 const complete=service.youtubeState([failed,done],sources,x=>x);
 assert.ok(complete.seen.has(url));assert.equal(complete.retry.size,0);
 const missing=service.youtubeState([failed],[],x=>x);
 assert.equal(missing.retry.size,0);
});
test('high bitrate archive downloads split the work, keep both handles and fetch shared segments once',async t=>{
 const root=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'clipverse-hd-'));
 fs.mkdirSync(path.join(root,'uploads'));fs.mkdirSync(path.join(root,'tmp'));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const format={format_id:'1440p60',height:1440,tbr:9600,url:'https://cdn.test/list.m3u8'};
 const items=Array.from({length:60},(_,i)=>'#EXTINF:10,\n'+i+'.ts').join('\n');
 const parts=[],seen=[],received=[];
 const vod={...base,picks:[{start:150,end:450,mediaStart:0,mediaEnd:600}]};
 const result=await media.collect(vod,root,signal,async s=>received.push(s.radar.scan),{
  load:async()=>({meta:{originalUrl:discovery.url(id)},raw:{id,formats:[format]}}),
  fetchBytes:async link=>{
   if(link===format.url)return Buffer.from('#EXTM3U\n'+items);
   seen.push(link);return Buffer.from('segment');
  },
  mux:async(w,file,signal,read)=>{
   parts.push([w.origin,w.end]);
   for(const p of w.items)await read(p.url);
   fs.writeFileSync(file,'fixture');
  },
  probe:async()=>({duration:450,height:1440})
 });
 assert.deepEqual(result.failed,[]);
 assert.equal(seen.length,60);
 assert.deepEqual(received,[{start:150,end:300},{start:300,end:450}]);
 assert.deepEqual(parts,[[0,450],[150,600]]);
});
test('media cache fetches overlapping parts once and never stores signed addresses',async t=>{
 const root=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'clipverse-archive-'));
 const uploads=path.join(root,'uploads'),tmp=path.join(root,'tmp');
 fs.mkdirSync(uploads);fs.mkdirSync(tmp);
 const files=[];
 t.after(()=>{
  for(const file of files)if(path.dirname(file)===uploads)fs.rmSync(file,{force:true});
  fs.rmdirSync(uploads);fs.rmdirSync(tmp);fs.rmdirSync(root);
 });
 const calls=[],updates=[],accepted=[];
 const playlist=['#EXTM3U','#EXTINF:10,','1.ts?token=redacted','#EXTINF:10,','2.ts?token=redacted','#EXTINF:10,','3.ts?token=redacted'].join('\n');
 const vod={...base,picks:[{start:0,end:10,mediaStart:0,mediaEnd:20},{start:10,end:30,mediaStart:10,mediaEnd:30}]};
 const options={
  load:async()=>({meta:{originalUrl:discovery.url(id)},raw:{id,formats:[{format_id:'480p',url:'https://cdn.test/list.m3u8?secret'}]}}),
  fetchBytes:async link=>{calls.push(link);return Buffer.from(link.includes('.m3u8')?playlist:'x')},
  mux:async(w,file,signal,read)=>{
   files.push(file);
   const blocks=[];
   for(const p of w.items)blocks.push(await read(p.url));
   fs.writeFileSync(file,Buffer.concat(blocks));
  },
  probe:async()=>({duration:20}),update:change=>updates.push(change)};
 await media.collect(vod,root,signal,async s=>accepted.push(s),options);
 assert.equal(calls.length,4);assert.equal(accepted.length,2);
 assert.equal(accepted[1].radar.origin,10);
 assert.doesNotMatch(JSON.stringify({accepted,updates}),/secret|redacted/);
 assert.deepEqual(fs.readdirSync(tmp),[]);
 const failed=await media.collect(vod,root,signal,async()=>assert.fail('wrong duration'),{...options,probe:async()=>({duration:10})});
 assert.equal(failed.failed.length,2);
 assert.equal(failed.failed[0].code,'timing');
 assert.equal(fs.readdirSync(uploads).length,2);
});
test('real local HLS remux retains audio, segment origin and measured duration without a network request',async t=>{
 const ff=require('../lib/media');
 if(!fs.existsSync(ff.ffmpeg))return t.skip('Local FFmpeg is unavailable');
 const root=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'clipverse-archive-hls-'));
 const uploads=path.join(root,'uploads'),tmp=path.join(root,'tmp');
 fs.mkdirSync(uploads);fs.mkdirSync(tmp);
 const files=[];
 t.after(()=>{
  for(const file of files)if(path.dirname(file)===uploads)fs.rmSync(file,{force:true});
  for(const name of fs.readdirSync(root))if(/^playlist(?:\d+\.ts|\.m3u8)$/.test(name))fs.rmSync(path.join(root,name));
  fs.rmdirSync(uploads);fs.rmdirSync(tmp);fs.rmdirSync(root);
 });
 await ff.run(['-f','lavfi','-i','testsrc2=size=160x90:rate=15','-f','lavfi','-i','anullsrc=r=16000:cl=mono','-t','8',
  '-c:v','libx264','-c:a','aac','-g','30','-sc_threshold','0','-f','hls','-hls_time','2','-hls_list_size','0','playlist.m3u8'],
  undefined,undefined,root,undefined,true);
 const accepted=[],runs=t.mock.method(ff,'run');
 const result=await media.collect({...base,picks:[{start:2.5,end:5.5,mediaStart:2,mediaEnd:6}]},root,signal,async s=>{
  files.push(s.file);accepted.push(s);
 },{
  load:async()=>({meta:{originalUrl:discovery.url(id)},raw:{id,formats:[{format_id:'480p',url:'https://cdn.test/playlist.m3u8'}]}}),
  fetchBytes:async link=>fs.readFileSync(path.join(root,path.basename(new URL(link).pathname)))
 });
 assert.deepEqual(result.failed,[]);
 assert.equal(accepted.length,1);
 const [s]=accepted;
 const mux=runs.mock.calls.find(call=>call.arguments[0].at(-1)===s.file).arguments[0];
 assert.deepEqual(mux.filter((arg,i)=>mux[i-1]==='-map'),['0:V:0','0:a:0?'],'exclude cover art and keep the first audio track');
 assert.equal(s.radar.origin,2);assert.equal(s.radar.start,.5);assert.equal(s.radar.end,3.5);
 assert.ok(s.media.audio);assert.ok(Math.abs(s.media.duration-4)<.2);
});
test('reconciliation requires the same broadcast, unambiguous cuts, clock agreement and manual confirmation',async()=>{
 const live={id:'live',file:__filename,platform:'Twitch',broadcastId:'1234',media:{duration:90},
  liveWindow:{start:0,end:90,estimatedStartedAt:Date.parse(date)+450000}};
 const clip={sourceId:'live',id:'clip',revision:6,title:'Manual',start:10,end:30,peak:20,
  captions:[{start:11,end:13,text:'This is a manual correction',words:[{start:11,end:12,text:'This'}]}],
  export:{revision:6},protected:true,review:'approved',results:{views:450}};
 const vod=source(1,{start:300,end:600});
 const timing=matches.clock(clip,live,vod);
 assert.equal(timing.expected,300);
 assert.equal(matches.clock(clip,{...live,broadcastId:'987'},vod),null);
 const choice={start:310,end:330,confidence:'strong',evidence:['sound','image','dialogue'].map(kind=>({kind}))};
 const span={start:0,end:20,choices:[choice]};
 assert.equal(matches.classify([span],timing).eligible,true);
 for(const choices of [[],[choice,choice],[{...choice,evidence:choice.evidence.slice(1)}],[{...choice,start:20,end:40}]]){
  assert.equal(matches.classify([{...span,choices}],timing).eligible,false);
 }
 const app=application({readMatch:async()=>({}),matchMedia:()=>[span]});
 app.save('source',live);app.save('source',vod);app.save('clip',clip);
 const report=(await app.api('/compare',{sourceId:vod.id,clipId:clip.id})).value;
 assert.ok(report.eligible);
 assert.equal((await app.api('/copy',{id:report.id})).code,400);
 // Muting discovered after a successful comparison invalidates that copy
 // permission, while leaving the source draft and the past comparison intact.
 app.save('source',{...vod,radar:{...vod.radar,muted:[{start:460,end:466}]}});
 const blocked=await app.api('/copy',{id:report.id,confirmed:true});
 assert.equal(blocked.code,400);assert.match(blocked.value.error,/gedempt/);
 assert.equal(app.all('clip').length,1);
 app.save('source',vod);
 const copy=await app.api('/copy',{id:report.id,confirmed:true});
 assert.equal(copy.code,201);
 const draft=app.get(copy.value.id,'clip');
 assert.equal(draft.start,310);assert.equal(draft.captions[0].words[0].start,311);
 assert.equal(draft.export,undefined);assert.equal(draft.results,undefined);assert.equal(draft.review,'pending');
 assert.deepEqual(app.get('clip','clip'),clip);
 assert.equal((await app.api('/copy',{id:report.id,confirmed:true})).value.id,draft.id);
 assert.equal(app.all('clip').length,2);
});
test('alignment can recover a known offset independently from moving frames, sound envelope and dialogue',async()=>{
 const {matchLocal}=require('../lib/remake-match');
 let seed=5;
 const random=()=>{seed=(1664525*seed+1013904223)>>>0;return seed/2**32};
 const duration=10,from=6;
 const source={start:50,duration:20,levels:Array.from({length:500},()=>4+3*random()),frames:Buffer.from(Array.from({length:20*4*48},()=>Math.floor(255*random()))),
  lines:[{start:8,end:11,text:'Here is a completely different sentence'}]};
 const guide={duration,levels:source.levels.slice(from*25,(from+duration)*25),
  frames:source.frames.subarray(from*4*48,(from+duration)*4*48),lines:[{...source.lines[0],start:2,end:5}]};
 const result=matches.classify(await matchLocal(guide,source,signal),{reference:{start:0,duration},expected:54});
 assert.equal(result.eligible,true);assert.equal(result.offset,56);
 assert.deepEqual(result.evidence.sort(),['dialogue','image','sound']);
});
