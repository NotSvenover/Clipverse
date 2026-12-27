'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const {open,store,visual}=require('../lib/window-cache');

async function fixture(t,duration){
 const root=path.join(__dirname,'..','test-output');
 await fs.mkdir(root,{recursive:true});
 const dir=await fs.mkdtemp(path.join(root,'grid-'));
 const file=path.join(dir,'source'),faceModel=path.join(dir,'detector');
 t.after(async()=>{
  await fs.rm(file,{force:true});
  await fs.rm(faceModel,{force:true});
  await fs.rmdir(dir);
 });
 await fs.writeFile(file,'video');
 await fs.writeFile(faceModel,'model');
 const source={id:'fixture',file,media:{duration,width:320,height:180}};
 const options={stride:150,span:240,threads:1,faces:true,faceModel,language:'en',wordTiming:'revision1'};
 return {source,options,cache:changes=>open(source,{...options,...changes})};
}
function read(start,length){
 const samples=Array.from({length:Math.round(length)},(_,i)=>({
  faces:[{x:(start+i)/1000,...(i?{lipMotion:1,mouthChange:2}:{})}],
  motion:Array(16).fill(i?1:0),inset:null
 }));
 const frames=Buffer.concat(samples.map((_,i)=>Buffer.alloc(64*36,(start+i)%251)));
 return {frames,samples};
}

test('changing clip duration reuses a complete 1 Hz grid, preserving motion and fractional EOF',async t=>{
 const {cache,source}=await fixture(t,766.42);
 for(const [span,requested] of [[240,770.42],[267,0],[384,0],[240,0]]){
  let seconds=0;
  for(let offset=0;;offset+=150){
   const length=Math.min(span,source.media.duration-offset);
   const block=await (await cache({span})).visual(offset,length,(at,n)=>{
    seconds+=n;
    return read(at,n);
   });
   const expected=read(offset,length);
   assert.ok(block.frames.equals(expected.frames));
   assert.deepEqual(block.samples,expected.samples);
   block.frames.fill(0);
   block.samples[0].faces[0].x=-1;
   if(offset+length>=source.media.duration)break;
  }
  assert.equal(seconds.toFixed(2),requested.toFixed(2));
 }
});

test('a shorter span takes a prefix without evicting the longer read, including without face inference',async t=>{
 const {cache}=await fixture(t,410);
 for(const faces of [false,true]){
  const first=await (await cache({span:384,faces})).visual(0,384,(start,n)=>{
   const result=read(start,n);
   return faces?result:{frames:result.frames,samples:[]};
  });
  const short=await (await cache({faces})).visual(0,240,assert.fail);
  assert.equal(short.reused,240);
  assert.deepEqual(short.samples,first.samples.slice(0,240));
  assert.ok(short.frames.equals(read(0,240).frames));
  short.frames.fill(0);
  assert.ok((await (await cache({span:384,faces})).visual(0,384,assert.fail)).frames.equals(first.frames));
 }
});

test('missing overlap, changed pixels, inconsistent faces or incomplete samples force a fresh decode',async()=>{
 for(const mismatch of ['gap','pixel','face','motion','partial','missing','fractional']){
  const cache=store(),key='source';
  const before=read(0,9),after=read(5,9);
  cache.put(key+':0',{...before,length:9});
  if(mismatch==='pixel')after.frames[64*36*2]++;
  if(mismatch==='face')after.samples[0].faces[0].x=.9;
  if(mismatch==='motion')after.samples[1].motion[0]++;
  if(mismatch==='partial')after.samples.pop();
  if(mismatch==='missing')after.samples[0].faces=[null];
  if(mismatch!=='gap')cache.put(key+':5',{...after,length:9});
  const req={key,stride:5,offset:0,length:mismatch==='fractional'?11.42:13,faces:true};
  const calls=[];
  const result=await visual(cache,req,(start,length)=>{calls.push([start,length]);return read(start,length)});
  assert.deepEqual(calls,[[0,req.length]],mismatch);
  assert.equal(result.reused,0);
  assert.deepEqual(result.samples,read(0,req.length).samples);
 }
});

test('model, source, thread settings, cancellation and removal invalidate or bypass reuse',async t=>{
 const {cache,source,options}=await fixture(t,39);
 const check=async(changes,signal)=>(await (await cache(changes)).visual(0,39,read,signal)).reused;
 assert.equal(await check(),0);
 assert.equal(await check({span:384}),39);
 assert.equal(await check({threads:2}),0);
 source.media.streams={version:2,video:0,audio:1};
 assert.equal(await check(),0);
 source.media.streams.video=2;
 assert.equal(await check(),0);
 await assert.rejects(check({},AbortSignal.abort()),{name:'AbortError'});
 await fs.writeFile(options.faceModel,'new detector');
 assert.equal(await check(),0);
 await fs.unlink(source.file);
 await assert.rejects(cache(),{code:'ENOENT'});
 await fs.writeFile(source.file,'other');
 assert.equal(await check(),0);
 await fs.unlink(options.faceModel);
 assert.equal(await cache(),undefined);
 assert.equal(await open({...source,temporary:true},options),undefined);
 assert.equal(await open({...source,liveWindow:{}},options),undefined);
});

test('identical short speech windows ignore the target length but retain language, model and repair mode',async t=>{
 const {cache,source}=await fixture(t,8.5);
 const audio=new Float32Array(8.5*16000);
 const readSpeech=async changes=>(await cache(changes)).speech(0,audio,()=>[
  {text:'test',start:.3,end:.7,words:[{text:'test',start:.3,end:.7}]}
 ]);
 const first=await readSpeech();
 first.segments[0].words[0].text='edited';
 const next=await readSpeech({span:384});
 assert.equal(next.reused,8.5);
 assert.equal(next.segments[0].words[0].text,'test');
 for(const change of [{wordTiming:'revision2'},{language:'auto'},{voiceRepair:true}]){
  assert.equal((await readSpeech(change)).reused,0);
 }
 source.media.duration=500;
 assert.equal((await readSpeech()).reused,0);
 assert.equal((await readSpeech({span:384})).reused,0);
});
