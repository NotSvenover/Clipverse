'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {isDeepStrictEqual:same}=require('node:util');
const {key,kind}=require('./archive-service');
const {gather,plan}=require('./archive-callback');
const proof=require('./archive-file');
const recovery=require('./analysis-recovery');
const viewer=require('./viewer-check');
const makeError=()=>Error('De bron of selectie is gewijzigd. Eerdere clips blijven bewaard.');
function service({get,all,save,read,DATA,newJob,event,schedule,enqueue,render,check,recover,assemble,thumbnail,beforeJoin}){
 function search(id,own){
  const anchor=get(id,'source');
  if(!anchor?.radar?.scan)return;
  const record=get(key(anchor.radar.vod),kind);
  const windows=gather(anchor,record,get,read);
  if(windows.length<2)return;
  const clips=all('clip').filter(c=>c.sourceId!==own);
  const used=new Set(clips.map(c=>c.sourceId));
  const other=record.entries.filter(r=>used.has(r.sourceId)).map(r=>get(r.sourceId,'source'));
  for(const j of all('job'))if(j.callback?.vod===record.vod&&used.has(j.sourceId))other.push(get(j.sourceId,'source'));
  const result=plan(windows,clips,other);
  if(result&&viewer.qualify(result.pick))return result;
 }
 function verify(job){
  const result=search(job.callback.anchor,job.sourceId);
  if(!result||!same(result.callback,job.callback)||!same(result.options,job.options))throw makeError();
  return result;
 }
 function queue(id){
  const result=search(id);
  if(!result)return;
  const {callback,options}=result;
  if(all('job').some(j=>j.callback?.key===callback.key&&
     (['queued','running','paused','done'].includes(j.status)||j.clipIds?.length))||
     all('source').some(s=>s.callback?.key===callback.key))return;
  const job=newJob({type:'analyze',sourceId:crypto.randomUUID(),callback,options});
  start(job);
  return job;
 }
 // Either neighbour can finish first. Reconsider later owners only when
 // there is a contiguous chain and the new proof falls within its horizon.
 function onComplete(s){
  const start=s?.radar?.scan;
  if(!start||!['full','gaps'].includes(s.radar.mode))return;
  const record=get(key(s.radar.vod),kind);
  if(!record?.entries)return;
  const ready=record.entries.filter(r=>r.scan?.start>=start.start&&r.scan.start<=start.end+756&&
   get(r.jobId,'job')?.status==='done');
  for(const entry of ready)queue(entry.sourceId);
 }
 function start(job){
  const existing=get(job.sourceId,'source');
  schedule(job,async signal=>{
   job.status='running';job.started??=new Date().toISOString();
   event(job,'Terugkerend moment','Eerdere uitspraken met de afloop vergelijken.');
   const saved=verify(job),{callback}=job;
   let source=get(job.sourceId,'source');
   if(existing){
    if(!same(existing,source)||!same(source.callback,callback)||source.private||source.privacyReview||
       source.trashedAt||source.sensitive||source.locked||source.manual||source.protected||
       !proof.unchanged(fs.statSync(source.file),source.callbackIdentity,source.sha256))throw makeError();
    recovery.matchSource(job,source);
    await recover(job,source,signal);
   }else{
    if(source)throw makeError();
    if(!await beforeJoin(saved,signal)){
     job.status='done';job.highlights=0;
     event(job,'Geen extra moment','De webcam was niet in alle pogingen herkenbaar.',100);
     return;
    }
    const file=path.join(DATA,'uploads',job.sourceId+'.mp4');
    const first=saved.pieces[0].source;
    event(job,'Bronstukken verbinden','Beeld en geluid op de overgangen controleren.');
    check();
    const media=await assemble(saved.pieces,file,signal,check);
    const created=fs.statSync(file);
    let committed=false;
    try{
     const digest=crypto.createHash('sha256');
     for await(const chunk of fs.createReadStream(file,{signal}))digest.update(chunk);
     const sha256=digest.digest('hex'),identity=proof.identity(created,sha256);
     if(!proof.unchanged(fs.statSync(file),identity,sha256)||get(job.sourceId,'source'))throw makeError();
     verify(job);
     signal.throwIfAborted();
     source={id:job.sourceId,file,media,sha256,callbackIdentity:identity,callback,platform:'Twitch',
      name:first.creator+' · Terugkerend moment · '+Math.floor(callback.from)+'s.mp4',
      attributionUrl:first.attributionUrl,broadcastId:first.broadcastId,creator:first.creator,
      breaks:saved.regions,created:new Date().toISOString(),transcript:saved.rows,transcriptJobId:job.id};
     save('source',source);
     committed=true;
    }finally{
     // Only roll back the file reserved by this job. Never touch a
     // parent window, pre-existing path or a file that has been replaced.
     if(!committed&&!get(job.sourceId,'source')){
      const current=fs.lstatSync(file,{throwIfNoEntry:false});
      if(current?.isFile()&&proof.stamp(current)===proof.stamp(created))await fs.promises.rm(file);
     }
    }
    recovery.matchSource(job,source);
    await thumbnail(source);
    save('source',source);
   }
   job.breaks=saved.regions;
   const run=async()=>{
    signal.throwIfAborted();
    verify(job);
    if(!same(source,get(source.id,'source'))||!proof.unchanged(fs.statSync(source.file),source.callbackIdentity,source.sha256))throw makeError();
    await render([saved.pick],job,source,job.options,signal,[],1,false,saved.rows);
   };
   if(existing)await enqueue(run,job.id);
   else await run();
   job.highlights=job.clipIds.length;job.status='done';
   event(job,job.highlights?'Gereed':'Geen extra moment',job.highlights?
    'Eerdere pogingen en de afloop samengevoegd.':'Geen veilige camerauitsnede of afgerond verhaal gevonden.',100);
  },!existing);
 }
 return {queue,start,onComplete};
}
module.exports={service};
