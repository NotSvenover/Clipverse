'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const {EventEmitter}=require('node:events');
const {DatabaseSync}=require('node:sqlite');
const {register,complete}=require('../lib/delivery');
const files=require('../lib/desktop-library');

// Synthetic MP4 header + payload. Render playback and ffprobe are exercised by
// the encoder tests. No real library, browser, social account, or shell calls.
const mp4=Buffer.concat([Buffer.from('\0\0\0\x18ftypisom'),Buffer.alloc(600000,37)]);
const changed=Buffer.from(mp4);
changed[changed.length-1]=38;
async function fixture(t,{desktop=true,allowReveal=true}={}){
 const DATA=await fs.mkdtemp(path.join(os.tmpdir(),'cv-delivery-'));
 const desktopRoot=desktop?path.join(DATA,'Desktop','My clips'):undefined;
 let db;
 function open(){
  db=new DatabaseSync(path.join(DATA,'db.sqlite'));
  db.exec('CREATE TABLE IF NOT EXISTS records(id TEXT PRIMARY KEY, kind TEXT, body TEXT)');
 }
 t.after(async()=>{db.close();await fs.rm(DATA,{recursive:true,force:true})});
 open();
 const get=(id,kind)=>{
  if(!id)return null;
  const row=db.prepare('SELECT body FROM records WHERE id=? AND kind=?').get(id,kind);
  return row?JSON.parse(row.body):null;
 };
 const save=(kind,item)=>db.prepare('INSERT OR REPLACE INTO records VALUES (?,?,?)').run(item.id,kind,JSON.stringify(item));
 const reveals=[],downloads=[];
 const env={DATA,get,save,desktopRoot,allowReveal,reveal:file=>reveals.push(file),recordDownload:ids=>downloads.push(ids)};
 const clip={id:'a-b-c',revision:2,sourceId:'src',title:'Clip: 42',export:{file:'clip-a-b-c-2.mp4',revision:2,warnings:['Prior']}},
  source={id:'src',creator:'Player'};
 const fresh=()=>get(clip.id,'clip');
 const file=path.join(DATA,'exports',clip.export.file);
 await fs.mkdir(path.dirname(file));
 await fs.writeFile(file,mp4);
 save('clip',clip);save('source',source);
 const routes={};
 function start(){
  register({get:(url,fn)=>routes.GET=fn,post:(url,fn)=>routes.POST=fn},env);
 }
 start();
 async function request(action,body={revision:2},expected=200,extra={}){
  const method=action==='download'?'GET':'POST';
  const headers={host:'127.0.0.1:3212',origin:'http://127.0.0.1:3212','sec-fetch-site':'same-origin',...extra.headers};
  const socket={remoteAddress:'127.0.0.1',localPort:3212,...extra.socket};
  const req={method,headers,socket,get:k=>headers[k],is:()=>extra.json!==false,params:{id:clip.id,action},body,query:{revision:String(body.revision),receipt:body.receipt,artifact:body.artifact}};
  let result;
  const res=Object.assign(new EventEmitter(),{
   statusCode:200,set(){},status(s){this.statusCode=s;return this},json(x){result=x},
   download(path,name){result={path,name};this.emit('finish')}
  });
  await routes[method](req,res);
  assert.equal(res.statusCode,expected,action+' '+JSON.stringify(result));
  return result;
 }
 return {DATA,desktopRoot,env,file,clip,source,get,save,fresh,request,reveals,downloads,
  restart(){db.close();open();start()},finish:()=>complete(env,fresh(),source)};
}
test('A draft has a persistent destination but no present file. Edits invalidate stale actions.',async t=>{
 const x=await fixture(t);
 const draft=x.fresh();
 delete draft.export;x.save('clip',draft);
 const initial=await x.request('status');
 assert.equal(initial.state,'draft');
 assert.match(initial.planned,/Bureaublad › My clips › Montages .*Player/);
 assert.equal(initial.path,undefined);
 await x.request('reveal',undefined,409);
 await x.request('settings',{revision:2,mode:'desktop',folder:'Semifinal',name:'Final shot'});
 x.restart();
 const plan=await x.request('plan');
 assert.match(plan.planned,/Montages › Semifinal$/);
 assert.equal(plan.name,'Final shot.mp4');
 assert.equal(x.fresh().revision,2);
 x.save('clip',{...x.clip,revision:3});
 assert.equal((await x.request('status')).state,'stale');
 await x.request('settings',{revision:2,mode:'library'},409);
 await x.request('download',undefined,409);
 assert.deepEqual(x.reveals,[]);
});
test('A verified receipt survives SQLite restart and selects the exact archived file, including name collisions',async t=>{
 const x=await fixture(t);
 await x.request('settings',{revision:2,mode:'desktop',folder:'Game',name:'Top clip'});
 const folder=path.join(x.desktopRoot,'Montages','Game');
 await fs.mkdir(folder,{recursive:true});
 const prior=path.join(folder,'Top clip.mp4');
 await fs.writeFile(prior,changed);
 const copy=path.join(folder,'Top clip (2).mp4');
 await x.finish();
 const saved=x.fresh();
 assert.equal(saved.export.delivery.desktop,'verified');
 assert.equal(saved.export.delivery.clipId,saved.id);
 assert.deepEqual(saved.export.warnings,['Prior']);
 assert.ok(!JSON.stringify(saved).includes(x.DATA));
 x.restart();
 const status=await x.request('status');
 assert.equal(status.path,copy);
 assert.equal(status.size,mp4.length);
 assert.equal(status.internal,'verified');
 assert.equal(status.external,'verified');
 await x.request('reveal');
 assert.deepEqual(x.reveals,[copy]);
 assert.deepEqual((await x.request('copy')).path,copy);
 assert.deepEqual(await fs.readFile(prior),changed);
 assert.deepEqual(await fs.readFile(copy),mp4);
 assert.equal((await fs.readdir(folder)).length,2);
 assert.deepEqual(await x.request('download'),{path:x.file,name:'Top clip.mp4'});
 assert.deepEqual(x.downloads,[[saved.id]]);
});
test('Changed and moved files require the original bytes. Relink, restore and recovery never overwrite user files.',async t=>{
 const x=await fixture(t);
 await x.finish();
 const {path:original}=await x.request('status');
 const moved=path.join(x.DATA,'A new name.mp4'),other=path.join(x.DATA,'Other.mp4');
 await fs.rename(original,moved);
 await fs.writeFile(other,changed);
 let info=await x.request('status');
 assert.equal(info.external,'missing');
 assert.equal(info.path,x.file);
 await x.request('reveal',undefined,409);
 await x.request('reveal',{revision:2,library:true});
 assert.deepEqual(x.reveals,[x.file]);
 await fs.rename(x.file,x.file+'.old');
 assert.equal((await x.request('status')).state,'missing');
 await x.request('relink',{revision:2,path:other},409);
 await x.request('relink',{revision:2,path:moved});
 x.restart();
 info=await x.request('status');
 assert.equal(info.path,moved);
 assert.equal(info.internal,'missing');
 assert.equal((await x.request('download')).path,moved);
 await x.request('reveal');
 assert.equal(x.reveals.at(-1),moved);
 x.env.checkSpace=()=>{throw Error('Storage limit')};
 await x.request('restore',undefined,409);
 delete x.env.checkSpace;
 assert.equal((await x.request('restore')).internal,'verified');
 assert.deepEqual(await fs.readFile(x.file),mp4);
 await fs.writeFile(x.file,changed);
 await x.request('restore',undefined,409);
 assert.deepEqual(await fs.readFile(x.file),changed);
 await fs.writeFile(moved,changed);
 assert.equal((await x.request('status')).state,'missing');
 await x.request('reveal',undefined,409);
 await x.request('download',undefined,409);
 assert.deepEqual(x.reveals,[x.file,moved]);
});
test('Old desktop copies are accepted only when they match the exact managed revision',async t=>{
 const x=await fixture(t);
 const legacy=await files.archive(x.desktopRoot,path.dirname(x.file),x.clip,x.source);
 assert.equal((await x.request('status')).path,legacy);
 await fs.writeFile(legacy,changed);
 const info=await x.request('status');
 assert.equal(info.external,'changed');
 assert.equal(info.path,x.file);
 await fs.rename(x.file,x.file+'.old');
 assert.equal((await x.request('status')).canRelink,false);
 await x.request('relink',{revision:2,path:legacy},409);
 assert.equal(x.fresh().export.delivery,undefined);
});

test('Opening the folder or downloading from a player pins the MP4, including legacy files without a receipt',async t=>{
 const x=await fixture(t,{desktop:false});
 const legacy={revision:2,artifact:''};
 const first={revision:2,artifact:'render-1'};
 const second={revision:2,artifact:'render-2'};
 assert.equal((await x.request('status',legacy)).artifact,'');
 assert.equal((await x.request('download',legacy)).path,x.file);
 const replace=ref=>x.save('clip',{...x.clip,export:{...x.clip.export,...ref}});
 replace(first);
 assert.equal((await x.request('plan',first)).name,(await x.request('download',first)).name);
 replace(second);
 for(const ref of [legacy,first,{revision:1,artifact:'render-2'},{revision:2,artifact:['render-2']}]){
  for(const action of ['plan','status','reveal','download'])await x.request(action,ref,409);
 }
 assert.deepEqual(x.downloads,[[x.clip.id],[x.clip.id]]);
 assert.deepEqual(x.reveals,[]);
 await x.request('reveal',second);
 assert.deepEqual(x.reveals,[x.file]);
});

test('The saved filename and download name can differ. The plan and status reject a replaced receipt.',async t=>{
 const x=await fixture(t);
 await x.request('settings',{mode:'desktop',revision:2,name:'In de map'});
 await x.finish();
 const info=await x.request('status');
 const pin={revision:2,artifact:'',receipt:info.receipt};
 await x.request('settings',{mode:'desktop',revision:2,name:'Op de telefoon'});
 assert.equal((await x.request('status',pin)).filename,'In de map.mp4');
 assert.equal((await x.request('plan',pin)).name,'Op de telefoon.mp4');
 assert.equal((await x.request('download',pin)).name,'Op de telefoon.mp4');
 await x.request('copy',pin);
 for(const action of ['plan','status','reveal','download'])await x.request(action,pin,409);
 assert.deepEqual(x.reveals,[]);
 assert.equal((await x.request('status')).filename,'Op de telefoon.mp4');
});

test('Desktop failure keeps the original available, warns and permits a verified retry',async t=>{
 const x=await fixture(t);
 await fs.mkdir(path.dirname(x.desktopRoot),{recursive:true});
 await fs.writeFile(x.desktopRoot,'folder conflict');
 await x.finish();
 const saved=x.fresh();
 assert.equal(saved.export.delivery.desktop,'failed');
 assert.match(saved.export.warnings.at(-1),/Mijn clips/);
 assert.equal((await x.request('status')).path,x.file);
 assert.equal((await x.request('download')).path,x.file);
 await fs.rename(x.desktopRoot,x.desktopRoot+'.conflict');
 await x.request('copy');
 assert.equal(x.fresh().export.delivery.desktop,'verified');
 assert.deepEqual(x.fresh().export.warnings,['Prior']);
});
test('A local-only export remains local even with a configured desktop folder. No reveal in test mode.',async t=>{
 const x=await fixture(t,{allowReveal:false});
 await x.request('settings',{mode:'library',revision:2,name:'Mijn bestand'});
 await x.finish();
 await assert.rejects(fs.stat(x.desktopRoot),{code:'ENOENT'});
 const info=await x.request('status');
 assert.equal(info.external,'off');
 assert.equal(info.path,x.file);
 assert.equal((await x.request('download')).name,'Mijn bestand.mp4');
 await x.request('reveal',undefined,409);
 await x.request('copy',undefined,409);
 assert.deepEqual(x.reveals,[]);
});
test('File actions require loopback, matching Origin and Host, JSON, no proxy headers and no supplied reveal path',async t=>{
 const x=await fixture(t,{desktop:false});
 await x.finish();
 for(const opts of [
  {headers:{origin:undefined}},{headers:{origin:'http://localhost:3212'}},
  {headers:{host:'evil.invalid:3212',origin:'http://evil.invalid:3212'}},
  {headers:{'sec-fetch-site':'cross-site'}},{headers:{forwarded:'host=localhost'}},
  {headers:{'x-forwarded-for':'127.0.0.1'}},{socket:{remoteAddress:'192.0.2.1'}},
  {socket:{localPort:1234}},{json:false}
 ])await x.request('reveal',undefined,403,opts);
 await x.request('download',undefined,403,{headers:{origin:undefined,'sec-fetch-site':undefined}});
 await x.request('reveal',{revision:2,path:x.file},400);
 await x.request('reveal',{revision:1},409);
 await x.request('settings',{mode:'desktop',revision:2},400);
 assert.deepEqual(x.reveals,[]);
 await x.request('reveal');
 assert.deepEqual(x.reveals,[x.file]);
 x.save('clip',{...x.fresh(),trashedAt:Date.now()});
 await x.request('reveal',undefined,404);
});
test('Reject traversal, device paths, invalid names, a directory masquerading as MP4 and another clip ID',async t=>{
 const x=await fixture(t);
 await x.finish();
 for(const name of ['..','../moved','C:','CON','com1','NUL.test','x/../y','a\\b','ab.','x\u202e',' '.repeat(2),'X'.repeat(73)]){
  await x.request('settings',{revision:2,mode:'desktop',folder:name},400);
  await x.request('settings',{revision:2,mode:'library',name},400);
 }
 for(const file of ['clip.mp4','//server/files/a.mp4','\\\\?\\C:\\a.mp4',x.file+':stream.mp4',x.file+'.cmd',x.file,
  path.dirname(x.file)+path.sep+'..'+path.sep+'test.mp4']){
  await x.request('relink',{revision:2,path:file},400);
 }
 const dir=path.join(x.DATA,'video.mp4');
 await fs.mkdir(dir);
 await x.request('relink',{revision:2,path:dir},409);
 x.save('clip',{...x.clip,export:{file:'clip-other-2.mp4',revision:2}});
 await x.request('status',undefined,409);
 assert.deepEqual(x.reveals,[]);
});
test('Junctions or symlinked folders cannot redirect desktop writes or relinks',async t=>{
 const x=await fixture(t);
 await fs.mkdir(x.desktopRoot,{recursive:true});
 const elsewhere=path.join(x.DATA,'elsewhere');
 await fs.mkdir(elsewhere);
 await fs.symlink(elsewhere,path.join(x.desktopRoot,'Montages'),process.platform==='win32'?'junction':'dir');
 await x.finish();
 assert.equal(x.fresh().export.delivery.desktop,'failed');
 assert.deepEqual(await fs.readdir(elsewhere),[]);
 await fs.writeFile(path.join(elsewhere,'moved.mp4'),mp4);
 await x.request('relink',{revision:2,path:path.join(x.desktopRoot,'Montages','moved.mp4')},409);
});
test('An in-flight archive never rolls back a rating, a revision or a trash action',async t=>{
 const x=await fixture(t);
 const clip=x.fresh();
 x.save('clip',{...clip,favorite:true});
 await complete(x.env,clip,x.source);
 assert.equal(x.fresh().favorite,true);
 const latest=x.fresh();
 x.save('clip',{...latest,revision:3});
 await assert.rejects(complete(x.env,latest,x.source),/veranderd/);
 assert.equal(x.fresh().revision,3);
 x.save('clip',{...latest,trashedAt:12});
 await assert.rejects(complete(x.env,latest,x.source),/niet gevonden/);
 assert.equal(x.fresh().trashedAt,12);
});
test('Loss or modification of an existing receipt does not silently reset the file identity',async t=>{
 const x=await fixture(t);
 await x.finish();
 x.save('delivery-file',{id:'delivery-file:a-b-c:2',token:'bad'});
 await x.request('status',undefined,409);
 await x.request('reveal',undefined,409);
 assert.deepEqual(x.reveals,[]);
});
test('After another render of the same revision an old dialog cannot open or download the replacement',async t=>{
 const x=await fixture(t);
 await x.finish();
 const {receipt}=await x.request('status');
 assert.ok(receipt);
 x.save('clip',x.clip);
 await fs.writeFile(x.file,changed);
 await x.finish();
 await x.request('reveal',{revision:2,receipt},409);
 await x.request('download',{revision:2,receipt},409);
 assert.deepEqual(x.reveals,[]);
 assert.deepEqual(x.downloads,[]);
 const next=await x.request('status');
 assert.notEqual(next.receipt,receipt);
 await x.request('reveal',{revision:2,receipt:next.receipt});
 assert.deepEqual(x.reveals,[next.path]);
});
