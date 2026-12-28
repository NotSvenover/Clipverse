'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');

function fixture(){
 const server=fs.readFileSync(require.resolve('../server.js'),'utf8');
 const body=server.slice(server.indexOf('async function syncWords('),server.indexOf('async function illustratedStory(')).trim();
 const steps=[],fn=label=>rows=>{steps.push(label);return rows};
 const services={
  './lib/selected-speech':{recover:async(rows,samples,start)=>{
   assert.equal(start,0);
   assert.equal(samples.length,2);
   steps.push('selected');
   return rows;
  }},
  './lib/quiet-fragments':{mark:(rows,samples,start)=>{
   assert.equal(start,0);
   assert.equal(samples.length,2);
   steps.push('gaps');
   return require('../lib/quiet-fragments').mark(rows,samples,start);
  }},
  './lib/alignment':{canAlign:()=>true,alignAutomatic:fn('auto'),alignAutomaticStory:fn('story')},
  './lib/story-onset':{
   readFrom:start=>start,
   clock:async({captions,start,samples,align=fn('ordinary')})=>({rows:await align(captions),start,samples})
  },
  './lib/speech-names':{match:(rows,title,samples,at,signal,align)=>{steps.push('spelling');return align(rows)}}
 };
 const media={run:()=>{steps.push('audio');return {}},audioFeatures:()=>({samples:new Float32Array(2)})};
 const route=vm.runInNewContext('('+body+')',{require:k=>services[k],media},{timeout:2000});
 const rows=[{text:'Yes!',start:0,end:1}];
 return async candidate=>{
  const warnings=[];
  const actual=await route(rows,{media:{audio:true}},0,1,undefined,warnings,undefined,candidate);
  assert.equal(actual,rows);
  assert.deepEqual(warnings,[]);
  return steps;
 };
}
test('protected captions skip audio decoding and alignment even on story candidates',async()=>{
 for(const narrative of [false,true])assert.deepEqual(await fixture()({narrative,locks:{captions:true}}),[]);
});
test('held speech uses the continuous creation path only, with source spelling on stories',async()=>{
 assert.deepEqual(await fixture()(),['audio','ordinary']);
 assert.deepEqual(await fixture()({segments:[{start:0,end:1}],narrative:true}),['audio','ordinary']);
 assert.deepEqual(await fixture()({segments:[]}),['audio','auto','selected','gaps']);
 for(const skip of [{fastLive:true},{monitorId:'live'},{sensitive:true},{privacyReview:true}]){
  assert.deepEqual(await fixture()(skip),['audio','auto','gaps']);
 }
 assert.deepEqual(await fixture()({narrative:{}}),['audio','spelling','story','selected','gaps']);
});
