const test=require('node:test');
const assert=require('node:assert/strict');
const {followUp,arcs}=require('../lib/comedy-length');
const {durationOf}=require('../lib/editor');
const {trimOpening}=require('../lib/selection-five');
const line=(start,text)=>({start,end:start+1,text});
const laugh=start=>({...line(start,''),laugh:true});
const clip={start:0,end:5,captions:[line(0,'Who took the money?'),line(4,'His brother did!')]};
const reply=line(5,'That was my lunch money!');
test('keep a related second laugh without padding into a new topic',()=>{
 const cut=followUp(clip,[reply,laugh(6),line(7,'Next question'),reply]);
 assert.equal(cut.end,7);
 assert.deepEqual(cut.captions,[...clip.captions,reply]);
 assert.equal(followUp(clip,[reply],[{time:5.7,score:.6}]).end,6);
});
test('leave incomplete, unrelated, late and manual continuations out',()=>{
 for(const r of [[reply],[line(5,'Let us go home!'),laugh(6)],[line(9,'Lunch money!'),laugh(10)],[{...reply,manual:true},laugh(6)],[line(5,'His brother was'),laugh(6)]])
  assert.equal(followUp(clip,r),clip);
 assert.equal(followUp(clip,[reply,laugh(6)],[],6),clip);
 const edited={...clip,segments:[{start:0,end:5}]};
 assert.equal(followUp(edited,[reply,laugh(6)]),edited);
});
test('keep the payoff, skip dead time, never trim through a montage',()=>{
 const rows=[line(1,'Stop fighting!'),line(8,'Please step outside.'),laugh(9),line(10,"We don't shout here."),line(12,'Where am I going?'),line(13,'Outside!')];
 const [cut]=arcs(rows,14);
 assert.equal(cut.end,14);
 assert.equal(cut.segments.length,2);
 assert.ok(durationOf(cut)<10);
 assert.equal(trimOpening(cut),cut);
 assert.deepEqual(arcs(rows.filter(x=>!x.laugh),14),[]);
});
