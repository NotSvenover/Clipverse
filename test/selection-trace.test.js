'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {tracker,MAX_EVENTS}=require('../lib/selection-trace');

const pick=i=>({start:i,end:i+3});

test('long runs preserve rejected reasons across resume without recounting visible rows',()=>{
 let job={},trace=tracker(job);
 for(let i=0;i<7;i++)trace.mark(pick(i),'rendered','committed','render');
 for(let i=7;i<40;i++)trace.mark(pick(i),'deferred','window_rank');
 for(let i=40;i<671;i++){
  if(i===320){
   job=JSON.parse(JSON.stringify(job));
   trace=tracker(job);
  }
  trace.reject(pick(i),i%2?'viewer_context':'duplicate');
 }
 const {events,counts,compacted,compactedReasons}=job.selectionTrace;
 assert.equal(events.length,MAX_EVENTS);
 assert.deepEqual(counts,{rendered:7,deferred:33,rejected:631});
 assert.equal(compacted,511);
 assert.deepEqual(compactedReasons,{rejected:{duplicate:256,viewer_context:255},deferred:{}});
 assert.equal(events.filter(r=>r.status==='rejected').length+compacted,counts.rejected);
});

test('only final verdicts of evicted rows count, including deferred proposals',()=>{
 const job={},trace=tracker(job);
 for(let i=0;i<MAX_EVENTS;i++)trace.mark(pick(i),'deferred','awaiting_tail','context');
 trace.mark(pick(0),'deferred','missing_response','context');
 trace.mark(pick(1),'rendered','committed','render');
 trace.reject(pick(2),'missing_response');
 trace.reject(pick(2),'missing_response');
 assert.equal(job.selectionTrace.compactedReasons,undefined);
 for(let i=0;i<4;i++)trace.propose(pick(MAX_EVENTS+i));
 assert.equal(job.selectionTrace.compacted,4);
 assert.deepEqual(job.selectionTrace.compactedReasons,{
  rejected:{missing_response:1},deferred:{missing_response:1,awaiting_tail:1}
 });
});

test('unknown reasons never persist as text or unbounded keys, even on legacy eviction',()=>{
 const job={},trace=tracker(job);
 for(let i=0;i<MAX_EVENTS;i++)trace.reject(pick(i),'interruption');
 const log=job.selectionTrace;
 log.compacted=50; // Previous builds retained the total only.
 log.events[0].reason='PRIVATE old transcript';
 const unsafe=['__proto__','constructor','toString','PRIVATE words','https://private.example',null,{text:'PRIVATE'}];
 for(let i=0;i<MAX_EVENTS*3;i++)trace.reject(pick(MAX_EVENTS+i),i<unsafe.length?unsafe[i]:'private_code_'+i);
 assert.equal(log.compacted,50+MAX_EVENTS*3);
 assert.deepEqual(log.compactedReasons,{rejected:{unknown:1+MAX_EVENTS*2,interruption:MAX_EVENTS-1},deferred:{}});
 assert.doesNotMatch(JSON.stringify(log),/private|__proto__|constructor|toString/i);
});
