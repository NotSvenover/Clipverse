'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const narrative=require('../lib/narrative');
const viewer=require('../lib/viewer-check');
const report=require('../lib/reported-story');
const rows=(texts,step=2)=>texts.map((text,i)=>({text,start:i*step,end:(i+1)*step-.1,language:'en',quality:.9}));
const series=(n,fn)=>Array.from({length:n},(_,i)=>fn(i+1));
const find=(input,type,options={})=>narrative.scan(input,input.at(-1).end+3,{episodes:true,...options})
 .find(p=>p.narrative.episode===type);

test('a sustained wager can resolve after two minutes and more than a hundred captions',()=>{
 const input=rows(['If you win the marble race, I pay the bill.',
  ...series(110,i=>'The marble reaches checkpoint '+i+'.'),'You won the marble race!','No way!',
  'Because the final marble','rolled right past the finish line.','Next round.','Oh my God!'],1.25);
 const original=structuredClone(input);
 const story=(episodes=true)=>narrative.scan(input,160,{episodes,offset:300}).find(p=>p.start===0);
 assert.equal(story(false),undefined);
 const p=story();
 assert.equal(p.peak,input[111].start);
 assert.equal(p.end,input[115].start);
 assert.equal(p.narrative.beats.find(b=>b.role==='closing').end,input[114].end+300);
 assert.deepEqual(input,original);
 for(const patch of [{manual:true},{blocked:true},{chapterStart:true},{chapterEnd:true},{quality:.1},{text:'Next round.'},
  {loopAdjusted:true},{text:'New topic.'},{text:'Please subscribe.'}]){
  Object.assign(input[70],patch);
  assert.equal(story(),undefined);
  input[70]={...original[70]};
 }
 input[114].text='rolled right past it because';
 assert.equal(story(),undefined);
});

test('only an uninterrupted laugh after a real response can hold a long ending',()=>{
 const input=rows(['If you win the marble race, I pay the bill.','You won the race!','No way!']);
 input.push({start:15,end:16,text:'Next round.'});
 const laughs=series(24,i=>({time:5.9+i*.5,score:.6}));
 const ending=(episodes,hits=laughs)=>narrative.scan(input,20,{episodes,laughs:hits})[0].end;
 assert.equal(ending(true),15);
 assert.ok(ending(false)<13);
 assert.ok(ending(true,laughs.filter((_,i)=>i!==4))<9);
 assert.equal(ending(true,[]),6.45);
});

test('retain named attempts through the verdict, never borrow a missing verdict or force a minimum edit',()=>{
 const make=n=>rows(['Can you name every flight number?','Prove it.','Tell me all the flights.',
  ...series(n,i=>'Flight '+(2000+i)+'.'),'You actually knew them.','I told you.','Next question.']);
 const get=input=>find(input,'demonstration');
 for(const n of [2,48]){
  const input=make(n);
  assert.equal(get(input).end,input.at(-1).start);
  assert.equal(get(input.slice(0,-2)),undefined);
  input[4].manual=true;
  assert.equal(get(input),undefined);
 }
});

test('a concrete subject keeps a replacement open, a repeated sentence or a new subject does not',()=>{
 const make=description=>rows(['I heard you lost your favorite camera.','You remembered?',
  'I bought you another one.',...series(36,description),'That was my only camera.','Next person.']);
 const input=make(i=>'The camera has filter '+i+'.');
 assert.equal(find(input,'replacement').end,input.at(-1).start);
 assert.equal(find(make(()=>'The camera has a filter.'),'replacement'),undefined);
 assert.equal(find(make(i=>'The studio has room '+i+'.'),'replacement'),undefined);
});

test('a longer call requires each intervening step and an actual goodbye',()=>{
 const input=rows(['Eagles versus Wolves.',...series(8,i=>'Checking roster '+i+'.'),'Let me call him.',
  ...series(10,i=>'Checking number '+i+'.'),'Are the Wolves in the finals?',
  ...series(10,i=>'Checking game '+i+'.'),'Yeah, they are.',
  ...series(6,i=>'Checking dates '+i+'.'),'Alright, bye.','Next round.']);
 assert.equal(find(input,'call-answer').end,input.at(-1).start);
 assert.equal(find(input.slice(0,-2),'call-answer'),undefined);
 input[13].chapterEnd=true;
 assert.equal(find(input,'call-answer'),undefined);
});

test('a second attempt has the same evidence requirements at short and long durations',()=>{
 const make=n=>rows(['What is your talent?','I can balance this telescope.','Really?','Watch my hands.',
  'Wait, that telescope is slipping.',...series(n,i=>'The telescope reaches angle '+i+'.'),
  'Look straight ahead.','Do it again!', 'I thought this was impossible!','Next round.']);
 for(const n of [1,101]){
  const input=make(n);
  const pick=(episodes=true,openEnd=false)=>viewer.scan(input,input.at(-1).end,{episodes,openEnd})
   .find(p=>p.evidence.story&&p.start===0);
  assert.equal(pick(false),undefined);
  const p=pick();
  assert.equal(p.end,input.at(-1).start);
  assert.equal(p.evidence.payoff,input.at(-2).text);
  input[4].chapterEnd=true;
  assert.equal(pick(),undefined);
  delete input[4].chapterEnd;
  const saved=input[5].text;
  input[5].text='Moving on.';
  assert.equal(pick(),undefined);
  input[5].text=saved;
  input.pop();
  assert.equal(pick(true,true),undefined);
  input.at(-1).text='I thought this was impossible because';
  assert.equal(pick(),undefined);
 }
});

test('keep the linked opening and complete interview when their combined length exceeds 45s',()=>{
 const input=[
  {start:0,end:14,text:'Mara Finch restored a bakery next to the garden.'},
  {start:14,end:28,text:'A supplier kicked them out of the market,'},
  {start:28,end:42,text:'so they bought the bakery and every stall.'},
  {start:42,end:44,text:'Our suppliers hated us.'},
  {start:44,end:46,text:'What about now?'},{start:46,end:49,text:'We have no suppliers.'}
 ];
 assert.equal(report.scan(input).length,0);
 const [p]=report.scan(input,{episodes:true});
 assert.equal(p.start,0);
 assert.equal(p.end,49);
 input[1].manual=true;
 assert.equal(report.scan(input,{episodes:true}).length,0);
});
