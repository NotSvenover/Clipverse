'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const report=require('../lib/reported-story');
const {segment}=require('../lib/duration-transcript');
const viewer=require('../lib/viewer-check');

const setback=[
 'Rosa unveiled the Falcon.',
 'The Falcon carries two independent sensors for long rescue flights over the Baltic Sea.',
 'Wow, I cannot believe this!',
 'The Falcon can guide itself because the pilots often lose radio contact.',
 'A week later the Falcon failed during a rescue.',
 'Next up, a tour of the workshop.'
];
const memory=[
 'Miriam shared her news.',
 'They invited her to conduct the orchestra in front of her family and her former classmates.',
 'I thought it was impossible until I saw the invitation.',
 'She called it her dream.',
 'The orchestra has eighty musicians.',
 'I can finally lead the orchestra without rehearsals.',
 'Nobody will miss those rehearsals.',
 'When I was little, I listened to that orchestra through a fence outside the courtyard.',
 'Then the presenter moved on to the weather.'
];
function lines(script){
 const words=script.join(' ').split(' ').map((text,i)=>({text,start:i*.3,end:i*.3+.22}));
 return segment(words,words.length*.3);
}
const starts=(rows,prefix)=>rows.find(r=>r.text.startsWith(prefix));
const replace=(script,index,text)=>lines(script.with(index,text));
const reject=(input,options)=>assert.deepEqual(report.scan(input,options),[]);

test('a reported setback keeps the early response, the purpose and the later outcome in source order',()=>{
 const rows=lines(setback),before=structuredClone(rows);
 const [p,...extra]=report.scan(rows,{offset:80});
 assert.equal(extra.length,0);
 assert.equal(p.narrative.narrated,'setback');
 assert.equal(p.start,rows[0].start);
 assert.equal(p.end,rows.at(-2).end);
 assert.equal(p.peak,rows.at(-2).start);
 assert.equal(p.replyEvidence,setback[2]);
 assert.equal(p.turnEvidence,setback[4]);
 assert.equal(p.viewerEvidence.context,setback.slice(0,2).join(' '));
 assert.equal(p.viewerEvidence.curiosity,setback[3]);
 assert.equal(p.viewerEvidence.payoff,setback[4]);
 assert.equal(p.checkBeforeUse,true);
 assert.equal(p.narrative.preserveScreen,true);
 assert.equal(p.segments,undefined);
 assert.ok(p.end-p.start<25);
 assert.equal(viewer.qualify(p),p);
 assert.deepEqual(p.narrative.beats.map(b=>b.role),['setup','response','stakes','turn']);
 assert.equal(p.narrative.beats.at(-1).end,p.end+80);
 report.plan([p],()=>assert.fail('never attach an unrelated demonstration'));
 assert.deepEqual(rows,before);
});

test('a reported opportunity and a first-person memory require the same concrete object across all three beats',()=>{
 const rows=lines(memory),before=structuredClone(rows);
 const [p,...extra]=report.scan(rows,{offset:100});
 assert.equal(extra.length,0);
 assert.equal(p.narrative.narrated,'memory');
 assert.equal(p.start,rows[0].start);
 assert.equal(p.end,rows.at(-2).end);
 assert.equal(p.peak,starts(rows,'When I').start);
 assert.equal(p.replyEvidence,memory[2]);
 assert.equal(p.turnEvidence,memory[7]);
 assert.equal(p.narrative.beats.at(-1).start,p.peak+100);
 assert.deepEqual(p.narrative.beats.map(b=>b.role),['setup','response','callback','stakes','turn']);
 assert.deepEqual(rows,before);
 const compact=lines(['A charity invited Nico to run its bakery.',
  'I never expected that!','Now I own the bakery.','I used to sweep the bakery floors every morning.']);
 assert.equal(report.scan(compact)[0].end,compact.at(-1).end);
 reject(compact,{openEnd:true});
});

test('unrelated actors, reactions, topic switches, promises and coincidences cannot complete a report',()=>{
 for(const [index,text] of [
  [1,'The officer announced the opening of a school.'],
  [2,'Wow, I thought my lunch was awful.'],
  [2,'Rosa went home.'],
  [3,'The Falcon carries a bright flag for the occasion.'],
  [4,'Two weeks later a different helicopter failed beside the Falcon.'],
  [4,'Two weeks later the Falcon made a routine flight.'],
  [4,'A week later the Falcon failed because'],
  [4,'The Falcon failed during a rescue.'],
  [5,'I was just kidding.'],
  [5,'But the real reason was an attack.'],
  [5,setback[4]]
 ])reject(replace(setback,index,text));
 for(const [index,text] of [
  [0,'They told her the news.'],
  [1,'They invited her to test the engines.'],
  [2,'I thought my dog needed a walk.'],
  [3,'The next visitor ordered a sandwich.'],
  [4,'The sports team has eighty new players.'],
  [5,'I can run the concert hall without rehearsals.'],
  [6,'Nobody will be hit with a surprise.'],
  [7,'When I was little I listened to stories about kings.'],
  [7,'When I was little I joined the orchestra because.'],
  [7,'I will play in the orchestra next year.'],
  [8,'Actually, that was not true.']
 ])reject(replace(memory,index,text));
 reject(lines(memory.slice(1)));
 reject(lines(memory.slice(0,-2)));
 reject(lines([...memory.slice(0,5),memory[4],...memory.slice(5)]));
});

test('a speaker describing earlier doubt is retained for review only within a resolved quotation',()=>{
 const input=replace(memory,2,'I thought it was fake until I saw the signed invitation.');
 const p=report.scan(input)[0];
 assert.ok(p.checkBeforeUse);
 assert.match(p.narrative.warnings.join(' '),/eerdere twijfel/);
 for(const text of ['I thought it was fake.', 'I thought the invitation was fake until a friend told me.',
  'I thought it was fake until I saw the fake invitation.',
  'I thought it was fake until I saw the invitation, but I lied.',
  'I thought it was fake until I saw the invitation and their password.'])reject(replace(memory,2,text));
 reject(replace(memory,1,'They invited her to conduct a fake orchestra.'));
 reject(replace(memory,7,'I used to play in a fake orchestra.'));
});

test('a change of voice is valid at the quote, not inside one speaker’s sentence or personal account',()=>{
 const rows=lines(memory);
 for(const r of rows)r.speaker=r.text.startsWith('I thought')||r.start>=starts(rows,'I can').start?'guest':'narrator';
 assert.deepEqual(report.scan(rows)[0].narrative.beats.map(b=>b.actor),[1,2,1,2,2]);
 for(const prefix of ['When I','The orchestra','I thought','outside the courtyard']){
  const copy=structuredClone(rows);
  starts(copy,prefix).speaker='stranger';
  reject(copy);
 }
 reject(rows.map(r=>({...r,speaker:'solo'})));
});

test('blocked, repeated, incomplete and overlapping cues cannot be crossed',()=>{
 for(const patch of [{manual:true},{blocked:true},{laugh:true},{chapterStart:true},{chapterEnd:true},
  {quality:.1},{language:'nl'},{loopAdjusted:true},{repetitionDetected:true},{start:NaN}]){
  const rows=lines(memory);
  Object.assign(starts(rows,'She called'),patch);
  reject(rows);
 }
 for(const i of [1,3,4]){
  const rows=lines(setback);
  const from=rows.indexOf(starts(rows,setback[i].split(' ').slice(0,3).join(' ')));
  assert.ok(from>=0);
  for(const ms of [-.2,1.8]){
   const copy=structuredClone(rows);
   for(const cue of copy.slice(from))for(const item of [cue,...cue.words]){item.start+=ms;item.end+=ms}
   reject(copy);
  }
 }
});

function supportingSignals(rows,at,cut){
 const motion=Array(Math.ceil(rows.at(-1).end)+10).fill(.02);
 motion[Math.floor(cut)]=.5;
 const semantics=rows.map(({start})=>({start,priorSimilarity:start===at ? .05 : .6}));
 return {motion,semantics};
}
test('inconsistent spelling needs repeated mentions, measured uncertainty, a scene change and a shift into the reaction',()=>{
 const rows=lines(setback.map((s,i)=>i<2?s.replace('Falcon','Felcon'):s));
 const flags=supportingSignals(rows,starts(rows,'Wow').start,starts(rows,'A week').start);
 reject(rows,flags);
 starts(rows,'The Falcon can').words[1].checkText=true;
 reject(rows);
 reject(rows,{motion:flags.motion});
 reject(rows,{semantics:flags.semantics});
 const before=structuredClone(rows);
 const [p]=report.scan(rows,flags);
 assert.match(p.narrative.warnings.join(' '),/schrijfwijze/i);
 assert.deepEqual(rows,before);
 reject(rows.slice(1),flags);
});

test('a short gap between measured words remains unlabelled and requires a visual change',()=>{
 const rows=lines(memory);
 const index=rows.indexOf(starts(rows,'I can'));
 for(const cue of rows.slice(index))for(const item of [cue,...cue.words]){item.start+=.95;item.end+=.95}
 rows[index].start-=.1;
 const flags=supportingSignals(rows,0,rows[index].start);
 reject(rows);
 const [p]=report.scan(rows,{...flags,offset:42});
 assert.deepEqual(p.narrative.gaps,[{start:42+rows[index-1].words.at(-1).end,end:42+rows[index].words[0].start,kind:'unknown'}]);
 assert.match(p.narrative.warnings.join(' '),/woorden ontbreken/);
 rows[index].words[0].start+=.25;
 reject(rows,flags);
});

test('a restored grantor does not resolve the pronoun standing in for the recipient',()=>{
 const rows=replace(memory,1,'Soloists and students invited her to conduct the orchestra.');
 // Recognition can restore a cue containing just the first word of
 // the next sentence while leaving the following display cue intact.
 const original=rows[1],head=original.words[0],rest=original.words.slice(1);
 rows.splice(1,1,{...original,text:head.text,end:head.end,words:[head]},
  {...original,text:rest.map(w=>w.text).join(' '),start:rest[0].start,words:rest});
 const before=structuredClone(rows),p=report.scan(rows)[0];
 assert.equal(p.start,rows[0].start);
 assert.ok(p.viewerEvidence.context.startsWith(memory[0]+' Soloists and students'));
 assert.deepEqual(rows,before);
 reject(rows.slice(1));
 reject(replace(memory,0,'On Friday, they shared the news.'));
});

test('one continuous quote can close the memory but cannot create a new topic, false outcome or extra cut',()=>{
 const extension='And I still remember that orchestra.';
 const rows=lines([...memory.slice(0,-1),extension,memory.at(-1)]);
 const p=report.scan(rows)[0];
 assert.equal(p.narrative.beats.at(-1).role,'closing');
 assert.equal(p.end,rows.at(-2).end);
 assert.equal(p.peak,starts(rows,'When I').start);
 assert.equal(p.turnEvidence,memory[7]);
 assert.equal(p.segments,undefined);
 reject(replace(memory,8,'It was all a joke.'));
 reject(replace(memory,3,'She called a different conductor.'));
 reject(replace(setback,4,'What if the Falcon failed during a rescue a week later.'));
 for(const extra of ['I sold the curtains!','I stayed at a hotel.']){
  reject(lines([...setback.slice(0,2),extra,...setback.slice(2)]));
  reject(lines([...setback.slice(0,3),extra,...setback.slice(3)]));
 }
});

test('word edits, conflicting timecodes and sparse unmeasured speech cannot supply a story beat',()=>{
 for(const patch of [{manual:true},{end:NaN},{start:-1},{text:'other'}]){
  const rows=lines(memory);
  Object.assign(starts(rows,'When I').words[0],patch);
  reject(rows);
 }
 const rows=lines(setback);
 Object.assign(rows.at(-2),{words:undefined,end:rows.at(-2).end+20});
 reject(rows.slice(0,-1));
});

test('only recognized roles and source times go into the selection history',()=>{
 const rows=lines(memory),offset=200;
 const {roles}=require('../public/selection-review');
 const history={},trace=require('../lib/selection-trace').tracker(history,offset);
 const [p]=report.scan(rows,{offset});
 trace.propose(p);
 const [event]=history.selectionTrace.events;
 assert.equal(event.route,'story');
 assert.equal(event.start,offset+p.start);
 assert.equal(event.peak,Math.round((offset+p.peak)*1000)/1000);
 assert.equal(event.end,Math.round((offset+p.end)*1000)/1000);
 assert.ok(event.evidence.every(role=>Object.hasOwn(roles,role)));
 assert.doesNotMatch(JSON.stringify(history),/Miriam|orchestra|invitation/);
});

test('common objects need no name guess and a different grammatical subject cannot supply the failure',()=>{
 for(const object of ['canopy','greenhouse','microphone']){
  const script=['A crew introduced the '+object+'.',
   'The '+object+' was developed in secret by a local engineering team.',
   'I cannot believe this, wow!',
   'The '+object+' was built to avoid accidents during experiments.',
   'However, the '+object+' broke on its very first trial.'];
  assert.equal(report.scan(lines(script)).length,1);
  reject(replace(script,4,'However, the generator broke beside the '+object+'.'));
 }
});
