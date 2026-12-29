'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {inspect}=require('../lib/highlights');
const {detect}=require('../lib/interest');
const {proposals}=require('../lib/comedy-review');
const {arc}=require('../lib/story-arc');

const challenge=()=>Array.from({length:50},(_,i)=>({
 start:i*4,end:i*4+3.8,
 text:i===0?'If you win you get my new car.':
      i===47?'We won the unexpected challenge!':
      i===48?'Wow, I cannot believe you did that!':
      i===49?'Next round starts here.':'Try move number '+i+' on the board.'
}));
function inspectRound(options={}){
 return inspect({segments:challenge(),duration:200,semantics:[],target:60,range:'story',storyMix:true,
  levels:Array(200).fill(.015),visuals:Array(200).fill(.03),offset:500,startLimit:189,endLimit:189,
  frames:Array.from({length:200},(_,i)=>({clarity:80,hash:String(i)})),
  threshold:55,fullSearch:true,...options});
}
test('only automatic offline analysis takes a proven challenge past the local window and retains the response',()=>{
 for(const range of ['auto','story']){
  const [cut]=inspectRound({range});
  assert.ok(cut.storyArc);
  assert.equal(cut.start,0);
  assert.equal(cut.end,196);
  assert.equal(cut.captions.length,49);
  assert.equal(cut.context[0],500);
  assert.equal(cut.peak,189);
 }
 for(const opts of [{fullSearch:false},{range:'15-30'},{range:'compact'}]){
  assert.ok(inspectRound(opts).every(c=>!c.storyArc&&c.end-c.start<=60));
 }
 assert.equal(inspectRound({threshold:100}).length,0);
 assert.equal(inspectRound({excluded:[{start:512,end:516}]}).length,0);
});
test('activity, progress and an uninterrupted safe chapter are required for an extended challenge',()=>{
 const guessing=challenge();
 guessing[40].text='My next guess is the red square.';
 assert.equal(arc(189,guessing,200,[],[],{fullSearch:true}).start,0);
 guessing[0].text='Can you hear me?';
 assert.equal(arc(189,guessing,200,[],[],{fullSearch:true}),null);
 for(const change of [{manual:true},{chapterStart:true},{chapterEnd:true},{text:'Next round.'},{text:'My phone number.'}]){
  const rows=challenge();
  Object.assign(rows[13],change);
  assert.equal(arc(189,rows,200,[],[],{fullSearch:true}),null);
 }
 const silent=challenge();
 silent.splice(18,3);
 assert.equal(arc(189,silent,200,[],[],{fullSearch:true}),null);
 const repeated=challenge().map((r,i)=>i>0&&i<47?{...r,text:'Try again.'}:r);
 assert.equal(arc(189,repeated,200,[],[],{fullSearch:true}),null);
});
test('full search retains every independent quiz and ends each on the last ruling before a new prompt',()=>{
 const quiz=['Name one American state.','My answer is North Dakota.','Correct!','No way, seriously?',
  'I will give you the point.','Because we heard the first answer.','Yes, the judge agrees.',
  'But the other player also gets a point.','Next round.'];
 const rows=Array.from({length:36},(_,k)=>quiz.map((text,i)=>({
  text:i===1?text+' Round '+k+'.':text,start:k*30+i*3,end:k*30+i*3+2
 }))).flat();
 const picks=detect(rows,1080,{fullSearch:true}).filter(c=>c.kind==='Meespelen');
 assert.equal(picks.length,36);
 assert.ok(picks.every((c,i)=>c.captions.at(-1)===rows[i*quiz.length+7]&&c.end<=i*30+24));
});
test('joined source transcripts keep a late outcome, without accepting stale or unrelated activity',()=>{
 const rows=challenge();
 rows[48].text='No way, that was seriously impressive!';
 const games=(lines,fullSearch=true)=>detect(lines,200,{fullSearch}).filter(c=>c.kind==='Inzet en afloop');
 assert.equal(games(rows,false).length,0);
 const [cut]=games(rows);
 assert.equal(cut.start,0);
 assert.equal(cut.end,196);
 assert.equal(cut.peak,188);
 assert.equal(cut.captions.at(-1),rows[48]);
 assert.equal(games(rows.map((l,i)=>i===22?{...l,chapterStart:true}:l)).length,0);
 assert.equal(games(rows.map((l,i)=>i>1&&i<47?{...l,text:'Ordinary conversation '+i+'.'}:l)).length,0);
});
test('a second promise remains open through a connected delayed reveal, but cannot cross a new topic',()=>{
 const rows=['What happened?','I broke it.','What?','I got news for you.',
  ...Array.from({length:13},(_,i)=>'Look inside box '+i+'.'),'You won a new one!',"Let's go!",'Moving on.']
  .map((text,i)=>({text,start:i*2,end:i*2+2}));
 const stories=(lines,fullSearch=true,used=[])=>proposals(lines,[],40,used,{fullSearch}).filter(p=>p.kind==='story');
 assert.equal(stories(rows,false).length,0);
 assert.equal(stories(rows)[0].end,38);
 assert.equal(stories(rows,true,[[28,30]]).length,0);
 assert.equal(stories(rows.map((l,i)=>i===14?{...l,text:'Next question.'}:l)).length,0);
 assert.equal(stories(rows.slice(0,-2)).length,0);
});
