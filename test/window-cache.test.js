'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {open,store,visual,transcript}=require('../lib/window-cache');
const fs=require('node:fs/promises'),path=require('node:path');
function makeFrames(start,length){
 const samples=Array.from({length:Math.round(length)},(_,i)=>({
  motion:Array(16).fill(i?1:0),faces:[{x:start+i,...(i?{lipMotion:1,mouthChange:2}:{})}]
 }));
 return {frames:Buffer.concat(samples.map(s=>Buffer.alloc(2304,s.faces[0].x%255))),samples};
}
const windowAt=offset=>({offset,key:'source',stride:150,length:240,faces:true});
test('VOD keeps full motion and boundaries while skipping redundant decode, including fractional tail and repeat',async()=>{
 const cache=store();
 let requested=0;
 const read=(start,length)=>{requested+=length;return makeFrames(start,length)};
 for(let round=0;round<2;round++){
  for(let offset=0;offset<=2400;offset+=150){
   const length=Math.min(240,2575.7-offset);
   const result=await visual(cache,{...windowAt(offset),length},read);
   const expected=makeFrames(offset,length);
   assert.deepEqual(result.samples,expected.samples);
   assert.ok(result.frames.equals(expected.frames));
   result.frames.fill(0);
   result.samples[0].faces[0].x=-1;
  }
  assert.equal(requested.toFixed(1),'2591.7');
 }
});
test('seek mismatch or missing face sample forces full read, cancellation never commits',async()=>{
 for(const failure of ['seek','samples']){
  const cache=store(),calls=[];
  await visual(cache,windowAt(0),makeFrames);
  const result=await visual(cache,windowAt(150),(s,n)=>{
   calls.push(s);
   const data=makeFrames(s,n);
   if(s!==150){
    if(failure==='seek')data.frames[0]=0;
    else data.samples.pop();
   }
   return data;
  });
  assert.deepEqual(calls,[239,150]);
  assert.equal(result.reused,0);
  const abort=new AbortController();
  await assert.rejects(visual(cache,windowAt(300),(s,n)=>{abort.abort();return makeFrames(s,n)},abort.signal));
  assert.equal((await visual(cache,windowAt(300),makeFrames)).reused,89);
 }
});
test('Whisper repeats the unfinished final phrase and keeps language, warnings and word clocks',async()=>{
 const cache=store(),audio={length:240*16000,subarray:start=>start/16000};
 const cue=(start,end,text)=>({text,start,end,language:'en',words:[{text,start,end}]});
 const first=await transcript(cache,windowAt(0),audio,(start,warnings,window)=>{
  assert.equal(start,0);
  window(216*16000);
  warnings.push('review');
  return [cue(145,148,'before'),cue(149,151,'cross'),cue(173,174,'first'),cue(238,240,'partial')];
 });
 first.segments[2].words[0].start=0;
 assert.equal(first.completeUntil,216);
 assert.deepEqual(first.segments.filter(c=>c.end<=first.completeUntil).map(c=>c.text),['before','cross','first']);
 const second=await transcript(cache,windowAt(150),audio,(start,warnings,window)=>{
  assert.equal(start,66);
  window(168*16000);
  return [cue(22,25,'finished')];
 });
 assert.deepEqual(second.segments,[cue(0,1,'cross'),cue(23,24,'first'),cue(88,91,'finished')]);
 assert.deepEqual(second.warnings,['review']);
 assert.equal(second.reused,66);
 const repeat=await transcript(cache,windowAt(150),audio,assert.fail);
 assert.deepEqual(repeat.segments,second.segments);
 assert.equal(repeat.completeUntil,234);
 assert.equal(repeat.reused,240);
 const next=await transcript(cache,windowAt(300),audio,start=>{assert.equal(start,84);return []});
 assert.deepEqual(next.segments,[]);
});
test('bounded cache evicts least recent windows and does not store oversized items',()=>{
 const cache=store(310);
 cache.put('a',{x:1});cache.put('b',{x:2});cache.get('a');cache.put('c',{x:3});
 assert.equal(cache.get('b'),undefined);
 cache.put('d',{frames:Buffer.alloc(400)});
 assert.equal(cache.get('d'),undefined);
 assert.equal(cache.get('a').x,1);
});
test('a replaced source and a different language do not reuse speech, live stays isolated',async()=>{
 const dir=await fs.mkdtemp(path.join(require('node:os').tmpdir(),'clipverse-window-'));
 const file=path.join(dir,'sample');
 const source={id:'fixture',file,media:{duration:600}};
 const config={stride:150,span:240,faces:false,language:'en'};
 const read=async opts=>(await open(source,opts)).speech(0,new Float32Array(2),()=>[]);
 try{
  await fs.writeFile(file,'a');
  assert.equal((await read(config)).reused,0);
  assert.ok((await read(config)).reused>0);
  assert.equal((await read({...config,language:'auto'})).reused,0);
  await fs.writeFile(file,'changed');
  assert.equal((await read(config)).reused,0);
  assert.equal(await open({...source,liveWindow:{}},config),undefined);
 }finally{await fs.rm(file,{force:true});await fs.rmdir(dir)}
});
test('FFmpeg gray frames match across a seek on a generated fixture',async t=>{
 const media=require('../lib/media');
 try{await fs.access(media.ffmpeg)}catch{return t.skip('Local FFmpeg is unavailable')}
 const dir=await fs.mkdtemp(path.join(require('node:os').tmpdir(),'clipverse-window-'));
 const file=path.join(dir,'sample.mp4');
 try{
  await media.run(['-f','lavfi','-i','testsrc2=size=128x72:rate=12:duration=14','-threads','1',file],undefined,undefined,undefined,undefined,true);
  const decode=async(start,length)=>{
   const {data}=await media.run(['-ss',String(start),'-threads','1','-i',file,'-t',String(length),'-vf','fps=1,scale=64:36','-pix_fmt','gray','-an','-f','rawvideo','pipe:1']);
   return {frames:data,samples:[]};
  };
  const args={key:'fixture',stride:5,length:9,faces:false};
  const cache=store();
  await visual(cache,{...args,offset:0},decode);
  const next=await visual(cache,{...args,offset:5},decode);
  assert.equal(next.reused,3);
  assert.ok(next.frames.equals((await decode(5,9)).frames));
 }finally{await fs.rm(file,{force:true});await fs.rmdir(dir)}
});
test('real speech windowing hands off on a quiet cut, preserving absolute timestamps through a retry',async()=>{
 const {decodeSpeech}=require('../lib/speech');
 const cache=store(),audio=new Float32Array(53*16000);
 for(let i=0;i<audio.length;i++)audio[i]=.15*Math.sin(i*.07)*Math.cos(i*.003);
 audio.fill(0,23*16000,23.2*16000);
 let calls=0;
 const run=offset=>transcript(cache,{key:'speech',stride:12,offset},audio,(samples,warnings,onWindow)=>
  decodeSpeech(samples,'en',{onWindow,decode:async(part,language,retry)=>{
   calls++;
   return {confidence:retry?1:.6,segments:[{text:'fixture',start:0,end:1,words:[{text:'fixture',start:0,end:1}]}]};
  }}));
 const first=await run(0),next=await run(12);
 assert.ok(first.completeUntil>47&&first.completeUntil<48);
 assert.equal(next.reused,first.completeUntil-12);
 assert.equal(next.segments[0].start+12,first.segments[1].start);
 assert.equal(next.segments[1].words[0].start+12,first.completeUntil);
 assert.equal(calls,8);
});

test('Short uploads keep raw evidence across repeats and an initial ASR capability change, never editor choices',async()=>{
 const dir=await fs.mkdtemp(path.join(require('node:os').tmpdir(),'clipverse-short-cache-'));
 const file=path.join(dir,'source');
 const source={id:'test-short',file,media:{duration:6,width:1080,height:1920}};
 let mode=true,reads=0,transcripts=0;
 const opts={stride:150,span:240,faces:true,language:'en',threads:1,wordTiming:()=>mode,voiceRepair:true};
 const block=async({options=opts,upload=source}={})=>{
  const cache=await open(upload,options);
  const a=await cache.visual(0,6,()=>{
   reads++;
   return {frames:Buffer.alloc(64*36*6),samples:Array.from({length:6},()=>({faces:[]}))};
  });
  const b=await cache.speech(0,new Float32Array(96000),()=>{
   transcripts++;mode=false;
   return [{start:.8,end:1.6,text:'Hello everyone.',timing:'estimated',words:[{text:'Hello',start:.8,end:1.2}]}];
  });
  return {a,b};
 };
 try{
  await fs.writeFile(file,'test');
  const first=await block();
  first.a.frames[0]=255;first.a.samples[0].faces.push({x:4});
  first.b.segments[0].words[0].text='Test';
  const warm=await block();
  assert.equal(warm.a.frames[0],0);
  assert.deepEqual(warm.a.samples[0].faces,[]);
  assert.equal(warm.b.segments[0].words[0].text,'Hello');
  assert.equal(warm.a.reused,6);assert.equal(warm.b.reused,6);
  assert.equal(reads,1);assert.equal(transcripts,1);
  assert.equal((await block({options:{...opts,voiceRepair:false}})).b.reused,0);
  assert.equal((await block({options:{...opts,language:'nl'}})).b.reused,0);
  assert.equal(await open({...source,temporary:true},opts),undefined);
  await fs.writeFile(file,'different');
  const cold=await block();
  assert.equal(cold.a.reused,0);assert.equal(cold.b.reused,0);
 }finally{await fs.rm(file,{force:true});await fs.rmdir(dir)}
});
