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
 const connect=(at,gaps=[])=>recovery.session({monitor:m,meta,base:m.capturedSeconds,opened:epoch+at,save,gaps});
 const record=(at,duration,lastSegmentAt=at+duration*1000,gaps=[])=>{
  const track=connect(at,gaps);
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
  {state:{monitors:[{id:'m',archiveChanged:'v1'}]},api:async()=>rows,update:(key,html)=>{fields[key]=html},$:get,stamp,esc,status:assert.fail});
 await run();
 assert.match(fields['#archiveMissedTitle'].textContent,/Tijdvakken controleren/);
 const html=fields['#archiveMissedRows'];
 assert.match(html,/Verbinding onderbroken · ca\. 20 s · beeldverlies onbekend/);
 assert.match(html,/Sprong in de brontijd · 10 s/);
 assert.match(html,/Geen liveanalyse · 5 s/);
});
