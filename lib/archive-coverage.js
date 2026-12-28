'use strict';
const fs=require('node:fs');
const {unchanged}=require('./archive-file');
const {version,clip,valid,union,duration,missing}=require('./archive');

function matches(source,ref,id,stat=fs.statSync){
 const r=source?.radar;
 if(!r||r.version!==version||ref.version!==version||r.vod!==id||!valid(r.scan)||
    !valid(ref.scan)||ref.scan.start!==r.scan.start||ref.scan.end!==r.scan.end||
    !Number.isFinite(r.origin)||r.origin<0||!Number.isFinite(r.mediaEnd)||
    r.scan.start<r.origin||r.scan.end>r.mediaEnd||!Number.isFinite(source.media?.duration)||
    r.mediaEnd>r.origin+source.media.duration+.001||
    r.start!=null&&r.start!==r.scan.start-r.origin||r.end!=null&&r.end!==r.scan.end-r.origin||
    source.trashedAt||source.temporary||source.id!==ref.sourceId||!source.file||
    !source.sha256||source.sha256!==ref.sha256||source.sha256!==r.identity?.sha256)return false;
 try{
  return unchanged(stat(source.file),r.identity,source.sha256);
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
// The gap list and the planner must agree on which scans are still usable.
// Reading these proofs needs neither transcript blocks nor rendered clips.
function checkedWindow(record,ref,{get,stat}){
 const source=get(ref.sourceId,'source');
 const r=source?.radar;
 if(!matches(source,ref,record.vod,stat)||record.streamId&&(
    r.streamId!==record.streamId||source.broadcastId!=null&&source.broadcastId!==record.streamId||
    Date.parse(r.date)!==Date.parse(record.date)))return {state:'stale'};
 const job=get(ref.jobId,'job');
 const own=job?.id===ref.jobId&&job?.sourceId===source.id&&job.archiveVersion===version;
 const inspected=own&&job.status==='done'&&job.radarAudit&&Number.isFinite(job.analysisSeconds)&&
  job.analysisSeconds>=source.media.duration-.001;
 return {source,job:own?job:null,state:inspected?'review':own&&busy(job)?'pending':'failed'};
}
function coverage(record,{get,stat,rendered=()=>true},range=record.range){
 const stages={media:[],speech:[],visual:[],review:[],render:[],rejected:[],pending:[],failed:[],stale:[]};
 const reusable=[],windows=[];
 for(const ref of record.entries||[]){
  const {source,job,state:proof}=checkedWindow(record,ref,{get,stat});
  if(proof==='stale'){
   if(valid(ref.scan))stages.stale.push(ref.scan);
   continue;
  }
  const r=source.radar,core=r.scan,origin=r.origin;
  const media={start:origin,end:r.mediaEnd};
  const absolute=x=>clip({start:x.start+origin,end:x.end+origin},media);
  stages.media.push(media);
  let state;
  if(proof==='review'){
   stages.review.push(core);
   // A completed sparse visual pass is distinct from a frame-by-frame review.
   stages.visual.push(core);
   // A muted interval may still contain stale or hallucinated words. It
   // remains valid picture coverage, never proof of recovered dialogue.
   const mute=union([...(r.muted||[]),...(record.muted||[])],media);
   for(const cue of transcript(source,job,get)){
    if(!valid(cue))continue;
    const span=absolute(cue);
    if(valid(span))stages.speech.push(...missing(span,mute));
   }
   if(!job.clipIds.length)stages.rejected.push(core);
   for(const id of job.clipIds){
    const c=get(id,'clip');
    if(c?.sourceId!==source.id||c.trashedAt||!c.export||c.export.revision!==c.revision||!rendered(c))continue;
    stages.render.push(...(c.segments?.length?c.segments:[c]).filter(valid).map(absolute));
   }
   state=job.clipIds.length?'reviewed':'rejected';
  }else if(proof==='pending'){
   stages.pending.push(core);state='pending';
  }else{
   stages.failed.push(core);state='failed';
   if(valid(clip(core,range)))reusable.push({source,job,ref});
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
module.exports={matches,coverage,checkedWindow,summary,busy,transcript};
