'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {detect}=require('../lib/sequence-evidence');
const probes=require('../lib/dialogue-signals');
const {localActivity}=require('../lib/exchanges');
const {dot}=require('../lib/semantic');

const make=(texts,starts=texts.map((_,i)=>2+2*i))=>texts.map((text,i)=>{
 const start=starts[i],end=start+1.85,words=text.split(' '),gap=1.6/words.length;
 return {text,start,end,language:'en',quality:.9,timing:'aligned',
  words:words.map((text,j)=>({text,start:start+j*gap,end:start+(j+1)*gap}))};
});
function trial(lines,roles,extra={}){
 const semantics=lines.map((l,i)=>({start:l.start,end:l.end,support:roles[i],evidence:lines.slice(Math.max(0,i-1),i+2).map(u=>u.text).join(' ')}));
 const options={levels:Array(48).fill(.05),motion:Array(48).fill(.12),reactions:{semantics},offset:400,...extra};
 return detect(lines,48,options);
}
const quiz=()=>make(['What is the capital','of Canada?','I have no idea.','Seriously!',"I can't remember.",'Ottawa.','Which country exports the most rice?']);
const q={3:{failure:.7}};
const delayed=()=>make(['How many squares on a chessboard?', 'I have no clue.', 'What was it?', 'Sixty-four, correct.',
 'Who first won this competition?', 'He just asked me the answer!', 'He wins this round.', 'Oh wow!', 'Time for the weather.']);
const d={2:{failure:.51},5:{retell:.62},6:{result:.61}};
const offer=()=>make(['Look at how fast that is.','How about taking this for a spin?', 'Can I try yours?', 'Nice machine.', 'No.','I am not letting you ride that.','What about our cousin?'],
 [1,3,5,9.3,11.3,13.3,15.3]);
const v=[{time:7.3,score:.8},{time:8,score:.96},{time:8.6,score:.73}];
const p={2:{plan:.6},5:{decline:.7}};
function withVoice(lines,roles,voices){
 const f=trial(lines,roles,{reactions:null});assert.equal(f.length,0);
 const semantics=lines.map((l,i)=>({start:l.start,end:l.end,support:roles[i],evidence:lines.slice(Math.max(0,i-1),i+2).map(u=>u.text).join(' ')}));
 return trial(lines,roles,{reactions:{semantics,voices}});
}
const group=()=>make(['I just noticed something.','You have been so patient with each other.','This is amazing.','Thank you!','Are you normally so polite?','No, never.','Such good friends!','What about tomorrow?']);
const g={2:{praise:.68},6:{praise:.5}};
const laughter={laughs:[{time:14,score:.4},{time:14.5,score:.34}]};
const pair=()=>make(['Here is our first contestant.','The drummer has a beautiful red jacket.','We brought you the bass player.','Why is the hat so small?',
 'An original choice.','Is that a jacket or an old curtain?','A curtain on stage?','Curtain, sure.','What a show.']);
const show={1:{demonstrate:.51}};
test('dialogue support uses only batched examples and subtracts ordinary or technical speech',async()=>{
 const batches=[];
 const evaluate=await probes.initialize(async b=>{batches.push(b.length);return b.map(s=>s===probes.examples[0]?[1,0]:[0,1]);},dot);
 assert.equal(batches.reduce((a,b)=>a+b),probes.examples.length);
 assert.ok(batches.every(n=>n<=16));
 assert.deepEqual(evaluate([1,0]),{plan:1});
 assert.equal(evaluate([0,1]),undefined);
 assert.equal(evaluate([.71,.7]),undefined);
 for(const invalid of [[Number.NaN,0],[1],[],[3,0]])assert.equal(evaluate(invalid),undefined);
 assert.equal(probes.compare([[1,0]],dot),undefined);
});
test('reassemble a split question, keep the answer and exclude the following prompt',()=>{
 const rows=quiz(),copy=structuredClone(rows);
 const picks=trial(rows,q);assert.equal(picks.length,1);
 const [p]=picks;
 assert.equal(p.narrative.sequence,'recall');
 assert.equal(p.start,1.88);
 assert.equal(p.end,rows[5].end);
 assert.equal(p.narrative.nextTurn,414);
 assert.ok(p.checkBeforeUse&&p.narrative.preserveScreen);
 assert.deepEqual(p.narrative.beats.map(b=>b.start),[402,408,412]);
 assert.deepEqual(rows,copy);
});
test('ordinary answer, hesitation without a resolution and high scores on their own do not pass',()=>{
 for(const s of [{},{3:{failure:.3}},{3:{failure:1.2}},{3:{failure:NaN}},{3:{result:.9}}])assert.deepEqual(trial(quiz(),s),[]);
 assert.deepEqual(trial(quiz().slice(0,6),q),[]);
 const rows=quiz().map(l=>l.text);rows[2]='Ottawa.';rows[4]='Final answer.';
 assert.deepEqual(trial(make(rows),q),[]);
});
test('support requires both unchanged context and an unambiguous exact clock',()=>{
 const rows=quiz(),r=rows[3];
 const record={start:r.start,end:r.end,evidence:rows.slice(2,5).map(l=>l.text).join(' '),support:q[3]};
 for(const semantics of [[{...record,end:r.end+.01}],[record,record],[{...record,evidence:'Old wording.'}],[{...record,start:1}]]){
  assert.deepEqual(trial(rows,q,{reactions:{semantics}}),[]);
 }
});
test('a later recount is attached only with a specific verdict, explanation and outcome in order',()=>{
 const rows=delayed(),[p]=trial(rows,d);
 assert.equal(p.narrative.sequence,'recount');
 assert.equal(p.end,rows[7].end);
 assert.equal(p.replyEvidence,rows[5].text);
 for(const role of Object.keys(d))assert.deepEqual(trial(rows,{...d,[role]:undefined}),[]);
 for(const i of [3,5,6]){
  const altered=rows.map(l=>l.text);altered[i]='I can see the clock.';
  assert.deepEqual(trial(make(altered),d),[]);
 }
});
test('a request keeps the offer and refusal, surfaces a voice gap and stops before a new suggestion',()=>{
 const rows=offer(),[r]=withVoice(rows,p,v);
 assert.equal(r.narrative.sequence,'request');
 assert.equal(r.end,rows[5].end);assert.equal(r.start,.88);
 assert.deepEqual(r.narrative.gaps,[{kind:'audio',start:406.85,end:409.3}]);
 assert.match(r.narrative.warnings.join(' '),/spraak/);
 assert.equal(withVoice(rows,p,[]).length,0);
 assert.equal(withVoice(rows,p,[v[0],v[0]]).length,0);
 assert.equal(withVoice(rows,p,v.map(s=>({...s,score:1.2}))).length,0);
 assert.equal(withVoice(rows,{5:{decline:.8}},v).length,0);
});
test('a compliment needs a reply, habit contrast and corroborating reaction before the closing line',()=>{
 const rows=group(),[p]=trial(rows,g,laughter);
 assert.equal(p.narrative.sequence,'reversal');
 assert.equal(p.replyEvidence,'No, never.');
 assert.equal(p.end,rows[6].end);
 assert.deepEqual(trial(rows,g),[]);
 assert.deepEqual(trial(rows,g,{laughs:Array(3).fill(laughter.laughs[0])}),[]);
 assert.deepEqual(trial(rows,g,{laughs:[{time:3,score:.55},{time:5,score:.6}]}),[]);
 const plain=rows.map(l=>l.text);plain[5]='Always.';
 assert.deepEqual(trial(make(plain),g,laughter),[]);
});
test('only an interior, short grammatical pickup can have an uncertain onset and it gets a warning',()=>{
 const rows=group();rows[1].words[0].estimated=true;
 const [p]=trial(rows,g,laughter);assert.match(p.narrative.warnings.join(' '),/geschatte tijd/);
 rows[1].words[1].estimated=true;assert.deepEqual(trial(rows,g,laughter),[]);
 const other=group();other[1].words.at(-1).estimated=true;assert.deepEqual(trial(other,g,laughter),[]);
});
test('a comparison needs both presentations, a topic callback and a second matching voice cue',()=>{
 const rows=pair(),[p]=trial(rows,show);
 assert.equal(p.narrative.sequence,'comparison');assert.equal(p.end,rows[7].end);
 for(const i of [0,2,3,5,6,7]){
  const altered=rows.map(l=>l.text);altered[i]='It is late.';
  assert.deepEqual(trial(make(altered),show),[]);
 }
});
test('recorded evidence never overrides manual changes, chapter, word or privacy exclusions',()=>{
 for(const flag of [{manual:true},{sensitive:true},{loopAdjusted:true},{blocked:true},{locked:true},{locks:{captions:true}},{language:'nl'},
  {sparse:true},{privacyReview:{}},{uncertainSpeech:true},{timing:'estimated'},{chapterEnd:true},{chapterStart:true},{quality:.6}]){
  const rows=quiz();Object.assign(rows[3],flag);assert.deepEqual(trial(rows,q),[],JSON.stringify(flag));
 }
 for(const flag of ['sensitive','manual','estimated','locked','blocked']){
  const rows=quiz();rows[4].words[0][flag]=true;assert.deepEqual(trial(rows,q),[],flag);
 }
 const rows=delayed().map(r=>r.text);rows[4]='My login code is 890712.';
 assert.deepEqual(trial(make(rows),d),[]);
});
test('no full-motion override for silence, a frozen view, a solitary flash or a global fade',()=>{
 const good={peak:.12,next:.04,changed:3,area:15},other={...good,area:12};
 assert.equal(localActivity([good,good],0,2),true);
 assert.equal(localActivity([good,other],0,2),false);
 assert.equal(localActivity([good,{...good,changed:47}],0,2),false);
 assert.equal(localActivity([good,{...good,next:0}],0,2),false);
 for(const extra of [{levels:Array(48).fill(0)},{motion:Array(48).fill(0)},{motion:[]},{levels:[]},{motion:Array(48).fill(NaN)}]){
  assert.deepEqual(trial(quiz(),q,extra),[]);
 }
});
