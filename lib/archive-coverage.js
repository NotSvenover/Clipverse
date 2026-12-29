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
// Additional passes can discover clips, but can never prove that more
// footage was decoded. Relate every result to its own archived parent.
function rechecks(jobs){
 const result=new Map();
 for(const job of jobs){
  if(job.type!=='analyze'||job.status!=='done'||!job.analysisSource||
     !Array.isArray(job.clipIds)||!job.clipIds.length)continue;
  const parents=job.callback?.version===1&&Array.isArray(job.callback.imports)?
   job.callback.imports.map(v=>v?.job):[job.extraStories];
  for(const id of parents.filter(Boolean)){
   if(!result.has(id))result.set(id,[]);
   result.get(id).push(job);
  }
 }
 return result;
}
function coverage(record,{get,stat,rendered=()=>true,extras},range=record.range){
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
   const results=new Set(job.clipIds);
   for(const pass of extras?.get(job.id)||[]){
    if(pass.callback){
     const {from,to,imports,vod,identity}=pass.callback;
     const joined=get(pass.sourceId,'source');
     if(!identity||joined?.callback?.identity!==identity||vod!==record.vod||joined.trashedAt||
        !Number.isFinite(from)||!Number.isFinite(to)||from<0||to<=from||
        pass.analysisSource!==joined.id+':'+joined.sha256||
        !imports.some(p=>p?.id===source.id&&p.job===job.id&&p.hash===source.sha256&&p.origin===origin))continue;
     // Only credit the actual shots owned by this core. The gaps and
     // retained handles on the joined file are not new reviewed time.
     for(const id of pass.clipIds){
      const c=get(id,'clip');
      if(c?.analysisJobId!==pass.id||c.sourceId!==joined.id||c.trashedAt||!c.autoGenerated||
         !Array.isArray(c.segments)||!c.segments.length)continue;
      const parts=c.segments.filter(valid).map(p=>clip({start:p.start+from,end:Math.min(to,p.end+from)},core)).filter(valid);
      if(!parts.length)continue;
      results.add(id);
      if(c.export&&c.export.revision===c.revision&&rendered(c))stages.render.push(...parts);
     }
     continue;
    }
    if(pass.sourceId!==source.id||pass.analysisSource!==job.analysisSource||
       job.analysisSource!==source.id+':'+source.sha256)continue;
    for(const id of pass.clipIds){
     const c=get(id,'clip');
     if(c?.analysisJobId===pass.id&&c.sourceId===source.id&&!c.trashedAt&&c.autoGenerated)results.add(id);
    }
   }
   if(!results.size)stages.rejected.push(core);
   for(const id of results){
    const c=get(id,'clip');
    if(c?.sourceId!==source.id||c.trashedAt||!c.export||c.export.revision!==c.revision||!rendered(c))continue;
    stages.render.push(...(c.segments?.length?c.segments:[c]).filter(valid).map(absolute));
   }
   state=results.size?'reviewed':'rejected';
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
// Estimate work on unique VOD seconds only, including the cost of the
// overlapping handles in each observation. Never mix in a previous search.
function estimate(row,report,get){
 if(row.mode==='quick'||row.partial||row.error||!Array.isArray(row.jobs)||
    row.status!=='fetching'&&!(row.status==='collected'&&report.seconds.pending>0&&!report.gaps.length))return;
 const open=row.range.end-row.range.start-report.seconds.review;
 if(!(open>0)||report.seconds.failed||report.seconds.stale)return;
 const windows=new Map(report.windows.map(w=>[w.jobId,w])),rates=[];
 for(const id of [...new Set(row.jobs)].reverse()){
  const w=windows.get(id);
  if(!w)continue;
  const job=get(id,'job');
  if(job?.status==='paused')return;
  const ms=job?.analysisClock?.workMs;
  const length=w.core.end-w.core.start;
  if(job?.status!=='done'||job.analysisClock?.resumed||length<120||!Number.isFinite(ms)||ms<=0||
     (row.muted||[]).some(m=>m.start<w.core.end&&m.end>w.core.start))continue;
  rates.push(ms/length);
  if(rates.length===7)break;
 }
 if(rates.length<3)return;
 rates.sort((a,b)=>a-b);
 return Math.max(5,Math.round(open*rates[Math.floor(rates.length/2)]/300000)*5);
}
function summary(record,dependencies,active=false){
 const {id,entries,...row}=record;
 if(!active&&row.status==='fetching')row.status='interrupted';
 const {report}=coverage(record,dependencies);
 const minutes=estimate(row,report,dependencies.get);
 return {...row,...report,...(minutes?{remainingMinutes:minutes}:{})};
}
module.exports={matches,coverage,checkedWindow,summary,busy,transcript,rechecks,estimate};
