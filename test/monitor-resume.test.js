'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {ticket,restore}=require('../lib/monitor-resume');
const row=(extra={})=>({id:'m',url:'https://example.test/stream',status:'offline',startedAt:400,minutes:null,watchlist:false,enabled:false,...extra});

test('a one-off can resume after the immediate managed restart without becoming a subscription',()=>{
 const m=row(),handoff=ticket(m,'worker-1');
 assert.equal(restore(m,handoff,'worker-1'), 'handoff');
 assert.equal(m.resumeOnce,true);
 assert.equal(m.enabled,false);
 assert.equal(m.watchlist,false);
 assert.equal(m.resumeUntil,undefined);
 m.status='waiting';
 assert.equal(restore(m,undefined,undefined),'interrupted');
 assert.equal(m.resumeOnce,undefined);
});

test('cold starts, recycled ids and previous launcher versions cannot grant a subscription',()=>{
 for(const [previous,changes] of [[undefined,{}],['different',{}],['worker-1',{worker:undefined}],
   ['worker-1',{monitorId:'other'}],['worker-1',{startedAt:1}],['worker-1',{until:880000}]]){
  const m=row();
  assert.equal(restore(m,{...ticket(m,'worker-1'),...changes},previous,450),'interrupted');
  assert.equal(m.enabled,false);assert.equal(m.watchlist,false);
  assert.equal(m.resumeOnce,undefined);assert.equal(m.resumeUntil,undefined);
 }
});

test('only an explicitly enabled watchlist survives an ordinary shutdown',()=>{
 const enabled=row({watchlist:true,enabled:true});
 assert.equal(ticket(enabled,'worker-1'),undefined);
 assert.equal(restore(enabled),'watchlist');
 const off=row({watchlist:true,status:'stopped'});
 assert.equal(restore(off,ticket(row(),'worker-1'),'worker-1'),'interrupted');
 assert.equal(off.enabled,false);
 assert.equal(off.watchlist,true);
 assert.equal(off.resumeOnce,undefined);
});

test('the group poller owns group recovery even for an obsolete finite handoff',()=>{
 const m=row({minutes:10,groupRun:'ended-group',resumeUntil:999000});
 assert.equal(ticket(m,'worker-1'),undefined);
 assert.equal(restore(m,ticket(row({minutes:10}),'worker-1'),'worker-1',500),'interrupted');
 assert.equal(m.enabled,false);assert.equal(m.resumeUntil,undefined);
});

test('one-off time limits keep their original deadline while waiting or restarting',()=>{
 const m=row({minutes:5}),handoff=ticket(m,'one');
 assert.equal(handoff.until,300400);
 assert.equal(restore(m,handoff,'one',120400),'handoff');
 m.startedAt=120400;
 const next=ticket(m,'two');
 assert.equal(next.until,300400);
 assert.equal(restore(m,next,'two',300400),'expired');
 assert.equal(m.resumeUntil,undefined);
 const waiting=row({minutes:1,status:'waiting',resumeUntil:4000});
 assert.equal(restore(waiting,undefined,undefined,1000),'handoff');
 assert.equal(waiting.resumeUntil,4000);
 assert.equal(restore(waiting,undefined,undefined,5000),'expired');
 assert.equal(waiting.resumeUntil,undefined);
});

test('real recovery consumes handoffs exactly once and honors Stop before a cold start',{timeout:20000},async t=>{
 const {randomUUID}=require('node:crypto'),path=require('node:path'),fs=require('node:fs/promises');
 const {promisify}=require('node:util'),run=promisify(require('node:child_process').execFile);
 const id='resume-'+randomUUID(),root=path.resolve(__dirname,'..'),data=path.join(root,'test-output',id);
 assert.equal(path.dirname(data),path.join(root,'test-output'));
 t.after(()=>fs.rm(data,{recursive:true,force:true,maxRetries:4,retryDelay:120}));
 const env={...process.env,CLIPVERSE_CPU_ONLY:'1',CLIPVERSE_TEST_RUN:id};
 const start=`
 const assert=require('node:assert/strict');
 require('./lib/ingest').hasTool=()=>false;
 const {db,startManaged,createServer}=require('./server');
 const get=id=>JSON.parse(db.prepare('SELECT body FROM records WHERE id=?').get(id).body);
 const save=(kind,m)=>db.prepare("INSERT OR REPLACE INTO records VALUES (?,?,?)").run(m.id,kind,JSON.stringify(m));
 const session=id=>({id,startedAt:400,minutes:null,watchlist:false,enabled:false,status:'stopped',url:'https://example.test/'+id});
 const run=async()=>{
 if(process.argv[1]==='update'){
  for(const name of ['keep','stop','stale']){
   const m=session(name);save('monitor',m);
   save('restart-monitor',require('./lib/monitor-resume').ticket(m,name==='stale'?'another':'prior'));
  }
  save('monitor',{...session('watch'),watchlist:true,enabled:true});
  await startManaged({updating:true,previousInstance:'prior'});
  assert.equal(get('keep').resumeOnce,true);
  assert.equal(get('keep').watchlist,false);
  assert.equal(get('stale').resumeOnce,undefined);
  assert.equal(get('watch').enabled,true);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM records WHERE kind='restart-monitor'").get().n,0);
  const srv=createServer();
  await new Promise(resolve=>srv.listen(0,'127.0.0.1',resolve));
  try{
   save('restart-monitor',require('./lib/monitor-resume').ticket(get('stop'),'prior'));
   const url='http://127.0.0.1:'+srv.address().port;
   const res=await fetch(url+'/api/monitors/stop/stop',{method:'POST',headers:{'Content-Type':'application/json',Origin:url},body:'{}'});
   assert.equal(res.status,200);
   assert.equal(get('stop').resumeOnce,undefined);
   assert.equal(get('stop').enabled,false);
   assert.equal(db.prepare("SELECT COUNT(*) n FROM records WHERE kind='restart-monitor'").get().n,0);
  }finally{srv.closeAllConnections();srv.close()}
  save('restart-monitor',{id:'resume-stop',monitorId:'stop',until:null});
 }else{
  await startManaged({updating:false});
  assert.equal(get('keep').resumeOnce,undefined);
  assert.equal(get('stop').watchlist,false);
  assert.equal(get('stop').enabled,false);
  assert.equal(get('watch').enabled,true);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM records WHERE kind='restart-monitor'").get().n,0);
 }
 };run().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>db.close());
 `;
 for(const phase of ['update','cold'])await run(process.execPath,['-e',start,phase],{cwd:root,env,timeout:8500,windowsHide:true});
});
