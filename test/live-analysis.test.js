'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {rollingSpeech,rollingVisuals,lane}=require('../lib/live-analysis');
const {decodeSpeech}=require('../lib/speech');
const samples=n=>new Float32Array(16000*n);
test('live windows reuse only matching context and shift word clocks exactly once',async()=>{
 const session=rollingSpeech(),base={monitorId:'kai',captureId:'a',start:0,end:80};
 const original=[{start:45,end:48,words:[{start:46,end:47}]},{start:78,end:80}];
 const first=await session.read(base,samples(80),()=>original);
 first[0].words[0].start=0;
 const next={...base,start:40,end:120};
 await session.read({...next,catchUp:true},samples(80),audio=>{assert.equal(audio.length,80*16000);return []});
 const result=await session.read(next,samples(80),audio=>{
  assert.equal(audio.length,44*16000);
  return [{start:2,end:6}];
 });
 assert.deepEqual(result,[{start:5,end:8,words:[{start:6,end:7}]},{start:38,end:42}]);
 assert.equal(original[0].words[0].start,46);
 const full=audio=>{assert.equal(audio.length,80*16000);return []};
 await session.read({...next,monitorId:'joe'},samples(80),full);
 await session.read({...next,captureId:'b'},samples(80),full);
 await session.read({...next,captureId:'b',start:150,end:230},samples(80),full);
 session.forget('kai');
 await session.read({...next,captureId:'b',start:190,end:270},samples(80),full);
});
test('rolling frames preserve timestamps and never cross channel boundaries',async()=>{
 const v=rollingVisuals(),w={monitorId:'kai',captureId:'live',start:0,end:80};
 const decode=base=>(offset,length)=>{
  const samples=Array.from({length},(_,i)=>base+offset+i);
  return {samples,frames:Buffer.concat(samples.map(value=>Buffer.alloc(2304,value)))};
 };
 await v.read(w,80,decode(0));
 const next={...w,start:40,end:120};
 await v.read({...next,catchUp:true},80,(s,n)=>{assert.equal(s,0);return decode(0)(s,n)});
 const result=await v.read(next,80,(s,n)=>{assert.equal(s,39);return decode(40)(s,n)});
 assert.deepEqual(result,decode(40)(0,80));
 await v.read({...next,monitorId:'ron'},80,(s,n)=>{assert.equal(s,0);return decode(0)(s,n)});
});
test('a failed live scan and a pending export do not block later channels',async()=>{
 const run=lane(),events=[];
 await assert.rejects(run(()=>{throw Error('offline')}));
 const render=Promise.withResolvers();
 const a=run(async release=>{events.push('a');release();await render.promise;events.push('render')});
 assert.equal(run.busy(),true);
 await run(()=>{assert.equal(run.busy(),true);events.push('b')});
 assert.equal(run.busy(),false);
 render.resolve();await a;
 const later=run(()=>assert.equal(run.busy(),true));await later;
 assert.equal(run.busy(),false);
 assert.deepEqual(events,['a','b','render']);
});
test('low confidence retries remain enabled outside the live scan',async()=>{
 const data=samples(3).map((_,i)=>Math.sin(i*.07)*(.15+.1*Math.sin(i*.001)));
 const calls=[];
 const decode=async(a,l,retry)=>{calls.push(retry);return {segments:[],confidence:.2}};
 await decodeSpeech(data,'en',{decode,retryLowConfidence:false});
 await decodeSpeech(data,'en',{decode});
 assert.deepEqual(calls,[false,false,true]);
});
