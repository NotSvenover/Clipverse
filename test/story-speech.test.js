'use strict';
const assert=require('node:assert/strict');
const test=require('node:test');
const {missingSpeech,reviewSpeech,checkedAudio}=require('../lib/short-captions');
const {inspectTimeline}=require('../lib/preflight');
const {snapshot}=require('../lib/versions');
const span=(start,end)=>({start,end});
const audio=(a,b)=>({...span(a,b),kind:'audio'});
const first=span(38.24,45.84);
const parts=[span(28.32,56.69)],gaps=[audio(38.24,45.84)];
const words=[{...span(48.12,48.69),text:'The kid?',words:[{...span(48.12,48.42),text:'The'},{...span(48.42,48.69),text:'kid?'}]}];
const doc={captions:words,segments:parts};

test('a leading audio gap before the very first cue can be heard without guessing speech from movement',()=>{
 const mixed=[...gaps,...gaps,{kind:'action',...span(30,34)},audio(42,43),audio(-2,39),audio(70,80),null];
 assert.deepEqual(missingSpeech(words,mixed,parts),[first]);
 assert.deepEqual(missingSpeech([],gaps,parts),[first]);
 assert.deepEqual(missingSpeech([],[],parts),[]);
 assert.deepEqual(missingSpeech([],[{...first,kind:'action'}],parts),[]);
 assert.deepEqual(missingSpeech(words,gaps,parts,[],[first]),[]);
});
test('existing and manually corrected words win, while editing order and trim boundaries determine the remaining intervals',()=>{
 const captions=[{...span(39,40),text:'Hi',manual:true},{...span(44,55),text:'Hello'}];
 const split=[span(43,54),span(30,41)];
 assert.deepEqual(missingSpeech(captions,gaps,split),[span(43,44),span(38.24,39),span(40,41)]);
 assert.deepEqual(missingSpeech(captions,gaps,parts,[span(39.8,43.9)]),[span(38.24,39)]);
 const extended=[span(38,40),span(40,44)];
 assert.deepEqual(missingSpeech([],gaps,extended),[span(38.24,40),span(40,44)]);
 assert.equal(reviewSpeech({...doc,segments:split},gaps,first,'Yes'),undefined);
});
test('confirming a non-speech range never suppresses unchecked stretches and has a restorable history',()=>{
 const skipped=reviewSpeech(doc,gaps,first,null,span(39,45));
 assert.deepEqual(skipped,{checkedSpeech:[span(39,45)]});
 assert.deepEqual(missingSpeech(words,gaps,parts,skipped.checkedSpeech),[span(38.24,39),span(45,45.84)]);
 const next=reviewSpeech({...doc,...skipped},gaps,span(38.24,39),null);
 assert.deepEqual(next,{checkedSpeech:[span(38.24,45)]});
 assert.deepEqual(snapshot(next).checkedSpeech,next.checkedSpeech);
 assert.equal(snapshot(doc).checkedSpeech,undefined);
 assert.equal(reviewSpeech({...doc,...next},gaps,first,'Too late'),undefined);
});
test('the source interval can be captioned by hand without retiming a neighbour or manufacturing individual word times',()=>{
 const before=structuredClone(doc);
 const approved=reviewSpeech(doc,gaps,first,' Hey! ',span(40,40.5));
 assert.equal(approved.index,0);
 assert.deepEqual(approved.captions[0],{...span(40,40.5),text:'Hey!',manual:true});
 assert.equal(approved.captions[1],words[0]);
 assert.deepEqual(doc,before);
 assert.deepEqual(missingSpeech(approved.captions,gaps,parts),[span(38.24,40),span(40.5,45.84)]);
 for(const bad of [span(38.1,39),span(41,47),span(41,41),span(41,41.01)])assert.equal(reviewSpeech(doc,gaps,first,'Hey!',bad),undefined);
 assert.equal(reviewSpeech(doc,gaps,first,'  '),undefined);
 assert.equal(reviewSpeech({...doc,locks:{captions:true}},gaps,first,'Hey!'),undefined);
});
test('invalid or out of scope review receipts cannot hide other source material',()=>{
 for(const bad of [null,{},'x',[{}],[span(38,41)],[span(40,40)],[span(41,Infinity)],Array(501).fill(first)])
  assert.equal(checkedAudio(bad,gaps),undefined);
 assert.deepEqual(checkedAudio([],undefined),[]);
 assert.equal(checkedAudio([first],[{...first,kind:'action'}]),undefined);
 assert.deepEqual(checkedAudio([{...first,extra:true},first],gaps),[first]);
});
test('review and export checks refer to the same partial gap even after speed and order changes',()=>{
 const c={captions:words,narrative:{gaps},export:{sourceSegments:[span(55,56),span(42,50)],speed:2}};
 const checks=patch=>inspectTimeline({...c,...patch},{audio:true,duration:4.5},[]).findings.filter(x=>x.check==='captions');
 assert.equal(checks({}).length,1);
 assert.equal(checks({})[0].start,.5);
 assert.ok(Math.abs(checks({})[0].end-2.42)<.01);
 assert.deepEqual(checks({checkedSpeech:[span(42,45.84)]}),[]);
 assert.deepEqual(checks({hideCaptions:true}),[]);
});
