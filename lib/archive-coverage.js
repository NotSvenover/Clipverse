'use strict';
const fs=require('node:fs');
const {version,clip,valid,union,duration,missing}=require('./archive');

function matches(source,ref,id,stat=fs.statSync){
 const r=source?.radar;
 if(!r||r.version!==version||ref.version!==version||r.vod!==id||!valid(r.scan)||
    source.trashedAt||source.temporary||source.id!==ref.sourceId||!source.file||
    !source.sha256||source.sha256!==ref.sha256||source.sha256!==r.identity?.sha256)return false;
 try{
  const {size,mtimeMs}=stat(source.file);
  return size===r.identity.size&&mtimeMs===r.identity.mtimeMs;
 }catch{return false}
}
const busy=job=>['queued','running','paused'].includes(job?.status);
function transcript(source,job,get){
 if(source.transcriptJobId===job.id&&Array.isArray(source.transcript))return source.transcript;
 const lines=[];
 // Long jobs keep blocks keyed by the source-second offset (see analyze).
 for(let i=0;i<Math.min(16,job.checkpoint?.blocks||0);i++){
  const block=get(job.id+'-transcript-'+i*150,'transcript');
  if(block?.sourceId===source.id&&block.jobId===job.id)lines.push(...block.segments);
 }
 return lines;
}
function coverage(record,{get,stat,rendered=()=>true},range=record.range){
 const stages={media:[],speech:[],visual:[],review:[],render:[],rejected:[],pending:[],failed:[],stale:[]};
 const reusable=[],windows=[];
 for(const ref of record.entries||[]){
  const source=get(ref.sourceId,'source');
  if(!matches(source,ref,record.vod,stat)){
   if(valid(ref.scan))stages.stale.push(ref.scan);
   continue;
  }
  const r=source.radar,core=r.scan,origin=r.origin;
  const job=get(ref.jobId,'job');
  const media={start:origin,end:r.mediaEnd};
  const absolute=x=>clip({start:x.start+origin,end:x.end+origin},media);
  stages.media.push(media);
  const own=job?.sourceId===source.id&&job.archiveVersion===version;
  const inspected=own&&job.status==='done'&&job.radarAudit&&job.analysisSeconds>=source.media.duration-.001;
  let state;
  if(inspected){
   stages.review.push(core);
   // A completed sparse visual pass is distinct from a frame-by-frame review.
   stages.visual.push(core);
   stages.speech.push(...transcript(source,job,get).filter(valid).map(absolute));
   if(!job.clipIds.length)stages.rejected.push(core);
   for(const id of job.clipIds){
    const c=get(id,'clip');
    if(c?.sourceId!==source.id||c.trashedAt||!c.export||c.export.revision!==c.revision||!rendered(c))continue;
    stages.render.push(...(c.segments?.length?c.segments:[c]).filter(valid).map(absolute));
   }
   state=job.clipIds.length?'reviewed':'rejected';
  }else if(own&&busy(job)){
   stages.pending.push(core);state='pending';
  }else{
   stages.failed.push(core);state='failed';
   if(valid(clip(core,range)))reusable.push({source,job:own?job:null,ref});
  }
  windows.push({sourceId:source.id,jobId:ref.jobId,media,core,state,format:r.format,mode:r.mode});
 }
 const seconds={};
 for(const [key,spans] of Object.entries(stages)){
  stages[key]=union(spans,range);
  seconds[key]=duration(stages[key]);
 }
 const covered=union([...stages.review,...stages.pending],range);
 const gaps=missing(range,covered),mediaGaps=missing(range,stages.media);
 const state=stages.pending.length?'pending':!gaps.length&&record.mode!=='quick'?'complete':
  stages.review.length?'partial':'missing';
 return {report:{state,stages,seconds,gaps,mediaGaps,windows},covered,reusable};
}
function summary(record,dependencies,active=false){
 const {id,entries,...row}=record;
 if(!active&&row.status==='fetching')row.status='interrupted';
 return {...row,...coverage(record,dependencies).report};
}
module.exports={matches,coverage,summary,busy,transcript};
