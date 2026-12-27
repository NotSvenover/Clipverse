'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const cut=require('../public/cut-order');
const editor=fs.readFileSync(path.resolve(__dirname,'../public/editor.js'),'utf8');
const range=(from,to)=>{
 const a=editor.indexOf(from),b=editor.indexOf(to,a+1);
 assert.ok(a>=0&&b>a);return editor.slice(a,b);
};
// Exercise the actual editor event handlers with a commit that may decline
// a protected edit. The variable-rate browser fixture checks DOM validity.
function fixture(allow,index=1){
 const inputs={'#segmentStart':{},'#segmentEnd':{}},seeked=[];
 const current={doc:{segments:[{start:10,end:15},{start:1.123,end:5.456},{start:7,end:9}]}};
 const api=new Function('current','selectedPart','$','cvCut','allow','seeked',String.raw`
 const clamp=(n,lo,hi)=>Math.max(lo,Math.min(hi,n));
 const activeDraft=()=>current.doc,srcInfo=()=>({duration:20}),durationOf=cvCut.durationOf;
 const seek=n=>seeked.push(n),showWindow=()=>{},paintTimeline=()=>{},sourcePosition=()=>3;
 const editDoc=change=>{const next=structuredClone(current.doc);change(next);if(allow)current.doc=next};
 ${range('function edgeValue(','function pointerTime(')}
 ${range("for(const [id,edge] of [['#segmentStart'","$('#undoEdit').onclick=")}
 return {splitEdit,removeEdit,get part(){return selectedPart}};
 `)(current,index,id=>inputs[id],cut,allow,seeked);
 const edit=(edge,value)=>{
  const el=inputs['#segment'+edge];
  el.valueAsNumber=value;el.value=String(value);el.onchange({target:el});return Number(el.value);
 };
 return {current,api,edit,seeked};
}
test('number edits use the same millisecond precision as the pointer and respect adjacent source intervals',()=>{
 const {current,edit,seeked}=fixture(true);
 assert.equal(edit('Start',1.1237),1.124);
 assert.equal(edit('End',6.891),6.891);
 assert.equal(edit('End',8),7);
 assert.deepEqual(current.doc.segments[1],{start:1.124,end:7});
 assert.deepEqual(seeked,[1.124,6.891,7]);
});
test('a rejected trim restores the old displayed boundaries and leaves playback alone',()=>{
 const {current,edit,seeked}=fixture(false);
 const saved=structuredClone(current.doc);
 assert.equal(edit('Start',2.123),1.123);
 assert.equal(edit('End',6.21),5.456);
 assert.equal(edit('Start',NaN),1.123);
 assert.deepEqual(seeked,[]);
 assert.deepEqual(current.doc,saved);
});
test('a cancelled split or removal keeps the selected part in playback order',()=>{
 const {api,current}=fixture(false,2);
 api.removeEdit();assert.equal(api.part,2);
 const second=fixture(false,0);second.api.splitEdit();assert.equal(second.api.part,0);
 assert.equal(current.doc.segments.length,3);
 assert.deepEqual(current.doc,second.current.doc);
 const good=fixture(true,0);good.api.splitEdit();
 assert.equal(good.api.part,2);assert.equal(good.current.doc.segments[2].start,3);
});
