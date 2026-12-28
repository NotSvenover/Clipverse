'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const narrative=require('../lib/narrative');
const {review}=require('../lib/exchange');
const {shortlist}=require('../lib/reference-timing');
const viewer=require('../lib/viewer-check');
const rows=texts=>texts.map((text,i)=>({text,start:1+i*2,end:2.9+i*2}));
const find=(text,type,edit=()=>{})=>{
 const lines=rows(text);
 edit(lines);
 return narrative.scan(lines,80,{episodes:true,offset:300,sequenceRows:lines}).find(p=>p.narrative?.episode===type);
};
const replacement=['I heard you lost your favorite camera.','You remembered that?','I bought you another one.',
 'It was the last one in the store.','Are you serious?','That was my only camera.','Next person.'];
const choice=['You wanted the violet jacket.','The violet one!','No, you never picked the violet one.',
 'I picked the violet one.','I got both!','No way.','Our surprise is ruined.','Next person.'];
test('recover a replacement only after the person confirms the original object',()=>{
 const p=find(replacement,'replacement');
 assert.equal(p.start,.85);
 assert.equal(p.end,13);
 assert.deepEqual(p.narrative.beats.map(b=>b.start),[301,305,311]);
 assert.ok(p.checkBeforeUse&&viewer.qualify(p));
 assert.ok(!find(replacement,'replacement',r=>r[5].text='That was my only jacket.'));
 assert.ok(!find(replacement,'replacement',r=>r[2].text='All good.'));
});
test('a disputed option must be repeated, both choices confirmed and a consequence heard',()=>{
 const p=find(choice,'double-choice');
 assert.equal(p.start,.85);
 assert.equal(p.end,15);
 assert.equal(p.turnEvidence,choice[2]);
 assert.equal(p.replyEvidence,choice[6]);
 for(const i of [3,4,6])assert.ok(!find(choice,'double-choice',r=>r[i].text='Oh no!'));
 assert.ok(!find(choice,'double-choice',r=>r[3].text='I got the orange one.'));
 assert.ok(!find(choice,'double-choice',r=>r[2].text="You didn't get that."));
});
test('do not stitch turns across a boundary or borrow a new speaker topic',()=>{
 for(const patch of [{manual:true},{quality:.18},{chapterStart:true},{chapterEnd:true},{language:'nl'},
  {text:'New round!'},{text:'Next person.'},{text:'This one is for somebody else.'},{repetitionDetected:true}]){
  assert.ok(!find(choice,'double-choice',r=>Object.assign(r[3],patch)),JSON.stringify(patch));
 }
 assert.ok(!find(choice,'double-choice',r=>r.slice(4).forEach(l=>{l.start+=9;l.end+=9})));
});
test('retain context, disagreement, correction and acknowledgment in order',()=>{
 const story=['You said you wanted a dog.','She never wanted one.','Who told you that?',
  'I did say I wanted it.','I bought a basket yesterday.','My bad.','Next person.'];
 const p=find(story,'recall');
 assert.equal(p.replyEvidence,'My bad.');
 assert.equal(p.end,13);
 for(const i of [1,3,5])assert.ok(!find(story,'recall',r=>r[i].text='Okay.'));
});
test('a fit joke needs a concrete connection, an excuse and a workaround',()=>{
 const scene=["I know you're a Bulls fan.",'Look at this Bulls shirt.',"It's a triple XL!",
 'I thought it would fit.',"I'm a medium!",'I can use it as a tent.','Next person.'];
 const p=find(scene,'misfit');
 assert.equal(p.end,13);
 assert.deepEqual(p.narrative.tight,{start:302.9,end:309});
 assert.ok(!find(scene,'misfit',r=>r[5].text='I can hear you fine.'));
 for(const i of [1,2,3,4,5])assert.ok(!find(scene,'misfit',r=>r[i].text='Okay.'));
});
test('vague reaction titles cannot stand in for the subject, or cross a new handoff',()=>{
 const captions=rows(['What does that mean?','Wow!','That is crazy!','Oh my God.']);
 const p={start:1,end:10,narrative:{beats:[]},viewerEvidence:{context:captions[0].text},captions,turnEvidence:captions[1].text,replyEvidence:captions.at(-1).text};
 assert.equal(review(p),undefined);
 assert.ok(review({...p,narrative:{beats:[{role:'stakes'}]}}));
 assert.ok(review({...p,manual:true}));
 assert.ok(review({...p,narrative:{laughter:true}}));
 captions[1].text='I wanted this when I was a kid.';
 assert.equal(review(p),p);
 captions[2].text='This one is for someone else.';
 assert.equal(review(p),undefined);
});
test('prioritize an explained turn before a duplicate reaction, without changing unrelated stories',()=>{
 const p=find(choice,'double-choice');
 const reaction={...p,narrative:{beats:[]},score:87,viewerEvidence:{context:'Why did she win?'}};
 const a=review(p);
 assert.equal(p.score,84);
 assert.equal(review(reaction),reaction);
 assert.deepEqual(shortlist([reaction,a],()=>true),[a]);
});
