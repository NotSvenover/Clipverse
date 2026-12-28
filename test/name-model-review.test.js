'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {sourceEvidence,needsEvidence,suggestions,apply}=require('../lib/name-review');
const {timedWords,captionsFor,auditionWindow}=require('../lib/short-captions');

const sourceId='test-source',clipId='test-clip',analysisJobId='test-job';
function row(start,text,flag){
 const words=text.split(' ').map((word,i)=>({text:word,start:start+.3*i,end:start+.3*i+.25,
  ...(i===flag?{checkText:true}:{})}));
 return {start,end:words.at(-1).end,text,words,speaker:'narrator',language:'en',timing:'aligned'};
}
function scenario(){
 const captions=[row(5.2,'Try the Solvane A.X.',3),row(6.4,'Earix came out.'),
  row(7.3,'An Earix appeared.'),row(9,'I am a driver, pal.'),
  row(11,'The Earux returned.',1),row(13,'Is that “Earux?”')];
 const doc={id:clipId,sourceId,analysisJobId,revision:2,segments:[{start:5,end:15}],captions};
 const source={id:sourceId,transcriptJobId:analysisJobId,
  transcript:[row(0,'Earlier a Solvane Arux appeared.'),...structuredClone(captions)]};
 const ctx={sourceId,clipId,analysisJobId,source};
 // The raw transcript and editor alignment never have to agree to the frame.
 source.transcript[2].words[0].end-=.03;
 const load=()=>({...ctx,modelEvidence:sourceEvidence(doc,source,()=>[])});
 return {doc,source,ctx,load};
}
function rename(cue,j,text){
 cue.words[j].text=text;
 cue.text=cue.words.map(w=>w.text).join(' ');
}
const own={name:'Solvane Arux',userProvided:true,sourceId};
test('a matching named neighbour and an independent model occurrence locate four specific review actions',()=>{
 const {doc,source,load}=scenario(),before=structuredClone({doc,source});
 assert.equal(needsEvidence(doc),true);
 const ctx=load(),items=suggestions(doc,ctx);
 assert.equal(JSON.stringify(ctx.modelEvidence).includes('Earlier'),false);
 assert.equal(JSON.stringify(ctx.modelEvidence).includes('driver'),false);
 assert.deepEqual(items.map(x=>[x.i,x.from,x.to,x.retime]),[
  [0,'A.X. Earix','Arux',true],[2,'Earix','Arux',false],[4,'Earux','Arux',false],[5,'“Earux?”','“Arux?”',false]]);
 assert.ok(items.every(item=>item.basis==='transcript'&&item.evidence.includes('Spraakherkenning')&&
  item.evidence.includes('Solvane Arux')));
 assert.equal(items[0].join,true);
 assert.equal(items[0].start,doc.captions[0].words.at(-1).start);
 assert.equal(items[0].end,doc.captions[1].words[0].end);
 assert.equal(auditionWindow(items[0],doc.segments).partial,false);
 assert.deepEqual({doc,source},before);
});
test('confirming the join preserves both cues, all other speech and the outer time limits',()=>{
 const {doc,source,load}=scenario(),before=structuredClone({doc,source}),ctx=load();
 const [item]=suggestions(doc,ctx);
 const merged=apply(doc,ctx,item);
 assert.deepEqual({doc,source},before);
 assert.equal(merged.length,doc.captions.length);
 assert.deepEqual(merged.map(c=>c.text).slice(0,2),['Try the Solvane Arux','came out.']);
 assert.equal(merged[0].start,doc.captions[0].start);
 assert.equal(merged[0].end,item.end);
 assert.equal(merged[1].start,item.end);
 assert.equal(merged[1].end,doc.captions[1].end);
 assert.deepEqual(merged[0].words.at(-1),{text:'Arux',start:item.start,end:item.end,estimated:true});
 assert.deepEqual(merged[0].words.slice(0,-1),doc.captions[0].words.slice(0,-1));
 assert.deepEqual(merged[1].words,doc.captions[1].words.slice(1));
 assert.deepEqual(merged.slice(2),doc.captions.slice(2));
 assert.ok(merged.every(timedWords));
 assert.ok(merged[0].manual&&merged[1].manual);
 const rendered=captionsFor({start:5,end:15,captions:merged,captionStyle:'claugh',captionFlow:'focus',
  emphasis:true,safeZone:'tiktok',layout:'blur',preset:'viral-streamer',wordsPerGroup:4});
 assert.ok(rendered.warnings.some(w=>w.includes('woordtijd')));
 assert.ok(rendered.preview.some(r=>r.text.includes('ARUX')));
 assert.ok(rendered.preview.every(r=>!r.text.match(/\\1c&H\w+&\}ARUX/)));
 assert.ok(rendered.preview.some(r=>r.text.match(/\\1c&H\w+&\}CAME/)));
});
test('each remaining spelling remains independent after reloading the source and accepting earlier corrections',()=>{
 const {doc,source,load}=scenario(),before=structuredClone({doc,source});
 for(let count=4;count;count--){
  const ctx=load(),list=suggestions(doc,ctx);
  assert.equal(list.length,count);
  const [item]=list;
  doc.captions=apply(doc,ctx,item);
  doc.revision++;
  assert.equal(apply(doc,ctx,item),null);
 }
 assert.deepEqual(suggestions(doc,load()),[]);
 assert.deepEqual(source,before.source);
 assert.deepEqual(doc.captions[3],before.doc.captions[3]);
 for(const index of [2,4,5]){
  const words=doc.captions[index].words;
  assert.ok(words.every(w=>!w.estimated&&!w.checkText));
  assert.deepEqual(words.map(w=>[w.start,w.end]),before.doc.captions[index].words.map(w=>[w.start,w.end]));
 }
});
test('a verified source glossary works independently and conflicting names block the whole match',()=>{
 const {doc,ctx,load}=scenario();
 assert.deepEqual(suggestions(doc,ctx),[]);
 assert.deepEqual(suggestions(doc,{...ctx,glossary:[{...own,sourceId:'different'}]}),[]);
 assert.deepEqual(suggestions(doc,{...ctx,glossary:[{...own,userProvided:false}]}),[]);
 assert.deepEqual(suggestions(doc,{...ctx,glossary:[{...own,sensitive:true}]}),[]);
 const ownTerms={...ctx,glossary:[own]};
 const list=suggestions(doc,ownTerms);
 assert.equal(list.length,4);
 assert.ok(list.every(v=>v.basis==='glossary'));
 assert.equal(apply(doc,ctx,list[0]),null);
 assert.deepEqual(suggestions(doc,{...load(),glossary:[{...own,name:'Solvane Arox'}]}),[]);
});
test('the local block reader must attest the same analysis and a different occurrence, even if names look similar',()=>{
 const {doc,source,ctx}=scenario();
 const rows=source.transcript.map(r=>({...r,transcriptOrigin:{jobId:analysisJobId}}));
 const external={id:sourceId};
 const block=sourceEvidence(doc,external,()=>rows);
 assert.equal(suggestions(doc,{...ctx,modelEvidence:block}).length,4);
 for(const change of [
  {sourceId:'wrong'},{analysisJobId:'other'},{clipId:'wrong'},{modelEvidence:{}},
  {modelEvidence:{...block,analysisJobId:'other'}},{modelEvidence:{...block,clipId:'copy'}},
  {modelEvidence:{...block,sourceId:'copy'}}]){
  assert.deepEqual(suggestions(doc,{...ctx,modelEvidence:block,...change}),[]);
 }
 rows[0].transcriptOrigin.jobId='different';
 assert.equal(sourceEvidence(doc,external,()=>rows),undefined);
 assert.equal(sourceEvidence(doc,{...source,transcriptJobId:'different'},()=>[]),undefined);
 assert.equal(sourceEvidence(doc,{...source,id:'other'},()=>[]),undefined);
 assert.equal(sourceEvidence(doc,{...source,transcript:source.transcript.slice(1)},()=>[]),undefined);
});
test('no spelling from an uncertain, ambiguous, manual or private reference',()=>{
 for(const patch of [
  ({source:s})=>s.transcript[0].words[3].checkText=true,
  ({source:s})=>s.transcript[0].words[2].estimated=true,
  ({source:s})=>s.transcript[0].words[2].sensitive=true,
  ({source:s})=>s.transcript[0].manual=true,
  ({source:s})=>s.transcript[0].privacyReview={kind:'flagged'},
  ({source:s})=>s.transcript[0].words[3].breakBefore=true,
  ({source:s})=>s.transcript[0]=row(0,'My password is Solvane Arux'),
  ({source:s})=>s.transcript.push(row(18,'Older Solvane Arox model.')),
  ({source:s})=>s.transcript[2].words[0].privacyReview={},
  ({source:s})=>s.sensitive=true,
  ({source:s})=>s.temporary=true,
  ({doc:d})=>d.captions[3].sensitive=true,
  ({doc:d})=>d.locks={captions:true},
  ({doc:d})=>d.privacyReview={},
  ({doc:d})=>d.trashedAt='then']){
  const s=scenario();patch(s);
  assert.equal(s.load().modelEvidence,undefined,String(patch));
 }
});
test('ordinary initials and similar words never suffice without a repeated, specific variant and named neighbour',()=>{
 for(const patch of [
  rows=>rename(rows[0],2,'distant'),
  rows=>rename(rows[0],3,'A.Z.'),
  rows=>rename(rows[0],3,'A.X.,'),
  rows=>rename(rows[1],0,'earix'),
  rows=>rename(rows[1],0,'Arux'),
  rows=>rename(rows[1],0,'Elsewhere'),
  rows=>rename(rows[1],0,'Earix,'),
  rows=>rename(rows[2],1,'Earux'),
  rows=>rename(rows[4],1,'Other'),
  rows=>rows[0].words[3].checkText=false,
  rows=>rows[1].speaker='new',
  rows=>rows[1].language='other',
  rows=>rows[1].words[0].breakBefore=true,
  rows=>rows[1].spokenRepeat=true,
  rows=>rows[1]=row(6.8,'Earix came out.'),
  rows=>rows[1]=row(6.4,'Earix'),
  rows=>rows[1]=row(6.4,'Earix.'),
  rows=>rows[0].words[3].emphasis=false,
  rows=>rows[0].words[2].checkText=true]){
  const {doc,ctx}=scenario();patch(doc.captions);
  assert.deepEqual(suggestions(doc,{...ctx,glossary:[own]}),[],String(patch));
 }
});
test('a stale action cannot cross speaker, break, cut, lock, time, privacy or manual controls',()=>{
 for(const patch of [
  d=>d.locks={captions:true},d=>d.revision++,
  d=>d.segments=[{start:5,end:6.4},{start:6.4,end:15}],
  d=>d.segments=[{start:6,end:15}],
  d=>d.captions[0].manual=true,
  d=>d.captions[0].blocked=true,
  d=>d.captions[0].words.at(-1).manual=true,
  d=>d.captions[0].words.at(-1).checkText=false,
  d=>d.captions[0].words.at(-1).breakBefore=true,
  d=>d.captions[0].gapAfter={from:1,to:2},
  d=>d.captions[1].gapAfter={from:1,to:2},
  d=>d.captions[1].loopAdjusted=true,
  d=>d.captions[1].repetitionDetected=true,
  d=>d.captions[1].words[0].estimated=true,
  d=>d.captions[1].words[0].end-=.01,
  d=>d.captions[1].words[0].sensitive=true,
  d=>d.captions[1].words[0].emphasis=true,
  d=>d.captions[1].speaker='other',
  d=>rename(d.captions[1],1,'different')]){
  const {doc,load}=scenario(),ctx=load(),[item]=suggestions(doc,ctx);
  patch(doc);
  assert.equal(apply(doc,ctx,item),null,String(patch));
 }
 const {doc,load}=scenario(),ctx=load(),[item]=suggestions(doc,ctx);
 for(const patch of [{join:false},{end:8},{to:'Alternative'},{j:0},{from:'fake'}])
  assert.equal(apply(doc,ctx,{...item,...patch}),null);
 ctx.modelEvidence.models[0].start+=.01;
 assert.equal(apply(doc,ctx,item),null);
});
test('a later occurrence can be reviewed first without rewriting the opening or another spelling',()=>{
 const {doc,load}=scenario(),ctx=load(),list=suggestions(doc,ctx);
 const captions=apply(doc,ctx,list[3]);
 assert.equal(captions[5].text,'Is that “Arux?”');
 assert.deepEqual(captions.slice(0,5),doc.captions.slice(0,5));
 assert.equal(suggestions({...doc,captions},ctx).length,3);
 doc.captions[4].manual=true;
 assert.equal(apply(doc,ctx,list[2]),null);
});
test('a different name with a single vowel change works without an added opening vowel',()=>{
 const {doc,source,load}=scenario();
 doc.captions=[row(5.2,'Meet the Nivana Z.L.',3),row(6.4,'Zorel returned.'),
  row(8,'The Zorel arrived.'),row(9,'The Zeral arrived.'),row(10,'The zorel arrived.')];
 source.transcript=[row(0,'The Nivana Zoral is compact.'),...structuredClone(doc.captions)];
 assert.deepEqual(suggestions(doc,load()).map(x=>[x.from,x.to]),[['Z.L. Zorel','Zoral'],['Zorel','Zoral']]);
});
test('cutting the corroborating occurrences makes a cached proposal unavailable',()=>{
 for(const change of [
  d=>d.segments=[{start:5,end:9},{start:10,end:15}],
  d=>d.segments=[{start:5,end:9}],
  d=>d.captions[2].manual=true,
  d=>d.captions[4].words[1].sensitive=true,
  d=>d.captions[5].repetitionDetected=true,
  d=>rename(d.captions[4],1,'Other')]){
  const {doc,load}=scenario(),ctx=load(),[first]=suggestions(doc,ctx);
  change(doc);
  assert.deepEqual(suggestions(doc,ctx),[],String(change));
  assert.equal(apply(doc,ctx,first),null);
 }
});
test('source and cue privacy flags also withhold a preexisting title-based correction',()=>{
 const {doc,ctx}=scenario();
 doc.captions=[row(6,'We saw a Nivanna')];
 ctx.source.creator='Nivana';
 doc.captions[0].words[3].checkText=true;
 assert.equal(suggestions(doc,ctx).length,1);
 for(const obj of [doc,doc.captions[0],doc.captions[0].words[0],ctx.source]){
  obj.privacyReview={kind:'flagged'};
  assert.deepEqual(suggestions(doc,ctx),[]);
  delete obj.privacyReview;
 }
});

const nameTiming=require('../lib/name-timing');
const path=require('node:path');
function withClock(){
 const {doc,source,ctx,load}=scenario();
 const times=[[5.22,5.48],[5.53,5.8],[5.82,6.31],[6.36,6.65],[6.7,6.96],[6.99,7.23]];
 const clock={i:0,at:doc.captions[0].start,revision:doc.revision,times};
 source.file=path.resolve('test-only.mp4');
 const context={...load(),savedClip:structuredClone(doc)};
 context.modelEvidence.clock=clock;
 return {doc,source,ctx,load,clock,context};
}
test('a verified joint measurement times both rows and preserves every other correction through a reload',()=>{
 const {doc,context,load,clock}=withClock(),before=structuredClone(doc);
 const [offer]=suggestions(doc,context);
 assert.ok(offer.join&&offer.clock&&!offer.retime);
 assert.equal(offer.start,6.36);
 assert.equal(offer.end,6.65);
 assert.equal(apply(doc,context,{...offer,clock:'[]'}),null);
 const captions=apply(doc,context,offer);
 assert.deepEqual(doc,before);
 assert.deepEqual(captions.slice(0,2).flatMap(c=>c.words.map(w=>[w.start,w.end])),clock.times);
 assert.deepEqual(captions[0].words.at(-1),{text:'Arux',start:6.36,end:6.65});
 assert.equal(captions[0].end,6.7);
 assert.equal(captions[1].start,6.7);
 assert.equal(captions[0].start,before.captions[0].start);
 assert.equal(captions[1].end,before.captions[1].end);
 assert.ok(captions.slice(0,2).every(c=>c.manual&&c.timing==='aligned'&&timedWords(c)));
 assert.deepEqual(captions.slice(2),before.captions.slice(2));
 const result=captionsFor({start:5,end:15,captions,captionStyle:'claugh',captionFlow:'focus',
  emphasis:true,safeZone:'tiktok',layout:'blur',preset:'viral-streamer',wordsPerGroup:4});
 assert.ok(result.preview.some(r=>r.text.match(/\\1c&H\w+&\}ARUX/)));
 doc.captions=structuredClone(captions);doc.revision++;
 assert.equal(apply(doc,context,offer),null);
 assert.equal(suggestions(doc,load()).length,3);
});
test('a stale clock or an invalid interval cannot be applied to an edited pair',()=>{
 for(const change of [
  x=>x.clock.revision++,x=>x.clock.at++,x=>x.clock.i++,x=>x.clock.times.pop(),
  x=>x.clock.times[2][1]=6.4,x=>x.clock.times[2]=null,x=>x.clock.times[2]=[5.9,5.5],
  x=>x.clock.times[0][0]=NaN,x=>x.clock.times[0][0]=5.19,x=>x.clock.times[5][1]=7.26,
  x=>x.clock.times[1][1]=Infinity,x=>x.doc.segments[0].start=5.1,
  x=>x.doc.captions[0].words[0].end-=.01,x=>x.doc.captions[1].translated=true,
  x=>x.context.savedClip.sensitive=true,x=>x.context.savedClip.analysisJobId='another'
 ]){
  const x=withClock(),[offer]=suggestions(x.doc,x.context);
  change(x);
  assert.equal(apply(x.doc,x.context,offer),null,String(change));
  assert.ok(!suggestions(x.doc,x.context).some(item=>item.clock),String(change));
 }
});
test('only bounded local audio with word-level support can supply a joint clock',async()=>{
 const {doc,source,load,clock}=withClock();
 const evidence=load().modelEvidence,signal=new AbortController().signal;
 let support=true,runs=0;
 const engine={
  media:{run:async args=>{
   runs++;
   assert.equal(args[args.indexOf('-i')+1],source.file);
   assert.ok(Number(args[args.indexOf('-t')+1])<=9.21);
   return {data:Buffer.alloc(64000*4)};
  },audioFeatures:()=>({samples:new Float32Array(16000*4)})},
  alignment:{
   align:async([cue],samples,from,stop,single,inspect)=>{
    assert.equal(stop,signal);
    assert.ok(single);
    assert.equal(cue.text,'Try the Solvane Arux came out.');
    inspect(cue,[],new Float32Array(),from);
   },
   locate:(cue,_,from,strict)=>{
    assert.ok(strict);
    if(support)return cue.text.split(' ').map((text,k)=>({text,start:clock.times[k][0],end:clock.times[k][1]}));
   }
  }
 };
 const measure=()=>nameTiming.measure(doc,source,evidence,signal,engine);
 assert.deepEqual(await measure(),clock);
 support=false;
 assert.equal(await measure(),undefined);
 source.file='https://invalid.example';
 assert.equal(await measure(),undefined);
 source.file=path.resolve('test-only.mp4');
 doc.locks={captions:true};
 assert.equal(await measure(),undefined);
 assert.equal(runs,2);
});
test('an optional speech check never queues behind a busy editor and releases after failures',async()=>{
 let idle=false,runs=0,release;
 const measure=nameTiming.create(()=>idle,async()=>{
  if(++runs===1)throw Error('offline model unavailable');
  if(runs===2)return new Promise(resolve=>{release=resolve});
  return 'ok';
 });
 const controller=new AbortController(),call=()=>measure({}, {}, {},controller.signal);
 assert.equal(await call(),undefined);
 assert.equal(runs,0);
 idle=true;
 assert.equal(await call(),undefined);
 const pending=call();
 assert.equal(await call(),undefined);
 assert.equal(runs,2);
 release('done');
 assert.equal(await pending,'done');
 assert.equal(await call(),'ok');
 controller.abort();
 assert.equal(await call(),undefined);
 assert.equal(runs,3);
});
