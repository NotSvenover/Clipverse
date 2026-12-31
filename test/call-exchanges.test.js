'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const calls=require('../lib/call-exchanges');
const {scan}=require('../lib/reveal-stories');
const source={platform:'YouTube',media:{duration:900,width:1920,height:1080,audio:true}};
const options={preset:'viral-streamer',selection:'auto',range:'story',storyMix:true,language:'en',asr:true,threshold:58};
function cue(start,text,duration=1.6){
 const tokens=text.split(' '),step=duration/tokens.length;
 return {text,start,end:start+duration,timing:'aligned',language:'en',quality:.91,
  words:tokens.map((text,i)=>({text,start:start+i*step,end:start+(i+1)*step-.01}))};
}
const lines=items=>items.map((s,i)=>cue(10+2*i,s));
const change=(rows,i,text)=>rows.with(i,cue(rows[i].start,text));
const find=(rows,extra={})=>scan(rows,{source,options,...extra}).filter(p=>p.kind==='call-challenge');
const stories=require('../lib/dialogue-stories');
const scene=rows=>scan(rows,{source,options}).filter(p=>p.kind==='dialogue-story');
const occasion=lines(['Can we meet on Monday?','Yes, I can meet on Monday.',
 'Okay.',"Let's meet on Friday instead.","That's my sister's birthday!",'I totally forgot.']);
const invitation=lines(['Would you like to work together?', "I'm good off that.",
 "I'm way too good for you.",'What do you mean?', "You're too good for me?",
 'Ask someone else.', 'Could we meet in Rome?', 'Absolutely!', 'Count me in.',
 "We haven't reserved anything yet."]);
test('a restated scheduling request keeps its actual setup and cannot hide a different date',()=>{
 const rows=lines(['Please tell me which days you are free in','November.',
  'I can tell you from the 2nd to the 9th.','Can we meet on the fourth?',
  'Yes, we can meet on the 4th.',"Well, let's do the let's do the fifth.",
  "That's our wedding anniversary.",'I forgot.']);
 const choices=scene(rows);
 assert.deepEqual(choices.map(p=>p.captions),[rows]);
 for(const text of ["Let's do the third, let's do the fifth.","Let's do the fourth.","We can meet on the fourth."])
  assert.deepEqual(scene(change(rows,5,text)),[]);
 const hidden=structuredClone(rows);hidden[0].words[1].private=true;
 assert.deepEqual(scene(hidden),[]);
});
test('a reply may echo a boast in the same question without rewriting the speech',()=>{
 const rows=lines([invitation[0].text,...invitation.slice(1,3).map(r=>r.text),
  "What does that mean you're too good for me?",...invitation.slice(5).map(r=>r.text)]);
 assert.deepEqual(scene(rows).map(p=>p.captions),[rows]);
 assert.deepEqual(scene(change(rows,3,"What does that mean you're not too good for me?")),[]);
});
test('a change of date only lands when the speaker recalls and admits the personal conflict',()=>{
 const before=structuredClone(occasion),[hint]=stories.windows(occasion);
 assert.deepEqual(hint,{start:10,end:21.6,peak:18,kind:'dialogue-story'});
 const picks=scene(occasion);
 assert.equal(picks.length,1);
 assert.equal(picks[0].peak,occasion[4].start);
 assert.deepEqual(picks[0].captions,occasion);
 assert.deepEqual(occasion,before);
 for(const [i,text] of [
  [0,'Can we do that?'],[1,'I can meet on Tuesday.'],[1,'Maybe.'],[3,"Let's meet on Monday."],
  [4,"That's our team meeting."],[4,"That's not my birthday."],[5,'I did not forget.'],[5,'I forgot?']
 ]){
  const rows=change(occasion,i,text);
  assert.deepEqual(stories.windows(rows),[],text);
  assert.deepEqual(scene(rows),[],text);
 }
});
test('written and spoken ordinal days refer to the same date and the search pass can request a missing reply',()=>{
 const rows=lines(['You want to do the seventh?', 'We can do the 7th.', "Let's do the eighth.",
  "It's our wedding anniversary.",'I forgot.']);
 assert.equal(scene(rows).length,1);
 assert.deepEqual(scene(change(rows,2,"Let's do the 7th.")),[]);
 const incomplete=[rows[0],...rows.slice(2)];
 assert.equal(stories.windows(incomplete).length,1);
 assert.deepEqual(scene(incomplete),[]);
});
test('an insult must be echoed and reversed by a specific invitation and firm acceptance',()=>{
 const picks=scene(invitation);
 assert.equal(picks.length,1);
 assert.equal(picks[0].peak,invitation[7].start);
 assert.deepEqual(picks[0].captions,invitation);
 assert.equal(picks[0].replyEvidence,invitation.at(-1).text);
 for(const [i,text] of [
  [0,'Can we talk?'],[2,"I'm not too good for you."],[3,'Whatever.'],[4,"He's too good for me?"],
  [6,'Can we go somewhere?'],[7,'Maybe?'],[8,"I'm not in."],[9,'Actually, forget it.']
 ]){
  const rows=change(invitation,i,text);
  assert.deepEqual(stories.windows(rows),[],text);
  assert.deepEqual(scene(rows),[],text);
 }
 assert.deepEqual(scene(change(change(invitation,1,"Let's work together."),5,'Interesting.')),[]);
});
test('a concrete invitation and the reaction can span ASR cues without modifying a caption',()=>{
 const complete=lines(['So I was wondering if you wanted to do a','stream with us.',
  ...invitation.slice(1,7).map(r=>r.text),'Yes, dude.','Count me in.']);
 const [pick]=scene(complete);
 assert.deepEqual(pick.captions,complete);
 assert.equal(pick.peak,complete[8].start);
});
test('the master must resolve every uncertain word and retain privacy and continuity',()=>{
 for(const input of [invitation,occasion]){
  for(const field of ['estimated','checkText','cutSound']){
   const rows=structuredClone(input);
   rows[1].words[0][field]=true;
   assert.equal(stories.windows(rows).length,1);
   assert.deepEqual(scene(rows),[]);
  }
  for(const flag of ['sensitive','locked','chapterStart','private','manual','blocked','protected']){
   const rows=structuredClone(input);
   rows[1][flag]=true;
   assert.deepEqual(stories.windows(rows),[]);
   assert.deepEqual(scene(rows),[]);
  }
  for(const extra of ['Just kidding!','Actually no.','I lied.']){
   const rows=[...input,cue(input.at(-1).end+.1,extra)];
   assert.deepEqual(scene(rows),[]);
  }
 }
});
test('one recording may contain multiple independent surprises, but each must open with its own premise',()=>{
 const combined=[...occasion,...invitation.map((r,i)=>cue(50+2*i,r.text))];
 assert.deepEqual(scene(combined).map(p=>p.peak),[occasion[4].start,64]);
 for(const rows of [invitation,occasion]){
  const slow=rows.map((r,i)=>cue(10+2*i+Number(i>0)*2,r.text,i===0?4:1.6));
  assert.equal(stories.windows(slow).length,1);
  assert.deepEqual(scene(slow),[]);
 }
 for(const text of ['A new topic.', 'Call you back.', 'My access code is five six seven eight.',
  'We should talk about medication.']){
  const rows=lines([...invitation.slice(0,5).map(r=>r.text),text,...invitation.slice(5).map(r=>r.text)]);
  assert.deepEqual(stories.windows(rows),[],text);
  assert.deepEqual(scene(rows),[],text);
 }
});
const plan=lines([
 'Will you be in Madrid for the finals?', 'When do you want me to be there?',
 'I never got picked for the tournament.', 'I know why you never got picked.',
 'Why?', 'Because you are too slow.', 'Too slow?', 'I’m faster than you!',
 'As soon as my ankle is better I’ll race you.', 'Are you sure?', 'Yes, I’m good.',
 'We have to wait until my ankle is better.', 'Okay, sure.', 'Alright, we’ll do it.',
 'So are you coming to Spain next month?'
]);
test('opens on the concrete planning question and keeps the condition, reply and final agreement',()=>{
 const snapshot=structuredClone(plan),[p]=find(plan);
 assert.equal(p.captions[0].text,plan[0].text);
 assert.equal(p.peak,plan[5].start);
 assert.equal(p.replyEvidence,plan[13].text);
 assert.deepEqual(p.captions.map(r=>r.text),plan.slice(0,14).map(r=>r.text));
 assert.deepEqual(calls.windows(plan),[{kind:'call-challenge',start:10,end:37.6,peak:20}]);
 assert.equal(require('../lib/moment-value').assess(p).tier,'strong');
 assert.deepEqual(plan,snapshot);
 for(const extra of [{used:[p]},{provisional:[p]},{insets:new Set([24])},{blocked:()=>true},
  {options:{...options,threshold:100}},{options:{...options,storyMix:false}}])assert.deepEqual(find(plan,extra),[]);
});
test('a split opening can lose a preamble at an aligned pause, without altering a single retained word time',()=>{
 const start=cue(6,'So let me ask you: will you be in Madrid for',3.3);
 for(const w of start.words.slice(5)){w.start+=.55;w.end+=.55;}
 start.end+=.55;
 const rows=[start,cue(10,'the finals?'),...plan.slice(1)];
 const [p]=find(rows);
 assert.equal(p.hook,'will you be in Madrid for the finals?');
 assert.equal(p.start,start.words[5].start-.14);
 assert.equal(p.segments[0].start,p.start);
 assert.deepEqual(p.captions[0].words,start.words.slice(5));
 assert.equal(p.captions[0].text,'will you be in Madrid for');
 assert.ok(start.words[9].end-p.start<3);
 assert.deepEqual(find([{...start,timing:'estimated'},...rows.slice(1)]),[]);
});
test('a different setback and conditional match work when a single turn contains the comeback and contest',()=>{
 const rows=lines(['Can you play at the festival?','I was not invited to the event.',
  'I know why you were not invited.', 'Because your aim is terrible.', 'I can beat you in a rematch once',
  'my controller is fixed.', 'Deal.']);
 const [p]=find(rows);
 assert.equal(p.hook,rows[0].text);
 assert.equal(p.end,rows.at(-1).end+.14);
 assert.equal(p.replyEvidence,'Deal.');
});
test('do not isolate a punch line or hide a missing premise, changed subject, refusal or pending condition',()=>{
 for(const [i,s] of [[0,'When do you want me to be there?'],[0,'Can you do it?'],
  [2,'I never got invited to the festival.'],[3,'I know why you were invited.'],[5,'I have no idea.'],
  [6,'Actually, new topic.'],[8,'I have a good coach.'],
  [9,'No, I am not doing it.'],[9,'What do you want for lunch?'],[11,'Next question.']]){
  assert.deepEqual(find(change(plan,i,s)),[],s);
 }
 assert.deepEqual(find(plan.slice(1)),[]);
 assert.deepEqual(find(change(change(plan,7,'I think so.'),8,'We have a rematch once the tournament starts.')),[]);
 assert.deepEqual(find(plan.slice(0,12)),[]);
 assert.deepEqual(find([...plan.slice(0,14),cue(38,'Actually, no.')]),[]);
 assert.deepEqual(find([...plan.slice(0,8),cue(26,'We can race you.'),cue(28,'Deal.')]),[]);
});
test('a coarse recognition window allows another listen, never an edit with invented words or an unresolved tail',()=>{
 const coarse=plan.slice(0,12);
 coarse[8]={...coarse[8],words:undefined,timing:undefined};
 coarse[11]=cue(35.9,coarse[11].text);
 assert.deepEqual(calls.windows(coarse),[{start:10,end:37.5,peak:20,kind:'call-challenge'}]);
 assert.deepEqual(find(coarse),[]);
 assert.deepEqual(calls.windows(coarse.with(11,cue(40,coarse[11].text))),[]);
 assert.deepEqual(find(plan.with(8,coarse[8])),[]);
});
test('never send private, ambiguous or interrupted dialogue to the second pass',()=>{
 for(const patch of [{chapterStart:true},{chapterEnd:true},{manual:true},{blocked:true},{quality:.35},
   {repetitionDetected:true},{private:true},{privacyReview:{}},{sensitive:true},{words:[null]},
   {words:[{...plan[7].words[0],text:'@handle'}]},{language:'nl'}]){
  const rows=plan.with(7,{...plan[7],...patch});
  assert.deepEqual(calls.windows(rows),[]);
  assert.deepEqual(find(rows),[]);
 }
 for(const s of ['My password is confidential.','Promo code limited edition.','New topic.']){
  assert.deepEqual(calls.windows(change(plan,6,s)),[]);
 }
});
