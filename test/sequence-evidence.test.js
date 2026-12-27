'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {detect,release}=require('../lib/sequence-evidence');
const narrative=require('../lib/narrative');
const title=require('../lib/story-title');
const cue=(start,end,text)=>{
 const words=text.split(' '),step=(end-start-.2)/words.length;
 return {text,start,end,language:'en',quality:.92,timing:'duration',
  words:words.map((text,i)=>({text,start:start+i*step,end:start+(i+1)*step}))};
};
const scene=(extra={})=>({levels:Array(40).fill(.04),motion:Array(40).fill(.09),...extra});
const answer=()=>[
 cue(1,2.4,'Which ocean are we crossing?'),cue(2.5,4.2,'I have no clue.'),
 cue(4.3,5.4,'Your final answer?'),cue(5.5,7,'Indian Ocean.'),
 cue(7.2,8.4,'The Indian Ocean!'),cue(8.5,9.5,'Correct!'),cue(9.55,11,'Last question.')
];
const reveal=()=>[
 cue(2,4.2,'I got you something!'),cue(4.2,5.6,'What is that?'),
 cue(6.1,7.6,"It's a telescope."),cue(7.7,9,'Wow!'),cue(10,11.8,'Look at the lens.'),
 cue(12.1,14.4,'You can see five moons.'),cue(14.5,15.9,'Five moons!'),
 cue(16,18,'What is inside this one?')
];
const mimic=()=>[
 cue(.5,2,'Remember the old doctor?'),cue(2.4,4,'Whenever he saw me he went like,'),
 cue(4.3,5.7,'Medicine!'),cue(6.2,7.3,'Medicine!'),cue(7.6,8.1,'Next up.')
];
const laughs=(...ts)=>ts.map(time=>({time,score:.46}));
const fall=()=>[cue(.6,1.9,'All aboard!'),cue(2,3,'Ready!'),cue(12.5,14,'Next up.')];
const impact=()=>{
 const f=scene({laughs:laughs(6.24,7.2,8.16)});
 f.levels[5]=.22;
 return f;
};
const escape=()=>[cue(0,2.6,'Track is clear.'),cue(6.8,8.1,'Oh my gosh, the fence!'),
 cue(8.3,10.6,'We nearly hit the fence.')];
const find=(rows,f=scene())=>detect(rows,40,f);
test('a topic, uncertainty, repeated answer and independent verdict make one reviewable beat',()=>{
 const rows=answer(),copy=structuredClone(rows);
 const f=scene({offset:600,audience:[{time:5.6},{time:34}]});
 const result=find(rows,f);assert.equal(result.length,1);
 const [p]=result;
 assert.equal(p.narrative.sequence,'answer');assert.equal(p.start,.88);assert.equal(p.end,9.5);
 assert.equal(p.peak,5.5);assert.equal(p.checkBeforeUse,true);assert.equal(p.storyArc,true);
 assert.deepEqual(p.narrative.beats.map(b=>b.start),[601,605.5,608.5]);
 assert.deepEqual(p.narrative.audienceTimes,[605.6]);
 assert.equal(p.narrative.nextTurn,609.55);assert.equal(p.replyEvidence,'Correct!');
 assert.equal(title.recommend({...p,captions:rows}).enabled,false);
 assert.deepEqual(rows,copy);
});
test('a chant, one guess, unsupported topic or unresolved guess is not a quiz',()=>{
 for(const idx of [0,1,2,3,4,5])assert.deepEqual(find(answer().filter((_,j)=>idx!==j)),[],String(idx));
 const a=answer();a[3]=cue(5.5,7,'Different answer.');assert.deepEqual(find(a),[]);
 const b=answer();b[3]=cue(5.5,7,'Great.');b[4]=cue(7.2,8.4,'Great!');
 assert.deepEqual(find(b),[]);
});
test('recognition requires clear speech, uninterrupted chronology and picture and sound together',()=>{
 for(const change of [{manual:true},{repetitionDetected:true},{timing:'estimated'},{language:'nl'},
  {quality:.6},{quality:null},{blocked:true},{sensitive:true},{loopAdjusted:true},{chapterStart:true},{chapterEnd:true},
  {start:NaN},{sparse:true},{privacyReview:{}},{end:43}]){
  const a=answer();Object.assign(a[3],change);assert.deepEqual(find(a),[],JSON.stringify(change));
 }
 for(const change of [{motion:[]},{levels:[]},{motion:Array(40).fill(.002)},
  {levels:Array(40).fill(0)},{levels:[.1,NaN,.05]},{offset:-2}])assert.deepEqual(find(answer(),scene(change)),[]);
 const a=answer();a[4].start=6.2;assert.deepEqual(find(a),[]);
});
test('demonstration keeps supporting detail and ends before the next question',()=>{
 const [p]=find(reveal());assert.equal(p.narrative.sequence,'demonstration');
 assert.equal(p.narrative.preserveScreen,true);assert.equal(p.end,15.9);
 assert.deepEqual(p.narrative.beats.map(b=>b.role),['setup','turn','response','visual-change','closing']);
 for(const idx of [0,1,2,3,4,5,6])assert.deepEqual(find(reveal().filter((_,j)=>idx!==j)),[],String(idx));
 const rows=reveal();rows[6]=cue(14.5,15.9,'Six moons!');assert.deepEqual(find(rows),[]);
});
test('a quoted imitation requires a repeated term and distinct laughter samples',()=>{
 const f=scene({laughs:laughs(5,6,6)});
 const [p]=find(mimic(),f);
 assert.equal(p.narrative.sequence,'impression');assert.equal(p.narrative.laughter,true);
 for(const times of [[],[5,5],[5,5.1],[2,3],[6,22]])assert.deepEqual(find(mimic(),scene({laughs:laughs(...times)})),[]);
 const rows=mimic();rows[3]=cue(6.2,7.3,'And lunch!');
 assert.deepEqual(find(rows,f),[]);assert.deepEqual(find(mimic().slice(1),f),[]);
});
test('a cue, intervening impact and sustained laughter preserve the action and mark missing speech',()=>{
 const f=impact();f.offset=110;
 const [p]=find(fall(),f);
 assert.equal(p.peak,5);assert.equal(p.narrative.sequence,'motion-laugh');
 assert.equal(p.narrative.laughter,true);assert.equal(p.replyEvidence,'Aanhoudend gelach');
 assert.ok(p.end>8.16&&p.end<12.5);
 assert.deepEqual(p.narrative.gaps,[{start:113,end:110+p.end,kind:'audio'}]);
 assert.equal(p.narrative.beats.at(-1).role,'laughter');
 assert.ok(p.narrative.beats.every(b=>b.end>b.start&&b.start>=p.start+110&&b.end<=p.end+110));
});
test('isolated peaks, a long transcription outage, duplicated bins and a still image do not establish an action',()=>{
 for(const laughsAt of [[3,4,5],[6,6,6,6],[6,7],[6,7,10],[]]){
  const f=impact();f.laughs=laughs(...laughsAt);assert.deepEqual(find(fall(),f),[]);
 }
 for(const changes of [{levels:scene().levels},{motion:Array(40).fill(.008)},{laughs:laughs(1,1.5,2)}])
  assert.deepEqual(find(fall(),{...impact(),...changes}),[]);
 const rows=fall();rows[2]=cue(22,24,'Go again.');assert.deepEqual(find(rows,impact()),[]);
 const mixed=fall();mixed.splice(2,0,{...cue(5,8,'On the phone.'),sensitive:true});assert.deepEqual(find(mixed,impact()),[]);
});
test('a close call includes the preceding action, never just the verbal summary',()=>{
 const f=impact(),rows=escape(),[p]=find(rows,f);
 assert.equal(p.narrative.sequence,'close-call');assert.equal(p.peak,5);
 assert.ok(p.start>=2.6&&p.start<3&&p.end>10.9&&p.end<12);
 assert.deepEqual(p.narrative.beats.map(b=>b.role),['setup','visual-change','response','closing']);
 assert.deepEqual(find(rows,scene()),[]);
 rows[2]=cue(8.3,10.6,'We nearly missed the window.');assert.deepEqual(find(rows,f),[]);
});
test('the final working window cannot mistake a truncated response for the end of the source',()=>{
 const rows=escape(),f=impact();
 assert.equal(detect(rows,11.5,f).length,1);
 assert.equal(detect(rows,11.5,{...f,openEnd:true}).length,0);
});
test('source-clock pauses are recoverable but a crossing or hand-edited row blocks new routes',()=>{
 const rows=fall(),f=impact(),trace=[];
 const picks=narrative.scan(rows,40,{...f,sequenceRows:rows,trace:{mark(){},reject(){},propose(p){trace.push(p);return p}}});
 assert.equal(picks.filter(x=>x.narrative.sequence==='motion-laugh').length,1);
 assert.ok(trace.some(p=>p.narrative.sequence));
 assert.ok(!narrative.scan(rows,40,f).some(p=>p.narrative.sequence));
 const actual=rows.slice();
 actual.splice(2,0,cue(5,6,'My phone number!'));
 assert.ok(!narrative.scan(rows,40,{...f,sequenceRows:actual}).some(p=>p.narrative.sequence));
});
test('end cleanup uses measured recovery after the last word, never a guess or a visual hold',()=>{
 const last=cue(6.7,8,'Good job.'),p={start:3,end:8,peak:5,narrative:{sequence:'answer',beats:[{start:6.7,end:8}],nextTurn:8.1}};
 const s=new Float32Array(5*16000).fill(.07),i=s.length-1600;
 s.fill(0,i,i+480);
 const cut=release(p,last,s);
 assert.ok(cut>=7.9&&cut<=7.93);
 const rows=[cue(3,4,'The blue car.'),last];
 const result=narrative.refine(p,rows,s);
 assert.equal(result.candidate.end,cut);assert.equal(result.captions.at(-1).end,cut);
 assert.equal(result.captions.at(-1).words.at(-1).end,last.words.at(-1).end);
 assert.equal(result.candidate.narrative.beats.at(-1).end,cut);assert.equal(last.end,8);
 for(const l of [{manual:true},{timing:'estimated'},{chapterEnd:true}])assert.equal(release(p,{...last,...l},s),undefined);
 for(const x of [{locks:{captions:true}},{narrative:{sequence:'answer'}},{segments:[{start:3,end:8}]}])
  assert.equal(release({...p,...x},last,s),undefined);
 s.fill(0,i);assert.equal(release(p,last,s),undefined);
 s.fill(.07);s.fill(0,i-2400,i-1900);assert.equal(release(p,last,s),undefined);
});
