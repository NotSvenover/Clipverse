'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {tiktokReach,summarize,recentChange,compare}=require('../lib/evidence');

const publishedAt='2025-11-07T04:30:00Z';
const reading=(min,views,extra={})=>({
 at:new Date(Date.parse(publishedAt)+min*60000).toISOString(),
 visibility:'public',eligibility:'noNotice',views,...extra
});
const one=(video,snapshots,extra={})=>summarize({
 video,snapshots,publishedAt,platform:'tiktok',withoutExport:true,...extra
});
const report=(rows,h=1)=>tiktokReach(rows).reports.find(r=>r.h===h);

test('follows per 1000 views use only paired values at the chosen age and do not train on them',()=>{
 const a=one('a',[reading(71*60,400,{followers:6}),reading(72*60,500,{followers:2,excluded:{followers:1}})]);
 const b=one('b',[reading(72*60,1500,{followers:0,excluded:{followers:0}})]);
 const unknown=one('c',[reading(71*60,400,{followers:1}),reading(72*60,800)]);
 const rows=[a,a,b,unknown,one('x',[reading(72*60,10,{followers:4,eligibility:'restricted'})]),
  one('yt',[reading(72*60,200,{followers:10})],{platform:'youtube'})];
 const original=structuredClone(rows);
 const r=report(rows,72);
 assert.deepEqual(r.follows,{n:2,views:2000,followers:2,per1000:1,adjustedPer1000:.5});
 assert.deepEqual(r.readings.map(s=>s.followersPer1000),[4,0,null]);
 assert.equal(report(rows,24).follows,undefined);
 assert.deepEqual(original,rows);
 assert.deepEqual(compare(rows),[]);
});
test('no denominator or incomplete exclusions are not reported as zero conversion',()=>{
 const rows=[one('1',[reading(60,0,{followers:0})]),one('2',[reading(60,10,{followers:11})]),
  one('3',[reading(60,9,{followers:-1})]),one('4',[reading(60,9,{followers:1.2})])];
 assert.equal(report(rows).follows,undefined);
 rows.push(one('5',[reading(60,125,{followers:1})]));
 assert.deepEqual(report(rows).follows,{n:1,views:125,followers:1,per1000:8,adjustedPer1000:null});
});

test('First hour uses one observed count per public upload, separates unknown traffic and reported zero',()=>{
 const first=one('a',[reading(61,14,{forYou:0}),reading(56,12,{forYou:100})]);
 const flat=one('b',[reading(60,0,{eligibility:'unknown'})]);
 const delayed=one('c',[reading(91,16)]);
 const earliest=one('d',[reading(30,8),reading(58,13),reading(62,19,{forYou:90})]);
 const rows=[first,flat,delayed,earliest,first,one('a',[reading(60,900)],{platform:'youtube'}),one('zz',[reading(60,900)],{platform:'instagram'})];
 const original=structuredClone(rows);
 assert.equal(tiktokReach(rows).total,4);
 const {readings,...totals}=report(rows);
 assert.deepEqual(readings.map(s=>s.views),[19,14,0]);
 assert.deepEqual(totals,{h:1,reported:3,restricted:0,unusable:0,unknown:1,zero:1,feed:1,sourceUnknown:1,views:14});
 assert.equal(report(rows,.5).views,8);
 assert.equal(report(rows,6).views,null);
 assert.deepEqual(rows,original);
 assert.deepEqual(compare(rows),[]);
});

test('Do not rescue bad or restricted histories with other nearby counts or a later clean-looking screen',()=>{
 const rows=[
  one('a',[reading(60,800),reading(200,805,{eligibility:'restricted'})]),
  one('b',[reading(60,5,{appeal:'granted'})]),
  one('c',[reading(60,15,{visibility:'private'})]),
  one('d',[reading(60,0,{visibility:'processing'})]),
  one('e',[reading(60,75),reading(66,72)]),
  one('f',[reading(60,null),reading(61,3)]),
  one('g',[reading(60,3)]),
  one('g',[reading(60,3)],{publishedAt:'2025-11-07T04:31:00Z'}),
  one('h',[reading(60,0,{forYou:25})]),
  one('i',[reading(60,8,{period:'7d'})]),
  one('j',[reading(60,8)],{publishedAt:null})
 ];
 const r=report(rows);
 assert.equal(r.reported,0);
 assert.equal(r.restricted,2);
 assert.equal(r.unusable,6);
 assert.equal(r.views,null);
 assert.equal(rows.every(p=>recentChange(p)===null),true);
});

test('Half-hour measurement tolerance is inclusive to the millisecond and late tolerance stays capped',()=>{
 const delta=1/60000;
 const near=[27-delta,27,33,33+delta].map((n,i)=>one('v'+i,[reading(n,i)]));
 assert.equal(report(near,.5).reported,2);
 assert.equal(report(near,.5).views,1.5);
 const late=[45*60-delta,45*60,51*60,51*60+delta].map((n,i)=>one('l'+i,[reading(n,i)]));
 assert.equal(report(late,48).reported,2);
});

test('Two actual readings describe only the recent interval. A flat counter is distinct from missing data',()=>{
 const rows=[reading(52,101),reading(65,107),reading(140,107)];
 assert.deepEqual(recentChange(one('a',[rows[1],rows[0]])),{elapsed:780000,from:101,to:107});
 assert.deepEqual(recentChange(one('b',rows)),{elapsed:4500000,from:107,to:107});
 for(const extra of [{period:'7d'},{visibility:'processing'},{views:null},{appeal:'pending'},{views:95},{eligibility:'restricted'}])
  assert.equal(recentChange(one('c',[...rows,reading(150,129,extra)])),null);
 assert.equal(recentChange(one('d',rows,{platform:'youtube'})),null);
 assert.equal(recentChange(one('e',[reading(30,0),reading(30,13)])),null);
 assert.equal(recentChange(one('f',[reading(30,0)])),null);
});

test('Age comparison shows the matched reading with independent total and corrected like rates',()=>{
 const rows=[
  one('a',[reading(61,100,{likes:17,watch:4.7,drop:1}),reading(65,105,{likes:20,excluded:{likes:0}})]),
  one('b',[reading(60,80,{likes:16,excluded:{likes:2}})]),
  one('c',[reading(60,100,{likes:0,excluded:{likes:0}})]),
  one('d',[reading(60,100,{likes:5,excluded:{likes:6}})]),
  one('e',[reading(60,100)]),one('f',[reading(60,0,{likes:0})]),
  one('g',[reading(60,2,{likes:5})]),
  one('hidden',[reading(60,2,{eligibility:'restricted'})])
 ];
 const {readings}=report(rows);
 assert.deepEqual(readings.map(s=>[s.video,s.likesPer100,s.correctedPer100]),[
  ['a',17,null],['b',20,17.5],['c',0,0],['d',5,null],['e',null,null],['f',null,null],['g',null,null]
 ]);
 assert.equal(readings[0].watch,4.7);
 assert.equal(readings[0].drop,1);
 assert.equal(readings[1].watch,null);
 assert.equal(readings[1].drop,null);
 assert.equal(readings[1].likes,16);
});
