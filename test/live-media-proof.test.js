'use strict';
// A separate disposable server process exercises production capture and SQLite
// recovery. Only the public-source lookup and the deterministic review marker
// are substituted. Never launch the desktop app, contact a provider or use GPU.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {randomUUID}=require('node:crypto');
const {setTimeout:delay}=require('node:timers/promises');
const {promisify}=require('node:util');
const execFile=promisify(require('node:child_process').execFile);
const root=path.resolve(__dirname,'..'),out=path.join(root,'test-output');
const listen=async server=>{
 await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));
 return 'http://127.0.0.1:'+server.address().port;
};
async function close(server){
 if(!server?.listening)return;
 server.closeAllConnections();
 await new Promise(resolve=>server.close(resolve));
}
async function until(check,label,ms=30000){
 const start=performance.now();
 do{
  const result=await check();
  if(result)return result;
  await delay(50);
 }while(performance.now()-start<ms);
 throw Error('Timed out waiting for '+label);
}

async function worker(phase){
 const run=process.env.CLIPVERSE_TEST_RUN;
 assert.match(run,/^live-media-proof-[a-f0-9-]{36}$/);
 assert.equal(process.env.CLIPVERSE_CPU_ONLY,'1');
 const dir=path.join(out,run),apiDir=path.join(dir,'api');
 const ingest=require('../lib/ingest'),media=require('../lib/media');
 const review=require('../lib/live-review'),recovery=require('../lib/live-recovery');
 const main=path.join(dir,'source.mp4');
 if(!fs.existsSync(main)){
  await media.run(['-f','lavfi','-i','testsrc2=size=160x90:rate=2',
   '-f','lavfi','-i','sine=frequency=431:sample_rate=32000','-t','360',
   '-c:v','libx264','-preset','ultrafast','-threads','1','-bf','0','-g','20','-sc_threshold','0',
   '-c:a','aac','-b:a','32k','-ac','1',main],undefined,undefined,dir,undefined,true);
  await media.run(['-i',main,'-map','0:v:0','-map','0:a:0','-c','copy',
   '-f','hls','-hls_time','10','-hls_list_size','0','fixture.m3u8'],undefined,undefined,dir);
 }
 const clipRows=fs.readFileSync(path.join(dir,'fixture.m3u8'),'utf8').match(/#EXTINF:[^\n]+\nfixture\d+\.ts/g);
 assert.equal(clipRows.length,36);
 const plans={full:[0,36],held:[0,12],resumed:[10,15],hole:[0,36]};
 const requests=[];
 const hls=http.createServer(async(req,res)=>{
  assert.equal(req.socket.remoteAddress,'127.0.0.1');
  requests.push(req.url);
  const match=/^\/(full|held|resumed|hole)\/(index\.m3u8|fixture(\d+)\.ts)$/.exec(req.url);
  if(!match)return res.writeHead(404).end();
  const [,mode,file,no]=match;
  if(file==='index.m3u8'){
   const playlist='#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:10\n#EXT-X-MEDIA-SEQUENCE:0\n'+
    clipRows.slice(...plans[mode]).join('\n')+'\n#EXT-X-ENDLIST\n';
   return res.writeHead(200,{'Content-Type':'application/vnd.apple.mpegurl'}).end(playlist);
  }
  if(mode==='held'&&no==='7'){
   res.writeHead(200,{'Content-Type':'video/MP2T'}).flushHeaders();return;
  }
  if(no==='16'&&(mode==='hole'||mode==='full'&&requests.filter(p=>p===req.url).length===1))return res.writeHead(404).end();
  if(mode==='full'||mode==='hole')await delay(220);
  res.writeHead(200,{'Content-Type':'video/MP2T'}).end(fs.readFileSync(path.join(dir,file)));
 });
 const hlsBase=await listen(hls);
 const probes=[],pending=phase==='resume'?['missing','resumed']:[phase];
 ingest.hasTool=()=>true;
 ingest.inspect=async(url,signal)=>{
  signal.throwIfAborted();
  const match=ingest.recognize(url),name=match.url.split('/').pop();
  const mode=name==='captureproof'?pending.shift():name;
  probes.push({name,mode});
  const meta={...match,originalUrl:match.url,title:'Fixture',broadcastId:name==='overbudget'?'22222':'11111',
   liveStatus:mode?'live':'offline'};
  return {meta,raw:{url:hlsBase+'/'+mode+'/index.m3u8',protocol:'m3u8_native',tbr:name==='overbudget'?12000:2000}};
 };
 // Detection quality is out of scope. Keep one known marker per completed
 // scan so the normal retention, review, keep and expansion paths run.
 require('../lib/faces').available=()=>false;
 review.candidates=({duration})=>duration>=12?[{start:Math.max(0,duration-27),
  peak:Math.max(4,duration-18),end:duration-2,rank:80,reason:'Synthetic marker'}]:[];
 const instance=require('../server'),db=instance.db;
 const rows=kind=>db.prepare('SELECT body FROM records WHERE kind=?').all(kind).map(r=>JSON.parse(r.body));
 const get=(kind,id)=>rows(kind).find(row=>row.id===id);
 const summary=()=>({phase,probes,requests:requests.length,
  monitors:rows('monitor').map(m=>({name:m.url.split('/').pop(),status:m.status,captured:m.capturedSeconds,
   analyzed:m.analyzedSeconds,missed:m.missedSeconds,detail:m.detail})),
  jobs:rows('job').map(j=>[j.window?.start,j.window?.end,j.status,j.error,j.window?.final]),
  gaps:recovery.list(rows).map(g=>[g.reason,g.end-g.start]),reviews:rows('live-review').length});
 const server=instance.createServer();
 let shutdown=false;
 const base=await listen(server);
 async function api(endpoint,body,expected){
  const res=await fetch(base+endpoint,{method:body?(endpoint==='/api/settings'?'PUT':'POST'):'GET',
   ...(body?{body:JSON.stringify(body),headers:{'Content-Type':'application/json',Origin:base}}:{})});
  const result=await res.text();
  assert.ok(expected?res.status===expected:res.ok,endpoint+' '+res.status+' '+result.slice(0,200));
  return result?JSON.parse(result):null;
 }
 const stop=async id=>api('/api/monitors/'+id+'/stop',{});
 const begin=(name,expected=202)=>api('/api/monitors',{url:'https://twitch.tv/'+name,fastLive:true,
  watchlist:false,asr:false,threshold:100,preset:'original',selection:'1'},expected);
 const hashFrames=async file=>{
  const result=await media.run(['-loglevel','error','-i',file,'-map','0:v:0','-an',
   '-fps_mode','passthrough','-f','framemd5','pipe:1']);
  return result.data.toString().split('\n').filter(line=>/^0,/.test(line)).map(line=>line.split(',').at(-1).trim());
 };
 const report=payload=>process.stdout.write(JSON.stringify({...summary(),...payload})+'\n');
 let mainId;
 try{
  if(phase==='resume'){
   const [old]=rows('monitor').filter(m=>m.url.endsWith('/captureproof'));
   mainId=old.id;
   assert.equal(old.archiveClock.captureId,old.captureId,'the persisted source clock belongs to this capture');
   assert.equal(old.archiveClock.capturedSeconds,old.capturedSeconds,'include the closed, pending suffix');
   assert.ok(Number.isSafeInteger(old.archiveClock.sourceEndMs),'HLS timestamps survive the worker restart');
   const now=Date.now.bind(Date),shift=Math.max(0,old.archiveClock.end+40000-now());
   Date.now=()=>now()+shift;
  }
  await instance.startManaged({updating:phase==='resume',instance:'proof-'+phase,previousInstance:'proof-held',
   connected:()=>true,installation:'local-test',shutdown:()=>{shutdown=true}});
  await api('/api/settings',{cpuThreads:1,gpu:false,networkMbps:8,channels:3,mode:'balanced'});
  if(!mainId)mainId=(await begin('captureproof')).id;
  const monitor=()=>get('monitor',mainId);
  const completed=()=>rows('job').filter(j=>j.monitorId===mainId&&j.status==='done');
  if(phase==='held'){
   await until(()=>requests.includes('/held/fixture7.ts')&&completed().length&&
    monitor().capturedSeconds-monitor().analyzedSeconds>5,'closed suffix after first scan');
   await api('/api/update-restart',{confirm:true,now:true},202);
   await until(()=>shutdown,'shutdown');
   const jobs=rows('job').filter(j=>j.window?.handoff);
   assert.equal(jobs.length,1);
   const [job]=jobs,saved=get('source',job.sourceId);
   assert.equal(job.status,'queued');
   const info=await media.probe(saved.file);
   const frames=await hashFrames(saved.file);
   const gap=recovery.list(rows).filter(g=>g.reason==='analysis');
   assert.equal(gap.length,1);
   assert.equal(rows('restart-monitor').length,1);
   assert.ok(Math.abs((gap[0].end-gap[0].start)/1000-(job.window.end-job.window.recoveryFrom))<.01);
   assert.deepEqual(frames,(await hashFrames(main)).slice(Math.round(job.window.start*2),Math.round(job.window.end*2)));
   report({sealed:info.duration,sealedFrames:frames.length,newSeconds:job.window.end-job.window.recoveryFrom});
   return;
  }
  if(phase==='full'){
   await until(()=>requests.length>1,'first HLS request');
   await begin('captureproof',409);
   const duplicate=await begin('mirrorproof'),large=await begin('overbudget');
   await until(()=>get('monitor',duplicate.id)?.status==='reconnecting'&&get('monitor',large.id)?.status==='waiting','busy and over-budget replies');
   assert.match(get('monitor',large.id).detail,/netwerk/i);
   assert.equal(requests.some(p=>/mirrorproof|overbudget/.test(p)),false);
   await stop(duplicate.id);await stop(large.id);
  }
  // A discontinuity closes a window too. Reconnecting can overlap analysis
  // of the remaining media, so stopping at the first final cancels the tail.
  await until(()=>{
   const current=monitor();
   // The local tail may finish after the next probe reports offline.
   // Require the completed final window even if reconnecting was transient.
   const rechecked=current.status==='offline'&&probes.some(p=>p.name==='captureproof'&&!p.mode);
   return (current.status==='reconnecting'||rechecked)&&completed().some(({window:w})=>
    w.final&&!w.handoff&&Math.abs(w.end-current.capturedSeconds)<.01&&
    (phase!=='resume'||w.start>45));
  },'closed final window at capture end',65000);
  await stop(mainId);
  await until(()=>monitor().status==='stopped'&&monitor().finishedAt,'closed monitor');
  assert.equal(rows('job').filter(j=>j.status!=='done').length,0);
  assert.equal(monitor().enabled,false);
  assert.equal(rows('restart-monitor').length,0);
  assert.ok(Math.abs(monitor().capturedSeconds-monitor().analyzedSeconds)<.01);
  if(phase==='resume'){
   const [job]=completed().filter(j=>j.window.handoff);
   assert.ok(job);
   assert.equal(requests.filter(p=>p==='/missing/index.m3u8').length,1);
   assert.equal(requests.filter(p=>p.startsWith('/resumed/fixture')).length,5);
   const gaps=recovery.list(rows);
   assert.equal(gaps.length,1);
   assert.equal(gaps[0].reason,'connection');
   assert.ok(gaps[0].end-gaps[0].start>=40000);
   assert.equal(completed().filter(j=>j.window.handoff).length,1);
   assert.ok(Math.abs(monitor().capturedSeconds-job.window.end-50)<.2);
   const resumed=completed().find(j=>j.window.final&&!j.window.handoff);
   const source=get('source',resumed.sourceId),frames=await hashFrames(source.file);
   assert.deepEqual(frames,(await hashFrames(main)).slice(200,300));
   report({resumedFrames:frames.length,clock:'worker-only shift for the interruption'});
   return;
  }
  assert.equal(requests.filter(p=>p.endsWith('.m3u8')).length,1);
  const attempts=requests.filter(p=>p==='/'+phase+'/fixture16.ts').length;
  assert.ok(attempts>=2,'the first request failed and must be retried');
  const reference=await hashFrames(main);
  assert.equal(reference.length,720);
  const gaps=recovery.list(rows),clips=[];
  assert.ok(!JSON.stringify([rows('monitor'),rows('source'),rows('job'),rows('live-gap')]).includes(hlsBase));
  async function expand(point,shift){
   const target=rows('live-review').sort((a,b)=>Math.abs(a.position-point)-Math.abs(b.position-point))[0];
   assert.ok(target,'fixture needs one retained marker');
   const decision=await api('/api/live-review/'+target.id+'/keep',{});
   const original=get('clip',decision.draftId);
   const context=await api('/api/live-context/'+target.sourceId+'?peak='+target.peak);
   const expansion=await api('/api/live-context/'+target.sourceId,{clipId:original.id,revision:original.revision});
   const source=get('source',expansion.sourceId),info=await media.probe(source.file);
   const frames=await hashFrames(source.file);
   const {start,end,estimatedStartedAt}=source.liveWindow;
   const expected=reference.slice(Math.round(2*(start+shift)),Math.round(2*(end+shift)));
   assert.deepEqual(get('clip',original.id),original);
   assert.equal(info.audio,true);
   assert.equal(frames.length,expected.length);
   assert.equal(frames.findIndex((v,i)=>v!==expected[i]),-1,'frame mismatch');
   clips.push({point:target.position,status:context.status,before:context.before,after:context.after,
    sourceRange:[start+shift,end+shift],duration:info.duration,matched:frames.length});
   return {context,estimatedStartedAt,frames:frames.length,position:target.position};
  }
  if(phase==='full'){
   const {context,frames}=await expand(180,0);
   assert.deepEqual(gaps,[]);
   assert.ok(Math.abs(monitor().capturedSeconds-360)<.1);
   assert.equal(context.status,'complete');assert.ok(context.before>=150&&context.after>=150);
   assert.ok(frames>=600);
  }else{
   const [gap]=gaps;
   assert.equal(gaps.length,1);assert.equal(gap.reason,'connection');
   assert.equal(gap.end-gap.start,10000);
   assert.ok(Math.abs(monitor().capturedSeconds-350)<.1);
   assert.equal(monitor().missedSeconds,0,'all received frames were analyzed');
   const left=await expand(140,0),right=await expand(180,10);
   assert.equal(left.frames,320);assert.equal(right.frames,380);
   assert.equal(left.context.status,'partial');assert.equal(right.context.status,'partial');
   // The marker is 18 seconds from the end of a scan of variable length.
   // Verify the exact gap edges regardless of the marker's distance.
   assert.ok(Math.abs(left.position+left.context.after-160)<.1);
   assert.ok(Math.abs(right.position-right.context.before-160)<.1);
   assert.ok(Math.abs(gap.start-left.estimatedStartedAt-160000)<100);
   assert.ok(Math.abs(gap.end-right.estimatedStartedAt)<1);
  }
  report({attempts,clips});
 }catch(error){
  console.error(JSON.stringify(summary()));throw error;
 }finally{
  for(const m of rows('monitor'))if(!m.finishedAt)await stop(m.id).catch(()=>{});
  await close(server);await close(hls);
  db.close();
 }
}
if(require.main===module&&process.argv[2]==='proof-worker'){
 worker(process.argv[3]).catch(e=>{console.error(e);process.exitCode=1});
}else{
 const test=require('node:test');
 async function trial(t,phases){
  const run='live-media-proof-'+randomUUID(),dir=path.join(out,run);
  assert.equal(path.dirname(dir),out);
  fs.mkdirSync(dir,{recursive:true});
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:3,retryDelay:120}));
  for(const phase of phases){
   const {stdout}=await execFile(process.execPath,[__filename,'proof-worker',phase],{
    cwd:root,windowsHide:true,timeout:85000,env:{...process.env,CLIPVERSE_TEST_RUN:run,
     CLIPVERSE_TEST_PORT:'0',CLIPVERSE_OFFLINE:'1',CLIPVERSE_CPU_ONLY:'1',UV_THREADPOOL_SIZE:'1'}});
   t.diagnostic(stdout.trim());
  }
 }
 test('local HLS retains five minutes through a successful retry, duplicates and budget pressure',t=>trial(t,['full']));
 test('a managed restart saves the final closed parts and reconnects after a failed playlist',t=>trial(t,['held','resume']));
 test('a missing HLS object leaves one real gap and both sides independently editable',t=>trial(t,['hole']));
}
