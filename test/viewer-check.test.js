const test=require('node:test'),assert=require('node:assert/strict');
const {select,sharedWidth}=require('../lib/platform-edit');
const {scan,revealCuts}=require('../lib/viewer-check');
const transcript=(texts,t=0)=>texts.map((text,i)=>({text,start:t+2*i,end:t+2*i+1.6}));
test('fresh sources exclude copies of the same video, not other uploads by the same creator',()=>{
 const sources=['https://youtu.be/abc12345678','https://www.youtube.com/watch?v=abc12345678','https://youtu.be/xyz12345678',undefined].map((url,id)=>({url,id,creator:'A'}));
 assert.deepEqual(require('../lib/platform-edit').unusedSources(sources,[{sourceId:0}]),sources.slice(2));
});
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
const story=['What is your talent?', 'I can move one ear.', 'Just one?', 'Yes, the left one.', 'Wait, we cannot see the other ear.', 'It stays still.', 'She can move it.', 'Watch the camera.', 'We need both ears.', 'Look straight ahead.', 'Do it again!', 'Okay, there it is.', 'I thought this was a joke!'];
test('prefer a complete second attempt and its immediate reaction over a short exchange',()=>{
 const rows=transcript(story);
 const [p]=scan(rows,90);
 assert.ok(p.evidence.story);
 assert.equal(p.evidence.payoff,story.at(-1));
 assert.ok(p.end>=25&&p.end<27);
 assert.equal(select([entry('A','s'),entry('B','b',rows)],[],1)[0].source.id,'b');
 const {preference}=require('../lib/viewer-check');
 assert.equal(preference({...p,segments:[{start:0,end:10},{start:20,end:25}]}),0);
 assert.equal(preference({...p,speed:2}),0);
});
test('allow a late payoff without padding, crossing a pause or inventing a retry',()=>{
 const rows=transcript(story).map((c,i)=>({...c,start:i*4,end:i*4+1.6}));
 assert.ok(scan(rows,90).some(p=>p.start===0&&p.end>45&&p.end<52));
 assert.ok(!scan(rows.slice(0,11),90).some(p=>p.end>45));
 rows[6].start+=1;
 assert.ok(!scan(rows,90).some(p=>p.start===0&&p.end>45));
});
test('skip earlier small talk and ambiguous openings before a demonstration',()=>{
 const rows=transcript(["What's happening?",'The talent show.',...story]);
 const [p]=scan(rows,90);
 assert.equal(p.hook,story[0]);
 assert.ok(p.start>3);
});
