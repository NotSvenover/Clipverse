'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const stories=require('../lib/dialogue-stories');
const pass=require('../lib/story-pass');
const {scan}=require('../lib/reveal-stories');
const source={platform:'YouTube',media:{duration:900,width:1920,height:1080,audio:true}};
const options={preset:'viral-streamer',selection:'auto',range:'story',storyMix:true,language:'en',asr:true,threshold:58};
const scenes=rows=>scan(rows,{source,options}).filter(p=>p.kind==='dialogue-story');
function cue(start,text,end=start+1.85){
 const tokens=text.split(' '),step=(end-start)/tokens.length;
 return {text,start,end,timing:'aligned',language:'en',quality:.91,
  words:tokens.map((text,i)=>({text,start:start+i*step,end:start+(i+1)*step-.01}))};
}
const lines=items=>items.map((s,i)=>cue(10+2*i,s));
const change=(rows,i,text)=>rows.with(i,cue(rows[i].start,text,rows[i].end));
const clear=lines(['You keep ignoring my messages.',"That's not true.",
 'Do you want me to show you the texts?', 'Wait, I take it back.']);
// Unedited search transcription. In particular the uncertain word and
// misheard object are not facts that can be used to approve the clip.
function searchCopy(){
 const rows=[
  cue(660.7,'I text you and you just leave me undelivered now.',663.2),
  cue(663.28,"No, no, no, no, don't even start.",666.4),
  cue(666.4,"Don't even start before I pull up my seats!",668.39),
  cue(668.39,"Okay, okay, no, don't do that, don't do that, don't do that.",670.42)
 ];
 // Milliseconds relative to 660s, including the gaps in the saved words.
 const times=[
  [760,920,920,1160,1240,1320,1400,1560,1560,1640,1640,1720,1720,1880,1880,1960,1960,2680,2680,3000],
  [3400,3640,3960,4200,4360,4680,4840,5080,5320,5640,5640,5880,5880,6200],
  [6400,6640,6640,6720,6880,7040,7200,7440,7440,7520,7520,7680,7680,7840,7840,8000,8000,8240],
  [8480,8640,8720,8960,8960,9040,9120,9280,9280,9360,9360,9440,9520,9680,9680,9760,9760,9840,9920,10080,10080,10240,10240,10320]
 ];
 for(const [i,r] of rows.entries()){
  r.timing='duration';r.quality=i<2?11/12:.96;
  r.words=r.words.map(({text},j)=>({text,start:660+times[i][2*j]/1000,end:660+times[i][2*j+1]/1000}));
 }
 rows[2].words[2].checkText=true;
 return rows;
}
test('a disputed message with a repeated warning and retreat can request an HD listen, never an inferred edit',async()=>{
 const rows=searchCopy(),before=structuredClone(rows);
 const hint={start:660.7,peak:666.4,end:670.42,kind:'dialogue-story'};
 const context={rows,source,options,picks:[],settings:{gamingMode:true},signal:new AbortController().signal,job:{}};
 assert.deepEqual(stories.windows(rows),[hint]);
 assert.deepEqual(await pass.search({...context,blocked:()=>false}),[hint]);
 assert.deepEqual(await pass.search({...context,blocked:()=>false,picks:[{...hint,discovery:{kind:hint.kind}}]}),[hint]);
 assert.deepEqual(await pass.search({...context,blocked:()=>true}),[]);
 assert.deepEqual([...stories.proposals(rows)],[]);
 assert.deepEqual(scenes(rows),[]);
 assert.deepEqual(rows,before);
 const unmarked=searchCopy();delete unmarked[2].words[2].checkText;
 assert.deepEqual(stories.windows(unmarked),[]);
 assert.deepEqual(scenes(unmarked),[]);
});
test('only an independent clear reading reaches ranking, without translating words between clocks',async()=>{
 const heard=lines(['I text you, you just leave me on delivered now.',"No, no, don't even start.",
  "Don't even start before I pull up receipts!", "Okay, no, don't do that, don't do that."]);
 for(const rows of [searchCopy(),heard]){
  const [window]=stories.windows(rows),trace=require('../lib/selection-trace').tracker({});
  const state={window,source,options,read:async()=>rows,trace,blocked:()=>false,settings:{gamingMode:true},
   signal:new AbortController().signal};
  const result=await pass.develop(state);
  const ranked=require('../lib/offline-selection').ranked(result.picks,trace,state.blocked,{storyMix:true});
  assert.deepEqual(ranked.map(p=>p.captions),rows===heard?[heard]:[]);
 }
});
test('the uncertain hint requires both echoes, a single disputed warning word and no personal data',()=>{
 for(const alter of [
  rows=>change(rows,1,'I replied.'),
  rows=>change(rows,3,"No, don't do that."),
  rows=>{rows[2].timing='aligned';return rows},
  rows=>{rows[2].words.at(-1).checkText=true;return rows},
  rows=>{rows[2].words[2].checkText=false;rows[3].words[0].checkText=true;return rows},
  rows=>{const r=rows[2];r.words.at(-1).text='address!';r.text=r.words.map(w=>w.text).join(' ');return rows}
 ]){
  const rows=alter(searchCopy());
  assert.deepEqual(stories.windows(rows),[],String(alter));
  assert.deepEqual(scenes(rows),[],String(alter));
 }
});
test('direct complaint, offer of proof and completed retraction keep every original word',()=>{
 for(const rows of [
  clear,
  lines(['I messaged you, but you never answered my texts!', 'I replied.', 'Want me to pull up our messages?', 'Fine, I was wrong.']),
  lines(['You left me on read!', 'I texted you back.', "I'll bring up our messages.", "Please don't show them."]),
  lines(['I text you, you just leave me on delivered now.',"No, no, don't even start.",
   "Don't even start before I pull up receipts!", "Okay, okay, no, don't do that, don't do that, don't do that."])
 ]){
  const timed=rows.map((r,i)=>({...r,speaker:i===0||i===3?'A':'B'})),before=structuredClone(timed);
  assert.deepEqual(stories.windows(timed),[{start:10,end:17.85,peak:14,kind:'dialogue-story'}]);
  const picks=scenes(timed);
  assert.equal(picks.length,1);
  assert.equal(picks[0].peak,14);
  assert.ok(picks[0].captions[0].words.at(-1).end-picks[0].start<=3);
  assert.deepEqual(picks[0].captions,timed);
  assert.equal(picks[0].turnEvidence,timed[2].text);
  assert.equal(picks[0].replyEvidence,timed[3].text);
  assert.deepEqual(timed,before);
 }
});
test('split ASR cues preserve the whole refusal, stop before a new question, and never slice a shared cue',()=>{
 const rows=lines(['You ignored my texts!', 'You’re lying.', 'Let me bring up','the screenshots!',
  'Okay.',"Don't show that!", "Don't show that!", 'When are you free?']);
 const picks=scenes(rows);
 assert.deepEqual(picks.map(p=>p.captions),[rows.slice(0,-1)]);
 assert.equal(picks[0].peak,14);
 assert.deepEqual(stories.windows(change(rows.slice(0,-1),6,"Don't show that! But go ahead.")),[]);
 assert.deepEqual(stories.windows(change(rows,0,'We were joking. You ignored my texts!')),[]);
});
test('punctuation variants keep both warnings and all the spoken repetitions in the reaction',()=>{
 for(const warning of ["No! No. Don't go there. Don't go there or I'll bring up the proof!",
   "Don't go there, don't go there or I'll bring up the proof!"]){
  const rows=lines(['You never answered my texts!',warning,"Please, don't do that!", "Don't do that, don't do that!"]);
  const picks=scenes(rows);
  assert.deepEqual(picks.map(p=>p.captions),[rows]);
  assert.equal(picks[0].peak,rows[1].start);
 }
});
test('no separate dispute, proof or retreat, or an immediate reversal, cannot qualify',()=>{
 for(const [i,text] of [
  [0,'I know.'],[0,'You always answer my messages.'],[0,'He never answers my messages.'],
  [0,'If you ignored my texts.'],[1,'Great idea.'],[1,'Next caller.'],[1,'I never replied.'],
  [1,'I replied?'],[2,"I'll pull up the proof?"],[2,'It costs $20.'],
  [2,"I won't show you the receipts."],[2,"I'll pull up my account."],[2,"I'll show you my phone number."],
  [2,'Let me bring up the menu!'],[2,"Do you want me to show you the screenshots on stream?"],
  [3,'I take that back?'],[3,"Please don't."],[3,'Do it.'],[3,'I was wrong, but'],
  [4,'Actually, do it.'],[4,"I'll post the screenshots!"],[4,"I'm kidding."]
 ]){
  const rows=i===4?[...clear,cue(18,text)]:change(clear,i,text);
  assert.deepEqual(stories.windows(rows),[],text);
  assert.deepEqual(scenes(rows),[],text);
 }
 for(const prior of ['Repeat after me.', 'Pretend this is a skit.','She said.']){
  assert.deepEqual(stories.windows([cue(8,prior),...clear]),[],prior);
 }
});
test('no privacy override, unclear timing, fragmented opening, unverified words or unrelated speakers',()=>{
 for(const alter of [
  r=>{r[0].locked=true},r=>{r[1].quality=.59},r=>{r[2].privacyReview=true},r=>{r[3].manual=true},
  r=>{r[1].words[0].private=true},r=>{r[2].words.at(-1).estimated=true},r=>{r[0].words[0].cutSound=true},
  r=>{r[1].words[0].breakBefore=true},r=>{r[1].overlap=true},r=>{r[0].gapAfter=true},
  r=>{r[0].music=true},r=>{r[1].sparse=true},r=>{r[2].quality='0.85'},
  r=>{r[3].words[1].checkText=true},r=>{r[3].words[0].text='No'},r=>{r[3].words=[]},
  r=>{r[3].chapterStart=true},r=>{r[1].words[0].protected=true},r=>{r[0].uncertainSpeech=true},
  r=>{r[0].speaker='A';r[2].speaker='A'},r=>{r[0].speaker='A';r[3].speaker='B'},
  r=>{r[0]=cue(8,r[0].text,11.85)},r=>{r[3]=cue(18,r[3].text)}
 ]){
  const rows=structuredClone(clear);alter(rows);
  assert.deepEqual(stories.windows(rows),[],String(alter));
  assert.deepEqual(scenes(rows),[],String(alter));
 }
});
