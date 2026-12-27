'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {detect,indexed,visualTurns,historyLimit}=require('../lib/interest');
const {candidate}=require('../lib/live-review');
const {rank}=require('../lib/selection-five');
const lines=(...rows)=>rows.map((text,i)=>({text,start:3*i,end:3*i+2}));
const quiz=lines('Name a US state.',"I'm going with North Dakota.",'One in a krillion!','No way, how did I get that?','Next question');
const source={creator:'Test',id:'a',media:{duration:90}};
test('play along survives live ranking without laughter and ends before next prompt',()=>{
 const picks=rank(detect(quiz,90),source,[],{live:true});
 assert.equal(picks.length,1);
 assert.equal(picks[0].hook,quiz[0].text);
 assert.equal(picks[0].end,11.55);
 const [pick]=indexed(quiz,source,[]);
 assert.ok(require('../lib/comedy-review').agrees(pick.quoteKey,quiz.slice(0,4).map(c=>c.text).join(' ')));
 assert.equal(indexed(quiz,source,[{sourceId:'a',start:4,end:10}]).length,0);
});
test('start on the clue when the title covers the instructions, preserve the ruling',()=>{
 const rows=lines('Guess the film by the frame.', 'Write it down on your board.', 'Here is your screenshot.', 'I think it is The Grinch.', 'The film was How the Grinch Stole Christmas.', 'Oh, what?', 'I will give you the point.', 'Because that is a different film.', 'Next round');
 const [pick]=detect(rows,40);
 assert.equal(pick.start,5.85);
 assert.equal(pick.hook,'Can you guess the film?');
 assert.equal(pick.captions.at(-1),rows[7]);
});
test('screen response and last attempt have a result and a reaction',()=>{
 const screen=lines('I asked the AI to open my browser','Can you show me the picture?', 'It is asking me to sign in!','Wait, what did it just do?');
 assert.equal(detect(screen,30)[0].kind,'Onverwachte uitkomst');
 screen[0].text='I asked my assistant to open my browser';
 assert.deepEqual(detect(screen,30),[]);
 const stakes=lines('This is his last chance','Come on, almost there','He just made it!','Oh my god, I cannot believe that');
 assert.equal(detect(stakes,30)[0].kind,'Inzet en afloop');
});
test('incomplete, unrelated, private and static waits fail',()=>{
 assert.deepEqual(detect(quiz.slice(0,3),40),[]);
 for(const text of ['Next round','Subscribe now','My password is secret']){
  assert.deepEqual(detect([quiz[0],{...quiz[1],text},...quiz.slice(2)],40),[]);
 }
 const gap=quiz.map((l,i)=>i<2?l:{...l,start:l.start+7,end:l.end+7});
 assert.deepEqual(detect(gap,40),[]);
 const motion=Array(40).fill(0);motion[10]=.12;
 assert.equal(detect(gap,40,{motion}).length,1);
});
test('visual clue goes to review with context, not an automatic selection',()=>{
 const motion=Array(30).fill(.01);motion[15]=.16;
 const rows=[quiz[0],{start:16,end:17,text:'Wait, what?'}];
 const visual=visualTurns(motion,[],rows);
 assert.equal(candidate({lines:rows,visual,from:10,duration:30}).start,0);
 assert.deepEqual(detect(rows,30,{motion}),[]);
 assert.deepEqual(visualTurns(motion,[],[quiz[0]]),[]);
});
test('previously skipped live footage and response margin can be reviewed',()=>{
 assert.equal(historyLimit(90,60,150),86);
 assert.equal(historyLimit(90,60,110),46);
 assert.equal(historyLimit(90,60,40),0);
});

test('a silent changed screen can go to private review after an explicit guess without chat or cheering',()=>{
 const rows=quiz.slice(0,2),area=64*36,frames=Buffer.alloc(area*14);
 for(let i=0;i<frames.length;i++)frames[i]=(i%64<32)===(i<8*area)?40:180;
 const motion=require('../lib/media').visualFeatures(frames),quiet=Array(14).fill(.001);
 const visual=visualTurns(motion,quiet,rows,[],frames);
 assert.equal(visual.length,1);
 assert.equal(visual[0].reason,'Stil beeld na een keuze');
 const prompt=candidate({lines:rows,visual,from:0,duration:14});
 assert.equal(prompt.start,0);
 assert.equal(prompt.peak,8);
 assert.equal(prompt.end,11);
 assert.deepEqual(detect(rows,14,{motion}),[]);
 assert.equal(candidate({lines:rows,visual,from:0,duration:14,breaks:[{confirmed:true,start:6,end:9}]}),undefined);
 assert.deepEqual(visualTurns(motion,quiet,[rows[0]],[],frames),[]);
 assert.deepEqual(visualTurns(motion,[],rows,[],frames),[]);
 assert.deepEqual(visualTurns(motion,quiet,rows,[],frames.subarray(0,10*area)),[]);
 assert.deepEqual(visualTurns(motion,quiet,[rows[0],{...rows[1],manual:true}],[],frames),[]);
});

test('one frame flashes, exposure changes, blank screens and private or unrelated answers are not silent reveals',()=>{
 const area=64*36,level=Array(14).fill(0);
 const rows=quiz.slice(0,2);
 for(const variant of ['flash','exposure','blank','private','irrelevant','moved on','noisy']){
  const frames=Buffer.alloc(area*14);
  for(let i=0;i<frames.length;i++){
   const a=i%64<32?35:160;
   const before=i<8*area||variant==='flash'&&i>=9*area;
   frames[i]=before?a:variant==='blank'?0:variant==='exposure'?a+55:200-a;
  }
  const motion=require('../lib/media').visualFeatures(frames);
  const text=({private:'My phone number is the answer',irrelevant:'That is a stop sign','moved on':'Moving on to my next guess'})[variant];
  const sample=text?[rows[0],{...rows[1],text}]:rows;
  assert.deepEqual(visualTurns(motion,variant==='noisy'?level.map(()=>.03):level,sample,[],frames),[],variant);
 }
});
