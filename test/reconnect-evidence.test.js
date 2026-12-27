'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const recovery=require('../lib/live-recovery');

const epoch=Date.UTC(2026,1,1);
function fixture(){
 const meta={platform:'Twitch',broadcastId:'987654',broadcastStarted:epoch};
 const m={id:'primary',url:'https://www.twitch.tv/fixture',platform:'Twitch',broadcastId:'Twitch:987654',
  meta,captureId:'capture',capturedSeconds:0,analyzedSeconds:0,options:{fastLive:true}};
 const db=new Map();
 const all=kind=>kind===recovery.kind?[...db.values()]:[];
 const save=(kind,r)=>{assert.equal(kind,recovery.kind);db.set(r.id,structuredClone(r))};
 const connect=(at,gaps=[],sourceClock)=>recovery.session({monitor:m,meta,base:m.capturedSeconds,opened:epoch+at,save,gaps,sourceClock});
 const record=(at,duration,lastSegmentAt=at+duration*1000,gaps=[],pts)=>{
  const clock={};
  const track=connect(at,gaps,clock);
  if(pts!==undefined)clock.observe(pts);
  delete m.lastSegmentAt;
  m.capturedSeconds+=duration;
  m.analyzedSeconds=m.capturedSeconds;
  m.lastSegmentAt=epoch+lastSegmentAt;
  track();track(true);
  return track;
 };
 const index=recovery.coverageIndex(all);
 return {m,all,db,connect,record,summary:()=>index([m])(m.id),list:()=>recovery.list(all)};
}

test('repeated failed playlists and eventual media journal a short reconnect exactly once',()=>{
 const f=fixture();
 f.record(0,40);
 for(const t of [41000,47500,56500]){
  const empty=f.connect(t);empty();empty(true);
  assert.deepEqual(f.list(),[],'an empty attempt cannot confirm a gap');
  assert.equal(f.m.archiveClock.end,epoch+40000);
 }
 const done=f.record(60000,40);
 done();done(true);
 assert.equal(f.db.size,1);
 const [row]=f.list();
 assert.equal(row.reason,'connection');
 assert.equal(row.evidence,undefined,'clock time alone cannot prove missing frames');
 assert.equal(row.start,epoch+40000);assert.equal(row.end,epoch+60000);
 assert.deepEqual(f.summary(),{count:1,seconds:20});
 assert.equal(f.m.analyzedSeconds,80);assert.equal(f.m.analysisGaps,undefined);
 f.record(140000,40);
 assert.deepEqual(f.summary(),{count:2,seconds:60});
 assert.deepEqual(f.list().map(g=>g.end-g.start),[40000,20000]);
});

test('a fast restart records only a corroborated jump between two closed captures',()=>{
 for(const backfill of [false,true]){
  const f=fixture();
  f.record(0,60.031982,70000,[],1400);
  const prior=structuredClone(f.m.archiveClock);
  assert.equal(prior.sourceEndMs,61432);
  // A header or an abandoned attempt alone must not advance the checkpoint.
  const abandoned={},fail=f.connect(75500,[],abandoned);
  abandoned.observe(78432);fail(true);
  assert.deepEqual(f.m.archiveClock,prior);assert.deepEqual(f.list(),[]);
  f.m.archiveClock=JSON.parse(JSON.stringify(prior));
  const clock={},done=f.connect(77000,[],clock);
  clock.observe(backfill?61432:81432);
  clock.observe(91432);
  f.m.capturedSeconds+=40;f.m.analyzedSeconds=f.m.capturedSeconds;
  f.m.lastSegmentAt=epoch+117000;
  done();done(true);
  assert.equal(f.m.archiveClock.sourceEndMs,backfill?101432:121432);
  if(backfill){
   assert.deepEqual(f.list(),[]);assert.equal(clock.shiftMs,undefined);
  }else{
   const [gap]=f.list();
   assert.equal(gap.start,prior.end);
   assert.equal(gap.end,epoch+77000+clock.shiftMs);
   assert.equal(gap.evidence,'source');assert.equal(gap.end-gap.start,20000);
   assert.deepEqual(f.summary(),{count:1,seconds:20,sourceSeconds:20});
   assert.equal(f.m.archiveClock.end,gap.end+40000);
  }
 }
});

test('source time includes earlier holes once and offsets the next analysis window',()=>{
 const f=fixture();
 f.record(0,50,70000,[{at:20,seconds:10}],1400);
 assert.equal(f.m.archiveClock.sourceEndMs,61400);
 const clock={},done=f.connect(77100,[],clock);
 clock.observe(81400);
 f.m.capturedSeconds=90;f.m.analyzedSeconds=50;
 done(true);
 assert.deepEqual(f.list().map(g=>[g.reason,g.start-epoch,g.end-epoch]),[
  ['analysis',80000,120000],['connection',60000,80000],['connection',20000,30000]]);
 f.m.analyzedSeconds=90;done(true);
 assert.deepEqual(f.summary(),{count:2,seconds:30,sourceSeconds:30});
 f.record(126000,20,147000,[],121400);
 assert.equal(f.list().length,2);
});

test('legacy clocks, stale IDs, timestamp resets and wrap do not invent a source jump',()=>{
 for(const alter of [
  f=>delete f.m.archiveClock.sourceEndMs,
  f=>delete f.m.archiveClock.lastSegmentAt,
  f=>{f.m.archiveClock.captureId='other'},
  f=>{f.m.archiveClock.channel='other'},
  f=>{f.m.archiveClock.streamId='1111'},
  f=>{f.m.capturedSeconds+=10},
  f=>{f.m.archiveClock.sourceEndMs=95443700}
 ]){
  const f=fixture();
  f.record(0,60,70000,[],1400);alter(f);
  f.record(77000,40,117000,[],81400);
  assert.ok(f.list().every(g=>g.evidence!=='source'));
 }
 for(const pts of [undefined,NaN,null,Infinity,-1,'81400',1400,60900,61500,62399,120000,95443718]){
  const f=fixture();
  f.record(0,60,70000,[],1400);
  f.record(77000,40,117000,[],pts);
  assert.deepEqual(f.list(),[],String(pts));
 }
 const wrap=fixture();
 wrap.record(0,60,70000,[],95400000);
 assert.equal(wrap.m.archiveClock.sourceEndMs,undefined);
 wrap.record(77000,40,117000,[],36282);
 assert.deepEqual(wrap.list(),[]);
 const slow=fixture();
 slow.record(0,60,70000,[],1400);
 slow.record(94000,40,134000,[],61400);
 assert.deepEqual(slow.summary(),{count:1,seconds:34});
 assert.equal(slow.list()[0].evidence,undefined);
});

test('one fast segment of grace covers normal rollovers and delayed final parts',()=>{
 for(const wait of [-5000,0,2000,5500,9999,10000,19816,29999,60000,10800001]){
  const f=fixture();f.record(0,40);
  f.record(40000+wait,40);
  assert.equal(f.list().length,wait>=10000&&wait<=10800000?1:0,'reconnect '+wait+' ms');
 }
 const delayed=fixture();
 delayed.record(0,40,57300); // The delayed segment arrived 2.7 s before the next recorder.
 delayed.record(60000,40,100000);
 assert.equal(delayed.summary(),undefined);
 assert.deepEqual(delayed.list(),[]);
 const recovered=fixture();
 recovered.record(0,40,42000);
 recovered.record(42600,40);
 assert.equal(recovered.db.size,0,'successful retry without a source jump');
});

test('source jumps, earlier untyped interruptions and scan backlog remain distinct',()=>{
 const f=fixture();
 f.record(0,40);
 const track=f.connect(60000,[{at:20,seconds:10}]);
 f.m.capturedSeconds=80;f.m.analyzedSeconds=50;
 track(true);
 const list=f.list();
 assert.deepEqual(list.map(g=>[g.reason,g.evidence??null,g.start-epoch,g.end-epoch]),[
  ['analysis',null,90000,110000],['connection','source',80000,90000],
  ['analysis',null,70000,80000],['connection',null,40000,60000]]);
 assert.deepEqual(f.summary(),{count:2,seconds:30,sourceSeconds:10});
 f.m.analyzedSeconds=80;track(true);
 assert.equal(f.list().length,2);
 const old=structuredClone(f.db.get(track.id));
 old.id='live-gap-11111111-1111-1111-1111-111111111111';
 for(const item of old.items)delete item.evidence;
 f.db.set(old.id,old);f.m.archiveChanged='replay';
 assert.equal(f.list().length,2);
 const source=f.list().find(g=>g.evidence==='source');
 assert.equal(recovery.locate(source.id,id=>f.db.get(id)).evidence,'source');
 assert.deepEqual(f.summary(),{count:2,seconds:30,sourceSeconds:10});
 f.db.delete(track.id);f.m.archiveChanged='legacy';
 assert.deepEqual(f.summary(),{count:2,seconds:30});
 assert.ok(f.list().every(g=>!g.evidence));
});

function fragment(file,from,to){
 const js=fs.readFileSync(require.resolve('../public/'+file),'utf8');
 const start=js.indexOf(from),end=js.indexOf(to,start);
 assert.ok(start>=0&&end>start);
 return js.slice(start,end);
}
test('only the matching HLS input header may set a clock and no signed diagnostics escape',()=>{
 const reader=vm.runInNewContext(fragment('../lib/ingest.js','function hlsDiagnostics','async function command')+'\nhlsDiagnostics');
 const url='https://invalid.local/part?a=SECRET',starts=[];
 const read=reader(url,value=>starts.push(value));
 const header="[info] Input #0, hls, from '"+url+"':\r\n";
 const duration='[info]   Duration: N/A, start: 81.432000, bitrate: N/A\r\n';
 read(duration+header.replace('SECRET','other')+duration);
 assert.deepEqual(starts,[]);
 for(const char of header+duration)read(char);
 read(header+duration.replace('81.432','99.000'));
 read('[error] '+url+' Server returned 503 Service Unavailable\r\n');
 assert.deepEqual(starts,[81432]);
 assert.equal(read.error,'HTTP Error 503');
 const metadata=reader(url,()=>assert.fail('untrusted metadata'));
 metadata(header+'[info]   Metadata:\r\n'+duration+header+duration);
});

test('both the live status and archive distinguish source time from unknown loss',async()=>{
 const scan=vm.runInNewContext(fragment('live-channels.js','function durationLabel','const field=')+'\nscanStatus');
 const message=gaps=>scan({status:'live',connectionGaps:gaps}).join(' ');
 assert.match(message({count:1,seconds:20}),/20 s.*Beeldverlies bij opnieuw verbinden onbekend/);
 assert.doesNotMatch(message({count:1,seconds:10,sourceSeconds:10}),/onbekend/);
 assert.match(message({count:2,seconds:30,sourceSeconds:10}),/brontijd van 10 s.*Beeldverlies/);
 const fields={'#archiveMissed':{},'#archiveMissedTitle':{}};
 const get=k=>fields[k],stamp=()=>'',esc=s=>s;
 const rows=[
  {id:'old',channel:'one',start:epoch,end:epoch+20000,reason:'connection'},
  {id:'src',channel:'two',start:epoch,end:epoch+10000,reason:'connection',evidence:'source'},
  {id:'scan',channel:'three',start:epoch,end:epoch+5000,reason:'analysis'}
 ];
 const run=vm.runInNewContext(fragment('batch.js',"let missedKey=","$('#archiveMissedRows').onclick")+'\nmissedHistory',
  {state:{monitors:[{id:'m',archiveChanged:'v1'}],jobs:[],sources:[]},lookupGap:'',
   api:async()=>rows,update:(key,html)=>{fields[key]=html},$:get,stamp,esc,status:assert.fail});
 await run();
 assert.match(fields['#archiveMissedTitle'].textContent,/Tijdvakken controleren/);
 assert.match(fields['#archiveMissedTitle'].textContent,/0 van 3 nagekeken/);
 const html=fields['#archiveMissedRows'];
 assert.match(html,/Verbinding onderbroken · ca\. 20 s · beeldverlies onbekend/);
 assert.match(html,/Sprong in de brontijd · 10 s/);
 assert.match(html,/Geen liveanalyse · 5 s/);
});
