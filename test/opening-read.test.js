'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {assess,describe}=require('../lib/opening-read');
const question='Who stole my bicycle?';
const vague='Why did he do that?';
function cue(start,end,text,options={}){
 const terms=text.split(' '),step=(end-start)/terms.length;
 const words=terms.map((text,i)=>({text,start:start+i*step,end:start+(i+1)*step}));
 return {start,end,text,timing:'aligned',language:'en',quality:.91,words,...options};
}
const clip=(...captions)=>({start:60,end:95,captions});
const first=text=>clip(cue(60,62,text));
const level=c=>assess(c).level;
const unknown={level:'unknown',reason:'insufficient'};

test('a topic is needed for an opening question, task or conditional stake',()=>{
 for(const [text,reason] of [[question,'question'],['How many countries border Spain?','question'],
  ['How are you paying for the bicycle?','question'],
  ['Where’s the remote?','question'],['Guess the instrument.','prompt'],['If you win the race I pay.','stakes']]){
  assert.deepEqual(assess(first(text)),{level:'direct',reason},text);
 }
 for(const text of [vague,'It was him.','What is that?','And then he did it.','How did that happen?',
  'Hoe kan dat nou?','Wat doet hij daar?']){
  assert.deepEqual(assess(first(text)),{level:'unclear',reason:'context'},text);
 }
 assert.equal(assess(first('Hey guys!')).reason,'greeting');
 assert.equal(level(first('A bird goes by.')),'unknown');
});
test('Dutch speech and duration clocks work without guessing a topic from spelling or names',()=>{
 for(const text of ['Wie heeft mijn fiets gestolen?','Raad het liedje.','Hoeveel landen liggen er in Europa?'])
  assert.equal(level(clip(cue(60,62,text,{language:'nl',timing:'duration'}))),'direct');
 for(const text of ['Ja dat was hij.','Hoe doet ze dat?'])
  assert.equal(level(clip(cue(60,62,text,{language:'nl'}))),'unclear');
});
test('only whole played words count, even when the caption spans a long answer',()=>{
 const prefix=cue(60,62,'Who stole my'),last=cue(62,63,'bicycle?');
 assert.equal(level(clip(prefix,last)),'direct');
 for(const end of [63.001,67]){
  const c=clip(prefix,cue(62,end,'bicycle?'));
  assert.notEqual(level(c),'direct');
 }
 const joined=cue(60,65,'It was him. Who stole my bicycle?');
 const c={...clip(joined),hook:question,title:question,turnEvidence:question,openingRead:{level:'direct'}};
 assert.equal(level(c),'unclear');
 assert.equal(level({...c,start:joined.words[3].start}),'direct');
 assert.equal(level({...c,start:joined.words[3].start+.01}),'unknown');
 assert.equal(level(clip(cue(63,64,question))),'unknown');
 assert.notEqual(level({...first(question),end:61.5}),'direct');
});
test('the first utterance can span ASR rows but cannot borrow a later topic',()=>{
 const left=cue(60,61,'Who stole'),right=cue(61.1,62,'my bicycle?');
 assert.equal(level(clip(right,left)),'direct');
 for(const [a,b] of [[left,{...right,chapterStart:true}],[{...left,gapAfter:true},right],
   [{...left,speaker:'a'},{...right,speaker:'b'}],[left,cue(62.1,62.9,'my bicycle?')]])
  assert.notEqual(level(clip(a,b)),'direct');
 assert.equal(level(first(vague+' '+question)),'unclear');
 assert.equal(level(clip(cue(60,61,vague),cue(61.2,62.8,question))),'unclear');
});
test('a later cue or unplayed tail cannot decide how the opening reads',()=>{
 const direct=first(question),indirect=first(vague);
 for(const c of [direct,indirect]){
  const old=assess(c);
  for(const tail of [cue(63,65,question),cue(63,65,vague),cue(63,65,'Later.',{uncertain:true})])
   assert.deepEqual(assess({...c,captions:[...c.captions,tail]}),old);
 }
 const start=cue(60,63,'It was him'),tail=cue(63,65,question);
 const combined={...start,end:65,text:start.text+' '+tail.text,words:start.words.concat(tail.words)};
 assert.deepEqual(assess(clip(combined)),assess(clip(start)));
});
test('edit order, adjacent splits and real discontinuities stay distinct',()=>{
 const a={start:60,end:61.5},b={start:93,end:95};
 const c={...clip(cue(60,61.5,vague),cue(93,95,question)),segments:[b,a]};
 const before=structuredClone(c);
 assert.equal(level(c),'direct');
 assert.deepEqual(c,before);
 assert.equal(level({...c,segments:[a,b]}),'unclear');
 assert.equal(level({...first(question),segments:[{start:60,end:60.27},{start:60.27,end:95}]}),'direct');
 const spliced={...clip(cue(60,61,'Who stole'),cue(93,94,'my bicycle?')),segments:[a,b]};
 assert.notEqual(level(spliced),'direct');
});
test('the three second budget includes earlier silent segments and playback speed',()=>{
 const c={...clip(cue(61,62,question),cue(67,68,vague)),end:90,
  segments:[{start:88,end:90},{start:60,end:64}]};
 assert.equal(level(c),'unknown');
 assert.equal(level({...c,speed:2}),'direct');
 assert.notEqual(level({...first(question),speed:.5}),'direct');
 assert.equal(level({...clip(cue(60,66,question)),speed:2}),'direct');
 assert.notEqual(level({...clip(cue(60,66.1,question)),speed:2}),'direct');
});
test('shifting source audio changes what is heard and never extends a short clip',()=>{
 const c=clip(cue(60,61,vague),cue(61.5,63,question));
 assert.equal(level({...c,sourceAudio:{offset:-1}}),'direct');
 assert.equal(level({...c,sourceAudio:{offset:-.12}}),'unknown');
 assert.equal(level({...c,sourceAudio:{offset:3}}),'unknown');
 assert.notEqual(level({...first(question),end:62,sourceAudio:{offset:.1}}),'direct');
 assert.equal(level({...first(question),hideCaptions:true}),'direct');
});
test('no verdict on silent visuals, muted audio, uncertain or missing word timings',()=>{
 const q=cue(60,62,question);
 for(const extra of [{sensitive:true},{private:true},{privacyReview:{}},{uncertainSpeech:true},{audio:false},
  {sourceAudio:{mute:true}},{sourceAudio:{volume:0}},{captions:[],narrative:{beats:[{role:'visual-change'}]}}])
  assert.deepEqual(assess({...clip(q),...extra}),unknown);
 for(const extra of [{words:undefined},{words:[{text:question,start:60,end:62}]},{timing:'estimated'},{language:'es'},{translated:true},{text:'Edited text'},
  {quality:null},{quality:.2},{quality:NaN},{sensitive:true},{manual:true},{repetitionDetected:true},{blocked:true},
  {laugh:true},{silence:true},{music:true},{uncertain:true}])
  assert.deepEqual(assess(clip({...q,...extra})),unknown);
 for(const extra of [{estimated:true},{manual:true},{checkText:true},{quality:.2},{privacyReview:{}},
  {end:60},{start:NaN},{end:61.5}])
  assert.deepEqual(assess(clip({...q,words:[{...q.words[0],...extra},...q.words.slice(1)]})),unknown);
 assert.deepEqual(assess(clip(cue(60,61,'Hmm',{words:undefined}),cue(61,62,question))),unknown);
});
test('privacy and returned explanations never expose a transcript or guessed success',()=>{
 const secret='My password is example.';
 assert.deepEqual(assess(clip(cue(60,61,question),cue(61,62,secret))),unknown);
 const edited={...clip(cue(60,61,question),cue(61,62,'My password'),cue(92,93,'is example.')),
  segments:[{start:60,end:62},{start:92,end:93}]};
 assert.deepEqual(assess(edited),unknown);
 for(const text of [question,vague,'Hey guys!','Guess my occupation.','If you win the contest I pay.']){
  const value=assess(first(text));
  assert.deepEqual(Object.keys(value),['level','reason']);
  assert.match(describe(value),/^[^.!?]+\.$/);
  assert.ok(!describe(value).includes(text));
 }
 for(const value of [null,unknown,{reason:'__proto__'},{reason:'toString'},{level:'unknown',reason:'question'},
  {level:'direct',reason:secret}])assert.equal(describe(value),'');
});
test('invalid input is neutral and the function does not mutate or throw',()=>{
 const c=first(question);
 for(const invalid of [null,undefined,{},false,{...c,captions:{}},{...c,captions:[null]},
   {...c,speed:0},{...c,speed:'2'},{...c,segments:[null]},{...c,segments:[]},{...c,start:-1},
   {...c,end:NaN},{...c,segments:Array(1)},clip(cue(60,62,question,{words:[null]})),clip(cue(60,62,question,{words:{}}))])
  assert.deepEqual(assess(invalid),unknown);
});
