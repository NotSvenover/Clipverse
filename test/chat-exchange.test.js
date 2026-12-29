'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {proposals}=require('../lib/chat-exchange');
function cues(lines){
 return lines.map((text,i)=>({text,start:60+i*2,end:61.9+i*2,
  key:text.toLowerCase().replace(/['’]/g,'').replace(/[^a-z0-9]+/g,' ').trim()}));
}
const run=lines=>[...proposals(cues(lines))];
const message=['We are back.','This guy just typed echo.','He didn’t type anything else.',
 'His message is literally.','ECHO.','Yo, bro, I’m working on it.','I have a new microphone.','Next question.'];
const question=['Hey coach, why should we listen to a Gold player’s tier list?',
 'First off, your Twitch username is @example.','So I you’re already a clown.','You’re literally a troll.',
 'Second, I solo queued the Diamond 5 this morning.','You can check my account.',
 'I reached Master last season, and every season I’ve reached Master for','the last two years.',
 'Change your name or you’re getting banned.'];

test('a short read-back lands on the personal reply and keeps the explanation',()=>{
 assert.deepEqual(run(message),[{type:'chat',name:message[1],parts:[[1,6]],beat:5}]);
 const compact=['Someone in chat wrote bad lighting.','Their whole message was literally “BAD LIGHTING”.',
  'I know.','I ordered a new lamp.'];
 assert.deepEqual(run(compact),[{type:'chat',name:compact[0],parts:[[0,3]],beat:2}]);
});
test('a different quote, unrelated detail, missing personal response or exposed handle cannot qualify',()=>{
 for(const [i,t] of [[1,'My friend said echo.'],[1,'This guy just typed @echo.'],[1,'This guy just typed bad mic echo again.'],
  [2,'Next question.'],[3,'Listen.'],[4,'Echo again.'],[4,'Mic.'],[5,'You should fix that.'],
  [6,'I have a new lamp.'],[6,'I dislike your microphone.'],[6,'I ordered you a new microphone.'],
  [6,'I bought a new microphone for'],[6,'My microphone account is here.']]){
  assert.deepEqual(run(message.with(i,t)),[],t);
 }
 assert.deepEqual(run(message.slice(0,6)),[]);
});
test('a caption correction cannot obscure a spoken handle in a retained cue',()=>{
 const edited=cues(message);
 edited[4].words=[{text:'@echo'}];
 assert.deepEqual([...proposals(edited)],[]);
 edited[4].words=[{text:'Echo'}];
 assert.equal([...proposals(edited)].length,1);
 edited[6].words=[{text:'I have a new microphone for Example.'}];
 assert.deepEqual([...proposals(edited)],[]);
});
test('the question and rank evidence stay connected without repeating any viewer identifier, taunt or account prompt',()=>{
 assert.deepEqual(run(question),[{type:'chat',name:question[0],parts:[[0,0],[6,7]],beat:6}]);
 const plain=question.with(4,'I hit Diamond 5 this morning.');
 assert.deepEqual(run(plain),[{type:'chat',name:question[0],parts:[[0,0],[4,4],[6,7]],beat:4}]);
 const closer='Does that answer your question?';
 assert.deepEqual(run(question.with(8,closer))[0].parts,[[0,0],[6,8]]);
 assert.deepEqual(run(question.slice(0,7))[0].parts,[[0,0],[4,4]]);
 const direct=['A viewer asked why would anyone trust a silver player’s rankings?', 'I hit diamond yesterday.',closer];
 assert.deepEqual(run(direct),[{type:'chat',name:direct[0],parts:[[0,2]],beat:1}]);
});
test('rank corrections require a real audience cue and a distinct personal achievement',()=>{
 for(const [i,t] of [[0,'What do you think about my tier list?'],[0,'Hey @coach, why should we trust a Gold tier list?'],
  [1,'First off, I want to play.'],[2,'Next player.'],[4,'I nearly reached diamond.'],
  [4,'I hit gold yesterday.'],[4,'He hit diamond yesterday.'],[4,'I hit diamond, you clown.'],
  [4,'I hit diamond on the account @example.'],[4,'I never reached diamond.']]){
  assert.deepEqual(run(question.with(i,t)),[],t);
 }
 const late=cues(question);
 late.slice(4).forEach(r=>{r.start+=8;r.end+=8;});
 assert.deepEqual([...proposals(late)],[]);
 const split=cues(message);
 split[3].chapterEnd=true;
 assert.deepEqual([...proposals(split)],[]);
});
