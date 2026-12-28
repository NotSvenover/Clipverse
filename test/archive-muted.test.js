'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const archive=require('../lib/archive');
const {collect,segments,split}=require('../lib/archive-media');
const {coverage,checkedWindow}=require('../lib/archive-coverage');
const {identity}=require('../lib/archive-file');
const {classify}=require('../lib/archive-match');
const discovery=require('../lib/archive-discovery');
const date='2026-03-15T01:00:00Z',streamId='12345',id='56789';
const signal=new AbortController().signal;
const version=archive.version;
function temp(t){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'cv-mute-'));
 for(const name of ['uploads','tmp'])fs.mkdirSync(path.join(root,name));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 return root;
}

test('six hours of retained windows keep both muted ranges, missing segments and visual coverage separate',async t=>{
 const root=temp(t);
 const duration=6*3600,range={start:0,end:duration};
 const manifest=['#EXTM3U'];
 for(let i=0;i<720;i++){
  if(i===240)manifest.push('#EXT-X-DISCONTINUITY');
  if(i===360)manifest.push('#EXT-X-GAP');
  manifest.push('#EXTINF:30,',i+(i>=20&&i<140?'-muted':'')+'.ts?signature=test');
 }
 manifest.push('#EXT-X-ENDLIST');
 const playlist=manifest.join('\n'),label='https://cdn.test/list.m3u8';
 const vod={id,host:'sample',date,streamId,duration,mode:'full',range,muted:[{start:15900,end:16200}]};
 vod.picks=archive.plan(vod);
 const parsed=segments(playlist,label),windows=split(parsed,vod.picks);
 assert.equal(archive.duration(parsed.muted),3600);
 assert.equal(windows.length,72);
 const record={vod:id,date,streamId,version,range,mode:'full',entries:[]},data=new Map(),lengths=new Map();
 const dependencies={get:(key,kind)=>data.get(kind+':'+key)};
 const calls=new Set();
 const result=await collect(vod,root,signal,async s=>{
  const jobId='j-'+s.id;
  s.transcriptJobId=jobId;
  s.transcript=[{start:0,end:s.media.duration,text:'simulated full-coverage cue'}];
  data.set('source:'+s.id,s);
  data.set('job:'+jobId,{sourceId:s.id,id:jobId,status:'done',clipIds:[],archiveVersion:version,
   analysisSeconds:s.media.duration,radarAudit:{seconds:s.media.duration}});
  record.entries.push({version,scan:s.radar.scan,sourceId:s.id,jobId,sha256:s.sha256});
 },{
  load:async()=>({meta:{originalUrl:discovery.url(id)},raw:{id,formats:[{format_id:'480p',url:label}]}}),
  fetchBytes:async link=>{
   assert.equal(calls.has(link),false,'a shared segment was requested twice');
   calls.add(link);
   return Buffer.from(link===label?playlist:new URL(link).pathname);
  },
  mux:async(w,file,signal,read)=>{
   const parts=[];
   for(const p of w.items)parts.push(await read(p.url));
   fs.writeFileSync(file,Buffer.concat(parts));
   lengths.set(file,w.end-w.origin);
  },
  probe:async file=>({duration:lengths.get(file)}),
  update:u=>{if('muted' in u)record.muted=u.muted}
 });
 assert.equal(calls.size,720);
 assert.equal(result.failed.length,0);
 assert.deepEqual(result.absent,[{start:10800,end:10830}]);
 assert.equal(record.entries.length,72);
 assert.deepEqual(fs.readdirSync(path.join(root,'tmp')),[]);
 const first=coverage(record,dependencies);
 assert.deepEqual(first.report.gaps,result.absent);
 assert.equal(first.report.seconds.review,duration-30);
 assert.equal(first.report.seconds.visual,duration-30);
 assert.equal(first.report.seconds.speech,duration-30-3900);
 assert.deepEqual(first.report.stages.speech,[
  {start:0,end:600},{start:4200,end:10800},{start:10830,end:15900},{start:16200,end:duration}
 ]);
 assert.equal(first.report.seconds.stale,0);
 assert.deepEqual(archive.plan(vod,first.covered).map(({start,end})=>({start,end})),result.absent);
 const ref=record.entries[41],file=dependencies.get(ref.sourceId,'source').file;
 fs.appendFileSync(file,'extra');
 const revised=coverage(record,dependencies);
 assert.deepEqual(revised.report.stages.stale,[ref.scan]);
 assert.deepEqual(revised.report.gaps,[...result.absent,ref.scan]);
 assert.equal(revised.report.seconds.review,first.report.seconds.review-300);
 assert.equal(archive.plan(vod,revised.covered).length,2);
});

test('same-length replacement with restored mtime invalidates a new window without breaking old records',t=>{
 const root=temp(t);
 const file=path.join(root,'a.mp4'),next=path.join(root,'b.mp4'),at=new Date('2025-01-03T02:05:00Z');
 for(const [target,body] of [[file,'sourceA'],[next,'sourceB']]){
  fs.writeFileSync(target,body);fs.utimesSync(target,at,at);
 }
 const scan={start:0,end:80},sha256='first',old=identity(fs.statSync(file),sha256);
 const ref={sourceId:'src',jobId:'job',version,scan,sha256};
 const source={id:'src',file,media:{duration:80},sha256,radar:{version,vod:id,origin:0,mediaEnd:80,scan,identity:old}};
 const job={id:'job',sourceId:'src',archiveVersion:version,status:'done',radarAudit:{seconds:80},analysisSeconds:80};
 const inspect=()=>checkedWindow({vod:id},ref,{get:key=>key==='src'?source:job}).state;
 assert.equal(inspect(),'review');
 const {stamp,...oldFields}=old;
 source.radar.identity=oldFields;
 assert.equal(inspect(),'review');
 source.radar.identity=old;
 fs.renameSync(next,file);
 assert.equal(fs.statSync(file).size,old.size);
 assert.equal(fs.statSync(file).mtimeMs,old.mtimeMs);
 assert.equal(inspect(),'stale');
});

test('a provider mute at the proposed archive time wins over an apparently strong audio match',()=>{
 const timing={reference:{start:10,duration:20},expected:300};
 const span={start:0,end:20,choices:[{start:310,end:330,confidence:'strong',
  evidence:['sound','image','dialogue'].map(kind=>({kind}))}]};
 const check=(start,end)=>classify([span],timing,{origin:500,muted:[{start,end}]});
 assert.equal(check(755,810).eligible,true);
 assert.equal(check(830,845).eligible,true);
 assert.equal(check(829.99,845).eligible,false);
 assert.equal(check(810,830).muted,true);
 assert.equal(check(810,830).offset,null);
});
