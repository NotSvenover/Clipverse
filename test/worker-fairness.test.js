const test=require('node:test');
const assert=require('node:assert/strict');
const {scheduler}=require('../lib/live-review');

test('a preview of the worker order is stable, side-effect free and reflects actual turns',()=>{
 const next=scheduler(),order=new Map([['paused',{paused:true}],['a',{priority:9}],['z',{priority:-1}]]);
 const q=['job','a','z','live','clip','paused','live','clip2','live','live','job2'].map(id=>({id,kind:id.startsWith('clip')?'export':'analyze'}));
 const live=new Map([['live',{options:{fastLive:true}}]]);
 const preview=()=>next.preview(q,order,live).map(item=>item.id);
 const first=preview();
 assert.deepEqual(first,['a','clip','live','clip2','job','live','live','live','job2','z']);
 assert.deepEqual(preview(),first);
 for(const id of first){
  const item=next(q,order,live);
  assert.equal(item.id,id);
  q.splice(q.indexOf(item),1);
 }
 assert.equal(next(q,order,live),undefined);
 assert.deepEqual(q.map(item=>item.id),['paused']);
});
test('no starvation under simultaneous preview, export, capture and analysis pressure',()=>{
 const next=scheduler(),order=new Map(),active=new Map([['watch',{options:{fastLive:true}}]]);
 const q=[{id:'watch'},{id:'render',kind:'preview'},{id:'long'}];
 const turns=Array.from({length:400},()=>next(q,order,active).id);
 assert.equal(turns.filter(id=>id==='long').length,100);
 for(const id of ['watch','render'])assert.equal(turns.filter(x=>x===id).length,150);
});
