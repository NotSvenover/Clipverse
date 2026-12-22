const test=require('node:test');
const assert=require('node:assert/strict');
const {captionsFor,goldLines,goldTitle}=require('../lib/short-captions');
const clip={start:5,end:25,hook:'Jynxzi finally beats the Tree Sentinel',layout:'camera',titleStyle:'gold',captions:[]};
test('HypeVault title holds until the last frame',()=>{
 assert.deepEqual(goldLines(clip.hook).map(x=>x.line),['Jynxzi finally beats','the Tree Sentinel']);
 const events=captionsFor(clip).preview;
 assert.equal(events.length,2);
 assert.ok(events.every(e=>e.from===0&&e.to===20));
 assert.match(events[1].text,/18E9FF/);
 assert.doesNotMatch(events[0].text,/18E9FF/);
});
test('yellow words persist for the full edit and respect manual overrides',()=>{
 for(const [hook,word] of [['Why are they laughing?','laughing'],['Time to weigh in','weigh'],['Who’s Nathan?','Nathan'],['Is the AI any good?','AI'],['That one setting','setting']]){
  const [cue]=captionsFor({...clip,hook}).preview;
  assert.equal(cue.from,0);assert.equal(cue.to,20);
  assert.ok(cue.text.includes('18E9FF&}'+word));
  assert.doesNotMatch(captionsFor({...clip,hook,hookAccent:'-'}).preview[0].text,/18E9FF/);
 }
});
test('existing, disabled and non-vertical exports stay opt-out',()=>{
 for(const patch of [{titleStyle:undefined},{hookEnabled:false},{outputRatio:'1:1'},{hook:''},{preset:'original'}])assert.ok(!goldTitle({...clip,...patch}));
});
