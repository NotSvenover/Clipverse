'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {execFileSync}=require('node:child_process');
const {ffmpeg}=require('../lib/media');
const {inspect}=require('../lib/live-part-clock');
const retention=require('../lib/live-retention'),recovery=require('../lib/live-recovery');

function fixture(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'live-clock-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:3}));
 const run=(args,file)=>{
  execFileSync(ffmpeg,['-hide_banner','-nostdin','-v','error','-threads','1','-filter_threads','1',...args,file],
   {cwd:dir,windowsHide:true,timeout:15000});
  return path.join(dir,file);
 };
 // Independent fixture. Drop samples before encoding, with the original
 // timestamps. The first and last sample and the 10 s duration stay intact.
 const make=(mode='both',bf=0)=>run(['-f','lavfi','-i','testsrc2=size=128x72:duration=10:rate=8',
  '-f','lavfi','-i','sine=frequency=617:sample_rate=32000:duration=10',
  ...(mode==='audio'?[]:['-vf',"select='not(between(t,4,5.999))'"]),
  ...(mode==='video'?[]:['-af',"aselect='not(between(t,4,5.999))'"]),
  '-fps_mode','passthrough','-c:v','libx264','-preset','ultrafast','-threads','1','-bf',String(bf),
  '-g','16','-sc_threshold','0','-c:a','aac','-b:a','32k','-ac','1'],mode+bf+'.mp4');
 return {dir,run,make};
}

test('two matching track jumps are required, with presentation order and edit offsets respected',t=>{
 const {make,run}=fixture(t);
 for(const mode of ['video','audio'])assert.deepEqual(inspect(make(mode),10),{status:'checked',gaps:[]});
 const normal=make();
 const result={status:'checked',gaps:[{start:4,end:6}]};
 assert.deepEqual(inspect(normal,10),result);
 assert.deepEqual(inspect(normal,30),{status:'unknown',reason:'timing',gaps:[]});
 assert.deepEqual(inspect(make('both',2),10),result);
 const shifted=run(['-i',normal,'-c','copy','-output_ts_offset','0.25'],'shifted.mp4');
 assert.deepEqual(inspect(shifted,10.25),{status:'checked',gaps:[{start:4.25,end:6.25}]});
 const separate=run(['-i',normal,'-itsoffset','0.25','-i',normal,'-map','0:v','-map','1:a','-c','copy'],'separate.mp4');
 assert.deepEqual(inspect(separate,10.25),{status:'checked',gaps:[]});
 const multi=run(['-i',normal,'-map','0:v','-map','0:a','-map','0:a','-c','copy'],'multiple.mp4');
 assert.deepEqual(inspect(multi,10),{status:'unknown',reason:'tracks',gaps:[]});
 const fragmented=run(['-i',normal,'-c','copy','-movflags','frag_keyframe+empty_moov'],'frag.mp4');
 assert.deepEqual(inspect(fragmented,10),{status:'unknown',reason:'fragmented',gaps:[]});
});

test('a later internal jump keeps the earlier external offset exactly once',()=>{
 const opened=Date.UTC(2026,1,1),monitor={id:'fixture',url:'https://twitch.tv/fixture',captureId:'foo',
  capturedSeconds:130,analyzedSeconds:130};
 const entries=[];
 const track=recovery.session({monitor,opened,base:100,save:(_,r)=>entries.push(r),
  meta:{platform:'Twitch',broadcastId:'1111'},gaps:[{at:10,seconds:4}],
  sourceClock:{inside:[{start:114,end:116}]}});
 track(true);
 assert.equal(monitor.archiveClock.end,opened+34000);
 assert.deepEqual(entries[0].items.map(g=>[(g.start-opened)/1000,(g.end-opened)/1000]),[[10,14],[18,20]]);
});

test('missing, short, malformed or oversized indexes are unknown without altering source data',t=>{
 const {dir,make}=fixture(t),file=path.join(dir,'bad.mp4');
 const unknown=()=>{
  const result=inspect(file,10);
  assert.equal(result.status,'unknown');assert.ok(result.reason);assert.deepEqual(result.gaps,[]);
 };
 unknown();
 const data=fs.readFileSync(make());
 for(const end of [0,5,21,data.length-1]){
  fs.writeFileSync(file,data.subarray(0,end));
  unknown();assert.equal(fs.statSync(file).size,end);
 }
 for(const [box,offset,value] of [['stsz',12,0xffffffff],['stts',8,0xffffffff],['elst',8,3],['mdhd',16,0],['moov',-4,9]]){
  const copy=Buffer.from(data),at=copy.indexOf(box);
  assert.ok(at>4);copy.writeUInt32BE(value,at+offset);
  fs.writeFileSync(file,copy);unknown();assert.deepEqual(fs.readFileSync(file),copy);
 }
 const huge=Buffer.alloc(512*1024+1);
 huge.writeUInt32BE(huge.length);huge.write('moov',4);fs.writeFileSync(file,huge);
 assert.equal(inspect(file,10).reason,'limit');
});

test('a clock jump survives replay, scan retry and retained context reload without shifting the timeline',t=>{
 const {dir,make}=fixture(t),clean=make('video'),broken=make();
 const rows=Array.from({length:36},(_,i)=>{
  const name='part-'+String(i).padStart(6,'0')+'.mp4';
  fs.linkSync(i===16?broken:clean,path.join(dir,name));
  return [name,i*10,i*10+10];
 });
 const data=new Map(),save=(k,r)=>data.set(k+':'+r.id,structuredClone(r));
 const get=(id,k)=>data.get(k+':'+id);
 const all=k=>[...data].filter(([key])=>key.startsWith(k+':')).map(([,row])=>structuredClone(row));
 const load=()=>retention.create({DATA:dir,all,get,save});
 const live=load(),base=500,session=live.session(dir,base),opened=Date.UTC(2026,1,1);
 const meta={platform:'Twitch',broadcastId:'4411'};
 const monitor={id:'a',url:'https://twitch.tv/fixture',captureId:'capture',capturedSeconds:base};
 const track=recovery.session({monitor,meta,opened,save,base,gaps:session.gaps,sourceClock:session.sourceClock});
 session.sourceClock.observe(1400);
 const source={id:'one',liveWindow:{start:650,end:690}};
 save('source',source);
 session.append(rows.slice(0,20));session.pin(source,rows.slice(0,20));
 session.append(rows.slice(20));session.append(rows);session.close();
 assert.equal(session.sourceTime(360),360);
 assert.deepEqual(session.sourceClock.inside,[{start:664,end:666}]);
 Object.assign(monitor,{capturedSeconds:860,analyzedSeconds:860,analysisGaps:[{start:650,end:690}]});
 track(true);
 const list=()=>recovery.list(all).reverse().map(g=>[g.reason,(g.start-opened)/1000,(g.end-opened)/1000]);
 assert.deepEqual(list(),[['analysis',150,164],['connection',164,166],['analysis',166,190]]);
 monitor.analysisGaps=[];track(true);track(true);
 assert.deepEqual(list(),[['connection',164,166]]);
 assert.equal(monitor.archiveClock.end,opened+360000);
 assert.equal(monitor.archiveClock.sourceEndMs,361400);
 const saved=load(),before=saved.summary('one',10);
 assert.deepEqual(before,live.summary('one',10));
 assert.equal(before.status,'partial');assert.equal(before.after,4);
 assert.deepEqual(before.gaps,[{start:664,end:666}]);
 assert.equal(saved.summary('one',20).before,4);
 const mid=saved.summary('one',15);
 assert.equal(mid.before,0);assert.equal(mid.after,0);
});
