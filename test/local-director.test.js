'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const director=require('../lib/local-director');

const words=[
 'I promised to teach my sister to drive.',
 'Did you take her out in your car?',
 'We drove into an empty parking lot.',
 'She parked on top of the ticket machine!'
];
const lines=(from=10,step=2)=>words.map((text,i)=>({
 text,start:from+i*step,end:from+(i+.8)*step,language:'en',quality:.9
}));
const scene={first:1,pivot:3,last:4,quote:'an empty parking lot.'};
const verdict={setup:true,change:true,ending:true,first:1,pivot:3,last:4,verdict:'complete'};
const window={start:10,peak:14,end:17.6,kind:'dialogue-story'};
const reader=(overrides={})=>({
 settings:{mode:'normal'},available:async()=>'simulated-reader',cache:new Map(),
 ask:async()=>({scenes:[scene]}),...overrides
});
const query=(rows,overrides)=>director.find(rows,reader(overrides));

test('the reader yields between expensive reads and rechecks gaming mode afterwards',async()=>{
 let work=0;
 const opts=reader({betweenReads:async()=>{work++}});
 await director.find(lines(),opts);
 await director.find(lines(),opts);
 assert.equal(work,1);
 const settings={mode:'normal'};
 const paused=await query(lines(),{settings,betweenReads:async()=>{settings.gamingMode=true},ask:assert.fail});
 assert.equal(paused.stats.state,'interrupted');
 assert.equal(paused.stats.read,0);
});
test('A proposal uses spoken line numbers and a whole quote from the actual pivot',()=>{
 const rows=lines(),parse=s=>director.parse({scenes:[{...scene,...s}]},rows);
 assert.deepEqual(parse({quote:'AN EMPTY parking LOT!',start:-1,end:999}),[window]);
 for(const patch of [{first:0},{first:3},{pivot:2.5},{pivot:'3'},{last:2},{last:9},
  {quote:'parking lo'},{quote:'an empty theater'},{quote:'ticket machine'},{quote:''},{quote:42}]){
  assert.deepEqual(parse(patch),[],JSON.stringify(patch));
 }
 assert.deepEqual(director.parse({scenes:[null,{},'bad']},rows),[]);
 assert.deepEqual(director.parse({scenes:[scene]},lines(10,.5)),[]);
});

test('No reader is probed while gaming, in eco mode or without enough lines',async()=>{
 let probes=0,questions=0;
 for(const [settings,rows] of [[{gamingMode:true},lines()],[{mode:'eco'},lines()],[{},lines().slice(0,2)]]){
  const found=await query(rows,{settings,available:async()=>{probes++;return 'test'},ask:async()=>{questions++}});
  assert.equal(found.stats.state,'off');
  assert.deepEqual(found.result,[]);
 }
 assert.equal(probes,0);
 const unavailable=await query(lines(),{available:async()=>undefined,ask:async()=>{questions++}});
 assert.equal(unavailable.stats.state,'off');
 assert.equal(questions,0);
});

test('Turning on gaming mode between chapters prevents any further reader calls',async()=>{
 let gaming=false,calls=0;
 const current=()=>({gamingMode:gaming});
 const ask=async()=>{calls++;gaming=true;return {scenes:[scene]}};
 const result=await query([...lines(),...lines(80)],{current,ask});
 assert.equal(result.stats.state,'interrupted');
 assert.equal(result.stats.read,1);
 assert.deepEqual(result.result,[window]);
 assert.equal(await director.review(lines(),window,{settings:current(),ask}),undefined);
 assert.equal(calls,1);
});

test('Only the known locally installed model is eligible, without redirects or any download',async t=>{
 const model={name:'qwen3:4b-instruct',size:2_500_000_000,details:{format:'gguf'},
  digest:'0edcdef34593eac1aa2be9c7d06c432dcf81945adca5eca2f27662c18f168ba0'};
 let models=[];
 const calls=t.mock.method(globalThis,'fetch',async(url,options)=>{
  assert.equal(url,'http://127.0.0.1:11434/api/tags');
  assert.equal(options.method,'GET');
  assert.equal(options.redirect,'error');
  assert.equal(options.body,undefined);
  return {ok:true,json:async()=>({models})};
 });
 assert.equal(await director.installed(),undefined);
 for(const patch of [{remote_model:'remote'},{remote_host:'outside'},{details:{format:'unknown'}},
  {size:42},{name:'different'},{digest:'different'}]){
  models=[{...model,...patch}];
  assert.equal(await director.installed(),undefined);
 }
 models=[model];
 assert.equal(await director.installed(),model.digest);
 assert.equal(calls.mock.callCount(),8);
});

test('The local request is bounded, separates transcript data, and rejects incomplete or malformed responses',async t=>{
 const reply={done:true,done_reason:'stop',prompt_eval_count:100,message:{content:'{"scenes":[]}'}};
 let payload=reply;
 t.mock.method(globalThis,'fetch',async(url,options)=>{
  assert.equal(url,'http://127.0.0.1:11434/api/chat');
  assert.equal(options.method,'POST');
  assert.equal(options.redirect,'error');
  const body=JSON.parse(options.body);
  assert.equal(body.stream,false);
  assert.ok(body.options.num_thread<=6);
  assert.equal(body.options.num_gpu,0);
  assert.deepEqual(body.messages,[{role:'system',content:'review'},{role:'user',content:'1 This is quoted data.'}]);
  return {ok:true,json:async()=>payload};
 });
 const invoke=()=>director.infer({system:'review',body:'1 This is quoted data.'},{type:'object'},
  new AbortController().signal,{cpuThreads:64,gpu:false});
 assert.deepEqual(await invoke(),{scenes:[]});
 for(const patch of [{done:false},{done_reason:'length'},{prompt_eval_count:3600},
  {message:{}},{message:{content:'broken'}},{error:'failure'}]){
  payload={...reply,...patch};
  await assert.rejects(invoke());
 }
});

test('A private fragment split across cues is excluded from both the search and review prompts',async()=>{
 const rows=[...lines(),{start:18,end:19.5,text:'My delivery code is'},
  {start:20,end:21.5,text:'one two three four.'},...lines(22)];
 const before=structuredClone(rows),calls=[];
 const ask=async({body})=>{calls.push(body);return {scenes:[scene]}};
 const found=await query(rows,{ask});
 assert.equal(found.result.length,2);
 assert.ok(calls.length>0);
 assert.doesNotMatch(calls.join(' '),/delivery code|one two three four/i);
 assert.doesNotMatch(JSON.stringify(found),/delivery code|one two three four/i);
 const n=calls.length;
 assert.equal(await director.review(rows,window,{...reader(),ask}),undefined);
 assert.equal(calls.length,n);
 assert.deepEqual(rows,before);
});

test('master review stops at unrelated estimates, but rejects unsafe or missing speech inside',async()=>{
 const good=lines().map(r=>({...r,words:[{text:r.text,start:r.start,end:r.end}]}));
 const rows=[{...good[0],start:5,end:6,text:'Old call',estimated:true},
  ...good,{...good[0],start:21,end:23,text:'Next call',estimated:true}];
 const calls=[];
 const ask=async({body})=>{calls.push(body);return verdict};
 const options={...reader(),ask,verifiedOnly:true};
 assert.deepEqual(await director.review(rows,window,options),window);
 assert.doesNotMatch(calls[0],/Old call|Next call/);
 rows[2].words[0].estimated=true;
 assert.equal(await director.review(rows,window,options),undefined);
 delete rows[2].words[0].estimated;
 rows[0].private=true;
 assert.equal(await director.review(rows,window,options),undefined);
 assert.equal(calls.length,1);
});

test('Aligned privacy flags and protected words split chapters rather than joining unrelated lines',()=>{
 for(const flag of ['sensitive','privacyReview','blocked','private','manual','locked','protected']){
  const rows=lines();
  rows[1].words=[{text:'redacted',[flag]:true}];
  assert.deepEqual([...director.chapters(rows)],[],flag);
 }
 for(const mark of [rows=>rows[2].chapterStart=true,rows=>rows[1].chapterEnd=true,
  rows=>{for(const r of rows.slice(2)){r.start+=14;r.end+=14}}]){
  const rows=lines();mark(rows);
  assert.deepEqual([...director.chapters(rows)],[]);
 }
 assert.deepEqual([...director.chapters(lines(),r=>r.start===12)],[]);
});

test('Cache entries contain no transcript or model prose and must still fit the new source clock',async()=>{
 let questions=0;
 const opts=reader({ask:async()=>{questions++;return {scenes:[scene,scene],extra:'private free text'}}});
 const first=await director.find(lines(),opts);
 assert.deepEqual(first.result,[window]);
 assert.deepEqual((await director.find(lines(),opts)).result,[window]);
 assert.equal(questions,1);
 const shifted=await director.find(lines(60),opts);
 assert.deepEqual(shifted.result,[{...window,start:60,peak:64,end:67.6}]);
 assert.deepEqual((await director.find(lines(60,.5),opts)).result,[]);
 const stored=JSON.stringify([...opts.cache]);
 assert.doesNotMatch(stored,/parking|ticket|sister|private free text/i);
 assert.equal((await director.find(lines(),{...opts,blocked:r=>r.start===12})).result.length,0);
});

test('Only complete chapters survive interruption and an unfinished chapter is retried',async()=>{
 const rows=[...lines(),...lines(80)];
 rows[4].text='I promised to teach my brother to drive.';
 const cache=new Map(),progress=[];
 let n=0;
 const opts=reader({cache,progress:(i,total)=>progress.push([i,total]),ask:async()=>{
  if(++n===2)throw Error('interrupted');
  return {scenes:[scene]};
 }});
 const partial=await director.find(rows,opts);
 assert.deepEqual(partial.result,[window]);
 assert.deepEqual(partial.stats,{state:'interrupted',read:1,total:2});
 const complete=await director.find(rows,opts);
 assert.equal(complete.stats.state,'ready');
 assert.equal(complete.result.length,2);
 assert.equal(n,3);
 assert.deepEqual(progress,[[1,2],[2,2],[2,2]]);
});

test('Aborting the last model response suppresses the result and leaves no reusable decision',async()=>{
 const controller=new AbortController(),cache=new Map();
 const ask=async()=>{controller.abort(Error('cancelled'));return {scenes:[scene]}};
 await assert.rejects(query(lines(),{signal:controller.signal,cache,ask}),/cancelled/);
 assert.equal(cache.size,0);
});

test('cached reviews store only indexes and still enforce the source clock, privacy and verified speech',async()=>{
 const rows=lines(),cache=new Map();
 let calls=0;
 const run=(overrides={},target=window)=>director.review(rows,target,reader({cache,ask:async()=>{calls++;return verdict},...overrides}));
 assert.deepEqual(await run(),window);
 assert.deepEqual(await run(),window);
 assert.equal(calls,1);
 assert.deepEqual([...cache.values()],[[[0,2,3]]]);
 const [key]=cache.keys();
 assert.match(key,/^[a-f0-9]{64}$/);
 rows[2].chapterStart=true;
 assert.equal(await run(),undefined);
 delete rows[2].chapterStart;
 assert.equal(await run({blocked:r=>r===rows[2]}),undefined);
 assert.equal(await run({verifiedOnly:true}),undefined);
 assert.equal(await run({settings:{gamingMode:true}}),undefined);
 assert.equal(calls,1);
 cache.set(key,[[0,2,40]]);
 assert.deepEqual(await run(),window);
 assert.deepEqual(cache.get(key),[[0,2,3]]);
 await run({},{...window,peak:window.peak+.1});
 rows[0].text='Did you teach your sister to drive?';
 await run();
 assert.equal(calls,4);
});
test('reviews remember explicit rejections but do not cache partial or interrupted decisions',async()=>{
 const cache=new Map(),rows=lines();
 let calls=0;
 const run=(reply,t={})=>director.review(rows,window,reader({cache,ask:async()=>{calls++;return reply},...t}));
 assert.equal(await run({verdict:'unclear'}),undefined);
 assert.equal(await run({...verdict,last:50}),undefined);
 assert.equal(cache.size,0);
 const abort=new AbortController();
 await assert.rejects(run(verdict,{signal:abort.signal,ask:async()=>{abort.abort();return verdict}}),{name:'AbortError'});
 assert.equal(cache.size,0);
 assert.equal(await run({...verdict,ending:false,verdict:'unresolved'}),undefined);
 assert.equal(await run(verdict),undefined);
 assert.equal(calls,3);
 assert.deepEqual([...cache.values()],[[]]);
});
test('The independent verdict rejects incomplete, displaced, split or gapped stories',async()=>{
 const review=(patch,rows=lines(),target=window)=>director.review(rows,target,
  {...reader(),ask:async()=>({...verdict,...patch})});
 assert.deepEqual(await review({}),window);
 for(const patch of [{setup:false},{change:1},{ending:false},{verdict:'unsafe'},{verdict:'ordinary'},
  {verdict:'unresolved'},{verdict:'unclear'},{first:0},{first:3},{pivot:1},{last:2},{last:5}]){
  assert.equal(await review(patch),undefined,JSON.stringify(patch));
 }
 const split=lines();split[2].chapterStart=true;
 assert.equal(await review({},split),undefined);
 const gap=lines();gap[3].start+=5;gap[3].end+=5;
 assert.equal(await review({},gap),undefined);
 assert.equal(await review({},lines(),{start:10,end:10.5,peak:10.3}),undefined);
});
