'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {build}=require('../lib/story-edit');
const {montageCaptions}=require('../lib/short-captions');
const {durationOf}=require('../lib/editor');
function cue(start,text){
 return {start,end:start+1.9,text,words:[{text,start:start+.08,end:start+1.8}]};
}
function example(){
 return {start:20,end:46,peak:38,preset:'viral-streamer',layout:'viral',captionStyle:'claugh',
  narrative:{episode:'call-answer'},captions:[
  'Blue versus red.', 'Ages ago.', 'Think people would watch?', 'I think so.',
  'Do I have his number?', 'Let me call him.', 'Wait, he is at the stadium?',
  'Hello?', 'Are the Reds playing?', 'Yes!', 'So this was scripted?', 'No, it was not scripted.', 'Bye.'
 ].map((text,i)=>cue(20+i*2,text))};
}
const tail=()=>[cue(46,'Oh wait, he is at the stadium right now?'),cue(48,'Nobody told me.'),cue(50,'Did he just leak?'),cue(52,'Did Joe just leak?'),cue(54,'Next box.')];
const o={duration:120};
test('remove only pre-call chatter and a repeated recap, retain the denial and immediate reaction',()=>{
 const c=example(),original=structuredClone(c);
 const p=build(c,tail(),o);
 assert.deepEqual(p.segments,[{start:20,end:21.9},{start:28,end:46},{start:50,end:53.9}]);
 const lines=montageCaptions(p).map(r=>r.text);
 assert.equal(p.storyEdit.cuts,2);
 assert.equal(p.storyEdit.extra,true);
 assert.ok(Math.abs(p.storyEdit.turnAt-11.9)<1e-6);
 assert.ok(durationOf(p)<durationOf(c));
 assert.deepEqual(lines.slice(-5),['So this was scripted?','No, it was not scripted.','Bye.','Did he just leak?','Did Joe just leak?']);
 assert.deepEqual(c,original);
});
test('leave the lead intact when the omitted words change meaning or the cut crosses speech',()=>{
 for(const patch of [{text:'This was a prank.'},{text:'That is unconfirmed.'},{chapterEnd:true},{manual:true},{words:[{start:21.7,end:22.3,text:'No.'}]}]){
  const c=example();
  Object.assign(c.captions[1],patch);
  assert.equal(build(c,[],o),null);
 }
});
test('never jump past a chapter, an interruption, a late correction or a private cue',()=>{
 for(const patch of [{text:'New topic.'},{chapterStart:true},{privacyReview:true},{words:undefined},{sensitive:true}]){
  const t=tail();Object.assign(t[1],patch);
  assert.equal(build(example(),t,o).end,46);
 }
 const t=tail();t[4].text='I was joking.';
 assert.equal(build(example(),t,o).end,46);
 assert.equal(build(example(),tail(),{...o,blocked:p=>p.end>46}).end,46);
 assert.equal(build(example(),tail(),{...o,blocked:p=>p.start===20}),null);
});
test('only a recognised call with a completed response can trigger this edit',()=>{
 for(const patch of [{narrative:{}},{stageTrack:{}},{locks:{captions:true}},{manual:true},{privacyReview:true},{layers:[{kind:'text'}]}]){
  assert.equal(build({...example(),...patch},tail(),o),null);
 }
 const c=example();c.captions.pop();
 assert.equal(build(c,tail(),o),null);
});
test('retain non-repeated lead-in after a call; never duplicate a saved edit',()=>{
 const t=tail();t[0].text='His brother was listening too.';
 const p=build(example(),t,o);
 assert.equal(p.storyEdit.cuts,1);
 assert.ok(montageCaptions(p).some(r=>r.text===t[0].text));
 assert.equal(build(p,t,o),null);
});
