'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {detect,indexed}=require('../lib/interest');
const {qualify}=require('../lib/viewer-check');
const {tracker}=require('../lib/selection-trace');
const {connected}=require('../lib/dialogue-continuity');
const rows=(...texts)=>texts.map((text,i)=>({text,start:i*3,end:i*3+2.6}));
const spot=rows("Hey, y'all don't notice anything?",'Glasses?', 'No, not those.', 'Your haircut?', 'No.',
 'I bought new skates.', 'Are you serious?', 'Let me see.', 'I gotta try this.', 'No please, oh my god no!',
 "I don't think it helps that much.",'You barely noticed.', 'Fair enough.', 'Give me my skates back.', "We're gonna go somewhere else.");
const pick=items=>detect(items,140).find(p=>p.kind==='Raad de verandering');
test('the trial needs its verdict and the original object can close the story',()=>{
 const p=pick(spot);
 assert.equal(p.start,0);
 assert.equal(p.turnEvidence,spot[5].text);
 assert.equal(p.replyEvidence,spot[10].text);
 assert.equal(p.captions.at(-1),spot[13]);
 assert.equal(p.hook,'');
 assert.ok(p.end>40&&p.end<=spot[14].start);
 assert.ok(qualify(p));
 const src={id:'a',media:{duration:140}};
 assert.equal(indexed(spot,src,[])[0].end,p.end);
 assert.equal(indexed(spot,src,[{...p,sourceId:'a'}]).length,0);
 const other=spot.map((l,i)=>i===13?{...l,text:'Give me my headphones back.'}:l);
 assert.equal(pick(other).captions.at(-1),spot[10]);
});
test('a late reaction must not answer an earlier unrelated question or an unfinished trial',()=>{
 const pre=rows('Is it safe to eat yellow ice?', 'I like this flavor.', 'Wait, you can eat that?', 'No.',
  'How was basketball?', 'I was sore.', 'Did anyone notice anything?', 'We still play on Sundays.');
 const joined=[...pre,...spot.map(l=>({...l,start:l.start+24,end:l.end+24}))];
 const job={};
 const partial=detect(joined.slice(0,18),140,{trace:tracker(job)});
 assert.deepEqual(partial,[]);
 assert.ok(job.selectionTrace.events.some(e=>e.reason==='awaiting_tail'));
 assert.ok(job.selectionTrace.events.some(e=>e.reason==='topic_change'));
 const picks=detect(joined,140);
 assert.equal(picks.length,1);
 assert.equal(picks[0].start,23.88);
 assert.equal(picks[0].captions[0].text,spot[0].text);
});
test('Dutch change, visual inspection and response require no specific name or item',()=>{
 const items=rows('Wat valt je op?', 'Je schoenen?', 'Nee.', 'Een andere bril?', 'Nee.', 'Ik heb mijn haren geverfd.',
  'Laat eens zien.', 'Staat je goed!', 'Next round.');
 const p=pick(items);
 assert.equal(p.turnEvidence,items[5].text);
 assert.equal(p.replyEvidence,items[7].text);
 assert.ok(qualify(p));
});
test('preserve a repeated invitation only once and do not cross unrelated breaks or commands',()=>{
 const again=rows(spot[0].text,...spot.map(l=>l.text));
 assert.equal(pick(again).start,2.88);
 for(const replacement of [{chapterStart:true},{manual:true},{repetitionDetected:true},{text:'Next question.'},{text:'Promo code.'}])
  assert.equal(pick(spot.map((l,i)=>i===4?{...l,...replacement}:l)),undefined);
 assert.equal(pick(spot.slice(0,7)),undefined);
 assert.equal(pick(spot.filter((_,i)=>![1,2].includes(i))),undefined);
});
test('an expired argument needs a traceable bridge or a specific repeated question',()=>{
 const talk=rows('How did you learn the opening defense?', 'My cousin taught me.', 'Here comes the attack.');
 while(talk.length<11)talk.push({text:'Try another square.',start:talk.length*3,end:talk.length*3+2.6});
 talk.push({text:'You said you learned the defense?',start:33,end:35},{text:'Oh my, that was close!',start:36,end:38});
 assert.equal(connected(talk,talk[11]),false);
 talk[11].text='Wait, how did you learn the opening defence?';
 assert.equal(connected(talk,talk[11]),true);
 talk[11].text='You said you learned the defense?';
 talk[6].text='Is this part of your opening?';
 assert.equal(connected(talk,talk[11]),true);
});
