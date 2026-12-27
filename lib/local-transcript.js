'use strict';
const recovery=require('./analysis-recovery');
const stride=150;

function stored(get,id,kind){
 try{return get(id,kind)}
 catch(error){
  // A malformed JSON record cannot provide evidence for this pass.
  if(!(error instanceof SyntaxError))throw error;
 }
}

// The primary-key index contains the block keys written by analyze. Avoid
// loading the words for every other video just to find their owners.
function catalog(db,get){
 const blocks=new Map(),sources=new Map();
 for(const {id} of db.prepare("SELECT id FROM records WHERE id GLOB '*-transcript-[0-9]*'").iterate()){
  const match=/^(.+)-transcript-(0|[1-9]\d*)$/.exec(id);
  if(!match)continue;
  const [,jobId,value]=match,offset=Number(value);
  if(!Number.isSafeInteger(offset)||offset%stride)continue;
  if(!blocks.has(jobId))blocks.set(jobId,[]);
  blocks.get(jobId).push({id,offset});
 }
 for(const [id,keys] of blocks){
  const job=stored(get,id,'job');
  if(job?.id!==id||!job.sourceId||!job.checkpoint)continue;
  const {sourceId,analysisSource,totalAnalysisSeconds,analysisSeconds,status}=job;
  const {offset,transcriptEnd,transcriptCount}=job.checkpoint;
  if(!sources.has(sourceId))sources.set(sourceId,[]);
  sources.get(sourceId).push({id,keys,analysisSource,totalAnalysisSeconds,analysisSeconds,status,
   checkpoint:{offset,transcriptEnd,transcriptCount},at:job.updated||job.created||''});
 }
 return sources;
}

function eligible(job,source){
 const total=source.media.duration;
 if(job.totalAnalysisSeconds!=null&&job.totalAnalysisSeconds!==total)return false;
 if(job.analysisSeconds!==job.checkpoint.offset||!job.checkpoint.transcriptCount)return false;
 try{
  recovery.checkpoint(job.checkpoint,total,stride);
  if(job.analysisSource)recovery.matchSource({analysisSource:job.analysisSource},source);
 }catch{return false}
 return true;
}

function read(job,source,get){
 const rows=[],point=job.checkpoint;
 for(const key of job.keys){
  // The next block can be written before its checkpoint commits.
  if(key.offset>=point.offset)continue;
  const block=stored(get,key.id,'transcript');
  if(block?.id!==key.id||block.jobId!==job.id||block.sourceId!==source.id||
     block.offset!==key.offset||!Array.isArray(block.segments))return;
  for(const cue of block.segments){
   if(!Number.isFinite(cue?.start)||!Number.isFinite(cue.end)||cue.start<key.offset||
      cue.end<=cue.start||cue.end>source.media.duration+.001||typeof cue.text!=='string')return;
   rows.push(cue);
  }
 }
 if(rows.length!==point.transcriptCount)return;
 rows.sort((a,b)=>a.start-b.start);
 if(Math.abs(rows.at(-1).end-point.transcriptEnd)>.001)return;
 // A scan can reach the end of the video even when speech stops earlier.
 // Keep that distinction and the original job when cues become clip captions.
 const transcriptOrigin={jobId:job.id,scanSeconds:point.offset,scanComplete:job.status==='done'&&point.offset===source.media.duration};
 return rows.map(cue=>({...cue,transcriptOrigin}));
}

// One lazy index per synchronous selection. Never mix overlapping runs or
// keep an old index across a retry, an edit or a source removal.
function reader(db,get){
 let index;
 return source=>{
  if(!source?.id||!Number.isFinite(source.media?.duration)||source.media.duration<=0)return [];
  index??=catalog(db,get);
  const jobs=(index.get(source.id)||[]).filter(job=>eligible(job,source));
  jobs.sort((a,b)=>b.analysisSeconds-a.analysisSeconds||
   Number(b.status==='done')-Number(a.status==='done')||String(b.at).localeCompare(String(a.at))||b.id.localeCompare(a.id));
  for(const job of jobs){
   const rows=read(job,source,get);
   if(rows)return rows;
  }
  return source.retained&&Array.isArray(source.transcript)?source.transcript:[];
 };
}
module.exports={reader};
