'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {pollVisible}=require('../public/queue');
const flush=()=>new Promise(resolve=>setImmediate(resolve));
function fixture(){
 const page=new EventTarget(),host=new EventTarget(),timers=new Map(),reads=[];
 let id=0;
 host.setTimeout=(fn,ms)=>{timers.set(++id,{fn,ms});return id};
 host.clearTimeout=k=>timers.delete(k);
 const read=()=>new Promise((resolve,reject)=>reads.push({resolve,reject}));
 return {host,page,read,reads,timers,show(hidden){
  page.hidden=hidden;page.dispatchEvent(new Event('visibilitychange'));
 },fire(name){host.dispatchEvent(new Event(name))}};
}
test('panel timers pause while hidden, recover after errors and never overlap',async()=>{
 const f=fixture();let on=false;
 const poll=pollVisible(f.read,5000,{...f,visible:()=>on});
 await flush();assert.equal(f.reads.length,0);
 on=true;f.fire('hashchange');await flush();
 assert.equal(f.reads.length,1);assert.equal(f.timers.size,0);
 f.fire('online');f.fire('hashchange');await flush();assert.equal(f.reads.length,1);
 f.reads[0].reject(Error('offline'));await flush();assert.equal(f.timers.size,1);
 const timer=[...f.timers.values()][0];
 assert.equal(timer.ms,5000);
 timer.fn();await flush();assert.equal(f.reads.length,2);
 f.show(true);f.reads[1].resolve();await flush();assert.equal(f.timers.size,0);
 f.show(false);await flush();assert.equal(f.reads.length,3);
 on=false;f.fire('hashchange');f.reads[2].resolve();await flush();
 assert.equal(f.timers.size,0);poll.stop();on=true;f.fire('hashchange');f.fire('online');f.show(false);
 await flush();assert.equal(f.reads.length,3);
});
test('reminder changes request one trailing read and page navigation does not poll unrelated panels',async()=>{
 const f=fixture(),poll=pollVisible(f.read,15000,f);
 await flush();assert.equal(f.reads.length,1);
 const a=poll.afterWrite(),b=poll.afterWrite();assert.equal(a,b);
 f.reads[0].resolve();await flush();
 assert.equal(f.reads.length,2);assert.equal(f.timers.size,0);
 f.reads[1].resolve();await a;assert.equal(f.timers.size,1);
 f.fire('hashchange');await flush();assert.equal(f.reads.length,2);
 f.show(true);assert.equal(f.timers.size,0);
 f.fire('online');await flush();assert.equal(f.reads.length,2);
 f.show(false);await flush();assert.equal(f.reads.length,3);
 poll.stop();f.reads[2].resolve();await flush();assert.equal(f.timers.size,0);
});
