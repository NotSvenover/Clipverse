'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {continuity}=require('../lib/semantic');
const {boundaries,guard,valley,cutAt}=require('../lib/discourse');
const {tracker}=require('../lib/selection-trace');
const row=(start,text)=>({start,end:start+2,text});
test('use disjoint context vectors across the 16-row batch seam, store no embeddings',()=>{
 const rows=[],link=continuity();
 for(let i=0;i<20;i++){
  rows.push({start:i});link(i<16?[1,0]:[0,1],rows);
 }
 assert.equal(rows[2].priorSimilarity,undefined);
 assert.equal(rows[3].priorSimilarity,1);
 assert.equal(rows[14].priorSimilarity,1);
 assert.equal(rows[15].priorSimilarity,0);
 assert.equal(rows[17].priorSimilarity,0);
 assert.equal(rows[18].priorSimilarity,1);
 assert.deepEqual(Object.keys(rows[9]),['start','priorSimilarity']);
});
test('a different conversation after an abrupt phone edit cannot borrow a previous question',()=>{
 const rows=[row(0,'Who left a parcel at the door?'),row(2,'I like this scarf.'),row(4,"You missed my call."),row(6,'My phone rang twice.'),row(8,'Good morning!')];
 const marks=boundaries(rows);
 assert.deepEqual(marks,[{left:4,right:4,reason:'topic_change'}]);
 const p={start:0,end:10,peak:5};
 const sides=[{start:0,end:4.15},{start:3.85,end:10}];
 const job={};
 assert.deepEqual(guard([...sides,p],marks,tracker(job)),sides);
 assert.equal(job.selectionTrace.events[0].reason,'topic_change');
 assert.equal(job.selectionTrace.events[0].status,'deferred');
 assert.ok(!JSON.stringify(job).includes('scarf'));
 // The same reply can be the payoff of a call announced earlier.
 assert.deepEqual(boundaries([row(0,'Why did the phone ring?'),...rows.slice(1)]),[]);
 assert.deepEqual(boundaries(rows.slice(0,3)),[]);
});
test('a dip in similarity alone, a speaker swap, a title card or a quiet reveal never split a scene',()=>{
 const values=[.8,.72,.56,.11,.44,.61,.8];
 assert.equal(valley(values,3),true);
 assert.equal(valley(values,2),false);
 assert.equal(valley([.1,.1,.1,.1,.1],2),false);
 const rows=['I lost the match.','Third defeat in a row.','The final score was eleven.',
  'Hey everyone can you guess my costume?','Watch this.','I bought it today.','It is a shark.'].map((text,i)=>({...row(i*2,text),speaker:i%2}));
 const semantics=values.map((priorSimilarity,i)=>({start:i*2,priorSimilarity})),motion=Array(15).fill(.03);
 motion[6]=.31;
 assert.equal(cutAt(motion,6),true);
 assert.deepEqual(boundaries(rows,{semantics}),[]);
 assert.deepEqual(boundaries(rows,{motion}),[]);
 assert.equal(boundaries(rows,{semantics,motion})[0].right,6);
 rows[2].text='Want to guess the costume?';
 assert.deepEqual(boundaries(rows,{semantics,motion}),[]);
 rows[2].text='This is the final costume.';
 assert.deepEqual(boundaries(rows,{semantics,motion}),[]);
});
test('confirmed ASR reset travels on either neighbour without original text',()=>{
 for(const rows of [[{...row(2,'An answer.'),chapterEnd:true},row(7,'A question?')],
                     [row(2,'An answer.'),{...row(7,'A question?'),chapterStart:true}]]){
  assert.deepEqual(boundaries(rows),[{left:4,right:7,reason:'gap_interruption'}]);
  assert.deepEqual(guard([{start:0,end:9}],boundaries(rows)),[]);
 }
});

test('a trailer cannot borrow the payoff of the first scene after a channel introduction',()=>{
 const rows=[row(0,'Who gets to pick first?'),row(2,'Find out which team wins.'),
  row(4,'Welcome back everyone.'),row(6,'Today we are doing a race.'),row(8,'The red car wins.')];
 assert.deepEqual(boundaries(rows),[{left:4,right:4,reason:'topic_change'}]);
 assert.equal(guard([{start:0,end:10}],boundaries(rows)).length,0);
 assert.equal(guard([{start:3.88,end:10}],boundaries(rows)).length,1);
 assert.deepEqual(boundaries([rows[0],row(2,'Welcome back, I missed you.'),row(4,'I won the race!')]),[]);
 assert.deepEqual(boundaries([row(0,'Did you miss me?'),row(2,'He said welcome back.'),row(4,'Another great video.')]),[]);
});
