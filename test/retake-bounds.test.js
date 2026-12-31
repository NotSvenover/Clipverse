'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {develop}=require('../lib/story-pass');
const {tracker}=require('../lib/selection-trace');
function cues(lines){
 return lines.map((text,i)=>{
  const start=40+1.5*i,labels=text.split(' '),step=1.3/labels.length;
  return {start,end:start+1.3,text,quality:.94,timing:'aligned',language:'en',
   words:labels.map((text,j)=>({text,start:start+j*step,end:start+(j+1)*step-.01}))};
 });
}
const dates=cues(['Tell me which days you are available during the first week of','February.',
 'I can tell you from the fifth through the eleventh.','Would Friday afternoon work?','Friday is perfect.',
 'Actually it has to be Saturday.',"Friday is our wedding anniversary.",'I completely forgot.']);
const prices=cues(['I checked the ferry prices.','The crossing will be expensive.','How much?',
 'The ferry is $920 each.','Wait, for one ticket?','Yes, yes.']);
async function check(rows,pivot,{kind='dialogue-story',first=0,last=rows.length-1,original=0,review,trace=true,
    initial=false,blocked=()=>false,edit={},threshold=25}={}){
 const job={stories:{}},leads=[];
 const exact={kind,start:rows[0].start,end:rows.at(-1).end,peak:rows[pivot].start,...edit};
 const window={...exact,start:rows[original].start,reference:{start:10,end:32,peak:22}};
 const raw=structuredClone(rows);
 raw[pivot].words[0].estimated=true;
 const result=await develop({job,window,signal:new AbortController().signal,settings:{localReader:true},
  source:{id:'local',language:'en',media:{width:1920,height:1080,duration:900,audio:true}},
  options:{asr:true,selection:'auto',storyMix:true,language:'en',preset:'viral-streamer',range:'story',threshold},
  trace:trace?tracker(job):undefined,blocked,choose:()=>[{window:exact,rows}],
  read:async(s,w,t,signal,lead)=>{leads.push(lead);return !initial&&lead===8?raw:rows},
  review:review||asyncReview});
 async function asyncReview(){
  return {kind:'dialogue-story',start:rows[first].start,end:rows[last].end,peak:rows[pivot].start};
 }
 return {...result,job,leads};
}
function complete(p,rows){
 const start=rows[0].start,end=rows.at(-1).end;
 assert.deepEqual([p.start,p.end],[start,end]);
 assert.deepEqual(p.segments,[{start,end}]);
 assert.deepEqual(p.captions,rows);
 assert.ok(p.captions.every(r=>r.words.every(w=>w.start>=p.start&&w.end<=p.end)));
}

test('recheck restores the split request, final reaction and exact logged master bounds',async()=>{
 const before=structuredClone(dates);
 const {picks,job,leads}=await check(dates,6,{first:2,last:6,original:3});
 assert.deepEqual(leads,[8,17]);
 assert.equal(picks.length,1);
 const [p]=picks;
 complete(p,dates);
 assert.equal(p.hook,dates[0].text+' '+dates[1].text);
 assert.equal(p.fastTitle,p.hook);
 assert.equal(p.viewerEvidence.context,p.hook);
 assert.equal(p.replyEvidence,dates.at(-1).text);
 assert.equal(p.selectionId,'story-40000-49000-51800');
 const event=job.selectionTrace.events.find(e=>e.id===p.selectionId);
 assert.deepEqual([event.start,event.end],[p.start,p.end]);
 assert.equal(job.stories.checks.recovered,1);
 assert.deepEqual(dates,before);
});

test('one question cannot lose its answer or borrow the start of the next sentence',async()=>{
 const kind='unit-price';
 for(const trace of [true,false]){
  const blocked=p=>p.start<prices[0].start||p.end>prices.at(-1).end;
  const {picks}=await check(prices,4,{kind,first:2,last:4,trace,blocked});
  assert.equal(picks.length,1);
  complete(picks[0],prices);
 }
 for(const bad of [prices.slice(0,-1),...['No.','Yes, except weekends.','Are you sure?','I went home.']
   .map(text=>cues(prices.map((r,i)=>i===5?text:r.text)))]){
  assert.deepEqual((await check(bad,4,{kind})).picks,[]);
 }
});

test('a renewed invitation keeps the original offer and immediate reservation caveat',async()=>{
 const rows=cues(['I was wondering if you wanted to record a show in','the summer.',
  'You should ask somebody else.','Can we still go to the festival together?','Yes, absolutely.',
  'Let’s go.',"I know, but we have not booked anything yet."]);
 const {picks}=await check(rows,4,{first:2,last:4});
 complete(picks[0],rows);
});

test('neither a partial word nor unsafe material may be added with the lead-in',async()=>{
 for(const change of [
  r=>{r[0].words[0].start-=.02},r=>{r.at(-1).words.at(-1).end+=.02},
  r=>{r[0].words[0].checkText=true},r=>{r[0].private=true},r=>{r[0].chapterEnd=true},
  r=>{r[1].words[0].estimated=true},r=>{r[1].words[0].cutSound=true}
 ]){
  const copy=structuredClone(dates);change(copy);
  assert.deepEqual((await check(copy,6,{original:3,first:2})).picks,[]);
 }
 for(const options of [{edit:{start:dates[0].start+.1}},{edit:{end:dates.at(-1).end-.2}},
   {blocked:r=>r.start<dates[2].start},{threshold:100},{review:async()=>undefined}]){
  assert.deepEqual((await check(dates,6,{original:3,first:2,...options})).picks,[]);
 }
});

test('a clear first reading keeps its edit handles and never asks for a repair',async()=>{
 const {leads,picks}=await check(dates,6,{initial:true});
 assert.deepEqual(leads,[8]);
 assert.deepEqual(picks.map(p=>[p.start,p.end]),[[dates[0].start-.14,dates.at(-1).end+.16]]);
});

test('a complete independent question stays separate from a prior topic and unrelated tail',async()=>{
 const rows=cues(['How much was lunch?','Six dollars.','Where did the mechanic put your keys?',
  'I searched all afternoon.','The keys were inside a tire.','I am leaving to buy a jacket.']);
 const {picks}=await check(rows,4,{first:2,last:4});
 assert.deepEqual(picks.map(p=>p.captions),[rows.slice(2,5)]);
 const orphan=dates.slice(2);
 assert.deepEqual((await check(orphan,4)).picks,[]);
});

test('a mid-conversation reply recovers only the immediately preceding complete question',async()=>{
 const rows=cues(['The garage was closed.','Why did you decide to return','the company car?',
  'Because the brakes failed twice.','They finally traced it to a loose wire.','The company recalled the entire fleet.']);
 const {picks}=await check(rows,4,{first:3});
 assert.deepEqual(picks.map(p=>p.captions),[rows.slice(1)]);
 assert.equal(picks[0].peak,rows[4].start);
 assert.equal(picks[0].hook,'Why did you decide to return the company car?');
});
