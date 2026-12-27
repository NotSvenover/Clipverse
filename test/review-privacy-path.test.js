'use strict';
const assert=require('node:assert/strict');
const test=require('node:test');
const fs=require('node:fs'),vm=require('node:vm');
const {create}=require('../lib/review-pass');
const {present,shelf}=require('../lib/live-review');
const {suggest}=require('../lib/review-context');
const still=require('../lib/review-still');

function cue(start,end,text){
 const words=text.split(' '),at=i=>i===words.length?end:start+(end-start)*i/words.length;
 return {text,start,end,language:'en',quality:.96,timing:'duration',
  words:words.map((text,i)=>({text,start:at(i),end:at(i+1)}))};
}

// The original card contains a short celebration. The proposed ending
// keeps the goal and comeback but jumps over a closed conversation.
function fixture(decode){
 const item={id:'review',sourceId:'src',capture:'event',start:12.5,end:18,peak:14.5};
 const source={id:'src',file:__filename,temporary:true,media:{duration:30,audio:true},
  liveWindow:{start:0,captureId:'event'},transcriptJobId:'scan',
  transcript:[cue(13.5,14.7,'An ordinary reaction.')]};
 const transcript=[
  cue(.1,1.3,'Nine laps left.'),cue(1.3,2.4,'The record is ten laps.'),
  cue(3,4,'The pilot packed a jacket.'),cue(4.5,5.6,'Did the pilot take it?'),cue(6.6,7.5,'The crew chose it.'),
  cue(11.9,12.8,'Two laps left.'),cue(13.5,14.7,'We did it!'),
  cue(15,16.3,'We broke the record.'),cue(16.6,17.4,'Wow!'),
  cue(18.9,20.2,"They don't believe it."),cue(20.3,21.5,'I believe it.'),cue(25,26,'Another subject.')
 ];
 const get=(id,kind)=>structuredClone(kind==='source'?source:item);
 const env={calls:0,images:0,time:0};
 const pass=create({get,save:(kind,row)=>Object.assign(item,structuredClone(row)),enqueue:async fn=>fn(),now:()=>env.time,
  decode:async()=>{env.calls++;return decode?decode(transcript):structuredClone(transcript)}});
 const poster=still.create({get,idle:()=>true,read:async()=>{env.images++;return Buffer.from('synthetic')}});
 return {pass,poster,item,source,transcript,env};
}

const privateCue=(start,end)=>cue(start,end,'The delivery code is double zero double zero.');
const noCopy=view=>assert.doesNotMatch(JSON.stringify(view),/ordinary reaction|pilot|delivery code|double zero|captions|transcript|review-privacy-path|private-marker/i);

async function proposal(x){
 const view=await x.pass.inspect(x.item.id);
 assert.equal(view.status,'suggested');
 assert.equal(view.segments.length,2);
 assert.ok(view.segments[0].end<4&&view.segments[1].start>9&&view.segments[1].end>21);
 return view;
}

test('A temporary suggestion exposes intervals and a fixed reason, without captions, a path or a poster',async()=>{
 const x=fixture();
 const view=await proposal(x);
 noCopy(view);
 assert.equal(view.posterAvailable,undefined);
 assert.ok(!still.eligible(view,x.source));
 const local=x.pass.accept(x.item.id,view.ticket);
 assert.ok(local.captions.length>0);
 assert.ok(!local.captions.some(c=>c.text.includes('pilot')));
 for(const p of view.segments)assert.deepEqual(Object.keys(p).sort(),['end','start']);
 assert.equal(x.env.images,0);
});

test('Neither the jump nor added time can hide a known sensitive span from the whole-event veto',async()=>{
 for(const t of [1,4,19,21.5]){
  const x=fixture();
  x.source.transcript.push(privateCue(t,t+.32));
  x.source.transcript.sort((a,b)=>a.start-b.start);
  assert.equal(suggest(x),null);
  const view=await x.pass.inspect(x.item.id);
  assert.equal(view.status,'unchanged');
  assert.equal(view.ticket,undefined);
  noCopy(view);
 }
 const edge=fixture();
 edge.source.transcript.push(cue(21.3,21.6,'The delivery code is'),cue(21.65,21.8,'double zero'),cue(21.91,22.1,'double zero.'));
 assert.equal((await edge.pass.inspect(edge.item.id)).status,'unchanged');
 const clean=fixture(),end=suggest(clean).end;
 clean.source.transcript.push(privateCue(end,end+1));
 await proposal(clean);
});

test('A cached inspection rechecks new source evidence outside the short original before returning another preview',async()=>{
 for(const t of [4,19]){
  const x=fixture();
  await proposal(x);
  x.source.transcript.push(privateCue(t,t+.5));
  x.source.transcript.sort((a,b)=>a.start-b.start);
  const current=await x.pass.inspect(x.item.id);
  assert.notEqual(current.status,'suggested');
  assert.equal(current.ticket,undefined);
  noCopy(current);
 }
});

test('A ticket cannot be accepted after the omitted passage becomes sensitive in the same transcript job',async()=>{
 const x=fixture();
 const view=await proposal(x);
 x.source.transcript.unshift(privateCue(4,5));
 assert.throws(()=>x.pass.accept(x.item.id,view.ticket));
});

test('A late explicit privacy decision on the source or a cue invalidates a held proposal',async()=>{
 for(const where of ['source','cue','word']){
  const x=fixture();
  const view=await proposal(x);
  const subject=where==='source'?x.source:where==='cue'?x.source.transcript[0]:x.source.transcript[0].words[0];
  subject.sensitive=true;
  assert.throws(()=>x.pass.accept(x.item.id,view.ticket),where);
 }
});

test('Source and speech privacy markers override a clean-looking quote and still image',async()=>{
 for(const where of ['source','cue','word'])for(const flag of ['sensitive','privacyReview']){
  const x=fixture();
  const subject=where==='source'?x.source:where==='cue'?x.source.transcript[0]:x.source.transcript[0].words[0];
  subject[flag]=flag==='sensitive'?true:{kind:'code',message:'private-marker'};
  const card=present(x.item,x.source);
  assert.equal(card.quote,'',where+' '+flag);
  assert.ok(card.sensitive||card.privacyReview);
  assert.equal(x.poster.available(card,x.source),false);
  assert.equal(await x.poster.poster(x.item.id,new AbortController().signal),undefined);
  assert.equal(x.env.images,0);
  const result=await x.pass.inspect(x.item.id);
  assert.equal(result.status,'privacy');
  assert.equal(x.env.calls,0);
  noCopy([card,result]);
 }
});

test('A privacy marker discovered by the second pass disables future posters and persists no words',async()=>{
 const x=fixture();
 const signal=new AbortController().signal;
 assert.ok(await x.poster.poster(x.item.id,signal));
 x.transcript[6].sensitive=true;
 const status=await x.pass.inspect(x.item.id);
 assert.equal(status.status,'privacy');
 assert.equal(x.item.sensitive,true);
 assert.equal(await x.poster.poster(x.item.id,signal),undefined);
 noCopy([status,x.item]);
 assert.equal(x.env.images,1);
});

test('Private word flags veto an alternative even inside an omitted passage or after the original end',()=>{
 for(const index of [3,10]){
  const x=fixture();
  x.transcript[index].words[0].privacyReview={kind:'code'};
  assert.equal(suggest(x),null);
 }
});

test('A source update while decoding cannot return a preview computed for the previous privacy state',async()=>{
 const entered=Promise.withResolvers(),release=Promise.withResolvers();
 const x=fixture(async lines=>{entered.resolve();await release.promise;return structuredClone(lines)});
 const pending=x.pass.inspect(x.item.id);
 await entered.promise;
 x.source.transcript.unshift(privateCue(4,5));
 release.resolve();
 await assert.rejects(pending,/gewijzigd/);
 await x.pass.drain();
 assert.equal((await x.pass.inspect(x.item.id)).status,'unchanged');
});

test('The shelf rechecks a proposed jump and keeps an original with a sanitized manual warning',async()=>{
 const x=fixture();
 const view=await proposal(x);
 const proposed=x.pass.accept(x.item.id,view.ticket);
 // An already archived source never performs a physical move in this fixture.
 x.source.temporary=false;
 const drafts=[];
 const store=shelf({db:{exec(){},prepare:()=>({run(){}})},save(){},
  get:(id,kind)=>structuredClone(kind==='source'?x.source:x.item),
  createDraft(source,start,end,review,peak,plan,warning){
   drafts.push({start,end,warning});
   return {id:'draft'};
  }});
 x.source.transcript.unshift(privateCue(4,5));
 assert.equal(store.choose(x.item.id,'keep',proposed).status,409);
 assert.equal(drafts.length,0);
 x.source.privacyReview={kind:'code',message:'private-marker'};
 const decision=store.choose(x.item.id,'keep');
 assert.equal(decision.draftId,'draft');
 assert.equal(drafts[0].warning.kind,'code');
 assert.deepEqual([drafts[0].start,drafts[0].end],[x.item.start,x.item.end]);
 noCopy([drafts,decision]);
});

test('Inspection failures never return decoder diagnostics or local filenames to the browser',async()=>{
 const x=fixture(async()=>{throw Error('private-marker /local/review-privacy-path.mp4')});
 await assert.rejects(x.pass.inspect(x.item.id),error=>{
  assert.ok(error.message);
  assert.doesNotMatch(error.message,/private-marker|review-privacy-path|\.mp4/i);
  return true;
 });
});

// Drive the real card controller without a browser, timers, storage or media.
// Playback and the inspect response are stand-ins. A poll uses updateReview.
function cardFixture(reply){
 const code=fs.readFileSync(require.resolve('../public/five'),'utf8');
 const context={window:{addEventListener(){}},document:{getElementById(){},addEventListener(){},hidden:true},
  AbortController,AbortSignal,state:{},post:async()=>reply,reviews:async()=>{},error:e=>{throw e}};
 const section=code.slice(code.indexOf('const el='),code.indexOf('function reviewCard('));
 vm.runInNewContext(section,context);
 const nodes=new Map();
 function element(){
  return {dataset:{},setAttribute(){},removeAttribute(){},hasAttribute(){return false},isConnected:true,
   classList:{toggle(){},remove(){}},querySelector:one,querySelectorAll:()=>[]};
 }
 function one(key){
  if(!nodes.has(key))nodes.set(key,element());
  return nodes.get(key);
 }
 const card=element(),video=Object.assign(element(),{parentElement:element(),paused:true,
  pause(){this.paused=true},load(){},async play(){this.paused=false}});
 const x=fixture();
 const item={...present(x.item,x.source),channel:'Synthetic',posterAvailable:true};
 context.reviewActions(card,item,element(),video,element(),element(),element());
 return {item,card,video,control:one('.reviewContext'),reason:one('.reviewReason'),
  cover:one('.reviewPlay'),poster:one('img'),version:one('.reviewVersion')};
}

test('A privacy update stops the original player and discards a late inspect reply without exposing a quote',async()=>{
 const gate=Promise.withResolvers();
 const ui=cardFixture(gate.promise);
 const original=ui.video.src;
 assert.equal(ui.cover.allowed,true);
 const request=ui.control.onclick();
 ui.video.paused=false;
 ui.card.updateReview({...ui.item,sensitive:true});
 gate.resolve(await proposal(fixture()));
 await request;
 assert.equal(ui.video.paused,true);
 assert.equal(ui.video.src,original);
 assert.equal(ui.control.hidden,true);
 assert.equal(ui.cover.allowed,false);
 assert.equal(ui.poster.hidden,true);
 noCopy(ui.reason.textContent);
 assert.match(ui.reason.textContent,/privé/);
 // A late clean poll must not undo the warning or interrupt deliberate review.
 await ui.cover.onclick();
 ui.card.updateReview({...ui.item});
 assert.equal(ui.video.paused,false);
 assert.equal(ui.control.hidden,true);
 assert.equal(ui.cover.allowed,false);
 noCopy(ui.reason.textContent);
});

test('Temporary playback cannot reuse the original poster, even after a shelf refresh',async()=>{
 const view=await proposal(fixture());
 const ui=cardFixture(view);
 await ui.control.onclick();
 assert.equal(ui.version.textContent,'Met afloop');
 assert.equal(ui.cover.allowed,false);
 ui.card.updateReview({...ui.item,reviewVersion:view.reviewVersion});
 assert.equal(ui.version.textContent,'Met afloop');
 assert.equal(ui.cover.allowed,false);
 assert.equal(ui.poster.hidden,true);
});

test('A refreshed selection invalidates a temporary edit and returns playback to the current source and clock',async()=>{
 const view=await proposal(fixture());
 for(const change of [{start:11},{end:18.8},{peak:13},{sourceId:'new-source'}]){
  const ui=cardFixture(view);
  await ui.control.onclick();
  ui.video.paused=false;
  const current={...ui.item,...change,posterAvailable:false,reviewVersion:view.reviewVersion};
  ui.card.updateReview(current);
  assert.equal(ui.video.paused,true);
  assert.equal(ui.cover.allowed,false);
  assert.equal(ui.version.textContent,'Origineel');
  assert.equal(ui.control.textContent,'Zoek de afloop');
  assert.equal(ui.video.src,'/api/sources/'+current.sourceId+'/video#t='+current.start+','+current.end);
 }
});

test('A shelf version is an opaque freshness marker and cannot authorize keeping the temporary cut',async()=>{
 const x=fixture();
 assert.equal(x.pass.version(x.item.id),undefined);
 const view=await proposal(x);
 assert.match(view.reviewVersion,/^[a-f0-9-]{36}$/i);
 assert.equal(x.pass.version(x.item.id),view.reviewVersion);
 assert.notEqual(view.reviewVersion,view.ticket);
 assert.throws(()=>x.pass.accept(x.item.id,view.reviewVersion));
 assert.equal((await x.pass.inspect(x.item.id)).reviewVersion,view.reviewVersion);
 x.pass.forget(x.item.id);
 assert.equal(x.pass.version(x.item.id),undefined);
});

test('A poll withdraws a visible or hidden extension on new evidence, expiry or replacement',async()=>{
 for(const change of ['gap','ending','expiry','another inspection'])for(const visible of [true,false]){
  const x=fixture(),view=await proposal(x);
  const ui=cardFixture(view);
  const refresh=()=>ui.card.updateReview({...ui.item,reviewVersion:x.pass.version(x.item.id)});
  await ui.control.onclick();
  refresh();
  assert.equal(ui.version.textContent,'Met afloop');
  if(!visible)await ui.control.onclick();
  ui.video.paused=false;
  if(change==='gap')x.source.transcript.unshift(privateCue(4,5));
  if(change==='ending')x.source.transcript.push(privateCue(19,20));
  if(change==='expiry')x.env.time+=16*60*1000;
  if(change==='another inspection'){
   x.pass.forget(x.item.id);
   assert.notEqual((await proposal(x)).reviewVersion,view.reviewVersion);
  }else assert.equal(x.pass.version(x.item.id),undefined);
  refresh();
  assert.equal(ui.version.textContent,'Origineel',change);
  assert.equal(ui.control.textContent,'Zoek de afloop',change);
  assert.equal(ui.video.src,'/api/sources/src/video#t=12.5,18');
  if(visible)assert.equal(ui.video.paused,true);
  assert.throws(()=>x.pass.accept(x.item.id,view.ticket));
 }
});
