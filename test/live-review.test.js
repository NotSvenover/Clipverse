const test=require('node:test');
const assert=require('node:assert/strict');
const {scheduler,candidate,expired}=require('../lib/live-review');
test('live priority yields to a waiting video even with a constantly replenished queue',()=>{
 const next=scheduler(),queue=[{id:'live'},{id:'video'}],active=new Map([['live',{options:{fastLive:true}}]]),order=new Map();
 assert.deepEqual(Array.from({length:8},()=>next(queue,order,active).id),['live','live','live','video','live','live','live','video']);
 order.set('live',{paused:true});
 assert.equal(next(queue,order,active).id,'video');
 order.set('video',{paused:true});
 assert.equal(next(queue,order,active),undefined);
 order.set('live',{paused:false});order.set('video',{priority:100});
 assert.equal(next(queue,order,active).id,'video');
});
test('review candidates require new evidence, context and no commercial',()=>{
 const input={lines:[{start:1,end:5,text:'I bought my brother his first ever bicycle.'},{start:6,end:8,text:'He sold it yesterday.'}],hits:[{time:8,score:.6}],from:6,duration:12};
 const c=candidate(input);
 assert.ok(c.start<1&&c.end>8&&c.end<=12);
 for(const patch of [{from:9},{hits:[]},{lines:[]},{breaks:[{confirmed:true,start:2,end:6}]},{lines:[...input.lines,{start:9,end:11,text:'commercial break'}]}]) assert.equal(candidate({...input,...patch}),undefined);
});
test('review storage bounded by age, creator and total bytes',()=>{
 const rows=Array.from({length:5},(_,i)=>({at:i,channel:'a',bytes:1000}));
 assert.deepEqual(expired(rows,9).map(r=>r.at),[1,0]);
 assert.equal(expired(rows,86400005).length,5);
 assert.equal(expired([{at:0,bytes:2e9}],1).length,1);
 assert.equal(expired([...rows,{at:0,channel:'b',bytes:30}],9).length,2);
});
