'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {detect}=require('../lib/interest');
const {qualify}=require('../lib/viewer-check');
const {estimates}=require('../lib/audience-story');
const stop=/\b(?:sponsored|credit card)\b/i;
const example=[
 'A green one, how much is it?', 'How much is the signed jacket?',
 'Wait, I thought the sleeves were different.', 'Hold on, let me check.',
 "Oh my god, they're saying 21,000!", 'Is that for this one?',
 "It's $800. Oh my god.", 'If it was signed?', 'They sold for $1,200. No way!',
 'Anyway, here comes the next one.'
];
const rows=(lines=example)=>lines.map((text,i)=>({text,start:1+i*3,end:3.85+i*3}));
test('Keep the guess, verified reply and condition inside one price discussion',()=>{
 const found=detect(rows(),40);
 assert.equal(found.length,1);
 const [p]=found;
 assert.equal(p.kind,'Prijscheck');
 assert.equal(p.captions[0].text,example[0]);
 assert.equal(p.captions.at(-1).text,example[8]);
 assert.match(p.turnEvidence,/21,000/);
 assert.match(p.replyEvidence,/\$800.+signed.+\$1,200/);
 assert.equal(p.peak,19);
 assert.equal(p.hook,'');
 assert.ok(qualify(p)?.viewerEvidence);
});
test('A crowd figure, a missing answer or a question about another grade is still open',()=>{
 for(const cues of [example.slice(0,5),example.slice(0,8),[...example.slice(0,9),'I mean they told us $700 but']]){
  const log=[];
  const set=detect(rows(cues),50,{trace:{mark:(p,state,why)=>log.push(why)}});
  assert.ok(log.includes('awaiting_tail'));
  assert.ok(!set.some(p=>p.kind==='Prijscheck'||p.kind==='Discussie'));
 }
});
test('Amounts split at the caption boundary can belong to a guess, two restatements are not a sale',()=>{
 const input=rows([...example.slice(0,3),'The chat thinks','twenty thousand!',"That's £600, yeah £600. Oh my!"]);
 const out=estimates(input,40,stop);
 assert.equal(out.stories.length,1);
 assert.match(out.stories[0].turnEvidence,/twenty thousand/);
 assert.equal(out.stories[0].checkBeforeUse,true);
 input[5].text="That's £60, yeah £600. Oh my!";
 assert.equal(estimates(input,40,stop).stories.length,0);
});
test('No manufactured comparison across unrelated items, long gaps, paid segments or a second chapter',()=>{
 for(const mutate of [
  a=>a[5].text='What about this other one?',
  a=>a[5].text='This is sponsored',
  a=>a[5].text='Another card',
  a=>a[4].chapterEnd=true,
  a=>a[5].manual=true,
  a=>a[5].loopAdjusted=true,
  a=>a.splice(5,2),
  a=>a[3].text="I'm still guessing.",
  a=>a[4].text='I saw twenty thousand people!'
 ]){
  const input=rows();mutate(input);
  assert.equal(estimates(input,40,stop).stories.length,0,mutate.toString());
 }
});
