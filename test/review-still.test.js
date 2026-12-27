'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {create}=require('../lib/review-still');
function system(options={}){
 const row={id:'a',sourceId:'src',start:1,end:9,peak:5};
 const s={id:'src',file:__filename,liveWindow:{},media:{duration:10},
  transcript:[{text:'A new question',start:3,end:6,timing:'duration',quality:.92,
  words:['A','new','question'].map((text,i)=>({text,start:i+3,end:i+4}))}]};
 const env={scans:0,idle:true};
 const service=create({
  get:(id,kind)=>kind==='source'?s:row,
  idle:()=>env.idle,
  read:async(file,at,signal)=>{
   env.scans++;assert.equal(file,__filename);
   return options.wait?options.wait(signal):Buffer.from([at]);
  }
 });
 return {row,s,env,poster:signal=>service.poster('a',signal||new AbortController().signal)};
}
test('only idle, trustworthy, locally readable live cards get an in-memory still',async()=>{
 const {env,poster,row,s}=system();
 assert.deepEqual(await poster(),Buffer.from([5]));
 assert.deepEqual(await poster(),Buffer.from([5]));
 assert.equal(env.scans,1);
 env.idle=false;
 assert.equal(await poster(),undefined);
 env.idle=true;row.sensitive=true;
 assert.equal(await poster(),undefined);
 delete row.sensitive;
 s.transcript[0].quality=.1;
 assert.equal(await poster(),undefined);
 s.transcript[0].quality=.92;
 row.peak=4;
 assert.deepEqual(await poster(),Buffer.from([4]));
 s.transcript[0].text='My code is 482715';
 assert.equal(await poster(),undefined);
 assert.equal(env.scans,2);
});
test('skip excess work, discarded responses and stale stills on the same review',async()=>{
 const gate=Promise.withResolvers();
 const {row,env,poster}=system({wait:()=>gate.promise});
 const first=poster();
 assert.equal(await poster(),undefined);
 row.peak=4;gate.resolve(Buffer.from('picture'));
 assert.equal(await first,undefined);
 assert.equal(env.scans,1);
 const abort=new AbortController();
 const second=poster(abort.signal);
 abort.abort();
 assert.equal(await second,undefined);
 assert.ok(await poster());
 assert.equal(env.scans,3);
});
