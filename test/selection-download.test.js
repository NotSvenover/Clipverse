'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID,createHash}=require('node:crypto');
const fs=require('node:fs/promises');
const path=require('node:path');
const express=require('express');
const {register}=require('../lib/selection-download');

async function fixture(t){
 const root=path.resolve('test-output','selection-'+randomUUID());
 const dir=path.join(root,'exports');
 await fs.mkdir(dir,{recursive:true});
 const records=new Map(),downloads=[];
 const app=express();
 app.use(express.json());
 register(app,{DATA:root,get:id=>records.get(id),recordDownload:ids=>downloads.push(ids)});
 const server=await new Promise(resolve=>{
  const instance=app.listen(0,'127.0.0.1',()=>resolve(instance));
 });
 t.after(async()=>{
  server.closeAllConnections();
  await new Promise(resolve=>server.close(resolve));
  assert.equal(path.dirname(root),path.resolve('test-output'));
  await fs.rm(root,{recursive:true,force:true,maxRetries:3});
 });
 const url='http://127.0.0.1:'+server.address().port+'/api/downloads';
 const post=items=>fetch(url,{method:'POST',body:new URLSearchParams({items:JSON.stringify(items)})});
 const legacy=items=>fetch(url+'?ids='+items.map(i=>i.id).join(','));
 async function add({legacy=false,verified=false}={}){
  const id=randomUUID(),revision=3,artifact=legacy?null:randomUUID();
  const file='clip-'+id+'-3.mp4',body=Buffer.from('testftyp'+id);
  const out={revision,file,...(!legacy&&{artifact})};
  if(verified){
   out.delivery={clipId:id,token:randomUUID()};
   records.set('delivery-file:'+id+':3',{file,artifact,token:out.delivery.token,
    size:body.length,sha256:createHash('sha256').update(body).digest('hex')});
  }
  records.set(id,{id,revision,title:'Montage '+id,export:out});
  await fs.writeFile(path.join(dir,file),body);
  return {id,revision,artifact};
 }
 return {records,downloads,post,legacy,add,dir};
}
async function complete(response,items){
 assert.equal(response.status,200);
 assert.match(response.headers.get('content-disposition'),/attachment.*\.zip/);
 const bytes=Buffer.from(await response.arrayBuffer());
 assert.equal(bytes.readUInt32LE(0),0x04034b50);
 assert.equal(bytes.readUInt32LE(bytes.length-22),0x06054b50);
 assert.equal(bytes.readUInt16LE(bytes.length-12),items.length);
 for(const {id} of items)assert.ok(bytes.includes('testftyp'+id));
}
test('one short POST handles 250 exact members, including earlier exports without artifacts',async t=>{
 const {add,post,downloads}=await fixture(t);
 const items=[await add({legacy:true}),await add({verified:true})];
 for(let i=2;i<250;i++)items.push(await add());
 const response=await post(items);
 assert.ok(response.url.endsWith('/api/downloads'));
 await complete(response,items);
 assert.deepEqual(downloads,[items.map(i=>i.id)]);
 assert.equal((await post([...items,await add()])).status,400);
 assert.equal((await post([items[0],items[0]])).status,400);
 assert.equal((await post([{id:items[0].id}])).status,400);
 assert.equal(downloads.length,1);
});
test('legacy GET keeps valid ZIPs but refuses a disappeared, trashed or stale member',async t=>{
 const {add,legacy,records,dir,downloads}=await fixture(t);
 const a=await add({legacy:true}),b=await add(),rows=[a,b];
 await complete(await legacy(rows),rows);
 const clip=records.get(b.id);
 for(const change of [{revision:4},{trashedAt:'gone'},{export:null}]){
  records.set(b.id,{...clip,...change});
  const reply=await legacy(rows);
  assert.equal(reply.status,409);
  assert.ok((await reply.json()).error.includes(b.id));
 }
 records.set(b.id,clip);
 await fs.unlink(path.join(dir,clip.export.file));
 const reply=await legacy(rows);
 assert.equal(reply.status,409);
 assert.equal(reply.headers.get('content-disposition'),null);
 assert.equal(downloads.length,1);
});
test('replaced artifacts and changed files cannot yield a successful partial ZIP',async t=>{
 const {add,post,records,dir,downloads}=await fixture(t);
 const a=await add(),b=await add({verified:true});
 for(const change of [{artifact:randomUUID()},{artifact:null},{revision:4}]){
  const reply=await post([a,{...b,...change}]);
  assert.equal(reply.status,409);
  assert.equal(reply.headers.get('content-disposition'),null);
 }
 const file=path.join(dir,records.get(b.id).export.file);
 await fs.writeFile(file,'short');
 assert.equal((await post([a,b])).status,409);
 // A same-size edit can only be detected while streaming. The client must
 // see a terminated transfer, never an apparently complete archive.
 await fs.writeFile(file,'testftyp'+randomUUID());
 await assert.rejects(async()=>{await (await post([a,b])).arrayBuffer()});
 assert.deepEqual(downloads,[]);
});
