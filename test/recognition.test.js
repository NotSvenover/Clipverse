'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {recognition}=require('../lib/audience-story');
const {detect}=require('../lib/interest');
const example=['Could we open this one?','Do you have any other books?','We only have two left.',
 'There is a book by Paterson.', 'Who is that?','What type of work does she do?','She writes detective stories.',
 'Oh, I love Paterson!', 'Of course.', 'Let us pick a different book.'];
const rows=example.map((text,i)=>({text,start:i*2,end:i*2+1.6}));
const picks=lines=>recognition(lines,30,/secret/i);
test('a change of stance keeps the request leading to the alternative and its response',()=>{
 const [p]=picks(rows);
 assert.equal(p.start,1.87);
 assert.equal(p.peak,14);
 assert.equal(p.end,18);
 assert.equal(p.captions[0].text,example[1]);
 assert.equal(p.captions.at(-1).text,example[8]);
 assert.equal(p.hook,'');
 assert.ok(p.checkBeforeUse);
 assert.equal(detect(rows,30).filter(c=>c.kind===p.kind).length,1);
});
test('a guessed speaker, generic pronoun, a quote and a chapter break cannot supply a reversal',()=>{
 for(const [j,patch] of [[3,{text:'Look at the books.'}],[4,{text:'What a story!'}],[5,{manual:true}],
  [5,{chapterEnd:true}],[5,{text:'A secret.'}],[5,{text:'How to grow your audience.'}],
  [6,{loopAdjusted:true}],[6,{chapterStart:true}],[7,{text:'She said I love Paterson.'}],
  [7,{text:'I love that!'}],[7,{text:'I know Petersen.'}],[7,{text:'I love Paterson but'}]]){
  assert.deepEqual(picks(rows.map((c,i)=>i===j?{...c,...patch}:c)),[],JSON.stringify(patch));
 }
});
test('recognition can have a different language and a direct offer without an earlier shopping question',()=>{
 const other=['Ken je Tulpenland?','Wat is dat?','Een spel over Nederland.','Ik hou van Tulpenland!']
  .map((text,i)=>({text,start:i*2,end:i*2+1.6}));
 assert.equal(picks(other)[0].start,0);
 assert.equal(picks(other)[0].captions.length,4);
 assert.deepEqual(picks([other[0],other[1],other[3]]),[]);
});

test('a brief acknowledgement before a concrete question is still watchable, but not a topic',()=>{
 const {qualify}=require('../lib/viewer-check');
 const review=text=>{
  const p=picks(rows.map((r,i)=>i===1?{...r,text}:r))[0];
  return qualify(p);
 };
 assert.ok(review('Great. Do we have other books?'));
 assert.ok(!review('This is a very long story. Do we have books?'));
});

test('a change of stance keeps the purchase decision and the direct reply, before the next item',()=>{
 const choice={text:"I’m gonna pass on this one because it costs too much.",start:18,end:21.8};
 const acceptance={text:'I understand.',start:21.9,end:22.3};
 const next={text:'How much for the other ones?',start:22.3,end:23};
 const [p]=picks([...rows.slice(0,9),choice,acceptance,next]);
 assert.equal(p.captions.at(-1),acceptance);
 assert.equal(p.replyEvidence,example[7]);
 assert.equal(p.decisionEvidence,choice.text);
 assert.equal(p.end,22.3);
 const [q]=picks([...rows.slice(0,8),{...choice,start:16,end:20},{...next,start:20}]);
 assert.equal(q.end,20);
 for(const patch of [{manual:true},{chapterStart:true},{start:19.1},{end:24},
  {text:'I’ll take it to the other side.'},{text:'I’ll take this because... wait. Next guest.'},
  {text:'I’ll pass on this, but'},{text:'I’ll pass on this secret.'},{text:'I should think about a car.'}]){
   const [r]=picks([...rows.slice(0,9),{...choice,...patch}]);
   assert.equal(r.decisionEvidence,undefined,JSON.stringify(patch));
   assert.equal(r.captions.at(-1),rows[8]);
 }
});
test('a choice without a prior request cannot extend an unrelated encounter',()=>{
 const [p]=picks([...rows.slice(3,8),{text:'I’ll take it!',start:16,end:17}]);
 assert.equal(p.captions.at(-1),rows[7]);
 assert.equal(p.decisionEvidence,undefined);
});
