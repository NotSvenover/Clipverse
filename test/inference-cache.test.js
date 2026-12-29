'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises'),path=require('node:path');
const {wordEvidence,framingEvidence,faceEvidence}=require('../lib/window-cache');
const audio=()=>new Float32Array(1600);
const scores=()=>new Float32Array(128);

test('raw boxes reuse only identical pixel views, resolution and model session',async()=>{
 let n=0;
 const input=Buffer.alloc(24,7),frame=input.subarray(6,18);
 const read=faceEvidence(),infer=async()=>[{x:-0,mouthRatio:undefined,score:++n}];
 const first=await read(frame,2,2,infer);
 first[0].mouth=[42];
 first[0].lipMotion=9;
 input[0]++;
 const again=await read(Buffer.from(frame),2,2,infer);
 assert.deepEqual(again,[{x:-0,mouthRatio:undefined,score:1}]);
 again.length=0;
 assert.equal((await read(frame,2,2,infer)).length,1);
 assert.equal((await read(frame,1,4,infer))[0].score,2);
 frame[0]++;
 assert.equal((await read(frame,2,2,infer))[0].score,3);
 assert.equal((await faceEvidence()(frame,2,2,infer))[0].score,4);
});

test('cancelled and failed detections do not persist, empty frames are reusable within budget',async()=>{
 const cancel=new AbortController(),frame=Buffer.alloc(12),read=faceEvidence();
 const run=(infer,signal)=>read(frame,2,2,infer,signal);
 await assert.rejects(run(async()=>{throw Error('offline')}),/offline/);
 await assert.rejects(run(async()=>{cancel.abort();return []},cancel.signal),{name:'AbortError'});
 let count=0;
 const none=async()=>{count++;return []};
 await run(none);
 assert.deepEqual(await run(none),[]);
 await assert.rejects(run(none,cancel.signal),{name:'AbortError'});
 assert.equal(count,1);
 const small=faceEvidence(1);
 await small(frame,2,2,none);
 await small(frame,2,2,none);
 assert.equal(count,3);
});

test('reuse the exact normalised PCM view, never caller mutations or another model',async()=>{
 let runs=0;
 const infer=async()=>scores().fill(++runs);
 const evaluate=wordEvidence(infer);
 const full=new Float32Array(1602);
 full[0]=1;
 const a=await evaluate(full.subarray(1,1601));
 a[0]=99;
 const b=await evaluate(audio());
 assert.equal(b[0],1);
 b[0]=88;
 assert.equal((await evaluate(audio()))[0],1);
 assert.equal((await evaluate(full.subarray(0,1600)))[0],2);
 assert.equal((await wordEvidence(infer)(audio()))[0],3);
 assert.equal(runs,3);
});

test('missing, corrupt and oversized word evidence is never reused',async()=>{
 for(const bad of [()=>new Float32Array(32),()=>scores().fill(NaN),()=>scores().fill(Infinity)]){
  let n=0;
  const evaluate=wordEvidence(async()=>++n===1?bad():scores());
  await evaluate(audio());
  await evaluate(audio());
  await evaluate(audio());
  assert.equal(n,2);
 }
 let n=0;
 const evaluate=wordEvidence(async()=>{n++;return scores()},128);
 await evaluate(audio());
 await evaluate(audio());
 assert.equal(n,2);
});

test('an aborted or failed measurement cannot poison a later retry or override a cancelled hit',async()=>{
 const cancel=new AbortController();
 let n=0;
 const evaluate=wordEvidence(async()=>{
  if(++n===1)throw Error('offline');
  if(n===2)cancel.abort();
  return scores();
 });
 await assert.rejects(evaluate(audio()),/offline/);
 await assert.rejects(evaluate(audio(),cancel.signal),{name:'AbortError'});
 await evaluate(audio());
 await assert.rejects(evaluate(audio(),cancel.signal),{name:'AbortError'});
 assert.equal(n,3);
});

const opts={start:.5,end:1,width:384,height:224,fps:4};
const grid=()=>Array.from({length:2},()=>({faces:[{x:-0,y:.3,w:.1,h:.2,score:.7}],motion:Array(16).fill(.1),inset:undefined}));
test('motion evidence survives another layout without inheriting speech flags, framing or project edits',async()=>{
 const read=framingEvidence(),first=await read(__filename,opts);
 const original=grid();
 await first.save(original);
 original[0].faces[0].x=.55;
 const {samples}=await read(__filename,opts);
 assert.deepStrictEqual(samples,grid());
 samples[0].speech=true;
 assert.deepStrictEqual((await read(__filename,opts)).samples,grid());
 for(const change of [{start:.51},{end:1.04},{width:768},{height:448}]){
  assert.ok((await read(__filename,{...opts,...change})).save);
 }
 assert.equal(await read(__filename,{...opts,fps:1}),undefined);
 assert.ok((await framingEvidence()(__filename,opts)).save);
 await assert.rejects(read(__filename,opts,AbortSignal.abort()),{name:'AbortError'});
});

test('skip missing, replaced, short, malformed or cancelled framing grids',async t=>{
 const read=framingEvidence();
 const directory=await fs.mkdtemp(path.join(require('node:os').tmpdir(),'clipverse-evidence-'));
 const file=path.join(directory,'fixture.bin');
 t.after(async()=>{await fs.rm(file,{force:true});await fs.rmdir(directory)});
 assert.equal(await read(file,opts),undefined);
 await fs.writeFile(file,'old');
 const pending=await read(file,opts);
 await fs.appendFile(file,'new');
 await pending.save(grid());
 const replaced=await read(file,opts);
 await replaced.save(grid().slice(1));
 await replaced.save([{},{}]);
 const invalid=grid();
 invalid[0].faces[0].score=NaN;
 await replaced.save(invalid);
 const cancel=new AbortController(),interrupted=await read(file,opts,cancel.signal);
 cancel.abort();
 await assert.rejects(interrupted.save(grid()),{name:'AbortError'});
 const retry=await read(file,opts);
 await retry.save(grid());
 assert.deepStrictEqual((await read(file,opts)).samples,grid());
 await fs.appendFile(file,'x');
 assert.ok((await read(file,opts)).save);
});

test('native vertical streamer presets do not request an unused face pass',async t=>{
 const studio=require('../lib/short-video');
 const faces=require('../lib/faces');
 const trace=t.mock.method(faces,'track',async()=>[]);
 for(const preset of ['gaming','viral-streamer','context']){
  const clip={layout:'viral',preset};
  assert.deepStrictEqual(await studio.framingFor('src',{width:720,height:1280},clip),{layout:'fit',warnings:[]});
  await assert.rejects(studio.framingFor('src',{width:720,height:1280},clip,AbortSignal.abort()),{name:'AbortError'});
 }
 assert.equal(trace.mock.callCount(),0);
 await studio.framingFor('src',{width:1280,height:720},{layout:'viral',preset:'viral-streamer'});
 assert.equal(trace.mock.callCount(),1);
});
