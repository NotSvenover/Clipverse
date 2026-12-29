'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const episode=require('../lib/episode');
const narrative=require('../lib/narrative');
const archive=require('../lib/archive');
const radar=require('../lib/radar');
const viewer=require('../lib/viewer-check');
const opts={preset:'viral-streamer',selection:'auto',range:'story',storyMix:true,asr:true,limits:{3:3}};
const media={duration:5522.76};
const rows=(...texts)=>texts.map((text,i)=>({text,start:i*2,end:i*2+1.9}));
const callback=()=>rows('You said you lost that camera.','In the mountains on our trip.','I looked for hours.','I thought you lost this camera.','No way!','Thank you so much!');
const proposals=(input,overrides={})=>narrative.scan(input,40,{episodes:true,...overrides}).filter(p=>p.narrative?.episode);
const reveal=()=>rows('Do you have to unbox','the entire package?','Wait, wait, wait!','First one.','Oh my god!','A golden rookie card.','He’s a legend!');

test('offline automatic selection has no count ceiling, with explicit counts and live budgets intact',()=>{
 for(const source of [{media},{media:{duration:240}},{media,radar:{start:5,end:100}},
     {media,radar:{start:150,end:450,scan:{}}}]){
  for(const change of [{},{humorOnly:true},{storyMix:false},{range:'compact'},{asr:false},{preset:'talking'}])
   assert.equal(episode.limit({...opts,...change},source),Infinity);
  assert.equal(episode.limit({...opts,selection:'3'},source),3);
  assert.equal(episode.limit({...opts,selection:'all',limits:{all:null}},source),Infinity);
 }
 assert.equal(episode.limit({...opts,fastLive:true},{media}),10);
 assert.equal(episode.limit(opts,{media,liveWindow:{}}),10);
 assert.equal(episode.automatic(opts,{media,liveWindow:{}}),false);
 assert.equal(episode.automatic(opts,{media,radar:{start:5,end:100}}),false);
});
test('a personal payoff keeps context and absolute editor beats, with a separate review flag',()=>{
 const input=callback(),p=proposals(input,{offset:175})[0];
 assert.equal(p.start,0);
 assert.equal(p.peak,6);
 assert.equal(p.narrative.beats[1].start,181);
 assert.equal(p.checkBeforeUse,true);
 assert.ok(p.end>=input.at(-1).end);
 assert.equal(viewer.qualify(p),p);
 assert.equal(proposals(input,{episodes:false}).length,0);
});
test('no extra drafts across interruptions, chapters, poor recognition or an unfinished tail',()=>{
 for(const patch of [{manual:true},{quality:.1},{text:'Subscribe to my channel.'},{chapterEnd:true},{language:'nl'},{text:'Next question.'},{loopAdjusted:true}]){
  const input=callback();Object.assign(input[2],patch);
  assert.equal(proposals(input).length,0);
 }
 const input=callback();
 for(const r of input.slice(3)){r.start+=8;r.end+=8}
 assert.equal(proposals(input).length,0);
 assert.equal(narrative.scan(callback(),12,{episodes:true,openEnd:true}).filter(p=>p.narrative.episode).length,0);
 assert.equal(proposals(rows('What is it?','A picture.','I wanted this.','I wanted this.','Wait.')).length,0);
});
test('a follow-up identification belongs to the reply, a new topic does not',()=>{
 const input=callback().concat(rows('Wait, what character is that?','No idea.','It is Astro Boy.','Next question.').map(r=>({...r,start:r.start+12,end:r.end+12})));
 const p=proposals(input)[0];
 assert.equal(p.end,18);
 assert.equal(p.replyEvidence,'It is Astro Boy.');
});
test('unboxing needs an outcome after the last hold, not just excitement',()=>{
 const input=reveal();
 assert.equal(proposals(input.slice(0,-1)).length,0);
 const p=proposals(input)[0];
 assert.equal(p.narrative.episode,'reveal');
 assert.equal(p.start,0);
 assert.equal(p.peak,8);
 assert.ok(p.end>=13.9);
 input[5].text='Wait, wait, wait!';
 assert.equal(proposals(input).length,0);
});
test('a handoff can end after the appraisal, before the next recipient',()=>{
 const input=rows('This is for Sam.','I hope you like it.','Look at the stitching.','Oh my god!','You wear this every day.','Nice jacket.','Class.','Next gift.');
 const p=proposals(input)[0];
 assert.equal(p.replyEvidence,'Class.');
 assert.equal(p.end,14);
});
test('abstain on a setup looking for tools without altering a complex edit',()=>{
 const input=rows('Open this package.','It is completely sealed.','Get the scissors.','Wait!').map(r=>({...r,words:new Set()}));
 const p={start:0,end:8,peak:2,narrative:{beats:[]}};
 assert.equal(episode.resolve(p,input,10),undefined);
 const complex={...p,segments:[{start:0,end:3}]};
 assert.equal(episode.resolve(complex,input,10),complex);
 input[3].text='I love it!';
 assert.equal(episode.resolve(p,input,10),p);
});
test('a related closing thank-you can extend a reaction without crossing a new subject',()=>{
 const input=rows('Which one did he pick?','That’s a bear.','Oh my god.','This is perfect for my room.','Thank you for the bear!','Next round.').map(r=>({...r,words:new Set(r.text.toLowerCase().match(/[a-z]{4,}/g))}));
 const p={start:0,end:6,peak:2,narrative:{beats:[{role:'closing',start:104,end:106}]}};
 const result=episode.resolve(p,input,12,{offset:100});
 assert.equal(result.end,10);
 assert.equal(result.narrative.beats[0].end,109.9);
 input[3].text='Moving on.';
 assert.equal(episode.resolve(p,input,12),p);
});
test('two Twitch archive jobs with overlapping handles claim a boundary reaction once',()=>{
 const blocks=archive.plan({duration:600,range:{start:0,end:600},mode:'full'});
 const picked=blocks.flatMap(scan=>{
  const offset=294-scan.mediaStart;
  const anchor={scan,start:scan.start-scan.mediaStart,end:scan.end-scan.mediaStart};
  const enabled=episode.automatic(opts,{radar:anchor,media});
  const found=proposals(callback(),{offset,episodes:enabled});
  assert.equal(found.length,1);
  return radar.rank(found,anchor,offset).map(p=>p.peak+offset+scan.mediaStart);
 });
 assert.deepEqual(picked,[300]);
});
test('long decoder loops cannot become dialogue even with viewer evidence',()=>{
 const fake=rows('If you have any idea at all you should be fine.','Oh my god!','I think that is the best way to do it.','I think that is the best way to do it.','I think that is the best way to do it.');
 assert.equal(episode.decoderLoop(fake),true);
 assert.equal(episode.decoderLoop(rows('Wait!','Wait!','Wait!','Wait!')),false);
 assert.equal(viewer.qualify({start:0,end:10,narrative:{},captions:fake,viewerEvidence:{story:true}}),undefined);
 assert.equal(proposals(fake).length,0);
});
test('a misread retains the repeated setup and the speaker correcting themselves',()=>{
 const input=rows('The train goes to central station.','Which letter is that?','I thought it was east.','The train goes to central station West.','Oh, Westbound.','My mistake!');
 const p=proposals(input).find(v=>v.narrative.episode==='correction');
 assert.equal(p.start,0);
 assert.equal(p.narrative.preserveScreen,true);
 assert.equal(p.turnEvidence,'Oh, Westbound.');
 input[4].speaker='a';input[5].speaker='b';
 assert.ok(!proposals(input).some(v=>v.narrative.episode==='correction'));
});
test('preserve both a demonstration and the dispute after it, not just the claim',()=>{
 const input=rows('Can you remember every flight number?','Sure.','Prove it.','Tell me all of them.','First is 475.','Second is 689.','You actually knew them.','I told you.','Next question.');
 const p=proposals(input).find(v=>v.narrative.episode==='demonstration');
 assert.equal(p.start,0);
 assert.equal(p.narrative.preserveScreen,true);
 assert.equal(p.end,16);
 input[5].text='First is 475.';
 assert.ok(!proposals(input).some(v=>v.narrative.episode==='demonstration'));
});
test('sustained visual action can bridge a long silence only with a check and a reply',()=>{
 const input=rows('You look taller every time.','That is funny.','Are you okay?',"I'm fine.");
 for(const r of input.slice(2)){r.start+=9;r.end+=9}
 const motion=Array(20).fill(.1),levels=Array(20).fill(.0003);
 const checks=(opts={})=>proposals(input,opts).filter(p=>p.narrative.episode==='check-in');
 assert.equal(checks().length,0);
 const p=checks({motion,levels,offset:60})[0];
 assert.equal(p.narrative.gaps[0].kind,'quiet');
 assert.equal(p.narrative.gaps[0].start,63.9);
 assert.equal(checks({motion,levels:levels.map(()=>.08)})[0].narrative.gaps[0].kind,'audio');
 input[2].chapterStart=true;
 assert.equal(checks({motion}).length,0);
});
test('disputed action needs a counterargument before returning to the claim',()=>{
 const input=rows('I just helped my school.','They were having trouble.','If you never went there this would be fine.','Exactly!','I just helped my school.','You are welcome.','Thanks for nothing.','Next round.');
 const p=proposals(input).find(v=>v.narrative.episode==='rebuttal');
 assert.equal(p.replyEvidence,'Thanks for nothing.');
 input[2].text='And everyone was really happy.';
 assert.ok(!proposals(input).some(v=>v.narrative.episode==='rebuttal'));
});
test('when the speaker disappears keep the second call, stop before a new conversation',()=>{
 const input=rows('Welcome to our festival.','Pick a number.','I do not see a screen.','Seven.','Hello?','Are you there?','Next round.');
 for(const r of input.slice(4)){r.start+=2;r.end+=2}
 for(const r of input.slice(5)){r.start+=4;r.end+=4}
 const p=proposals(input).find(v=>v.narrative.episode==='lost-contact');
 assert.equal(p.start,0);
 assert.equal(p.replyEvidence,'Are you there?');
 assert.equal(p.end,18);
 input[2].text='All fine.';
 assert.ok(!proposals(input).some(v=>v.narrative.episode==='lost-contact'));
});
test('a public question followed by laughter needs evidence of a role reversal',()=>{
 const input=rows('Excuse me guys.','Where are you going?','To the game.','Why are you laughing?','Let me see you do it!');
 for(const r of input.slice(3)){r.start+=6;r.end+=6}
 const motion=Array(20).fill(.08);
 assert.ok(proposals(input,{motion}).some(p=>p.narrative.episode==='challenge'));
 input[4].text='Got to go!';
 assert.ok(!proposals(input,{motion}).some(p=>p.narrative.episode==='challenge'));
});
