'use strict';
// Run separately from the no-isolation suite. Only remote lookup/download
// and optional face models are substituted. Exercise the full app on localhost.
const fs=require('node:fs/promises');
const path=require('node:path');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {once}=require('node:events');
const {setTimeout:pause}=require('node:timers/promises');
process.env.CLIPVERSE_TEST_RUN='retention-'+randomUUID();
process.env.CLIPVERSE_CPU_ONLY='1';
process.env.CLIPVERSE_OFFLINE='1';
const folder=path.resolve('test-output',process.env.CLIPVERSE_TEST_RUN);
const ingest=require('../lib/ingest'),media=require('../lib/media');
require('../lib/faces').available=()=>false;
const sourceRetention=require('../lib/source-retention');
const factory=sourceRetention.create;
sourceRetention.create=options=>factory({...options,onError:error=>console.error('Storage:',error.message,error.stack.split('\n')[2])});
const {db,createServer}=require('../server');
const server=createServer(),realFetch=global.fetch;
async function run(){
 server.listen(0,'127.0.0.1');await once(server,'listening');
 const base='http://127.0.0.1:'+server.address().port+'/api/';
 global.fetch=(url,...args)=>{
  if(!String(url).startsWith(base))throw Error('No external network in retention rehearsal');
  return realFetch(url,...args);
 };
 const sample=path.join(folder,'input.mp4');
 await media.run(['-n','-f','lavfi','-i','testsrc2=size=192x108:rate=10:duration=465',
  '-f','lavfi','-i','aevalsrc=sin(2*PI*410*t)*if(between(t\\,236\\,242)\\,0.65\\,0.01):s=16000:d=465',
  '-c:v','libx264','-preset','ultrafast','-threads','1','-g','20','-sc_threshold','0','-c:a','aac','-b:a','32k',sample],
  undefined,undefined,undefined,undefined,true);
 const size=(await fs.stat(sample)).size;
 let downloads=0;
 ingest.inspect=async url=>({meta:{...ingest.recognize(url),originalUrl:url,title:'Storage test',
  duration:465,liveStatus:url.includes('twitch')?'replay':'video'},raw:{}});
 ingest.download=async(meta,dir)=>{
  downloads++;
  const file=path.join(dir,'sample.mp4');
  await fs.copyFile(sample,file);
  return file;
 };
 async function api(route,body,method=body?'POST':'GET',expected){
  const res=await fetch(base+route,{method,...body&&{headers:{'content-type':'application/json'},body:JSON.stringify(body)}});
  if(expected)assert.equal(res.status,expected);
  else if(!res.ok)throw Error(route+' '+res.status+' '+(await res.text()).slice(0,200));
  return res.json();
 }
 async function wait(id,done){
  const start=Date.now();let job,last;
  for(;;){
   const state=await api('state');
   job=state.jobs.find(j=>j.id===id);
   if(job.stage!==last){last=job.stage;console.log('stage',last,Date.now()-start)}
   if(['cancelled','failed'].includes(job.status))throw Error(job.error||job.status);
   if(done(job))return {job,state};
   if(Date.now()-start>200000)throw Error('No completion '+JSON.stringify([job.stage,job.storageResult]));
   await pause(250);
  }
 }
 for(const [index,url] of ['https://www.youtube.com/watch?v=aaaaaaaaaaa','https://www.twitch.tv/videos/1234567890'].entries()){
  const body={url,preset:'original',selection:'1',duration:12,asr:false,threshold:0,signals:{chat:[...Array(241).fill(1),450]}};
  const earlier=downloads;
  const first=await api('urls/generate',{...body,prepareOnly:index===1});
  let id=first.id;
  if(index===1){
   const {job}=await wait(id,j=>j.status==='done');
   assert.equal(job.storageResult,undefined);
   id=(await api('sources/'+job.sourceId+'/analyze',body)).id;
  }
  const {job,state}=await wait(id,j=>j.status==='done'&&j.storageResult&&j.storageResult.state!=='checking');
  console.log('after',job.storageResult,job.clipIds.length);
  assert.equal(job.storageResult.state,'saved');
  assert.equal(job.clipIds.length,1);
  const c=state.clips.find(c=>c.id===job.clipIds[0]);
  const part=state.sources.find(s=>s.id===c.sourceId);
  assert.ok(part.retained&&part.retained.duration===465&&!part.missing);
  assert.ok(c.start+.001>=Math.min(150,c.start+part.retained.start));
  assert.ok(part.media.duration-c.end+.001>=Math.min(150,465-part.retained.start-c.end));
  const file=path.join(folder,'api','uploads',part.retained.origin+'.mp4');
  await assert.rejects(fs.access(file),{code:'ENOENT'});
  const descriptor=await api('sources/'+part.id+'/browser-copy',{onlyIfNeeded:true});
  assert.ok(descriptor.url);
  assert.equal((await fetch(base+'sources/'+part.id+'/video',{method:'HEAD'})).ok,true);
  const request={revision:c.revision,sourceId:part.retained.origin,start:c.start,end:c.end,captions:c.captions};
  await api('clips/'+c.id,request,'PATCH',409);
  const changed=await api('clips/'+c.id,{...request,sourceId:part.id,start:Math.max(c.start-1,0),end:Math.min(c.end+1,part.media.duration)},'PATCH');
  assert.equal(changed.revision,c.revision+1);
  const again=await api('urls/generate',{...body,prepareOnly:true});
  const full=(await wait(again.id,j=>j.status==='done')).job;
  assert.notEqual(full.sourceId,part.id);
  assert.equal(downloads,earlier+2);
  assert.equal((await fs.stat(sample)).size,size);
  console.log(part.platform,part.retained,job.storageResult.bytes,'extended',changed.revision);
 }
}
run().catch(e=>{console.error(e);process.exitCode=1}).finally(async()=>{
 global.fetch=realFetch;
 await new Promise(resolve=>server.close(resolve));
 db.close();
 assert.equal(path.dirname(folder),path.resolve('test-output'));
 assert.match(path.basename(folder),/^retention-[a-f0-9-]{36}$/);
 await fs.rm(folder,{recursive:true,maxRetries:3});
});
