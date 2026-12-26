'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const {randomUUID}=require('node:crypto');
const av1=require('../lib/media-av1');
const media=require('../lib/media');
const {analysisFrames}=require('../lib/faces');

const file='C:\\media\\source.mp4';
const valid={file,start:0,length:2,width:96,height:96,info:{
 format:'video/mp4',startTime:0,sar:1,duration:12,needsProxy:false,canRemux:false,
 streams:{video:0,videoCount:1,audioCount:1,subtitleCount:0,attachedPictures:0}
}};
const av1Video='av1 (Main) (av01 / 0x31307661), yuv420p(tv, bt709, progressive), 1920x1080';
test('use the decoded scan flag only for an unambiguous AV1 Main input and output pair',()=>{
 const video=av1Video.replace(', progressive','');
 const mapping='  Stream #0:0 -> #0:0 (av1 (libaom-av1) -> wrapped_avframe (native))\r\n'+
  '  Stream #0:1 -> #0:1 (opus (native) -> pcm_s16le (native))\r\n'+
  '  Stream #0:0(und): Video: wrapped_avframe, yuv420p(tv, bt709, progressive), 1920x1080';
 assert.ok(av1.supportedTrack(video,video,mapping));
 assert.ok(av1.supportedTrack(video,video,mapping.replace('(und)','')));
 for(const incomplete of ['',mapping.replace('progressive','tff'),mapping.replace('0:0(und)','0:1(und)'),
  mapping.replace('bt709','bt2020'),mapping.replace('0:0 ->','0:1 ->'),mapping.replace('libaom-av1','x').replace('(av1 ','(h264 ')]){
  assert.equal(av1.supportedTrack(video,video,incomplete),false);
 }
 for(const altered of ['h264 (High)',video.replace('bt709','bt709, top first'),video.replace('420p','420p10le'),
  video.replace('bt709','bt2020'),video.replace('tv, bt709','pc, bt709')]){
  assert.equal(av1.supportedTrack(altered,altered,mapping),false);
 }
 assert.equal(av1.supportedTrack(video,video+'\n displaymatrix: rotation of 90 degrees',mapping),false);
});
async function fixture(t){
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'clipverse-cpu-av1-'));
 const aux=path.join(dir,'sample.raw');
 t.after(async()=>{await fs.rm(aux,{force:true});await fs.rmdir(dir)});
 return {...valid,aux};
}

test('AV1 decoder selection is local, opt-out and never a PATH lookup',()=>{
 const win=env=>av1.configured(env,'win32','x64');
 const env={LOCALAPPDATA:'C:\\Local',PATH:'C:\\bin'};
 assert.match(win(env),/^C:\\Local\\Medal\\recorder-[\d.]+\\ffmpeg7\.exe$/);
 assert.equal(win({CLIPVERSE_AV1_FFMPEG:'D:/Reviewed tools/ffmpeg.exe'}),'D:\\Reviewed tools\\ffmpeg.exe');
 assert.equal(win({...env,CLIPVERSE_AV1:'0'}),undefined);
 assert.equal(win({PATH:'C:\\bin'}),undefined);
 assert.equal(av1.configured(env,'linux','x64'),undefined);
 assert.equal(av1.configured(env,'win32','arm64'),undefined);
 for(const name of ['','ffmpeg.exe','./tool.exe','//server/tool.exe','\\\\server\\tool.exe','C:\\f.mp4:tool.exe','D:\\helper.cmd','file://x.exe']){
  assert.equal(win({...env,CLIPVERSE_AV1_FFMPEG:name}),undefined,name);
 }
});
test('absent or different executable is never run and cancellation propagates',async t=>{
 const {aux}=await fixture(t);
 assert.equal(await av1.verified(aux),undefined);
 await fs.writeFile(aux,'untrusted');
 assert.equal(await av1.verified(aux),undefined);
 // Matching the length alone cannot approve a different executable.
 await fs.truncate(aux,81734496);
 assert.equal(await av1.verified(aux),undefined);
 await assert.rejects(av1.verified(aux,AbortSignal.abort()),{name:'AbortError'});
});
test('malformed, remote, complex and unsupported inputs stay on the original route',async()=>{
 assert.equal(av1.eligible(valid),true);
 assert.equal(av1.supportedTrack(av1Video,av1Video),true);
 for(const fields of [{start:-1},{start:.25},{length:0},{length:14},{file:'https://test.invalid/x'},
  {file:'//network/share.mp4'},{info:{}},...[
   {startTime:1},{sar:1.5},{needsProxy:true},{format:'video/webm'},{canRemux:true},
   ...[{video:2},{videoCount:2},{audioCount:2},{attachedPictures:1},{subtitleCount:1}].map(s=>({streams:{...valid.info.streams,...s}}))
  ].map(p=>({info:{...valid.info,...p}}))]){
  assert.ok(!av1.eligible({...valid,...fields}));
  assert.equal(await av1.choose({...valid,...fields},assert.fail),undefined);
 }
 for(const [video,side] of [['h264 (High)',''],[av1Video.replace('420p','420p10le'),''],
  [av1Video.replace('bt709','bt2020'),''],[av1Video,'displaymatrix: rotation of 90 degrees'],
  [av1Video,'HDR mastering display'],[av1Video,'Film Grain Parameters']]){
  const info=structuredClone(valid.info);
  assert.equal(av1.supportedTrack(video,side),false);
  av1.record(info,file,video,side);
  assert.equal(await av1.choose({...valid,info},assert.fail),undefined);
 }
});
test('only a complete pair on the sample grid can replace the original',async t=>{
 const r=await fixture(t);
 const fast={data:Buffer.alloc(96*96*3*2)};
 const calls=[];
 const result=await av1.decode(r,assert.fail,async exe=>{
  calls.push(exe);
  await fs.writeFile(r.aux,Buffer.alloc(64*36*2));
  return fast;
 },async()=> 'verified');
 assert.equal(result,fast);
 assert.deepEqual(calls,['verified']);
 assert.equal((await fs.stat(r.aux)).size,64*36*2);
});
test('failed decoder or partial gray or BGR output retries once from clean scratch',async t=>{
 const r=await fixture(t);
 for(const failure of ['error','gray','bgr','missing']){
  const calls=[];
  const result=await av1.decode(r,assert.fail,async binary=>{
   calls.push(binary);
   if(!binary){
    await assert.rejects(fs.stat(r.aux),{code:'ENOENT'});
    return 'original';
   }
   if(failure!=='missing')await fs.writeFile(r.aux,Buffer.alloc(failure==='gray'?64*36:64*36*2));
   if(failure==='error')throw Error('decoder unavailable');
   return {data:Buffer.alloc(failure==='bgr'?96*96*3:96*96*3*2)};
  },async()=> 'verified');
  assert.equal(result,'original');
  assert.deepEqual(calls,['verified',undefined]);
 }
});
test('no fallback for storage failures, cancellation or failed baseline',async t=>{
 const r=await fixture(t);
 const interrupted=new AbortController();
 await assert.rejects(av1.decode({...r,signal:interrupted.signal},assert.fail,assert.fail,async()=>{
  interrupted.abort();
  return 'verified';
 }),{name:'AbortError'});
 for(const code of ['CLIPVERSE_STORAGE','ENOSPC','EDQUOT','No space left on device','cancel']){
  const controller=new AbortController();
  const error=Object.assign(Error(code),{code});
  let attempts=0;
  await assert.rejects(av1.decode({...r,signal:controller.signal},assert.fail,async()=>{
   attempts++;
   if(code==='cancel')controller.abort(error);
   throw error;
  },async()=> 'verified'),error);
  assert.equal(attempts,1);
 }
 let calls=0;
 await assert.rejects(av1.decode(r,assert.fail,async binary=>{
  assert.equal(binary,undefined);calls++;throw Error('baseline failed');
 },async()=>undefined),/baseline failed/);
 assert.equal(calls,1);
});
test('AV1 auxiliary retry never owns an arbitrary output path',()=>{
 assert.throws(()=>media.runAnalysis(['-i',file,file],{...valid,aux:file}),/tijdelijke beeldanalyse/);
});

test('tiny offline AV1 fixture keeps both pixel streams, even with cached source metadata',async t=>{
 try{await fs.access(media.ffmpeg)}catch{return t.skip('Local FFmpeg is unavailable')}
 const tmp=await fs.mkdtemp(path.join(os.tmpdir(),'clipverse-av1-'));
 const movie=path.join(tmp,'video.mp4');
 const aux=path.join(media.scratchDirectory(),randomUUID()+'.raw');
 const restore=media.configure({threads:()=>1});
 try{
  await media.run(['-f','lavfi','-i','testsrc2=size=128x72:rate=6:duration=2',
   '-c:v','libaom-av1','-cpu-used','8','-crf','38','-colorspace','bt709',
   '-color_trc','bt709','-color_primaries','bt709','-color_range','tv',movie],
   undefined,undefined,undefined,undefined,true);
  const info=await media.probe(movie);
  const stored=structuredClone(info);
  const r={file:movie,info:stored,start:0,length:2,width:384,height:224,aux};
  const args=['-ss','0','-i',movie,'-t','2','-vf','fps=1,scale=64:36','-pix_fmt','gray','-an','-f','rawvideo',aux,
   '-t','2','-vf','fps=1:start_time=0,scale=384:224','-pix_fmt','bgr24','-an','-f','rawvideo','pipe:1'];
  const control=await media.run(args);
  const gray=await fs.readFile(aux);
  await fs.rm(aux);
  const actual=await media.runAnalysis(args,r);
  assert.ok(control.data.equals(actual.data));
  assert.ok(gray.equals(await fs.readFile(aux)));
  assert.equal(actual.data.length,2*384*224*3);
  const local=av1.configured();
  if(local&&await av1.verified(local)){
   assert.match(actual.log,/av1 \(libdav1d\)/);
   assert.equal(await av1.choose(r,()=>{throw Error('second probe')}),local);
  }else assert.doesNotMatch(actual.log,/av1 \(libdav1d\)/);
  const paired=await analysisFrames(movie,info,0,2);
  assert.ok(paired.data.equals(control.data)&&paired.frames.equals(gray));
  assert.deepEqual(stored,info);
 }finally{
  restore();
  await fs.rm(aux,{force:true});
  await fs.rm(movie,{force:true});
  await fs.rmdir(tmp);
 }
});
