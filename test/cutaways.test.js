const test=require('node:test');
const assert=require('node:assert/strict');
const {match,comparisons,placement,library}=require('../lib/cutaways');
const {select}=require('../lib/comedy-four');
const assets=[{id:'local:dog',tags:['dog'],file:'a.mp4'},{id:'local:big-dog',tags:['big dog'],file:'b.mp4'}];
const lines=['What is your talent?', 'Apparently I sound like a big dog.', 'When I call a friend.', 'I sound like a big dog.', 'Okay.','New topic.']
 .map((text,i)=>({text,start:i*1.6,end:i*1.6+1.5}));
test('library only chooses complete phrases, preferring the longest match',()=>{
 assert.equal(match('A BIG dog!',assets).id,'local:big-dog');
 assert.equal(match('doghouse',assets),undefined);
 assert.ok(library(undefined,true).some(x=>x.id==='stock:tent'));
 assert.ok(!library().some(x=>x.id==='stock:tent'));
});
test('a visual reference needs a setup, a follow-up and a matching local video',()=>{
 const [c]=comparisons(lines,10,assets);
 assert.equal(c.cutaway.id,'local:big-dog');
 assert.ok(c.end<=lines[5].start);
 assert.equal(comparisons(lines,10,[]).length,0);
 assert.equal(comparisons(lines.slice(0,3),10,assets).length,0);
});
test('insert uses speech time and reserves time for the response',()=>{
 const c={...comparisons(lines,10,assets)[0],layout:'blur'};
 const p=placement(c,assets);
 assert.equal(p.file,'b.mp4');
 assert.ok(p.at>=2.8&&p.at+p.length<=c.end-c.start-.75);
 for(const change of [{hideCutaway:true},{layout:'camera'},{end:3.1},{captions:[]},{cutaway:{id:'../../file',tag:'dog'}}])
  assert.equal(placement({...c,...change},assets),undefined);
 assert.equal(placement(c,[]),undefined);
});
test('an immediate response after a short phrase stays visible',()=>{
 const cue={text:'A big dog!',start:4,end:5,words:[{text:'A',start:4},{text:'big',start:4.2},{text:'dog!',start:4.55}]};
 const c={layout:'blur',cutaway:match(cue.text,assets),start:1,end:8,peak:4,captions:[cue,{text:'Seriously?',start:5,end:6}]};
 const p=placement(c,assets);
 assert.ok(p.at+p.length<=4.1);
});
test('existing callbacks do not get covered by an extra picture',()=>{
 const {illustration}=require('../lib/cutaways');
 const c={peak:1,end:5,captions:[{start:1,end:2,text:'You look like a big dog.'}]};
 assert.equal(illustration(c,assets).tag,'big dog');
 assert.equal(illustration({...c,kind:'Referentiegrap'},assets),undefined);
});
test('rejected stock comparisons are available for old edits only',()=>{
 const r=lines.map(l=>({...l,text:l.text.replace('big dog','tent')}));
 assert.deepEqual(comparisons(r,11,library().filter(x=>x.id.startsWith('stock:'))),[]);
 assert.equal(comparisons(r,11,library(undefined,true).filter(x=>x.id.startsWith('stock:')))[0].cutaway.tag,'tent');
});
test('captioned inserts clear the phone crop and action rail',()=>{
 const {reactionBox}=require('../lib/cutaways');
 const c={cutaway:{description:'a gingerbread man with the words you are a monster'}};
 assert.deepEqual(reactionBox(c,{left:76,right:168}),{left:112,width:720});
 const box=reactionBox(c,{left:135,right:271});
 assert.ok(box.left>=135&&box.left+box.width<=809);
 assert.equal(reactionBox({cutaway:{description:'a gingerbread man'}},{}),undefined);
});
