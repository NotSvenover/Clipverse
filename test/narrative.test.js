'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {scan,enabled,preferComplete,recover,refine}=require('../lib/narrative');
const {tracker,MAX_EVENTS}=require('../lib/selection-trace');
const {qualify}=require('../lib/viewer-check');
const {rank}=require('../lib/selection-five');
const line=(start,text,speaker,end=start+2)=>({start,text,speaker,end});
const roles=p=>p.narrative.beats.map(b=>b.role);
test('retain a contained attempt with the same closing even when the later turn wins the tie',()=>{
 const make=(start,peak,beats)=>({start,peak,end:70,score:86,narrative:{beats:beats.map(([role,start,end])=>({role,start,end}))}});
 const rule=make(11,63,[['stakes',11,14],['turn',63,65],['response',65,67],['closing',68,70]]);
 const choice=make(34,49,[['attempt',34,37],['choice',43,46],['turn',49,51],['response',52,58],['closing',68,70]]);
 const unchanged=structuredClone([rule,choice]);
 const [selected,other]=preferComplete([rule,choice]);
 assert.deepEqual(selected.narrative.tight,{start:34,end:70});
 assert.equal(selected.start,11);
 assert.equal(selected.peak,63);
 assert.equal(other,choice);
 assert.deepEqual([rule,choice],unchanged);
 assert.deepEqual(preferComplete([choice,rule])[1],selected);
 for(const mutate of [
  p=>p.score++,p=>p.end++,p=>p.segments=[{start:34,end:70}],p=>p.narrative.dependencies={priorChoice:true},
  p=>p.narrative.beats.at(-1).start++,p=>p.narrative.beats.splice(1,1),p=>p.narrative.beats[3].end=65,
  p=>p.narrative.beats[0].start+=100
 ]){
  const copy=structuredClone(choice);mutate(copy);
  assert.equal(preferComplete([rule,copy])[0],rule);
 }
 assert.equal(preferComplete([rule,choice,structuredClone(choice)])[0],rule);
 const preset=structuredClone(rule);
 preset.narrative.tight={start:22,end:70};
 assert.equal(preferComplete([preset,choice])[0],preset);
});

test('story range and mixed mode permit narratives, humor-only and manual presets do not',()=>{
 const base={preset:'viral-streamer',storyMix:false,range:'story'};
 assert.ok(enabled(base));
 assert.ok(enabled({...base,storyMix:true,range:'auto'}));
 assert.equal(enabled({...base,range:'compact'}),false);
 assert.equal(enabled({...base,humorOnly:true,storyMix:true}),false);
 assert.equal(enabled({...base,preset:'gaming'}),false);
});

test('named reveal keeps attempt, transcript gap, correction and delayed callback without the following player',()=>{
 const rows=[
  line(1,'Ready for this?',1),line(4,'Here we go!',1),line(12,'You picked the green box.',2),
  line(14,'A telescope.',1),line(16,'No telescope in there!',2),line(19,'Look closer.',1),
  line(22,'Can I have one?',3),line(25,'I lost mine.',3),line(27,'Because I left it on the train.',3),
  line(29,"You're right.",2),line(31,'Next player!',1),line(33,'No way!',2)
 ];
 const [p]=scan(rows,40,{offset:500,audience:[{time:26}],laughs:[{time:28,score:.6}]});
 assert.equal(p.start,1-.15);
 assert.equal(p.end,31);
 assert.equal(p.peak,14);
 assert.equal(p.narrative.beats[0].start,501);
 assert.ok(roles(p).includes('speaker-change'));
 assert.ok(p.narrative.warnings.some(w=>w.includes('pauze')));
 assert.ok(p.narrative.chat&&p.narrative.laughter);
 assert.equal(qualify(p),p);
 assert.equal(rank([{...p,captions:rows}],{},[],{live:true}).length,1);
});

test('a rule followed by a choice remains open until decision and response, even over one minute',()=>{
 const rows=[
  line(0,'Your turn.'),line(3,'I want to choose the blue door.'),line(6,'What does it say?'),
  line(9,'Trade a costume.'),line(11,'Oh my god.'),line(13,'Who do you choose?'),
  line(16,"I'm going to decide."),line(20,'What about you?'),line(25,'How many options do I have?'),
  line(31,'Look at these shoes.'),line(37,'I like the green one.'),line(43,'This is so hard.'),
  line(48,'Maybe the red jacket.'),line(53,'Take that jacket.'),line(56,'No way!'),
  line(58,'Because I thought'),line(60,'it would still be mine.'),line(62,"You're so mean!"),
  line(64,'Next round.'),line(66,'She won!')];
 assert.deepEqual(scan(rows.slice(0,10),80),[]);
 const picks=scan(rows,80,{offset:100});
 assert.equal(picks.length,1);
 const [p]=picks;
 assert.deepEqual([p.start,p.peak,p.end],[0,53,64]);
 assert.deepEqual(roles(p),['attempt','choice','turn','question','decision','response','closing']);
 assert.ok(p.narrative.tight.start>100&&p.narrative.tight.end===164);
});

test('a silent reveal needs a timed image change and a response, never asserts the object',()=>{
 const rows=[line(0,'Watch this.'),line(11,'How did you do that?',2),line(13,'That’s impossible!',2)];
 assert.deepEqual(scan(rows,20),[]);
 const motion=Array(20).fill(0);motion[6]=.31;
 const [p]=scan(rows,20,{motion});
 assert.ok(roles(p).includes('visual-change'));
 assert.equal(p.turnEvidence,'Beeldwisseling');
 assert.ok(p.checkBeforeUse&&p.narrative.warnings.length);
 assert.equal(p.end,15.55);
 assert.deepEqual(scan(rows.slice(0,1),20,{motion}),[]);
});

test('short complete response stands on its own and preserves a real handoff',()=>{
 const rows=[line(1,'What is your guess?',0),line(3,'Mercury.',1),line(5,'Wow!',0),line(8,'The schedule is online.',1)];
 const [p]=scan(rows,50);
 assert.equal(p.end,7.55);
 assert.ok(roles(p).includes('speaker-change'));
 assert.deepEqual(scan(rows.map(({speaker,...c})=>c),50),[]);
});

test('never borrow a result from another round, interruption or unfinished sentence',()=>{
 const rows=[line(1,'If you win, I pay the bill.'),line(4,'Here we go.'),line(7,'You won!'),line(10,'No way!')];
 const [p]=scan(rows,20);
 assert.ok(roles(p).includes('stakes'));
 for(const text of ['Next round.','My home address is here.','Subscribe for more.']){
  assert.deepEqual(scan([rows[0],line(4,text),...rows.slice(2)],20),[]);
 }
 assert.deepEqual(scan([...rows.slice(0,-1),line(10,'No way, because')],20),[]);
 assert.deepEqual(scan([rows[0],rows[1],rows[3]],20),[]);
 assert.deepEqual(scan([line(0,'Why do you have that hat?'),line(2,'What do we think?'),line(4,"It's a motorbike."),line(6,'Wow!')],20),[]);
});

test('only an overlapping strict reaction becomes an alternative of the same event',()=>{
 const [story]=scan([line(0,'If we win, we stay.'),line(4,'We won!'),line(7,'Oh my god!')],20,{offset:100});
 const full={...story,start:100,end:109.55,peak:104};
 const loud={start:103,end:108,peak:106,score:97,review4:{kind:'reaction'}};
 const different={...loud,start:40,end:45,peak:42};
 const independent={...loud,start:102,end:104,peak:103};
 const picks=preferComplete([loud,full,different,independent]);
 assert.equal(picks.length,3);
 assert.equal(picks[0].narrative.reaction.peak,106);
 assert.equal(picks[0].score,story.score);
 assert.equal(picks[1],different);
 assert.equal(picks[2],independent);
 assert.ok(!full.narrative.reaction);
});

test('real quiet wait after a result survives, an unrelated unobserved gap does not',()=>{
 const rows=[line(0,'If you win, I pay the bill.',1),line(3,'You won!',2),line(15,'I thought that was impossible!',1)];
 const levels=Array(20).fill(0);
 const [p]=scan(rows,20,{levels});
 assert.equal(p.end,17.55);
 assert.deepEqual(p.narrative.gaps,[{start:5,end:15,kind:'quiet'}]);
 assert.deepEqual(p.narrative.beats.filter(b=>b.actor).map(b=>b.actor),[1,2,2,1]);
 assert.deepEqual(scan(rows,20),[]);
 assert.deepEqual(scan(rows,20,{levels:Array(20).fill(.1)}),[]);
});

test('overlapping response is kept to its last word and open tails are deferred',()=>{
 const rows=[line(0,'If you win, I pay the bill.'),line(3,'We won!'),line(5,'Wow!'),line(6,'The bill is on me.',1,9)];
 const [p]=scan(rows,10);
 assert.equal(p.end,9.55);
 assert.ok(roles(p).includes('overlap'));
 const job={};
 assert.deepEqual(scan(rows,10,{openEnd:true,trace:tracker(job)}),[]);
 assert.equal(job.selectionTrace.events[0].reason,'awaiting_tail');
});

test('a trailing promise requires a later result and a new response',()=>{
 const rows=[line(0,'If you win, I pay.'),line(3,'You won!'),line(5,'Wow!'),line(7,'But wait until you see this!')];
 const job={};
 assert.deepEqual(scan(rows,12,{trace:tracker(job)}),[]);
 assert.equal(job.selectionTrace.events[0].reason,'cliffhanger');
 assert.deepEqual(scan([...rows,line(9,'No way!')],14),[]);
 const [p]=scan([...rows,line(10,'It worked!'),line(13,'I can’t believe it.')],16);
 assert.ok(roles(p).includes('callback'));
 assert.equal(p.end,15.55);
 assert.deepEqual(scan([...rows.slice(0,2),line(6,'No way, because...')],10),[]);
});

test('a continuing laugh keeps its tail, while chat alone cannot supply an outcome',()=>{
 const rows=[line(0,'If you win, I pay.'),line(3,'You won!'),line(5,'Wow!'),line(9,'Next round!')];
 const laughs=[7.2,7.7,8.2,8.7,9.2].map(time=>({time,score:.6}));
 const audience=[{time:7.6},{time:9.1}];
 const [p]=scan(rows,15,{laughs,audience,offset:50});
 assert.equal(p.end,9);
 assert.ok(roles(p).includes('laughter'));
 assert.deepEqual(p.narrative.audienceTimes,[57.6]);
 assert.equal(scan(rows,15,{audience})[0].end,7.55);
 assert.deepEqual(scan([rows[0],rows[2]],15,{laughs,audience}),[]);
});

test('a change of responsibility needs a return to the same subject and a clean exit',()=>{
 const rows=[line(0,'Over here!',1),line(2,'Would you sign this?',1),line(4,'After the show.',2),
  line(14,'Why are you hiding?',1),line(16,'I am not the manager.',3),line(18,'You are the manager.',3),
  line(20,'Well, because I quit.',1),line(22,'Next question.')];
 const motion=Array(30).fill(.15);
 const [p]=scan(rows,30,{motion});
 assert.deepEqual([p.start,p.end,p.peak],[0,22,14]);
 assert.deepEqual(scan(rows,30),[]);
 const unrelated=rows.map((r,i)=>i===5?{...r,text:'You are the drummer.'}:r);
 assert.deepEqual(scan(unrelated,30,{motion}),[]);
 const job={};
 assert.deepEqual(scan([...rows.slice(0,6),line(20,'Well, because')],30,{motion,trace:tracker(job)}),[]);
 assert.equal(job.selectionTrace.events[0].reason,'open_sentence');
});

test('a visual interruption requires the returning question to receive an answer',()=>{
 const rows=[{start:0,end:1,laugh:true},line(1.25,'Your run was faster than mine.',1),
  line(4,'I nearly fell!',2),line(16,'Are you hurt?',1),line(18,'No, I am fine.',2)];
 const motion=Array(22).fill(.2);
 const [p]=scan(rows,22,{motion});
 assert.equal(p.start,0);
 assert.equal(p.end,20.55);
 assert.ok(roles(p).includes('laughter'));
 assert.deepEqual(scan(rows.slice(0,-1),22,{motion}),[]);
 assert.deepEqual(scan([...rows.slice(0,3),line(9,'Next round.'),...rows.slice(3)],22,{motion}),[]);
 assert.deepEqual(scan(rows,22),[]);
});

test('a long audible ASR hole with a reaction and changing image is review evidence only',()=>{
 const rows=[line(0,'Look alive.')],levels=Array(30).fill(.08);
 const motion=levels.map((_,i)=>i%2?.1:.3),laughs=[{time:13,score:.6},{time:14,score:.55}];
 const job={};
 for(const offset of [0,0])assert.deepEqual(scan(rows,30,{levels,motion,laughs,trace:tracker(job,offset)}),[]);
 assert.equal(job.selectionTrace.events.length,1);
 const [deferred]=job.selectionTrace.events;
 assert.deepEqual([deferred.start,deferred.end,deferred.reason,deferred.status],[2,25,'speech_missing','deferred']);
 for(const changes of [{motion:[]},{levels:levels.map(()=>0)},{laughs:[]},{motion:levels}]){
  const control={};
  scan(rows,30,{levels,motion,laughs,trace:tracker(control),...changes});
  assert.equal(control.selectionTrace,undefined);
 }
});

test('only uncovered audible holes can be recovered, preserving original words and absolute time',async()=>{
 const gaps=[{start:1,end:3,kind:'quiet'},{start:4,end:7,kind:'audio'},{start:8,end:11,kind:'audio'},
  {start:13,end:17,kind:'audio'},{start:18,end:22,kind:'audio'}];
 const candidate={start:0,end:22,narrative:{gaps}};
 const manual={...line(8,'My text.'),manual:true};
 const calls=[];
 const out=await recover([manual],candidate,async(start,end)=>{
  calls.push([start,end]);
  return [{...line(0,'Complete.'),words:[{text:'Complete.',start:.15,end:1.75}]},line(1,'Overlap.'),line(5,'Outside.')];
 });
 assert.deepEqual(calls,[[4,7],[13,17]]);
 assert.equal(out.inserted,2);
 assert.equal(out.captions[1],manual);
 assert.equal(out.captions[0].words[0].start,4.15);
 const broken=await recover([],candidate,async()=>[line(0,'Next round!')]);
 assert.equal(broken.interrupted,true);
});

test('uncertain recovered words require an aligned phrase, not just a plausible name',async()=>{
 const candidate={start:1,end:9,narrative:{gaps:[{start:2,end:8,kind:'audio'}]}};
 const row={...line(0,'The light turned blue.'),quality:.55,words:['The','light','turned','blue.'].map((text,i)=>({text,start:i*.5,end:i*.5+.4}))};
 const short={...line(3,'Perhaps.'),quality:.55,timing:'aligned',words:[{text:'Perhaps.',start:3,end:4}]};
 assert.equal((await recover([],candidate,async()=>[row,short])).inserted,0);
 const out=await recover([],candidate,async()=>[{...row,timing:'aligned'},short]);
 assert.equal(out.inserted,1);
 assert.ok(out.captions[0].checkBeforeUse);
});

test('waveform cuts only inside proven edge padding, preserving words, manual edits and held reactions',()=>{
 const voice=new Float32Array(16000*8).fill(.25);
 const candidate={start:0,end:8,peak:5,narrative:{beats:[{start:6,end:8,role:'response'}]}};
 const captions=[{...line(0,'Already.'),timing:'aligned',words:[{text:'Already.',start:.45,end:1.75}]},
  {...line(6,'Yes.'),timing:'aligned',words:[{text:'Yes.',start:6.5,end:7.84}]}];
 assert.equal(refine(candidate,captions,voice).candidate,candidate);
 voice.fill(.001,3200,4800);
 voice.fill(.001,123200,124800);
 const cut=refine(candidate,captions,voice);
 assert.ok(cut.candidate.start>=.2&&cut.candidate.start<=.3);
 assert.ok(cut.candidate.end>=7.72&&cut.candidate.end<7.8);
 assert.equal(cut.candidate.end,cut.captions.at(-1).words[0].end);
 assert.equal(cut.candidate.end,cut.candidate.narrative.beats[0].end);
 assert.equal(captions.at(-1).end,8);
 assert.equal(refine(candidate,captions.map(c=>({...c,manual:true})),voice).candidate,candidate);
 assert.equal(refine(candidate,captions.map(c=>({...c,timing:'estimated'})),voice).candidate,candidate);
 assert.equal(refine({...candidate,end:9},captions,voice).candidate.end,9);
 const opening={...candidate,narrative:{beats:[{start:0,end:.3,role:'laughter'}]}};
 assert.equal(refine(opening,[{...captions[0],start:.4},captions[1]],voice).candidate.start,0);
});

test('trace survives serialization and preserves actual review outcome without leaking private text',()=>{
 const job={};
 const p=tracker(job,10).propose({start:0,end:5,peak:3,score:90,quoteKey:'PRIVATE',captions:['PRIVATE'],review4:{}});
 const restored=JSON.parse(JSON.stringify(job)),trace=tracker(restored);
 const q={...p,start:10,end:15,peak:13};
 trace.mark(q,'selected','shortlisted','ranking');
 trace.mark({...q,end:16},'selected','aligned','speech');
 trace.mark({...q,end:16},'rendered','committed','render',{warnings:2,clipId:'saved'});
 trace.mark(q,'proposed','candidate');
 assert.deepEqual(restored.selectionTrace.counts,{proposed:0,selected:0,rendered:1});
 assert.deepEqual(restored.selectionTrace.stages,{proposal:1,ranking:1,speech:1,render:1,warning:1});
 const [r]=restored.selectionTrace.events;
 assert.equal(r.warnings,2);
 assert.equal(r.revised.end,16);
 assert.equal(r.end,15);
 assert.ok(!JSON.stringify(restored).includes('PRIVATE'));
 for(let j=0;j<MAX_EVENTS+12;j++)trace.reject({start:j,peak:j+1,end:j+3},'outside_window');
 assert.equal(restored.selectionTrace.events.length,MAX_EVENTS);
 assert.equal(restored.selectionTrace.compacted,13);
 assert.equal(restored.selectionTrace.events[0].reason,'committed');
 assert.equal(restored.selectionTrace.counts.rejected,MAX_EVENTS+12);
});

test('real second-pass branches distinguish missing, disagreeing and malformed alignment',async t=>{
 const media=require('../lib/media'),alignment=require('../lib/alignment');
 const {recheck}=require('../lib/comedy-review');
 t.mock.method(media,'run',async()=>({data:Buffer.alloc(64)}));
 let groups;
 t.mock.method(alignment,'align',async()=>[{words:groups.shift()}]);
 const phrase='Which one is correct?';
 const cue={start:2,end:4,text:phrase};
 const w=(start,text='yes')=>({start,end:start+.25,text});
 for(const [reason,heard,words] of [
  ['speech_missing','',[]],['speech_disagrees','not the same words',[]],
  ['alignment_missing',phrase,[[]]],
  ['alignment_overlap',phrase,[[w(2)],[w(2)]]],
  ['alignment_repetition',phrase,[[w(2),w(2.4),w(3.5)],[w(17)]]]
 ]){
  groups=words;
  const job={},trace=tracker(job);
  const p=trace.propose({start:2,end:19,peak:3,review4:{},quoteKey:phrase,captions:[cue,line(17,'Last.')]});
  const result=await recheck(p,{file:'unused',media:{duration:20}},async()=>[{text:heard}],undefined,trace);
  assert.equal(result,null);
  assert.equal(job.selectionTrace.events[0].reason,reason);
  assert.equal(job.selectionTrace.counts.rejected,1);
 }
});
