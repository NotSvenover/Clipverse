'use strict';
// A real SQLite + HTTP + ffmpeg round trip. Only the remote media boundary
// is replaced, and all test files live in a new private test root.
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const {once}=require('node:events');
const {setTimeout:pause}=require('node:timers/promises');
process.env.CLIPVERSE_TEST_RUN='transfer-'+randomUUID();
process.env.CLIPVERSE_CPU_ONLY='1';
const folder=path.resolve('test-output',process.env.CLIPVERSE_TEST_RUN);
const ingest=require('../lib/ingest'),media=require('../lib/media');
const {db,createServer}=require('../server');
const server=createServer();
const realFetch=global.fetch;
let complete;
const gate=new Promise(resolve=>{complete=resolve});
async function run(){
 server.listen(0,'127.0.0.1');await once(server,'listening');
 const base='http://127.0.0.1:'+server.address().port+'/api/';
 global.fetch=(url,...args)=>{
  if(!String(url).startsWith(base))throw Error('Network access disabled during source tests');
  return realFetch(url,...args);
 };
 const sample=path.join(folder,'fixture.mp4');
 await media.run(['-y','-f','lavfi','-i','testsrc2=s=320x180:r=15','-t','4','-threads','1','-c:v','libx264',sample],undefined,undefined,undefined,undefined,true);
 const bytes=new Blob([await fs.readFile(sample)]);
 async function api(route,body){
  const res=await fetch(base+route,body?{method:'POST',...body instanceof FormData?{body}:{headers:{'content-type':'application/json'},body:JSON.stringify(body)}}:undefined);
  const x=await res.json();
  if(!res.ok)throw Error(x.error||route);
  return x;
 }
 const source=async(origin)=>{
  const data=new FormData();
  data.set('video',bytes,'same.mp4');data.set('reuse','yes');
  if(origin){data.set('authorized','yes');data.set('origin',origin)}
  return api('sources',data);
 };
 let count=0;
 const probe=media.probe;
 media.probe=async(...args)=>{count++;await pause(45);return probe(...args)};
 const ids=await Promise.all(Array.from({length:6},()=>source()));
 assert.equal(new Set(ids.map(x=>x.id)).size,1);assert.equal(count,1);
 const attributed=await source('https://youtu.be/aaaaaaaaaaa');
 assert.notEqual(ids[0].id,attributed.id);
 assert.equal((await api('state')).sources.length,2);
 const uploads=path.join(folder,'api','uploads');
 assert.equal((await fs.readdir(uploads)).length,2);
 let starts=0,stopped=false,pulse;
 ingest.inspect=async url=>({meta:{...ingest.recognize(url),originalUrl:url,title:'same transfer',liveStatus:'video'},raw:{formats:[{format_id:'fixture'}]}});
 ingest.download=async(meta,dir,signal,progress)=>{
  starts++;signal.addEventListener('abort',()=>{stopped=true});
  pulse=(value,sample)=>progress(value,sample);
  await gate;
  signal.throwIfAborted();
  const copy=path.join(dir,'sample.mp4');await fs.copyFile(sample,copy);return copy;
 };
 const submit=(authorized,url='https://youtu.be/ccccccccccc')=>api('urls/generate',{url,prepareOnly:true,authorized});
 const job=async id=>(await api('state')).jobs.find(j=>j.id===id);
 async function until(fn){
  for(let i=0;i<180;i++){if(await fn())return;await pause(50)}
  throw Error('Timed out. '+JSON.stringify((await api('state')).jobs.map(x=>[x.status,x.stage,x.error])));
 }
 const first=await submit(false);
 await until(()=>starts===1);
 pulse(0);
 const initial=await job(first.id);
 assert.equal(initial.stage,'Video ophalen');
 assert.equal(initial.downloadProgress,0);
 const moment=initial.updated;
 await pause(12);
 pulse(22,{key:'v',part:'video',bytes:2200,total:10000});
 const moved=await job(first.id);
 assert.ok(Date.parse(moved.updated)>Date.parse(moment));
 assert.equal(moved.events.length,initial.events.length);
 assert.equal(moved.transfer.part,'video');
 assert.equal(moved.transfer.at,Date.parse(moved.updated));
 await pause(12);
 pulse(22,{key:'v',part:'video',bytes:2200,total:10000});
 assert.equal((await job(first.id)).updated,moved.updated);
 const duplicate=await submit(false,'https://www.youtube.com/watch?v=ccccccccccc');
 assert.equal(duplicate.id,first.id);
 const second=await submit(true);
 assert.notEqual(first.id,second.id);
 await until(async()=>(await job(second.id))?.downloadProgress===22);
 const joined=await job(second.id);
 assert.equal(joined.stage,'Video ophalen');
 assert.equal(joined.name,'same transfer');
 assert.deepEqual(joined.transfer,moved.transfer);
 pulse(100,{key:'v',part:'video',bytes:10000,total:10000});
 pulse(0,{key:'a',part:'audio',bytes:0,total:100});
 for(const {id} of [first,second]){
  const audio=await job(id);
  assert.equal(audio.stage,'Video ophalen');
  assert.equal(audio.downloadProgress,0);
  assert.equal(audio.transfer.part,'audio');
  assert.equal(audio.transfer.bytesPerSecond,undefined);
 }
 await api('jobs/'+first.id+'/cancel',{});
 await until(async()=>(await job(first.id))?.status==='cancelled');
 assert.equal(stopped,false);
 complete();
 await until(async()=>(await job(second.id))?.status==='done');
 assert.equal(starts,1);assert.equal(stopped,false);
 const last=await api('state');
 assert.equal(last.jobs.find(j=>j.id===second.id).transfer,undefined);
 assert.equal(last.sources.length,3);assert.equal(last.clips.length,0);
 assert.equal(last.sources.filter(s=>s.id===(last.jobs.find(j=>j.id===second.id).sourceId)).length,1);
 assert.equal((await fs.readdir(uploads)).length,3);
 console.log('Six uploads, isolated credit, shared URL transfer, cancellation and three retained originals verified.');
 // An excerpt attributed to a YouTube URL is not the whole source.
 const full=path.join(folder,'full.mp4');
 await media.run(['-y','-i',sample,'-f','lavfi','-i','sine=frequency=445','-t','4','-c:v','copy','-c:a','aac',full],undefined,undefined,undefined,undefined,true);
 const linked=new FormData(),url='https://youtu.be/aaaaaaaaaaa';
 linked.set('video',new Blob([await fs.readFile(full)]),'Full.mp4');
 linked.set('origin',url);linked.set('authorized','yes');linked.set('completeYouTube','yes');
 linked.set('expectedSeconds','100');
 await assert.rejects(api('sources',linked),/bevestigd/);
 linked.set('expectedSeconds','4');
 const whole=await api('sources',linked);
 let checks=0;
 ingest.inspect=async()=>{checks++;throw Error('Metadata unavailable')};
 assert.equal((await api('urls/inspect',{url})).title,'Full.mp4');
 assert.equal(checks,0);
 const ready=await submit(true,url);
 await until(async()=>(await job(ready.id))?.status==='done');
 assert.equal((await job(ready.id)).sourceId,whole.id);
 assert.equal(checks,1);
 assert.equal(starts,1);
 console.log('Verified full import reused by URL, mismatched duration rejected.');
 // A low-resolution library copy may be upgraded on a later import.
 // Existing clips must remain linked to the old, unchanged source.
 ingest.inspect=async()=>({meta:{...ingest.recognize(url),originalUrl:url,title:'Sharper',liveStatus:'video',duration:4},
  raw:{formats:[{protocol:'https',vcodec:'h264',width:640,height:360}]}});
 ingest.download=async(meta,dir)=>{
  const file=path.join(dir,'larger.mp4');
  await media.run(['-i',full,'-vf','scale=640:360','-threads','1','-c:v','libx264','-c:a','copy',file]);
  return file;
 };
 const upgrade=await submit(true,url);
 await until(async()=>(await job(upgrade.id))?.status==='done');
 const sharper=(await job(upgrade.id)).sourceId;
 assert.notEqual(sharper,whole.id);
 const sources=(await api('state')).sources;
 assert.equal(sources.find(x=>x.id===whole.id).media.height,180);
 assert.equal(sources.find(x=>x.id===sharper).media.height,360);
 assert.equal((await api('urls/inspect',{url})).title,'Sharper');
 console.log('New source chosen by resolution. The old project still has its original file.');
 // A silent downgrade must not start a full analysis. Retrying must go back
 // through acquisition, not straight to the old source's analysis worker.
 const mismatch='https://youtu.be/zzzzzzzzzzz';
 let attempts=0,probes=0;
 ingest.inspect=async()=>({meta:{...ingest.recognize(mismatch),originalUrl:mismatch,title:'Mismatch '+(++probes),liveStatus:'video',duration:4},
  raw:{formats:[{protocol:'https',vcodec:'h264',width:3840,height:2160,fps:60}]}});
 ingest.download=async(meta,dir)=>{
  attempts++;
  const file=path.join(dir,'received.mp4');await fs.copyFile(full,file);return file;
 };
 const risky=await api('urls/generate',{url:mismatch,authorized:true});
 await until(async()=>(await job(risky.id))?.status==='failed');
 const stoppedJob=await job(risky.id);
 assert.equal(stoppedJob.errorCode,'SOURCE_QUALITY');
 assert.match(stoppedJob.error,/180p.*2160p/);
 assert.equal(stoppedJob.qualityLabel,'180p · 15 fps');
 await api('jobs/'+risky.id+'/retry',{});
 await until(async()=>attempts===2&&(await job(risky.id))?.status==='failed');
 assert.equal(probes,2);
 assert.equal((await job(risky.id)).sourceId,stoppedJob.sourceId);
 assert.equal((await api('state')).sources.length,sources.length+1);
 console.log('Downgrade protected, retry checked the source again without duplicate storage.');
 // A known maximum of 360p is still a draft, even when it matches the
 // manifest. Retry an unlabelled rendition and verify the actual file.
 ingest.inspect=async()=>({meta:{...ingest.recognize(url),originalUrl:url,title:'Limited',liveStatus:'video',duration:4},
  raw:{formats:[{protocol:'https',vcodec:'h264',width:640,height:360}]}});
 const limited=await api('urls/generate',{url,authorized:true,asr:false});
 await until(async()=>(await job(limited.id))?.status==='failed');
 const limitedJob=await job(limited.id);
 assert.equal(limitedJob.errorCode,'SOURCE_QUALITY');
 assert.equal(limitedJob.sourceId,sharper);
 assert.match(limitedJob.error,/360p.*Full HD/);
 let retries=0;
 ingest.inspect=async()=>({meta:{...ingest.recognize(url),originalUrl:url,title:'Unlabelled',liveStatus:'video',duration:4}});
 ingest.download=async(meta,dir)=>{
  retries++;
  const file=path.join(dir,'same.mp4');await fs.copyFile(full,file);return file;
 };
 await api('jobs/'+limited.id+'/retry',{});
 await until(async()=>retries===1&&(await job(limited.id))?.status==='failed');
 assert.equal((await job(limited.id)).sourceId,sharper);
 assert.equal((await api('state')).sources.length,sources.length+1);
 console.log('An explicit retry rechecked an unlabelled version and kept the best existing source.');
 ingest.inspect=async()=>({meta:{...ingest.recognize(url),originalUrl:url,title:'Full HD',liveStatus:'video',duration:4},
  raw:{formats:[{protocol:'https',vcodec:'h264',width:1920,height:1080,fps:15}]}});
 ingest.download=async(meta,dir)=>{
  const file=path.join(dir,'hd.mp4');
  await media.run(['-i',full,'-vf','scale=1920:1080','-threads','1','-c:v','libx264','-preset','ultrafast','-c:a','copy',file]);
  return file;
 };
 const recovered=await api('jobs/'+limited.id+'/retry',{});
 await until(async()=>(await job(recovered.id))?.status==='done');
 const hd=await job(recovered.id);
 const library=(await api('state')).sources;
 assert.equal(library.find(x=>x.id===hd.sourceId).fullHD,true);
 assert.equal(library.find(x=>x.id===sharper).fullHD,false);
 assert.equal(hd.qualityIssue,undefined);
 assert.equal(library.length,sources.length+2);
 console.log('Full HD rediscovered. The 360p copy remained a draft and received a separate source ID.');
}
run().catch(e=>{console.error(e);process.exitCode=1}).finally(async()=>{
 complete();global.fetch=realFetch;
 await new Promise(resolve=>server.close(resolve));db.close();
});
