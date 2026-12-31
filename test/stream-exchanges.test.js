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
// Observed recognition and cue bounds, including the imperfect wording.
// Only the individual word times are synthetic.
const call=[
 [540.64,542.44,'You want to fight Russell?'],
 [542.44,546.74,'Yeah, because I sent him a box of paint tops and said to give it to each of you.'],
 [546.78,547.52,'No, we got them.'],
 [547.52,549.02,"Ron's wearing them right now."],
 [549.6,555.2,"Ron's wearing it. Ron's doing 72 hours in a white room and we gave him the tanks yesterday to wear them."],
 [555.76,558.88,"Oh, hell yeah. I know I have my box too. I'm pretty sure my box in my room."],
 [558.88,560.88,'But if you want to fight Russell, I could set it up.'],
 [560.88,562.4,'No, he spared. He spared.'],
 [562.4,565.52,'Because he was like, I never got it, so I was mad, but he spared.']
].map(([start,end,text])=>({...cue(start,text,end-start),timing:'estimated',end}));
test('a disputed plan opens on the named question and finishes the explanation before the next topic',()=>{
 const previous=cue(537.7,'Tell him I want to fight him on brand rest or something.',2.28);
 const again=cue(565.52,"Oh, so you don't want to fight Russell anymore?",1.84);
 const after=cue(567.36,'No, but yes, I do want to give you a full day. I need the full day full health day.',4.64);
 const found=select([previous,...call,again,after]);
 assert.deepEqual(found.map(p=>p.kind),['withdrawn-plan']);
 const [p]=found;
 assert.deepEqual(p.segments,[{start:540.5,end:565.52}]);
 assert.deepEqual(p.captions.map(r=>r.text),call.map(r=>r.text));
 assert.equal(p.peak,560.88);
 assert.equal(p.replyEvidence,call.at(-1).text);
 assert.equal(require('../lib/moment-value').assess(p).tier,'strong');
 assert.deepEqual(scan(call,{source,options,used:[p]}),[]);
 assert.deepEqual(scan(call,{source,options,provisional:[p]}),[]);
 assert.deepEqual(scan(call,{source,options,insets:new Set([548])}),[]);
});
test('a different proposal and corrected event can settle the same kind of misunderstanding',()=>{
 const rows=[
  'Do you want to report Emily?', 'Because I ordered the tickets yesterday.',
  'Actually, they received them.', 'The tickets are on the table.',
  'Do you still want to report Emily?', 'Nah, we’re good.',
  'I thought they didn’t receive them, but we’re good.'
 ].map((text,i)=>cue(10+2*i,text));
 assert.deepEqual(select(rows).map(p=>p.kind),['withdrawn-plan']);
 const explicit=rows.with(2,cue(14,'But they received the tickets.'))
  .with(6,cue(22,'I thought they never received the tickets, but we’re good.'));
 assert.deepEqual(select(explicit).map(p=>p.kind),['withdrawn-plan']);
 rejectLines(rows,[[0,'Do you want to report her?'],[2,'Actually, they sent them.'],
  [2,'But they received the flowers.'],[6,'I thought they never received the flowers, but we’re good.'],
  [3,'The cards are on the table.'],[4,'Do you still want to report Sarah?'],
  [4,'Do you still want to block Emily?'],[5,'No, I am still angry.'],
  [6,'I thought they didn’t receive them, but we’re not good.']],select);
});
test('a skeptical reaction and a scheduling joke do not establish a withdrawn plan',()=>{
 for(const lines of [
  ["I want to get working out.","I want to be in the gym.","Why are you making that face?",
   "Ah!","All right, continue.","I'm going to believe you.","I'm going to believe what you're saying."],
  ["Okay, so, so, can we do something for sure in either January or February of the New Year?",
   "No, we can do it in 2028.","That's up!","I'm not kidding, yes!","Okay, let's do it!"]
 ]){
  const rows=lines.map((text,i)=>cue(20+i*2,text));
  assert.equal(select(rows).some(p=>p.kind==='withdrawn-plan'),false);
 }
});
test('a disputed plan requires evidence, a matching withdrawal and an intact spoken setup',()=>{
 rejectLines(call,[[1,'Yes, I do.'],[2,'No, we never got them.'],[3,"What's for lunch?"],
  [4,'I think it is really interesting.'],[5,'Sure thing.'],[6,'What about tomorrow?'],
  [7,'Yeah, I still want to.'],[8,'Because he was like, I never got it, so I was mad.'],
  [8,'I never got it, but he spared...']],select);
 assert.deepEqual(select(call.slice(0,-1)),[]);
 assert.deepEqual(select(call.slice(1)),[]);
 assert.deepEqual(select([...call,cue(565.52,'Just kidding!')]),[]);
 assert.deepEqual(select(call.with(0,cue(539.5,call[0].text,2.94))),[]);
 for(const [i,patch] of [[0,{quality:.55}],[0,{words:[]}],[4,{chapterEnd:true}],[7,{private:true}],[8,{blocked:true}]]){
  assert.deepEqual(select(change(call,i,patch)),[]);
 }
});
const bikes=['What do those bikes cost?','They are $600 each.','Wait, for one bike?','Yes.',
 'I’d rather rent a bike instead.'].map((text,i)=>cue(10+2*i,text));
function pricePass(rows,extra={}){
 const job={},trace=require('../lib/selection-trace').tracker(job);
 const picks=scan(rows,{source,options,trace,...extra});
 return {picks,review:job.selectionTrace?.events.filter(r=>r.status==='deferred')||[]};
}
test('a confirmed unit price needs an explicit choice on the same subject',()=>{
 const {picks,review}=pricePass(bikes);
 assert.deepEqual(picks.map(p=>p.kind),['unit-price']);
 assert.deepEqual(review,[]);
 assert.equal(picks[0].peak,bikes[2].start);
 assert.equal(picks[0].replyEvidence,bikes.at(-1).text);
 assert.deepEqual(picks[0].captions.map(c=>c.text),bikes.map(c=>c.text));
 for(const extra of [{used:picks},{provisional:[{...picks[0],kind:'Prijscheck'}]},{blocked:()=>true},
   {insets:new Set([14])},{options:{...options,threshold:100}}]){
  assert.deepEqual(pricePass(bikes,extra),{picks:[],review:[]});
 }
});
test('price context, unit and final choice survive shorter recognition cues without new text',()=>{
 const rows=['How expensive is this trip?','I checked the flight prices.',
  'How much?', 'The flights are around 10 K ish','each.', 'About 10k for everyone individually.',
  'Wait for one','ticket?', 'Yeah, yeah.', 'I’m not trying to say 10k.', 'Okay.',
  'I’m down to sit in','the back of the plane.'].map((text,i)=>cue(10+1.5*i,text,1.3));
 const {picks,review}=pricePass(rows);
 assert.deepEqual(picks,[]);
 assert.deepEqual(review.map(r=>[r.reason,r.start,r.peak,r.end]),[['uncertain_outro',9.86,19,29.46]]);
 assert.equal(JSON.stringify(review).includes('flight'),false);
 assert.deepEqual(pricePass(rows.slice(0,-1)),{picks:[],review:[]});
 for(const patch of [{timing:'estimated'},{quality:.65}]){
  const uncertain=pricePass(change(bikes,4,patch));
  assert.deepEqual(uncertain.picks,[]);
  assert.equal(uncertain.review.length,1);
 }
});
test('unit price does not promote an ad, chat estimate, hypothetical, generic or interrupted response',()=>{
 for(const [i,text] of [[0,'How much?'],[0,'What do those bikes cost with a promo code?'],
  [1,'Chat says $600 each.'],[1,'They are $600 each if you get a membership.'],
  [1,'They are $600 per month.'],[1,'Each day I check the price. It is $600.'],
  [1,'They cost $600 total.'],[1,'They are $600 each. No, $700 each.'],
  [2,'Seriously?'],[2,'For one watch?'],[3,'Yes?'],[3,'Maybe.'],
  [4,'Wow, that is expensive!'],[4,'I’d rather catch the train.'],[4,'I’d rather rent a bike but'],
  [4,'I’d rather rent a bike because...'],[4,'I’d rather rent a bike instead of.'],
  [4,'I’d rather rent a bike. Use my code.']]){
  assert.deepEqual(pricePass(bikes.with(i,cue(bikes[i].start,text))),{picks:[],review:[]},text);
 }
 for(const rows of [bikes.slice(1),bikes.slice(0,-1),change(bikes,1,{chapterEnd:true}),
  change(bikes,2,{privacyReview:true}),change(bikes,4,{blocked:true}),bikes.with(4,cue(33,bikes[4].text)),
  [...bikes.slice(0,-1),cue(18,'I’d rather rent a bike but'),cue(20,'Okay.')],
  [cue(8,'Sponsored by the shop.'),...bikes],[...bikes,cue(20,'Actually, I will buy it.')]]){
  assert.deepEqual(pricePass(rows),{picks:[],review:[]});
 }
});
test('a correction can be split mid-sentence with a brief echo of the same proof',()=>{
 const rows=['You wanna report Maria?','Because I ordered a box of books and said','to hand them out.',
  'No, we got them.','She’s reading them right now.','She’s reading it?','The box is right here.',
  'Do you still want to report Maria?','No, we’re good.','We’re good.','I thought you never got it, but',
  'we’re good.'].map((text,i)=>cue(10+1.5*i,text,1.4));
 const [p]=select(rows);
 assert.equal(p.kind,'withdrawn-plan');
 assert.equal(p.peak,rows[8].start);
 assert.deepEqual(p.captions.map(c=>c.text),rows.map(c=>c.text));
 assert.deepEqual(select(rows.with(5,cue(rows[5].start,'Is he buying it?',1.4))),[]);
 assert.deepEqual(select(change(rows,2,{chapterStart:true})),[]);
});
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
 cue(10,'Name a stone fruit.'),cue(12,'Oh, this is easy.'),cue(14,'Apple?'),
 cue(16,'Pear?'),cue(18,'Watermelon.'),cue(24,'What the fuck is a stone fruit?'),
 cue(26,'Do you just put a stone into it?')
];

const denial=[
 cue(10,'Brother, you missed checkmate this game.'),cue(12,'Cap!',.7),cue(13,'Cap.',.7),
 cue(14.5,'You missed mate in one.'),cue(16.2,'Cap!',.7),cue(24,'We did it.'),
 cue(50,'You missed a checkmate this game.'),cue(52,'Slow down and focus on your attacks.'),
 cue(56,'Oh my god, I did miss it.'),cue(58,'I did miss it.')
];
const radar={...source,platform:'Twitch',radar:{version:require('../lib/archive').version,vod:'1234567890',
 origin:100,scan:{start:120,end:190},start:20,end:90,mediaEnd:300}};
const checkMate=(x,changes={})=>scan(x,{source:radar,options,...changes});
test('a denial needs a matching review and a complete admission, preserving the repeated reaction',()=>{
 assert.deepEqual(run(denial),[{type:'missedMate',parts:[[0,2,.2],[6,6,.16],[8,9,.1]],beat:6,name:denial[0].text}]);
 const [pick]=checkMate(denial);
 assert.equal(pick.kind,'missed-mate');
 const assess=require('../lib/moment-value').assess;
 assert.notEqual(assess(pick).tier,'strong');
 assert.notEqual(assess({...pick,captions:pick.captions.slice(0,4)}).tier,'strong');
 assert.notEqual(assess({...pick,sensitive:true}).tier,'strong');
 assert.equal(pick.peak,50);
 assert.deepEqual(pick.captions.map(c=>c.text),[0,1,2,6,8,9].map(i=>denial[i].text));
 assert.deepEqual(select(denial),[]);
 assert.deepEqual(checkMate(denial,{insets:new Set([51])}),[]);
 assert.deepEqual(checkMate(denial,{used:[pick]}),[]);
 for(const patch of [{chapterStart:true},{chapterEnd:true},{private:true},{manual:true}]){
  assert.deepEqual(checkMate(change(denial,5,patch)),[]);
 }
});
test('a later general coaching tip cannot settle a specific claim, even with a clear opener',()=>{
 const vague=denial.with(6,cue(50,'You’ve missed a few checkmates lately.'));
 assert.deepEqual(checkMate(vague.with(0,cue(10,'Brother, you missed mate three times.'))),[]);
 assert.deepEqual(checkMate(vague),[]);
 rejectLines(denial,[[6,'You missed three checkmates this game.'],[6,'You missed a checkmate lately.'],
  [6,'You missed a few checkmates this game.'],[0,'You missed mate in three.']],checkMate);
});
test('require context in played audio even with matching evidence, and recover an adjacent setup',()=>{
 const isolated=denial.with(0,cue(10,'Brother, you missed mate three times.'))
  .with(6,cue(50,'You missed three checkmates this game.'));
 const reasons=[],trace={propose:x=>x,reject:(_,reason)=>reasons.push(reason)};
 assert.deepEqual(checkMate(isolated,{trace}),[]);
 assert.deepEqual(reasons,['missing_context']);
 const setup=cue(8,'I just won that chess game.');
 const [cut]=checkMate([setup,...isolated]);
 assert.equal(cut.captions[0].text,setup.text);
 assert.equal(cut.captions[1].text,isolated[0].text);
 assert.equal(cut.segments.length,3);
 assert.equal(cut.peak,50);
 assert.equal(checkMate([setup,...denial])[0].captions[0].text,denial[0].text);
 assert.deepEqual(checkMate([setup,...isolated.with(6,cue(50,'You missed mate in three this game.'))]),[]);
 assert.deepEqual(checkMate([setup,...isolated.with(6,cue(50,'You missed two checkmates this game.'))]),[]);
 for(const before of [cue(8,'I just won!'),cue(8,'I just won the football match.'),cue(4,setup.text),
  cue(8,'I won a chess game last week.'),cue(8,'I usually win at chess.'),cue(8,'I hope I win this chess game.'),
  cue(8,'I won this chess game last year.'),cue(8,'We would have won this chess game.'),cue(8,'I wish I had won this chess game.'),
  cue(8,'I just got this chess game.'),cue(8,'I just won at chess?'),cue(8,'“I just won that chess game?”'),
  cue(6.7,setup.text,3.1),{...setup,private:true},{...setup,chapterEnd:true}])
  assert.deepEqual(checkMate([before,...isolated]),[],before.text);
 for(const intro of ['We won this chess match.','I lost this chess game.','He just won at chess.'])
  assert.equal(checkMate([cue(8,intro),...isolated])[0]?.captions[0]?.text,intro);
});
test('never claim a reversal across a change of topic, different mistake or later retraction',()=>{
 rejectLines(denial,[[3,'You missed a goal.'],[5,'Just kidding.'],[6,'You missed a few shots.'],
  [6,'You missed mate.'],[7,'No I didn’t.'],[7,'New round.']],checkMate);
 rejectLines(denial.slice(0,-1),[[8,'Oh my god.']],checkMate);
 assert.deepEqual(checkMate([...denial,cue(60,'But I was joking.')]),[]);
 assert.deepEqual(checkMate(denial.slice(0,8)),[]);
 assert.deepEqual(checkMate(denial.with(6,cue(51,'You missed a few checkmates.',4))),[]);
});
test('the same exchange works for non-chess footage with an immediate admission',()=>{
 const goals=[cue(4,'You missed a penalty kick this game.'),cue(6,'No I didn’t!'),
  cue(21,'You missed a penalty this game.'),cue(23,'Wait, I did miss that.')];
 const [pick]=select(goals);
 assert.equal(pick.kind,'denied-mistake');
 assert.equal(pick.segments.length,2);
 rejectLines(goals,[[0,'You missed a free throw.'],[1,'Sure.'],[2,'You missed three goals.'],[3,'I didn’t.']],select);
});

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
test('confidence opens on the question and keeps the boast, guesses and full reversal',()=>{
 const expected=[{type:'confidence',parts:[[0,4,.37],[5,6,.09]],beat:5,name:confidence[5].text}];
 assert.deepEqual(run(confidence),expected);
 assert.equal(select(confidence)[0].captions[0].text,'Name a stone fruit.');
 assert.deepEqual(select(confidence.with(0,cue(10,'Mame a stone fruit.'))),[]);
 assert.deepEqual(select(confidence.with(0,cue(8.7,'Name a stone fruit.',3.1))),[]);
 // The 140 ms of real pre-roll count too.
 assert.deepEqual(select(confidence.with(0,cue(8.9,'Name a stone fruit.',2.95))),[]);
 assert.equal(select(confidence.with(0,cue(8.9,'Name a stone fruit.',2.8))).length,1);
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
