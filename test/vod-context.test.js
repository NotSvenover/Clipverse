'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const offline=require('../lib/offline-selection');
const {complete}=require('../lib/vod-context');
const {tracker}=require('../lib/selection-trace');

function cue(start,end,text){
 const split=text.split(' '),step=(end-start)/split.length;
 return {start,end,text,timing:'duration',quality:.91,language:'en',
  words:split.map((text,i)=>({text,start:start+i*step,end:start+(i+1)*step}))};
}
function fixture(){
 const rows=[
  cue(190,191,'That was a long walk.'),
  cue(192,194,'Look what Morgan got me.'),
  cue(195,196.6,'She got me a new camera.'),
  cue(197,199,'It is the original camera!'),
  cue(199.2,200,'Oh my god!'),
  cue(203.2,204.2,'I never thought'),
  cue(204.3,206,'I would see that camera again.'),
  cue(206.2,208,'Next round, please.')
 ];
 const job={id:'test'},trace=tracker(job);
 const p=trace.propose({start:194.85,end:200.4,peak:197,score:86,storyArc:true,
  viewerEvidence:{context:rows[2].text,story:true},captions:rows.slice(2,5),
  narrative:{beats:[{start:195,end:196.6,role:'setup'},{start:197,end:199,role:'turn'},
    {start:199.2,end:200,role:'response'}],gaps:[],leadLimit:.5}});
 const source={id:'source',platform:'YouTube',media:{duration:630,audio:true}};
 const options={selection:'auto',storyMix:true,range:'story',preset:'viral-streamer',language:'en',asr:true};
 return {job,source,options,trace,p,rows};
}
const run=x=>complete([x.p],x.rows,x)[0];
test('joined source blocks restore a named antecedent and delayed response without filling the pause',()=>{
 for(const platform of ['YouTube','Twitch']){
  const x=fixture(),{job,p,source,rows}=x;
  source.platform=platform;
  const db=new Map(),save=(_,item)=>db.set(item.id,structuredClone(item));
  offline.stage(save,job,source,0,rows.slice(0,2),[],[]);
  offline.stage(save,job,source,150,rows.slice(2,5),[p],[]);
  offline.stage(save,job,source,300,rows.slice(5),[],[]);
  const combined=offline.collect(id=>db.get(id),job,source,300,150);
  const original=structuredClone(combined);
  const [cut]=complete(combined.picks,combined.rows,{...x,insets:combined.insets});
  assert.deepEqual(combined,original);
  assert.deepEqual([cut.start,cut.peak,cut.end],[191.85,197,206.2]);
  assert.deepEqual(cut.captions,rows.slice(1,-1));
  assert.equal(cut.captions[1],combined.picks[0].captions[0]);
  assert.equal(cut.viewerEvidence.context,rows[1].text);
  assert.deepEqual(cut.narrative.beats.map(b=>b.role),['lead','setup','turn','response','closing']);
  assert.deepEqual(cut.narrative.gaps,[{start:200,end:203.2,kind:'unknown'}]);
  assert.equal(cut.narrative.leadLimit,0);
  assert.equal(cut.segments,undefined);
  assert.equal(cut.score,p.score);
  assert.ok(cut.checkBeforeUse);
  assert.deepEqual(job.selectionTrace.events[0].revised,{start:191.85,end:206.2});
  assert.ok(!JSON.stringify(job.selectionTrace).includes('Morgan'));
  assert.equal(run({...x,p:cut}),cut);
 }
});
test('specific reading and name references justify the preceding line, not a generic shared word',()=>{
 for(const [prior,intro,middle,expected] of [
  ['Valencia.','How do you pronounce that?','That sounds really fancy.',true],
  ['Avery!','He is seeing the ocean for the first time.','Avery jumped into the water.',true],
  ['I brought a new camera.','What is that?','That camera is enormous!',true],
  ['I brought a new camera.','He is standing next to the window.','That camera is enormous!',false],
  ['Look at the camera.','My sister bought a red camera.','My camera is huge!',false],
  ['How to talk to kids.','What is that?','We should talk about hats.',false],
  ['That is a bike.','What is that?','My camera is huge!',false],
  ['Wow!','How do you pronounce that?','My camera is huge!',false]
 ]){
  const x=fixture();
  x.rows.splice(1,3,cue(192,193.5,prior),cue(195,196.6,intro),cue(197,199,middle));
  x.rows.length=5;x.p.captions=x.rows.slice(2);
  assert.equal(run(x).start<194,expected,prior);
 }
});
test('preserve the complete first timed cue when the old selection began inside it',()=>{
 const x=fixture();
 x.rows=x.rows.slice(2,5);
 x.p.start=196;
 const p=run(x);
 assert.equal(p.start,194.85);
 assert.deepEqual(p.captions,x.p.captions);
 assert.ok(p.vodContext.clipped);
 x.rows[0].words[0].estimated=true;
 assert.equal(run(x),x.p);
});
test('an immediate personal response can finish a reaction, but a generic cheer cannot',()=>{
 const x=fixture();
 x.rows=x.rows.slice(2,5);
 x.rows.push(cue(201,202,'Wow!'));
 assert.equal(run(x),x.p);
 x.rows.push(cue(202,204,"I can't believe you did that!"));
 assert.equal(run(x).end,204.4);
 x.rows.push(cue(204.5,205.4,'Just kidding.'));
 assert.equal(run(x),x.p);
});
test('a setup already used as an ending stays out of the next clip, including multi-part edits',()=>{
 const x=fixture();
 x.used=[{start:170,end:194,segments:[{start:170,end:172},{start:192,end:194}]}];
 const p=run(x);
 assert.equal(p.start,x.p.start);
 assert.equal(p.end,206.2);
 x.used=[{start:160,end:230,segments:[{start:160,end:180},{start:210,end:230}]}];
 assert.equal(run(x).start,191.85);
 x.used=[{start:190,end:191.85},{start:206.2,end:208}];
 assert.equal(run(x).end,206.2);
});
test('do not make two disjoint candidates compete for duplicate removal',()=>{
 const x=fixture();
 const earlier={...x.p,start:180,end:194.5,peak:193,captions:x.rows.slice(0,2)};
 const later={...x.p,start:203,end:212,peak:205,captions:x.rows.slice(5)};
 const proposals=[earlier,x.p,later];
 assert.equal(complete(proposals,x.rows,x)[1],x.p);
 // A pre-existing alternative around the same peak is still eligible.
 const variant={...x.p,start:194.8};
 assert.equal(complete([variant,x.p],x.rows,x)[1].start,191.85);
});
test('two extensions into the same empty interval cannot introduce an overlap',()=>{
 const x=fixture();
 x.rows[1]=cue(192,194,'I never thought Morgan got me that camera.');
 x.rows[0]=cue(190,191,'That camera is incredible!');
 x.rows.unshift(cue(188,189,'We found the missing bag.'));
 const earlier={...x.p,start:187.9,end:191.2,peak:190,captions:x.rows.slice(0,2)};
 for(const pair of [[earlier,x.p],[x.p,earlier]]){
  const [a,b]=complete(pair,x.rows,x).sort((a,b)=>a.start-b.start);
  assert.ok(a.end<=b.start);
  assert.ok(a.end===194.4||b.start===191.85);
 }
});
test('a concrete consequence can finish a run of compliments only within the same scene',()=>{
 const x=fixture();
 x.rows=x.rows.slice(2,5);
 x.rows.push(cue(200,201,"That's very nice."),cue(201,202,"That's beautiful."));
 assert.equal(run(x),x.p);
 x.rows.push(cue(202,204,"I'll hang this on the wall."));
 assert.equal(run(x).end,204.4);
 x.rows.at(-1).chapterStart=true;
 assert.equal(run(x),x.p);
});
test('no padding from a new topic, an incomplete response, a long gap, or duplicate speech',()=>{
 for(const line of ['Oh my god!','I never thought about the beach.','Next round, I love this camera!',
  'I never thought I would see that camera','I love this camera but...','I love this camera?','Oh wow!']){
  const x=fixture();
  x.rows=x.rows.slice(2,5).concat(cue(201,203,line));
  assert.equal(run(x),x.p,line);
 }
 const x=fixture();
 x.rows=x.rows.slice(2,5).concat(cue(207,209,'I never thought that camera would work.'));
 assert.equal(run(x),x.p);
});
test('corrections, locks, edited clips, interrupted clocks and manual selection remain unchanged',()=>{
 for(const change of [
  x=>x.p.manual=true,x=>x.p.locks={captions:true},x=>x.p.segments=[{start:195,end:200}],
  x=>x.p.captions[1].words[1].manual=true,x=>x.p.captions[1].sensitive=true,x=>x.p.id='saved',
  x=>x.rows[3]={...x.rows[3],text:'A different utterance.'},x=>x.rows[3].start=196,
  x=>x.rows.splice(2,0,x.rows[2]),x=>x.job.sensitive=true,x=>x.source.privacyReview=true,
  x=>x.source.liveWindow={final:true},x=>x.source.media.duration=210,x=>x.options.selection='top3',
  x=>x.options.language='nl',x=>x.options.humorOnly=true,x=>x.source.platform='Kick',
  x=>x.job.breaks=[{start:196,end:197,confirmed:true}],x=>x.insets=new Set([197]),x=>x.blocked=()=>true
 ]){
  const x=fixture();change(x);
  assert.equal(run(x),x.p,String(change));
 }
});
test('check both transcript readings, flags, word clocks and block boundaries independently per edge',()=>{
 for(const change of [
  x=>x.rows[1].manual=true,x=>x.rows[1].words[2].checkText=true,x=>x.rows[1].words[0].start=189,
  x=>x.rows[2].chapterStart=true,x=>x.rows[1].quality=.4,x=>x.rows[1].timing='estimated',
  x=>x.source.transcript=[cue(192,193,'My delivery code is 1122.')],
  x=>x.source.transcript=[{...cue(192,193,'Leave my changes.'),manual:true}],
  x=>x.source.breaks=[{start:193,end:194,confirmed:true}],x=>x.insets=new Set([193])
 ]){
  const x=fixture();change(x);
  const pick=run(x);
  assert.equal(pick.start,x.p.start,String(change));assert.equal(pick.end,206.2);
 }
 for(const change of [
  x=>x.rows[5].words[1].sensitive=true,x=>x.rows[5].chapterStart=true,x=>x.rows[6].blocked=true,
  x=>x.rows[6].language='nl',x=>x.rows[6].repetitionDetected=true,x=>x.p.narrative.nextTurn=200.4,
  x=>x.job.breaks=[{start:202,end:202.5,confirmed:true}],x=>x.insets=new Set([202])
 ]){
  const x=fixture();change(x);
  const pick=run(x);
  assert.equal(pick.end,x.p.end,String(change));assert.equal(pick.start,191.85);
 }
});
