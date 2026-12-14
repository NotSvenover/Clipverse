const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const http=require('node:http');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const {setTimeout:delay}=require('node:timers/promises');
const {monitoringClock,monitorMinutes}=require('../lib/resources');
const ingest=require('../lib/ingest');
const media=require('../lib/media');

test('Onbeperkte en aangepaste monitoring bij een gesimuleerde klok',()=>{
 let now=0,tick,wait;
 const timers={setTimeout(fn,ms){tick=fn;wait=ms;return 1;},clearTimeout(){tick=null;}};
 const unlimited=monitoringClock(monitorMinutes(),()=>now,timers);
 now+=365*86400000;
 assert.equal(tick,undefined);
 assert.equal(unlimited.signal.aborted,false);
 for(const duration of [30,60,120,240,480,720,1440,100000]){
  now=0;
  const timed=monitoringClock(monitorMinutes(duration),()=>now,timers);
  while(now+wait<duration*60000){
   assert.ok(wait<=2147483647);
   now+=wait;tick();
   assert.equal(timed.signal.aborted,false);
  }
  now=duration*60000;tick();
  assert.equal(timed.signal.aborted,true);
  timed.close();
 }
 assert.throws(()=>monitorMinutes(-5));
});

async function until(work){
 for(let attempt=0;attempt<400;attempt++){
  const result=await work();if(result)return result;
  await delay(100);
 }
 throw Error('Monitoringtest wachtte te lang.');
}
async function listen(server){
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 return 'http://127.0.0.1:'+server.address().port;
}
const close=server=>server?new Promise(resolve=>server.close(resolve)):Promise.resolve();

test('Lange import, checkpoint, opslagpauze, HLS-reconnect en persistente volglijst', {timeout:140000}, async()=>{
 process.env.CLIPVERSE_TEST_RUN='monitor-'+randomUUID();
 const dir=path.resolve('test-output',process.env.CLIPVERSE_TEST_RUN);
 const serverPath=require.resolve('../server');
 const fixture=path.join(dir,'long.mp4');
 const existingCapture=ingest.capture, existingInspect=ingest.inspect, existingDownload=ingest.download, existingHasTool=ingest.hasTool;
 let base, server, hls, instance, replaySource, restoredAnalysis;
 const saved=[];
 async function api(endpoint,body,method=body?'POST':'GET',expected){
  const payload=body instanceof FormData?{body}:body?{body:JSON.stringify(body),headers:{'Content-Type':'application/json'}}:{};
  const res=await fetch(base+endpoint,{method,...payload});
  assert.ok(expected?res.status===expected:res.ok,endpoint+' gaf '+res.status+' '+(!res.ok&&!expected?await res.text():''));
  return res.json();
 }
 async function start(recover=false){
  instance=require('../server');
  server=instance.createServer();
  assert.equal(server.requestTimeout,0);
  base=await listen(server);
  if(recover)await instance.recover();
 }
 async function checkpointJob(sourceId,status,offset){
  const id=randomUUID();
  const job={id,type:'analyze',sourceId,status,events:[],clipIds:[],created:new Date().toISOString(),
   options:{asr:false,threshold:100},checkpoint:{offset,transcriptEnd:0,transcriptCount:0}};
  instance.db.prepare('INSERT INTO records VALUES (?,?,?)').run(id,'job',JSON.stringify(job));
  return id;
 }
 const status=()=>api('/api/state');
 const jobState=async id=>(await status()).jobs.find(item=>item.id===id);
 const monitorState=async id=>(await status()).monitors.find(item=>item.id===id);
 try{
  await fs.mkdir(dir,{recursive:true});
  await media.run(['-f','lavfi','-i','color=black:size=160x90:rate=1','-t','7205',
   '-c:v','libx264','-preset','ultrafast','-g','30',fixture],undefined,undefined,dir,undefined,true);
  assert.equal((await media.probe(fixture)).duration,7205);
  await start();
  const baseline=(await status()).settings;
  const form=new FormData();
  form.set('video',await require('node:fs').openAsBlob(fixture),'langer-dan-twee-uur.mp4');
  const local=await api('/api/sources',form,'POST',201);
  assert.equal((await status()).sources.find(source=>source.id===local.id).media.duration,7205);
  const overnight=path.join(dir,'overnight.mp4');
  await media.run(['-f','lavfi','-i','color=black:size=64x36:rate=1/30','-t','86430','-c:v','libx264',
   '-preset','ultrafast','-g','10',overnight],undefined,undefined,dir,undefined,true);
  const overnightForm=new FormData();
  overnightForm.set('video',await require('node:fs').openAsBlob(overnight),'24-uur-en-30-seconden.mp4');
  const overnightSource=await api('/api/sources',overnightForm,'POST',201);
  assert.equal((await status()).sources.find(source=>source.id===overnightSource.id).media.duration,86430);
  const missingId=randomUUID();
  const original=JSON.parse(instance.db.prepare('SELECT body FROM records WHERE id=?').get(local.id).body);
  instance.db.prepare('INSERT INTO records VALUES (?,?,?)').run(missingId,'source',JSON.stringify({
   ...original,id:missingId,file:path.join(dir,'missing.mp4'),authorization:'user-confirmed'
  }));
  async function relink(name,expected){
   const replacement=new FormData();
   replacement.set('replace',missingId);
   replacement.set('video',await require('node:fs').openAsBlob(name),'replacement.mp4');
   return api('/api/sources',replacement,'POST',expected);
  }
  await relink(overnight,400);
  assert.equal((await status()).sources.find(source=>source.id===missingId).missing,true);
  assert.equal((await relink(fixture,200)).id,missingId);
  const relinked=(await status()).sources.find(source=>source.id===missingId);
  assert.equal(relinked.missing,false);
  assert.equal(relinked.authorization,'user-confirmed');
  await relink(fixture,400);
  const link=await api('/api/discovery/save',{url:'https://youtube.com/shorts/abcdefghijk',referenceOnly:true});
  assert.equal(link.platform,'YouTube');
  assert.ok((await status()).savedLinks.some(item=>item.id===link.id));

  await api('/api/settings',{maxStorageGiB:0.000001},'PUT');
  const denied=new FormData();
  denied.set('video',new Blob(['test']),'geen-ruimte.mp4');
  await api('/api/sources',denied,'POST',507);
  const resumed=await checkpointJob(local.id,'failed',7050);
  await api('/api/jobs/'+resumed+'/retry',{});
  await until(async()=> (await jobState(resumed)).stage==='Opslagpauze');
  await api('/api/jobs/'+resumed+'/order',{action:'pause'});
  await api('/api/settings',baseline,'PUT');
  await until(async()=> (await jobState(resumed)).waitingForWorker);
  assert.equal((await jobState(resumed)).pauseRequested,true);
  await api('/api/jobs/'+resumed+'/order',{action:'first'});
  await api('/api/jobs/'+resumed+'/order',{action:'resume'});
  const analyzed=await until(async()=>{
   const job=await jobState(resumed);
   assert.notEqual(job.status,'failed',job.error);
   return job.status==='done'&&job;
  });
  assert.equal(analyzed.analysisSeconds,7205);
  assert.match(analyzed.events.find(e=>e.stage==='Beeld en audio').detail,/7050s/);

  await media.run(['-f','lavfi','-i','testsrc2=size=160x90:rate=15','-t','8','-c:v','libx264','-g','30',
   '-sc_threshold','0','-f','hls','-hls_time','2','-hls_list_size','0','playlist.m3u8'],undefined,undefined,dir,undefined,true);
  const fixtureBytes=await fs.readFile(overnight);
  let playlistAttempts=0;
  let heldRequests=0, heldConnections=0;
  hls=http.createServer(async(req,res)=>{
   if(req.url==='/long.mp4')return res.writeHead(200,{'Content-Type':'video/mp4','Content-Length':fixtureBytes.length}).end(fixtureBytes);
   if(req.url==='/held.m3u8'){
    heldRequests++;heldConnections++;
    res.once('close',()=>heldConnections--);
    res.writeHead(200,{'Content-Type':'application/vnd.apple.mpegurl'}).flushHeaders();
    return;
   }
   if(req.url==='/lost.m3u8'){
    playlistAttempts++;return res.writeHead(404).end();
   }
   if(!/^\/(playlist\.m3u8|playlist\d+\.ts)$/.test(req.url))return res.writeHead(404).end();
   res.end(await fs.readFile(path.join(dir,req.url.slice(1))));
  });
  const hlsBase=await listen(hls);
  const lookedUp=new Map();
  ingest.hasTool=()=>true;
  ingest.inspect=async(url,signal)=>{
   signal.throwIfAborted();
   const match=ingest.recognize(url), count=(lookedUp.get(url)||0)+1;
   lookedUp.set(url,count);
   const meta={...match,originalUrl:match.url,title:'Fixture',broadcastId:'broadcast'};
   if(match.kind==='video')return {meta:{...meta,liveStatus:'replay',duration:86430}};
   if(match.url.endsWith('/held_fixture'))return {
    meta:{...meta,broadcastId:'held',liveStatus:'live'},
    raw:{url:hlsBase+'/held.m3u8',protocol:'m3u8_native'}
   };
   if(match.url.endsWith('/fixture') && count<=3)return {meta:{...meta,liveStatus:'live'},raw:{
    url:hlsBase+(count===1?'/lost.m3u8':'/playlist.m3u8'),protocol:'m3u8_native'}};
   return {meta:{...meta,liveStatus:'offline'}};
  };
  ingest.capture=(raw,folder,signal,seconds,onWindow,size,segment,controls)=>{
   if(raw.url.endsWith('/held.m3u8'))controls.progress(12,12);
   return existingCapture(raw,folder,signal,raw.url.endsWith('/lost.m3u8')?seconds:6,onWindow,2,2,{...controls,stride:1});
  };
  ingest.download=async(meta,folder,signal,progress,check)=>{
   check?.();
   const response=await fetch(hlsBase+'/long.mp4',{signal});
   assert.equal(response.status,200);
   const file=path.join(folder,'video.mp4');
   await fs.writeFile(file,new Uint8Array(await response.arrayBuffer()),{signal});
   progress(100);
   return file;
  };
  const vod=await api('/api/urls/generate',{url:'https://youtu.be/FlpstXNjImY',asr:false,threshold:100});
  await until(async()=>{
   const job=await jobState(vod.id);
   assert.notEqual(job.status,'failed',job.error);
   replaySource=job.sourceId;
   return replaySource;
  });
  assert.equal((await status()).sources.find(source=>source.id===replaySource).media.duration,86430);
  await api('/api/jobs/'+vod.id+'/cancel',{});
  await until(async()=> (await jobState(vod.id)).status==='cancelled');

  await api('/api/settings',{maxStorageGiB:0.000001},'PUT');
  const testMonitor=await api('/api/monitors',{url:'https://twitch.tv/fixture',asr:false,threshold:100});
  saved.push(testMonitor.id);
  await until(async()=> (await monitorState(testMonitor.id)).status==='paused');
  assert.equal(lookedUp.has('https://www.twitch.tv/fixture'),false);
  await api('/api/settings',baseline,'PUT');
  const disabled=await api('/api/monitors',{url:'https://twitch.tv/disabled_fixture',asr:false});
  saved.push(disabled.id);
  await api('/api/monitors',{url:'https://www.twitch.tv/FIXTURE/videos'},'POST',409);
  assert.equal(testMonitor.minutes,null);
  await until(async()=> (await monitorState(disabled.id)).status==='offline');
  assert.equal((await status()).monitors.filter(m=>m.active).length,2);
  await api('/api/monitors/'+disabled.id+'/stop',{});
  await until(async()=> (await monitorState(disabled.id)).status==='stopped');
  await until(async()=>{
   const state=await status();
   return state.jobs.filter(job=>job.monitorId===testMonitor.id&&job.status==='done').length>=2&&
    state.monitors.find(m=>m.id===testMonitor.id).status==='offline';
  });
  assert.equal(playlistAttempts,1);

  const held=await api('/api/monitors',{url:'https://twitch.tv/held_fixture',asr:false});
  saved.push(held.id);
  await until(async()=>heldConnections===1&&(await monitorState(held.id)).status==='live');
  const live=await monitorState(held.id);
  assert.ok(live.lastProbeAt);
  const chat=await fetch(base+'/api/monitors/'+held.id+'/chat',{
   method:'POST',headers:{'Content-Type':'application/json'},
   body:JSON.stringify({captureId:live.captureId,start:0,length:16,events:[{
    second:11,type:'channel.chat.message',
    event:{broadcaster_user_login:'held_fixture',chatter_user_id:'1',message_id:'fixture'}
   }]})
  });
  assert.equal(chat.status,204);
  assert.ok((await monitorState(held.id)).chatEventsAt);
  await api('/api/monitors/'+held.id+'/stop',{});
  await until(async()=>{
   const state=await monitorState(held.id);
   return state.status==='stopped'&&!state.active&&heldConnections===0;
  });
  assert.equal((await monitorState(held.id)).enabled,false);

  restoredAnalysis=await checkpointJob(local.id,'running',7050);
  // Simulate process loss by seeding the persisted state in a separate disposable database,
  // then loading the recovery path again after stopping the actual test monitors.
  await api('/api/monitors/'+testMonitor.id+'/stop',{});
  await until(async()=> (await monitorState(testMonitor.id)).status==='stopped');
  const persisted=await monitorState(testMonitor.id);
  persisted.enabled=true;persisted.status='offline';
  instance.db.prepare('UPDATE records SET body=? WHERE id=?').run(JSON.stringify(persisted),testMonitor.id);
  const orphan=path.join(dir,'api','tmp','live-analysis',randomUUID()+'.mp4');
  await fs.writeFile(orphan,'wegwerpbestand zonder bronrecord');
  await close(server);server=null;instance.db.close();instance=null;delete require.cache[serverPath];
  await start(true);
  await assert.rejects(fs.access(orphan),{code:'ENOENT'});
  await until(async()=> (await monitorState(testMonitor.id)).status==='offline');
  assert.equal((await monitorState(disabled.id)).active,false);
  assert.equal((await monitorState(held.id)).active,false);
  assert.equal(heldRequests,1);
  const restored=await until(async()=>{
   const job=await jobState(restoredAnalysis);
   assert.notEqual(job.status,'failed',job.error);
   return job.status==='done'&&job;
  });
  assert.match(restored.events.find(e=>e.stage==='Beeld en audio').detail,/7050s/);
  assert.equal(restored.analysisSeconds,7205);
  assert.equal((await status()).sources.find(source=>source.id===local.id).media.duration,7205);
 }finally{
  if(server&&instance){
   for(const id of saved){
    const monitor=await monitorState(id).catch(()=>null);
    if(monitor?.active){
     await api('/api/monitors/'+id+'/stop',{}).catch(()=>{});
     await until(async()=>!(await monitorState(id)).active).catch(()=>{});
    }
   }
  }
  await close(server);await close(hls);
  instance?.db.close();
  ingest.capture=existingCapture;ingest.inspect=existingInspect;ingest.download=existingDownload;ingest.hasTool=existingHasTool;
  await fs.rm(dir,{recursive:true,force:true});
 }
});
