'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const fsp=require('node:fs/promises');
const vm=require('node:vm');
const os=require('node:os');
const path=require('node:path');
const {sourceFailure,downloadMeter}=require('../lib/transfer-meter');
const {createBudget}=require('../lib/network-budget');

function harness(){
 let at=0;
 const timers=[],log=[];
 const network=createBudget({now:()=>at,sleep:()=>new Promise(resolve=>timers.push(resolve))});
 network.configure(()=>({channels:3,gamingMode:true,networkMbps:25}));
 const tick=async seconds=>{
  at+=seconds*1000;
  for(const fire of timers.splice(0).reverse())fire();
  await new Promise(resolve=>setImmediate(resolve));
 };
 return {network,log,tick};
}
// No network or subprocess. Exercise the real parsing, option and lease logic.
function ingest({network,log},extra={}){
 const js=fs.readFileSync(require.resolve('../lib/ingest'),'utf8');
 const part=(from,to)=>js.slice(js.indexOf(from),js.indexOf(to));
 const box={network,process:{execPath:'node'},URL,AbortSignal,ffmpeg:'ffmpeg',
  fetch:async()=>{log.push('redirect');return {status:302,headers:{get:()=>'https://www.tiktok.com/@demo/video/7711122233344455566'}}},
  path,fsp,sourceFailure,downloadMeter,tool:'wheels',fs:{...fs,readFileSync:()=> '[]'},
  command:async()=>{log.push('catalog');return '{"entries":[]}'},
  extractor:async args=>{log.push(args.at(-1));return '{"title":"Demo","formats":[]}'},
  module:{exports:{}},...extra};
 vm.runInNewContext(part('function recognize(','async function command(')+
  part('const retryArgs=','const segmentPattern=')+
  js.slice(js.indexOf('function videoKey('),js.indexOf('module.exports=')),box);
 return box;
}

test('YouTube preflight and live probes recognize upcoming broadcasts without hiding failures',async()=>{
 const watch='https://www.youtube.com/watch?v=abcdefghijk';
 const live='https://youtube.com/live/abcdefghijk';
 const probe=(url,result,liveFormat=true)=>ingest(harness(),{extractor:async()=>{
  if(typeof result==='string')throw Error('ERROR: [youtube] abcdefghijk: '+result);
  return JSON.stringify(result);
 }}).inspect(url,undefined,liveFormat);
 for(const url of [watch,live])for(const mode of [true,false]){
  const {meta}=await probe(url,'This live event will begin in a few moments.',mode);
  assert.equal(meta.liveStatus,'upcoming');assert.equal(meta.url,watch);assert.equal(meta.title,watch);
  assert.equal((await probe(url,{live_status:'is_upcoming'},mode)).meta.liveStatus,'upcoming');
 }
 for(const [text,code] of [['HTTP Error 429','CLIPVERSE_RATE'],['Connection timed out','CLIPVERSE_TIMEOUT'],
  ['This live event will begin soon. Sign in to watch.','CLIPVERSE_ACCESS'],['Network unreachable','CLIPVERSE_NETWORK']]){
  await assert.rejects(probe(watch,text),{code});
 }
 for(const url of [watch,live]){
  await assert.rejects(probe(url,'Scheduled maintenance'),/maintenance/);
  assert.equal((await probe(url,'The stream is currently offline.')).meta.liveStatus,'offline');
 }
 await assert.rejects(probe(watch,'Video unavailable'),/unavailable/);
 await assert.rejects(probe(watch,{is_live:true,formats:[]}),/HLS/);
 assert.equal((await probe(watch,{live_status:'was_live'})).meta.liveStatus,'replay');
 assert.equal((await probe('https://youtube.com/@fixture','Channel is offline')).meta.liveStatus,'offline');
});

test('YouTube split HLS uses one public master, both rates and the existing resolution budget',async()=>{
 const watch='https://www.youtube.com/watch?v=abcdefghijk';
 const item=(id,fields)=>({format_id:id,protocol:'m3u8_native',manifest_url:'private-master',
  url:'https://fixture.googlevideo.com/private-'+id,has_drm:false,...fields});
 const video=item('312',{height:1080,vcodec:'avc1.64002A',acodec:'none',tbr:7172});
 const audio=item('234',{vcodec:'none'});
 const small=item('311',{height:720,vcodec:'avc1.4D4020',acodec:'none',tbr:4370});
 const pair=[video,small,audio,item('233',{vcodec:'none'})];
 const probe=(formats,url=watch,gamingMode=false)=>{
  const h=harness();
  h.network.configure(()=>({channels:3,gamingMode,networkMbps:25}));
  return ingest(h,{extractor:async()=>JSON.stringify({is_live:true,formats})}).inspect(url,undefined,true);
 };
 const {raw,meta}=await probe(pair);
 assert.equal(raw.url,video.url);assert.equal(raw.splitAudioUrl,audio.url);
 assert.equal(raw.tbr,7300);assert.equal(meta.height,1080);
 assert.doesNotMatch(JSON.stringify(meta),/private-|googlevideo/);
 assert.equal((await probe(pair,watch,true)).meta.height,720);
 const muxed=item('muxed',{height:720,vcodec:'h264',acodec:'aac'});
 assert.equal((await probe([...pair,muxed])).raw.splitAudioUrl,undefined);
 assert.equal((await probe([muxed],'https://twitch.tv/fixture')).raw.url,muxed.url);
 await assert.rejects(probe(pair,'https://twitch.tv/fixture'),/HLS/);
 for(const change of [{has_drm:true},{manifest_url:'other'},{manifest_url:null},{url:'file:///audio'},
  {url:'https://other.invalid/private'},{acodec:'none'},{format_id:'unknown'},{protocol:'https'}]){
  await assert.rejects(probe([video,{...audio,...change}]),/HLS/);
 }
});

test('live first, stalled metadata gives way, an older ticket makes progress under a live backlog',async()=>{
 const h=harness(),n=h.network,order=[];
 const submit=(id,bg=false)=>n.runProbe(undefined,()=>order.push(id),{background:bg});
 const busy=n.startCapture({tbr:10000});
 const jobs=[submit('background',true),submit('live-1')];
 await h.tick(9);
 assert.deepEqual(order,['live-1']);
 busy.release();
 const second=submit('live-2');
 await h.tick(0);
 assert.deepEqual(order,['live-1','background']);
 await h.tick(.71);
 await Promise.all([...jobs,second]);
 assert.deepEqual(order,['live-1','background','live-2']);
 assert.equal(n.snapshot().waitingProbes,0);
});
test('a live probe blocks redirects, inspections and catalog starts in gaming mode, with cancellable waiting',async()=>{
 const h=harness(),api=ingest(h),block=Promise.withResolvers(),stop=new AbortController();
 const held=h.network.runProbe(undefined,()=>block.promise);
 const jobs=Promise.allSettled([api.inspect('https://www.twitch.tv/demo',stop.signal),
  api.resolveLink('https://vm.tiktok.com/AbC123/',stop.signal),api.archive('demo',stop.signal)]);
 await h.tick(.8);
 assert.deepEqual(h.log,[]);
 assert.equal(h.network.snapshot().waitingProbes,3);
 stop.abort();await h.tick(.1);
 for(const r of await jobs)assert.equal(r.reason.name,'AbortError');
 assert.equal(h.network.snapshot().waitingProbes,0);
 block.resolve();await held;
 assert.equal(h.network.snapshot().activeProbes,0);
});
test('a share redirect releases its slot before post inspection, and rate errors slow down later starts',async()=>{
 const h=harness(),api=ingest(h);
 const done=api.inspect('https://vm.tiktok.com/AbC123/');
 await h.tick(.1);
 assert.deepEqual(h.log,['redirect']);
 assert.equal(h.network.snapshot().activeProbes,0);
 await h.tick(.7);
 assert.equal((await done).meta.title,'Demo');
 assert.equal(h.log.length,2);
 await h.tick(.7);
 const rate=ingest(h,{fetch:async()=>({status:429,headers:{get:()=>null}})});
 await assert.rejects(rate.resolveLink('https://vm.tiktok.com/AbC123/'),/429/);
 assert.equal(h.network.snapshot().failedProbes,1);
 assert.match(h.network.snapshot().reason,/Te veel/);
 assert.equal(h.network.snapshot().activeProbes,0);
});
test('caption cache bypasses an occupied slot, misses obey it, abort and download errors free all reservations',async t=>{
 const h=harness(),n=h.network,commands=[];
 const tmp=await fsp.mkdtemp(path.join(os.tmpdir(),'cv-captions-'));
 t.after(()=>fsp.rm(tmp,{recursive:true,force:true}));
 const file=path.join(tmp,'abcdefghijk.en.json3'),input='https://youtu.be/abcdefghijk';
 const api=ingest(h,{extractor:async(args,{cwd,onOutput})=>{
  commands.push(args);
  if(commands.length===1)throw Error('Connection timed out');
  const bytes='{"events":[{"count":1}]}';
  onOutput('CLIPVERSE:50%|10|captions\n');
  await fsp.writeFile(path.join(cwd,'source.en.json3'),bytes);
 }});
 const active=await n.startDownload();
 await fsp.writeFile(file,'{"events":[]}');
 assert.equal((await api.youtubeCaptions(input,tmp)).length,0);
 assert.equal(commands.length,0);
 await fsp.unlink(file);
 const stop=new AbortController();
 const before=new Promise(resolve=>{
  const original=n.startDownload;
  n.startDownload=signal=>{resolve();return original(signal)};
 });
 const pending=assert.rejects(api.youtubeCaptions(input,tmp,stop.signal),{name:'AbortError'});
 await before;
 assert.equal(commands.length,0);
 stop.abort();await h.tick(.6);
 await pending;
 active.release();
 await assert.rejects(api.youtubeCaptions(input,tmp),/timed out/);
 assert.equal(n.snapshot().downloads,0);
 const cue=await api.youtubeCaptions(input,tmp);
 assert.equal(cue[0].count,1);
 assert.deepEqual(await fsp.readdir(tmp),[path.basename(file)]);
 assert.equal(n.snapshot().downloads,0);
 assert.equal(n.snapshot().receivedBytes,(await fsp.stat(file)).size);
 for(const args of commands){
  assert.equal(args[args.indexOf('--limit-rate')+1],'312500');
  assert.equal(args[args.indexOf('--max-filesize')+1],'12000000');
 }
});
