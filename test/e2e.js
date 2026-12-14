// Run with a fresh local server: node test/e2e.js [--asr] [--long]
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const ingest=require('../lib/ingest');
const {probe,run,overlap}=require('../lib/media');
const {randomUUID}=require('node:crypto');
let base,server,db;
process.env.CLIPVERSE_TEST_RUN='viral-qa-'+randomUUID();
const outputDir=path.resolve('test-output',process.env.CLIPVERSE_TEST_RUN);
async function request(url,options){const r=await fetch(base+url,options);const data=await r.json();if(!r.ok)throw Error(JSON.stringify(data));return data;}
const post=(url,body)=>request(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
async function wait(id){const deadline=Date.now()+20*60*1000;while(Date.now()<deadline){const s=await request('/api/state');const j=s.jobs.find(j=>j.id===id);if(j.status==='failed')throw Error(j.error);if(j.status==='done')return {state:s,job:j};await new Promise(r=>setTimeout(r,1500));}throw Error('Test timeout');}
(async()=>{
 if(process.argv.includes('--asr')){
  const {env}=await import('@huggingface/transformers');
  env.allowRemoteModels=false;
 }
 const app=require('../server');
 db=app.db;
 await new Promise((resolve,reject)=>{
  server=app.app.listen(0,'127.0.0.1',resolve);
  server.once('error',reject);
 });
 base='http://127.0.0.1:'+server.address().port;
 const long=process.argv.includes('--long');
 let file=path.resolve('test-output/apollo.webm');
 if(long){
  const extended=path.join(outputDir,'apollo-extended.mp4');
  await run(['-i',file,'-vf','tpad=stop_mode=clone:stop_duration=250','-af','apad','-t','300',
   '-c:v','libx264','-preset','ultrafast','-c:a','aac',extended]);
  file=extended;
 }
 const info=await probe(file),start=Date.now();
 const form=new FormData();form.append('video',await fs.openAsBlob(file),path.basename(file));
 form.append('rights','licensed');form.append('owner','NASA');form.append('evidence','Informatieve lokale technische test. Bron https://svs.gsfc.nasa.gov/10451 ; geen endorsement of commerciele vrijgave.');

 let source;
 const preset=process.argv.includes('--link')?'auto':process.argv.includes('--context')?'context':process.argv.includes('--speaker')?'speaker':'viral-streamer';
 const multi=process.argv.includes('--multi');
 const signals=multi?{chat:Array.from({length:57},(_,i)=>[19,43].includes(i)?20:0)}:undefined;
 const options={preset,signals,asr:process.argv.includes('--asr'),language:'en',duration:15,threshold:20};
 let j;
 if(process.argv.includes('--link')){
  const url='https://www.youtube.com/watch?v=FlpstXNjImY';
  const restore={inspect:ingest.inspect,download:ingest.download};
  ingest.inspect=async()=>({meta:{...ingest.recognize(url),originalUrl:url,title:'Apollo',liveStatus:'video'},raw:{}});
  ingest.download=async(meta,dir)=>{
   const target=path.join(dir,'fixture.webm');
   await fs.promises.copyFile(file,target);
   return target;
  };
  try{
   j=await post('/api/urls/generate',{...options,preset:'auto',range:'auto',language:'auto',url});
   const result=await wait(j.id);
   source=result.state.sources.find(s=>s.id===result.job.sourceId);
   assert.equal(result.job.prepareOnly,false);
   assert.ok(result.state.clips.filter(c=>c.sourceId===source.id).every(c=>c.captionProfile==='dynamic'));
  }finally{Object.assign(ingest,restore);}
 }else{
  source=await request('/api/sources',{method:'POST',body:form});
  j=await post(`/api/sources/${source.id}/analyze`,options);
 }
 if(long){
  let early=false;
  for(let attempt=0;attempt<2400;attempt++){
   const snapshot=await request('/api/state');
   const job=snapshot.jobs.find(job=>job.id===j.id);
   if(job.status==='failed')throw Error(job.error);
   if(job.status==='done')break;
   if(snapshot.clips.some(clip=>clip.sourceId===source.id&&clip.export)){early=true;break;}
   await new Promise(resolve=>setTimeout(resolve,100));
  }
  assert.ok(early,'Verwacht een gevalideerde export terwijl het volgende venster nog loopt.');
 }
 const {state,job}=await wait(j.id);const clips=state.clips.filter(c=>c.sourceId===source.id);assert.ok(clips.length,'Echte bron moet kandidaten leveren');
 assert.ok(clips.every(clip=>clip.preset===preset && (preset!=='context'||clip.export.layout==='blur') && (['viral-streamer','auto'].includes(preset)||clip.emphasis&&clip.hook) && ['track','blur'].includes(clip.export.layout)));
 if(multi)for(const clip of clips){
  const qc=await run(['-v','error','-i',path.join(outputDir,'api','exports',clip.export.file),'-f','null','-']);assert.equal(qc.log.trim(),'');
 }
 if(multi)assert.ok(clips.length>=2,'Meerdere afzonderlijke momenten verwacht');
 for(const clip of clips){
  assert.ok(clip.score>=0&&clip.score<=100);
  assert.equal(new Set(clip.titles).size,3);
  assert.equal(clip.missing.includes('publieksreacties'),!multi);
  assert.ok(clip.evidence.every(item=>item.time>=clip.start&&item.time<clip.end));
 }
 for(const c of clips)for(const b of clips)if(c!==b)assert.ok(overlap(c,b)<=.35);
 const c=clips[0];assert.equal(c.export.media.width,1080);assert.equal(c.export.media.height,1920);
 const invalid=await fetch(base+`/api/clips/${c.id}`,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({start:-1,end:5,captions:[]})});assert.equal(invalid.status,400);
 const foreign=await fetch(base+'/api/state',{headers:{Origin:'https://example.com'}});assert.equal(foreign.status,403);
 let r=await fetch(base+`/api/clips/${c.id}/download`);assert.equal(r.status,200);const out=path.resolve(outputDir,'export.mp4');fs.writeFileSync(out,Buffer.from(await r.arrayBuffer()));
 const qc=await run(['-v','error','-i',out,'-f','null','-']);assert.equal(qc.log.trim(),'');
 const body={...c,start:c.start,end:Math.min(c.start+5,info.duration),captions:[{start:c.start,end:Math.min(c.start+3,info.duration),text:'Captioncorrectie: één kleine stap.'}],color:'FFFFFF',layout:'viral',review:'approved',hook:'Apollo 11 on the Moon',safeZone:'shorts',emphasis:true};
 const updated=await request(`/api/clips/${c.id}`,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});assert.equal(updated.revision,2);assert.equal(updated.hook,body.hook);assert.equal(updated.safeZone,'shorts');assert.equal(updated.emphasis,true);
 r=await fetch(base+`/api/clips/${c.id}/download`);assert.equal(r.status,409);
 const exp=await post(`/api/clips/${c.id}/export`,{});const revised=(await wait(exp.id)).state.clips.find(clip=>clip.id===c.id);assert.equal(revised.export.revision,2);assert.ok(Array.isArray(revised.export.warnings));
 r=await fetch(base+`/api/clips/${c.id}/download`);assert.equal(r.status,200);
 fs.writeFileSync(path.join(outputDir,'editor.mp4'),Buffer.from(await r.arrayBuffer()));
 const report={date:new Date().toISOString(),fixture:{file,bytes:fs.statSync(file).size,...info},sourceId:source.id,asr:process.argv.includes('--asr'),analysisSeconds:job.analysisSeconds,totalSeconds:(Date.now()-start)/1000,clips:clips.map(c=>({id:c.id,start:c.start,end:c.end,score:c.score,weightUsed:c.weightUsed,confidence:c.confidence,components:c.components,semantic:c.semantic,evidence:c.evidence,missing:c.missing,titles:c.titles,categories:c.categories,export:c.export})),checks:[...(long?['export vóór voltooiing analyse']:[]),'upload','analyse','overlapfilter','1080x1920','decode zonder fouten','ongeldige trim geweigerd','vreemde origin geweigerd','captioncorrectie','revisieverhoging','oude download geweigerd','herexport','download'],accuracy:'Niet gemeten: geen gelabelde highlightset',subtitleWER:'Niet gemeten: geen referentietranscript'};
 fs.writeFileSync(`${outputDir}/e2e${report.asr?'-asr':''}.json`,JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(async()=>{
 if(server)await new Promise(resolve=>server.close(resolve));
 db?.close();
});

