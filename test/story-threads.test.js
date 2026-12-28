'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const narrative=require('../lib/narrative');
const viewer=require('../lib/viewer-check');
const {shortlist}=require('../lib/reference-timing');
const {duplicate}=require('../lib/highlights');

const rows=(...texts)=>texts.map((text,i)=>({text,start:i*2,end:i*2+1.9,language:'en',quality:.9}));
const find=(input,type,opts={})=>narrative.scan(input,90,{episodes:true,...opts}).filter(p=>p.narrative?.episode===type);
const note=()=>rows('I painted two pictures for you.','The first is my favourite.','Hope you like them.','Unwrapping the package.','Whoa!','That’s love.','I need to show this to everyone.','This is absolutely beautiful.','Next question.','I love this.');
const story=()=>rows('Last year I was an amateur.','I lost my job.','Things were tough.','I kept going.','Fast forward nine months.','We finally won the league.','We have our own clubhouse now.','Next question.');
const call=()=>rows('Eagles versus Wolves.','Is that match a rumour?', 'Let me call him.','Hey, what’s up?','Are the Wolves in the finals?','Yeah, they are.','So it was fixed?','No, it was not fixed.','They won fairly.','Alright, bye.','Bye.','New topic.');
test('a time jump needs specific evidence on both sides and needs no opening question',()=>{
 const input=story(),stamp=JSON.stringify(input);
 const [p]=find(input,'turnaround',{offset:150});
 assert.equal(p.start,0);
 assert.equal(p.peak,8);
 assert.equal(p.end,14);
 assert.equal(p.narrative.beats[2].start,162);
 assert.equal(viewer.qualify({...p,captions:input}).viewerEvidence.story,true);
 assert.equal(JSON.stringify(input),stamp);
 assert.equal(find(input,'turnaround',{episodes:false}).length,0);
 assert.equal(find(input.slice(0,5),'turnaround').length,0);
 assert.equal(find(input.filter((_,k)=>k!==1),'turnaround').length,0);
});
test('a complete call keeps the denial and goodbye and rejects an unrelated question',()=>{
 const input=call();
 const [p]=find(input,'call-answer');
 assert.equal(p.end,22);
 assert.equal(p.peak,10);
 assert.equal(find(input.slice(0,7),'call-answer').length,0);
 input[4].text='Are you at home?';
 assert.equal(find(input,'call-answer').length,0);
});
test('a fan creation needs an appraisal, not just a polite exclamation',()=>{
 const input=note();
 assert.equal(find(input,'handmade')[0].end,16);
 assert.equal(find(input.slice(0,6),'handmade').length,0);
 for(const r of input.slice(4)){r.start+=4;r.end+=4}
 assert.equal(find(input,'handmade')[0].narrative.gaps.length,1);
 for(const r of input.slice(4)){r.start+=2;r.end+=2}
 assert.equal(find(input,'handmade').length,0);
});
test('manual cues, weak speech, ads and chapter boundaries cannot complete the story',()=>{
 for(const change of [{manual:true},{quality:.15},{text:'Next gift!'},{text:'Here is my phone number.'},{text:'Sponsor break.'},{chapterEnd:true},{chapterStart:true},{repetitionDetected:true},{language:'nl'}]){
  const input=note();
  Object.assign(input[3],change);
  assert.equal(find(input,'handmade').length,0,JSON.stringify(change));
 }
 assert.equal(find(story(),'turnaround',{openEnd:true}).length,1);
});
test('a complete quiz supersedes two snippets; independent visual stories survive the ranking cutoff',()=>{
 const [p]=find(rows('We have a championship trophy.','I think the Tigers won.','Let’s check the official results.','Who won it in 1998?','It was the Tigers.','Was it?','No.'),'history-check');
 assert.ok(p);
 const visual={score:72,peak:45,start:40,end:50,viewerEvidence:{story:true},narrative:{beats:[{role:'visual-change'},{role:'response'}]}};
 const full={...p,score:94};
 const rest=[{start:0,end:7,peak:4,score:90},{start:7,end:14,peak:12,score:86},visual,{...visual,peak:65,start:60,end:70,narrative:null}];
 assert.deepEqual(shortlist([...rest,full],duplicate),[full,visual]);
});
test('a mixed up exchange needs the consequence and a resolved answer',()=>{
 const input=rows('He’s stealing the prize back.','Take the prize now.','We can’t do that!','What if I take your prize?','You just got played.','I got played?','That’s how it works.');
 const pick=find(input,'backfire')[0];
 assert.ok(pick.end>=input.at(-1).end&&pick.end<input.at(-1).end+.5);
 assert.equal(find(input.slice(0,-1),'backfire').length,0);
});
test('a split phrase can identify a setup but a later sentence cannot be borrowed',()=>{
 const split=rows('Last','year I left home.','I lost my job.','I was terrified.','There was no plan.','Fast forward nine months.','We finally won the league.','My own clubhouse now.');
 assert.equal(find(split,'turnaround')[0].start,0);
 split[1].chapterStart=true;
 assert.equal(find(split,'turnaround').length,0);
 split[1]={...split[1],chapterStart:false,text:'Last year I left home.'};
 split[0].text='A totally unrelated half';
 assert.equal(find(split,'turnaround').length,0);
});
test('a denial, a corroborating line and a callback must all belong to the same conversation',()=>{
 const input=rows('She got me a new poster.','Look at the signature.','That’s not a print.','It was actually signed right here.','I told you it was real.','Next question.');
 assert.equal(find(input,'double-take').length,1);
 input[3].text='Different subject.';
 assert.equal(find(input,'double-take').length,0);
});
test('a lengthy call must close before the window edge and cannot borrow an answer from another topic',()=>{
 const input=call().map(r=>({...r,start:r.start*2.35,end:r.end*2.35}));
 assert.equal(find(input,'call-answer').length,1);
 assert.equal(narrative.scan(input,52,{episodes:true,openEnd:true}).filter(p=>p.narrative?.episode==='call-answer').length,0);
 input[5].text='Next package.';
 assert.equal(find(input,'call-answer').length,0);
});
test('greetings alone do not earn a length bonus but stay available for review',()=>{
 const p={start:0,end:32,peak:24,narrative:{episode:'first-meeting'},captions:rows('First time seeing my cat!','Hey Buddy!','Hi.','Hey Mom.','Hi, hi!','Come here!')};
 assert.equal(viewer.preference(p),0);
 assert.equal(viewer.preference({...p,captions:note()}),6);
 assert.equal(viewer.preference({...p,peak:5}),6);
});
