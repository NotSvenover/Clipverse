'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {build}=require('../lib/story-edit');
const {durationOf,position}=require('../public/cut-order');
const {montageCaptions,timedWords}=require('../lib/short-captions');
function cue(start,end,text,speaker){
 const tokens=text.split(' '),step=(end-start-.1)/tokens.length;
 const words=tokens.map((text,i)=>({text,start:start+.05+i*step,end:start+.05+(i+1)*step}));
 return {start,end,text,speaker,words,timing:'aligned'};
}
function call(){
 return {start:20,end:51,peak:32,layout:'blur',narrative:{episode:'call-answer',beats:[
  {start:20,end:22,role:'setup'},{start:32,end:33,role:'turn'},{start:49,end:50,role:'response'}
 ]},captions:[
  cue(20,22,'The rumor about the Falcons.'),
  cue(22,24,'Let me call her.'),
  cue(24,25,'Hello?'),
  cue(29,31.5,'Are the Falcons moving?'),
  cue(32,33,'Yes, they are!'),
  cue(34,36,'Was this decided yesterday?'),
  cue(36.5,37.2,'No, no...',2),
  cue(38.5,40,'No, it was not decided yesterday.',2),
  cue(40,42,'But the team is moving.'),
  cue(42,43.5,'Okay, the team is moving.'),
  cue(43.5,45,'When will it happen?'),
  cue(46.5,48,'Next summer.'),
  cue(48,49,'See you!'),
  cue(49,50,'Bye.')
 ]};
}
const edit=(c,spoken=[],options={})=>build(c,spoken,{duration:120,...options});
const kept=(p,t)=>position(p.segments,t).inCut;
test('the pickup, complete answers and closing reaction keep their source order and timing',()=>{
 const c=call(),before=structuredClone(c);
 const p=edit(c,[...c.captions,cue(51.2,52.7,'Did she just say that?')]);
 assert.equal(p.storyEdit.cuts,3);
 assert.equal(p.storyEdit.extra,true);
 assert.ok(durationOf(p)<durationOf(c)-3);
 assert.ok(Math.abs(p.storyEdit.turnAt-(12-1.39))<1e-6);
 assert.deepEqual(montageCaptions(p).map(r=>r.text),[
  ...c.captions.filter((_,i)=>![6,9].includes(i)).map(r=>r.text),'Did she just say that?'
 ]);
 for(const at of [24.99,26.56,28.8,31.9,33.6,38.51,45.8,50.9,52.6])assert.ok(kept(p,at));
 for(const at of [26,37,43])assert.equal(kept(p,at),false);
 assert.deepEqual(c,before);
});
test('a later verbatim restart in the original speech keeps the first word and corrected spelling',()=>{
 const c=call(),raw=cue(36.5,40,'No, no, I, I no, it was not decided yesterday,',2);
 const at=c.captions[7].start+.2;
 raw.words.splice(0,4,...cue(36.5,38.5,'No, no, I, I').words);
 raw.words.splice(4,6,...cue(at,40,'no, it was not decided yesterday,').words);
 const before=structuredClone([c,raw]);
 const p=edit(c,[raw]);
 assert.equal(p.captions[7].start,raw.words[4].start);
 assert.ok(!kept(p,38.55)&&kept(p,raw.words[4].start));
 const answer=montageCaptions(p).find(r=>r.text===c.captions[7].text);
 assert.equal(timedWords(answer)[0].text,'No,');
 assert.deepEqual([c,raw],before);
 for(const text of ['No, no, just kidding no, it was not decided yesterday,',
   'No, no, I, I no, it was not decided Tuesday,']){
  assert.ok(kept(edit(c,[cue(36.5,40,text)]),37));
 }
});
test('never shorten a marked laugh, extra speech, audience beat or protected answer delay',()=>{
 for(const patch of [
  {beats:[{start:25.5,end:26.8,role:'laughter'}]},
  {audienceTimes:[26]},
  {gaps:[{start:25,end:29,kind:'audio'}]}
 ]){
  const c=call();
  Object.assign(c.narrative,patch);
  assert.ok(kept(edit(c),26));
 }
 for(const patch of [{laugh:true},{gapAfter:{from:1,to:3}},{timing:'estimated'},{chapterEnd:true}]){
  const c=call();
  Object.assign(c.captions[2],patch);
  assert.ok(kept(edit(c),26));
 }
 for(const patch of [{laughter:true},{beats:[{start:24,end:45,role:'reaction'}]}]){
  const c=call();
  Object.assign(c.narrative,patch);
  assert.equal(edit(c),null);
 }
 assert.ok(kept(edit(call(),[cue(25.5,26.6,'One more thing.')]),26));
 assert.equal(edit(call(),[],{blocked:()=>true}),null);
});
test('keep full denials, second speakers, disagreement, changed claims and every question',()=>{
 for(const row of [
  cue(36.5,37.2,'No, no!',2),cue(36.5,37.2,'No, no...',3),
  cue(36.5,37.2,'No, wait...',2),cue(36.5,37.2,'No, no?',2)
 ]){
  const c=call();
  c.captions[6]=row;
  assert.ok(kept(edit(c),37));
 }
 for(const text of ['No, it was decided yesterday.','No, it is not legal.','No, but not yesterday.']){
  const c=call();
  c.captions[7]=cue(38.5,40,text,2);
  assert.ok(kept(edit(c),37));
 }
 for(const text of ['Okay, the team is moving?','Okay, the team is moving today.','Okay, the team is not moving.']){
  const c=call();
  c.captions[9]=cue(42,43.5,text);
  assert.ok(kept(edit(c),43));
 }
 const c=call();
 c.captions[9].words[0].estimated=true;
 assert.ok(kept(edit(c),43));
});
