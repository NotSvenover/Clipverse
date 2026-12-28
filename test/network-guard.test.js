'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const {createBudget}=require('../lib/network-budget');
const {speechSession}=require('../lib/live-analysis');

test('live ASR changes the session only between scans and restores the selected limit',async()=>{
 const events=[],entered=Promise.withResolvers(),finish=Promise.withResolvers();
 const use=speechSession(async(size,n)=>{
  events.push('load '+size+' '+n);
  return {n,async dispose(){events.push('dispose '+n)}};
 });
 const decode=model=>model.n;
 const first=use(4,null,async model=>{entered.resolve();await finish.promise;return model.n});
 await entered.promise;
 const queued=[4,2,1,4].map(n=>use(n,null,decode));
 await Promise.resolve();
 assert.deepEqual(events,['load tiny 3']);
 finish.resolve();
 assert.deepEqual(await Promise.all([first,...queued]),[3,3,2,1,3]);
 assert.deepEqual(events,['load tiny 3','dispose 3','load tiny 2','dispose 2','load tiny 1','dispose 1','load tiny 3']);
});

test('live ASR falls back with the same limit and can recover from load errors or cancellation',async()=>{
 const calls=[];
 const use=speechSession(async(size,n)=>{
  calls.push([size,n]);
  if(n===1||size==='tiny')throw Error('missing');
  return {n,dispose:async()=>{}};
 });
 const decode=model=>model.n;
 await assert.rejects(use(1,null,decode),/missing/);
 assert.equal(await use(2,null,decode),2);
 await assert.rejects(use(3,AbortSignal.abort(),decode),{name:'AbortError'});
 assert.equal(await use(2,null,decode),2);
 assert.deepEqual(calls,[['tiny',1],['small',1],['tiny',2],['small',2]]);
});

// Load the two real readers with private fakes. Never consult a credential
// store, hit a provider, touch a media file or patch the shared server budget.
function fixture(reply){
 let now=0,calls=0;
 const timers=new Set();
 function tick(ms){
  now+=ms;
  for(const entry of timers)if(entry.at<=now){timers.delete(entry);entry.fn()}
 }
 const sleep=async(ms,_,{signal})=>{signal?.throwIfAborted();tick(ms)};
 const budget=createBudget({now:()=>now,sleep});
 budget.configure(()=>({networkMbps:25,channels:5,gamingMode:true}));
 const capture=budget.startCapture({tbr:4000});
 const dependencies={
  './archive-file':require('../lib/archive-file'),
  './archive':require('../lib/archive'),'./resources':{network:budget,retryDelay:()=>10},
  './ingest':{},'./media':{},'./twitch-access':{access:()=>({get:async()=>({clientId:'fixture',token:'fixture'})})},
  'node:timers/promises':{setTimeout:sleep},'node:fs':{},'node:path':{},'node:crypto':{}
 };
 function load(name){
  const file=require.resolve('../lib/'+name),module={exports:{}};
  vm.runInNewContext(fs.readFileSync(file,'utf8'),{
   module,require:id=>{assert.ok(Object.hasOwn(dependencies,id));return dependencies[id]},
   fetch:(link,options)=>reply(++calls,link,options),performance:{now:()=>now},
   setTimeout(fn,ms){const entry={fn,at:now+ms};timers.add(entry);return entry},
   clearTimeout:entry=>timers.delete(entry),AbortController,AbortSignal,DOMException,URL,URLSearchParams,Buffer,TextDecoder
  },{filename:file});
  return module.exports;
 }
 const discovery=dependencies['./archive-discovery']=load('archive-discovery');
 const media=load('archive-media'),controller=new AbortController();
 const vod={id:'111111111',picks:[],inspection:{meta:{originalUrl:discovery.url('111111111')},
  raw:{formats:[{format_id:'480p',url:'https://fixture.invalid/list.m3u8'}]}}};
 return {budget,capture,controller,now:()=>now,calls:()=>calls,tick,timers,
  helix:()=>discovery.get('videos',{},controller.signal),
  media:options=>media.collect(vod,null,controller.signal,assert.fail,options)};
}

for(const route of ['helix','media']){
 test(route+' rate limit delays new probes immediately and preserves the recording',async()=>{
  const f=fixture(()=>new Response(null,{status:429}));
  await assert.rejects(f[route](),/Twitch 429/);
  assert.equal(f.calls(),1);
  assert.equal(f.budget.snapshot().failedProbes,1);
  assert.match(f.budget.snapshot().reason,/Te veel aanvragen/);
  await f.budget.runProbe(undefined,async()=>assert.equal(f.now(),15000));
  assert.equal(f.budget.snapshot().captures,1);
  f.capture.release();
 });
 test(route+' counts bytes from interrupted responses without logging a false success',async()=>{
  const f=fixture(()=>({ok:true,status:200,headers:new Headers(),
   body:(async function*(){yield Buffer.alloc(37);throw Error('socket closed')})()}));
  await assert.rejects(f[route](),/socket closed/);
  if(route==='helix')await assert.rejects(f.helix(),/socket closed/);
  assert.equal(f.calls(),2);
  const s=f.budget.snapshot();
  assert.equal(s.failedProbes,2);
  assert.equal(s.probes,2);
  assert.equal(s.receivedBytes,74);
  assert.match(s.reason,/Bron reageert/);
  assert.equal(s.captures,1);
  f.capture.release();
 });
}

test('local pressure, cancellation and size limits never count as connection failures or trigger retries',async()=>{
 for(const cause of ['storage','abort','oversize','pressure']){
  const f=fixture(()=>new Response('#EXTM3U',{headers:{'content-length':cause==='oversize'?'26000000':'7'}}));
  if(cause==='pressure')f.budget.waitForBackground=async()=>{throw Error('pressure')};
  await assert.rejects(f.media({check(){
   if(cause==='abort')f.controller.abort();
   else throw Object.assign(Error('storage'),{code:'CLIPVERSE_STORAGE'});
  }}),cause==='abort'?{name:'AbortError'}:cause==='oversize'?{archiveCode:'size'}:new RegExp(cause));
  assert.equal(f.calls(),cause==='pressure'?0:1);
  assert.equal(f.budget.snapshot().probes,0);
  f.capture.release();
 }
});

test('Helix keeps credentials errors distinct and both readers accept a complete body',async()=>{
 const f=fixture((n,link,options)=>{
  assert.equal(options.redirect,'error');
  if(n===1)return new Response(null,{status:401});
  if(n===2)return Response.json({data:[{id:7}]});
  assert.equal(options.headers,undefined);
  return new Response('#EXTM3U');
 });
 await assert.rejects(f.helix(),{archiveCode:'credentials'});
 assert.equal((await f.helix()).data[0].id,7);
 assert.equal((await f.media()).bytes,7);
 assert.equal(f.budget.snapshot().failedProbes,0);
 assert.equal(f.budget.snapshot().probes,3);
 f.capture.release();
});

test('archive pacing pauses the remote deadline while real read time remains bounded',async()=>{
 let active;
 const f=fixture((n,link,{signal})=>{
  active=signal;
  if(n===1){f.tick(15000);signal.throwIfAborted()}
  return new Response('#EXTM3U');
 });
 await assert.rejects(f.helix(),{name:'TimeoutError'});
 assert.equal(f.timers.size,0);
 const consume=f.budget.consume;
 f.budget.consume=async(...args)=>{
  assert.equal(f.timers.size,0);
  f.tick(45000);
  active.throwIfAborted();
  await consume(...args);
 };
 assert.equal((await f.media()).bytes,7);
 assert.equal(f.budget.snapshot().failedProbes,1);
 assert.equal(f.timers.size,0);
 f.capture.release();
});

test('a transient server failure permits one retry with a fresh deadline',async()=>{
 const signals=[];
 const f=fixture((n,link,{signal})=>{
  signals.push(signal);
  return n===1?new Response(null,{status:503}):new Response('#EXTM3U');
 });
 assert.equal((await f.media()).bytes,7);
 assert.equal(signals.length,2);
 assert.notEqual(signals[0],signals[1]);
 assert.equal(f.budget.snapshot().failedProbes,1);
 assert.equal(f.budget.snapshot().probes,2);
 assert.equal(f.timers.size,0);
 f.capture.release();
});
