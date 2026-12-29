'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {assess,describe}=require('../lib/moment-value');
const offline=require('../lib/offline-selection');
const {tracker}=require('../lib/selection-trace');
const {shortlist}=require('../lib/reference-timing');
const {duplicate}=require('../lib/highlights');
const {scan}=require('../lib/narrative');

function pick(texts,start=0,score=89){
 const captions=texts.map((text,i)=>({text,start:start+i*2,end:start+i*2+1.9,quality:.9,language:'en'}));
 const peak=captions.at(-2).start;
 return {start,end:captions.at(-1).end,peak,score,captions,storyArc:true,
  viewerEvidence:{story:true},components:{responseSignal:true}};
}
const explanation=['Could I try the new projector?','Yes, go ahead.','Does it need a cable?',
 'It stays dark because the power adapter is missing.','That explains it.'];
const surprise=['My aunt heard I won a yacht.','Where did she hear about it?',
 'I didn’t win a yacht.','She had already called my entire family!'];
const competition=['If you win the spelling contest, I shave my head.',
 'That last word is impossible.','You won the spelling contest!','No way!'];
const attempt=['Can you lift the boulder?', 'It weighs more than a horse.', 'I could try the pulley.',
 'The cable broke last time.', 'You cannot lift that with your hands.', 'Stand back.',
 'Let me roll up my sleeves.', 'Get the camera ready.', 'Here goes.',
 'I am lifting the boulder!', 'That is higher than the fence.', 'Look at the ground.',
 'How did you do that?'];
const dispute=['Did we lose?', 'They told us we were ahead.', 'No, you were behind.'];
const rank=(items,opts)=>offline.ranked(items,tracker({}),()=>false,opts);

test('editorial payoff takes priority without changing eligibility, clip bounds or the source array',()=>{
 const weak=pick(explanation,0,100),unknown=pick(['What happened?','See for yourself.'],15,94);
 const strong=pick(surprise,30,61);
 Object.assign(weak,{components:{laughter:true,responseSignal:true},kind:'Interesting',shareReason:'Amazing',
  turnEvidence:competition[2],replyEvidence:competition[3],hook:competition.join(' ')});
 const input=[weak,unknown,strong],original=structuredClone(input);
 const out=rank(input);
 assert.deepEqual(out.map(p=>[p.start,p.score,p.momentValue.tier]),[[30,61,'strong'],[15,94,'review'],[0,100,'routine']]);
 assert.deepEqual(out.map(({momentValue,...p})=>p),[strong,unknown,weak]);
 assert.deepEqual(input,original);
 assert.deepEqual(rank(input,{editorial:false}),input);
 const passed=shortlist(out,duplicate,{offline:true,minimum:65});
 assert.deepEqual(offline.prioritize(passed).map(p=>p.start),[15,0]);
 assert.deepEqual(passed.map(p=>p.start),[0,15]);
});
test('direct and pattern preferences only affect relative order inside the same tier',()=>{
 const high=pick(competition,10,89);
 const preferred={...pick(competition,20,87),editorialPreference:{preferred:true}};
 const pattern={...pick(competition,30,88),editorialPreference:{pattern:3}};
 const weaker={...pick(competition,40,90),editorialPreference:{pattern:-3}};
 const low={...pick(explanation,50,100),editorialPreference:{preferred:true,pattern:3}};
 const out=rank([weaker,low,high,preferred,pattern]);
 assert.deepEqual(out.map(p=>[p.start,p.score]),[[30,88],[20,87],[10,89],[40,90],[50,100]]);
 assert.deepEqual(offline.prioritize(out),out);
 const invalid={...out[2],start:60,editorialPreference:{pattern:'3'}};
 assert.deepEqual(offline.prioritize([out[2],invalid]),[out[2],invalid]);
});
test('editorial and feedback priorities cannot displace an eligible alternative below the absolute floor',()=>{
 const weak=pick(explanation,0,85);
 const strong={...pick(competition,1,57),editorialPreference:{preferred:true}};
 assert.equal(rank([strong,weak])[0].score,85);
 strong.score=69;
 assert.equal(rank([strong,weak],{minimum:71})[0].score,85);
 strong.end=30;
 assert.equal(rank([strong,weak],{minimum:71,storyMix:true})[0].score,69);
 assert.equal(rank([strong,weak],{minimum:77,storyMix:true})[0].score,85);
});
test('a short upload checks viewer context before comparing alternatives',()=>{
 const job={},trace=tracker(job);
 const proposal=trace.propose({...pick(competition),viewerEvidence:undefined});
 const eligible=trace.propose(pick(explanation,1,77));
 const out=offline.ranked([proposal,eligible],trace,()=>false,{storyMix:true});
 assert.equal(out.length,1);
 assert.equal(out[0].selectionId,eligible.selectionId);
 assert.equal(job.selectionTrace.events.find(r=>r.id===proposal.selectionId).reason,'viewer_context');
});
test('unfinished speech needs review but the next sentence cannot leak over a rounded source boundary',()=>{
 for(const tail of ['It’s about the width of','The reason is…','I was just about to','And then-']){
  const p=pick([...competition,tail]);
  assert.equal(assess(p).reason,'incomplete');
  p.end=p.captions.at(-1).start+.2;
  assert.equal(assess(p).reason,'incomplete');
  p.end=p.captions.at(-1).start+1e-12;
  assert.equal(assess(p).tier,'strong');
 }
});
test('a later correction must have a concrete follow-up, including across split ASR rows',()=>{
 const good=assess(pick(surprise));
 assert.deepEqual(good,assess(pick(['MY AUNT HEARD','I WON A YACHT WHERE DID SHE HEAR ABOUT IT I DID',
  'NOT WIN A YACHT SHE HAD ALREADY','CALLED MY ENTIRE FAMILY'])));
 assert.equal(good.reason,'personal');
 assert.ok(good.evidence.includes('callback'));
 assert.equal(assess(pick(['I heard the station reopened.','I was wrong.','The station closed permanently.','That is crazy.'])).tier,'strong');
 assert.notEqual(assess(pick(['She called my cousin.','I heard the station reopened.','I was wrong.'])).tier,'strong');
 assert.notEqual(assess(pick(['I heard the shop had closed.','I never called the newspaper.'])).tier,'strong');
 assert.notEqual(assess(pick(['I heard the station reopened.','I was wrong.','The concert starts now.','That is crazy.'])).tier,'strong');
 const incomplete=pick(surprise);
 incomplete.end=incomplete.captions.at(-1).start;
 assert.notEqual(assess(incomplete).tier,'strong');
});
test('a specific consequence referring back to the premise survives a competing duration bonus',()=>{
 const contest=pick(competition,10,90),short=pick(surprise,30,84);
 const unrelated=pick(['My aunt heard the yacht was for sale.','I did not get it.','She called the entire family!'],40,90);
 const out=rank([contest,unrelated,short]);
 assert.deepEqual(out.map(p=>p.start),[30,10,40]);
 assert.ok(out[0].momentValue.evidence.includes('consequence'));
 assert.ok(out[0].momentValue.evidence.includes('callback'));
});
test('a sincere reunion needs neither a joke nor a loud response',()=>{
 const p=pick(['We have not seen each other for years.','I finally made it home.','I missed you so much.']);
 assert.equal(assess(p).reason,'recognition');
 assert.notEqual(assess(pick(['Welcome back.','Love you guys.','See you next time.'])).tier,'strong');
 assert.notEqual(assess(pick(['I used to take the bus.','Thank you for the directions.'])).tier,'strong');
});
test('a connected attempt beats a bare result dispute without imposing any minimum length or deleting it',()=>{
 const fragment=pick(dispute,0,100),story=pick(attempt,20,71),quick=pick(competition,60,95);
 const out=rank([fragment,story,quick],{storyMix:true});
 assert.deepEqual(out.map(p=>[p.start,p.momentValue.reason]),[[60,'outcome'],[20,'attempt'],[0,'dispute']]);
 assert.equal(out[1].momentValue.tier,'strong');
 assert.equal(out[2].momentValue.tier,'routine');
 assert.doesNotMatch(JSON.stringify(out[1].momentValue)+describe(out[1].momentValue),/boulder|pulley/i);
 assert.deepEqual(rank([fragment,story,quick],{editorial:false}),[fragment,quick,story]);
 const compact=pick([attempt[0],attempt[4],attempt[9],attempt.at(-1)]);
 assert.deepEqual(assess(compact),out[1].momentValue);
 assert.deepEqual(assess(pick(['CAN YOU LIFT THE','BOULDER? YOU CANNOT LIFT THAT',
  'WITH YOUR HANDS. I AM LIFTING','THE BOULDER! HOW DID YOU DO THAT?'])),out[1].momentValue);
});
test('when the same attempt has two eligible openings the direct one wins an otherwise equal score',()=>{
 const intro=['What is for lunch?', 'Soup and a sandwich.'];
 const full=pick([...intro,...attempt]),focused=pick(attempt,4);
 assert.equal(assess(full).reason,'attempt');
 assert.ok(!assess(full).evidence.includes('callback'));
 assert.ok(assess(focused).evidence.includes('callback'));
 assert.deepEqual(rank([full,focused]).map(p=>p.start),[4]);
 assert.deepEqual(rank([{...full,editorialPreference:{preferred:true}},focused]).map(p=>p.start),[0]);
});
test('a repeated subject alone cannot join proposals across an interruption, a missing action or an early reaction',()=>{
 const [setup,problem,action,reaction]=[attempt[0],attempt[4],attempt[9],attempt.at(-1)];
 for(const lines of [[setup,action,reaction],[setup,problem,reaction,action],[setup,problem,'I am lifting a suitcase!',reaction],
   [setup,'I cannot sing.',action,reaction],[setup,problem,'On another note.',action,reaction],
   [setup,problem,'I am going to lift the boulder.',reaction],[setup,problem,'Next round.',action,reaction]]){
  assert.notEqual(assess(pick(lines)).tier,'strong');
 }
 const p=pick([setup,problem,action,reaction]);
 for(const part of [{start:0,end:3.9},{start:4,end:5.9},{start:6,end:7.9}]){
  const segments=[{start:0,end:part.start},{start:part.end,end:p.end}].filter(s=>s.end>s.start);
  assert.notEqual(assess({...p,segments}).tier,'strong');
 }
 for(const flag of [{manual:true},{quality:.1},{blocked:true},{sensitive:true},{chapterStart:true}]){
  const copy=structuredClone(p);
  Object.assign(copy.captions[1],flag);
  assert.equal(assess(copy).tier,'review');
 }
});
test('a scene can develop for more than a minute while the same subject stays in play',()=>{
 const p=pick(['Where is the compass?', 'Check the first bag.', 'That one is empty.',
  'The compass is in my pocket.', 'You cannot read it in the dark.', 'Hold the flashlight.',
  'We’re using the compass!', 'No way!']);
 for(const r of p.captions){r.start*=5;r.end*=5;}
 p.end*=5;
 p.peak*=5;
 assert.ok(p.end>60);
 assert.equal(assess(p).reason,'attempt');
});
test('a named event, a concrete consequence or a supported visual reaction protects a brief result',()=>{
 for(const p of [pick(['Did we lose the relay race?',...dispute.slice(1)]),pick([...dispute,'They paid the other team!']),
   {...pick(dispute),visualLead:true},{...pick(dispute),components:{laughter:true}}]){
  assert.notEqual(assess(p).reason,'dispute');
 }
});
test('a verdict must follow the challenge and precede the response',()=>{
 assert.equal(assess(pick(competition)).reason,'outcome');
 for(const lines of [competition.slice(0,3),competition.slice(1),[competition[2],competition[0],competition[3]],
   ['How do I use this scanner?','Press the green button.','Okay.'],['No way!','Oh my God!','Crazy!']])
  assert.notEqual(assess(pick(lines)).tier,'strong');
 assert.equal(assess(pick(['Is it ready?','Yeah, it is.','Thank you!'])).tier,'routine');
 const parts=pick(competition);
 parts.segments=[{start:0,end:3.9},{start:6,end:7.9}];
 assert.notEqual(assess(parts).tier,'strong');
 parts.segments.reverse();
 parts.segments[0].start=4;
 assert.notEqual(assess(parts).tier,'strong');
});
test('typed episodes need evidence in source time; an unverified reveal remains available',()=>{
 const p=pick(['Last year I was an amateur.','I lost my job.','Things were tough.',
  'I kept going.','Fast forward nine months.','We finally won the league.','We have our own clubhouse now.']);
 const arc=scan(p.captions,30,{episodes:true}).find(p=>p.narrative?.episode==='turnaround');
 const complete={...arc,captions:p.captions};
 assert.equal(assess(complete).tier,'strong');
 const n=arc.narrative;
 assert.notEqual(assess({...complete,narrative:{...n,beats:n.beats.slice(0,2)}}).tier,'strong');
 assert.notEqual(assess({...complete,start:3}).tier,'strong');
 const beats=n.beats.map(b=>b.role==='turn'?{...b,role:'visual-change'}:b);
 const visual={...complete,narrative:{beats},captions:[],score:72};
 assert.equal(assess(visual).reason,'visual');
 assert.equal(assess({...visual,narrative:{beats,sequence:'impact'}}).reason,'action');
 assert.equal(rank([visual,pick(competition,40)]).length,2);
});
test('private or unreliable cues cannot earn a promotion or appear in an explanation',()=>{
 const p=pick(surprise);
 for(const flag of [{manual:true},{repetitionDetected:true},{loopAdjusted:true},{quality:.2},{sensitive:true},
  {blocked:true},{privacyReview:{}},{chapterEnd:true},{chapterStart:true},{words:[{text:'secret',sensitive:true}]}]){
  const copy=structuredClone(p);
  Object.assign(copy.captions[1],flag);
  assert.equal(assess(copy).tier,'review');
 }
 const value=assess(pick([...surprise,'My delivery code is','31415.']));
 assert.equal(value.reason,'privacy');
 assert.doesNotMatch(JSON.stringify(value)+describe(value),/31415|yacht|delivery/i);
 assert.match(describe(value),/privégegevens/);
 assert.match(describe({reason:'private-quote'}),/Controleer/);
 assert.equal(typeof describe(), 'string');
});
test('resolve overlaps by value, trace exclusions, and keep every distinct moment',()=>{
 const job={},trace=tracker(job),weak=trace.propose(pick(explanation,0,99));
 const strong=trace.propose(pick(competition,1,71)),blocked=trace.propose(pick(competition,15,99));
 const items=Array.from({length:130},(_,i)=>trace.propose(pick(competition,25+i*10,66)));
 const out=offline.ranked([weak,blocked,strong,...items],trace,p=>p===blocked);
 assert.equal(out.length,131);
 assert.equal(out[0].selectionId,strong.selectionId);
 const row=p=>job.selectionTrace.events.find(r=>r.id===p.selectionId);
 assert.equal(row(weak).reason,'duplicate');
 assert.equal(row(weak).parentId,strong.selectionId);
 assert.equal(row(blocked).reason,'interruption');
 assert.doesNotMatch(JSON.stringify(job.selectionTrace),/contest|projector/);
});
