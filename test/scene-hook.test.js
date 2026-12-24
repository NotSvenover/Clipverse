const {apply,suggest}=require('../lib/scene-hook'),test=require('node:test'),assert=require('node:assert/strict');
const lines=(...texts)=>texts.map((text,start)=>({start,text}));
test('keep the reveal out of the film quiz title',()=>{
 let c={captions:lines('Here is your screenshot','Christmas film','The Grinch is a different film'),hook:'Can you guess the film?'};
 apply(c);assert.match(c.hook,/exact movie/);assert.doesNotMatch(c.hook,/Grinch/);
});
test('use a concrete follow up when available',()=>{
 const s=suggest(lines('What happened?','You spent $400 on shoes?'),{hook:'What happened?'});
 assert.equal(s.hook,'You spent $400 on shoes?');
});
test('do not force generic filler, preserve specific hooks',()=>{
 let c={captions:lines('What happened?'),hook:'What happened?'};
 apply(c);assert.equal(c.hookEnabled,false);
 const prior={hook:'The $400 shoes'};assert.equal(suggest(c.captions,prior),prior);
});
