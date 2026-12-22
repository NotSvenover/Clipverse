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
test('existing, disabled and non-vertical exports stay opt-out',()=>{
 for(const patch of [{titleStyle:undefined},{hookEnabled:false},{outputRatio:'1:1'},{hook:''},{preset:'original'}])assert.ok(!goldTitle({...clip,...patch}));
});
