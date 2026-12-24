const test=require('node:test'),assert=require('node:assert/strict');
const {select,variants}=require('../lib/platform-edit');
const {trial,measurement}=require('../lib/shorts-trial');
test('pair uses complete story, only once per creator',()=>{
 const source={id:'a',creator:'Ron',media:{duration:55}};
 const rows=['Open the door!','Ron!','Let him in!','Get in!'].map((text,i)=>({text,start:10+i*12,end:11+i*12}));
 const result=select([{source,rows},{source:{...source,id:'b'},rows}]);
 assert.equal(result.length,1);
 const [short,long]=result[0].clips;
 assert.ok(short.start>long.start);
 assert.ok(long.editorial.at<long.end-long.start);
 assert.equal(select([{source,rows}],[short]).length,0);
 assert.equal(select([{source,rows:rows.slice(0,2)}]).length,0);
});
test('independent versions preserve cuts, borrow adjacent context, discard exports',()=>{
 const clip={id:'a',start:5,end:15,segments:[{start:5,end:8},{start:10,end:15}],export:{},captions:[]};
 const [t,y]=variants(clip,[{start:2,end:4.9,text:'What happened?'}]);
 assert.equal(t.start,5);assert.equal(y.start,2);assert.equal(y.segments[1].start,10);
 assert.equal(y.export,undefined);assert.equal(clip.segments[0].start,5);assert.notEqual(t.id,y.id);
});
test('empty reach and a measured zero are distinct',()=>{
 const video='12345678901';
 assert.throws(()=>measurement({video,shown:''}));
 assert.equal(measurement({video,shown:0}).stayed,null);
 assert.equal(measurement({video,shown:120,stayed:'0'}).stayed,0);
 assert.throws(()=>measurement({video,shown:120,stayed:101}));
});
test('Amsterdam trial excludes overnight slots and duplicate IDs',()=>{
 const rows=[1,4,5,6].map(h=>({platform:'YouTube',status:'studio',videoId:'v',at:'2026-12-24T0'+h+':00:00Z'}));
 assert.deepEqual(trial(rows,'2026-12-24'),{count:1,available:1});
});
test('local title sample has a transparent perimeter',()=>{
 const layers=require('../lib/title-reference').palette(Buffer.alloc(30000,255));
 assert.equal(layers[0].color,'FFFFFF');assert.doesNotMatch(layers[0].shape,/m 0 0 /);
});
