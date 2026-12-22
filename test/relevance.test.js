const test=require('node:test');
const assert=require('node:assert/strict');
const {relevantCut,reactionEnding}=require('../lib/relevance');
const {select}=require('../lib/source-comedy');
const clip=(texts,peak)=>({start:0,end:texts.length*2,peak,captions:texts.map((text,i)=>({text,start:i*2,end:i*2+1.8}))});
test('Drop the introduction and prize admin, preserve first cheer and tracking',()=>{
 const c=clip(['Hi everyone','A horse walks into a bar.','Okay?','Um','Yes!','Yes!','Congratulations, you won $1,000.','Thank you.'],4);
 c.tracking={points:Array.from({length:80},(_,i)=>i/80),interval:.2,cuts:[4,14]};
 const original=structuredClone(c),out=relevantCut(c);
 assert.equal(out.captions[0].text,'A horse walks into a bar.');
 assert.equal(out.captions.at(-1).text,'Yes!');
 assert.ok(out.end<=10);
 assert.deepEqual(out.tracking.cuts,[5]);
 assert.deepEqual(c,original);
});
test('Keep the last joke before a recap up to actual next speech',()=>{
 const c=clip(['Hello.','How is chat?', 'Hang on','AHHHHH','Wow','I have a problem right now','That was terrifying'],6);
 Object.assign(c.captions.at(-1),{timing:'aligned',words:[{start:12.07}]});
 const r=relevantCut(c);
 assert.equal(r.end,12.07);
 assert.equal(r.captions.at(-1).text,'I have a problem right now');
 assert.ok(r.start>3&&r.start<4);
});
test('Keep a follow-up that starts with a filler word',()=>{
 const c=clip(['Hi','What happened to you?', 'A dog ate my shirt.', 'Yeah but it was still on me!', 'Oh wow.'],4);
 assert.equal(relevantCut(c).captions.at(-1).text,'Yeah but it was still on me!');
 delete c.peak;
 assert.equal(relevantCut(c),c);
});
test('Short ending is opt-in for existing recuts and leaves room for an estimated scream',()=>{
 const c=clip(['Did you see it?', 'AHHHHH', 'Okay wait.', 'I need a minute.'],2);
 assert.equal(reactionEnding(c),c);
 c.recutOf='original';
 c.captions[1].timing='estimated';
 const cut=reactionEnding(c);
 assert.equal(cut.start,c.start);
 assert.ok(cut.end>4.3&&cut.end<5);
 assert.equal(cut.captions.length,2);
 assert.equal(reactionEnding(cut),cut);
 assert.equal(c.end,8);
});
test('Uncertain context, manual cues and custom cuts stay intact',()=>{
 const c=clip(['Hello.','How is chat?','Hi there.'],2);
 assert.equal(relevantCut(c),c);
 c.captions[1].text='What happened to you?';
 c.segments=[{},{}];
 assert.equal(relevantCut(c),c);
 delete c.segments;
 c.captions[0].manual=true;
 assert.equal(relevantCut(c),c);
});
test('Sustained question and answer can exceed 40 seconds without a time bonus',()=>{
 const texts=['What happened to your shirt?', 'I got bit.', '[laughter]', 'By who?', 'The dog ate my shirt.', 'Your dog?', 'I don’t have a dog.', 'Then whose dog was it?', 'I thought it was yours.', 'Mine?', 'He had your name on his tag.', 'Did you read the tag?', 'Of course I did.', 'And what did it say?', 'Milo.', 'That’s your name!', 'I know.', 'I thought he was wearing my shirt.','Next clip.'];
 const events=texts.map((utf8,i)=>({tStartMs:2500*i,segs:[{utf8}]}));
 const pick=select(events,[],{creator:'Milo',media:{duration:90}}).find(p=>p.exchange);
 assert.ok(pick&&relevantCut(pick).end-pick.start>40);
 assert.ok(pick.end<45);
});
