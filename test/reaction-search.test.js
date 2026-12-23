const test=require('node:test');
const assert=require('node:assert/strict');
const {windowOfAction}=require('../lib/reaction-search');
const {intent,discover}=require('../lib/reaction-beats');
const {select}=require('../lib/comedy-four');
const seq=(...lines)=>lines.map((text,i)=>({text,start:i*2,end:i*2+1.9}));
test('a topic on its own does not trigger a reaction',()=>{
 assert.equal(discover(seq('I love cookies.','Me too.','Great.'),12).length,0);
 const prank=seq('Pick a card.','Have you broken your camera?','Ace of hearts.','Hello?');
 assert.equal(discover(prank.slice(0,3),15).length,0);
 const [p]=select({id:'s',media:{duration:16}},prank,[],[]);
 assert.equal(intent(p).theme,'vanish');
 assert.equal(intent(p).after,4);
 assert.deepEqual(select({id:'s',media:{duration:16}},prank,[],[p]),[]);
});
test('a fake limp needs both context and a reaction',()=>{
 const rows=seq('Someone stopped right there.','Did he see the parking sign?','I had to start limping.','That was close!');
 assert.equal(discover(rows,15)[0].reference.theme,'limp');
 assert.deepEqual(discover(rows.filter((_,i)=>i!==1),15),[]);
});
test('avoid static and excessively short images',()=>{
 const video=Buffer.alloc(48*32*20);
 assert.equal(windowOfAction(video),undefined);
 for(let i=8;i<20;i+=2)video.fill(255,48*32*i,48*32*(i+1));
 assert.ok(windowOfAction(video).seek>0);
 assert.equal(windowOfAction(video.subarray(48*32*17)),undefined);
});
test('avoid a second reference over an existing callback',()=>{
 assert.equal(intent({kind:'Referentiegrap',dialogueContrast:true}),undefined);
});
