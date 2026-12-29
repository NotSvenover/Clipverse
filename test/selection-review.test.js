'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {tracker}=require('../lib/selection-trace');
const {annotate}=require('../lib/queue-state');
const {reason,ordered}=require('../public/selection-review');

test('a screen hold explains the missing safe crop without retaining browser text',()=>{
 const job={},trace=tracker(job);
 const proposal=trace.propose({start:22,end:30,hook:'private tab',captions:[{text:'private words'}]});
 trace.mark(proposal,'deferred','screen_unverified','visual');
 const [row]=ordered(job.selectionTrace,'deferred');
 assert.equal(row.reason,'screen_unverified');
 assert.match(reason(row.reason),/Schermbeeld.*veilige uitsnede/);
 assert.doesNotMatch(JSON.stringify(job.selectionTrace),/private/);
});

test('state polls carry counters but not the full trace',()=>{
 const job={id:'a',status:'done'},trace=tracker(job,100);
 const proposal=trace.propose({start:0,end:3},'story');
 trace.reject(proposal,'broken_scene');
 const data=structuredClone(job);
 annotate([data],[],new Map(),[],()=>true);
 assert.equal(data.selectionTrace,undefined);
 assert.equal(data.selectionSummary.stages.proposal,1);
 assert.equal(data.selectionSummary.counts.rejected,1);
 assert.equal(job.selectionTrace.events[0].start,100);
 assert.equal(reason(job.selectionTrace.events[0].reason),'De scène wordt onderbroken');
});
test('review opens with usable moments and keeps variants in source order without mutating original rows',()=>{
 const log={events:[{start:40,status:'rejected'},{start:12,status:'rendered'},{start:2,status:'deferred'},{start:1,status:'rejected'}]};
 assert.deepEqual(ordered(log,'').map(e=>e.start),[12,2,1,40]);
 assert.deepEqual(ordered(log,'rejected').map(e=>e.start),[1,40]);
 assert.equal(log.events[0].start,40);
 assert.equal(reason('__proto__'),'Verder controleren');
 assert.equal(reason('unknown'),'Verder controleren');
 assert.notEqual(reason('gap_recovered'),reason('gap_unresolved'));
});
