'use strict';
// Run with node test/version-protection-e2e.js. Two separate local app processes,
// one disposable SQLite file, synthetic media, no desktop launcher or browser.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {randomUUID}=require('node:crypto');
const {spawnSync}=require('node:child_process');
const {setTimeout:pause}=require('node:timers/promises');
const parent=path.resolve(__dirname,'..','test-output');
const run='version-protection-'+randomUUID();
function fixture(){
 fs.mkdirSync(parent,{recursive:true});
 assert.equal(path.relative(parent,fs.realpathSync(parent)),'');
 const dir=path.join(parent,run);
 fs.mkdirSync(dir);
 try{
  for(const phase of ['edit','reopen']){
   const child=spawnSync(process.execPath,[__filename,phase],{windowsHide:true,encoding:'utf8',
    env:{...process.env,CLIPVERSE_TEST_RUN:run,CLIPVERSE_CPU_ONLY:'1'}});
   if(child.error)throw child.error;
   assert.equal(child.status,0,child.stderr+'\n'+child.stdout);
   process.stdout.write(child.stdout);
  }
 }finally{
  assert.equal(path.dirname(dir),parent);
  assert.equal(path.basename(dir),run);
  assert.equal(path.relative(dir,fs.realpathSync(dir)),'');
  fs.rmSync(dir,{recursive:true,force:true});
 }
}
async function worker(phase){
 assert.ok(['edit','reopen'].includes(phase));
 const name=process.env.CLIPVERSE_TEST_RUN;
 assert.match(name,/^version-protection-[0-9a-f-]{36}$/);
 assert.equal(process.env.CLIPVERSE_CPU_ONLY,'1');
 const dir=path.join(parent,name),api=path.join(dir,'api'),file=path.join(api,'clipverse.sqlite');
 assert.equal(path.relative(dir,fs.realpathSync(dir)),'');
 assert.equal(fs.existsSync(file),phase==='reopen');
 os.setPriority(0,os.constants.priority.PRIORITY_BELOW_NORMAL);
 const {app,db}=require('../server'),media=require('../lib/media');
 const title=require('../public/title-controls'),{snapshot}=require('../lib/versions');
 assert.equal(path.relative(file,db.prepare('PRAGMA database_list').get().file),'');
 assert.equal(media.scratchDirectory(),path.join(api,'tmp'));
 media.configure({mode:()=>'eco',threads:()=>1});
 const server=app.listen(0,'127.0.0.1');
 await new Promise(resolve=>server.once('listening',resolve));
 const host='http://127.0.0.1:'+server.address().port;
 async function request(url,body,method='POST',status=200){
  const form=body instanceof FormData;
  const response=await fetch(host+url,{method,redirect:'error',headers:{origin:host,...(form?{}:{'Content-Type':'application/json'})},
   body:form?body:JSON.stringify(body)});
  const data=await response.json();
  assert.equal(response.status,status,url+' '+JSON.stringify(data.error));
  return data;
 }
 const get=url=>request(url,undefined,'GET');
 const read=(id,kind='clip')=>JSON.parse(db.prepare('SELECT body FROM records WHERE kind=? AND id=?').get(kind,id).body);
 async function render(clip,kind){
  const route='/api/clips/'+clip.id;
  const job=await request(route+'/'+kind,{revision:clip.revision},'POST',202);
  for(let i=0;i<300;i++){
   const current=read(job.id,'job');
   if(current.status==='done')break;
   assert.ok(['queued','running'].includes(current.status),current.error||current.status);
   if(i===299)assert.fail('Timeout rendering '+kind);
   await pause(80);
  }
  const fresh=read(clip.id),output=fresh[kind];
  assert.equal(output.encoder,'libx264');
  assert.equal(output.revision,clip.revision);
  assert.deepEqual(snapshot(fresh),snapshot(clip));
  const file=path.join(api,'exports',output.file);
  const info=await media.probe(file);
  assert.ok(info.audio&&info.width===720&&info.height===1280&&Math.abs(info.duration-2)<.15);
  const hash=(await media.run(['-i',file,'-map','0:v','-map','0:a','-f','streamhash','-'])).data.toString();
  assert.match(hash,/0,v,SHA256=/);assert.match(hash,/1,a,SHA256=/);
  return hash;
 }
 const record=path.join(dir,'expected.json');
 try{
  if(phase==='edit'){
   const file=path.join(dir,'source.mp4');
   await media.run(['-f','lavfi','-i','testsrc2=size=240x160:rate=12','-f','lavfi','-i','anullsrc=r=16000:cl=mono',
    '-t','2.5','-threads','1','-c:v','libx264','-preset','ultrafast','-c:a','aac',file],undefined,undefined,undefined,undefined,true);
   const form=new FormData();
   form.append('video',new Blob([fs.readFileSync(file)],{type:'video/mp4'}),'source.mp4');
   form.append('authorized','yes');
   const source=await request('/api/sources',form,'POST',201);
   const {id}=await request('/api/sources/'+source.id+'/draft',{},'POST',201);
   const check=await request('/api/clips/'+id+'/duplicate',{},'POST',201);
   const target='/api/clips/'+check.id;
   const locked=await request(target,{revision:1,layout:'track',locks:{camera:true},
    stageTrack:{interval:.5,points:[.3,.4,.6,.7]},start:0,end:2,segments:[{start:0,end:2}],captions:[]},'PATCH');
   const shift={...locked,start:.2,segments:[{start:.2,end:2}]};
   assert.match((await request(target,shift,'PATCH',409)).error,/volgpunten/);
   assert.match((await request(target,{...locked,stageTrack:null},'PATCH',409)).error,/volgpunten/);
   assert.deepEqual(read(check.id),locked);
   const unlocked=await request(target,{...shift,locks:{}},'PATCH');
   assert.equal(unlocked.tracking,undefined);
   assert.equal(unlocked.stageTrack,undefined);
   const route='/api/clips/'+id;
   const baseline=await request(route,{revision:1,layout:'fit',outputRatio:'original',start:.25,end:2.25,
    segments:[{start:.25,end:2.25}],captions:[],titleMode:'on',hook:'Earlier title'},'PATCH');
   const edit=await request(route,{...baseline,layout:'camera',cropX:.28,cropY:.5,zoom:1.75,gameFocus:.74,
    outputRatio:'9:16',outputSize:720,normalizeAudio:false,sourceAudio:{volume:.62},titleStyle:'classic',
    titlePlacement:'overlay',titleManualPosition:true,titleY:275,hook:'The first door',captionBottom:380,
    captions:[{manual:true,text:'Which door?',start:.5,end:1.9,words:[
     {text:'Which',start:.5,end:1.1},{text:'door?',start:1.1,end:1.9}]}],
    locks:{camera:true,gameplay:true,captions:true,timeline:true,audio:true}},'PATCH');
   const refusedRatio=await request(route,{...snapshot(edit),revision:edit.revision,outputRatio:'16:9'},'PATCH',409);
   assert.match(refusedRatio.error,/camera/);
   for(const element of ['layout','output']){
    const preview=await get(route+'/versions/2?element='+element);
    assert.match(preview.restriction,/camera/);
    const refusal=await request(route+'/versions/2/restore',{revision:edit.revision,element},'POST',409);
    assert.equal(refusal.error,preview.restriction);
   }
   assert.deepEqual(read(id),edit);
   const hash=await render(edit,'export');
   const suggestion=await request(route+'/opening',title.request(edit));
   const doc=snapshot(edit);
   assert.ok(title.apply(doc,suggestion));
   const revised=await request(route,{...doc,revision:edit.revision,editReason:'regenerate'},'PATCH');
   assert.equal(revised.titleMode,'auto');
   for(const key of ['locks','captions','captionBottom','cropX','zoom','gameFocus','sourceAudio','segments','titleY'])
    assert.deepEqual(revised[key],edit[key],key);
   fs.writeFileSync(record,JSON.stringify({id,hash,edit,revised}));
   console.log(name,'isolated SQLite, protected layout/output, title regeneration and CPU export passed');
  }else{
   const {id,hash,edit,revised}=JSON.parse(fs.readFileSync(record,'utf8'));
   const route='/api/clips/'+id;
   assert.deepEqual(read(id),revised);
   const restore=(from,revision,element,reason)=>request(route+'/versions/'+from+'/restore',{element,revision,reason});
   const history=await get(route+'/versions');
   assert.equal(history.undo.at(-1),edit.revision);
   const undone=await restore(edit.revision,revised.revision,'all','undo');
   assert.deepEqual(snapshot(undone),snapshot(edit));
   assert.equal((await get(route+'/versions')).redo.at(-1),revised.revision);
   const redone=await restore(revised.revision,undone.revision,'all','redo');
   assert.deepEqual(snapshot(redone),snapshot(revised));
   const comparison=await get(route+'/versions/'+edit.revision+'?element=title');
   assert.equal(comparison.restriction,undefined);
   const restored=await restore(edit.revision,redone.revision,'title');
   assert.deepEqual(snapshot(restored),comparison.doc);
   assert.deepEqual(comparison.doc,snapshot(edit));
   assert.equal(await render(restored,'preview'),hash);
   assert.equal(await render(restored,'export'),hash);
   console.log(name,'reopen, undo/redo and title-only restore passed. Video and audio decode identically across export, proof and re-export.');
  }
 }finally{
  await new Promise(resolve=>server.close(resolve));
  db.close();
 }
}
if(!process.argv[2])fixture();
else worker(process.argv[2]).catch(error=>{console.error(error);process.exitCode=1});
