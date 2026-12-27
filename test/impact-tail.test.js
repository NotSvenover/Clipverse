'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {review}=require('../lib/impact-tail');

function fixture(){
 const offset=300,cut=8.5*16000,samples=new Float32Array(14*16000);
 samples.fill(.012,cut-2400,cut+1400);
 samples.fill(.14,cut-1280,cut-1120);
 samples.fill(.026,cut-1120,cut+480);
 const sound=Array.from({length:29},(_,i)=>({time:(i+1)*.48,clapping:0,smack:0,music:0,
  gunshot:0,noise:0,static:0,shout:0,scream:0,yell:0,gasp:0}));
 sound[16].clapping=.7;
 const rows=[
  {start:6,end:8.5,timing:'aligned',language:'en',text:'Good try!',
   words:[{text:'Good',start:6.1,end:7},{text:'try!',start:7.3,end:8.34}]},
  {start:8.5,end:9.6,timing:'duration',language:'en',text:'Next question.',
   words:[{text:'Next',start:8.62,end:9},{text:'question.',start:9,end:9.5}]}
 ];
 return {offset,samples,rows,sound,breaks:[],chapters:[],source:{media:{duration:314,audio:true}},
  candidate:{start:1,end:8.5,narrative:{sequence:'comeback'}}};
}
function suppress(...changes){
 for(const change of changes){
  const f=fixture();
  change(f);
  assert.equal(review(f),undefined,String(change));
 }
}

test('a possible clipped sound can suggest replay without moving a cut or quoting speech',()=>{
 const f=fixture(),before=structuredClone(f);
 const note=review(f);
 assert.equal(typeof note,'string');
 assert.match(note,/laatste halve seconde/);
 assert.doesNotMatch(note,/Good|Next|clap|klap|8[.,]5|308/);
 assert.deepEqual(f,before);
 // Include a transient straddling a 10 ms bin.
 f.samples.copyWithin(0,80);
 assert.equal(review(f),note);
});

test('missing evidence, a new attack, a steady sound or an already quiet ending produce no hint',()=>{
 suppress(f=>f.samples.fill(.1),f=>f.samples.fill(0,8.48*16000),
  f=>f.samples.fill(.13,8.52*16000,8.53*16000),f=>f.samples[8.51*16000]=NaN,
  f=>f.samples=f.samples.subarray(0,8.5*16000),f=>f.sound[16].clapping=.1,
  f=>f.sound[17].time+=.2,f=>delete f.sound[17],
  ...['music','gunshot','static','noise','shout','gasp','yell','scream'].map(key=>f=>f.sound[17][key]=.6));
});

test('the source clock, chapters and adjacent private words block even an advisory',()=>{
 suppress(f=>f.breaks.push({start:308.5,end:310}),f=>f.chapters.push({left:8.5,right:8.5}),
  f=>f.rows[0].chapterEnd=true,f=>f.rows[1].chapterStart=true,f=>f.source.liveWindow={},
  f=>f.source.media.duration=308.5,f=>f.source.sensitive=true,f=>f.candidate.privacyReview={},
  f=>f.rows[1].words[1].sensitive=true,f=>f.rows[0].manual=true,f=>f.candidate.locks={captions:true},
  f=>{f.rows[0].text='My code';f.rows[0].words[0].text='My';f.rows[0].words[1].text='code';
   f.rows[1].text='is 1234';f.rows[1].words[0].text='is';f.rows[1].words[1].text='1234';});
 const f=fixture();f.breaks.push({start:8.5,end:9}); // Outside the 300 s block.
 assert.ok(review(f));
});

test('a speech overlap, uncertain word clock or different story is never treated as a release',()=>{
 suppress(f=>f.rows.pop(),f=>f.rows[1].start=8.45,f=>f.rows[1].words[0].start=8.51,
  f=>f.rows[0].words[1].end=8.48,f=>f.rows[1].words[0].estimated=true,
  f=>f.rows[1].words[0].checkText=true,f=>f.rows[0].timing='estimated',
  f=>f.candidate.narrative.sequence='impact',f=>f.candidate.segments=[{start:1,end:8.5}],
  f=>f.candidate.narrative.gaps=[{kind:'audio'}],f=>f.rows[1].words[1].text='different');
});

test('incomplete analysis context and malformed boundaries fail closed',()=>{
 assert.equal(review(),undefined);
 suppress(...['rows','samples','offset','source','sound','chapters','breaks','candidate'].map(k=>f=>delete f[k]),
  f=>f.breaks.push({}),f=>f.chapters.push({left:9,right:8}),f=>f.rows[1].words=[null],
  f=>f.source.media.duration=NaN,f=>f.rows[1].end=Infinity,f=>f.rows[1].words=undefined);
});
