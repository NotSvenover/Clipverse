'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {proposals}=require('../lib/stream-exchanges');
const {scan}=require('../lib/reveal-stories');
const source={id:'video',language:'en-US',media:{width:1920,height:1080,duration:900,audio:true}};
const options={preset:'viral-streamer',range:'story',asr:true,selection:'auto',storyMix:true,language:'auto',threshold:25};
function cue(start,text,duration=1.6){
 const labels=text.split(' '),step=duration/labels.length;
 return {start,text,end:start+duration,language:'en',quality:.9,timing:'aligned',
  words:labels.map((text,i)=>({text,start:start+i*step,end:start+(i+1)*step-.01})),
  key:text.toLowerCase().replace(/['’]/g,'').replace(/[^a-z0-9]+/g,' ').trim()};
}
const run=rows=>[...proposals(rows)];
const select=rows=>scan(rows,{source,options});
const change=(rows,i,patch)=>rows.with(i,{...rows[i],...patch});
function rejectLines(rows,cases,detect=run){
 for(const [i,text] of cases){
  const {start,end}=rows[i];
  assert.deepEqual(detect(rows.with(i,cue(start,text,end-start))),[],text);
 }
}
const advice=[
 cue(10,'Incognito?',.8),cue(11,'What does incognito mean?'),cue(19,'Let me try that.'),
 cue(31,'What are these ads?'),cue(33,'What is this?'),cue(42,'Hold on.'),
 cue(56,'I can’t play with these ads.'),cue(58,'Oh my god, I can’t do this.'),
 cue(60,'Ban the guy that said incognito.')
];
const admission=[
 cue(10,'Name a part of the human heart.'),cue(12,'Deoxyribonucleic acid.'),
 cue(20,'Chad, I’m gonna be honest, I stole that from a movie.',3)
];
const confidence=[
 cue(10,'Mame a stone fruit.'),cue(12,'Oh, this is easy.'),cue(14,'Apple?'),
 cue(16,'Pear?'),cue(18,'Watermelon.'),cue(24,'What the fuck is a stone fruit?'),
 cue(26,'Do you just put a stone into it?')
];

test('advice keeps the tip, problem and matching complaint through the final callback',()=>{
 assert.deepEqual(run(advice),[{type:'advice',parts:[[0,1,.22],[3,4,.24],[6,8,.28]],
  beat:6,name:advice[1].text,title:'Chat suggested incognito'}]);
 const compact=[advice[1],advice[3],advice[6],advice[8]];
 assert.deepEqual(run(compact)[0].parts,[[0,0,.22],[1,1,.24],[2,3,.28]]);
});
test('advice needs both semantic links and a complete exchange on one subject',()=>{
 rejectLines(advice,[[1,'What does incognito mean'],[3,'What is this?'],[3,'What are these errors?'],
  [6,'I can’t play.'],[6,'I can’t play with these ads,'],[7,'We are done with that.'],
  [8,'Ban the guy that said dark mode.']]);
 rejectLines(advice,[[8,'Ban the guy that said incognito...'],[2,'Next game.'],[5,'Moving on.']],select);
 assert.deepEqual(run(advice.slice(0,-1)),[]);
});
test('admission preserves the spoken answer and trims only a long thinking pause',()=>{
 assert.deepEqual(run(admission),[{type:'admission',parts:[[0,1,.78],[2,2,.16,.22]],
  beat:2,name:admission[0].text}]);
 const quick=admission.with(2,cue(14,'Honestly, I got it from a book.'));
 assert.deepEqual(run(quick),[{type:'admission',parts:[[0,2,.16]],beat:2,name:quick[0].text}]);
});
test('admission requires a complete answer and a first-person source for it',()=>{
 rejectLines(admission,[[0,'Name a part of the human heart'],[1,'Deoxyribonucleic acid,'],
  [1,'Deoxyribonucleic acid...'],[1,'Name another country.'],
  [2,'I like that movie.'],[2,'He stole that from a movie.'],[2,'I stole that from a movie']]);
 rejectLines(admission,[[1,'Moving on.']],select);
 assert.deepEqual(run(admission.slice(0,-1)),[]);
});
test('confidence opens on the boast and keeps the guesses and full reversal',()=>{
 const expected=[{type:'confidence',context:0,parts:[[1,4,.37],[5,6,.09]],beat:5,name:confidence[5].text}];
 assert.deepEqual(run(confidence),expected);
 assert.deepEqual(run(confidence.with(0,cue(10,'Name a stone fruit.'))),expected);
});
test('confidence requires guesses and a complete question and follow-up about the same object',()=>{
 rejectLines(confidence,[[0,'Name a citrus fruit.'],[1,'Oh, this is easy,'],[2,'Next question.'],
  [4,'Watermelon,'],[5,'What the fuck is a citrus fruit?'],[5,'What the fuck is a stone fruit'],
  [6,'Do you just put a stone into it'],[6,'Do you like football?']]);
 assert.deepEqual(run(confidence.slice(0,-1)),[]);
 assert.deepEqual(run(confidence.toSpliced(2,2)),[]);
});
test('story selection keeps each exchange and anchors its payoff to the original recording',()=>{
 for(const [rows,kind,beat] of [[advice,'chat-advice',6],[admission,'quiz-admission',2],[confidence,'quiz-reversal',5]]){
  const found=select(rows);
  assert.deepEqual(found.map(p=>p.kind),[kind]);
  assert.equal(found[0].peak,rows[beat].start);
  assert.equal(found[0].replyEvidence,rows.at(-1).text);
 }
});
test('exchanges cannot cross a chapter boundary, including in omitted material or the follow-up',()=>{
 for(const [rows,i,patch] of [[advice,5,{chapterEnd:true}],[admission,1,{chapterStart:true}],
  [confidence,0,{chapterEnd:true}],[confidence,1,{chapterStart:true}],[confidence,5,{chapterEnd:true}]]){
  assert.deepEqual(select(change(rows,i,patch)),[],rows[i].text);
 }
});
test('late replies and an immediate echo lack timing evidence for the exchange',()=>{
 for(const [rows,i,start] of [[advice,8,69],[admission,2,26],[confidence,6,30],[confidence,4,22]]){
  assert.deepEqual(run(rows.with(i,cue(start,rows[i].text))),[],rows[i].text);
 }
});
test('story selection rejects missing, reversed or overlapping cue times',()=>{
 assert.deepEqual(select(admission.with(2,cue(13,admission[2].text,3))),[]);
 for(const [rows,i,patch] of [[advice,6,{end:NaN}],[admission,1,{start:NaN}],[confidence,3,{end:15}]]){
  assert.deepEqual(select(change(rows,i,patch)),[],rows[i].text);
 }
});
test('malformed word data cannot interrupt story selection',()=>{
 const later=admission.map(r=>cue(r.start+60,r.text,r.end-r.start));
 for(const words of [{},[null]]){
  const found=select([...change(admission,1,{words}),...later]);
  assert.deepEqual(found.map(p=>p.peak),[later[2].start]);
 }
});
test('private gaps, flagged answers and exposed identifiers invalidate an exchange',()=>{
 rejectLines(advice,[[2,'My password.'],[5,'Look at @example.']],select);
 rejectLines(admission,[[1,'@example.']],select);
 rejectLines(confidence,[[3,'@example?']],select);
 for(const [rows,i,patch] of [[advice,5,{private:true}],[admission,1,{privacyReview:true}],
  [confidence,0,{private:true}],[confidence,0,{blocked:true}],
  [confidence,3,{blocked:true}],[confidence,3,{words:[{...confidence[3].words[0],text:'@Pear?'}]}]]){
  assert.deepEqual(select(change(rows,i,patch)),[],rows[i].text);
 }
});
