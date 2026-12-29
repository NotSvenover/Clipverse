'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {scan}=require('../lib/screen-reaction');

const cue=(start,end,text)=>({start,end,text,quality:.9});
function playback(){
 const duration=65;
 const samples=Array.from({length:duration},(_,t)=>{
  const faces=[{x:.51,y:.3,h:.32,w:.15,score:.91}];
  if(t<39||t>42)faces.push({x:.13,y:.15,h:.07,w:.04,score:.84});
  const motion=Array.from({length:16},(_,i)=>i<4&&t>=39&&t<43?.04:.002);
  return {faces,motion,inset:null};
 });
 return {duration,samples,visuals:Array(duration).fill(.007),from:15,until:57,openEnd:true,
  levels:Array.from({length:duration},(_,i)=>i>=39&&i<=43?.38:.12),
  segments:[cue(2,3.8,'New Nova cap.'),cue(30,31,'Can you hear this?'),
   cue(37,39.3,'Some of the year!'),cue(39.4,40.5,'Song of the year!'),
   cue(40.9,42,'Song of the year!'),cue(42.4,44,'Oh my god, Nova is back!'),
   cue(44.3,46,'They need to release this now!'),cue(46.3,48,'Where are my keys?')]};
}

test('preserves the prior topic, listening and connected verdict even if the host leaves frame',()=>{
 const f=playback(),copy=structuredClone(f);
 const results=scan(f);
 assert.equal(results.length,1);
 const [p]=results;
 assert.equal(p.start,1.85);
 assert.equal(p.peak,39.4);
 assert.equal(p.end,46.3);
 assert.equal(p.screenReaction.anchor,2);
 assert.equal(p.screenReaction.response,p.peak);
 assert.equal(p.screenReaction.camera.cx,.13);
 assert.equal(p.screenReaction.inset,null);
 assert.ok(p.components.responseSignal&&p.score>=70&&p.score<=100&&p.checkBeforeUse);
 assert.equal(p.viewerEvidence.context,f.segments[0].text);
 assert.match(p.viewerEvidence.payoff,/release this now/);
 assert.deepEqual(f,copy);
});

test('Dutch playback and a verdict split over ASR rows stay together',()=>{
 const f=playback();
 f.segments=[cue(4,5,'Luister naar dit nummer.'),cue(39,39.9,'Dit is echt'),cue(40,41,'ongelooflijk!')];
 const [p]=scan(f);
 assert.equal(p.peak,39);
 assert.equal(p.viewerEvidence.payoff,'Dit is echt ongelooflijk!');
});

test('no general dialogue, unrelated topics, filler, weak anchors, or noise',()=>{
 const f=playback();
 for(const [a,b] of [['How are you?','This is insane!'],['Watch the trailer.','Oh my god!'],
  ['New car?','Song of the year!'],['New song?','It sounds good.'],['Watch the clip.','Wow!']]){
  assert.deepEqual(scan({...f,segments:[cue(2,3,a),cue(39,41,b)]}),[]);
 }
 f.segments[0].quality=.1;
 assert.deepEqual(scan(f),[]);
});

test('requires both a screen and a responding camera, even for an existing strong proposal',()=>{
 for(const mode of ['screen','webcam','motion','audio','listening']){
  const f=playback();
  f.proposals=[{score:99,peak:39}];
  for(const sample of f.samples){
   if(mode==='screen')sample.faces=sample.faces.filter(face=>face.x<.3);
   if(mode==='webcam')sample.faces=sample.faces.filter(face=>face.x>.3);
   if(mode==='motion')sample.motion.fill(0);
  }
  if(mode==='audio')f.levels.fill(.12);
  if(mode==='listening')f.levels.fill(0,5,39);
  assert.deepEqual(scan(f),[],mode);
 }
});

test('excludes breaks, hidden disclosures, resets and ad copy across the listening interval',()=>{
 const f=playback();
 for(const b of [{start:6,end:7,confirmed:true},{start:29,end:30,reason:'Sponsor',confirmed:false}]){
  assert.deepEqual(scan({...f,breaks:[b]}),[]);
 }
 for(const update of [{text:'Use my code.'},{sensitive:true},{text:'Next clip.'},{text:'My password is public.'},
  {words:[{text:'redacted',sensitive:true}]},{words:[{private:true}]},{words:[{blocked:true}]},{chapterEnd:true}]){
  const trial=playback();
  Object.assign(trial.segments[1],update);
  assert.deepEqual(scan(trial),[]);
 }
});

test('peak must be in the requested interval and the live ending must have arrived',()=>{
 const f=playback();
 assert.deepEqual(scan({...f,from:50}),[]);
 assert.deepEqual(scan({...f,until:39.4}),[]);
 assert.deepEqual(scan({...f,duration:46.5}),[]);
 assert.equal(scan({...f,duration:46.5,openEnd:false}).length,1);
});

test('a stale portrait, unrelated new object or speaker change cannot anchor a screen reaction',()=>{
 const f=playback();
 f.samples.slice(10).forEach(frame=>frame.faces=frame.faces.filter(t=>t.x<.3));
 assert.deepEqual(scan(f),[]);
 const g=playback();
 g.segments[0].text='New sneakers arrived.';
 assert.deepEqual(scan(g),[]);
 const h=playback();
 h.segments.forEach((s,i)=>s.speaker=i<3?'a':'b');
 assert.deepEqual(scan(h),[]);
});

test('both live story routes keep a supported solo response through selection and review',()=>{
 const {screenMoments}=require('../lib/live-context');
 const source={liveWindow:{},media:{width:1920,height:1080}};
 const f=playback();
 for(const fastLive of [false,true]){
  const o={fastLive,asr:true,storyMix:true,preset:'viral-streamer'};
  const picks=screenMoments(o,source,{},f);
  assert.equal(picks.length,1);
  const ranked=fastLive?require('../lib/selection-five').rank(picks,source,[],{live:true}):picks;
  const viewed=ranked.map(require('../lib/viewer-check').qualify).filter(Boolean);
  const out=require('../lib/reference-timing').shortlist(viewed,()=>false,{minimum:55});
  assert.equal(out.length,1);
  assert.equal(out[0].start,1.85);
  assert.equal(out[0].end,46.3);
  const shelf=require('../lib/live-review').candidates({...f,lines:f.segments,picks:out});
  assert.equal(shelf.filter(x=>x.screenReaction).length,1);
  for(const opts of [{asr:false},{storyMix:false},{humorOnly:true},{preset:'speaker'}]){
   assert.deepEqual(screenMoments({...o,...opts},source,{},f),[]);
  }
  for(const patch of [{liveWindow:null},{protected:true},{privacyReview:true},{private:true}]){
   assert.deepEqual(screenMoments(o,{...source,...patch},{},f),[]);
  }
  assert.deepEqual(screenMoments(o,source,{sensitive:true},f),[]);
 }
});

test('a late ending can close in the next fast window without reconsidering an old complete response',()=>{
 const {screenMoments,screenFrom,lookback}=require('../lib/live-context');
 const o={fastLive:true,asr:true,storyMix:true,preset:'viral-streamer'};
 const f=playback();
 assert.equal(lookback(o),75);
 assert.equal(lookback({...o,fastLive:false}),0);
 assert.equal(lookback({...o,humorOnly:true}),39);
 assert.deepEqual(screenMoments(o,{liveWindow:{}},{},{...f,duration:46,until:42}),[]);
 const source={liveWindow:{historySeconds:42}};
 const picks=screenMoments(o,source,{},{...f,from:42});
 assert.equal(picks.length,1);
 assert.equal(picks[0].peak,39.4);
 const hints=require('../lib/live-review').candidates({...f,lines:f.segments,picks,from:42,screenFrom:screenFrom(o,source,42)});
 assert.equal(hints.filter(p=>p.screenReaction).length,1);
 assert.deepEqual(screenMoments(o,{liveWindow:{historySeconds:50}},{},{...f,from:50}),[]);
});
