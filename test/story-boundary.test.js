'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {withNext}=require('../lib/reported-story');
const candidate={start:152,end:174,narrative:{narrated:'memory'}};
const utterance={start:172,end:174},reply={start:174.6,end:177};
test('use the next source-clock utterance across windows, including exact contact',()=>{
 const found=withNext(candidate,[utterance,reply]);
 assert.equal(found.narrative.nextCueStart,174.6);
 assert.equal(candidate.narrative.nextCueStart,undefined);
 assert.equal(withNext(candidate,[utterance,{...reply,start:174}]).narrative.nextCueStart,174);
 assert.equal(withNext(candidate,[utterance,reply],[{start:175,end:179,confirmed:true}]).narrative.nextCueStart,174.6);
});
test('withhold context on ambiguous, interrupted, manual, non-narrated or unknown edges',()=>{
 for(const cues of [
  undefined,[],[reply],[utterance],[{...utterance,end:172.5},reply],[{...utterance,chapterEnd:true},reply],
  [utterance,{...reply,chapterStart:true}],[utterance,{...reply,manual:true}],[{...utterance,words:[{manual:true}]},reply],
  [utterance,{...reply,laugh:true}],[utterance,{...reply,loopAdjusted:true}],[{...utterance,repetitionDetected:true},reply],
  [utterance,{...reply,blocked:true}],[utterance,{...reply,start:173}]
 ])assert.equal(withNext(candidate,cues),candidate);
 assert.equal(withNext(candidate,[utterance,reply],[{start:174,end:180,confirmed:true}]),candidate);
 for(const edit of [{manual:true},{segments:[utterance]},{narrative:{report:true}}]){
  const original={...candidate,...edit};
  assert.equal(withNext(original,[utterance,reply]),original);
 }
});
