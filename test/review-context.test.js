'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {suggest}=require('../lib/review-context');
const {validated,durationOf,position,sourceAt}=require('../public/cut-order');

function cue(start,end,text,options={}){
 const words=text.split(' '),at=i=>i===words.length?end:start+(end-start)*i/words.length;
 return {text,start,end,language:'en',quality:.94,timing:'duration',
  words:words.map((text,i)=>({text,start:at(i),end:at(i+1)})),...options};
}
const script=[
 [.1,1.2,'Twelve laps left.'],[1.2,3.1,'The record is forty laps.'],
 [3.6,5.1,'The drummer brought a velvet jacket.'],[5.2,6.9,'Did the drummer choose it?'],
 [7.1,8.25,'The crew chose it.'],[8.6,10,'It came from a theater.'],
 [13,14.5,'Only three laps left.'],[14.7,16.1,'Can we finish the climb?'],
 [16.3,17.45,'We did it!'],[17.8,19,'Forty laps under the lights.'],
 [20,21.35,'We broke the record.'],[21.8,22.52,'Congratulations!'],[23,23.6,'Wow!'],
 [25,25.2,'Oh'],[26.4,26.7,'my'],[27,28.45,"gosh, they don't believe it."],
 [28.5,29.4,'Listen to me!'],[29.7,30.7,'I believe it.'],[32,33.4,'Where did we park?']
];
function event(){
 return {item:{sourceId:'r',peak:17.9,start:12.5,end:19.5,rank:39},
  source:{id:'r',media:{duration:38},transcript:[{start:15,end:18,text:'Old impression.',timing:'estimated'}]},
  transcript:script.map(row=>cue(...row)),breaks:[{start:34,end:38.2,confirmed:true}]};
}
function replace(input,i,text,options){
 const {start,end}=input.transcript[i];
 input.transcript[i]=cue(start,end,text,options);
 return input;
}
function dialogue(){
 const input=event();
 input.item={...input.item,start:5,end:10.1,peak:8.6};
 input.transcript=[cue(4,6,'Do you trust the compass?'),cue(6.5,8.5,"We don't trust the compass."),
  cue(9,11.5,'I trust the compass.'),cue(11.9,12.5,'Wow!'),cue(14,15.5,'The bus is here.')];
 return input;
}

test('reaches the delayed answer without discarding the action, the confirmation or a pause',()=>{
 const input=event(),original=structuredClone(input);
 const p=suggest(input);
 assert.equal(p.start,0);
 assert.equal(p.peak,input.item.peak);
 assert.equal(p.segments.length,2);
 assert.ok(p.segments[0].end>=3.1&&p.segments[0].end<=3.6);
 assert.ok(p.segments[1].start<=13&&p.segments[1].start>=10);
 assert.ok(p.end>30.7&&p.end<32);
 assert.deepEqual(validated(p.segments,p.start,p.end),p.segments);
 assert.equal(durationOf(p),p.duration);
 for(const t of [14.9,17.9,20.2,24.5,25.8,28.1,29,30.6]){
  const point=position(p.segments,t);
  assert.ok(point.inCut&&Math.abs(sourceAt(p.segments,point.elapsed)-t)<1e-8);
 }
 assert.equal(p.checkBeforeUse,true);
 assert.doesNotMatch(JSON.stringify(p),/drummer|record|believe|lights|Old impression/);
 assert.deepEqual(suggest(input),p);
 assert.deepEqual(input,original);
});

test('preserves the full middle when progress, stakes or silence would be removed',()=>{
 for(const sentence of ['If we slow down we lose the trophy.','Because the track is slippery.','We hit it!']){
  const p=suggest(replace(event(),3,sentence));
  assert.equal(p.segments.length,1);
 }
 const continuous=event();
 continuous.transcript.splice(2,4,cue(5,6,'The bell rings.'),cue(9,10,'The crowd watches.'));
 assert.equal(suggest(continuous).segments.length,1);
});

test('a different exchange keeps an immediate reaction and ends before the next conversation',()=>{
 const input=dialogue(),p=suggest(input);
 assert.ok(p.start<4&&p.end>12.5&&p.end<14);
 assert.equal(p.segments.length,1);
 assert.ok(p.checkBeforeUse);
 const modal=dialogue();
 replace(modal,0,'Can you solve the puzzle?');
 replace(modal,1,"I can't solve the puzzle.");
 replace(modal,2,'You can solve the puzzle.');
 assert.ok(suggest(modal));
});

test('a shared verb is insufficient with a new object, different modality, same speaker or unclosed sentence',()=>{
 for(const [i,s] of [[0,'Do you trust the map?'],[0,'Do you really distrust the compass?'],
   [0,'Can you trust the compass?'],[1,"We don't trust the map."],[2,'I trust the guide.'],
   [2,"I don't trust the compass."],[2,'We trust the compass.'],[2,'I trust the compass?'],
   [2,'I trust the compass'],[2,'I trust the compass...']]){
  assert.equal(suggest(replace(dialogue(),i,s)),null,s);
 }
 const self=dialogue();
 self.transcript[1].speaker=self.transcript[2].speaker='one';
 assert.equal(suggest(self),null);
});

test('a later disagreement needs a link to the achievement and cannot hide a new topic or a correction',()=>{
 const office=replace(event(),15,"gosh, they don't trust the architect.");
 replace(office,17,'I trust the architect.');
 assert.equal(suggest(office),null);
 const bridge=replace(event(),11,'The studio is closing.');
 bridge.transcript.splice(12,3);
 assert.equal(suggest(bridge),null);
 const retracted=dialogue();
 retracted.transcript[4]=cue(12.9,13.2,'Yes.');
 retracted.transcript.push(cue(13.45,14.4,'Just kidding!'));
 assert.equal(suggest(retracted),null);
 const hidden=replace(event(),15,'gosh, "they do not believe it."');
 assert.equal(suggest(hidden),null);
 const unresolved=event();
 unresolved.transcript[17].words[1].checkText=true;
 assert.equal(suggest(unresolved),null);
});

test('an abbreviated progress update needs independent, trusted support for the same target',()=>{
 const shorter=replace(event(),6,'Only three left.');
 assert.ok(suggest(shorter));
 shorter.transcript[1].words[1].checkText=true;
 assert.equal(suggest(shorter),null);
 const different=replace(event(),6,'Only three left.');
 replace(different,1,'We bought tickets for the concert.');
 assert.equal(suggest(different),null);
});

test('no weak links, truncated retorts, unrelated peaks, already completed suggestions or hypothetical achievements',()=>{
 for(const [i,s] of [[0,'Twelve tickets left.'],[0,'Two laps left.'],[6,'Three more songs.'],
  [8,'I thought we did it.'],[8,'We might do it!'],[10,'If we broke the record.'],[10,'Maybe we broke the record.'],
  [10,'It was fun.'],[11,'Next round.'],[12,'We talked about the bus.'],[15,'gosh, they believe it.'],
  [16,'Hey, the train is here!'],[17,'I believe it because...'],[18,'Actually, that was a joke.']]){
  assert.equal(suggest(replace(event(),i,s)),null,s);
 }
 const input=event();
 input.transcript.splice(17);
 assert.equal(suggest(input),null);
 for(const patch of [{start:4.5,peak:6.1},{end:31.2},{sensitive:true},{missing:true},{manual:true},{sourceId:'other'},
  {peak:NaN},{peak:19.5},{end:400},{start:-1},{privacyReview:{kind:'code'}},{segments:[{start:5,end:7}]}]){
  assert.equal(suggest({...event(),item:{...event().item,...patch}}),null,JSON.stringify(patch));
 }
});

test('only native and consistent word timing can support an anchor, including across split display cues',()=>{
 for(const i of [0,6,8,10,13,14,15,17]){
  for(const patch of [{quality:.69},{quality:undefined},{quality:NaN},{timing:'estimated'},{timing:'aligned'},
   {words:null},{words:[]},{words:[null]},{text:'Mismatched.'},{manual:true},{loopAdjusted:true},
   {repetitionDetected:true},{blocked:true},{sparse:true},{estimated:true},{checkText:true},{language:'nl'}]){
   const input=event();
   Object.assign(input.transcript[i],patch);
   assert.equal(suggest(input),null,i+' '+JSON.stringify(patch));
  }
  for(const patch of [{checkText:true},{estimated:true},{text:'changed'},{start:-10},{end:NaN}]){
   const input=event();
   Object.assign(input.transcript[i].words[0],patch);
   assert.equal(suggest(input),null,i+' '+JSON.stringify(patch));
  }
 }
 const input=event();
 input.transcript[7].words[0].checkText=true;
 const candidate=suggest(input);
 assert.ok(candidate.checkBeforeUse&&position(candidate.segments,15.2).inCut);
 assert.equal(input.transcript[7].words[0].checkText,true);
});

test('ambiguous clocks, duplicated recognition windows and sparse speech stay in review',()=>{
 for(const change of [
  rows=>rows.splice(8,0,structuredClone(rows[8])),
  rows=>rows.splice(9,1,cue(17.8,19,'We did it!')),
  rows=>rows.splice(8,1,cue(16.3,17.45,'We did it!'),cue(17.45,17.7,'Did it!')),
  rows=>rows.splice(7,1,cue(14.7,15.1,'Can we'),cue(15.1,16.1,'we finish the climb?')),
  rows=>rows.splice(7,1,cue(14.7,15.1,'We did it!'),cue(15.1,16.1,'Keep going!')),
  rows=>rows.splice(2,4,cue(3.6,12.7,'One.')),
  rows=>rows.splice(7,1,null),
  rows=>delete rows[7],
  rows=>delete rows[7].words[1],
  rows=>rows[8].chapterEnd=true,
  rows=>rows[13].chapterStart=true
 ]){
  const input=event();change(input.transcript);
  assert.equal(suggest(input),null,String(change));
 }
 for(const bad of [null,undefined,{},[],{...event(),source:null},{...event(),transcript:null},
  {...event(),breaks:[null]},{...event(),breaks:{}},{...event(),transcript:[]}])assert.equal(suggest(bad),null);
});

test('a break or a privacy flag vetoes the whole event even in omitted or overlapping speech',()=>{
 for(const start of [2,6,16,24,30.65]){
  const input=event();
  input.breaks.push({start,end:start+.5,confirmed:true});
  assert.equal(suggest(input),null);
 }
 const old=event();
 old.source.transcript=[{start:10,end:11.2,text:'The pickup code is zero zero'},
  {start:11.3,end:12.7,text:'zero zero.'}];
 assert.equal(suggest(old),null);
 const flagged=event();
 flagged.source.transcript[0].sensitive=true;
 assert.equal(suggest(flagged),null);
 const wrong=event();
 wrong.item.capture='a';
 wrong.source.liveWindow={captureId:'b'};
 assert.equal(suggest(wrong),null);
 const fresh=replace(event(),3,'The pickup code is zero zero');
 replace(fresh,4,'zero zero.');
 assert.equal(suggest(fresh),null);
 const quote=event();
 quote.item.quote='My passcode is zero zero zero zero.';
 assert.equal(suggest(quote),null);
 const separate=event();
 separate.transcript.push(cue(35,37,'My passcode is zero zero zero zero.'));
 assert.ok(suggest(separate));
});
