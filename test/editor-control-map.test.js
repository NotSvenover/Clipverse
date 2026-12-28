'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {groups,elements,isProtected}=require('../public/versions');
const {snapshot,restore}=require('../lib/versions');

test('every settings field has one restorable owner in the editor',()=>{
 const html=fs.readFileSync(require.resolve('../public/index.html'),'utf8');
 const controls=[...html.matchAll(/data-setting="([^"]+)"/g)].map(m=>m[1]);
 assert.ok(controls.includes('review')&&controls.includes('hook')&&controls.includes('captionSize'));
 const fields=Object.values(groups).flat();
 assert.equal(new Set(fields).size,fields.length);
 assert.deepEqual(controls.filter(name=>!fields.includes(name)),[]);
 assert.deepEqual(Object.keys(elements).sort(),['all',...Object.keys(groups)].sort());
});

test('each field round-trips independently of the other groups and respects its lock',()=>{
 // Exercise the document boundary. The browser test supplies validated media.
 for(const [owner,fields] of Object.entries(groups)){
  for(const field of fields){
   const current={revision:8,layout:'fit',start:1,end:3,review:'pending',hook:'New',
    captions:[{text:'Manual'}],locks:{},export:{file:'existing.mp4'},editorialFeedback:{verdict:'yes'}};
   const earlier={...current,review:'approved',hook:'Old',captions:[{text:'Automatic'}]};
   // Keep the frame clock compatible with manual tracking points.
   if(field==='stageTrack')current.layout=earlier.layout='track';
   earlier[field]={saved:field};
   const saved=snapshot(earlier);
   const restored=restore(current,saved,owner);
   assert.deepEqual(restored[field],earlier[field],field);
   assert.notEqual(restored[field],saved[field],field);
   for(const [key,value] of Object.entries(current)){
    if(key!=='revision'&&!fields.includes(key))assert.deepEqual(restored[key],value,field+' changed '+key);
   }
   const locked={...current,locks:{[owner]:true}};
   assert.ok(isProtected(locked,field),field);
   assert.throws(()=>restore(locked,saved,owner),{status:409});
   assert.deepEqual(restore(locked,saved,owner,true)[field],saved[field]);
  }
 }
});
