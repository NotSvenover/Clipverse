'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const service=require('../lib/state-index');
const {storage}=require('../lib/resources');
function temp(t,close=()=>{}){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'cv-index-'));
 t.after(()=>{
  close();
  assert.equal(path.dirname(root),path.resolve(os.tmpdir()));
  for(const name of fs.readdirSync(root,{recursive:true}).reverse()){
   const file=path.join(root,name);
   if(fs.lstatSync(file).isDirectory())fs.rmdirSync(file);
   else fs.unlinkSync(file);
  }
  fs.rmdirSync(root);
 });
 return root;
}
function fixture(t,opts){
 const file=path.join(temp(t,()=>{other.close();db.close()}),'index.sqlite'),db=new DatabaseSync(file);
 db.exec('CREATE TABLE records (id TEXT PRIMARY KEY,kind TEXT,body TEXT)');
 const other=new DatabaseSync(file);
 const api=service.create(db,opts);
 const write=(kind,id,fields,conn=db)=>conn.prepare('INSERT OR REPLACE INTO records VALUES (?,?,?)').run(id,kind,JSON.stringify({id,...fields}));
 const rows=kind=>{api.refresh();const value=api.list(kind);api.finish();return value};
 return {db,other,write,api,rows};
}
test('compact state is connection-local, refreshes replacements and never caches aborted changes',t=>{
 const {db,other,rows,api,write}=fixture(t);
 assert.equal(service.create(db),api);
 assert.equal(other.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type='trigger'").get().n,0);
 write('clip','one',{revision:1});write('job','task',{status:'queued'});
 const first=rows('clip');first[0].exportMissing=true;
 assert.equal(rows('clip')[0].exportMissing,undefined);
 write('clip','one',{revision:2});
 assert.deepEqual(rows('clip'),[{id:'one',revision:2}]);
 db.exec("BEGIN; UPDATE records SET body='invalid' WHERE kind='clip'");
 assert.throws(()=>api.refresh(),/tijdelijk/);
 db.exec('ROLLBACK');
 assert.equal(rows('clip')[0].revision,2);
 db.prepare("UPDATE records SET body=? WHERE kind='clip'").run(JSON.stringify({id:'one',revision:3}));
 assert.equal(rows('clip')[0].revision,3);
 write('monitor','one',{active:true});
 assert.equal(rows('clip').length,0);
 assert.equal(rows('monitor').length,1);
 db.exec("DELETE FROM records WHERE kind='monitor'");
 assert.equal(rows('monitor').length,0);
 write('clip','two',{revision:4},other);
 assert.deepEqual(rows('clip'),[{id:'two',revision:4}]);
 other.exec("DELETE FROM records");
 assert.equal(rows('clip').length+rows('job').length,0);
});
test('finished jobs expose a summary and live jobs retain stage events, even over budget',t=>{
 const {rows,write}=fixture(t,{budget:1});
 const fields={events:[{time:1,detail:'long'}],selectionTrace:{events:[1,2],counts:{draft:1},stages:{proposal:2},compacted:0},checkpoint:{offset:6,best:[1,2]}};
 write('job','a',{...fields,status:'done'});
 assert.deepEqual(rows('job')[0],{id:'a',status:'done',checkpoint:{offset:6},historyCount:1,
  selectionSummary:{counts:{draft:1},stages:{proposal:2},compacted:0}});
 write('job','a',{...fields,status:'running'});
 assert.deepEqual(rows('job')[0].events,fields.events);
 write('source','b',{transcript:['words'],signals:[3],file:'private',name:'scene'});
 assert.deepEqual(rows('source'),[{file:'private',info:{id:'b',name:'scene'}}]);
 assert.throws(()=>rows('secrets'));
});
test('project estimate is asynchronous, counts shared files once and cannot authorize a write',async t=>{
 const root=temp(t);
 const file=path.join(root,'source');fs.writeFileSync(file,Buffer.alloc(500));
 fs.mkdirSync(path.join(root,'cut'));
 fs.linkSync(file,path.join(root,'cut','link'));
 const disk=storage(root,()=>({reserveGiB:.01,maxStorageGiB:700/1024**3}));
 const view=disk.overview(),task=disk.whenMeasured();
 assert.equal(view.measuring,true);
 assert.equal(view.usedBytes,null);
 assert.equal(view.writableBytes,null);
 assert.equal(disk.overview().measuring,true);
 assert.equal(task,disk.whenMeasured());
 await task;
 assert.equal(disk.epoch,1);
 assert.equal(disk.overview().usedBytes,500);
 assert.equal(disk.overview().writableBytes,200);
 fs.writeFileSync(path.join(root,'another'),Buffer.alloc(198));
 assert.throws(()=>disk.check(10),{code:'CLIPVERSE_STORAGE'});
 assert.equal(disk.writable(),2);
 assert.equal(disk.overview().writableBytes,200);
});
