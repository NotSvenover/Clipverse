'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {proposals}=require('../lib/clock-reversal');
const {scan}=require('../lib/reveal-stories');

function cue(start,text,duration=1.5){
 const words=text.split(' '),step=duration/words.length;
 return {text,start,end:start+duration,quality:.88,language:'en',timing:'aligned',
  key:text.toLowerCase().replace(/['’]/g,'').replace(/[^a-z0-9]+/g,' ').trim(),
  words:words.map((text,i)=>({text,start:start+i*step,end:start+(i+1)*step-.01}))};
}
const run=rows=>[...proposals(rows)];
const select=(rows,changes={})=>scan(rows,{
 source:{id:'game',media:{width:1920,height:1080,duration:900,audio:true}},
 options:{preset:'viral-streamer',range:'story',asr:true,selection:'auto',storyMix:true,language:'en',threshold:25},
 ...changes
}).filter(p=>p.kind==='clock-reversal');
const change=(rows,i,text)=>rows.with(i,cue(rows[i].start,text,rows[i].end-rows[i].start));
const game=[
 cue(11,'Your clock is almost gone, you’re cooked!'),
 cue(16,'I can trade the two bishops.'),
 cue(22,'I hung my queen!'),
 cue(28,'She only has twelve seconds.'),
 cue(30,'She cannot win.'),
 cue(34,'She actually won.'),
 cue(36,'How did she do that?')
];
const silent=[
 cue(4,'You’re running out of time!'),cue(6,'You’re finished.'),cue(8,'You have no more time.'),
 cue(18,'If I move my bishop to the left I can take.'),
 cue(23,'You can’t mate me.'),cue(25,'Wait!'),cue(27,'No, you can’t.'),
 cue(40,'Hang on, I'),cue(42,'just messed up'),cue(44,'are you kidding me'),
 cue(46,'What the'),cue(53,'Where do I move now?'),
 cue(57,'No way she wins with 18 seconds.'),cue(59,'I swear.'),
 cue(70,'We can’t take that.'),cue(72,'Wait, what?'),cue(75,'Did that just happen?'),
 cue(82,'Time to defend with the rook.'),
 cue(85,'She won’t checkmate me in ten seconds.'),
 cue(89,'She has mate in two.'),cue(91,'The bishop covers it.'),
 cue(97,'That was ridiculous.'),cue(99,'Don’t laugh'),cue(101,'at me!'),
 cue(103,'And now the next game.')
];
test('a clock boast, own mistake, renewed timed denial and spoken reversal need all four links plus a reaction',()=>{
 assert.deepEqual(run(game),[{type:'clockReversal',name:game[0].text,beat:5,
  parts:[[0,0,.22,.32],[2,2,.75,.32],[3,6,.36,.25]]}]);
 for(const i of [0,2,3,4,5,6])assert.deepEqual(run(game.toSpliced(i,1)),[],String(i));
 assert.equal(run(change(game,0,'You have five seconds left, you lose!')).length,1);
 assert.equal(run(change(game,5,'I was hoping she won.')).length,0);
});
test('an unspoken result keeps the whole threat, counterplay, silence and first complete retort',()=>{
 const [plan]=run(silent);
 assert.deepEqual(plan.parts.map(p=>p.slice(0,2)),[[0,2],[4,6],[7,10],[12,13],[14,16],[18,23]]);
 assert.equal(plan.name,silent[0].text+' '+silent[1].text);
 assert.equal(plan.beat,21);
 for(const i of [19,21,22,23])assert.deepEqual(run(silent.toSpliced(i,1)),[],String(i));
 assert.deepEqual(run(change(silent,23,'at me...')),[]);
 assert.deepEqual(run(change(silent,19,'Maybe she has mate in two?')),[]);
 assert.deepEqual(run(change(silent,19,'There is no mate in two.')),[]);
 assert.deepEqual(run(change(silent,22,'I’m going to talk')),[]);
});
test('do not leave a correction to the reported result on the cutting room floor',()=>{
 for(const line of ['Actually, we won!','Wait, she didn’t win.','It was a draw.','Just kidding.']){
  assert.deepEqual(run([...game,cue(38,line)]),[],line);
  assert.deepEqual(run(change(silent,24,line)),[],line);
 }
 assert.equal(run([...game,{...cue(38,'I won!'),chapterStart:true}]).length,1);
});
test('discard unrelated claims, hypotheticals, results with no reversal and ambiguous changes of game',()=>{
 for(const [i,s] of [[0,'You’re cooked.'],[0,'You lost last week, your time is up.'],
  [0,'If your time is up you lose.'],[0,'You’re running out of time to get ready.'],
  [1,'Different opponent!'],[1,'New match.'],[1,'Just kidding.'],
  [2,'You blundered!'],[2,'If I hung my queen.'],[2,'I blundered last game.'],
  [3,'I have ten seconds.'],[4,'She can still win.'],[4,'I said she cannot win.'],
  [5,'I won!'],[5,'He actually won.'],[5,'I lost my rook.'],[5,'She won?'],[5,'She won last week.'],
  [6,'Here’s the recap.']])assert.deepEqual(run(change(game,i,s)),[],s);
});
test('a late clock cue, a hidden final move or a reserved game invalidate a finished edit',()=>{
 const [cut]=select(silent);
 assert.equal(cut.peak,silent[21].start);
 assert.equal(cut.captions.at(-1).text,silent[23].text);
 assert.deepEqual(select(silent,{insets:new Set([94])}),[]);
 assert.deepEqual(select(silent,{used:[cut]}),[]);
 assert.equal(select(game).length,1);
 assert.deepEqual(select(game.with(0,cue(6,'I am going to tell you why your clock is almost gone, you’re cooked!',8))),[]);
});
test('an unsafe skipped line, a speaker change or an uncertain admission invalidates the chain',()=>{
 for(const patch of [{private:true},{chapterStart:true},{chapterEnd:true},{blocked:true},{sensitive:true}]){
  assert.deepEqual(run(game.with(1,{...game[1],...patch})),[]);
 }
 for(const patch of [{quality:.52},{uncertainSpeech:true},{checkText:true},{loopAdjusted:true},{words:[null]},
  {words:cue(22,'You hung your queen!').words}]){
  assert.deepEqual(run(game.with(2,{...game[2],...patch})),[]);
 }
 assert.deepEqual(run(game.map((r,i)=>({...r,speaker:i===2?'two':'one'}))),[]);
});
test('one proposal per play, preserving independent later games and real source spacing',()=>{
 const later=game.map((r,i)=>({...cue(r.start+130,r.text),chapterStart:i===0}));
 const plans=run([...silent,...later]);
 assert.deepEqual(plans.map(p=>p.beat),[21,silent.length+5]);
 const compact=game.map((r,i)=>cue(10+2*i,r.text));
 assert.deepEqual(run(compact)[0].parts.map(p=>p.slice(0,2)),[[0,0],[2,6]]);
});
test('a repeated clock promise can lead directly to danger, the played move and a full reaction',()=>{
 const rows=silent.with(12,cue(57,'I promise you this player cannot win with 18 seconds.',3.1))
  .with(13,cue(60.1,'There is no way she wins.'))
  .with(18,cue(85,'She cannot checkmate me with 18 seconds.'));
 const [cut]=select(rows);
 assert.equal(cut.hook,rows[12].text);
 assert.equal(cut.segments.length,2);
 assert.equal(cut.start,rows[12].start);
 assert.equal(cut.segments[0].end,rows[13].end+.18);
 assert.equal(cut.segments[1].start,rows[19].start-.14);
 assert.equal(cut.captions.at(-1).text,rows[23].text);
 assert.equal(cut.peak,rows[21].start);
 assert.doesNotMatch(cut.discovery.reason,/eigen fout/);
 assert.deepEqual(select(rows.with(9,{...rows[9],private:true})),[]);
 assert.deepEqual(select(rows,{used:[cut]}),[]);
 assert.deepEqual(select(rows,{insets:new Set([94])}),[]);
 // A revised claim or a late premise needs the original context.
 assert.equal(select(change(rows,18,'She cannot checkmate me with 12 seconds.'))[0].hook,silent[0].text+' '+silent[1].text);
 const late=rows.with(12,cue(56,rows[12].text,4.1));
 assert.equal(select(late)[0].start,select(silent)[0].start);
});
