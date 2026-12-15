const assert=require('node:assert/strict');
const path=require('node:path');
const fs=require('node:fs/promises');
const {randomUUID}=require('node:crypto');
const {setTimeout:pause}=require('node:timers/promises');
process.env.CLIPVERSE_TEST_RUN='caption-api-'+randomUUID();
process.env.CLIPVERSE_CPU_ONLY='1';
const media=require('../lib/media');
const {app,db}=require('../server');

async function run(){
 const dir=media.scratchDirectory();
 const file=path.join(dir,'source.mp4');
 await media.run(['-f','lavfi','-i','testsrc2=s=480x270:r=12','-f','lavfi','-i','anullsrc=r=16000:cl=mono',
  '-t','2','-c:v','libx264','-c:a','aac',file],undefined,undefined,undefined,undefined,true);
 const info=await media.probe(file);
 const sourceId=randomUUID(),id=randomUUID(),created=new Date().toISOString();
 const store=db.prepare('INSERT INTO records VALUES (?,?,?)');
 const clip={id,sourceId,start:0,end:2,created,revision:1,layout:'fit',captions:[],title:'Fixture'};
 store.run(sourceId,'source',JSON.stringify({id:sourceId,file,media:info,created,name:'Fixture',
  transcript:[{start:0,end:1,text:'Oud transcript'}]}));
 store.run(id,'clip',JSON.stringify(clip));
 const server=app.listen(0,'127.0.0.1');
 try{
  await new Promise((resolve,reject)=>{server.once('listening',resolve);server.once('error',reject);});
  const base='http://127.0.0.1:'+server.address().port,route='/api/clips/'+id;
  const request=(endpoint,method='GET',body)=>fetch(base+endpoint,{method,
   headers:body?{'Content-Type':'application/json'}:undefined,body:body?JSON.stringify(body):undefined});
  const patch=await request(route,'PATCH',{...clip,layout:'headline',hook:'Bekijk deze wending',hookEnabled:true,
   hookAccent:'wending',captions:[{start:.2,end:1.75,text:'Handmatig gecorrigeerd.',manual:true}]});
  assert.equal(patch.status,200);
  const updated=await patch.json();
  assert.equal(updated.hookAccent,'wending');
  assert.equal((await request(route+'/transcribe','POST',{revision:1})).status,409);
  const renewal=await request(route+'/transcribe','POST',{revision:2,language:'nl'});
  assert.equal(renewal.status,200);
  assert.deepEqual((await renewal.json()).captions,[]);
  async function render(kind,asset){
   const response=await request(route+'/'+kind,'POST',{revision:2});
   assert.equal(response.status,202);
   const {id:jobId}=await response.json();
   for(let i=0;i<100;i++){
    const state=await (await request('/api/state')).json();
    const job=state.jobs.find(item=>item.id===jobId);
    if(job?.status==='failed')throw Error(job.error);
    if(job?.status==='done'){
     const video=await request(route+'/'+asset);
     assert.equal(video.status,200);
     const target=path.join(dir,kind+'.mp4');
     await fs.writeFile(target,Buffer.from(await video.arrayBuffer()));
     return (await media.run(['-i',target,'-map','0:v:0','-f','framemd5','pipe:1'])).data.toString();
    }
    await pause(100);
   }
   throw Error('Render duurde te lang.');
  }
  assert.equal(await render('preview','proof'),await render('export','video'));
  console.log('Revisiecontrole, verouderde cache omzeild en identieke controlepreview/exportframes.');
 }finally{await new Promise(resolve=>server.close(resolve));}
}
run().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>db.close());
