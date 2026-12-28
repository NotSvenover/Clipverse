'use strict';
// Supply a local, spoken English fixture in CLIPVERSE_SPEECH_FIXTURE.
// Only provider-facing metadata, bytes and missing captions are simulated.
// The actual local app, decoder, ASR and DB run in an empty offline project.
const assert=require('node:assert/strict');
const fs=require('node:fs/promises'),path=require('node:path');
const {randomUUID}=require('node:crypto'),{once}=require('node:events');
const {setTimeout:pause}=require('node:timers/promises');
const file=process.env.CLIPVERSE_SPEECH_FIXTURE;
assert.ok(file&&path.isAbsolute(file),'Set CLIPVERSE_SPEECH_FIXTURE to local English speech (at least 12 seconds).');
const run='new-upload-'+randomUUID();
Object.assign(process.env,{CLIPVERSE_TEST_RUN:run,CLIPVERSE_OFFLINE:'1',CLIPVERSE_CPU_ONLY:'1',CLIPVERSE_PARAKEET:'1',
 HF_HUB_OFFLINE:'1',OMP_NUM_THREADS:'1',OPENBLAS_NUM_THREADS:'1'});
const get=global.fetch;
let host;
global.fetch=(url,...options)=>{
 if(!host||!String(url).startsWith(host))throw Error('No external network in this test');
 return get(url,...options);
};
const ingest=require('../lib/ingest'),media=require('../lib/media');
const {db,createServer}=require('../server');
const server=createServer(),root=path.resolve('test-output',run,'api');
const fresh='Abcdefghy01',old='Defghijkl02',next='Abcdefghy03';
const canonical=id=>'https://www.youtube.com/watch?v='+id;
const signal=AbortSignal.timeout(150000);
const dbRead=(kind,id)=>JSON.parse(db.prepare('SELECT body FROM records WHERE kind=? AND id=?').get(kind,id).body);
let transfers=0,probes=0,captions=0;
async function api(route,body){
 const res=await fetch(host+route,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body),signal});
 const json=await res.json();assert.ok(res.ok,JSON.stringify(json));return json;
}
async function main(){
 assert.equal(media.scratchDirectory(),path.join(root,'tmp'));
 assert.equal(path.resolve(db.prepare('PRAGMA database_list').get().file),path.join(root,'clipverse.sqlite'));
 assert.equal(db.prepare('SELECT count(*) n FROM records').get().n,0);
 server.listen(0,'127.0.0.1');await once(server,'listening');
 host='http://127.0.0.1:'+server.address().port+'/api/';
 const fixture=path.join(root,'test.mp4');
 await media.run(['-i',file,'-t','12','-vf','fps=12,scale=320:180','-map','0:V:0','-map','0:a:0',
  '-c:v','libx264','-preset','ultrafast','-threads','1','-c:a','aac',fixture],undefined,undefined,undefined,signal);
 let uploads=[fresh];
 ingest.archive=async(handle,signal,{kind,seen})=>{
  const available=[...uploads,...uploads,old,'Abcdefghy04','Abcdefghy05'].map(id=>({
   id,title:'Test '+id,duration:12,live_status:id===old?'was_live':id.endsWith('04')?'is_upcoming':'not_live',
   availability:id.endsWith('05')?'private':'public'}));
  return ingest.youtubeEntries(available,kind,seen);
 };
 ingest.inspect=async url=>{
  probes++;
  return {meta:{...ingest.recognize(url),originalUrl:url,title:'New upload',creator:'Test',duration:12,liveStatus:'video'},raw:{}};
 };
 ingest.download=async(meta,dir,signal,progress)=>{
  transfers++;progress(0);
  await pause(120,undefined,{signal});
  const target=path.join(dir,'source.mp4');
  await fs.copyFile(fixture,target);progress(100);return target;
 };
 ingest.youtubeCaptions=async()=>{captions++;throw Object.assign(Error('no English subtitle file'),{code:'ENOENT'})};
 const list=(kind='videos',includeSeen=false)=>api('radar/youtube',{handle:'@sample',kind,limit:10,includeSeen});
 assert.deepEqual((await list('streams')).map(r=>r.url),[canonical(old)]);
 assert.deepEqual((await list()).map(r=>r.url),[canonical(fresh)]);
 const opts={preset:'viral-streamer',range:'story',selection:'1',asr:true,language:'en',humorOnly:true,threshold:100};
 const first=await api('urls/generate',{...opts,url:'https://youtu.be/'+fresh});
 const second=await api('urls/generate',{...opts,url:canonical(fresh)+'&t=4'});
 assert.equal(first.id,second.id);
 assert.equal((await list('videos',true))[0].queued,true);
 let row;
 do{
  await pause(175,undefined,{signal});
  row=dbRead('job',first.id);
 }while(['running','queued'].includes(row.status));
 assert.equal(row.status,'done',row.error);
 const source=dbRead('source',row.sourceId);
 assert.equal(transfers,1);assert.equal(probes,1);assert.equal(captions,1);
 assert.ok(row.events.some(e=>e.stage==='Momentselectie'));
 assert.ok(row.events.some(e=>e.stage==='Beeld en audio'));
 assert.ok(row.events.some(e=>e.stage==='Transcriptie'));
 assert.ok(row.checkpoint.transcriptCount>0);
 assert.equal(source.transcriptJobId,first.id);
 assert.ok(source.transcript.some(s=>s.end>s.start&&s.text.trim()));
 assert.ok(row.analysisSeconds>=11.9);
 uploads=[next,fresh];
 assert.deepEqual((await list()).map(r=>r.url),[canonical(next)]);
 const found=await list('videos',true);
 assert.equal(found.filter(r=>r.processed).length,1);
 assert.equal(found.find(r=>r.processed).url,canonical(fresh));
 assert.equal(found.some(r=>r.queued),false);
 console.log(JSON.stringify({run,transfers,probes,missingCaptions:captions,cues:row.checkpoint.transcriptCount,seconds:row.analysisSeconds,next:(await list()).length}));
}
main().catch(e=>{console.error(e);process.exitCode=1}).finally(async()=>{
 if(server.listening){server.closeAllConnections();await new Promise(r=>server.close(r))}
 db.close();global.fetch=get;
});
