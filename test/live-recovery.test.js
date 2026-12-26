'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const recovery=require('../lib/live-recovery');
const start=Date.parse('2026-07-07T21:59:54Z');
function setup({monitor={},meta={},base=0,opened=start+150000}={}){
 const m={id:'a',url:'https://twitch.tv/Some_One?ignored=yes',capturedSeconds:900,analyzedSeconds:790,...monitor};
 const b={platform:'Twitch',broadcastId:'674350',broadcastStarted:start,...meta};
 const db=new Map();
 const get=(id,kind)=>kind===recovery.kind&&db.get(id);
 const save=(kind,row)=>{assert.equal(kind,recovery.kind);db.set(row.id,structuredClone(row))};
 const track=recovery.session({monitor:m,meta:b,base,opened,save});
 return {m,b,db,get,save,track,list:()=>recovery.list(()=>[...db.values()])};
}
const vod={id:'9827',streamId:'674350',date:new Date(start).toISOString(),duration:8642,login:'some_one'};

test('connection offsets, partial backfill and unfinished tails remain distinct after restart',()=>{
 const f=setup({base:490});
 f.track();assert.deepEqual(f.list(),[]);
 f.m.analysisGaps=[{start:0,end:60},{start:450,end:510},{start:558,end:600}];
 f.track();
 const [a,b]=f.list();
 assert.equal(a.channel,'some_one');assert.equal(a.start,start+(150+68)*1000);
 assert.equal(a.end,start+260000);assert.equal(b.start,start+150000);
 assert.ok(!JSON.stringify([...f.db.values()]).includes('ignored'));
 f.m.analysisGaps=[{start:490,end:510}];
 f.track();
 assert.throws(()=>recovery.locate(a.id,f.get),{archiveCode:'changed'});
 f.track(true);
 assert.equal(f.list().length,2);
 const db=structuredClone(f.db);
 const tail=recovery.locate(f.list()[0].id,id=>db.get(id));
 assert.equal(tail.start,start+450000);
 assert.deepEqual(recovery.rangeFor(tail,vod),{start:420,end:590,mark:null});
 assert.equal(f.m.archiveClock.end,start+560000);
});
test('a late fill removes the warning and a new recorder keeps the real gap between two connections',()=>{
 const f=setup({monitor:{analysisGaps:[{start:500,end:600}]}});
 f.track();assert.equal(f.list().length,1);
 f.m.analysisGaps=[];f.m.analyzedSeconds=900;f.track(true);assert.deepEqual(f.list(),[]);
 const g=setup({monitor:{...f.m,capturedSeconds:950,analyzedSeconds:950},opened:start+1190000,base:900});
 g.track(true);
 assert.equal(g.list().length,1);const [row]=g.list();
 assert.equal(row.reason,'connection');assert.equal(row.end-row.start,140000);
 const other=setup({monitor:{...g.m},opened:start+1590000,meta:{broadcastId:'1111'}});
 other.track(true);assert.deepEqual(other.list(),[]);
});
test('no links for unknown identities or untrusted timestamps',()=>{
 for(const meta of [{platform:'YouTube'},{broadcastId:'login'},{broadcastId:''},{broadcastId:null}])
  assert.equal(setup({meta}).track,undefined);
 assert.equal(setup({monitor:{url:'https://example.com/a'}}).track,undefined);
 assert.equal(setup({opened:NaN}).track,undefined);
 assert.throws(()=>recovery.locate('invalid',()=>assert.fail()),{archiveCode:'changed'});
});
test('select a unique matching stream using Amsterdam start day across midnight',async()=>{
 const f=setup();f.track(true);
 const id=f.list()[0].id;
 const find=rows=>recovery.preview(id,{get:f.get,catalog:(target,opts,used,signal,{list})=>{
  assert.equal(target.name,'some_one');assert.equal(opts.date,'2026-07-07');assert.equal(list,true);return rows;
 }});
 const correct=await find([{...vod,id:'1111',streamId:'123'},vod]);
 assert.equal(correct.id,'9827');assert.deepEqual(correct.range,{start:910,end:1080,mark:null});
 const opts={mode:'gaps',targets:[{id:'9827'}],from:910,to:1080};
 recovery.verify(id,opts,correct,f.get);
 for(const edit of [{mode:'full'},{from:0},{to:1100},{targets:[{id:'1111'}]}])
  assert.throws(()=>recovery.verify(id,{...opts,...edit},correct,f.get),{archiveCode:'changed'});
 for(const other of [{streamId:null},{login:'unrelated'},{streamId:'123'},{id:'invalid'}])
  await assert.rejects(find([{...vod,...other}]),{archiveCode:'identity'});
 await assert.rejects(find([vod,{...vod,id:'1111'}]),{archiveCode:'identity'});
 await assert.rejects(find([{...vod,date:new Date(start+39000).toISOString()}]),{archiveCode:'clock'});
 await assert.rejects(find([{...vod,duration:1040}]),{archiveCode:'incomplete'});
 f.m.analyzedSeconds=900;f.track(true);
 await assert.rejects(find([vod]),{archiveCode:'changed'});
});
