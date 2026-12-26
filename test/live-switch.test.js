'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {register}=require('../lib/live-five');
const {createBudget}=require('../lib/network-budget');
const retention=require('../lib/live-retention'),recovery=require('../lib/live-recovery');
const {segments,split}=require('../lib/archive-media');
const {classify,clock}=require('../lib/archive-match');
const {matchLocal}=require('../lib/remake-match');

// Different channel identities can resolve to the same broadcast. A second
// consumer must not restart the physical recorder or reset its source clock.
function shared(){
 const records=new Map(),monitors=new Map(),captures=[],answers=new Map(),identities=new Map();
 const network=createBudget();
 network.configure(()=>({channels:1,networkMbps:25,bufferMinutes:10}));
 const save=(kind,m)=>records.set(m.id,structuredClone(m));
 let send;
 const api=register({get(){},post:(route,handler)=>send=handler},{
  all:()=>[...records.values()].filter(r=>r.url),get:id=>structuredClone(records.get(id)),save,
  monitors,network,optionsFor:opts=>opts,limit:()=>1,stopping:()=>false,
  async inspect(url){
   const key=url.split('/').pop();
   const id=answers.has(key)?await answers.get(key):'41111';
   if(id instanceof Error)throw id;
   return {meta:{broadcastId:id,liveStatus:id?'live':'offline'},raw:{channel_id:identities.get(key)||'user-'+key,tbr:4000}};
  },
  launch(m,opening){
   const controller=new AbortController(),lease=network.startCapture(opening.raw);
   assert.ok(!lease.reason);
   monitors.set(m.id,controller);
   const row={...m,meta:opening.meta,status:'live',capturedSeconds:180,scans:3,processing:'Busy'};
   save('monitor',row);
   const entry={id:m.id,lease,signal:controller.signal};
   captures.push(entry);
   controller.signal.addEventListener('abort',()=>{
    lease.release();monitors.delete(m.id);records.delete(m.id);
   },{once:true});
  }
 });
 function post(body){
  let response;
  send({body},{json:x=>response=x,status:code=>assert.fail('Unexpected response '+code)});
  return response;
 }
 return {api,post,captures,answers,identities,network,records,monitors};
}

for(const order of [['origin','mirror','third'],['mirror','third','origin'],['origin','third','mirror']]){
 test('the last verified consumer releases the stream in order '+order.join(', '),async()=>{
  const {post,api,captures,network,monitors,records}=shared();
  const {run,until}=post({names:['origin'],minutes:25});
  await api.tick();
  const [recorder]=captures;
  post({run,add:true,names:['mirror','third']});
  await api.tick();
  assert.equal(captures.length,1);
  assert.equal(api.summary().channels.filter(s=>s.shared).length,2);
  for(const name of order.slice(0,2)){
   const result=post({run,remove:true,names:[name]});
   assert.equal(recorder.signal.aborted,false,'a consumer still needs the existing recorder');
   assert.equal(result.recording,1);assert.equal(result.until,until);
   assert.ok(result.channels.every(c=>c.monitorId===recorder.id&&c.state==='live'&&c.scans===3));
   recorder.lease.received(5000000,10);
   records.get(recorder.id).capturedSeconds+=10;
   await api.tick();
   assert.equal(captures.length,1);
  }
  assert.equal(records.get(recorder.id).capturedSeconds,200);
  assert.equal(network.snapshot().receivedBytes,10000000);
  post({run,remove:true,names:[order[2]]});
  assert.equal(recorder.signal.aborted,true);
  assert.equal(monitors.size,0);assert.equal(network.snapshot().captures,0);
 });
}

test('a late offline result releases a detached source and a new broadcast does not inherit it',async()=>{
 const {post,api,captures,network,answers}=shared();
 const {run}=post({names:['origin','mirror'],untilShutdown:true});
 await api.tick();
 post({run,remove:true,names:['origin']});
 assert.equal(network.snapshot().captures,1);
 answers.set('mirror',null);
 await api.tick();
 assert.equal(api.summary().channels[0].state,'offline');
 assert.equal(network.snapshot().captures,0);
 answers.set('mirror','42222');
 await api.tick();
 assert.equal(captures.length,2);
 assert.notEqual(captures[0].id,captures[1].id);
 assert.equal(api.summary().channels[0].monitorId,captures[1].id);
 api.stop();assert.equal(network.snapshot().captures,0);
});

test('a transient lookup failure does not evict an active shared stream or prevent its explicit removal',async()=>{
 const {post,api,captures,answers,network}=shared();
 const {run}=post({names:['origin','mirror'],minutes:30});
 await api.tick();
 answers.set('mirror',Object.assign(Error('offline transport'),{code:'CLIPVERSE_NETWORK'}));
 await api.tick();
 post({run,remove:true,names:['origin']});
 assert.equal(network.snapshot().captures,1);
 assert.equal(captures[0].signal.aborted,false);
 post({run,remove:true,names:['mirror']});
 assert.equal(network.snapshot().captures,0);
});

test('switching identity frees only the old broadcast, including when a second name loses access',async()=>{
 const {post,api,captures,answers,network}=shared();
 const {run}=post({names:['origin','mirror','third'],minutes:30});
 await api.tick();
 post({run,remove:true,names:['origin']});
 answers.set('mirror','97777');
 await api.tick();
 assert.equal(api.summary().channels[0].state,'waiting');
 assert.equal(api.summary().channels[1].monitorId,captures[0].id);
 assert.equal(captures[0].signal.aborted,false);
 answers.set('third',Object.assign(Error('no access'),{code:'CLIPVERSE_ACCESS'}));
 await api.tick();
 assert.equal(captures[0].signal.aborted,true);
 await api.tick();
 assert.equal(captures.length,2);
 assert.equal(api.summary().channels[0].monitorId,captures[1].id);
 assert.equal(api.summary().channels[1].state,'error');
 api.stop();
 assert.equal(network.snapshot().captures,0);
});

test('removing the final group consumer never cancels an independent recorder',async()=>{
 const {post,api,monitors,records,captures}=shared();
 const manual=new AbortController();
 monitors.set('manual',manual);
 records.set('manual',{id:'manual',platform:'Twitch',url:'https://www.twitch.tv/origin',
  status:'live',meta:{broadcastId:'41111'}});
 const {run}=post({names:['origin','mirror'],minutes:30});
 await api.tick();
 assert.equal(api.summary().channels[1].monitorId,'manual');
 post({run,remove:true,names:['origin','mirror']});
 assert.equal(manual.signal.aborted,false);
 assert.equal(captures.length,0);
});

test('a late probe cannot revive a removed consumer or shut down a rejoined one',async()=>{
 const {post,api,captures,answers}=shared();
 const {run}=post({names:['origin','mirror'],minutes:30});
 await api.tick();
 const slow=Promise.withResolvers();
 answers.set('mirror',slow.promise);
 const draining=api.tick();
 post({run,remove:true,names:['mirror']});
 answers.delete('mirror');
 post({run,add:true,names:['mirror']});
 slow.resolve(null);
 await draining;
 assert.equal(api.summary().channels[1].monitorId,captures[0].id);
 post({run,remove:true,names:['origin']});
 assert.equal(captures[0].signal.aborted,false);
 api.stop();assert.equal(captures[0].signal.aborted,true);
});

test('merging verified aliases retains the detached owner until its canonical name leaves',async()=>{
 const {post,api,captures,identities}=shared();
 const {run}=post({names:['origin','mirror','third'],minutes:30});
 await api.tick();
 post({run,remove:true,names:['origin']});
 identities.set('third','user-mirror');
 await api.tick();
 assert.deepEqual(api.summary().names,['mirror']);
 assert.equal(captures[0].signal.aborted,false);
 post({run,remove:true,names:['third']});
 assert.equal(captures[0].signal.aborted,true);
});

test('a detached recorder cannot follow an unrelated new broadcast during lookup backoff',async()=>{
 const {post,api,captures,records,answers,network}=shared();
 const {run}=post({names:['origin','mirror'],minutes:30});
 await api.tick();
 post({run,remove:true,names:['origin']});
 answers.set('mirror',Object.assign(Error('limited'),{code:'CLIPVERSE_RATE'}));
 await api.tick();
 assert.equal(network.snapshot().captures,1);
 records.get(captures[0].id).meta.broadcastId=null;
 await api.tick();
 assert.equal(network.snapshot().captures,1,'missing metadata is not a confirmed change');
 records.get(captures[0].id).meta.broadcastId='99999';
 await api.tick();
 assert.equal(api.summary().channels[0].state,'error');
 assert.equal(network.snapshot().captures,0);
});

test('a managed restart restores only the retained name, with the original expiry',async()=>{
 const {post,api,captures,records,network,monitors}=shared();
 const {run,until}=post({names:['origin','mirror'],minutes:30});
 await api.tick();
 post({run,remove:true,names:['origin']});
 const prior=records.get(captures[0].id),resume=require('../lib/monitor-resume');
 prior.startedAt=Date.now();
 assert.equal(resume.ticket(prior,'first-worker'),undefined);
 monitors.clear();captures[0].lease.release();
 api.startup(true);
 assert.equal(resume.restore(prior,null,'first-worker'),'interrupted');
 prior.status='interrupted';
 await api.tick();
 await api.tick();
 assert.equal(captures.length,2);
 const next=records.get(captures[1].id);
 assert.equal(next.url,'https://www.twitch.tv/mirror');
 assert.equal(next.groupRun,run);
 assert.equal(next.resumeUntil,until);
 assert.equal(next.watchlist,false);
 assert.equal(network.snapshot().captures,1);
 api.stop();assert.equal(network.snapshot().captures,0);
});

// Two sessions reuse part filenames and adjacent recorder seconds, but
// there is a real 40s interruption in broadcast time. Exercise both clocks.
test('a reconnect preserves shared context, leaves a gap and targets only the matching VOD',t=>{
 const DATA=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'clipverse-switch-'));
 t.after(()=>fs.rmSync(DATA,{recursive:true,force:true}));
 const stored=new Map(),sources=new Map(),journal=new Map();
 const load=()=>retention.create({DATA,all:()=>[...stored.values()].map(v=>structuredClone(v)),
  get:id=>sources.get(id),save:(kind,r)=>stored.set(r.id,structuredClone(r)),drop:(kind,id)=>stored.delete(id)});
 const links=()=>fs.readdirSync(path.join(DATA,'live-context')).length;
 let service=load();
 const origin=Date.UTC(2026,1,1);
 const monitor={id:'one',url:'https://www.twitch.tv/origin',capturedSeconds:0};
 const meta={platform:'Twitch',broadcastId:'41111',broadcastStarted:origin};
 function connect(name,offset,count){
  const dir=path.join(DATA,'tmp','rolling','hls-'+name),base=monitor.capturedSeconds;
  fs.mkdirSync(dir,{recursive:true});
  const rows=Array.from({length:count},(_,i)=>{
   const file='part-'+String(i).padStart(6,'0')+'.mp4';
   fs.writeFileSync(path.join(dir,file),'');
   return [file,10*i,10*i+10];
  });
  const timeline=service.session(dir,base),opened=origin+offset*1000;
  const record=recovery.session({monitor,meta,opened,base,save:(kind,r)=>journal.set(r.id,r)});
  function pin(id){
   const source={id,...meta,media:{duration:40},liveWindow:{
    monitorId:monitor.id,start:base+180,end:base+220,estimatedStartedAt:opened+180000}};
   sources.set(id,source);
   timeline.pin(source,rows.slice(0,22));
   assert.equal(service.summary(id,20).status,'pending');
  }
  function close(){
   timeline.append(rows.slice(22));
   timeline.append(rows); // replay of the final CSV must not duplicate links
   timeline.close();
   monitor.capturedSeconds=base+count*10;
   retention.coverage(monitor,base,monitor.capturedSeconds,true);
   record(true);
  }
  return {pin,close};
 }
 const low=connect('low',4000,24);
 low.pin('one');low.pin('two');low.close();
 assert.equal(links(),21);
 const high=connect('high',4280,40);
 high.pin('three');high.close();
 assert.equal(links(),55);
 service=load();
 assert.deepEqual(service.summary('one',20).gaps,[{start:240,end:350}]);
 assert.equal(service.summary('one',20).after,40);
 assert.deepEqual(service.summary('three',20),{status:'complete',before:170,after:170,target:150,gaps:[],canExtend:true});
 service.release('one');assert.equal(links(),55);
 service.release('two');assert.equal(links(),34);
 service.release('three');assert.equal(links(),0);
 assert.equal(monitor.capturedSeconds,640);
 const gaps=[...journal.values()].flatMap(recovery.rows);
 assert.equal(gaps.length,1);
 const [gap]=gaps;
 assert.equal(gap.reason,'connection');
 assert.deepEqual([gap.start-origin,gap.end-origin],[4240000,4280000]);
 const vod={id:'70001',login:'origin',streamId:'41111',date:new Date(origin).toISOString(),duration:4900};
 assert.deepEqual(recovery.rangeFor(gap,vod),{start:4210,end:4310,mark:null});
 assert.throws(()=>recovery.rangeFor(gap,{...vod,streamId:'97777'}),{archiveCode:'identity'});
 assert.throws(()=>recovery.rangeFor(gap,{...vod,date:new Date(origin+40000).toISOString()}),{archiveCode:'clock'});
 const radar={...vod,origin:4455,version:require('../lib/archive').version};
 const source={platform:'Twitch',radar,media:{duration:60}};
 const clip={sourceId:'three',start:0,end:30},live=sources.get('three');
 assert.equal(clock(clip,live,source).expected,5);
 assert.equal(clock(clip,live,{...source,radar:{...radar,streamId:'97777'}}),null);
});

test('an HLS init change, separate discontinuity and unavailable interval keep independent timelines',()=>{
 const parts=(start,count)=>Array.from({length:count},(_,i)=>'#EXTINF:10,\n'+(start+i)+'.m4s');
 const text=['#EXTM3U','#EXT-X-MAP:URI="low.mp4"',...parts(0,4),
  ...parts(4,4).map(row=>'#EXT-X-GAP\n'+row),'#EXT-X-MAP:URI="high.mp4"',...parts(8,2),
  '#EXT-X-DISCONTINUITY',...parts(10,2),'#EXT-X-MAP:URI="low.mp4"',...parts(12,2)].join('\n');
 const playlist=segments(text,'https://fixture.invalid/replay.m3u8');
 assert.deepEqual(playlist.breaks,[80,100,120]);
 assert.equal(playlist.gaps.length,4);
 const windows=split(playlist,[{start:10,end:130,mediaStart:0,mediaEnd:140}]);
 assert.deepEqual(windows.map(w=>[w.origin,w.end]),[[0,40],[80,100],[100,120],[120,140]]);
 for(const w of windows)assert.equal(new Set(w.items.map(item=>item.init)).size,1);
});

// Payload sizes observed on two aligned 160p fragments followed by two HD
// fragments. Simulate the handover even on machines without the private media.
const sizes=[313915,315216,9569387,9694379];
test('a quality jump blocks extra HD work, keeps the current stream and recovers after gaming',()=>{
 let now=0,gamingMode=false;
 const net=createBudget({now:()=>now});
 net.configure(()=>({channels:3,networkMbps:15,bufferMinutes:10,gamingMode}));
 const low={height:160,tbr:250},high={height:1080,tbr:7700};
 const lease=net.startCapture(low);
 for(const [index,bytes] of sizes.entries()){
  now+=10000;
  lease.received(bytes,10);
  assert.equal(!!net.waitReason(high),index>=2);
  assert.equal(net.chooseVariant([low,high]),index<2?high:low);
 }
 assert.equal(net.snapshot().reservedMbps,7.76);
 assert.equal(net.snapshot().receivedBytes,19892897);
 gamingMode=true;
 assert.ok(net.startCapture(low).reason);
 assert.equal(net.snapshot().captures,1);
 assert.equal(lease.recovery().hold,'gaming');
 gamingMode=false;
 assert.equal(lease.recovery().hold,null);
 assert.equal(net.waitReason(low),'');
 lease.release();
 assert.equal(net.snapshot().captures,0);
});

// Opt in to the local, precomputed regression set. These are two encodings
// of the same archive, never evidence of a separate live/VOD capture pair.
const fixture=process.env.CLIPVERSE_SWITCH_FIXTURE;
const optional={skip:fixture?false:'Requires the private local CLIPVERSE_SWITCH_FIXTURE'};
const json=file=>JSON.parse(fs.readFileSync(path.join(fixture,file),'utf8'));
function header(file,pos=0){
 const fd=fs.openSync(path.join(fixture,file),'r'),data=Buffer.alloc(1024);
 try{assert.equal(fs.readSync(fd,data,0,data.length,pos),data.length);return data}
 finally{fs.closeSync(fd)}
}
test('the private low and HD fragments share both decode clocks across the simulated handover',optional,()=>{
 // Only inspect headers of this fixed fMP4 fixture. Decode timestamps are
 // relative to the tracks and the rounded filenames are not VOD clock anchors.
 function verifyInit(buf,width,height){
  const video=buf.indexOf('avc1',700);
  assert.ok(video>0);
  assert.deepEqual([buf.readUInt16BE(video+28),buf.readUInt16BE(video+30)],[width,height]);
  const mdhd=[buf.indexOf('mdhd'),buf.lastIndexOf('mdhd')];
  assert.deepEqual(mdhd.map(i=>buf.readUInt32BE(i+16)),[48000,1000000]);
 }
 function clocks(buf){
  const ticks=[];
  for(let i=buf.indexOf('tfdt');i>=0;i=buf.indexOf('tfdt',i+4)){
   const track=buf.lastIndexOf('tfhd',i);
   assert.ok(track>0);
   assert.equal(buf.readUInt32BE(track+8),ticks.length+1);
   ticks.push(buf[i+4]?Number(buf.readBigUInt64BE(i+8)):buf.readUInt32BE(i+8));
  }
  assert.equal(ticks.length,2);
  return ticks;
 }
 verifyInit(header('chunks/160p.init'),284,160);
 verifyInit(header('a.mp4'),1920,1080);
 const info=json('source-digests.json'),files=info.a.files;
 assert.deepEqual(files.map(f=>f.second),[4080,4090,4100,4110]);
 let pos=info.init.size,previous;
 for(const [index,{second,size}] of files.entries()){
  const name='chunks/160p_'+second+'.ts',low=clocks(header(name)),hd=clocks(header('a.mp4',pos));
  assert.deepEqual(low,hd);
  if(previous){
   assert.ok(Math.abs((hd[0]-previous[0])/48000-10)<.022);
   assert.equal((hd[1]-previous[1])/1000000,10);
  }
  assert.equal(index<2?fs.statSync(path.join(fixture,name)).size:size,sizes[index]);
  pos+=size;previous=hd;
 }
 assert.equal(pos,fs.statSync(path.join(fixture,'a.mp4')).size);
});

for(const [file,scan,offset] of [['a','scan-0',480],['b','scan-3',20]]){
 test('the private 160p sample '+file+' finds its HD counterpart but lacks dialogue verification',optional,async()=>{
  const row=json(scan+'.samples.json'),hd=json(file+'.samples.json').row;
  const start=offset+5,end=start+30;
  // Existing features are 25 audio levels and four 8x6 image grids per second.
  const reference={duration:end-start,levels:row.levels.slice(start*25,end*25),
   frames:row.frames.slice(start*192,end*192),lines:[]};
  const spans=await matchLocal(reference,hd,new AbortController().signal);
  const result=classify(spans,{reference:{start:0,duration:reference.duration},expected:5});
  assert.equal(result.eligible,false);
  assert.equal(result.offset,null);
  assert.deepEqual(result.evidence.sort(),['image','sound']);
  assert.equal(spans.length,1);
  assert.equal(spans[0].choices.length,1);
  const choice=spans[0].choices[0];
  assert.ok(Math.abs(choice.start-5)<.1&&Math.abs(choice.end-35)<.1);
  // The other excerpt comes from the same programme. Isolated similar
  // sounds there must not count as a replacement for the whole interval.
  const other=json((file==='a'?'b':'a')+'.samples.json').row;
  const wrong=await matchLocal(reference,other,new AbortController().signal);
  const rejected=classify(wrong,{reference:{start:0,duration:reference.duration},expected:5});
  assert.equal(rejected.eligible,false);
  assert.ok(wrong.some(span=>!span.choices.length));
 });
}
