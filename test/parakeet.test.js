'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const {setTimeout:pause}=require('node:timers/promises');
const {tokensFor,pool,enabled,fallbackNote}=require('../lib/parakeet');
const {present,verified,install}=require('../lib/parakeet-model');
const {transcript}=require('../lib/duration-transcript');
const {decodeSpeech}=require('../lib/speech');
const windows=require('../lib/window-cache');

test('encoder capacity follows the CPU budget and drops to one during gaming, live or eco mode',()=>{
 const {encoderThreads}=require('../lib/parakeet');
 const settings={mode:'balanced',cpuThreads:4};
 assert.equal(encoderThreads(settings,false,12),3);
 assert.equal(encoderThreads({...settings,cpuThreads:2},false,32),2);
 assert.equal(encoderThreads(settings,false,4),1);
 assert.equal(encoderThreads(settings,true,12),1);
 assert.equal(encoderThreads({...settings,gamingMode:true},false,12),1);
 assert.equal(encoderThreads({...settings,mode:'eco'},false,12),1);
 assert.equal(encoderThreads({},false,12),1);
});
test('mode changes wait for the in-flight window, close once and respect free memory',async()=>{
 let budget=3,free=6,order=[];
 const started=Promise.withResolvers(),finish=Promise.withResolvers();
 const engine=pool({free:()=>free*1024**3,threads:()=>budget,open:async(signal,n)=>{
  order.push('open'+n);
  return {run:async x=>{if(x==='first'){started.resolve();await finish.promise}order.push(x);return x},close:async()=>order.push('close'+n)};
 }});
 const first=engine.decode('first');
 await started.promise;
 budget=1;
 const second=engine.decode('second');
 finish.resolve();
 assert.deepEqual(await Promise.all([first,second]),['first','second']);
 await engine.decode('third');
 free=2;
 budget=3;
 assert.equal(await engine.decode('low'),undefined);
 assert.deepEqual(order,['open3','first','close3','open1','second','third','close1']);
 await engine.close();
});

const input=Float32Array.from({length:16000},(_,i)=>i%6700<4350?.06*Math.sin((i%900)*i/16000):0);
function mock(frames,predict){
 class Tensor { constructor(type,data,dims){Object.assign(this,{type,data,dims})} }
 const vary=Float32Array.from({length:1024*frames},(_,i)=>i%frames);
 const state={Tensor,vocab:['▁OK','▁then','<blk>'],
  mel:{run:async args=>{
   assert.deepEqual(args.waveforms.dims,[1,input.length]);
   assert.equal(args.waveforms_lens.data[0],16000n);
   return {features:'features',features_lens:'length'};
  }},
  encoder:{run:async args=>{
   assert.equal(args.audio_signal,'features');
   assert.equal(args.length,'length');
   return {outputs:new Tensor('float32',vary,[1,1024,frames]),encoded_lengths:{data:[frames]}};
  }},
  decoder:{run:async args=>{
   const [id,duration]=predict(args.encoder_outputs.data[0],args.targets.data[0],args.input_states_1.data[0]);
   const logits=new Float32Array(8).fill(-7);
   logits[id]=3;logits[duration+3]=7;
   return {outputs:{data:logits},output_states_1:{data:[args.input_states_1.data[0]+1]},output_states_2:{}};
  }}};
 return state;
}
test('token durations skip frames, a blank never advances the predictor and a new window resets it',async()=>{
 const seen=[];
 const model=mock(6,(i,word,state)=>{
  seen.push([i,word,state]);
  return i===0?[0,2]:i===2?[2,0]:[1,3];
 });
 const first=await tokensFor(input,model);
 assert.deepEqual(seen,[[0,2,0],[2,0,1],[3,0,1]]);
 assert.ok(first.every(w=>w.p>.99&&w.p<1));
 assert.deepEqual(first.map(w=>[w.sub,w.step,w.length]),[['▁OK',0,2],['▁then',3,3]]);
 assert.deepEqual(await tokensFor(input,model),first);
});
test('only identical PCM in this encoder session reuses fresh, relative tokens',async()=>{
 const {inferenceCache}=require('../lib/window-cache');
 let runs=0;
 const model=mock(1,()=>{runs++;return [1,1]});
 model.cache=inferenceCache(4096);
 const buffer=new Float32Array(input.length+2),window=buffer.subarray(1,-1);
 window.set(input);
 const result=await tokensFor(window,model);
 result[0].step=42;
 buffer[0]=1;
 assert.equal((await tokensFor(input,model))[0].step,0);
 await assert.rejects(tokensFor(input,model,AbortSignal.abort()),{name:'AbortError'});
 await assert.rejects(tokensFor(Buffer.from(input.buffer),model),/spraakvenster/);
 assert.equal(runs,1);
 window[123]+=.001;
 await tokensFor(window,model);
 await tokensFor(input,{...model,cache:inferenceCache(4096)});
 assert.equal(runs,3);
});
test('a zero-duration loop advances after ten emissions, including a partial final step',async()=>{
 const tokens=await tokensFor(input,mock(2,()=>[1,0]));
 assert.equal(tokens.length,20);
 assert.equal(tokens[9].step,0);
 assert.equal(tokens[10].step,1);
});
test('invalid input, impossible encoder/decoder shapes, NaN and a cancelled decoder fail closed',async()=>{
 const m=mock(1,()=>[1,1]);
 await assert.rejects(tokensFor(new Float32Array(384001),m),/spraakvenster/);
 await assert.rejects(tokensFor([],m),/spraakvenster/);
 await assert.rejects(tokensFor(input,mock(303,()=>[1,1])),/spraakvenster/);
 m.decoder.run=async()=>({outputs:{data:Float32Array.of(0)}});
 await assert.rejects(tokensFor(input,m),/duurklassen/);
 m.decoder.run=async()=>({outputs:{data:Float32Array.of(1,NaN,0,0,0,0,0,0)}});
 await assert.rejects(tokensFor(input,m),/spraakscore/);
 const ctrl=new AbortController();
 const stop=mock(2,()=>{ctrl.abort();return [1,1]});
 await assert.rejects(tokensFor(input,stop,ctrl.signal),{name:'AbortError'});
});
test('a low-memory or cancelled request never starts the engine, queued work is isolated and serial',async()=>{
 let bytes=100,opens=0,released=0;
 const order=[],gate=Promise.withResolvers(),began=Promise.withResolvers();
 const p=pool({free:()=>bytes,open:async()=>{
  opens++;
  return {run:async key=>{order.push(key);if(key===1){began.resolve();await gate.promise}return key},close:async()=>released++};
 }});
 assert.equal(await p.decode(0),undefined);
 assert.equal(opens,0);
 bytes=5*1024**3;
 const active=new AbortController(),queued=new AbortController();
 const a=assert.rejects(p.decode(1,active.signal),{name:'AbortError'});
 await began.promise;
 const b=assert.rejects(p.decode(2,queued.signal),{name:'AbortError'});
 const c=p.decode(3);
 queued.abort();active.abort();
 assert.deepEqual(order,[1]);
 gate.resolve();
 await Promise.all([a,b]);
 assert.equal(await c,3);
 assert.deepEqual(order,[1,3]);
 assert.equal(opens,1);
 await p.close();await p.close();
 assert.equal(released,1);
});
test('failure backs off for a minute and recovers, idle models release memory',async()=>{
 let clock=8000,opens=0,closes=0;
 const p=pool({free:()=>5*1024**3,now:()=>clock,idle:10,open:async()=>{
  opens++;
  return {run:async n=>{if(n===1)throw Error('offline');return n},close:async()=>closes++};
 }});
 assert.equal(await p.decode(1),undefined);
 clock+=59999;
 assert.equal(await p.decode(2),undefined);
 assert.deepEqual([opens,closes],[1,1]);
 clock++;
 assert.equal(await p.decode(3),3);
 await pause(40);
 assert.deepEqual([opens,closes],[2,2]);
 await p.close();
});
test('activation is offline and opt-out, tests opt in explicitly, missing and corrupt assets never run',async t=>{
 assert.equal(enabled({},()=>true),true);
 assert.equal(enabled({CLIPVERSE_PARAKEET:'0'},()=>true),false);
 assert.equal(enabled({CLIPVERSE_TEST_RUN:'a'},()=>true),false);
 assert.equal(enabled({CLIPVERSE_TEST_RUN:'a',CLIPVERSE_PARAKEET:'1'},()=>true),true);
 assert.equal(enabled({CLIPVERSE_PARAKEET:'1'},()=>false),false);
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'cv-model-test-'));
 const file=path.join(dir,'config.json');
 t.after(async()=>{await fs.unlink(file);await fs.rmdir(dir)});
 await fs.writeFile(file,Buffer.alloc(221));
 assert.equal(present(dir),false);
 await assert.rejects(verified(dir,'../config.json'),/Onbekend/);
 await assert.rejects(verified(dir,'config.json'),/afgekeurd/);
 await assert.rejects(verified(dir,'config.json',AbortSignal.abort()),{name:'AbortError'});
 await assert.rejects(install(dir,path.join(dir,'unused')),/vijf/);
 assert.deepEqual(await fs.readdir(dir),['config.json']);
});
test('a temporary fallback cannot poison the native speech cache',async()=>{
 let calls=0;
 const cache=windows.store(),job={key:'asr',offset:0,stride:75};
 const run=()=>windows.transcript(cache,job,input,async(_,warnings)=>{
  if(++calls===1)warnings.push(fallbackNote);
  return [{text:'try'+calls,start:0,end:1}];
 });
 assert.equal((await run()).segments[0].text,'try1');
 assert.equal((await run()).segments[0].text,'try2');
 assert.equal((await run()).segments[0].text,'try2');
 assert.equal(calls,2);
});
test('spelling alone still prompts review but does not displace supported speech with a second decode',async()=>{
 const make=(scores)=>transcript(scores.map((p,i)=>({sub:'▁word'+i,step:i+1,length:1,p})),input);
 const partial=make([.3,.9,.9]);
 assert.equal(partial.needsRetry,false);
 assert.equal(partial.segments[0].words[0].checkText,true);
 const reviews=[];
 let calls=0;
 const run=primary=>decodeSpeech(input,'en',{decode:async(_,__,retry)=>{calls++;return retry?{confidence:.9,segments:[]}:primary},onReview:s=>reviews.push(s)});
 assert.equal((await run(partial))[0].timing,'duration');
 assert.equal(calls,1);
 assert.equal(reviews.length,1);
 await run(make([.3,.4,.9]));
 assert.equal(calls,3);
 await run({segments:[],confidence:.2});
 assert.equal(calls,5);
});
