'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {setImmediate:next}=require('node:timers/promises');
const {sharedWork,requestKey}=require('../lib/source-acquisition');
const {recognize,videoKey}=require('../lib/ingest');

test('aliases share a source and matching intent, separate platform edits keep their own analysis',()=>{
 const key=(url,options,extra={})=>requestKey(recognize(url),extra,options,extra.signals,videoKey);
 const a='https://youtu.be/abcdefghijk',b='https://youtube.com/shorts/abcdefghijk';
 assert.equal(key(a),key(b));
 assert.equal(key('https://www.tiktok.com/@a/video/100000000000'),key('https://www.tiktok.com/@b/video/100000000000'));
 assert.notEqual(key(a,{platform:'tiktok'}),key(a,{platform:'youtube'}));
 assert.notEqual(key(a),key(a,undefined,{authorized:true}));
 assert.notEqual(key(a),key(a,undefined,{prepareOnly:true}));
 assert.equal(key(a,{range:'auto'},{prepareOnly:true}),key(b,{range:'story'},{prepareOnly:true}));
 assert.notEqual(key(a),key(a,undefined,{signals:[1]}));
});
test('leaving the first tab cannot stop an independent consumer of a running transfer',async()=>{
 const pool=sharedWork(),first=new AbortController(),second=new AbortController();
 const record=[],done=Promise.withResolvers();
 let runs=0,controller;
 const make=async(signal,notify)=>{runs++;controller=signal;notify(7);await done.promise;notify(9);return 'complete'};
 const a=pool.join('k',first.signal,make,m=>record.push('a'+m));
 await next();
 const b=pool.join('k',second.signal,make,m=>record.push('b'+m));
 first.abort();
 await assert.rejects(a,{name:'AbortError'});
 assert.equal(controller.aborted,false);
 done.resolve();
 assert.equal(await b,'complete');
 assert.equal(runs,1);assert.equal(pool.size(),0);
 assert.deepEqual(record,['a7','b7','b9']);
});
test('last cancellation aborts pending I/O, immediate retry keeps its own identity',async()=>{
 const pool=sharedWork(),request=new AbortController();
 let count=0;
 const a=pool.join('same',request.signal,signal=>new Promise((resolve,reject)=>{
  signal.addEventListener('abort',()=>{count++;reject(signal.reason)},{once:true});
 }));
 await next();request.abort();
 const retry=Promise.withResolvers();
 const b=pool.join('same',null,()=>retry.promise);
 await assert.rejects(a,{name:'AbortError'});
 await next();assert.equal(count,1);assert.equal(pool.size(),1);
 retry.resolve(12);assert.equal(await b,12);await pool.drain();assert.equal(pool.size(),0);
});
test('cancel before dispatch avoids transfer, uncaught provider error permits retry',async()=>{
 const pool=sharedWork(),controller=new AbortController();
 let calls=0;
 const task=pool.join(1,controller.signal,()=>calls++);
 controller.abort();
 await assert.rejects(task,{name:'AbortError'});
 await pool.drain();assert.equal(calls,0);
 const issue=Error('No longer available');
 const run=()=>{calls++;throw issue};
 const attempts=[pool.join(2,null,run),pool.join(2,null,run)];
 for(const p of attempts)await assert.rejects(p,issue);
 assert.equal(calls,1);
 assert.equal(await pool.join(2,null,()=>4),4);
 assert.equal(pool.size(),0);
});
