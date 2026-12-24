const test=require('node:test'),assert=require('node:assert/strict');
const {select,sharedWidth}=require('../lib/platform-edit');
const {scan,revealCuts}=require('../lib/viewer-check');
const transcript=(texts,t=0)=>texts.map((text,i)=>({text,start:t+2*i,end:t+2*i+1.6}));
const good=['What do you call a sad coffee?','A sad coffee, what?','Depresso.',"You're depressing me, bro.",'No, my bad.'];
const entry=(creator,id,rows=transcript(good))=>({source:{creator,id,media:{duration:90}},rows});
test('three previously boosted formats cannot fill a quota',()=>{
 const rows=[['Open the door!','Ron!','Let him in!','Get in!'],["I don't care",'I was lagging','I am not mad'],['You got a baby on the way?', 'I am the father','We love you!']];
 assert.deepEqual(select(rows.map((texts,i)=>entry('creator'+i,String(i),transcript(texts)))),[]);
});
test('unrelated new question, no reaction and isolated laughter fail',()=>{
 assert.equal(scan(transcript(good.slice(0,-1)),30).length,0);
 assert.equal(scan(transcript([good[0],'Which artist performed at this concert?',...good.slice(1)]),30).length,0);
 assert.equal(scan(transcript(['What is that?','Hold on!','No way!']),30).length,0);
});
test('new moment on same source allowed, repeated conversation on other file rejected',()=>{
 const a=entry('A','s'),b=entry('B','t');
 const found=select([a,b],[{sourceId:'s',start:40,end:50}]);
 assert.equal(found.length,1);
 const [clip,short]=found[0].clips;
 assert.equal(clip.viewerEvidence.payoff,good[3]);assert.equal(short.platformEdit,'youtube');
 assert.equal(select([b],[clip]).length,0);
 assert.equal(select([a],[{sourceId:'s',start:5,end:15}]).length,0);
});
test('repeated setup can cut to a specific reveal, with a clean end before thanks',()=>{
 const rows=transcript(['What are we looking at?',"It's cookies.",'They look bright!','Those cookies again.','Wait.','Wait a bit.','Almost there.','Open it.','Oh. Look.','Wow!','What is that?','You melted every single candle.','Thank you.']);
 rows[1].end=2.95;
 rows.at(-1).start+=.25;
 const [p]=scan(rows,50);assert.ok(p.end<rows.at(-1).start);
 assert.equal(revealCuts(p)[1].start,16);
});
test('blank frames cannot be mistaken for a narrow video',()=>{
 const data=Buffer.alloc(320*180*3*8);
 assert.equal(sharedWidth(data),1);
 for(let i=0;i<8*180;i++)data.fill(190,(i*320+140)*3,(i*320+180)*3);
 assert.ok(sharedWidth(data)<1);
});
