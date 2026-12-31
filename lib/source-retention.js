'use strict';
// A full online import is disposable only if *this* release recorded the
// download and every result has a checked export and editable replacement.
// Neither a URL in historical metadata nor a filename is proof of ownership.
const fs=require('node:fs');
const path=require('node:path');
const {randomUUID,createHash}=require('node:crypto');
const {isDeepStrictEqual:same}=require('node:util');
const {clipBounds,rebaseClip}=require('./retained-clock');
const {retainMedia}=require('./retained-media');
const {usesSource}=require('./layers');
const {inspect}=require('./desktop-library');
const ingest=require('./ingest');
const pad=150,uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const receiptId=id=>'retain-download:'+id;
const journalId=id=>'retain-work:'+id;
const note={
 original:'Volledige download bewaard.',
 covered:'De vensters met 2½ min extra gebruiken vrijwel de hele video.',
 held:'De bron is nog in gebruik of er is iets aan de montage gewijzigd.',
 empty:'Geen volledige clip gevonden. Je kunt opnieuw zoeken.',
 checked:'Beeld en geluid gecontroleerd.',
 blocked:'De controle is niet afgerond.',
 space:'Te weinig vrije werkruimte voor de controle.',
 abort:'Het opruimen is onderbroken.',
 pending:'Bronstukken gecontroleerd. De volledige download is nog aanwezig.',
 verifying:'Bronstukken bewaren en beeld en geluid controleren…'
};
function guard(ok,reason='held'){
 if(!ok)throw Object.assign(Error(note[reason]),{retentionReason:reason});
}
function stamp(file){
 const stat=fs.lstatSync(file,{bigint:true});
 guard(stat.isFile()&&stat.nlink===1n&&stat.size>0n&&stat.size<=BigInt(Number.MAX_SAFE_INTEGER));
 return {key:[stat.dev,stat.ino,stat.birthtimeNs,stat.mtimeNs,stat.ctimeNs].join(':'),size:Number(stat.size)};
}
function rooted(dir,file,name){
 guard(name&&path.basename(name)===name&&file===path.join(dir,name)&&
  fs.lstatSync(dir).isDirectory()&&path.relative(fs.realpathSync.native(dir),fs.realpathSync.native(file))===name);
 return stamp(file);
}
function downloadKey(source){
 if(!source?.url||!source.originalUrl||source.retained||source.radar||source.archive||source.liveWindow||
    source.temporary||source.trashedAt||source.sha256||source.watermarkParent||source.protected||
    !['video','replay'].includes(source.liveStatus))return;
 try{
  const match=ingest.recognize(source.url),original=ingest.recognize(source.originalUrl);
  const supported=match.platform==='YouTube'&&match.kind==='video'||match.platform==='Twitch'&&match.kind==='vod';
  if(supported&&match.platform===source.platform&&match.kind===source.kind&&
     ingest.videoKey(match)===ingest.videoKey(original))return ingest.videoKey(match);
 }catch{}
}
function intervals(clips,duration){
 guard(Number.isFinite(duration)&&duration>0);
 const parts=[];
 const sorted=clips.map(clip=>{
  const bounds=clipBounds(clip);
  guard(clip.start>=0&&clip.end<=duration&&bounds.end<=duration+.001);
  // Context from the selector can extend beyond the actual edit. Keep it
  // inside the retained range without adding a second halo to that context.
  return {start:Math.max(0,Math.min(clip.start-pad,bounds.start)),
   end:Math.min(duration,Math.max(clip.end+pad,bounds.end)),ids:[clip.id]};
 }).sort((a,b)=>a.start-b.start);
 for(const part of sorted){
  const last=parts.at(-1);
  if(last&&part.start<=last.end){
   last.end=Math.max(last.end,part.end);
   last.ids.push(...part.ids);
  }else parts.push(part);
 }
 return parts;
}
function windowSource(source,part,index,total,lines,jobs){
 const {start,end,sourceId:id,file,media}=part;
 const spans=rows=>(rows||[]).filter(r=>r.end>start&&r.start<end).map(r=>({...r,
  start:Math.max(start,r.start)-start,end:Math.min(end,r.end)-start}));
 const signals=source.signals&&{hasChat:source.signals.hasChat,breaks:spans(source.signals.breaks),
  speakers:spans(source.signals.speakers),audience:(source.signals.audience||[])
   .filter(r=>r.time>=start&&r.time<end).map(r=>({...r,time:r.time-start}))};
 const transcript=lines.filter(r=>r.start>=start&&r.end<=end).map(r=>{
  const cue={...r,start:r.start-start,end:r.end-start};
  if(cue.sourceId===source.id)cue.sourceId=id;
  for(const key of ['spokenUntil','beforeCut'])if(Number.isFinite(cue[key]))cue[key]-=start;
  if(Array.isArray(r.words))cue.words=r.words.filter(w=>w.start>=start&&w.end<=end)
   .map(w=>({...w,start:w.start-start,end:w.end-start}));
  return cue;
 });
 // The full-length caption cache and remote URL use the original clock.
 // Keep provenance in originalUrl. Never fetch full-length cues for a part.
 const {url,localThumbnail,signals:previous,...base}=source;
 const label=total>1?'bronstuk '+(index+1)+' van '+total:'bronstuk';
 return {...base,id,file,name:source.name+' · '+label,media,duration:media.duration,signals,
  transcript,providerBreaks:spans(source.providerBreaks),
  breaks:spans([...(source.breaks||[]),...jobs.flatMap(j=>[...(j.breaks||[]),...(j.signals?.breaks||[])])]),
  retained:{origin:source.id,start,end,duration:source.media.duration,padding:pad,index:index+1,total}};
}
function verified(value,request,source){
 const {proof,media,start,end}=value;
 const hash=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);
 guard(proof?.version===1&&proof.method==='stream-copy'&&proof.requested.start===request.start&&
  proof.requested.end===request.end&&start>=0&&start<=request.start&&end>=request.end-1e-6&&
  Math.abs(start+media.duration-end)<.001&&media.width===source.media.width&&media.height===source.media.height&&
  media.audio===source.media.audio&&hash(proof.packets.video.sha256)&&proof.packets.video.count>0&&
  (!media.audio||hash(proof.packets.audio.sha256)&&proof.packets.audio.count>0)&&
  Array.isArray(proof.decoded)&&proof.decoded.length>=3&&proof.decoded.every(r=>hash(r.video)&&(!media.audio||hash(r.audio))),'blocked');
}
function transaction(db,fn){
 db.exec('BEGIN IMMEDIATE');
 try{const item=fn();db.exec('COMMIT');return item}
 catch(error){db.exec('ROLLBACK');throw error}
}
function create({db,DATA,get,save,disk,busy=()=>false,readLines=()=>[],copy=retainMedia,onError}){
 const uploads=path.join(DATA,'uploads'),exportsDir=path.join(DATA,'exports'),tmp=path.join(DATA,'tmp');
 const query=(sql,...args)=>db.prepare(sql).all(...args).map(row=>JSON.parse(row.body));
 const matching=(kind,id)=>query('SELECT body FROM records WHERE kind=? AND instr(body,?)>0 ORDER BY id',kind,id);
 const drop=(kind,id)=>db.prepare('DELETE FROM records WHERE id=? AND kind=?').run(id,kind);
 const active=new Set();
 const checkedFile=id=>path.join(uploads,id+'.mp4');
 function original(doc){
  guard(uuid.test(doc.sourceId)&&doc.version===1&&doc.id===receiptId(doc.sourceId));
  const file=checkedFile(doc.sourceId);
  guard(same(rooted(uploads,file,doc.sourceId+'.mp4'),doc.stamp));
  return file;
 }
 function track(source){
  const key=downloadKey(source);
  if(!key||!uuid.test(source.id)||source.file!==checkedFile(source.id))return false;
  try{
   const record={id:receiptId(source.id),version:1,sourceId:source.id,key,
    stamp:rooted(uploads,source.file,source.id+'.mp4'),created:source.created};
   // Never adopt a historical source or replace a prior receipt.
   if(get(source.id,'source')||get(record.id,'retention-download'))return false;
   save('retention-download',record);
   return true;
  }catch{return false}
 }
 // Record the specific player copy when Clipverse creates it. A matching
 // filename by itself never makes an existing file disposable.
 function trackProxy(source,file){
  const doc=get(receiptId(source.id),'retention-download');
  if(!doc||source.retained)return;
  try{
   const name=path.basename(file);
   guard(/^browser-tracks[0-9]+-/.test(name)&&name.endsWith('-'+source.id+'.mp4')&&
    file===path.join(tmp,name)&&source.file===original(doc));
   doc.proxy={name,stamp:rooted(tmp,file,name)};
   save('retention-download',doc);
  }catch{/* Leave the player copy untouched on uncertain ownership. */}
 }
 function jobsFor(doc){
  const jobs=query("SELECT body FROM records WHERE kind='job' AND (instr(body,?)>0 OR json_extract(body,'$.status') IN ('queued','running')) ORDER BY id",doc.sourceId);
  return jobs.filter(j=>{
   if(j.sourceId===doc.sourceId)return true;
   if(j.type!=='url'||!['queued','running'].includes(j.status))return false;
   try{return ingest.videoKey(ingest.recognize(j.url))===doc.key}catch{return false}
  });
 }
 function references(id){
  // Include trashed references, existing versions and inserts. They are
  // independently restorable even if no such object is currently on screen.
  guard(!db.prepare('SELECT 1 FROM editor_versions WHERE source=? LIMIT 1').get(id)&&
   !db.prepare('SELECT 1 FROM editor_insert_sources WHERE asset=? LIMIT 1').get(id));
  guard(!matching('source',id).some(item=>item.id!==id&&
   (item.file===checkedFile(id)||item.watermarkParent===id||item.parentId===id)));
  guard(!matching('mine-visibility',id).some(item=>item.hidden));
  const clips=matching('clip',id);
  guard(!clips.some(c=>usesSource(c,id)));
  return clips.filter(c=>c.sourceId===id);
 }
 function plan(doc,jobId){
  const id=doc.sourceId,source=get(id,'source');
  guard(source?.id===id&&source.created===doc.created&&downloadKey(source)===doc.key&&
   source.file===original(doc)&&same(get(doc.id,'retention-download'),doc)&&!busy(source,jobId));
  const jobs=jobsFor(doc);
  guard(jobs.some(j=>j.id===jobId&&!j.prepareOnly)&&jobs.every(j=>j.sourceId===id&&j.status==='done'&&
   ['analyze','url'].includes(j.type)&&!j.error&&!j.monitorId&&!j.privacyReview&&!j.sensitive));
  const analyses=jobs.filter(j=>!j.prepareOnly);
  const clips=references(id);
  guard(clips.length,'empty');
  const ids=new Set(clips.map(c=>c.id));
  const used=analyses.flatMap(j=>j.clipIds);
  guard(used.length===clips.length&&new Set(used).size===used.length&&used.every(key=>ids.has(key)));
  const outputs=[];
  for(const clip of clips){
   for(const layer of clip.layers||[])if(layer.kind==='detail')guard(require('./context-video').read(layer.assetId,get));
   guard(uuid.test(clip.id)&&analyses.some(j=>j.id===clip.analysisJobId&&j.clipIds.includes(clip.id)));
   const asset=clip.export,receipt=get('delivery-file:'+clip.id+':1','delivery-file');
   const name='clip-'+clip.id+'-1.mp4',file=path.join(exportsDir,name);
   guard(asset?.file===name&&asset.artifact&&asset.delivery?.token&&asset.delivery.clipId===clip.id&&
    receipt?.file===name&&receipt.token===asset.delivery.token&&receipt.artifact===asset.artifact&&
    /^[0-9a-f]{64}$/.test(receipt.sha256)&&receipt.size>0);
   const pin=rooted(exportsDir,file,name);
   guard(receipt.size===pin.size);
   outputs.push({file,receipt,pin});
  }
  const spans=intervals(clips,source.media.duration);
  guard(!(spans.length===1&&spans[0].start===0&&spans[0].end>=source.media.duration),'covered');
  const fingerprint=digest({source,jobs,clips,outputs});
  return {source,clips,jobs,outputs,spans,fingerprint};
 }
 function setState(jobIds,state,message,values={}){
  for(const id of jobIds){
   const job=get(id,'job');
   if(job?.status==='done'){
    job.storageResult={state,message,...values};
    save('job',job);
   }
  }
 }
 function partPin(part){
  guard(uuid.test(part.sourceId));
  return rooted(uploads,checkedFile(part.sourceId),part.sourceId+'.mp4');
 }
 function discard(work){
  // Only release staged files whose exact identity we obtained after
  // verification. Unknown files never become cleanup targets.
  guard(work.state==='copying'&&work.id===journalId(work.origin)&&same(get(work.id,'retention-work'),work));
  for(const part of work.parts){
   guard(!get(part.sourceId,'source')&&part.sourceId!==work.origin);
   if(!fs.existsSync(checkedFile(part.sourceId)))continue;
   guard(same(partPin(part),part.stamp));
   fs.unlinkSync(checkedFile(part.sourceId));
  }
  setState([work.jobId],'kept',note.abort+' '+note.original);
  drop('retention-work',work.id);
 }
 function release(work){
  // COMMIT has already switched every clip. Recovery can reach this point
  // after a crash, so verify all source, clip and export identities again.
  transaction(db,()=>{
   const doc=get(receiptId(work.origin),'retention-download');
   guard(work.state==='linked'&&work.id===journalId(work.origin)&&same(get(work.id,'retention-work'),work)&&
    doc?.sourceId===work.origin&&same(doc,work.download)&&work.parts.length>0&&
    !get(work.origin,'source')&&!references(work.origin).length&&!jobsFor(doc).length);
   let retainedBytes=0;
   for(const part of work.parts){
    const current=get(part.sourceId,'source');
    guard(current?.retained?.origin===work.origin&&current.file===checkedFile(part.sourceId)&&
     same(partPin(part),part.stamp)&&digest(current)===part.sourceHash&&part.clips.length>0);
    retainedBytes+=part.stamp.size;
    for(const clip of part.clips){
     const current=get(clip.id,'clip');
     guard(current?.sourceId===part.sourceId&&digest(current)===clip.hash);
     const name='clip-'+clip.id+'-1.mp4';
     guard(same(rooted(exportsDir,path.join(exportsDir,name),name),clip.exportStamp));
    }
   }
   const bytes=doc.stamp.size-retainedBytes;
   guard(bytes>0);
   const file=checkedFile(work.origin);
   if(fs.existsSync(file)){
    guard(original(doc)===file);
    fs.unlinkSync(file);
   }else{
    // An interrupted release may have removed the download before the
    // bookkeeping transaction completed. Never interpret access denial as absence.
    try{fs.lstatSync(file);guard(false)}catch(e){if(e.code!=='ENOENT')throw e}
   }
   let freed=bytes;
   if(doc.proxy){
    try{
     const {name,stamp:pin}=doc.proxy,cache=path.join(tmp,name);
     guard(/^browser-tracks[0-9]+-/.test(name)&&name.endsWith('-'+doc.sourceId+'.mp4')&&
      same(rooted(tmp,cache,name),pin));
     fs.unlinkSync(cache);
     freed+=pin.size;
    }catch{/* A locked or changed player copy is independent of the edits. */}
   }
   const count=work.parts.length;
   const amount=freed<1e6?Math.floor(freed/1000)+' kB':freed<1e9?Math.floor(freed/1e6)+' MB':(freed/1e9).toFixed(2).replace('.',',')+' GB';
   setState(work.jobIds,'saved',amount+' vrijgemaakt. '+count+(count===1?' bronstuk':' bronstukken')+
    ' bewaard, inclusief maximaal 2½ min extra aan beide kanten. '+note.checked,{bytes:freed,count});
   drop('retention-download',doc.id);
   drop('retention-work',work.id);
  });
 }
 function link(work,planBefore,parts,signal){
  transaction(db,()=>{
   signal?.throwIfAborted();
   const {source,jobs,clips,outputs,fingerprint}=plan(work.download,work.jobId);
   guard(fingerprint===planBefore.fingerprint&&same(get(work.id,'retention-work'),work));
   const next=structuredClone(work),ids=parts.map(p=>p.sourceId);
   const lines=source.transcript?.length?source.transcript:readLines(source);
   let count=0;
   for(const [index,part] of parts.entries()){
    const entry=next.parts[index];
    guard(entry.sourceId===part.sourceId&&same(partPin(entry),entry.stamp)&&
     !db.prepare('SELECT 1 FROM records WHERE id=?').get(part.sourceId));
    const updated=windowSource(source,part,index,parts.length,lines,jobs);
    save('source',updated);
    entry.sourceHash=digest(updated);
    entry.clips=[];
    for(const id of part.ids){
     const n=clips.findIndex(c=>c.id===id);
     guard(n!==-1);
     const clip=rebaseClip(clips[n],part);
     if(clip.inputMedia)clip.inputMedia=part.media;
     save('clip',clip);
     entry.clips.push({id,hash:digest(clip),exportStamp:outputs[n].pin});
     count++;
    }
   }
   guard(count===clips.length);
   for(const job of jobs){
    const related=parts.filter(p=>job.clipIds.some(id=>p.ids.includes(id))).map(p=>p.sourceId);
    // Historical scan totals, trace and checkpoint stay on the origin clock.
    // Never use a partial file as a restart point for a completed scan.
    const retainedSourceIds=related.length?related:ids;
    save('job',{...job,sourceId:retainedSourceIds[0],retainedSourceIds,originSourceId:source.id});
   }
   next.jobIds=jobs.filter(j=>!j.prepareOnly).map(j=>j.id);
   setState(next.jobIds,'pending',note.pending);
   next.state='linked';
   guard(drop('source',source.id).changes===1);
   save('retention-work',next);
   signal?.throwIfAborted();
  });
 }
 async function finish(job,signal){
  if(!job||job.status!=='done'||!['url','analyze'].includes(job.type)||job.prepareOnly||!uuid.test(job.sourceId))return;
  const origin=job.sourceId,doc=get(receiptId(origin),'retention-download');
  if(!doc||active.has(origin)||get(journalId(origin),'retention-work'))return;
  active.add(origin);
  const work={version:1,id:journalId(origin),origin,download:doc,state:'copying',jobId:job.id,parts:[]};
  let linked=false;
  try{
   signal?.throwIfAborted();
   guard(same(doc.sourceId,origin));
   setState([job.id],'checking',note.verifying);
   const before=plan(doc,job.id);
   const {source,spans,outputs}=before,parts=[];
   for(const {file,receipt,pin} of outputs){
    signal?.throwIfAborted();
    const validated=await inspect(file,receipt);
    guard(validated.mp4&&validated.sha256===receipt.sha256&&same(stamp(file),pin),'blocked');
   }
   save('retention-work',work);
   let bytes=0;
   for(const span of spans){
    signal?.throwIfAborted();
    disk.check(Math.ceil((span.end-span.start)/source.media.duration*doc.stamp.size));
    const sourceId=randomUUID(),file=checkedFile(sourceId);
    const result=await copy({file:original(doc),output:file,start:span.start,end:span.end,media:source.media,signal});
    const pin=partPin({sourceId});
    work.parts.push({sourceId,stamp:pin});
    save('retention-work',work);
    verified(result,span,source);
    const handle=fs.openSync(file,'r+');
    try{fs.fsyncSync(handle)}finally{fs.closeSync(handle)}
    guard(same(stamp(file),pin),'blocked');
    parts.push({sourceId,file,ids:span.ids,...result});
    bytes+=pin.size;
    guard(bytes<doc.stamp.size,'covered');
   }
   signal?.throwIfAborted();
   link(work,before,parts,signal);
   linked=true;
   release(get(work.id,'retention-work'));
  }catch(error){
   onError?.(error);
   // A cleanup error must never fail or retry a successful clip export.
   const staged=get(work.id,'retention-work');
   if(linked||staged?.state==='linked')return;
   if(staged?.state==='copying'&&staged.jobId===job.id){
    try{discard(staged)}catch{}
   }
   const reason=signal?.aborted?'abort':error.code==='CLIPVERSE_STORAGE'?'space':error.retentionReason||'blocked';
   setState([job.id],'kept',note[reason]+' '+note.original,{reason});
  }finally{active.delete(origin)}
 }
 function recover(){
  for(const work of query("SELECT body FROM records WHERE kind='retention-work'")){
   if(active.has(work.origin)||work.version!==1)continue;
   try{
    if(work.state==='copying')discard(work);
    if(work.state==='linked')release(work);
   }catch{/* Leave both files when a post-crash identity cannot be verified. */}
  }
  for(const job of query("SELECT body FROM records WHERE kind='job' AND json_extract(body,'$.storageResult.state')='checking'")){
   if(!active.has(job.sourceId))setState([job.id],'kept',note.abort+' '+note.original);
  }
 }
 return {track,trackProxy,finish,recover};
}
module.exports={create,intervals,downloadKey};
