'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {catalog,independent,evaluate}=require('../scripts/event-benchmark.cjs');

const event={id:'gift',priority:'major',range:[5,23],cue:5.2,action:9,payoff:14,lastResponse:22.8,
 startBand:[4.8,5.1],stopBand:[22.9,23.2]};
const window=(s,events=[{...event,id:'event'+s}])=>({id:'w'+s,creator:'creator'+s,source:'file'+s,
 recording:'rec'+s,fingerprint:'fp'+s,seconds:30,offset:12,events,controls:events.length?[[0,4]]:[[0,15],[15,30]],
 unseen:true,original:true,screened:true});
const w=window(1);
const run=(picks,proposals=[])=>({id:w.id,fingerprint:w.fingerprint,status:'done',proposals,picks});
const cut=(start,end)=>({start,end});
const result=(...args)=>evaluate([w],[run(...args)]);

test('reject a leaked creator, renamed media, a shared event, and a technical reserve',()=>{
 const a=window(2),b=window(3,[]);
 independent([w],[a,b]);
 assert.throws(()=>independent([w],[{...a,creator:'@Creator_1'},b]),/exposed creator/);
 for(const k of ['id','source','recording','fingerprint','creator'])
  assert.throws(()=>independent([w],[{...a,[k]:w[k]},b]),/exposed/);
 assert.throws(()=>independent([w],[{...a,events:w.events},b]),/exposed event/);
 assert.throws(()=>independent([w],[a,b],[{creator:a.creator}]),/exposed creator/);
 for(const k of ['unseen','original','screened'])
  assert.throws(()=>independent([w],[a,{...b,[k]:false}]),/unverified/);
 assert.throws(()=>independent([w],[a]),/negative/);
 assert.throws(()=>independent([w],[a,{...b,controls:[[0,15]]}]),/negative/);
 assert.throws(()=>independent([w],[b]),/positive/);
 assert.throws(()=>independent([w],[]),/no independent/);
});

test('same recording must use disjoint windows and coherent actor and event IDs',()=>{
 const b={...window(2),recording:w.recording,creator:w.creator};
 assert.throws(()=>catalog([w,b]),/overlapping/);
 catalog([w,{...b,offset:42}]);
 assert.throws(()=>catalog([w,{...b,offset:42,events:w.events}]),/duplicate event/);
 assert.throws(()=>catalog([w,{...b,offset:42,creator:'other'}]),/identities/);
 assert.throws(()=>catalog([{...w,controls:[[4,9]]}]),/control contains/);
 assert.throws(()=>catalog([{...w,events:[{...event,payoff:3}]}]),/sequence/);
});

test('compare proposal coverage to the shortlist and preserve the distinct failure mechanisms',()=>{
 for(const [proposals,expected] of [
  [[],'middle missing'],[[cut(9,24)],'setup missing'],[[cut(3,14)],'ending missing'],
  [[cut(8,19)],'both ends missing'],[[cut(3,18),cut(6,23)],'split'],[null,'trace missing']
 ]){
  const r=result([],proposals);
  assert.equal(r.events[0].loss,expected);
  assert.equal(r.events[0].proposed,proposals===null?null:false);
 }
 const r=result([cut(6,20)],[cut(0,30),{...cut(3,27),reason:'topic_change'}]);
 const e=r.events[0];
 assert.ok(e.proposed&&!e.alignedProposal&&!e.selected);
 assert.equal(e.tightest.start,3);
 assert.deepEqual(e.tightest.reasons,['topic_change']);
 assert.ok(e.tightest.earlyBy>1&&e.tightest.lateBy>3);
});

test('edits cannot claim the full event using the outer bounds of a gap, reverse cut or a fourth pick',()=>{
 const all=cut(5,23);
 assert.equal(result([{segments:[[5,9],[9,23]]}]).events[0].alignedPick,true);
 for(const segments of [[[5,9],[10,23]],[[9,23],[5,9]]]){
  const r=result([{...all,segments},cut(5,22),cut(6,23),all]);
  assert.equal(r.raw,4);assert.equal(r.top,3);assert.equal(r.events[0].selected,false);
 }
 const r=result([all,all,all],[all]);
 assert.equal(r.repeatedOnly,2);
 assert.ok(r.events[0].alignedProposal&&r.events[0].alignedPick);
});

test('negative windows, missing traces, empty picks and broken jobs have different denominators',()=>{
 const neg=window(2,[]),nr={...run([cut(14,16)]),id:neg.id,fingerprint:neg.fingerprint};
 const r=evaluate([w,neg],[{...run([]),status:'failed'},nr]);
 assert.equal(r.expectedEvents,1);assert.equal(r.expectedControls,3);
 assert.deepEqual(r.errors,[w.id]);assert.equal(r.events.length,0);
 assert.deepEqual(r.controls.map(c=>c.centred),[false,true]);
 assert.deepEqual(r.negativeWindows,[{window:neg.id,selected:true}]);
 assert.throws(()=>evaluate([w],[]),/missing run/);
 assert.throws(()=>evaluate([w],[nr]),/unmatched/);
 assert.throws(()=>result([cut(0,31)]),/interval/);
 assert.throws(()=>result([{segments:[]}]));
});
