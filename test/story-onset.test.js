'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {readFrom,beforeWord,clock,move}=require('../lib/story-onset');
const {scan}=require('../lib/narrative');
const row=(start,text)=>({text,start,end:start+2,language:'en',timing:'estimated'});
const captions=[row(10,'Please open the red folder.'),row(12,'It is right there.')];
const proposal={start:10,end:15,narrative:{leadLimit:.9,beats:[{start:10,end:12,role:'setup'}]}};
const origin=9.1;
const audio=()=>new Float32Array(96000).fill(.25,8000);
const match=async lines=>lines.map(l=>({...l,timing:'aligned',words:l.text.split(' ').map((text,j)=>{
 const start=l.start<10?9.6+j*.4:l.start+j*.3;
 return {text,start,end:start+.25};
})}));
test('a late estimated start can move only into real quiet before a corroborated English word',async()=>{
 assert.equal(readFrom(10,captions,proposal),origin);
 const adjusted=await clock({captions,start:10,origin,samples:audio(),align:match});
 assert.equal(adjusted.start,9.53);
 assert.equal(adjusted.rows[0].words[0].start,9.6);
 assert.equal(adjusted.rows[0].start,9.53);
 assert.equal(adjusted.samples.length,96000-6880);
 assert.equal(adjusted.rows[0].beforeCut,undefined);
 assert.equal(adjusted.rows[1].start,12);
 const moved=move(proposal,adjusted.start);
 assert.equal(moved.narrative.openingWas,10);
 assert.equal(moved.narrative.beats[0].start,9.53);
 assert.equal(proposal.start,10);
 assert.equal(captions[0].start,10);
});
test('unbroken speech, an unsupported token and silence alone keep the original clock',async()=>{
 for(const samples of [audio().fill(0),audio().fill(.35)]){
  assert.equal(beforeWord(samples,origin,9.6),undefined);
  const c=await clock({captions,start:10,origin,samples,align:match});
  assert.equal(c.start,10);
  assert.equal(c.rows[0].words[0].start,10);
  assert.equal(c.rows[0].beforeCut,undefined);
 }
 const none=await clock({captions,start:10,origin,samples:audio(),align:async c=>c});
 assert.deepEqual(none.rows,captions);
 assert.equal(none.start,10);
});
test('manual cuts, non-English cues, an explicit chapter, a zero source boundary and shorter sounds stay put',()=>{
 for(const p of [{}, {...proposal,segments:[{start:10,end:12}]},{narrative:{leadLimit:0}}])
  assert.equal(readFrom(10,captions,p),10);
 for(const updates of [{language:'nl'},{timing:'aligned'},{chapterStart:true},{text:'Oh yes please.'},{manual:true}])
  assert.equal(readFrom(10,[{...captions[0],...updates}],proposal),10);
 assert.equal(readFrom(0,[row(0,'Please open the red folder.')],proposal),0);
});
const lines=[row(3,'Assistant, can you put this message on screen?'),row(5,'Tell everyone I will be back.'),
 row(8,'The text is too big.'),row(10,'Oh my god!'),row(12,'Switch it back.'),row(14,'That is all, thank you.'),row(16,'Next question.')];
test('a requested operation, visible problem and reversal form a single draft through the closing phrase',()=>{
 const found=scan(lines,20,{offset:300});
 assert.equal(found.length,1);
 const [p]=found;
 assert.ok(p.start<3&&p.start>=2.8);
 assert.equal(p.end,16);
 assert.equal(p.peak,8);
 assert.equal(p.narrative.beats[0].start,303);
 assert.equal(p.narrative.beats.at(-1).end,316);
 assert.ok(p.checkBeforeUse&&p.narrative.warnings.length);
 assert.ok(!p.hook);
});
test('a tool name, an unrelated reply, a restart or missing reaction cannot supply the conclusion',()=>{
 for(const variant of [lines.slice(0,4),[...lines.slice(0,2),...lines.slice(4)],
   [lines[0],lines[1],lines[2],row(10,'Next round!'),...lines.slice(4)],
   lines.map((c,i)=>i===4?{...c,manual:true}:c),lines.map((c,i)=>i===3?{...c,chapterEnd:true}:c)]){
  assert.deepEqual(scan(variant,20),[]);
 }
});

test('indexed batch and local story agree on a reversal and preserve existing selections',()=>{
 const source={id:'a',media:{duration:20}};
 const {indexed}=require('../lib/interest');
 const all=indexed(lines,source,[]);
 const seen=all.find(p=>p.narrative);
 assert.ok(seen&&seen.sourceComedy&&seen.reviewVersion===4);
 assert.equal(seen.start,scan(lines,20)[0].start);
 assert.equal(seen.captions.at(-1).text,lines[5].text);
 assert.equal(indexed(lines,source,[{sourceId:'a',start:3,end:16,captions:[]}]).length,0);
});

test('a lost full stop needs a complete line, acoustic release and a new subject',()=>{
 const rows=[...lines.slice(0,5),row(14,'Alright, thank you'),row(20,'Okay, should we try something else?')];
 const levels=Array(22).fill(.07);levels[16]=.002;
 const p=scan(rows,22,{levels});
 assert.equal(p.length,1);
 assert.equal(p[0].narrative.spokenStop,true);
 assert.equal(p[0].end,16.55);
 assert.deepEqual(scan(rows,22),[]);
 assert.deepEqual(scan(rows.slice(0,6),17,{levels,openEnd:true}),[]);
 assert.deepEqual(scan([...rows.slice(0,5),row(14,'Alright, thank you but'),rows.at(-1)],22,{levels}),[]);
 assert.deepEqual(scan([...rows.slice(0,6),row(20,'Because we were waiting for this.')],22,{levels}),[]);
 levels[16]=.04;
 assert.deepEqual(scan(rows,22,{levels}),[]);
});
