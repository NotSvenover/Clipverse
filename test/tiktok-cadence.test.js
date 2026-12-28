'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const time=require('../public/plan-time');
const {reserved,guard,fromRows}=require('../lib/tiktok-cadence');
const {trial}=require('../lib/shorts-trial');
const day='2026-12-29T',ms=t=>time.options(day+t)[0];
test('TikTok slots enforce elapsed hours across midnight and DST in both directions',()=>{
 const at=ms('00:10');
 for(const sign of [-1,1]){
  assert.match(time.conflict(at,[at+sign*10799999]),/3 uur/);
  assert.equal(time.conflict(at,[at+sign*10800000]),'');
 }
 const morning=time.options('2027-03-28T04:30')[0];
 assert.match(time.conflict(morning,time.options('2027-03-28T01:30')),/3 uur/);
 assert.equal(time.conflict(time.options('2027-10-31T03:30')[0],time.options('2027-10-31T01:30')),'');
});
test('four including night, independently from Shorts, cancellations and duplicate receipts',()=>{
 const rows=['00:00','04:00','11:00','15:00'].map((t,i)=>({platform:'TikTok',status:'studio',videoId:String(i),at:new Date(ms(t)).toISOString()}));
 rows.push({...rows[0]},{...rows[0],platform:'YouTube'},{...rows[0],status:'cancelled',videoId:'5'});
 assert.equal(fromRows(rows).length,4);
 assert.deepEqual(trial(rows,day.slice(0,10),'TikTok'),{available:0,count:4});
 assert.match(time.conflict(ms('19:00'),fromRows(rows)),/vier/);
 assert.equal(time.conflict(ms('19:00'),fromRows(rows.slice(1,4))),'');
 const jobs=rows.slice(0,4).map(r=>({platform:'tiktok',at:Date.parse(r.at)}));
 assert.throws(()=>guard(null,jobs,ms('20:00')),/vier/);
 jobs[0].retryable=true;
 assert.equal(reserved(null,jobs).length,3);
 assert.doesNotThrow(()=>guard(null,jobs,ms('20:00')));
});
test('TikTok distributes new drafts without moving a manually reserved slot or changing YouTube defaults',()=>{
 const times=time.tiktok.times,days=[0,1,2,3,4,5,6];
 const next=time.slots(['a','b','c','d','e'],days,times,[],ms('07:00'),[]);
 assert.deepEqual([...next.values()],[...times.map(t=>day+t),'2026-12-30T13:15']);
 assert.equal(time.slots(['a'],days,times,[],ms('07:00'),[ms('14:00')]).get('a'),day+'19:45');
 assert.equal(time.slots(['a'],days,['19:00'],[],ms('07:00')).get('a'),day+'19:00');
});
