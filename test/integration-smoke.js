const assert=require('node:assert/strict');
const fs=require('node:fs');
const fsp=require('node:fs/promises');
const path=require('node:path');
const http=require('node:http');
const {spawn}=require('node:child_process');
const {download}=require('../lib/ingest');
const {probe}=require('../lib/media');
const {setTimeout:delay}=require('node:timers/promises');
process.env.CLIPVERSE_TEST_DATA='1';
async function launch(){
 const {app,db}=require('../server');
 const server=await new Promise(resolve=>{const instance=app.listen(0,'127.0.0.1',()=>resolve(instance));});
 return {base:'http://127.0.0.1:'+server.address().port,close:async()=>{await new Promise(resolve=>server.close(resolve));db.close();delete require.cache[require.resolve('../server')];}};
}
async function acquireFixture(){
 const fixture=path.resolve('test-output/apollo.webm');
 const dir=await fsp.mkdtemp(path.resolve('data/test-integration/http-import-'));
 const server=http.createServer((req,res)=>{
  if(req.url!=='/fixture.webm')return res.writeHead(404).end();
  res.writeHead(200,{'Content-Type':'video/webm','Content-Length':fs.statSync(fixture).size});
  if(req.method==='HEAD')return res.end();
  fs.createReadStream(fixture).pipe(res);
 });
 try{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const file=await download({url:'http://127.0.0.1:'+server.address().port+'/fixture.webm'},dir,AbortSignal.timeout(30000),()=>{});
  assert.equal((await probe(file)).width,960);
 }finally{
  await new Promise(resolve=>server.close(resolve));
  await fsp.rm(dir,{recursive:true,force:true});
 }
}
(async()=>{
 let run=await launch();
 try{
  const request=(url,options)=>fetch(run.base+url,options);
  const post=(url,body)=>request(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  const home=await (await request('/')).text();
  assert.ok(home.includes('Paste a YouTube, Twitch or Kick link...'));
  const inspect=await post('/api/urls/inspect',{url:'https://www.youtube.com/watch?v=FlpstXNjImY'});
  assert.equal(inspect.status,200);assert.equal((await inspect.json()).liveStatus,'replay');
  const monitoring=await (await post('/api/monitors',{url:'https://www.twitch.tv/nasa',minutes:1,asr:false})).json();
  assert.ok(monitoring.id);
  let current;
  for(let i=0;i<20;i++){
   await delay(500);
   current=(await (await request('/api/state')).json()).monitors.find(item=>item.id===monitoring.id);
   if(current.status==='offline'||current.status==='live')break;
  }
  assert.equal(current.status,'offline');
  assert.equal((await post('/api/monitors/'+monitoring.id+'/stop',{})).status,200);
   await acquireFixture();
  if(process.argv.includes('--e2e')){
   await new Promise((resolve,reject)=>{
    const child=spawn(process.execPath,['test/e2e.js','--asr'],{stdio:'inherit',windowsHide:true,env:{...process.env,CLIPVERSE_TEST_URL:run.base}});
    child.on('error',reject);child.on('close',code=>code===0?resolve():reject(Error('E2E exit '+code)));
   });
  }
  const initial=await (await request('/api/state')).json();
  const clips=initial.clips.filter(clip=>clip.export?.revision===clip.revision);
  assert.ok(clips.length>=2);
  assert.ok(initial.clips.every((clip,i)=>!i||initial.clips[i-1].created>=clip.created));
  const [clip]=clips;
  const preview=await request('/api/clips/'+clip.id+'/video',{headers:{Range:'bytes=0-63'}});
  assert.equal(preview.status,206);assert.equal((await preview.arrayBuffer()).byteLength,64);
  const zip=await request('/api/downloads?ids='+clips.slice(0,2).map(item=>item.id).join(','));
  assert.equal(zip.status,200);assert.equal(Buffer.from(await zip.arrayBuffer()).subarray(0,4).toString('hex'),'504b0304');
  await run.close();run=await launch();
  const after=await (await request('/api/state')).json();
  assert.deepEqual(after.clips.map(item=>item.id),initial.clips.map(item=>item.id));
  assert.equal(after.downloads[0].ids.length,2);
  assert.ok(fs.existsSync('data/test-integration/e2e-asr.json'));
  console.log('YouTube-replaymetadata, Twitch offline/start/stop, lokale HTTP-acquisitie, MP4 Range, ZIP, nieuwste eerst en persistentie na herstart geslaagd.');
 }finally{await run.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});

