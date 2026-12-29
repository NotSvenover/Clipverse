'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {detect}=require('../lib/interest');
const report=require('../lib/reported-story');
const rows=texts=>texts.map((text,i)=>({text,start:3*i,end:3*i+2.8,language:'en',quality:.9}));
const series=(n,fn)=>Array.from({length:n},(_,i)=>fn(i+1));
const examples=[
 ['Meespelen',['In which hemisphere is Christmas celebrated during the summer?',
  ...series(34,i=>'Hemisphere clue number '+i+'.'),'The southern hemisphere.','Correct!']],
 ['Discussie',['How did you learn the opening defense?','My cousin taught me to play this defense.',
  ...series(34,i=>'The opening defense involves variation '+i+'.'),
  'But you forgot the opening defense against a knight.','No way, that was the queen!']],
 ['Plotselinge herkenning',['There is a book by Paterson.', 'Who is that?',
  ...series(18,i=>'Paterson wrote detective novel '+i+'.'),'Oh, I love Paterson!']],
 ['Raad de verandering',["Hey, y'all don't notice anything?",'Glasses?', 'No, not those.', 'Your haircut?', 'No.',
  'I bought new skates.', 'Are you serious?', 'Let me see.', 'I gotta try this.',
  ...series(30,i=>'The skates reach marker '+i+'.'),'That actually worked!','Give me my skates back.']]
];
for(const [kind,texts] of examples){
 test(kind+' retains the final response only in a continuous, supported offline scene',()=>{
  const input=rows([...texts,'Next round.']);
  const pick=(lines,fullSearch=true)=>detect(lines,160,{fullSearch}).find(p=>p.kind===kind&&p.start===0);
  assert.equal(pick(input,false),undefined);
  const p=pick(input);
  assert.equal(p?.end,input.at(-1).start);
  assert.equal(p.captions.at(-1).text,texts.at(-1));
  for(const patch of [{manual:true},{chapterStart:true},{chapterEnd:true},{quality:.1},
    {text:'Next question.'},{repetitionDetected:true}]){
   assert.equal(pick(input.with(12,{...input[12],...patch})),undefined);
  }
  assert.equal(pick(input.map((r,i)=>i>=9&&i<input.length-3?{...r,text:'The studio has room '+i+'.'}:r)),undefined);
 });
}

test('a long narrated reversal preserves the original claim, reaction, purpose and setback',()=>{
 const script=[
  'Rosa unveiled the Falcon during the annual winter rescue exhibition at the airport near the old lighthouse.',
  'The Falcon carries two independent sensors for long rescue flights over the Baltic Sea in poor weather conditions.',
  'Wow, I cannot believe this is the same Falcon we watched them test at that airport last summer!',
  'The Falcon can guide itself because the pilots often lose radio contact during rescue flights in fog.',
  'A week later the Falcon failed during a rescue beyond the reach of the nearest control tower.'
 ];
 let time=0;
 const input=script.map(text=>{
  const start=time;
  const words=text.split(' ').map(text=>{
   const start=time;
   time+=1.1;
   return {text,start,end:time-.1};
  });
  return {text,start,end:time,words};
 });
 assert.ok(time>90);
 assert.deepEqual(report.scan(input),[]);
 const [p]=report.scan(input,{episodes:true});
 assert.equal(p?.narrative.narrated,'setback');
 assert.equal(p.end,time);
 assert.deepEqual(report.scan(input,{episodes:true,openEnd:true}),[]);
 input[2].words[4].manual=true;
 assert.deepEqual(report.scan(input,{episodes:true}),[]);
});
