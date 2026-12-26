'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {inspect,suggest}=require('../public/reaction-interval');
const {placement}=require('../lib/cutaways');
const {montageCaptions}=require('../lib/short-captions');
const asset={id:'local:dog',tags:['dog'],file:'fixture.mp4'};
const cue={start:11,end:12,text:'A dog!',words:[{text:'A',start:11,end:11.35},{text:'dog!',start:11.4,end:12}]};
const clip={cutaway:{id:asset.id,tag:'dog'},peak:11,layout:'blur',captions:[cue],start:10,end:15};
const online={...clip,cutaway:{id:'tenor:fixture',seek:.2,length:1.1,after:11}};
test('a split marker inside one word preserves the word, the automatic reaction and the source edit',()=>{
 const segments=[{start:10,end:11.6},{start:11.6,end:15}];
 const before=structuredClone(segments);
 for(const doc of [clip,online]){
  assert.deepEqual(inspect({...doc,segments}),inspect(doc));
  assert.deepEqual(montageCaptions({...doc,segments}),montageCaptions({...doc,segments:[{start:10,end:15}]}));
 }
 assert.deepEqual(placement({...clip,segments},[asset]),placement(clip,[asset]));
 assert.deepEqual(segments,before);
});
test('a reaction follows its own line through a reorder and speed change, manual placement stays on the final clock',()=>{
 const doc={...online,segments:[{start:24,end:28},{start:10,end:16}],speed:2};
 assert.deepEqual(inspect(doc).interval,{at:3.04,length:1.1,web:true,seek:.2});
 assert.equal(suggest({...doc,cutaway:clip.cutaway}).interval.at,2.75);
 assert.deepEqual(inspect({...doc,cutawayStart:2,cutawayLimit:.9}).interval,{at:2,length:.9,web:true,seek:.2});
 assert.match(inspect({...doc,cutawayStart:5.5}).warning,/buiten/);
 const flat={...online,start:0,end:5,captions:[],reactionPlan:suggest(doc)};
 assert.deepEqual(inspect(flat),inspect(doc));
});
test('trimming out the trigger never transfers its picture to a repeated word or across an unrelated scene',()=>{
 const captions=[cue,{...cue,start:20,end:21}];
 for(const c of [clip,online]){
  const doc={...c,captions,segments:[{start:13,end:22}]};
  assert.match(inspect(doc).warning,/ingekort/);
  assert.match(inspect({...doc,segments:[{start:10,end:12},{start:18,end:22}]}).warning,/ruimte/);
  assert.deepEqual(inspect({...doc,hideCutaway:true}),{});
  assert.equal(placement(doc,[asset]),undefined);
  assert.match(inspect({...doc,layout:'camera'}).warning,/9:16/);
 }
});
