'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {proposals}=require('../lib/quiz-run');

function cue(start,text,extra={}){
 const labels=text.split(' '),step=1/labels.length;
 return {start,end:start+1,text,key:text.toLowerCase().replace(/['’]/g,'').replace(/[^a-z0-9]+/g,' ').trim(),
  words:labels.map((text,i)=>({text,start:start+i*step,end:start+(i+1)*step})),...extra};
}
const run=rows=>[...proposals(rows)];
const replace=(rows,i,text)=>rows.with(i,cue(rows[i].start,text));
const tactic=[
 cue(1,'Name a winter sport.'),cue(3,'Curling.'),cue(6,'I could have scored over 200.'),
 cue(8,'Name a musical instrument, oboe.'),cue(11,'Eighty points!'),
 cue(20,'Name a country in Africa.'),cue(22,'Trust me here.'),cue(25,'Egypt.'),
 cue(27,'Mame a kind of bird.'),cue(29,'Falcon.'),cue(39,'It counted!'),
 cue(41,'Name a country in Asia.'),cue(44,'Trust me here.'),cue(46,'Two in a row with that trick!'),
 cue(48,'Come on!'),cue(50,'325?'),cue(51,'No way!'),cue(53,'Let’s go!'),
 cue(55,'Name a planet.'),cue(57,'Neptune.')
];
const answer=[
 cue(1,'Give me a color.'),cue(3,'Orange.'),
 cue(6,'Name a citrus fruit.'),cue(8,'Orange.'),
 cue(10,'I used the same answer twice!'),cue(11,'Final score is 80 points.')
];

test('one continuous quiz keeps every prompt and reply, cuts only long pauses and closes after the reaction',()=>{
 const before=structuredClone(tactic);
 const picks=run(tactic);
 assert.equal(picks.length,1);
 const [pick]=picks;
 assert.equal(pick.type,'quizRun');
 assert.equal(pick.name,'Name a musical instrument');
 assert.equal(pick.beat,13);
 assert.deepEqual(pick.parts.map(([a,b])=>[a,b]),[[3,4],[5,9],[10,17]]);
 const ranges=pick.parts.map(([a,b,tail,lead])=>[tactic[a].start-lead,tactic[b].end+tail]);
 assert.ok(ranges[0][1]>tactic[4].end&&ranges[0][1]<ranges[1][0]);
 assert.ok(ranges[1][0]<tactic[5].start&&ranges[1][1]<ranges[2][0]);
 assert.ok(ranges[2][1]<tactic[18].start);
 assert.deepEqual(tactic,before);
});

test('explicit repeated answer can cross categories, without a fixed round count or reaction after a named result',()=>{
 const [pick]=run(answer);
 assert.equal(pick.beat,4);
 assert.equal(pick.name,answer[0].text);
 assert.deepEqual(pick.parts.map(([a,b])=>[a,b]),[[0,5]]);
 const prefix=Array.from({length:12},(_,i)=>[cue(i*6,'Name an item in group '+i+'.'),cue(i*6+3,'Umbrella.')]).flat();
 const longer=prefix.concat(answer.map(r=>cue(r.start+72,r.text)));
 assert.deepEqual(run(longer)[0].parts.map(([a,b])=>[a,b]),[[0,longer.length-1]]);
});

test('a lone prompt, a duplicated prompt, a generic cheer or a speculative callback is insufficient',()=>{
 assert.deepEqual(run(answer.slice(2)),[]);
 for(const [i,text] of [[2,'Name a color.'],[3,'Lime.'],[4,'We got another!'],[4,'Could I use the same answer twice?'],
  [4,'I almost used the same answer twice.'],[4,'I didn’t put orange twice.'],[4,'I used the same answer twice...'],
  [5,'I want to score 90 points.'],[5,'80?'],[5,'Final score is 80 points...']]){
  assert.deepEqual(run(replace(answer,i,text)),[],text);
 }
 assert.deepEqual(run(replace(replace(answer,1,'Yes!'),3,'Yes!')),[]);
 assert.deepEqual(run(replace(tactic,11,'Name an animal from Asia.')),[]);
 assert.deepEqual(run(replace(tactic,12,'Leave this to me.')),[]);
 assert.deepEqual(run(replace(tactic,13,'Two in a row!')),[]);
 assert.deepEqual(run(replace(tactic,15,'I’m so good!')),[]);
 assert.deepEqual(run(tactic.slice(0,16)),[]);
 assert.deepEqual(run(replace(tactic,17,'Actually, I read the wrong number.')),[]);
});

test('chapter breaks, interruptions, stale evidence and completed scores cannot join separate games',()=>{
 for(const text of ['A new game!','Final score 40.','My score was 40.','Starting over.','Next quiz.','Ad break.','Round one.','Question 1.']){
  assert.deepEqual(run(answer.toSpliced(2,0,cue(5,text))),[],text);
 }
 for(const extra of [{private:true},{chapterStart:true},{chapterEnd:true},{manual:true},{repetitionDetected:true},
  {blocked:true},{unresolved:true},{words:[]},{words:[{text:'Blue.',start:3,end:4}]}]){
  assert.deepEqual(run(answer.with(1,{...answer[1],...extra})),[]);
 }
 const late=answer.map((r,i)=>i<2?r:cue(r.start+200,r.text));
 assert.deepEqual(run(late),[]);
 assert.deepEqual(run(answer.with(5,cue(24,'Final score 40.'))),[]);
 const second=answer.map(r=>cue(r.start+14,r.text));
 assert.deepEqual(run(answer.concat(second)).map(p=>p.parts[0].slice(0,2)),[[0,5],[6,11]]);
});

test('a later matching pair cannot hide an unsafe earlier round or an unresolved correction',()=>{
 assert.deepEqual(run(tactic.with(4,{...tactic[4],private:true})),[]);
 assert.deepEqual(run(tactic.with(9,{...tactic[9],words:[{text:'Bird.'}]})),[]);
 assert.deepEqual(run(replace(tactic,17,'Wait, no, I misread that.')),[]);
 assert.deepEqual(run(replace(tactic,9,'The answer was')),[]);
 assert.deepEqual(run(replace(answer,4,'I typed lavender twice!')),[]);
 assert.equal(run(replace(answer,4,'I typed orange twice!')).length,1);
 const safe=answer.map((r,i)=>cue(r.start+65,r.text,{chapterStart:i===0}));
 const picks=run(tactic.with(4,{...tactic[4],blocked:true}).concat(safe));
 assert.deepEqual(picks.map(p=>p.parts[0].slice(0,2)),[[20,25]]);
});

test('story scan keeps the original word clock, first question and final response through both cuts',()=>{
 const {scan}=require('../lib/reveal-stories');
 const source={id:'quiz',language:'en',media:{width:1920,height:1080,duration:900,audio:true}};
 const options={preset:'viral-streamer',range:'story',asr:true,selection:'auto',storyMix:true,language:'auto',threshold:25};
 const select=(rows,changes={})=>scan(rows,{source,options,...changes}).filter(p=>p.kind==='quiz-run');
 // A possible inset is deferred to quiz layout verification. It must
 // never suppress the prompt here or relax any speech checks.
 const inset={insets:new Set([8,11,45,50])};
 const picks=select(tactic,inset);
 assert.equal(picks.length,1);
 const [pick]=picks;
 assert.equal(pick.peak,tactic[13].start);
 assert.equal(pick.replyEvidence,tactic[17].text);
 assert.equal(pick.hook,'Name a musical instrument');
 assert.equal(pick.segments.length,3);
 assert.deepEqual(pick.captions.map(c=>c.words),tactic.slice(3,18).map(c=>c.words));
 assert.deepEqual(select(tactic,{used:[pick]}),[]);
 assert.deepEqual(select(tactic.with(4,{...tactic[4],words:null}),inset),[]);
 assert.deepEqual(select(tactic.with(3,{...tactic[3],quality:.55}),inset),[]);
 const flagged=tactic[11].words.map((w,i)=>({...w,sensitive:i===2}));
 assert.deepEqual(select(tactic.with(11,{...tactic[11],words:flagged}),inset),[]);
 assert.deepEqual(select(tactic,{...inset,source:{...source,protected:true}}),[]);
 const late={...tactic[3],start:7.1,end:11,words:tactic[3].words.map((w,i)=>{
  const start=i<2?7.1+i*.25:10.3+(i-2)*.2;
  return {...w,start,end:start+.19};
 })};
 const delayed=tactic.with(3,late);
 assert.equal(run(delayed).length,1);
 assert.deepEqual(select(delayed,inset),[]);
 const early={...late,words:late.words.map((w,i)=>i!==2?w:{...w,start:8,end:8.19})};
 assert.equal(select(tactic.with(3,early),inset).length,1);
});
