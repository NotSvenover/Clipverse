'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const service=require('../lib/queue-state');
const ui=require('../public/queue');
const {scheduler}=require('../lib/live-review');

function context(db){
 return {db,queue:[],monitors:new Map(),liveAudience:new Map(),radarState:{active:false,results:[]}};
}

test('revision covers local and external SQLite writes, monitor and Radar updates, file expiry and restart',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'cv-queue-'));
 const file=path.join(dir,'state.sqlite');
 const db=new DatabaseSync(file);
 db.exec('CREATE TABLE jobs (id TEXT PRIMARY KEY, name TEXT)');
 const other=new DatabaseSync(file);
 t.after(()=>{db.close();other.close();fs.rmSync(dir,{recursive:true,force:true});});
 const world=context(db);
 let now=1000;
 const read=()=>service.revision(world,now);
 let token=read();
 assert.equal(read(),token);
 function invalidates(action){
  action();
  const next=read();
  assert.notEqual(next,token);
  assert.equal(read(),next);
  token=next;
 }
 invalidates(()=>db.exec("INSERT INTO jobs VALUES ('a','first')"));
 invalidates(()=>db.exec("INSERT OR REPLACE INTO jobs VALUES ('a','new')"));
 invalidates(()=>other.exec("UPDATE jobs SET name='external'"));
 invalidates(()=>world.monitors.set('a',{}));
 invalidates(()=>world.liveAudience.set('a',{captureId:'sample',eventsAt:999}));
 invalidates(()=>world.liveAudience.get('a').eventsAt++);
 invalidates(()=>world.radarState.results.push({id:'another'}));
 invalidates(()=>world.queue.push({id:'a',queuedAt:'time'}));
 invalidates(()=>world.queue.shift());
 invalidates(()=>now+=10000);
 invalidates(()=>now-=1000);
 invalidates(()=>world.db=other);
});

test('legacy callers get a full response and diagnostics never echo input outside an ID',t=>{
 const db=new DatabaseSync(':memory:');
 t.after(()=>db.close());
 const world=context(db);
 const headers={},req={get:key=>headers[key]},res={set:(key,value)=>headers.out[key]=value};
 headers.out={};
 headers['X-CV-Request-Id']='http://credential.invalid/secret';
 assert.equal(service.conditional(req,res,world),false);
 assert.equal(headers.out['Cache-Control'],'no-store');
 assert.equal(headers.out['X-CV-Request-Id'],undefined);
 assert.ok(headers.out['X-CV-State']);
 assert.equal(service.conditional(req,res,world),false);
 headers['X-CV-State']=headers.out['X-CV-State'];
 headers['X-CV-Request-Id']=crypto.randomUUID();
 assert.equal(service.conditional(req,res,world),true);
 assert.equal(headers.out['X-CV-Request-Id'],headers['X-CV-Request-Id']);
 world.queue.push({id:'one'});
 assert.equal(service.conditional(req,res,world),false);
});

test('positions come from the real scheduler and skip paused jobs, while preserving order and checkpoints',()=>{
 const next=scheduler(),queue=[{id:'a',queuedAt:'10'},{id:'p'},{id:'b',kind:'export'},{id:'c'}];
 const jobs=queue.map(q=>({id:q.id,type:q.kind||'analyze',status:'running',checkpoint:{offset:6,best:['private']}}));
 jobs.push({id:'live',type:'live',status:'failed',sourceId:'removed'});
 const order=new Map([['p',{paused:true}]]),work=new Map();
 service.annotate(jobs,queue,order,next.preview(queue,order,work),()=>false);
 assert.equal(jobs.find(j=>j.queuePosition===1).id,next(queue,order,work).id);
 assert.equal(jobs[0].queuedAt,'10');
 assert.deepEqual(jobs[0].checkpoint,{offset:6});
 assert.equal(jobs[1].pauseRequested,true);
 assert.equal(jobs[1].queuePosition,undefined);
 assert.equal(jobs[4].retryAvailable,false);
 assert.equal(ui.bucket(jobs[1]),'paused');
 assert.equal(ui.bucket({...jobs[1],waitingForWorker:false}),'running');
 assert.deepEqual(ui.group(jobs,'output').waiting.map(j=>j.id),['b']);
 assert.deepEqual(ui.group(jobs,'analysis').failed.map(j=>j.id),['live']);
});

function fixture(read){
 let now=1000;
 const snapshots=[],notices=[],errors=[],ticks=[],alarms=new Map();
 const sync=ui.synchronizer({read,apply:v=>snapshots.push(v),notice:s=>notices.push(s),tick:(v,d)=>ticks.push([v,d]),
  hidden:()=>false,busy:()=>true,report:e=>errors.push(e),clock:()=>now,
  later:(fn,delay)=>{alarms.set(fn,delay);return fn;},clear:id=>alarms.delete(id)});
 const forward=n=>{now+=n};
 return {sync,snapshots,notices,ticks,errors,alarms,forward};
}

test('failed reads keep the last good age and recover automatically with a full snapshot',async()=>{
 const tokens=[];
 const first={jobs:[{id:'a'}]},last={jobs:[{id:'a'},{id:'b'}]};
 const values=[{body:first,revision:'one'},{body:{unchanged:true},revision:'one'},Error('Failed to fetch'),{body:last,revision:'two'}];
 const f=fixture(async token=>{
  tokens.push(token);
  const value=values.shift();
  if(value instanceof Error)throw value;
  return value;
 });
 await f.sync.background();f.forward(2000);
 await f.sync.background();f.forward(2000);
 await f.sync.background();
 assert.deepEqual(f.snapshots,[first]);
 assert.deepEqual(f.ticks,[[{unchanged:true},2000]]);
 assert.equal(f.notices.at(-1).lastGood,3000);
 assert.equal(f.errors[0].stateRead,true);
 assert.equal(f.alarms.size,1);
 f.forward(2000);await [...f.alarms.keys()][0]();
 assert.deepEqual(f.snapshots,[first,last]);
 assert.deepEqual(f.notices.at(-1),{lastGood:7000});
 assert.deepEqual(tokens,[null,'one','one',null]);
});

test('a slow read, ten overlapping polls and three post-write invalidations result in just two serial reads',async()=>{
 const calls=[],release=[];
 let concurrent=0,peak=0;
 const f=fixture(token=>new Promise(resolve=>{
  calls.push(token);peak=Math.max(peak,++concurrent);
  release.push(body=>{concurrent--;resolve({body,revision:'version'})});
 }));
 const poll=f.sync.background();
 const joins=Array.from({length:10},f.sync.background);
 const retries=[f.sync.retry(),f.sync.retry()];
 const writes=[f.sync.refresh(),f.sync.refresh(),f.sync.refresh()];
 assert.equal(calls.length,1);
 release.shift()('before');
 await Promise.all([poll,...joins,...retries]);
 assert.equal(calls.length,2);
 assert.equal(f.alarms.size,0);
 release.shift()('after');
 await Promise.all(writes);
 assert.equal(peak,1);
 assert.deepEqual(calls,[null,null]);
 assert.deepEqual(f.snapshots,['before','after']);
 assert.equal(f.alarms.size,1);
});

test('authorization failure stops automatic replay until a manual read, retry delay remains bounded',async()=>{
 const failure=Object.assign(Error('forbidden'),{request:{status:403}});
 let count=0;
 const f=fixture(async()=>{if(!count++)throw failure;return {body:'recovered'};});
 await f.sync.background();
 assert.equal(f.notices[0].lastGood,null);
 assert.equal(f.alarms.size,0);
 await f.sync.retry();
 assert.equal(f.alarms.size,1);
 assert.deepEqual(f.snapshots,['recovered']);
 assert.equal(ui.delay(1,401),null);
 assert.equal(ui.delay(1,429,false,false,()=>.5),2000);
 assert.equal(ui.delay(2,503,false,false,()=>.5),4000);
 assert.ok(ui.delay(30,502,false,false,()=>.99)<=34500);
 assert.ok(ui.delay(1,502,false,false,()=>0)<ui.delay(1,502,false,false,()=>1));
 assert.equal(ui.delay(0,200,true,false),2000);
 assert.equal(ui.delay(0,200,false,false),8000);
 assert.equal(ui.delay(0,200,true,true),15000);
});

test('a failed write reports only redacted metadata and is never retried',async()=>{
 let count=0;
 const options={method:'POST',headers:{'Content-Type':'application/json'},body:'private text'};
 const send=async(url,o)=>{
  count++;
  assert.equal(o.body,options.body);
  assert.equal(o.headers['Content-Type'],'application/json');
  assert.match(o.headers['X-CV-Request-Id'],/^[0-9a-f-]{36}$/);
  throw TypeError('Failed to fetch');
 };
 await assert.rejects(ui.request('/api/jobs/secret-id/retry?url=private',options,{},send),problem=>{
  assert.match(problem.message,/Geen bevestiging/);
  const text=ui.diagnostic(problem.request);
  assert.match(text,/POST \/api\/jobs\/:id\/retry/);
  assert.doesNotMatch(text,/private|secret-id|url=/);
  return true;
 });
 assert.equal(count,1);
});

test('reject malformed snapshots, unauthenticated responses, transport timeouts and unrecognized revision tokens',async()=>{
 const get=(body,status=200,token='one')=>async()=>new Response(JSON.stringify(body),{status,headers:{'X-CV-State':token}});
 const read=send=>ui.request('/api/state',{headers:{'X-CV-State':'one'}},{},send);
 for(const send of [get({}),get({jobs:[],clips:[]}),get({unchanged:true},200,'two'),get({},401)]){
  await assert.rejects(read(send),/Wachtrij tijdelijk niet bereikbaar/);
 }
 await assert.rejects(read(async()=>{throw new DOMException('timeout','TimeoutError')}),e=>e.request.failure==='Time-out');
 assert.deepEqual(await read(get({unchanged:true})),{unchanged:true});
});

const now=Date.parse('2026-01-02T03:04:05.000Z');
const at=seconds=>new Date(now-seconds*1000).toISOString();
const job={type:'analyze',id:'a',name:'Film',status:'running',created:at(300),started:at(190),updated:at(45),stage:'Transcriptie',
 events:[{time:at(185),stage:'Beeld en audio'},{time:at(90),stage:'Transcriptie'},{time:at(45),stage:'Transcriptie'}],
 analysisPercent:33,analysisEtaSeconds:180,checkpoint:{blocks:3,workMs:90120},clipIds:[]};
const contextUI={
 time:n=>Math.floor(n)+'s',when:n=>n,esc:s=>String(s??'').replaceAll('<','&lt;').replaceAll('"','&quot;'),
 clips:new Map([['one',{id:'one',revision:3,export:{revision:3,artifact:'final-file'}}],['two',{id:'two'}]]),
 sources:new Map([['src',{id:'src',name:'My clip'}]]),
 exported:c=>Boolean(c.export)&&!c.exportMissing&&c.export.revision===c.revision
};
const card=options=>ui.card({...job,...options},contextUI,now);

test('analysis and render estimates need completed work and disappear while waiting or stale',()=>{
 assert.match(card({}),/180s voor analyse/);
 assert.doesNotMatch(card({checkpoint:null}),/schatting/);
 assert.doesNotMatch(card({checkpoint:{blocks:3,workMs:0}}),/schatting/);
 assert.doesNotMatch(card({analysisPercent:100}),/schatting/);
 assert.doesNotMatch(card({waitingForWorker:true}),/schatting/);
 assert.doesNotMatch(card({status:'done'}),/schatting/);
 const render={stage:'Video-editor',highlights:3,renderStarted:now-120000,renderEtaSeconds:240};
 assert.doesNotMatch(card(render),/schatting/);
 assert.match(card({...render,clipIds:['one']}),/240s voor renderen/);
 assert.doesNotMatch(card({updated:at(420)}),/schatting/);
 assert.match(card({updated:at(420)}),/420s geen nieuwe voortgang/);
});

test('stage timing follows contiguous events, queue age uses the current block and a wait is not a stall',()=>{
 assert.deepEqual(ui.timing(job,now),{elapsed:190,stage:90,last:45,waiting:null,quiet:false});
 const waiting={waitingForWorker:true,queuePosition:3,queuedAt:at(48),updated:at(360)};
 assert.match(card(waiting),/48s in de wacht/);
 assert.match(card(waiting),/Plek 3/);
 assert.doesNotMatch(card(waiting),/geen nieuwe voortgang|in deze stap/);
 assert.match(card({...waiting,pauseRequested:true}),/Gepauzeerd/);
 assert.match(card({pauseRequested:true}),/Pauze na dit blok/);
 assert.doesNotMatch(card({events:[],updated:null,created:null,started:null}),/NaN|undefined/);
});

test('separate windows sharing a source label keep distinct capture ranges without claiming a stopped recorder',()=>{
 const live={type:'live',status:'done',name:'Example • 20:16'};
 const a=card({...live,window:{start:0,end:38}});
 const b=card({...live,window:{start:38,end:76}});
 assert.match(a,/0s – 38s/);
 assert.match(b,/38s – 76s/);
 assert.match(a,/Geen nieuwe clip in dit tijdvak/);
 assert.doesNotMatch(a,/gepauzeerd|gestopt|opname beëindigd/i);
 assert.doesNotMatch(card({...live,status:'failed',retryAvailable:false}),/data-retry/);
});

test('actions point to the exact batch or current MP4, and missing clips never expose a dead play action',()=>{
 const output={type:'export',status:'done',clipIds:['one'],sourceId:'src',output:{revision:3,artifact:'final-file'}};
 assert.match(card(output),/data-artifact="final-file" data-revision="3"/);
 for(const [prior,label] of [[undefined,'Versie onbekend'],[{revision:2,artifact:'first-file'},'Eerdere versie'],[{revision:3,artifact:'other'},'vervangen']]){
  const row=card({...output,id:'past',output:prior});
  assert.ok(row.includes(label));
  assert.match(row,/Huidige versie bekijken/);
  assert.doesNotMatch(row,/MP4 beschikbaar|data-reveal|>Afspelen</);
  assert.equal(row.includes('data-past-export="past"'),prior?.revision===2);
 }
 assert.match(card(output),/data-play-delivery="one"/);
 assert.match(card(output),/data-reveal="one"/);
 assert.match(card(output),/data-edit="one"/);
 assert.match(card({...output,status:'failed'}),/data-export="one"/);
 assert.doesNotMatch(card({...output,status:'failed'}),/data-retry/);
 assert.doesNotMatch(card({...output,clipIds:['removed']}),/data-play-delivery/);
 const batch=card({status:'done',clipIds:['one','two'],roundId:'r'});
 assert.match(batch,/data-queue-round="r"/);
 assert.match(batch,/data-queue-clips="a"/);
 assert.match(card({status:'failed'}),/Opnieuw proberen/);
 assert.match(card({status:'failed',checkpoint:{offset:26}}),/Hervatten vanaf laatste blok/);
});

test('a missing recording can be recovered without losing access to its surviving MP4',()=>{
 const item={...contextUI.clips.get('one'),sourceId:'lost'};
 const source={id:'lost',missing:true,sha256:'1'.repeat(64)};
 const context={...contextUI,clips:new Map([['one',item]]),sources:new Map([...contextUI.sources,['lost',source]])};
 const row=options=>ui.card({...job,status:'done',clipIds:['one'],...options},context,now);
 const ready=row({type:'export',output:{revision:3,artifact:'final-file'}});
 assert.match(ready,/data-replace="lost">Bron koppelen/);
 assert.match(ready,/data-play-delivery="one" data-artifact="final-file"/);
 assert.match(ready,/data-reveal="one"/);
 assert.doesNotMatch(ready,/data-edit/);
 assert.doesNotMatch(row({status:'failed'}),/data-retry|data-edit/);
 assert.doesNotMatch(row({status:'running'}),/data-replace/);
 delete source.sha256;
 assert.match(row(),/data-replace="lost">Apart importeren/);
 source.missing=false;
 assert.match(row(),/data-edit="one"/);
 assert.doesNotMatch(row(),/data-replace/);
});

test('untrusted job names, errors and event text cannot become controls',()=>{
 const html=card({name:'<button data-edit="other">',error:'<img src=x>',events:[{time:at(6),stage:'Transcriptie',detail:'<svg>'}]});
 assert.doesNotMatch(html,/<img|<svg>|<button data-edit=/);
 assert.match(html,/&lt;button/);
});

test('measured video cursor never advances the durable analysis checkpoint or a downstream job',()=>{
 const {positions,framesToClock}=require('../lib/read-progress');
 let clock=now-8900;
 const meter=positions(()=>clock);
 const running={...job,totalAnalysisSeconds:766,stage:'Beeld en audio',updated:at(450)};
 const read=framesToClock(meter.track(running,'Beeld en audio',239),320,1);
 read(11*320-1);
 const first=meter.generation;
 read(11*320);
 assert.equal(meter.generation,first);
 const out={...running};
 meter.attach([out]);
 assert.equal(out.readPosition.seconds,249);
 assert.equal(running.readPosition,undefined);
 assert.ok(card(out).includes('Beeld tot 249s van 766s'));
 assert.doesNotMatch(card(out),/geen nieuwe voortgang/);
 assert.equal(out.analysisPercent,33);
 clock=now;
 read(30*320);
 assert.ok(meter.generation>first);
 const next={...running};
 meter.attach([next]);
 assert.equal(next.readPosition.seconds,269);
 const stopped={...running,status:'done'},speech={...running,stage:'Transcriptie'};
 meter.attach([stopped,speech]);
 assert.equal(stopped.readPosition,undefined);
 assert.equal(speech.readPosition,undefined);
 meter.clear(running.id);
 const reloaded={...running};
 meter.attach([reloaded]);
 assert.equal(reloaded.readPosition,undefined);
});
test('speech progress reports the real offset and stalls still appear',()=>{
 const {positions}=require('../lib/read-progress');
 const meter=positions(()=>now-400000);
 const item={...job,updated:at(480),totalAnalysisSeconds:700};
 const tick=meter.track(item,'Transcriptie',223);
 tick(12.7);
 meter.attach([item]);
 assert.match(card(item),/Spraak tot 235s van 700s/);
 assert.match(card(item),/geen nieuwe voortgang/);
 tick(900);
 meter.attach([item]);
 assert.equal(item.readPosition.seconds,700);
});
