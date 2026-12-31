'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const media=require('../lib/media');
const scan=require('../lib/screen-words');
const {layerName}=require('../public/layers');

test('4K chat samples the preferred moments within one bounded decode',async t=>{
 const calls=[];
 t.mock.method(media,'run',async(args,_,limit)=>{
  const arg=key=>Number(args[args.indexOf(key)+1]);
  calls.push({start:arg('-ss'),frames:arg('-frames:v'),limit});
  // An incomplete decode must never proceed to OCR.
  return {data:Buffer.alloc(0)};
 });
 const times=[10,11,13,14,10,15,12,8,7];
 const read=width=>scan({file:'fixture'},times,{width,height:400,tile:600,columns:[0,width-600]},null,assert.fail);
 await read(3840);
 await read(1920);
 await read(30000);
 assert.deepEqual(calls,[
  {start:10,frames:6,limit:3840*400*3*6},
  {start:7,frames:8,limit:1920*400*3*8}
 ]);
 assert.ok(calls.every(c=>c.limit<=32e6));
});

test('the editor distinguishes a confirmation dialog, a chat message and a moving replay',()=>{
 const freeze={kind:'replay',freeze:true};
 assert.equal(layerName({...freeze,editorial_reason:'source_confirmation'}),'Bevestigingsvenster');
 assert.equal(layerName({...freeze,editorial_reason:'source_chat'}),'Chatbericht');
 assert.equal(layerName(freeze),'Chatbericht');
 assert.equal(layerName({kind:'replay'}),'Herhaling');
});
