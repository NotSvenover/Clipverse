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
 const {id}=await api('sources',form);
 const draft=await api('sources/'+id+'/draft',{});
 const edit=await fetch(base+'/api/clips/'+draft.id,{method:'PATCH',headers:{'content-type':'application/json'},
  body:JSON.stringify({revision:1,start:0.5,end:2.5,hook:'Eigen clip',captions:[],layout:'fit'})});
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
 console.log('OK: twee links, eigen video, SQLite-herstart, bereik, origineel, export met beeld en audio, ontbrekende bron.');
}
run().catch(e=>{console.error(e);process.exitCode=1}).finally(stop);
