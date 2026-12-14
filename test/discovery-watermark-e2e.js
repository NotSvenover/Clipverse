const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const {openAsBlob} = require('node:fs');
const {randomUUID, createHash} = require('node:crypto');
const path = require('node:path');
const {setTimeout:pause} = require('node:timers/promises');
process.env.CLIPVERSE_TEST_RUN = 'clipverse7-'+randomUUID();
process.env.CLIPVERSE_CPU_ONLY = '1';
delete process.env.CLIPVERSE_YOUTUBE_API_KEY;
delete process.env.CLIPVERSE_TIKTOK_ACCESS_TOKEN;
const {createServer,db} = require('../server');
const media = require('../lib/media');
const ingest = require('../lib/ingest');
const discovery = require('../lib/discovery');

async function run(){
 const dir=path.resolve('test-output',process.env.CLIPVERSE_TEST_RUN);
 const original=path.join(dir,'source.mp4'), logo=path.join(dir,'logo.png');
 await media.run(['-y','-f','lavfi','-i','testsrc2=s=320x240:r=20','-f','lavfi','-i','sine=frequency=440',
  '-t','4','-c:v','libx264','-c:a','aac',original],undefined,undefined,undefined,undefined,true);
 await media.run(['-y','-f','lavfi','-i','color=red:s=64x32','-frames:v','1','-c:v','png',logo],undefined,undefined,undefined,undefined,true);
 const server=createServer().listen(0,'127.0.0.1');
 await new Promise(resolve=>server.once('listening',resolve));
 const base='http://127.0.0.1:'+server.address().port;
 const request=async(route,options,code=200)=>{
  const response=await fetch(base+route,options);
  assert.equal(response.status,code,route+' '+(response.status===code?'':await response.text()));
  return response;
 };
 const get=async route=>(await request(route)).json();
 const post=async(route,body,code)=>(await request(route,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)},code)).json();
 const upload=async(route,field,file)=>{
  const form=new FormData();form.set(field,await openAsBlob(file),path.basename(file));
  return (await request(route,{method:'POST',body:form},201)).json();
 };
 const digest=async file=>createHash('sha256').update(await fs.readFile(file)).digest('hex');
 const frame=async (file,t)=>(await media.run(['-ss',String(t),'-i',file,'-frames:v','1','-f','rawvideo','-pix_fmt','rgb24','-'])).data;
 const pixel=(buffer,x,y)=>[...buffer.subarray((320*y+x)*3,(320*y+x)*3+3)];
 const wait=async id=>{
  for(let i=0;i<240;i++){
   const job=(await get('/api/state')).jobs.find(job=>job.id===id);
   if(job?.status==='done')return job;
   if(['failed','cancelled'].includes(job?.status))throw Error(job.error||job.status);
   await pause(125);
  }
  throw Error('Render bleef te lang actief.');
 };
 const originalInspect=ingest.inspect, originalDownload=ingest.download;
 try{
  const fallback=await get('/api/discovery');
  assert.match(fallback.providers.youtube,/CLIPVERSE_YOUTUBE_API_KEY/);
  assert.match(fallback.providers.tiktok,/Creative Center/);
  assert.deepEqual(fallback.items,[]);
  assert.equal(discovery.identity('https://youtu.be/abcdefghijk').id,discovery.identity('https://www.youtube.com/shorts/abcdefghijk?feature=share').id);
  assert.equal(discovery.identity('https://m.tiktok.com/@maker/video/123456789012345').id,'123456789012345');
  assert.throws(()=>ingest.recognize('https://tiktok.com.evil.example/@maker/video/123456789012345'));
  const records=[{platform:'TikTok',title:'Sport',creator:'Maker',duration:12,published:'2026-01-02T00:00:00Z',language:'nl-NL'},
   {platform:'YouTube',title:'Sport',creator:'Maker',duration:null,published:null,language:null}];
  assert.equal(discovery.filter(records,{platform:'TikTok',topic:'sport',creator:'maker',min:'12',max:'12',from:'2026-01-02',to:'2026-01-02',language:'nl'}).length,1);
  assert.equal(discovery.filter(records,{language:'unknown'}).length,1);
  await post('/api/discovery/import',{url:'https://example.com',authorized:true},400);
  const shorts='https://www.youtube.com/shorts/abcdefghijk';
  const tiktok='https://www.tiktok.com/@maker/video/123456789012345';
  await post('/api/discovery/import',{url:shorts,authorized:false},400);
  ingest.inspect=async url=>{
   const match=discovery.identity(url);
   return {meta:{...match,originalUrl:match.url,title:'Testpost',creator:'Testmaker',liveStatus:'video'},
    raw:{formats:[{format_id:'download',url:'https://example.invalid/video.mp4'}]}};
  };
  let downloads=0;
  ingest.download=async (_meta,dir)=>{
   downloads++;
   const file=path.join(dir,'fixture.mp4');
   await fs.copyFile(original,file);
   return file;
  };
  for(const [url,alias] of [[shorts,'https://youtu.be/abcdefghijk'],[tiktok,tiktok+'?share=1']]){
   const first=await wait((await post('/api/discovery/import',{url,authorized:true},202)).id);
   const second=await wait((await post('/api/discovery/import',{url:alias,authorized:true},202)).id);
   assert.equal(first.sourceId,second.sourceId);
   const item=(await get('/api/state')).sources.find(source=>source.id===first.sourceId);
   assert.equal(item.creator,'Testmaker');
   assert.equal(item.originalUrl,discovery.identity(url).url);
   assert.equal(item.media.audio,true);
   assert.deepEqual(Buffer.from(await (await request('/api/sources/'+item.id+'/video')).arrayBuffer()),await fs.readFile(original));
  }
  const before=global.fetch;
  try{
   global.fetch=(url,...rest)=>String(url).startsWith('https://vm.tiktok.com/')?Response.redirect(tiktok):before(url,...rest);
   const shortened=await wait((await post('/api/urls/generate',{url:'Bekijk https://vm.tiktok.com/AbCd/?share=1',prepareOnly:true},202)).id);
   assert.equal(shortened.sourceId,(await get('/api/state')).sources.find(s=>s.platform==='TikTok').id);
  }finally{global.fetch=before}
  assert.equal(downloads,2);
  const available=ingest.inspect;
  ingest.inspect=async()=>{throw Error('Niet beschikbaar')};
  const failed=await post('/api/urls/generate',{url:'https://youtu.be/unavailable',prepareOnly:true},202);
  await assert.rejects(wait(failed.id),/Niet beschikbaar/);
  ingest.inspect=available;
  const retried=await wait((await post('/api/jobs/'+failed.id+'/retry',{},202)).id);
  assert.equal(retried.error,undefined);
  ingest.inspect=(_,signal)=>new Promise((resolve,reject)=>{
   if(signal.aborted)return reject(signal.reason);
   signal.addEventListener('abort',()=>reject(signal.reason),{once:true});
  });
  const slow=await post('/api/urls/generate',{url:'https://youtu.be/slow0000000',prepareOnly:true},202);
  await post('/api/jobs/'+slow.id+'/cancel',{},200);
  await assert.rejects(wait(slow.id),/cancelled/);
  ingest.inspect=originalInspect;
  ingest.download=originalDownload;
  const {id:sourceId}=await upload('/api/sources','video',original);
  const longFile=path.join(dir,'long.mp4');
  await media.run(['-y','-f','lavfi','-i','color=s=64x64:r=1:d=205','-c:v','libx264',longFile],undefined,undefined,undefined,undefined,true);
  const long=await upload('/api/sources','video',longFile);
  await post('/api/sources/'+long.id+'/draft',{},400);
  const range=await post('/api/sources/'+long.id+'/draft',{start:190,end:205},201);
  const ranged=(await get('/api/state')).clips.find(c=>c.id===range.id);
  assert.deepEqual([ranged.start,ranged.end],[190,205]);
  const route='/api/sources/'+sourceId;
  const draft=await post(route+'/draft',{},201);
  assert.equal((await post(route+'/draft',{})).id,draft.id);
  assert.notEqual((await post(route+'/draft',{newVersion:true},201)).id,draft.id);
  await post(route+'/draft',{newVersion:true,start:0,end:181},400);
  const clip=(await get('/api/state')).clips.find(c=>c.id===draft.id);
  assert.equal(clip.end,4);
  const copy=await post(route+'/browser-copy',{});
  for(const url of [route+'/video',copy.url]){
   const partial=await request(url,{headers:{Range:'bytes=120-247'}},206);
   assert.equal(partial.headers.get('content-type'),'video/mp4');
   assert.equal((await partial.arrayBuffer()).byteLength,128);
   await request(url,{headers:{Range:'bytes=999999999-'}},416);
  }
  const exportJob=await post('/api/clips/'+draft.id+'/export',{},202);
  await wait(exportJob.id);
  const mp4=path.join(dir,'quick-export.mp4');
  await fs.writeFile(mp4,Buffer.from(await (await request('/api/clips/'+draft.id+'/video')).arrayBuffer()));
  const exported=await media.probe(mp4);
  assert.deepEqual([exported.width,exported.height,exported.audio],[1080,1920,true]);
  assert.notDeepEqual(await frame(mp4,.5),await frame(mp4,2));
  await media.run(['-v','error','-xerror','-i',mp4,'-map','0:a','-f','null','-']);
  const {id:logoId}=await upload('/api/watermark/logo','logo',logo);
  const initialHash=await digest(original);
  const originalBytes=Buffer.from(await (await request('/api/sources/'+sourceId+'/video')).arrayBuffer());
  const options={sourceId,authorized:true,start:1,end:3,width:.28,height:.22,frames:[{time:1,x:.15,y:.2},{time:2.8,x:.78,y:.64}]};
  await post('/api/watermark/renders',{...options,operation:'blur',authorized:false},400);
  await post('/api/watermark/renders',{...options,operation:'blur',frames:[{time:0,x:0,y:0}]},400);
  let logoProject;
  for(const operation of ['blur','restore','crop','none']){
   const layer=operation==='none'?{logoId,logoX:.9,logoY:.9,logoSize:.2,logoOpacity:.75,logoStart:1,logoEnd:3}:{};
   const job=await post('/api/watermark/renders',{...options,operation,...layer},202);
   assert.equal((await wait(job.id)).encoder,'libx264');
   const route='/api/watermark/renders/'+job.id;
   const playback=Buffer.from(await (await request(route+'/video')).arrayBuffer());
   const copy=Buffer.from(await (await request(route+'/download')).arrayBuffer());
   assert.deepEqual(playback,copy);
   const output=path.join(dir,operation+'.mp4');await fs.writeFile(output,copy);
   const info=await media.probe(output);
   assert.deepEqual([info.width,info.height,info.audio],[320,240,true]);
   assert.ok(Math.abs(info.duration-4)<.2);
   await media.run(['-v','error','-xerror','-i',output,'-f','null','-']);
   const audit=await media.run(['-i',output,'-t','0','-f','null','-']);
   assert.match(audit.log,/CLIPVERSE/);
   if(operation==='none'){
    const early=pixel(await frame(output,.3),260,198);
    const reference=pixel(await frame(original,.3),260,198);
    assert.ok(early.every((channel,i)=>Math.abs(channel-reference[i])<25));
    const [red,green,blue]=pixel(await frame(output,2),260,198);
    assert.ok(red>green+60&&red>blue+60,[red,green,blue].join(','));
   }else{
    const avg=(a,b)=>a.reduce((sum,value,index)=>sum+Math.abs(value-b[index]),0)/a.length;
    const window=(buffer,x,y)=>Buffer.concat(Array.from({length:20},(_,i)=>buffer.subarray(((i+y)*320+x)*3,((i+y)*320+x+26)*3)));
    for(const [t,x,y] of [[1.05,48,50],[2.75,195,131]]){
     const a=await frame(original,t), b=await frame(output,t);
     assert.ok(avg(window(a,x,y),window(b,x,y))>3,operation+' op '+t);
    }
    assert.ok(avg(await frame(original,.25),await frame(output,.25))<4,operation+' buiten bereik');
   }
   const project=await post(route+'/project',{},201);
   assert.equal(project.id,(await post(route+'/project',{})).id);
   const item=(await get('/api/state')).sources.find(source=>source.id===project.id);
   assert.equal(item.watermarkParent,sourceId);
   assert.equal(item.watermark.operation,operation);
   if(operation==='none')logoProject=item;
  }
  const cleanSource=(await upload('/api/sources','video',original)).id;
  await post('/api/watermark/renders',{sourceId:cleanSource,attributionId:sourceId},400);
  const replacement=await post('/api/watermark/renders',{...logoProject.watermark,sourceId:cleanSource,logoId:'',authorized:true},202);
  await wait(replacement.id);
  const derived=await post('/api/watermark/renders/'+replacement.id+'/project',{},201);
  const clean=(await get('/api/state')).sources.find(source=>source.id===derived.id);
  assert.equal(clean.attributionSourceId,sourceId);
  assert.equal(clean.watermarkParent,cleanSource);
  assert.equal(clean.watermark.logoId,'');
  assert.deepEqual(originalBytes,Buffer.from(await (await request('/api/sources/'+sourceId+'/video')).arrayBuffer()));
  assert.equal(initialHash,await digest(original));
  console.log('Discovery-fallback, filters, beide importwachtrijen met lokale media en deduplicatie geslaagd. Watermerkbewerkingen, beeld, audio en projectkopieën geslaagd.');
 }finally{ingest.inspect=originalInspect;ingest.download=originalDownload;await new Promise(resolve=>server.close(resolve));db.close();}
}
run().catch(error=>{console.error(error);process.exitCode=1;});
