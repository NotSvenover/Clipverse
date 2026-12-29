'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {proposals}=require('../lib/repeated-attempt');
const cue=(start,text,duration=2)=>({start,text,end:start+duration,
 key:text.toLowerCase().replace(/['’]/g,'').replace(/[^a-z0-9]+/g,' ').trim()});
const rows=[
 cue(10,'One more.',.8),cue(10.8,'I swear I’m not addicted.'),
 cue(88,'Try that answer again.'),cue(178,'I one more, I’m not addicted, I swear.'),
 cue(256,'We can get this.'),cue(369,'One more.',1),cue(370,'I have to end it on a 600 plus.'),
 cue(372,'I’m sorry.',.8),cue(420,'Name a country.'),
 cue(511,'It was such a good run and then I messed it up.',2.6),cue(514,'Name a color.')
];
const run=r=>[...proposals(r)];
test('one proposal keeps full deliveries, apology and reaction, with the payoff on its own clock',()=>{
 assert.deepEqual(run(rows),[{type:'lastTry',parts:[[0,1,.18,.12],[3,3,.18,.12],[5,7,.18,.12],[9,9,.5,.9]],
  beat:9,name:rows[0].text+' '+rows[1].text,title:'Just one more'}]);
 assert.deepEqual(run(rows.slice(0,5)),[]);
 assert.deepEqual(run(rows.slice(0,9)),[]);
 assert.deepEqual(run(rows.slice(2)),[]);
});
test('other games, score wording, timing and split reactions work without specific source metadata',()=>{
 const other=[cue(2,'Just one more game, I promise!'),cue(51,'One last game and then I’m done.'),
  cue(145,'One more game. I need to hit five hundred points.'),
  cue(198,'That was a perfect game,'),cue(200,'but I blew it!')];
 assert.deepEqual(run(other)[0].parts.map(p=>p.slice(0,2)),[[0,0],[1,1],[2,2],[3,4]]);
 assert.equal(run(other.with(3,cue(198,'I just threw that game!')).slice(0,4)).length,1);
 assert.deepEqual(run(other.with(1,cue(51,'One last round and then I’m done.'))),[]);
});
test('require a repeated commitment, concrete goal and the player’s complete personal verdict',()=>{
 for(const [i,t] of [[0,'One more question.'],[1,'I swear I am addicted.'],[3,'One more.'],
  [3,'He said one more, I’m not addicted.'],[3,'One more game, I promise.'],
  [5,'Three more.'],[6,'I need to do better.'],[6,'I need to hit 600 subscribers.'],
  [6,'I have to end it on a 600 plus?'],[8,'We won!'],[8,'Moving on.'],
  [9,'That was a good run.'],[9,'It was such a good run and then he messed it up.'],
  [9,'I lost.'],[9,'It was such a good run and then I messed it up...']]){
  assert.deepEqual(run(rows.with(i,cue(rows[i].start,t,rows[i].end-rows[i].start))),[],t);
 }
});
test('reject immediate echoes, stale appeals, private gaps, speaker changes and missing timing',()=>{
 for(const [i,change] of [[3,{start:13,end:15}],[9,{start:700,end:703}],[1,{start:NaN}],
  [2,{private:true}],[4,{chapterStart:true}],[6,{chapterEnd:true}],[8,{blocked:true}]]){
  assert.deepEqual(run(rows.with(i,{...rows[i],...change})),[]);
 }
 assert.deepEqual(run(rows.map((q,i)=>({...q,speaker:i===9?'guest':'host'}))),[]);
});
test('do not hide an intervening win, new attempt, spoken disagreement or immediate correction',()=>{
 for(const [i,t] of [[8,'I hit 600.'],[8,'One more.'],[10,'But I still won.']]){
  assert.deepEqual(run(rows.with(i,cue(rows[i].start,t))),[]);
 }
 const withWords=text=>rows.with(1,{...rows[1],words:text.split(' ').map(text=>({text}))});
 assert.equal(run(withWords("I swear I'm not addicted.")).length,1);
 assert.deepEqual(run(withWords("I swear I'm addicted.")),[]);
 assert.deepEqual(run(withWords("I swear I'm not @addicted.")),[]);
});
