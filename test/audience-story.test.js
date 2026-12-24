'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {detect,indexed}=require('../lib/interest');
const {rank}=require('../lib/selection-five');
const {semanticAccent}=require('../lib/short-captions');
const {aiTitle}=require('../lib/audience-story');
const rows=(...texts)=>texts.map((text,i)=>({text,start:i*4,end:i*4+3}));
const source={creator:'Test',media:{duration:150},id:'src'};
const quiz=rows('In which hemisphere is Christmas celebrated during the summer?', 'What hemisphere can I pick?', 'I cannot help you.', 'The southern hemisphere.', 'Correct!', 'Next round');
test('a quiz can leave thinking time if the next cue confirms the topic',()=>{
 const slow=quiz.map((x,i)=>i?{...x,start:x.start+7,end:x.end+7}:x);
 const [p]=indexed(slow,source,[]);
 assert.equal(p.hook,'Christmas in summer?');
 assert.equal(p.captions.at(-1).text,'Correct!');
 assert.equal(p.end,26.55);
 assert.equal(rank([p],source,[])[0].selection5.audience.resolved,true);
 assert.deepEqual(indexed(slow,source,[{...p,sourceId:'src'}]),[]);
 slow[1].text='Let me find a chair.';
 assert.equal(detect(slow,150).length,0);
});
test('advice, manual cues and the next question are not a payoff',()=>{
 for(const text of ['How to grow your channel','Next round','Which city is in the northern hemisphere?','My phone number is']){
  const changed=quiz.map((l,i)=>i===2?{...l,text}:l);
  assert.deepEqual(detect(changed,150),[]);
 }
 assert.deepEqual(detect(quiz.map((l,i)=>i===2?{...l,manual:true}:l),150),[]);
});
test('questions survive without laughter when a reply follows a reversal',()=>{
 const dialogue=rows('What is your talent?', 'I can hypnotize Steve.', 'But you forgot the watch.', 'You are joking.', 'No way, that is a game controller!');
 const [p]=detect(dialogue,40);
 assert.equal(p.hook,'Can you hypnotize Steve?');
 assert.equal(p.replyEvidence,dialogue.at(-1).text);
 assert.deepEqual(detect(dialogue.slice(0,-1),40),[]);
});
test('preserve the comeback, drop promotions and avoid spoilers',()=>{
 const a=rows('What do you call a sad coffee?', 'I don’t know.', 'A depresso.', 'You’re depressing me.', 'Next person');
 const [p]=detect(a,99);
 assert.equal(p.kind,'Raad de clou');
 assert.equal(p.captions.at(-1).text,a[3].text);
 assert.equal(rank([{...p,captions:rows('How to go viral on TikTok','Next')}],source,[]).length,0);
 assert.equal(aiTitle('Jarvis, find the exact street!'),'Can AI find the exact street?');
 assert.equal(aiTitle('I asked AI to guess the street but it failed.'),'');
 assert.doesNotMatch(semanticAccent(quiz[0].text),/\b(In|during|which)\b/i);
});
