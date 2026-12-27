'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const av1=require('../lib/media-av1');
const media=require('../lib/media');

const request={file:'C:\\media\\test.mp4',start:.18,length:2,expected:12,info:{
 format:'video/mp4',startTime:0,sar:1,duration:3,needsProxy:false,canRemux:false,
 streams:{video:0,videoCount:1,audioCount:1,subtitleCount:0,attachedPictures:0}
}};
test('only portrait sampling admits a fractional seek and retains every other AV1 guard',()=>{
 assert.equal(av1.eligible(request),false);
 assert.equal(av1.eligible(request,true),true);
 for(const change of [{start:-.01},{start:NaN},{start:1.2},{file:'https://test.invalid/movie'},
  {length:.8},{info:{...request.info,needsProxy:true}},{info:{...request.info,startTime:.1}}]){
  assert.ok(!av1.eligible({...request,...change},true));
 }
});
test('a portrait probe uses a full verified output or retries the bundled decoder exactly once',async()=>{
 for(const step of ['ok','short','long','failure','unavailable']){
  const calls=[];
  const result=await av1.decodePortrait(request,assert.fail,async exe=>{
   calls.push(exe);
   if(!exe)return 'bundled';
   if(step==='failure')throw Error('decode failed');
   return {data:Buffer.alloc(step==='short'?11:step==='long'?13:12)};
  },async(r,probe,portrait)=>{
   assert.equal(portrait,true);
   if(step!=='unavailable')return 'verified';
  });
  assert.deepEqual(calls,step==='unavailable'?[undefined]:step==='ok'?['verified']:['verified',undefined]);
  if(step==='ok')assert.equal(result.data.length,12);
  else assert.equal(result,'bundled');
 }
});
test('cancellation and storage failures during a portrait read never start another decoder',async()=>{
 for(const code of ['CLIPVERSE_STORAGE','ENOSPC','EDQUOT','cancel']){
  const controller=new AbortController();
  let calls=0;
  const failure=Object.assign(Error(code),{code});
  await assert.rejects(av1.decodePortrait({...request,signal:controller.signal},assert.fail,async()=>{
   calls++;
   if(code==='cancel'){controller.abort(failure);return {data:Buffer.alloc(12)}}
   throw failure;
  },async()=>'verified'),failure);
  assert.equal(calls,1);
 }
 await assert.rejects(av1.decodePortrait({...request,signal:AbortSignal.abort()},assert.fail,assert.fail,assert.fail),
  {name:'AbortError'});
});
test('portrait reads are bounded and build fixed, independent face and source-frame clocks',()=>{
 const params={file:request.file,start:.18,end:2.18,kind:'faces',width:384,height:224};
 const take=(args,onLine,limit)=>({args,limit});
 const face=media.runPortrait(params,take);
 assert.deepEqual(face.args.slice(0,4),['-ss','0.18','-i',request.file]);
 assert.ok(face.args.includes('fps=4:start_time=0,scale=384:224'));
 const edge=media.runPortrait({...params,kind:'edges',count:60},take);
 assert.deepEqual(edge.args.slice(0,5),['-ss','0.18','-noaccurate_seek','-i',request.file]);
 assert.equal(edge.limit,60*192*108);
 assert.match(edge.args[edge.args.indexOf('-vf')+1],/round=up.*scale=192:108:flags=area/);
 for(const a of [face.args,edge.args]){
  assert.equal(a.at(-1),'pipe:1');
  assert.ok(a.includes('-an')&&a.includes('rawvideo'));
 }
 for(const patch of [{width:4096},{start:NaN},{end:75},{kind:'any'},{kind:'edges',count:3000}]){
  assert.throws(()=>media.runPortrait({...params,...patch},assert.fail),/Ongeldig/);
 }
});
test('offline AV1 fractional portrait samples match both bundled pixel streams byte for byte',async t=>{
 try{await fs.access(media.ffmpeg)}catch{return t.skip('Local FFmpeg is unavailable')}
 const root=path.join(__dirname,'..','test-output');
 await fs.mkdir(root,{recursive:true});
 const dir=await fs.mkdtemp(path.join(root,'av1-portrait-'));
 const file=path.join(dir,'sample.mp4');
 const restore=media.configure({threads:()=>1});
 try{
  await media.run(['-f','lavfi','-i','testsrc2=size=160x90:rate=30:duration=2.4',
   '-c:v','libaom-av1','-cpu-used','8','-crf','38','-colorspace','bt709',
   '-color_trc','bt709','-color_primaries','bt709','-color_range','tv',file],
   undefined,undefined,undefined,undefined,true);
  const info=structuredClone(await media.probe(file));
  const local=av1.configured();
  const verified=local&&await av1.verified(local);
  for(const sample of [{kind:'faces',width:384,height:224},{kind:'edges',count:60}]){
   const next={file,info,start:.18,end:2.18,...sample};
   const baseline=await media.runPortrait(next,media.run);
   const actual=await media.runPortrait(next);
   assert.equal(actual.data.length,sample.kind==='faces'?8*384*224*3:60*192*108);
   assert.ok(actual.data.equals(baseline.data));
   assert.equal(/av1 \(libdav1d\)/.test(actual.log),!!verified);
  }
 }finally{
  restore();await fs.rm(file,{force:true});await fs.rmdir(dir);
 }
});
