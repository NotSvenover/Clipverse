'use strict';
const {isDeepStrictEqual}=require('node:util');
const archive=require('./archive');
const {checkedWindow}=require('./archive-coverage');
const {key,kind}=require('./archive-service');
const {checkpoint}=require('./analysis-recovery');
const {classify}=require('./inset-video');
const {overlap}=require('./interruptions');

function requireProof(ok){
 if(!ok)throw Error('Geen volledige, ongewijzigde Twitch-analyse met bruikbare spraak voor dit venster.');
}
const protectedEdit=x=>!x||x.protected||x.manual||x.locked||x.private||x.privacyReview||x.sensitive||
 x.blocked||x.translated||x.trashedAt||Object.values(x.locks||{}).some(Boolean);

// The archive entry owns a particular job and VOD clock. A later analysis
// of the same file (even one with more words) cannot stand in for that job.
function read(source,get){
 const r=source.radar,duration=source.media?.duration;
 requireProof(source.platform==='Twitch'&&archive.idPattern.test(r.vod)&&r.identity?.stamp&&
  !protectedEdit(source)&&!source.retained&&!source.liveWindow&&Number.isFinite(duration)&&duration>0);
 const record=get(key(r.vod),kind);
 requireProof(record?.id===key(r.vod)&&record.vod===r.vod&&record.version===archive.version&&Array.isArray(record.entries));
 const refs=record.entries.filter(e=>e?.sourceId===source.id);
 requireProof(refs.length===1);
 const proof=checkedWindow(record,refs[0],{get});
 const parent=proof.job;
 requireProof(proof.state==='review'&&isDeepStrictEqual(source,proof.source)&&
  r.start===r.scan.start-r.origin&&r.end===r.scan.end-r.origin&&
  (record.streamId??null)===(r.streamId??null)&&(!source.broadcastId||source.broadcastId===r.streamId)&&
  !protectedEdit(parent)&&parent.type==='analyze'&&['auto','en'].includes(parent.options?.language)&&parent.totalAnalysisSeconds===duration&&
  parent.analysisSeconds===duration&&parent.checkpoint?.offset===duration);
 // A newer provider report can invalidate previously transcribed speech.
 for(const list of [r.muted,record.muted??[]])requireProof(Array.isArray(list)&&list.every(archive.valid));
 const muted=archive.union([...r.muted,...(record.muted??[])],{start:r.origin,end:r.mediaEnd})
  .map(m=>({start:m.start-r.origin,end:m.end-r.origin,reason:'Gedempt Twitch-geluid',confirmed:true}));
 const rows=[],insets=new Set(),measured=new Set();
 // Automatic story analysis decodes 150 s strides with 45 s handles.
 // Verify even silent blocks, which a count of the words cannot detect.
 const stride=150,span=240,point=checkpoint(parent.checkpoint,duration,stride);
 requireProof(point.blocks===1+Math.max(0,Math.ceil((duration-span)/stride))&&point.transcriptCount>0);
 if(duration<=span){
  requireProof(source.transcriptJobId===parent.id&&Array.isArray(source.transcript));
  rows.push(...source.transcript);
 }else{
  requireProof(!source.transcriptJobId&&!source.transcript);
  for(let i=0;i<point.blocks;i++){
   const offset=i*stride,id=parent.id+'-transcript-'+offset,block=get(id,'transcript');
   const end=Math.min(duration,offset+span);
   requireProof(block?.id===id&&block.offset===offset&&block.jobId===parent.id&&block.sourceId===source.id&&
    !protectedEdit(block)&&Array.isArray(block.segments)&&!block.pendingPicks&&
    block.segments.every(c=>c?.start>=offset&&c.end<=end+.001));
   rows.push(...block.segments);
   const count=block.insetSamples??0;
   requireProof(Number.isSafeInteger(count)&&count>=0&&count<=Math.ceil(end-offset)&&
    (!count||Array.isArray(block.insets))&&Array.isArray(block.insets??[]));
   for(const at of block.insets??[]){
    requireProof(Number.isSafeInteger(at)&&at>=offset&&at<end);
    insets.add(at);
   }
   for(let j=0;j<count;j++)measured.add(offset+j);
  }
 }
 requireProof(rows.length===point.transcriptCount&&rows.every((cue,i)=>archive.valid(cue)&&
  cue.start>=0&&cue.end<=duration+.001&&(!i||cue.start>=rows[i-1].end-.001)&&
  typeof cue.text==='string'&&!protectedEdit(cue)&&
  (!cue.transcriptOrigin||cue.transcriptOrigin.jobId===parent.id&&cue.transcriptOrigin.scanComplete)&&
  (cue.words==null||Array.isArray(cue.words)&&!cue.words.some(protectedEdit)))&&
  Math.abs(rows.at(-1).end-point.transcriptEnd)<=.001);
 return {rows,parent,insets,measured,muted};
}

// Older complete windows discarded the inset map. Check only the seconds
// actually used by each proposed cut on the same one-frame-per-second grid.
// No face model, network, audio decode or transcription is needed here.
async function checkPictures(picks,source,{insets,measured},signal,frames,trace){
 const detected=new Set(insets);
 const seconds=p=>p.segments.flatMap(s=>Array.from({length:Math.ceil(s.end)-Math.floor(s.start)},(_,i)=>Math.floor(s.start)+i));
 const missing=picks.flatMap(seconds).filter(t=>!measured.has(t)&&!insets.has(t));
 for(const {start,end} of archive.union(missing.map(t=>({start:t,end:t+1})))){
  signal.throwIfAborted();
  const {data,width,height,fps}=await frames(source.file,source.media,start,Math.min(end,source.media.duration)-start,signal);
  signal.throwIfAborted();
  const size=width*height*3;
  requireProof(fps===1&&size>0&&data.length===size*(end-start));
  for(let i=0;i<end-start;i++){
   if(classify(data,i*size,width,height)?.w)detected.add(start+i);
  }
 }
 return picks.filter(p=>p.discovery?.kind==='quiz-run'&&p.kind==='quiz-run'||
  !seconds(p).some(t=>detected.has(t))||trace.reject(p,'broken_scene'));
}

// Reserve every saved edit, including manual trims, favourite clips and
// deleted takes. A gap in a multi-part edit is still available.
const reserved=(p,used)=>used.some(c=>overlap(p,c));
module.exports={read,checkPictures,reserved};
