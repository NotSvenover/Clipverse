'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const src=fs.readFileSync(require.resolve('../lib/laughter'),'utf8');
const hop=7680;

// Exercise the real scan loop without a model file, native runtime or private media.
function scanner(run,available=true){
 const mod={};
 const runtime={Tensor:class{},InferenceSession:{create:async()=>({run})}};
 vm.runInNewContext(src,{module:mod,__dirname,require:name=>{
  if(name==='node:fs')return {existsSync:()=>available,promises:{readFile:async()=>Buffer.alloc(0)}};
  if(name==='node:crypto')return {createHash:()=>({update:()=>({digest:()=>mod.exports.digest})})};
  if(name==='onnxruntime-node')return runtime;
  return require(name);
 }});
 return mod.exports.scan;
}
function output(...rows){
 const data=new Float32Array(521*rows.length);
 rows.forEach((values,i)=>Object.assign(data.subarray(i*521,i*521+521),values));
 return {output_0:{data,dims:[rows.length,521]}};
}

test('one model pass yields separate sound classes and unchanged speech and laughter',async()=>{
 const scores=output({0:.12,2:.66,13:.19,18:.38,56:.056,57:.99,58:.0584,62:1,461:.461,
  6:.006,9:.009,11:.011,39:.039,132:1,421:.421,507:.507,508:1,509:.509},{58:.0006});
 let runs=0;
 const scan=scanner(async()=>{runs++;return scores});
 const samples=new Float32Array(hop*3),voices=[],acoustic=[];
 const laughs=await scan(samples,null,voices,acoustic);
 assert.equal(runs,1);
 assert.deepEqual({...acoustic[0]},{time:.48,hands:.056,clapping:.058,smack:.461,shout:.006,
  yell:.009,scream:.011,gasp:.039,music:1,gunshot:.421,noise:.507,static:.509});
 assert.equal(acoustic[1].clapping,.001);
 assert.equal(acoustic[1].smack,0);
 assert.deepEqual({...voices[0]},{time:.48,score:.66});
 assert.deepEqual({...laughs[0]},{time:.48,score:.38});
 const oldVoices=[];
 assert.deepEqual(await scan(samples,null,oldVoices),laughs);
 assert.deepEqual(oldVoices,voices);
 assert.equal(runs,2);
});

test('disabled collection never reads optional classes and a missing model still returns null',async()=>{
 const scores=output({13:.2});
 const data=scores.output_0.data;
 scores.output_0.data={0:0,2:0,3:0,subarray:data.subarray.bind(data),get 56(){assert.fail('read a disabled cue')}};
 const samples=new Float32Array(hop*2),voices=[];
 const scan=scanner(async()=>scores);
 assert.equal((await scan(samples,null,voices)).length,1);
 assert.equal((await scan(samples,null,voices,voices)).length,1);
 assert.equal(voices.length,2);
 const acoustic=[];
 assert.equal(await scanner(assert.fail,false)(samples,null,null,acoustic),null);
 assert.deepEqual(acoustic,[]);
});

test('batch overlap, trailing padding and a center exactly at the end do not duplicate cues',async()=>{
 let runs=0;
 const first=output(...Array(32).fill({58:.1}),{58:1});
 const tail=output({58:.2},{58:.3},{58:.4},{58:.5});
 const scan=scanner(async()=>runs++?tail:first);
 const acoustic=[];
 await scan(new Float32Array(hop*35),null,null,acoustic);
 assert.equal(runs,2);
 assert.equal(acoustic.length,34);
 for(const [i,row] of acoustic.entries())assert.ok(Math.abs(row.time-(i+1)*.48)<1e-10);
 assert.deepEqual(acoustic.slice(-3).map(r=>r.clapping),[.1,.2,.3]);
});

test('a late inference error or cancellation publishes no partial acoustic rows',async()=>{
 for(const cancel of [false,true]){
  let runs=0;
  const control=new AbortController(),acoustic=[{time:0}];
  const scan=scanner(async()=>{
   if(runs++)throw Error('second batch');
   if(cancel)control.abort();
   return output({461:.7});
  });
  await assert.rejects(scan(new Float32Array(hop*34),control.signal,null,acoustic),cancel?{name:'AbortError'}:/second batch/);
  assert.deepEqual(acoustic,[{time:0}]);
 }
});

test('a malformed optional score invalidates only the acoustic pass',async()=>{
 for(const bad of [NaN,Infinity,-.1,1.1]){
  const scan=scanner(async()=>output({58:.4},{421:bad,13:.2,3:.9},{58:.6}));
  const voices=[],acoustic=[];
  const laughs=await scan(new Float32Array(hop*4),null,voices,acoustic);
  assert.equal(voices[1].score,.9);
  assert.equal(laughs[0].score,.2);
  assert.deepEqual(acoustic,[]);
 }
});

test('cancellation in the last batch cannot leak cues into the next scan',async()=>{
 const control=new AbortController(),first=[],next=[{time:0}];
 let runs=0;
 const scan=scanner(async()=>{
  if(runs++===0){control.abort();return output({58:.8})}
  return output({58:.2});
 });
 const samples=new Float32Array(hop*2);
 await scan(samples,control.signal,null,first);
 await scan(samples,null,null,next);
 assert.deepEqual(first,[]);
 assert.equal(next.length,2);
 assert.equal(next[1].clapping,.2);
});
