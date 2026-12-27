'use strict';
const fs=require('node:fs');
const {randomUUID,createHash}=require('node:crypto');
const {sharedWork}=require('./source-acquisition');
const {protectQuote,privacyRisk}=require('./privacy-cues');
const {suggest}=require('./review-context');
const {validated}=require('../public/cut-order');

class ReviewError extends Error{}

// Review is opt-in. The quick scan is never a transcript for a new edit.
// Only native English timings can support this pass. Do not fetch a model
// or start a second recognizer on a busy machine.
async function listen(source,signal){
 const media=require('./media'),parakeet=require('./parakeet');
 const {decodeSpeech}=require('./speech');
 const warnings=[];
 const unavailable=()=>{throw new ReviewError('Lokale woordherkenning is niet beschikbaar. De eerdere versie blijft staan.')};
 if(!parakeet.prefer('en'))return unavailable();
 const {data}=await media.run(['-i',source.file,'-t',String(source.media.duration),
  '-map','0:a:0','-vn','-ar','16000','-ac','1','-f','f32le','pipe:1'],undefined,32*1024*1024,undefined,signal);
 signal.throwIfAborted();
 const samples=media.audioFeatures(data).samples;
 if(Math.abs(samples.length/16000-source.media.duration)>.75)
  throw new ReviewError('Beeld en geluid zijn niet even lang. Controleer het origineel.');
 return decodeSpeech(samples,'en',{signal,retryLowConfidence:false,
  decode:(audio,lang)=>parakeet.decode(audio,lang,false,false,signal,warnings,unavailable)});
}
const stale='Dit moment is gewijzigd. Controleer de afloop opnieuw.';
function create({get,save,enqueue,breaks=()=>[],decode=listen,propose=suggest,now=Date.now}){
 const requests=sharedWork(),held=new Map();
 function mediaKey(s){
  if(!s?.file||!s.liveWindow||!s.media?.audio||!(s.media.duration>0&&s.media.duration<=360))
   throw new ReviewError('Deze opname heeft geen kort, lokaal audiospoor voor een extra controle.');
  const f=fs.statSync(s.file,{bigint:true,throwIfNoEntry:false});
  if(!f?.isFile()||!f.size)throw new ReviewError('De opname is niet meer beschikbaar.');
  const excluded=breaks(s);
  const scope=JSON.stringify([s.id,s.file,s.media.duration,s.liveWindow.captureId,s.liveWindow.start,s.transcriptJobId,excluded]);
  const key=[scope,f.dev,f.ino,f.size,f.mtimeNs,f.ctimeNs].join('|');
  return {key,excluded};
 }
 function record(id){
  const item=get(id,'live-review'),s=item&&get(item.sourceId,'source');
  const {key,excluded}=mediaKey(s);
  // A transcript or a privacy decision can change without creating a new
  // transcription job. Do not retain the literal text as a cache key.
  const stamp=createHash('sha256').update(JSON.stringify([key,item,s.sensitive,s.privacyReview,
   s.missing,s.liveWindow,s.transcript])).digest('hex');
  return {item,source:s,excluded,key,stamp};
 }
 function prune(){
  for(const [id,p] of held)if(p.expiry<=now())held.delete(id);
 }
 function store(id,stamp,view,draft){
  prune();
  const previous=held.get(id);
  if(previous?.stamp===stamp)return previous.view;
  held.delete(id);
  if(held.size>=12)held.delete(held.keys().next().value);
  held.set(id,{stamp,view,draft,expiry:now()+15*60*1000});
  return view;
 }
 function check(id,stamp){
  const current=record(id);
  if(current.stamp!==stamp)throw new ReviewError(stale);
  return current;
 }
 async function inspect(id,signal){
  try{
   signal?.throwIfAborted();
   return await examine(id,signal);
  }catch(error){
   if(signal?.aborted)throw new DOMException('Controle gestopt.','AbortError');
   if(error instanceof ReviewError)throw error;
   if(error?.code==='CLIPVERSE_STORAGE')throw new ReviewError('Onvoldoende vrije ruimte voor de lokale controle.');
   throw new ReviewError('Controle van de opname is mislukt. Het origineel is bewaard. Probeer het opnieuw.');
  }
 }
 async function examine(id,signal){
  prune();
  const {item,source,key,stamp}=record(id);
  if(held.get(id)?.stamp!==stamp)held.delete(id);
  if(protectQuote(item,source.transcript,source).sensitive)return {status:'privacy'};
  if(held.get(id)?.stamp===stamp)return held.get(id).view;
  // Share one physical read per source, not a decision for a different cut.
  const transcript=await requests.join(key,signal,work=>enqueue(async()=>{
   work.throwIfAborted();
   const fresh=get(source.id,'source');
   if(!fresh?.file||fresh.file!==source.file||mediaKey(fresh).key!==key)throw new ReviewError(stale);
   const result=await decode(fresh,work);
   work.throwIfAborted();
   return result;
  },undefined,'edit'));
  signal?.throwIfAborted();
  const current=check(id,stamp);
  const safe=protectQuote(current.item,transcript,current.source);
  if(safe.sensitive){
   // Store the warning without any of the sensitive words or measured speech.
   save('live-review',safe);
   held.delete(id);
   return {status:'privacy'};
  }
  const plan=propose({item,source:current.source,transcript,breaks:current.excluded});
  const no=()=>store(id,stamp,{status:'unchanged'});
  if(!plan)return no();
  const {start,end,peak,segments,duration,reason}=plan;
  const range={start:Math.min(start,item.start),end};
  if(!validated(segments,start,end)||start<0||end>source.media.duration||end-start>180||
    !Number.isFinite(duration)||duration<1||peak!==item.peak||end<=item.end||
    !segments.some(p=>p.start<=peak&&p.end>peak)||
    current.excluded.some(b=>b.confirmed!==false&&b.end>range.start&&b.start<end)||
    privacyRisk(transcript,range)||privacyRisk(current.source.transcript,range))return no();
  const captions=transcript.filter(c=>segments.some(p=>p.start<=c.start&&c.end<=p.end));
  if(!captions.length)return no();
  const ticket=randomUUID();
  return store(id,stamp,{status:'suggested',ticket,reviewVersion:randomUUID(),segments,duration,reason},
   {start,end,peak,segments,captions,reason});
 }
 // Polling clients may recognize a revoked preview without seeing its
 // keep token, the transcript, or an identifier derived from private speech.
 function version(id){
  prune();
  const p=held.get(id);
  if(!p?.draft)return;
  try{
   check(id,p.stamp);
   return p.view.reviewVersion;
  }catch{held.delete(id)}
 }
 function accept(id,ticket){
  prune();
  const p=held.get(id);
  if(!p?.draft||!ticket||p.view.ticket!==ticket)throw Error(stale);
  const {item,source}=check(id,p.stamp);
  const full={start:Math.min(item.start,p.draft.start),end:p.draft.end};
  if(protectQuote(item,source.transcript,source).sensitive||privacyRisk(source.transcript,full))throw Error(stale);
  return p.draft;
 }
 return {inspect,accept,version,forget:id=>held.delete(id),drain:requests.drain};
}
module.exports={create,listen};
