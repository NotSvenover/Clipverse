const test=require('node:test');
const assert=require('node:assert/strict');
const {scheduler,candidate,candidates,page,ranked,shelf}=require('../lib/live-review');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {DatabaseSync}=require('node:sqlite');
test('live priority yields to a waiting video even with a constantly replenished queue',()=>{
 const next=scheduler(),queue=[{id:'live'},{id:'video'}],active=new Map([['live',{options:{fastLive:true}}]]),order=new Map();
 assert.deepEqual(Array.from({length:8},()=>next(queue,order,active).id),['live','live','live','video','live','live','live','video']);
 order.set('live',{paused:true});
 assert.equal(next(queue,order,active).id,'video');
 order.set('video',{paused:true});
 assert.equal(next(queue,order,active),undefined);
 order.set('live',{paused:false});order.set('video',{priority:100});
 assert.equal(next(queue,order,active).id,'video');
});
test('review candidates require new evidence, context and no commercial',()=>{
 const input={lines:[{start:1,end:5,text:'I bought my brother his first ever bicycle.'},{start:6,end:8,text:'He sold it yesterday.'}],hits:[{time:8,score:.6}],from:6,duration:12};
 const c=candidate(input);
 assert.ok(c.start<1&&c.end>8&&c.end<=12);
 for(const patch of [{from:9},{hits:[]},{lines:[]},{breaks:[{confirmed:true,start:2,end:6}]},{lines:[...input.lines,{start:9,end:11,text:'commercial break'}]}]) assert.equal(candidate({...input,...patch}),undefined);
});
test('one scan retains both distinct reactions with the strongest first',()=>{
 const lines=[0,24].flatMap(t=>[{start:t+1,end:t+5,text:'I bought my brother his first ever bicycle.'},
  {start:t+6,end:t+8,text:'He sold it yesterday.'}]);
 const hits=[{time:8,score:.6},{time:8.1,score:.5},{time:32,score:.9}];
 assert.deepEqual(candidates({lines,hits,from:6,duration:40}).map(r=>r.peak),[32,8]);
});
function fixture(t){
 const DATA=fs.mkdtempSync(path.join(os.tmpdir(),'clipverse-review-'));
 fs.mkdirSync(path.join(DATA,'tmp','live-analysis'),{recursive:true});
 fs.mkdirSync(path.join(DATA,'uploads'));
 let db;
 t.after(()=>{db.close();fs.rmSync(DATA,{force:true,recursive:true})});
 const all=kind=>db.prepare('SELECT body FROM records WHERE kind=?').all(kind).map(r=>JSON.parse(r.body));
 const get=(id,kind)=>all(kind).find(r=>r.id===id);
 const save=(kind,o)=>db.prepare('INSERT OR REPLACE INTO records VALUES(?,?,?)').run(o.id,kind,JSON.stringify(o));
 const released=[];
 function createDraft(s,start,end){
  const clip={sourceId:s.id,start,end,id:'draft-'+start,revision:1};
  save('clip',clip);return clip;
 }
 function open(draft=createDraft){
  db?.close();
  db=new DatabaseSync(path.join(DATA,'records.sqlite'));
  db.exec('CREATE TABLE IF NOT EXISTS records(id TEXT PRIMARY KEY, kind TEXT NOT NULL, body TEXT NOT NULL)');
  return shelf({db,DATA,get,all,save,createDraft:draft,release:id=>released.push(id)});
 }
 function source(id,start=0){
  const file=path.join(DATA,'tmp','live-analysis',id+'.mp4');
  fs.writeFileSync(file,Buffer.alloc(64));
  const s={id,file,temporary:true,creator:'Example',liveWindow:{start,captureId:'capture'},media:{duration:200}};
  save('source',s);return s;
 }
 return {source,open,get,all,save,released};
}
const hint=(start,rank=60)=>({start,end:start+7,peak:start+4,rank});
test('13 same-channel reviews survive restart, old timestamps, low space and read-only pagination',t=>{
 const {source,open,all,save}=fixture(t);
 let store=open();
 const s=source('one');
 store.collect(s,Array.from({length:13},(_,i)=>hint(i*8,50+i)));
 for(const r of all('live-review'))save('live-review',{...r,at:0});
 store=open();
 store.collect(source('two',20),[hint(4)]); // same event at 24 s in overlapping capture
 const rows=ranked(all('live-review'));
 const first=page(rows,{limit:12},0),last=page(rows,{limit:12,offset:12},500);
 assert.equal(first.total,13);assert.equal(first.items.length,12);
 assert.equal(first.items[0].rank,62);assert.equal(first.bytes,64);
 assert.match(first.warning,/Opslaggrens/);assert.match(last.warning,/GiB/);
 assert.equal(last.items.length,1);assert.equal(last.items[0].start,0);
 assert.deepEqual(ranked(all('live-review')),rows);assert.ok(fs.existsSync(s.file));
});
test('keep twice from shared media creates independent drafts, replay and dismiss protect edits',t=>{
 const {source,open,all,get,save,released}=fixture(t);
 const store=open(),s=source('one');
 store.collect(s,[hint(0),hint(10),hint(20)]);
 const [a,b,c]=all('live-review');
 const kept=store.choose(a.id,'keep');
 const file=get(s.id,'source').file;
 assert.ok(fs.existsSync(file));assert.notEqual(s.file,file);
 save('clip',{...get(kept.draftId,'clip'),revision:5});
 const reopened=open();
 assert.equal(reopened.choose(a.id,'keep').draftId,kept.draftId);
 assert.notEqual(reopened.choose(b.id,'keep').draftId,kept.draftId);
 reopened.choose(c.id,'dismiss');
 assert.equal(get(kept.draftId,'clip').revision,5);
 assert.equal(all('clip').length,2);assert.ok(fs.existsSync(file));
 reopened.collect(source('two'),[hint(0),hint(10),hint(20)]);
 assert.deepEqual(all('live-review'),[]);assert.deepEqual(released,[]);
});
test('only final dismissal releases unreferenced scratch media',t=>{
 const {source,open,all,released,save}=fixture(t);
 const store=open(),s=source('one');
 store.collect(s,[hint(0),hint(9)]);
 const [a,b]=all('live-review');
 store.choose(a.id,'dismiss');assert.ok(fs.existsSync(s.file));
 store.choose(b.id,'dismiss');assert.ok(!fs.existsSync(s.file));
 assert.deepEqual(released,['one']);
 const other=source('other');
 save('clip',{sourceId:other.id,id:'edit',revision:4,trashedAt:Date.now()});
 store.cleanup(other);assert.ok(fs.existsSync(other.file));
});
test('failed save rolls back promotion and keeps the remaining review alongside an exported clip',t=>{
 const {source,open,all,save,get}=fixture(t);
 const store=open(()=>{throw Error('save failed')}),s=source('one');
 save('clip',{id:'rendered',sourceId:s.id,captureId:'capture',liveStart:1,liveEnd:12,export:{}});
 store.collect(s,[hint(2),hint(15)]);
 const rows=all('live-review');
 assert.equal(rows.length,1);assert.equal(rows[0].start,15);
 assert.throws(()=>store.choose(rows[0].id,'keep'),/save failed/);
 assert.ok(fs.existsSync(s.file));assert.ok(get(s.id,'source').temporary);
 assert.deepEqual(all('live-review'),rows);assert.deepEqual(all('review-decision'),[]);
});
test('restart recovers a completed scan and a media move interrupted before the draft transaction',t=>{
 const {source,open,all,save,get}=fixture(t);
 open();
 const s=source('one');
 save('source',{...s,transcriptJobId:'job',reviewHints:[hint(0),hint(11)]});
 save('job',{id:'job',sourceId:s.id,status:'done'});
 open().recover((job,h)=>h.start===11);
 const reviews=all('live-review');
 assert.equal(reviews.length,1);
 const moved=path.resolve(path.dirname(s.file),'../../uploads/one.mp4');
 fs.renameSync(s.file,moved);
 const store=open();
 store.recover(()=>false);
 assert.deepEqual(all('live-review'),reviews);
 assert.equal(get(s.id,'source').file,moved);
 assert.ok(store.choose(reviews[0].id,'keep').draftId);
 assert.ok(fs.existsSync(moved));
});
