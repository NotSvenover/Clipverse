// Opt in with node --test test/layers-e2e.js. CPU only, disposable SQLite
// database, generated media and a loopback listener on an OS-assigned port.
const test=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const fs=require('node:fs/promises');
const {randomUUID}=require('node:crypto');
const {setTimeout:pause}=require('node:timers/promises');
const {DatabaseSync}=require('node:sqlite');

test('local layer upload, save, preview, export, persistence, version recovery and source retention',async t=>{
 const name='layers-e2e-'+randomUUID();
 process.env.CLIPVERSE_TEST_RUN=name;
 process.env.CLIPVERSE_CPU_ONLY='1';
 const parent=path.resolve(__dirname,'..','test-output'),root=path.join(parent,name);
 const {app,db}=require('../server'),media=require('../lib/media');
 assert.equal(media.scratchDirectory(),path.join(root,'api','tmp'));
 media.configure({mode:()=>'eco',threads:()=>1});
 const server=app.listen(0,'127.0.0.1');
 t.after(async()=>{
  await new Promise(resolve=>server.close(resolve));
  db.close();
  assert.ok(path.dirname(root)===parent&&path.basename(root)===name);
  await fs.rm(root,{recursive:true,force:true});
 });
 await new Promise(resolve=>server.once('listening',resolve));
 const base='http://127.0.0.1:'+server.address().port;
 const request=(endpoint,method='GET',body)=>fetch(base+endpoint,{method,redirect:'error',
  body:body instanceof FormData?body:JSON.stringify(body),
  headers:{origin:base,...(body&&!(body instanceof FormData)?{'Content-Type':'application/json'}:{})}});
 async function json(endpoint,method,body,expected){
  const res=await request(endpoint,method,body);
  const data=await res.json();
  assert.ok(expected?res.status===expected:res.ok,endpoint+' '+res.status+' '+(data.error||''));
  return data;
 }
 async function upload(file,input,sound=false){
  const output=path.join(root,file);
  await media.run(['-y','-f','lavfi','-i',input,'-t',sound?'0.35':'2',...(sound?[]:['-c:v','libx264']),output],
   undefined,undefined,undefined,undefined,true);
  const form=new FormData();
  form.append(sound?'music':'video',new Blob([await fs.readFile(output)],{type:sound?'audio/wav':'video/mp4'}),file);
  if(sound)form.append('use','effect');
  else form.append('authorized','yes');
  return (await json(sound?'/api/cinematic/music':'/api/sources','POST',form,201)).id;
 }
 const source=await upload('base.mp4','color=blue:s=240x160:r=25');
 const insert=await upload('overlay.mp4','color=red:s=240x160:r=25');
 const track=await upload('pulse.wav','sine=frequency=720:sample_rate=48000',true);
 const {id}=await json('/api/sources/'+source+'/draft','POST',{},201);
 const route='/api/clips/'+id;
 const layers=[
  {id:'overlay',kind:'insert',assetId:insert,cleared:true,credit:'Synthetic image',at:.4,duration:.6,size:.5},
  {id:'pulse',kind:'sound',assetId:track,cleared:true,credit:'Synthetic sound',at:.45,duration:.35,volume:.45},
  {id:'replay',kind:'replay',at:1.25,seek:.1,duration:.4},
  {id:'transition',kind:'transition',style:'black',at:1,duration:.2},
  {id:'finish',kind:'effect',style:'dim',at:1.7,duration:.2}
 ];
 const draft={revision:1,layers,layout:'fit',outputRatio:'original',start:0,end:2,segments:[{start:0,end:2}],
  captions:[],sourceAudio:{mute:true},normalizeAudio:false,hideCaptions:true,hookEnabled:false};
 await json(route,'PATCH',{...draft,layers:[{...layers[1],cleared:false}]},400);
 const saved=await json(route,'PATCH',draft,200);
 assert.equal(saved.revision,2);
 assert.equal(saved.layers.length,5);
 assert.equal(saved.layers[0].mute,true);
 assert.equal(JSON.stringify(saved.layers).includes(root),false);
 const restored=new DatabaseSync(path.join(root,'api','clipverse.sqlite'),{readOnly:true});
 try{
  const snapshot=JSON.parse(restored.prepare("SELECT body FROM records WHERE kind='clip' AND id=?").get(id).body);
  assert.deepEqual(snapshot.layers,saved.layers);
 }finally{restored.close();}
 async function render(kind,asset){
  const job=await json(route+'/'+kind,'POST',{revision:2},202);
  for(let i=0;i<100;i++){
   const current=JSON.parse(db.prepare("SELECT body FROM records WHERE kind='job' AND id=?").get(job.id).body);
   assert.notEqual(current.status,'failed',current.error);
   if(current.status==='done')break;
   if(i===99)assert.fail('Timeout rendering '+kind);
   await pause(80);
  }
  const res=await request(route+'/'+asset);
  assert.equal(res.status,200);
  const file=path.join(root,kind+'.mp4');
  await fs.writeFile(file,new Uint8Array(await res.arrayBuffer()));
  const info=await media.probe(file);
  assert.ok(info.audio&&Math.abs(info.duration-2)<.1);
  return (await media.run(['-i',file,'-map','0:v','-map','0:a','-f','streamhash','-'])).data.toString();
 }
 const proof=await render('preview','proof');
 assert.equal(await render('export','video'),proof);
 await json('/api/mine/visibility','POST',{id:insert,hidden:true});
 const purge={id:insert,confirm:insert,versions:[]};
 await json('/api/mine/purge','POST',purge,409);
 await json(route,'PATCH',{...draft,revision:2,layers:[]},200);
 await json('/api/mine/purge','POST',purge,409);
 const previous=await json(route+'/versions/2');
 assert.deepEqual(previous.doc.layers,saved.layers);
 await json(route+'/versions/2/restore','POST',{revision:3,element:'inserts'},200);
 const edited=await json(route+'/versions/4');
 assert.deepEqual(edited.doc.layers,saved.layers.filter(row=>row.kind!=='sound'));
});
