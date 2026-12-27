'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const archive=require('../lib/archive-match'),{version}=require('../lib/archive');
const {matchLocal}=require('../lib/remake-match'),{compact}=require('../lib/remake-visual');
const {diagnose}=require('../lib/archive-diagnostic');
const pixels=64*48,signal=new AbortController().signal;
const keys={clipId:'clip',sourceId:'vod'},extra={...keys,diagnostic:true};

// Two clocks and a nonzero archive search start. The initial coarse picture
// points half a second early. The finer grid aligns with the sound and words.
function fixture(){
 const date='2024-01-02T21:15:00Z',text='Keep these private words local';
 const live={id:'live',file:__filename,platform:'Twitch',media:{duration:20},broadcastId:'1234',
  liveWindow:{estimatedStartedAt:Date.parse(date)+138000},transcript:[{start:6,end:8,text}]};
 const vod={id:'vod',file:__filename,platform:'Twitch',media:{duration:37},transcript:[{start:21,end:23,text}],
  radar:{origin:100,mediaEnd:137,streamId:live.broadcastId,date,version}};
 const clip={sourceId:live.id,id:'clip',start:4,end:12,revision:8};
 const timing=archive.clock(clip,live,vod),from=7;
 let seed=16;
 const random=()=>{seed=(1664525*seed+1013904223)>>>0;return seed/2**32};
 const raw=Buffer.alloc(25*12*pixels);
 for(let i=0;i<raw.length;i++)raw[i]=random()*256;
 const original=Buffer.alloc(8*4*pixels);
 for(let i=0;i<32;i++){
  const start=(from*12+i*3+1)*pixels;
  raw.copy(original,i*pixels,start,start+pixels);
 }
 const levels=Array.from({length:25*25},()=>4+3*random());
 const a={...timing.reference,spatial:original,spatialRate:4,frames:compact(original,4),
  levels:levels.slice(from*25,(from+8)*25),lines:archive.relative(live.transcript,timing.reference)};
 const b={...timing.source,spatial:raw,spatialRate:12,frames:compact(raw,12),levels,
  lines:archive.relative(vod.transcript,timing.source)};
 const coarse=b.frames.subarray((from-.5)*4*48,(from+7.5)*4*48);
 return {live,vod,clip,timing,a,b,coarse};
}

function application(){
 const f=fixture(),handlers=new Map(),records=new Map(),reads=[];
 const save=(kind,row)=>records.set(kind+':'+row.id,structuredClone(row));
 const get=(id,kind)=>structuredClone(records.get(kind+':'+id));
 const all=kind=>[...records.keys()].filter(k=>k.startsWith(kind+':')).map(k=>structuredClone(records.get(k)));
 const app={post:(key,handler)=>handlers.set(key,handler)};
 const hooks={};
 archive.register(app,{get,save,all,enqueue:fn=>fn(),localLines:()=>[],
  async readMatch(source,range,stop,rate){
   reads.push({id:source.id,range,rate});
   await hooks.read?.(rate,stop);
   const live=source.id===f.live.id,{frames,spatial,levels}=live?f.a:f.b;
   return rate?{frames,levels,spatial,spatialRate:rate}:{frames:live?f.coarse:frames,levels};
  },
  matchMedia:(...args)=>(hooks.match||matchLocal)(...args)});
 save('source',f.live);save('source',f.vod);save('clip',f.clip);
 async function post(body,endpoint='compare'){
  const res={code:200,status(n){this.code=n;return this},json(value){this.value=structuredClone(value)},
   once(event,fn){if(event==='close')hooks.close=fn}};
  await handlers.get('/api/radar/'+endpoint)({body,is:()=>true},res);
  return {code:res.code,value:res.value};
 }
 return {...f,post,reads,hooks,save,get,all};
}

test('only an explicit second pass can add numeric evidence to a rejected local comparison',async()=>{
 const app=application(),{post,reads,timing}=app;
 assert.equal((await post(extra)).code,400);
 assert.deepEqual(reads,[]);
 const first=(await post({...keys,diagnostic:'true'})).value;
 assert.equal(first.eligible,false);assert.equal(first.offset,null);
 assert.deepEqual(first.conflict,{at:.8,liveAt:4.8,first:{kind:'sound',at:19},other:{kind:'image',at:18.5},gap:.5});
 assert.equal(first.diagnostic,undefined);
 assert.equal((await post({...extra,id:'stale'})).code,400);
 assert.equal(reads.length,2);
 const response=await post({...extra,id:first.id});
 assert.equal(response.code,200);
 const {diagnostic:d,...unchanged}=response.value;
 assert.deepEqual(unchanged,first);
 assert.equal(d.status,'review');
 assert.deepEqual([d.liveAt,d.sourceAt,d.archiveAt,d.offset,d.residual],[4.8,19.8,119.8,15,-23]);
 assert.deepEqual(d.bounds,{live:{start:4,end:12},source:{start:19,end:27},archive:{start:119,end:127}});
 assert.deepEqual(d.evidence.map(e=>e.kind),['image','sound','dialogue']);
 assert.ok(d.evidence.every(e=>e.count>0&&e.similarity===1));
 assert.doesNotMatch(JSON.stringify(response.value),/private words|quote|\.js/);
 for(const [kind,step] of [['image',1/12],['sound',1/25]]){
  const hit=d.local[kind];
  assert.equal(hit.step,step);assert.equal(hit.offset,15);
  assert.equal(hit.similarity,1);assert.ok(hit.runnerUp<.94);
 }
 assert.deepEqual((await post(extra)).value,response.value);
 assert.deepEqual((await post(keys)).value,response.value);
 assert.deepEqual(reads.map(r=>[r.rate,r.range]),[[0,timing.reference],[0,timing.source],[4,timing.reference],[12,timing.source]]);
 assert.equal((await post({id:first.id,confirmed:true,eligible:true,offset:d.offset},'copy')).code,400);
 assert.deepEqual(app.all('clip'),[app.clip]);
 assert.deepEqual(app.all('archive-comparison'),[response.value]);
});

test('legacy rejection stays rejected even if a refreshed comparison now looks strong',async()=>{
 const app=application(),first=(await app.post(keys)).value;
 delete first.conflict;
 delete first.evidenceKey;
 app.save('archive-comparison',first);
 app.hooks.match=()=>matchLocal(app.a,app.b,signal);
 const refreshed=(await app.post(keys)).value;
 assert.deepEqual(refreshed,{...first,conflict:null});
 assert.equal((await app.post(extra)).code,400);
 assert.equal((await app.post({id:first.id,confirmed:true},'copy')).code,400);
 assert.deepEqual((await app.post(keys)).value,refreshed);
 assert.equal(app.reads.length,4);
});

test('changed words and an absolute clock change invalidate a cached hint even at the same relative shift',async()=>{
 const app=application(),first=(await app.post(keys)).value;
 assert.equal((await app.post(extra)).value.diagnostic.status,'review');
 app.save('source',{...app.vod,transcript:[]});
 assert.equal((await app.post(extra)).code,400);
 const refreshed=(await app.post(keys)).value;
 assert.equal(refreshed.id,first.id);assert.equal(refreshed.eligible,false);
 assert.notEqual(refreshed.evidenceKey,first.evidenceKey);
 assert.equal(refreshed.diagnostic,undefined);
 assert.equal((await app.post(extra)).value.diagnostic.status,'inconclusive');
 const changed={...app.vod,transcript:[],radar:{...app.vod.radar,origin:99,mediaEnd:136}};
 app.save('source',changed);
 app.save('source',{...app.live,liveWindow:{estimatedStartedAt:app.live.liveWindow.estimatedStartedAt-1000}});
 assert.equal((await app.post(extra)).code,400);
 assert.equal((await app.post(keys)).value.diagnostic,undefined);
 assert.equal(app.all('archive-comparison').length,1);
});

test('a different broadcast, a temporary file or a revised edit cannot reuse a diagnostic',async()=>{
 const app=application(),first=(await app.post(keys)).value;
 for(const source of [{...app.live,broadcastId:'9876'},{...app.live,temporary:true},{...app.live,trashedAt:1}]){
  app.save('source',source);
  assert.equal((await app.post(extra)).code,400);
 }
 app.save('source',app.live);
 app.save('source',{...app.vod,broadcastId:'8765'});
 assert.equal((await app.post(extra)).code,400);
 app.save('source',{...app.vod,radar:{...app.vod.radar,identity:{size:2,mtimeMs:0,sha256:'changed'}}});
 assert.equal((await app.post(extra)).code,400);
 app.save('source',app.vod);
 app.save('clip',{...app.clip,revision:9});
 assert.equal((await app.post(extra)).code,400);
 assert.equal(app.reads.length,2);
 app.save('clip',app.clip);
 app.hooks.read=rate=>{if(rate===12)app.save('clip',{...app.clip,revision:10})};
 assert.equal((await app.post(extra)).code,400);
 assert.deepEqual(app.all('archive-comparison'),[first]);
});

test('a concurrent request cannot start duplicate work and changed dialogue aborts an in-flight result',async()=>{
 const app=application(),first=(await app.post(keys)).value;
 app.hooks.read=async rate=>{
  if(rate===4)assert.equal((await app.post(extra)).code,400);
  if(rate===12)app.save('source',{...app.live,transcript:[]});
 };
 assert.equal((await app.post(extra)).code,400);
 assert.equal(app.reads.length,4);
 assert.deepEqual(app.all('archive-comparison'),[first]);
});

test('disconnecting or a failed finer decode cannot overwrite the original report or lock out retry',async()=>{
 const app=application(),first=(await app.post(keys)).value;
 app.hooks.read=()=>app.hooks.close();
 assert.equal((await app.post(extra)).code,400);
 assert.equal(app.reads.length,3);
 app.hooks.read=()=>{throw Error('sensitive local filename')};
 const failed=await app.post(extra);
 assert.equal(failed.code,400);assert.doesNotMatch(failed.value.error,/sensitive/);
 assert.deepEqual(app.all('archive-comparison'),[first]);
 delete app.hooks.read;
 assert.equal((await app.post(extra)).value.diagnostic.status,'review');
});

test('no text, repeated words or another dialogue conflict cannot turn a visual coincidence into a suggestion',async()=>{
 const app=application();
 app.save('source',{...app.live,transcript:app.live.transcript.map(l=>({...l,repetitionDetected:true}))});
 const first=(await app.post(keys)).value;
 assert.ok(first.conflict);
 const second=(await app.post(extra)).value;
 assert.deepEqual(second.diagnostic,{status:'inconclusive',reason:'coverage'});
 assert.equal(second.eligible,false);assert.equal(second.offset,null);
 const spans=await matchLocal(app.a,app.b,signal);
 spans[0].conflict={...first.conflict,other:{kind:'dialogue',at:21}};
 const classified=archive.classify(spans,app.timing);
 assert.equal(classified.eligible,false);
 assert.equal(classified.conflict,null);
});

test('reject local lookalikes, silence, distant replays and a shifted sound or image inside a strong scene',async()=>{
 const {a,b,timing,vod,coarse}=fixture();
 const spans=await matchLocal(a,b,signal),match=archive.classify(spans,timing);
 const {conflict}=archive.classify(await matchLocal({...a,frames:coarse},b,signal),timing);
 assert.ok(match.eligible&&conflict);
 async function reject(base,source,reason){
  const result=await diagnose(base,source,spans,match,timing,vod.radar,conflict,signal);
  assert.deepEqual(result,{status:'inconclusive',reason});
 }
 await reject({...a,spatial:null},b,'samples');
 await reject({...a,levels:a.levels.map(()=>7)},b,'sound');
 await reject({...a,spatial:Buffer.alloc(a.spatial.length,180)},b,'image');
 const still=Buffer.alloc(a.spatial.length);
 for(let f=0;f<32;f++)a.spatial.copy(still,f*pixels,0,pixels);
 await reject({...a,spatial:still},b,'image');
 const replay=Buffer.from(b.spatial);
 replay.copy(replay,19*12*pixels,7*12*pixels,10*12*pixels);
 await reject(a,{...b,spatial:replay},'ambiguous');
 const repeated=b.levels.slice();
 repeated.splice(19*25,40,...a.levels.slice(0,40));
 await reject(a,{...b,levels:repeated},'ambiguous');
 await reject(a,{...b,levels:b.levels.slice(25)},'disagreement');
 await reject(a,{...b,spatial:b.spatial.subarray(12*pixels)},'disagreement');
});

test('preserve the separate sound and image estimates within one archive frame',async()=>{
 const {a,b,timing,vod,coarse}=fixture();
 a.levels=b.levels.slice(177,377);
 const spans=await matchLocal(a,b,signal),match=archive.classify(spans,timing);
 const {conflict}=archive.classify(await matchLocal({...a,frames:coarse},b,signal),timing);
 const hint=await diagnose(a,b,spans,match,timing,vod.radar,conflict,signal);
 assert.equal(hint.status,'review');
 assert.deepEqual([hint.offset,hint.local.sound.offset,hint.local.image.offset],[15.08,15.08,15]);
 assert.deepEqual(hint.bounds.archive,{start:119.08,end:127.08});
 assert.equal(hint.archiveAt,119.88);
});

test('a near-complete selection, a clipped archive boundary or competing scene is insufficient',async()=>{
 const {a,b,timing,vod,coarse}=fixture();
 const spans=await matchLocal(a,b,signal);
 const {conflict}=archive.classify(await matchLocal({...a,frames:coarse},b,signal),timing);
 const [span]=spans,[choice]=span.choices;
 for(const [choices,radar] of [
  [[choice,choice],vod.radar],[[{...choice,end:choice.end-.08}],vod.radar],
  [[choice],{...vod.radar,mediaEnd:126.9}],[[{...choice,start:31,end:39}],vod.radar],
  [[choice],{...vod.radar,muted:[{start:119.5,end:120.5}]}]
 ]){
  const candidates=[{...span,choices}],match=archive.classify(candidates,timing);
  assert.deepEqual(await diagnose(a,b,candidates,match,timing,radar,conflict,signal),
   {status:'inconclusive',reason:'coverage'});
 }
});
