'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {detect}=require('../lib/sequence-evidence');
const {scan}=require('../lib/narrative');
const {localMotion}=require('../lib/physical-response');

function cue(start,end,text){
 const items=text.split(' '),step=(end-start-.05)/items.length;
 return {text,start,end,language:'en',quality:.96,timing:'aligned',
  words:items.map((text,i)=>({text,start:start+i*step,end:start+(i+1)*step}))};
}
function scene(){
 const frames=Buffer.alloc(32*2304);
 for(let t=1;t<32;t+=2)for(let y=10;y<23;y++)frames.fill(160,2304*t+y*64+25,2304*t+y*64+38);
 const sound=Array.from({length:66},(_,i)=>({time:(i+1)*.48,hands:0,clapping:0,smack:0,
  shout:0,yell:0,scream:0,gasp:0,music:0,gunshot:0,noise:0,static:0}));
 return {levels:Array(32).fill(.05),motion:Array(32).fill(.028),reactions:{frames,sound}};
}
function set(f,time,values){
 Object.assign(f.reactions.sound[Math.round(time/.48)-1],values);
}
const change=()=>[cue(.4,2.4,'Is that a hidden note?'),cue(2.5,4,'Tilt your camera.'),
 cue(4.1,5.6,'Oh that is your wallet.'),cue(5.7,7.1,'Okay, my mistake.')];
const counter=()=>[cue(1,3.8,"Yo why did you miss again?"),cue(4,6.8,'We are ahead by two!'),
 cue(6.8,8.5,'Give me a break!')];
const spill=()=>[cue(1,3,'I finally bought a new hat.'),cue(3,3.8,'Wow.'),
 cue(10.2,12.5,'Did they just take my hat?')];
const knocks=()=>{
 const f=scene();
 set(f,5,{hands:.6,smack:.7});set(f,9.5,{clapping:.29});return f;
};
const play=()=>[cue(20,21,'The train?'),cue(21,23,'They destroyed the train.'),
 cue(23,26,'I cannot believe this.'),cue(26,27,'No way!')];
function game(){
 const f=scene();
 for(const t of [3,3.5,6.5])set(f,t,{gunshot:.85});
 f.motion[3]=f.motion[5]=.24;f.levels[8]=.012;
 set(f,12,{shout:.23});return f;
}
test('local evidence separates movement in a tile from a static shot, a cut or malformed input',()=>{
 const {frames}=scene().reactions,grid=localMotion(frames);
 assert.equal(grid.length,32);assert.equal(grid[0].changed,0);assert(grid[1].changed>1&&grid[1].changed<12);
 assert.deepEqual(localMotion(frames.subarray(5)),[]);assert.deepEqual(localMotion(null),[]);
 for(const code of [1,2,3]){
  const f=scene();f.reactions.frames.fill(0);
  if(code===2)f.reactions.frames.fill(255,2304*2);
  if(code===3)for(let t=1;t<32;t+=2)f.reactions.frames.fill(160,2304*t,2304*(t+1));
  assert.deepEqual(detect(change(),32,f),[]);
 }
});
test('a changing part of the call must be questioned, checked, identified and accepted in order',()=>{
 const lines=change(),f=scene(),copy=JSON.stringify(lines);
 const [p]=scan(lines,32,{...f,offset:405,audience:[{time:5}],sequenceRows:lines});
 assert.equal(p.narrative.sequence,'inspect');assert.equal(p.checkBeforeUse,true);assert(p.narrative.preserveScreen);
 assert.deepEqual(p.narrative.audienceTimes,[410]);assert(p.start<.4&&p.end>7.1&&p.end<9);
 assert(p.narrative.beats.every(b=>b.start>=405+p.start&&b.end<=405+p.end&&b.end>b.start));
 assert.equal(JSON.stringify(lines),copy);assert(!JSON.stringify(p).includes('clapping'));
 for(const [i,t] of [[0,'It is a note.'],[1,'Wait there.'],[2,'Oh that is a note.'],[3,'Interesting.']]){
  const rows=change();rows[i]=cue(rows[i].start,rows[i].end,t);
  assert.deepEqual(detect(rows,32,f),[]);
 }
 const next=cue(7.5,9,'The next contestant.');assert(detect([...lines,next],32,f)[0].end<next.start);
});
test('one burst can support an emphatic rebuttal but three correlated classes never count as three events',()=>{
 const rows=counter(),f=scene();
 rows[0].words[0].estimated=true;
 assert.deepEqual(detect(rows,32,f),[]);
 set(f,8,{hands:.75,clapping:.65,smack:.9});
 assert.equal(detect(rows,32,f)[0].narrative.sequence,'comeback');
 rows[0].words[1].estimated=true;assert.deepEqual(detect(rows,32,f),[]);
 assert.deepEqual(detect(spill(),32,f),[]);
 set(f,8,{music:.9});assert.deepEqual(detect(counter(),32,f),[]);
});
test('an audible chain before a consequence needs distinct transients, movement and a direct response',()=>{
 const rows=spill(),f=knocks();
 const [p]=detect(rows,32,{...f,offset:115});
 assert.equal(p.narrative.sequence,'impact');assert.equal(p.narrative.preserveScreen,true);
 assert.deepEqual(p.narrative.gaps,[{kind:'action',start:118.8,end:125.2}]);
 assert(p.start<1&&p.peak>8&&p.peak<10.2&&p.end>13);
 set(f,9.5,{clapping:0});assert.deepEqual(detect(rows,32,f),[]);
 const unrelated=rows.slice(0,2).concat(cue(10.2,12.5,'Is that what you like?'));
 assert.deepEqual(detect(unrelated,32,knocks()),[]);
 const missing=[...rows.slice(0,2),{...cue(6,7,'An aside.'),sparse:true},rows.at(-1)];
 assert.deepEqual(detect(missing,32,knocks()),[]);
});
test('motion and a new soundtrack cut off a silent hold before the next scene',()=>{
 const f=knocks();set(f,13.2,{music:.8});
 f.reactions.frames.fill(255,13*2304,14*2304);
 const [p]=detect(spill(),32,f);assert(p.end<13&&p.end>=12.5);
});
test('game effects then a quiet beat, an outcry, a question confirmed and a reaction form a single review',()=>{
 const f=game(),lines=play(),[p]=detect(lines,32,{...f,offset:90});
 assert.equal(p.narrative.sequence,'surprise');assert(p.start>2&&p.start<3&&p.peak<12&&p.end>=27);
 const gap=p.narrative.gaps[0];
 assert.equal(gap.kind,'audio');assert(gap.start>=90+p.start&&gap.end<=110&&gap.end-gap.start<=14);
 assert.doesNotMatch(JSON.stringify(p),/gunshot|shout|weapon/);
 for(const edit of [cfg=>set(cfg,12,{shout:0}),cfg=>{cfg.levels.fill(.08)},
  cfg=>{cfg.motion.fill(.24)},cfg=>set(cfg,3,{music:.9}),cfg=>set(cfg,6.5,{gunshot:0})]){
  const fx=game();edit(fx);assert.deepEqual(detect(lines,32,fx),[]);
 }
 assert.deepEqual(detect([cue(9,10,'Something else!'),...lines],32,f),[]);
});
test('reactions never bridge a break, a manual or uncertain cue, a missing time range or a private disclosure',()=>{
 for(const patch of [{manual:true},{chapterStart:true},{chapterEnd:true},{language:'nl'},
  {quality:.55},{privacyReview:true},{sensitive:true},{loopAdjusted:true},{blocked:true}]){
  const rows=change();Object.assign(rows[1],patch);assert.deepEqual(detect(rows,32,scene()),[]);
 }
 const rows=change();rows[1]=cue(2.5,4,'Show me the access code 78411.');
 assert.deepEqual(detect(rows,32,scene()),[]);
 for(const mutate of [s=>s.splice(2,1),s=>s.splice(9),s=>{s[0].smack=NaN},s=>{s[1].noise=2}]){
  const f=scene();mutate(f.reactions.sound);assert.deepEqual(detect(change(),32,f),[]);
 }
 const f=scene();delete f.reactions;assert.deepEqual(detect(change(),32,f),[]);
});
