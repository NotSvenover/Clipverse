const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const {setTimeout:pause}=require('node:timers/promises');
process.env.CLIPVERSE_TEST_RUN='mine-'+randomUUID();
process.env.CLIPVERSE_CPU_ONLY='1';
delete process.env.CLIPVERSE_YOUTUBE_API_KEY;
const media=require('../lib/media'),ingest=require('../lib/ingest');
const root=path.resolve('test-output',process.env.CLIPVERSE_TEST_RUN);
let server,db,base;
async function start(){
 delete require.cache[require.resolve('../server')];
 const app=require('../server');db=app.db;
 server=app.createServer().listen(0,'127.0.0.1');
 await new Promise(resolve=>server.once('listening',resolve));
 base='http://127.0.0.1:'+server.address().port;
}
async function stop(){
 await new Promise(resolve=>server.close(resolve));db.close();
}
async function api(route,body){
 const options=body instanceof FormData?{method:'POST',body}:body?{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}:{};
 const r=await fetch(base+'/api/'+route,options);
 if(!r.ok)throw Error(route+' '+await r.text());
 return r.json();
}
async function run(){
 await start();
 const file=path.join(root,'own.mp4');
 await media.run(['-y','-f','lavfi','-i','testsrc2=s=270x480:r=24','-f','lavfi','-i','sine=frequency=445','-t','3','-c:v','libx264','-c:a','aac',file],undefined,undefined,undefined,undefined,true);
 const bytes=await fs.readFile(file);
 const realFetch=global.fetch;
 global.fetch=(url,...args)=>String(url).startsWith('https:')?Response.json({title:'Testpost'}):realFetch(url,...args);
 ingest.inspect=async()=>{throw Error('Geen platformmedia')};
 const urls=['https://youtube.com/shorts/abcdefghijk','https://www.tiktok.com/@maker/video/123456789012345'];
 for(const url of urls){
  const item=await api('discovery/inspect',{url:'Bekijk '+url});
  assert.ok(item.preview);assert.equal(item.importable,false);
  await api('discovery/save',{url:item.url});
 }
 const form=new FormData();form.set('video',new Blob([bytes]),'own.mp4');form.set('origin',urls[0]);
 await assert.rejects(api('sources',form),/Bevestig/);
 form.set('authorized','yes');
 const {id}=await api('sources',form);
 const saved=(await api('state')).savedLinks[0];
 for(const hidden of [true,false]){
  for(const key of [id,saved.mineId])await api('mine/visibility',{id:key,hidden});
  const snapshot=await api('state');
  assert.equal(snapshot.sources.find(s=>s.id===id).mineHidden,hidden);
  assert.equal(snapshot.savedLinks.find(s=>s.mineId===saved.mineId).mineHidden,hidden);
 }
 const draft=await api('sources/'+id+'/draft',{});
 const edit=await fetch(base+'/api/clips/'+draft.id,{method:'PATCH',headers:{'content-type':'application/json'},
  body:JSON.stringify({revision:1,start:0.5,end:2.5,hook:'Eigen clip',titleStyle:'vault',titleTint:'ice',titleY:1010,hookAccent:'clip',titlePlacement:'overlay',hideCaptions:true,eraseSubtitles:true,eraseY:65,eraseH:10,captions:[],layout:'fit'})});
 assert.equal(edit.status,200);
 const job=await api('clips/'+draft.id+'/export',{revision:2});
 for(let i=0;i<300;i++){
  const j=(await api('state')).jobs.find(s=>s.id===job.id);
  if(j.status==='done')break;
  assert.notEqual(j.status,'failed',j.error);await pause(150);
 }
 await stop();await start();
 const state=await api('state');
 assert.equal(state.savedLinks.length,2);
 assert.match(state.sources[0].attributionUrl,/abcdefghijk/);
 assert.equal(state.sources[0].authorization,'user-confirmed');
 assert.equal(state.clips[0].export.revision,2);
 const src=base+'/api/sources/'+id+'/video';
 assert.deepEqual(Buffer.from(await (await fetch(src)).arrayBuffer()),bytes);
 assert.equal((await fetch(src,{headers:{Range:'bytes=0-63'}})).status,206);
 const out=path.join(root,'download.mp4');
 await fs.writeFile(out,Buffer.from(await (await fetch(base+'/api/clips/'+draft.id+'/download')).arrayBuffer()));
 const info=await media.probe(out);
 assert.ok(Math.abs(info.duration-2)<0.12);assert.equal(info.height,1920);assert.equal(info.width,1080);
 await media.run(['-v','error','-xerror','-i',out,'-map','0:v','-map','0:a','-f','null','-']);
 const exportPath=path.join(root,'api','exports',state.clips[0].export.file);
 await fs.rename(exportPath,path.join(root,'missing-export.mp4'));
 assert.equal((await api('state')).clips[0].exportMissing,true);
 const recovery=await api('clips/'+draft.id+'/export',{revision:2});
 let restored;
 for(let i=0;i<100;i++){
  restored=await api('state');
  const task=restored.jobs.find(j=>j.id===recovery.id);
  if(task.status==='done')break;
  assert.ok(['queued','running'].includes(task.status),task.error);
  await pause(150);
 }
 assert.equal(restored.clips[0].exportMissing,false);
 assert.equal((await fetch(base+'/api/clips/'+draft.id+'/video')).status,200);
 const stored=JSON.parse(db.prepare("SELECT body FROM records WHERE kind='source' AND id=?").get(id).body);
 await fs.rename(stored.file,path.join(root,'missing.mp4'));
 assert.equal((await api('state')).sources[0].missing,true);
 assert.equal((await fetch(src)).status,404);
 const replacement=new FormData();
 replacement.set('video',new Blob([bytes]),'own.mp4');
 replacement.set('replace',id);
 replacement.set('authorized','yes');
 assert.deepEqual(await api('sources',replacement),{id});
 const relinked=await api('state');
 assert.equal(relinked.sources.length,1);
 assert.equal(relinked.sources[0].missing,false);
 assert.equal(relinked.clips[0].revision,2);
 assert.equal(relinked.clips[0].hook,'Eigen clip');
 assert.equal((await fetch(src)).status,200);
 form.set('reuse','yes');
 assert.deepEqual(await api('sources',form),{id});
 assert.equal((await api('state')).sources.length,1);
 // Refresh the actual library assets without changing the saved cut or its title position.
 const endpoint='clips/'+draft.id+'/export';
 await assert.rejects(api(endpoint,{revision:1,applyClaugh:true}),/revisie/);
 await assert.rejects(api(endpoint,{revision:2,applyClaugh:true,recompose:true}),/CLAUGH/);
 const recolor=await api(endpoint,{revision:2,applyClaugh:true});
 let current;
 for(let i=0;i<200;i++){
  const snapshot=await api('state');
  current=snapshot.clips.find(c=>c.id===draft.id);
  const task=snapshot.jobs.find(j=>j.id===recolor.id);
  assert.equal(current.export.revision,current.revision);
  if(task.status==='done')break;
  assert.ok(['queued','running'].includes(task.status),task.error);
  await pause(150);
 }
 assert.equal(current.revision,3);
 assert.equal(current.titleTint,'claugh');
 assert.equal(current.titleY,1010);
 assert.deepEqual(current.segments,relinked.clips[0].segments);
 assert.notEqual(current.export.thumbnail,relinked.clips[0].export.thumbnail);
 const assets=path.join(root,'api','exports');
 const titles=async revision=>(await fs.readFile(path.join(assets,'captions-'+draft.id+'-'+revision+'.ass'),'utf8')).split('\n').filter(l=>l.includes('Headline,,')).join('');
 assert.match(await titles(2),/FFD963/);
 assert.match(await titles(3),/6A7CFE/);
 assert.doesNotMatch(await titles(3),/FFD963/);
 // Inspect the encoded frames as well. A valid ASS file alone does not ensure the overlay made it into the MP4.
 const strip=path.join(root,'title-check.png');
 const frame=revision=>path.join(assets,'clip-'+draft.id+'-'+revision+'.mp4');
 await media.run(['-y','-threads','1','-ss','0.6','-i',frame(2),'-threads','1','-ss','0.6','-i',frame(3),
  '-filter_complex','[0:v]scale=540:960,crop=540:154:0:428[left];[1:v]scale=540:960,crop=540:154:0:428[right];[left][right]hstack',
  '-frames:v','1','-threads','1',strip],undefined,undefined,undefined,undefined,true);
 const {data:rgb}=await media.run(['-i',strip,'-frames:v','1','-pix_fmt','rgb24','-f','rawvideo','pipe:1'],undefined,540*2*154*3,undefined,undefined,true);
 const matches=[0,0],swapped=[0,0];
 for(let y=42;y<120;y++)for(let x=255;x<365;x++)for(let half=0;half<2;half++){
  const i=(y*1080+x+540*half)*3;
  const ice=rgb[i]<155&&rgb[i]>55&&rgb[i+1]>164&&rgb[i+1]<244&&rgb[i+2]>197;
  const coral=rgb[i]>211&&rgb[i+1]>83&&rgb[i+1]<173&&rgb[i+2]>50&&rgb[i+2]<175;
  if(half?coral:ice)matches[half]++;
  if(half?ice:coral)swapped[half]++;
 }
 for(let half=0;half<2;half++)assert.ok(matches[half]>100&&matches[half]>swapped[half]*3,JSON.stringify({matches,swapped}));
 for(const [asset,key] of [['thumbnail','thumbnail'],['video','file']]){
  const response=await fetch(base+'/api/clips/'+draft.id+'/'+asset+'?v=3');
  assert.deepEqual(Buffer.from(await response.arrayBuffer()),await fs.readFile(path.join(assets,current.export[key])));
 }
 // Only the platform boundary is mocked. Use the actual queue, disk, FFmpeg and HTTP response.
 global.fetch=(url,...args)=>String(url).startsWith('https://vm.tiktok.com/')?Response.redirect(urls[1]):realFetch(url,...args);
 ingest.inspect=async url=>({meta:{...ingest.recognize(url),originalUrl:url,title:'../fixture:video?',liveStatus:'video'},raw:{is_ad:url.includes('adadadadad1'),formats:[{format_id:'download',url:'https://example.invalid'}]}});
 ingest.download=async(meta,dir)=>{
  const file=path.join(dir,'video.mp4');
  await fs.writeFile(file,meta.url.includes('badbadbad12')?'<html>advert</html>':bytes);
  return file;
 };
 async function acquire(url){
  const job=await api('discovery/import',{url,authorized:true});
  for(let i=0;i<100;i++){
   const j=(await api('state')).jobs.find(x=>x.id===job.id);
   if(['failed','done'].includes(j.status))return j;
   await pause(100);
  }
  throw Error('timeout');
 }
 await assert.rejects(api('discovery/import',{url:urls[0]}),/Bevestig/);
 for(const url of ['https://youtube.com/shorts/abcdefghij2','https://vm.tiktok.com/AbCd/','https://clips.twitch.tv/ExampleClip-1234']){
  const j=await acquire(url);assert.equal(j.status,'done',j.error);
  const response=await fetch(base+'/api/sources/'+j.sourceId+'/download');
  assert.equal(response.status,200);
  assert.match(response.headers.get('content-disposition'),/^attachment; filename="?Clipverse-[-a-zA-Z0-9_]+\.mp4"?$/);
  assert.equal(response.headers.get('content-type'),'video/mp4');
  assert.deepEqual(Buffer.from(await response.arrayBuffer()),bytes);
  console.log('OK',url,bytes.length);
 }
 assert.match((await acquire('https://youtu.be/adadadadad1')).error,/advertentie/);
 const rejected=await acquire('https://youtu.be/badbadbad12');
 assert.equal(rejected.status,'failed');assert.match(rejected.error,/afspeelbare/);
 assert.equal((await api('state')).sources.length,4);
 const purge=(id,versions)=>api('mine/purge',{id,confirm:id,versions});
 await assert.rejects(purge(id,[]));
 await api('mine/visibility',{id,hidden:true});
 await assert.rejects(purge(id,[]));
 const last=await api('state');
 const versions=last.clips.filter(c=>c.sourceId===id).map(c=>c.id+'@'+c.revision).sort();
 assert.ok(versions.length);
 const filePath=JSON.parse(db.prepare("SELECT body FROM records WHERE kind='source' AND id=?").get(id).body).file;
 await purge(id,versions);
 await assert.rejects(fs.access(filePath));
 assert.equal((await api('state')).clips.some(c=>c.sourceId===id),false);
 await api('mine/visibility',{id:saved.mineId,hidden:true});
 await purge(saved.mineId,[]);
 assert.equal((await api('state')).savedLinks.length,1);
 console.log('OK: drie links, toestemmingscontrole, opgenomen montage, SQLite-herstart, export en bronherstel met dezelfde revisie.');
}
run().catch(e=>{console.error(e);process.exitCode=1}).finally(stop);
