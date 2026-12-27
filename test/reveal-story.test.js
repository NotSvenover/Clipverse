'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {detect}=require('../lib/sequence-evidence');
const narrative=require('../lib/narrative');
const viewer=require('../lib/viewer-check');
const cue=(start,end,text)=>{
 const words=text.split(' '),step=(end-start-.2)/words.length;
 return {text,start,end,language:'en',quality:.92,timing:'duration',
  words:words.map((text,i)=>({text,start:start+i*step,end:start+(i+1)*step}))};
};
const scene=(extra={})=>({levels:Array(40).fill(.04),motion:Array(40).fill(.09),...extra});

const bag=()=>[
 cue(1,2.1,'Look at this!'),cue(2.2,3.8,'A vintage suitcase.'),
 cue(3.8,5.6,'It cost nine hundred dollars.'),cue(6.1,7.3,'Can I open it?'),
 cue(7.6,9.3,'It has a telescope!'),cue(9.8,10.6,'Wow!'),
 cue(10.75,12.12,'Why does it have a telescope?'),cue(12.15,13.3,'No way!'),
 cue(13.45,14.58,'Now for the other prize.')
];
const gift=()=>[
 cue(1,2.3,'We still have one more pack.'),cue(2.36,4.2,'Fifty gifted memberships!'),
 cue(4.3,5.5,'Thank you so much.'),cue(5.6,6.8,'This is for you.'),
 cue(7.6,8.5,'Moonlight.'),cue(8.7,10.2,'12 of 32 Moonlight!'),
 cue(10.6,11.7,'We did it!'),cue(11.9,13,'Thank you again.'),
 cue(13.1,14.2,'Who wants a snack?')
];
const choices=(rows,o={})=>detect(rows,40,scene(o)).filter(p=>['dedicated-reveal','unexpected-feature'].includes(p.narrative.sequence));

test('An unexpected feature is introduced by an object and price and confirmed by a question about that same detail',()=>{
 const rows=bag();
 const [item]=choices(rows);
 assert.equal(choices(rows).length,1);
 assert.ok(item.start<=1&&item.end>=13.3&&item.end<=13.45);
 assert.equal(item.peak,7.6);
 assert.equal(item.narrative.sequence,'unexpected-feature');
 assert.equal(item.viewerEvidence.context,'A vintage suitcase. It cost nine hundred dollars.');
 assert.equal(item.viewerEvidence.curiosity,'Can I open it?');
 assert.ok(item.checkBeforeUse&&item.narrative.preserveScreen);
 assert.match(item.replyEvidence,/telescope/);
 assert.equal(item.narrative.beats.find(x=>x.role==='closing').end,13.3);
 assert.equal(item.narrative.beats.find(x=>x.role==='attempt').start,6.1);
 assert.equal(item.narrative.beats.some(x=>x.role==='visual-change'),false);
 assert.equal(item.narrative.beats.find(x=>x.role==='turn').start,7.6);
 assert.equal(viewer.qualify(item),item);
});

test('Complete gift return keeps the adjacent count, actual reveal and final thank you before changing topic',()=>{
 const rows=gift();
 const [item]=choices(rows,{offset:120});
 assert.equal(choices(rows).length,1);
 assert.equal(item.narrative.sequence,'dedicated-reveal');
 assert.equal(item.peak,8.7);
 assert.equal(item.narrative.beats.find(x=>x.role==='stakes').start,125.6);
 assert.equal(item.viewerEvidence.context,'Fifty gifted');
 assert.equal(item.viewerEvidence.curiosity,'This is for you.');
 assert.ok(item.start<=1&&item.end===13);
 assert.equal(item.narrative.beats.find(x=>x.role==='setup').start,121);
 assert.equal(item.narrative.beats.find(x=>x.role==='closing').end,133);
 assert.equal(item.narrative.nextTurn,133.1);
 assert.ok(item.checkBeforeUse);
 const plain=rows.slice(1);
 assert.ok(choices(plain)[0].start>=plain[0].start-.13);
 assert.ok(narrative.scan(rows,40,{...scene(),sequenceRows:rows}).some(p=>p.narrative.sequence==='dedicated-reveal'));
});
test('Reject unrelated subjects, incomplete answers and invented prices or results',()=>{
 const edit=(base,i,text)=>{const a=base();a[i]=cue(a[i].start,a[i].end,text);return choices(a)};
 for(const [i,t] of [[1,'Look at the ground.'],[2,'It might be $3?'],[3,'I bought it.'],[4,'It has a button.'],[6,'Why does the morning start early?']])
  assert.deepEqual(edit(bag,i,t),[],t);
 for(const [i,t] of [[1,'Thanks for watching.'],[3,'I bought it.'],[4,'Sunshine.'],[5,'87 of 23 Moonlight!'],[5,'4 of 23 Moonlight?'],[5,'Moonlight again.'],[6,'The weather.'],[7,'Goodbye.']])
  assert.deepEqual(edit(gift,i,t),[],t);
});
test('Neither route crosses a protected cue, uncertain clock, chapter, large gap, or sponsorship boundary',()=>{
 for(const make of [bag,gift]){
  for(const key of ['manual','sensitive','privacyReview','blocked','chapterStart','chapterEnd','sparse','uncertainSpeech','repetitionDetected']){
   const rows=make();rows[3][key]=true;
   assert.deepEqual(choices(rows),[],key);
  }
  const bad=make();bad[3].words[0].estimated=true;
  assert.deepEqual(choices(bad),[]);
  assert.deepEqual(choices(make(),{motion:Array(40).fill(0)}),[]);
  assert.deepEqual(choices(make(),{levels:Array(40).fill(0)}),[]);
  const sponsor=make();
  sponsor[3]=cue(sponsor[3].start,sponsor[3].end,'Our sponsor. '+sponsor[3].text);
  assert.deepEqual(choices(sponsor),[]);
  const gap=make();
  for(const l of gap.slice(4)){
   l.start+=4;l.end+=4;
   for(const w of l.words){w.start+=4;w.end+=4;}
  }
  assert.deepEqual(choices(gap),[]);
  assert.deepEqual(choices(make(),{blocked:l=>l.start===make()[3].start}),[]);
 }
});

test('Only audible opening subjects count, even when the sentence began on time',()=>{
 const slowBag=bag();
 slowBag.splice(0,3,cue(1,5.6,'Look at that vintage suitcase for $500.'));
 assert.equal(choices(slowBag).length,0);
 const slowGift=gift();
 slowGift[1]=cue(2.36,4.2,'And here we go with fifty gifted!');
 assert.equal(choices(slowGift).length,0);
 const named=gift();
 named[1]=cue(2.36,3.98,'PossiblyMisheard, fifty gifted!');
 const [item]=choices(named);
 assert.equal(item.viewerEvidence.context,'fifty gifted');
 assert.equal(item.hook,undefined);
});
