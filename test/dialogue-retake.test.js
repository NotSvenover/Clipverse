'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {choose}=require('../lib/dialogue-retake');
const {windows}=require('../lib/dialogue-stories');
const pass=require('../lib/story-pass');

function cue(text,i){
 const start=10+i*1.6,end=start+1.4,labels=text.split(' '),step=1.35/labels.length;
 return {text,start,end,language:'en',quality:.96,timing:'aligned',
  words:labels.map((text,j)=>({text,start:start+j*step,end:start+(j+1)*step-.01}))};
}
function alter(row,n,flags){
 return {...row,words:row.words.with(n,{...row.words[n],...flags})};
}
const story=(rows,pivot=2,first=0)=>({kind:'dialogue-story',start:rows[first].start,peak:rows[pivot].start,end:rows.at(-1).end});
const call=['Would you design the stadium with me?','I am way too busy today.',
 'But I already built your whole stadium!','You planned everything before I called?','Yes, I finished it yesterday.'].map(cue);
const prices=['How expensive is this trip?','Uh I checked the ferry prices.',
 "It's not looking good, man.", "It's not looking good.",'How much?',
 'The ferry is around $820 each.','That means $820 per passenger.',
 'Wait, for one ticket?','Yeah, yeah, yeah.', "I'm not trying to say 7F.",
 "I'd rather sit in economy instead."].map(cue);
const days=['Tell me which days you are free in the first week of','May.',
 'I am free from the second to the tenth.','Okay, do you wanna do the sixth?',
 'Yep, we can do the sixth.','Well, let’s meet on the seventh.',
 'That is our wedding anniversary.', 'I completely forgot.'].map(cue);
test('a corroborated individual breakdown can end on a confirmed unit without a disputed extra line',()=>{
 const rows=prices.with(6,cue('So me $820, you $820, Max $820.',6));
 const hint=windows(rows).find(w=>w.kind==='unit-price');
 assert.ok(hint);
 const a=choose([rows,structuredClone(rows)],hint);
 assert.equal(a.length,1);
 assert.equal(a[0].window.unitReaction,rows[7].start);
 assert.equal(a[0].window.end,rows[8].end);
 for(const sample of [prices,rows.with(6,cue('So me $820, you $820 total.',6)),
  rows.with(6,cue('So me $820, you $950.',6)),rows.with(7,cue('For one ticket?',7))])
  assert.ok(choose([sample,structuredClone(sample)],hint).every(p=>!p.window.unitReaction));
 assert.ok(choose([rows],hint).every(p=>!p.window.unitReaction));
});

test('use the recorded scheduling question and preserve every answer, word and clock',()=>{
 const a=days.with(4,alter(days[4],0,{estimated:true})),b=days.with(6,alter(days[6],2,{checkText:true}));
 const w=story(days,6,3),backup=structuredClone([a,b,w]);
 const choices=choose([a,b],w);
 assert.equal(choices.length,1);
 const [{rows,window}]=choices;
 assert.equal(window.start,days[0].start);
 assert.equal(window.peak,w.peak);
 assert.deepEqual(rows,days);
 assert.equal(rows[4],b[4]);
 assert.equal(rows[6],a[6]);
 assert.deepEqual([a,b,w],backup);
 assert.deepEqual(choose([a],w),[]);
 assert.deepEqual(choose([b],w),[]);
 const unchanged=days[4],rest=unchanged.words.slice(1);
 const missing={...unchanged,start:rest[0].start,words:rest,text:rest.map(q=>q.text).join(' ')};
 assert.deepEqual(choose([a,days.with(4,missing)],w),[]);
});

test('one accurate sentence can replace adjacent split cues without leaving half a sentence',()=>{
 const row=call[2],left=row.words.slice(0,4),right=row.words.slice(4);
 const part=ws=>({...row,words:ws,start:ws[0].start,end:ws.at(-1).end,text:ws.map(w=>w.text).join(' ')});
 const a=call.with(2,alter(row,1,{checkText:true}));
 const b=call.with(3,alter(call[3],2,{estimated:true})).toSpliced(2,1,part(left),part(right));
 const [hit]=choose([a,b],story(call));
 assert.ok(hit);
 assert.equal(hit.rows.map(r=>r.text).join(' '),call.map(r=>r.text).join(' '));
 assert.ok(hit.rows.every(r=>a.includes(r)||b.includes(r)));
 assert.ok(hit.rows.flatMap(r=>r.words).every(w=>!w.estimated&&!w.checkText));
});

test('preserve a separately observed short reply with the same words and clock',()=>{
 const combined=cue('I was thinking what?',1);
 const first={...combined,text:'I was thinking.',words:combined.words.slice(0,3),end:combined.words[2].end};
 first.words=first.words.with(2,{...first.words[2],text:'thinking.'});
 const last={...combined,text:'What?',words:[{...combined.words[3],text:'What?'}],start:combined.words[3].start};
 const merged=call.with(1,combined),split=call.toSpliced(1,1,first,last);
 const [candidate]=choose([merged,split],story(call));
 assert.deepEqual(candidate.rows,split);
 assert.equal(candidate.rows[2],last);
});

test('a disputed follow-up cannot change the confirmed price, repetition or timed reaction',async()=>{
 const p=prices.with(1,alter(prices[1],0,{checkText:true,end:prices[1].start+.08}));
 const [w]=windows(p);
 assert.equal(w.kind,'unit-price');
 const [candidate]=choose([p],w),{rows,window}=candidate;
 assert.equal(rows[0].text,'I checked the ferry prices.');
 assert.equal(rows[0].words[0],p[1].words[1]);
 assert.equal(window.start,rows[0].words[0].start);
 assert.equal(window.end,p[8].end);
 assert.deepEqual(rows.slice(1),p.slice(2,9));
 const q=p[7],ticket=q.words.at(-1),question=q.words.slice(0,-1);
 const split=p.toSpliced(7,1,{...q,text:'Wait, for one',words:question,end:question.at(-1).end},
  {...q,text:ticket.text,words:[ticket],start:ticket.start});
 const [twoCues]=choose([split],w);
 assert.deepEqual(twoCues.rows.slice(-3),split.slice(7,10));
 const options={preset:'viral-streamer',range:'story',asr:true,selection:'auto',storyMix:true,language:'en',threshold:25};
 const state={window,source:{language:'en',media:{width:1920,height:1080,duration:900,audio:true}},options,
  read:async()=>rows,blocked:()=>false,settings:{localReader:true},signal:new AbortController().signal};
 assert.deepEqual((await pass.develop({...state,review:async()=>undefined})).picks,[]);
 const accepted=await pass.develop({...state,review:async()=>({...window,kind:'dialogue-story'})});
 assert.deepEqual(accepted.picks.map(p=>p.captions),[rows]);
 for(const patch of [{estimated:true},{cutSound:true}]){
  assert.deepEqual(choose([p.with(1,alter(p[1],0,patch))],w),[]);
 }
 for(const change of [p.with(8,cue('No, it is a return ticket.',8)),p.with(9,cue("Actually I meant to say 7F.",9)),
   p.with(5,alter(p[5],4,{checkText:true})),p.with(3,alter(p[3],3,{estimated:true}))]){
  assert.deepEqual(choose([change],w),[]);
 }
});

test('retain a coherent, unambiguous ending and refuse an unconfirmed unit',()=>{
 const rows=['How much do those scooters cost?','They are $600-ish each.',
  'Wait, for one scooter?','Yes, yes, yes.',"I'd rather rent a scooter instead."].map(cue);
 const [window]=windows(rows);
 assert.deepEqual(choose([rows],window),[{rows,window}]);
 assert.deepEqual(choose([rows.with(3,cue('I cannot tell you.',3))],window),[]);
});

test('different clocks, missing replies, incompatible topics and conflicting facts do not combine',()=>{
 const w=story(call),a=call.with(2,alter(call[2],1,{estimated:true}));
 const b=call.with(3,alter(call[3],2,{checkText:true}));
 for(const other of [
  b.with(2,cue('But I already built your whole factory!',2)),
  b.with(2,{...b[2],speaker:'other'}).with(3,{...b[3],speaker:'other'}),
  b.with(2,cue('But I already built your entire stadium',2)),
  b.with(2,cue('But I never built your whole stadium!',2)),
  b.with(2,cue('But I already built your whole stadium!',2.5)),
  b.toSpliced(2,1),b.map((r,i)=>cue(r.text,30+i))
 ]){
  const first=a.map(r=>({...r,speaker:'host'}));
  assert.deepEqual(choose([first,other],w),[]);
 }
 for(const text of ['I did not pay $65 for it.','I did pay $85 for it.','I did pay £65 for it.','I did pay sixteen for it.']){
  assert.deepEqual(choose([call.with(2,cue('I did pay $65 for it.',2)),call.with(2,cue(text,2))],w),[]);
 }
});

test('protected words, unsafe context, chapter changes and malformed timing fail closed across takes',()=>{
 const w=story(call);
 for(const patch of [{private:true},{protected:true},{sensitive:true},{locks:{captions:true}},{manual:true},
    {privacyReview:true},{locked:true},{translated:true},{blocked:true},{beforeCut:2}]){
  assert.deepEqual(choose([call,call.with(2,{...call[2],...patch})],w),[]);
  assert.deepEqual(choose([call,call.with(2,alter(call[2],1,patch))],w),[]);
 }
 for(const bad of [{chapterStart:true},{chapterEnd:true},{start:NaN},{text:'mismatch'},{words:[]},{words:[null]}]){
  assert.deepEqual(choose([call,call.with(2,{...call[2],...bad})],w),[]);
 }
 assert.deepEqual(choose([call,call.with(2,cue('My login code is 482951.',2))],w),[]);
 for(const invalid of [null,{...w,peak:NaN},{...w,peak:w.end},{...w,kind:'unrelated'}, {...w,private:true}]){
  assert.deepEqual(choose([call],invalid),[]);
 }
 assert.deepEqual(choose([],w),[]);
});

test('a majority cannot overrule an explicit denial, private contact or conflicting amount',()=>{
 const w=story(call);
 const good=call.with(2,cue('I paid $56 for the whole stadium!',2));
 for(const line of ['I paid $65 for the whole stadium!',"I didn't pay $56 for the whole stadium!",
  'I never paid $56 for the whole stadium!','I paid $56 for the whole stadium, text me at 234!',
  'I paid $56 for the whole stadium! info@example.test']){
  const conflict=good.with(2,cue(line,2));
  assert.deepEqual(choose([good,structuredClone(good),conflict],w),[]);
 }
});
