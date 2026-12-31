const test=require('node:test');
const assert=require('node:assert/strict');
const {proposals,agrees,judge}=require('../lib/comedy-review');
const {imageEdge}=require('../lib/short-captions');
const {usedRanges}=require('../lib/interruptions');
const cues=(...lines)=>lines.map((text,i)=>({text,start:2*i,end:2*i+2}));
test('Keep the response, reject reused material and routine interactions',()=>{
 const lines=cues('Can I have a hug?','No, no, no.','Moving on.');
 const picks=proposals(lines,[],9);
 assert.equal(picks.length,1);
 assert.equal(picks[0].end,4);
 assert.deepEqual(proposals(lines,[],9,[[3,5]]),[]);
 const previous={start:145,end:160,segments:[{start:145,end:150},{start:155,end:160}]};
 assert.deepEqual(proposals(lines,[],9,usedRanges([previous],150)),picks);
 assert.deepEqual(proposals(lines,[],9,usedRanges([previous],153)),[]);
 assert.deepEqual(proposals(cues('Can I get a photo?','No, no, no.'),[],8),[]);
 assert.deepEqual(proposals(cues('Hey!','What?'),[{time:2,score:.8}],6),[]);
});
test('Second setup requires a payoff and keeps the reaction',()=>{
 const lines=cues('What happened?','I broke it.','What?','I got news for you.','You won a new one!');
 assert.deepEqual(proposals(lines,[],13),[]);
 assert.ok(proposals([...lines,{text:"Let's go!",start:10,end:12}],[],13).some(p=>p.end>=12));
});
test('Speech agreement respects word order and repetitions',()=>{
 assert.ok(agrees('Can we hug? No, no, no.','Wait, can we hug? No no no.'));
 assert.ok(!agrees('Can we hug? No, no, no.','Can we hug?'));
 assert.ok(!agrees('Are you really sure?','Sure really you are'));
});
test('Reject silent or stationary dialogue',()=>{
 const p={start:0,peak:2,end:4,laugh:.5};
 assert.equal(judge(p,[.6],{levels:[1,1,1,1],visuals:[0,0,0,0]}),null);
 assert.equal(judge(p,[.6],{levels:[0,0,0,0],visuals:[1,1,1,1]}),null);
});
test('CLAUGH centers the title on the visible edge without overriding manual position',()=>{
 const c={layout:'blur',preset:'viral-streamer',titlePlacement:'overlay',titleY:768,inputMedia:{width:1920,height:1080}};
 assert.equal(imageEdge(c),656);
 assert.equal(imageEdge({...c,shared:{w:.75}}),555);
 assert.equal(imageEdge({...c,titleY:403}),undefined);
 assert.equal(imageEdge({...c,layout:'camera'}),undefined);
});
