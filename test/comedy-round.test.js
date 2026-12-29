const test=require('node:test');
const assert=require('node:assert/strict');
const {planRound}=require('../lib/comedy-round');
const row=(id,creator=id)=>({source:{id,creator},picks:Array.from({length:7},(_,i)=>({score:80-i,start:10*i,end:10*i+9,captions:[{text:id+' '+i+' one two three four five six seven'}]}))});
test('round exhausts independent candidates beyond four per video and fifteen total',()=>{
 const plan=planRound(['a','b','c','d','e'].map(id=>row(id)));
 assert.deepEqual(plan.map(r=>r.picks.length),[7,7,7,7,7]);
});
test('same creator aliases share the ranking without discarding unique moments',()=>{
 assert.deepEqual(planRound([row('a','KSI+'),row('b','KSI Live')]).map(r=>r.picks.length),[7,7]);
});
test('skip repeats, overlap and weak moments, reserve one unindexed slot',()=>{
 const a=row('a'),b=row('b');
 a.picks=a.picks.slice(0,2);a.picks[1].start=5;
 b.picks=[a.picks[0],{score:57}];
 assert.deepEqual(planRound([a,b,{source:{creator:'Core',id:'c'}}]).map(r=>[r.source.id,r.picks.length]),[['a',1],['c',1]]);
});
