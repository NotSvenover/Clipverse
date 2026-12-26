'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const speech=require('../lib/speech-parts');
const {montageCaptions}=require('../lib/short-captions');
const parts=[{start:0,end:5},{start:720,end:725},{start:5,end:8}];
const raw={segments:parts,start:0,end:725};
const cue=(start,end,text)=>({start,end,text,language:'en',timing:'estimated'});
test('180 seconds includes only the footage in the montage and adjacent splits share context',()=>{
 assert.deepEqual(speech.ranges(raw),parts);
 const cuts=[{start:1,end:3},{start:3,end:9},{start:22,end:26}];
 assert.deepEqual(speech.ranges({segments:cuts,start:1,end:26}),[{start:1,end:9},{start:22,end:26}]);
 assert.equal(cuts[0].end,3);
 assert.deepEqual(speech.ranges({start:0,end:180}),[{start:0,end:180}]);
 assert.equal(speech.ranges({start:0,end:200}),undefined);
 assert.equal(speech.ranges({start:1,end:20,segments:cuts}),undefined);
 assert.equal(speech.ranges({start:1,end:728,segments:[{start:1,end:111},{start:640,end:728}]}),undefined);
});
test('sync preserves the source order, captions in the gap, crossing cues, measured times and manual edits',async()=>{
 const cues=[cue(0,1,'Intro'),cue(1,2,'Then'),cue(4,6,'Across'),cue(6,7,'Already'),cue(7,8,'My edit'),cue(100,103,'Gap'),cue(720,721,'Late')];
 cues[3].timing='aligned';cues[4].manual=true;
 const warnings=[],calls=[];
 const result=await speech.synchronize(cues,parts,async(rows,p)=>{
  calls.push(p);
  return rows.map(c=>({...c,timing:'aligned'}));
 },warnings);
 assert.deepEqual(calls,parts.slice(0,2));
 assert.deepEqual(result.map(c=>c.text),cues.map(c=>c.text));
 for(const index of [2,3,4,5])assert.equal(result[index],cues[index]);
 for(const index of [0,1,6])assert.equal(result[index].timing,'aligned');
 assert.equal(warnings.length,1);
});
test('new text reads each retained range once and reuses decoded audio for measurements',async()=>{
 const calls=[],order=[];
 const read=async(a,b)=>{calls.push([a,b]);return {a,b}};
 const decode=async sample=>[cue(0,1,String(sample.a))];
 const align=async(rows,sample)=>{
  assert.equal(Number(rows[0].text),sample.a);
  order.push(sample.a);
  return rows.map(c=>({...c,timing:'aligned',words:[{text:c.text,start:.3,end:.7}]}));
 };
 const captions=await speech.transcribe(parts,read,decode,align);
 assert.deepEqual(calls,[[0,5],[720,725],[5,8]]);
 assert.deepEqual(order,[0,720,5]);
 assert.deepEqual(captions.map(c=>[c.start,c.words[0].start]),[[0,.3],[5,5.3],[720,720.3]]);
 const mixed=montageCaptions({...raw,captions});
 assert.deepEqual(mixed.map(r=>[r.text,r.start]),[['0',0],['720',5],['5',10]]);
});
test('a late recognizer token cannot invert the clock, estimates remain untrusted',async()=>{
 const rows=await speech.transcribe([{start:9,end:10}],async()=>[],async()=>[{
  text:'Some words',start:0,end:1.02,timing:'aligned',words:[
   {start:.05,end:.85,text:'Some'},{start:1.005,end:1.02,text:'words'}]}]);
 assert.equal(rows[0].end,10);
 assert.equal(rows[0].timing,'estimated');
 assert.equal(rows[0].words,undefined);
});
test('cancellation stops before decoding any subsequent part',async()=>{
 const ac=new AbortController();
 let count=0;
 await assert.rejects(speech.transcribe(parts,async()=>[],async()=>{count++;ac.abort();return []},null,ac.signal),{name:'AbortError'});
 assert.equal(count,1);
});
