'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {scan}=require('../lib/screen-reaction');
const {screenMoments}=require('../lib/live-context');

const cue=(start,end,text)=>({start,end,text,quality:.9});
function scene(segments,change=11){
 const duration=65;
 const samples=Array.from({length:duration},(_,t)=>({
  faces:[{x:.13,y:.5,w:.04,h:.09,score:.85}],
  motion:Array.from({length:16},(_,i)=>i<4&&[11,14,24,52].includes(t)?.035:t===change&&i===7?.19:.001)
 }));
 return {duration,samples,levels:Array(duration).fill(.009),visuals:samples.map((_,t)=>t===change?.12:.005),segments};
}
function claim(){
 return scene([
  cue(2,2.7,"She's gone."),cue(2.8,4,"Who's gone? Tess is gone?"),
  cue(6,7,'Still a close game.'),cue(11,12.4,'Looking right now. What?!'),
  cue(14,16,'Tess left us too soon.'),
  cue(22,25,'There are three more rounds of basketball.'),
  cue(41,42,'Tess is gone.'),cue(44,46,'At least I get her skateboard now.'),
  cue(49,51,'There are still four points in it.'),
  cue(52,54,'Wait, is she sleeping again?'),cue(56,58,'Which restaurant is open?')
 ]);
}
const options={preset:'viral-streamer',storyMix:true,asr:true,selection:'auto',range:'story',language:'en'};

test('a report, an on-screen check and a late correction survive VOD, live and fast-live selection at flat audio',()=>{
 const f=claim(),copy=structuredClone(f);
 for(const [source,o] of [[{platform:'YouTube'},options],[{liveWindow:{}},options],[{liveWindow:{}},{...options,fastLive:true}]]){
  const found=screenMoments(o,source,{},{...f,from:48,until:62,openEnd:!!source.liveWindow});
  const out=o.fastLive?require('../lib/selection-five').rank(found,source,[],{live:true}):
   source.liveWindow?found:require('../lib/offline-selection').ranked(found,require('../lib/selection-trace').tracker({}),()=>false,{storyMix:true});
  assert.equal(out.length,1);
  const [p]=out,r=p.screenReaction;
  assert.deepEqual([p.start,p.peak,p.end],[1.85,52,54.55]);
  assert.equal(r.sequence,'claim-check');
  assert.equal(r.rise,false);
  assert.equal(r.support,true);
  assert.deepEqual(r.beats,{anchor:0,cue:1,check:3,surprise:3,answer:4,callback:6,aside:7,correction:9});
  assert.equal(p.captions[r.beats.correction].text,p.viewerEvidence.payoff);
  assert.equal(p.viewerEvidence.context,f.segments[1].text);
  assert.equal(p.checkBeforeUse,true);
  assert.equal(p.hook,undefined);
  if(source.liveWindow){
   const hints=require('../lib/live-review').candidates({...f,lines:f.segments,picks:out});
   assert.equal(hints.filter(h=>h.screenReaction).length,1);
  }
 }
 assert.deepEqual(f,copy);
});

test('surprise may precede the check, but needs an answer and a change after the cue',()=>{
 const f=scene([cue(2,4,'Chat says Mira quit?'),cue(7,8,'No way!'),
  cue(11,12,'Let me check.'),cue(14,16,"She's still playing the final round.")]);
 assert.equal(scan(f)[0].screenReaction.sequence,'claim-check');
 for(const missing of [0,1,2,3])assert.deepEqual(scan({...f,segments:f.segments.filter((_,k)=>k!==missing)}),[]);
 assert.deepEqual(scan(scene(f.segments,3)),[]);
 assert.deepEqual(scan(scene(f.segments,13)),[]);
});

test('do not select an uncorrected rumour or cross a break, a private cue, a speaker change or the live edge',()=>{
 const f=claim();
 assert.deepEqual(scan({...f,until:52}),[]);
 assert.deepEqual(scan({...f,duration:55,openEnd:true}),[]);
 assert.deepEqual(scan({...f,segments:f.segments.slice(0,8)}),[]);
 const repeated=claim();
 repeated.segments[9].text='Wait, is she still gone?';
 assert.deepEqual(scan(repeated),[]);
 assert.deepEqual(scan({...f,breaks:[{start:31,end:32,confirmed:true}]}),[]);
 for(const patch of [{chapterStart:true},{words:[{private:true}]},{text:'Next clip.'},{text:'Use my code.'}]){
  const g=claim();
  Object.assign(g.segments[5],patch);
  assert.deepEqual(scan(g),[]);
 }
 for(const index of [1,3,4,6,9]){
  const g=claim();
  g.segments[index].quality=.1;
  assert.deepEqual(scan(g),[]);
 }
 const split=claim();
 split.segments[1].speaker='a';split.segments[9].speaker='b';
 assert.deepEqual(scan(split),[]);
});

test('a quiet first listen needs audible playback, a distinct player, webcam response and a concrete musical observation',()=>{
 const f=scene([cue(2,4,'First time hearing this track.'),cue(24,26,"That's my sister playing guitar.")],null);
 for(const s of f.samples)s.faces.push({x:.5,y:.4,w:.15,h:.26,score:.9});
 const [pick]=scan(f);
 assert.equal(pick.screenReaction.sequence,'first-listen');
 assert.equal(pick.screenReaction.rise,false);
 assert.equal(pick.screenReaction.screen,'portrait');
 assert.equal(pick.viewerEvidence.payoff,f.segments[1].text);
 const talking=Array.from({length:10},(_,i)=>cue(4+i*2,6+i*2,'This is still the same conversation.'));
 assert.deepEqual(scan({...f,segments:[f.segments[0],...talking,f.segments[1]]}),[]);
 for(const reply of ['Oh my god!','The song is nice.',"That's a good beat!",'Where did my glasses go?']){
  assert.deepEqual(scan({...f,segments:[f.segments[0],cue(24,26,reply)]}),[]);
 }
 for(const missing of ['host','player','movement','playback']){
  const g=structuredClone(f);
  if(missing==='playback')g.levels.fill(0,5,23);
  for(const s of g.samples){
   if(missing==='host')s.faces.shift();
   if(missing==='player')s.faces.pop();
   if(missing==='movement')s.motion.fill(0);
  }
  assert.deepEqual(scan(g),[],missing);
 }
});

test('a specific quiet verdict split across two speech rows keeps its first word and ending',()=>{
 const f=scene([cue(2,4,'My first listen to this album.'),cue(24,25,'Album of'),cue(25.1,26,'the year!')],22);
 const [p]=scan(f);
 assert.equal(p.peak,24);
 assert.equal(p.end,26.55);
 assert.equal(p.viewerEvidence.payoff,'Album of the year!');
 f.segments[2].quality=.1;
 assert.deepEqual(scan(f),[]);
});

test('silence before a reveal is meaningful only with a recent visible change and an identifying response',()=>{
 const rows=[cue(2,4,'Wat zit er in dit pakket?'),cue(24,26,'Dat is mijn oude gitaar van school!')];
 const f=scene(rows,22);
 f.levels.fill(0,4,24);
 const [p]=scan(f);
 assert.equal(p.screenReaction.sequence,'reveal');
 assert.equal(p.screenReaction.rise,false);
 assert.equal(p.peak,24);
 assert.deepEqual(scan(scene(rows,6)),[]);
 assert.deepEqual(scan(scene([rows[0],cue(24,26,'Dat is echt heel mooi!')],22)),[]);
});

test('empty outbursts do not become answers by combining several exclamations or a loud signal',()=>{
 const f=scene([cue(2,4,'Watch this trailer.'),cue(24,26,'Oh my god, no way, bro!')],22);
 f.levels.fill(.35,24,27);
 f.proposals=[{peak:24,components:{audioChange:99,emotion:99}}];
 assert.deepEqual(scan(f),[]);
 f.segments[1].text='What the hell is that?!';
 assert.deepEqual(scan(f),[]);
 f.segments[1].text='How did the pilot catch that plane?';
 assert.equal(scan(f).length,1);
});
