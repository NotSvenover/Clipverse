'use strict';
const fs=require('node:fs');
const {unchanged}=require('./archive-file');
const {createHash,randomUUID}=require('node:crypto');
const {sample}=require('./remake');
const {matchLocal,soundTolerance}=require('./remake-match');
const {copyDraft}=require('./extend-source');
const {version,valid}=require('./archive');
const {conflictFor,diagnose}=require('./archive-diagnostic');

function requireMatch(ok,message){
 if(!ok)throw Object.assign(Error(message),{status:400,archiveMatch:true});
}
function stamp(source){
 const file=fs.statSync(source.file);
 const identity=source.radar?.identity;
 requireMatch(file.isFile()&&file.size>0&&(!identity||unchanged(file,identity,source.sha256)),'Het bronbestand is gewijzigd.');
 return [source.id,file.size,file.mtimeMs,source.sha256||null];
}
function clock(clip,live,vod){
 const origin=live?.liveWindow?.estimatedStartedAt,r=vod?.radar;
 if(!live||!vod||clip.sourceId!==live.id||live.platform!=='Twitch'||vod.platform!=='Twitch'||r?.version!==version||
    !live.broadcastId||!r.streamId||String(live.broadcastId)!==String(r.streamId)||
    (vod.broadcastId!=null&&String(vod.broadcastId)!==String(r.streamId))||!Number.isFinite(origin)||
    !Number.isFinite(Date.parse(r.date))||!Number.isFinite(r.origin))return null;
 const parts=[clip,...(clip.segments||[]),...(clip.frameLayers?.shots||[]),
  ...(clip.layers||[]).filter(layer=>layer.kind==='replay').map(layer=>({start:layer.seek??0,end:(layer.seek??0)+layer.duration}))];
 const start=Math.min(...parts.map(p=>p.start)),end=Math.max(...parts.map(p=>p.end));
 if(!valid({start,end})||end-start>180||start<0||end>live.media.duration+.001)return null;
 // Capture seconds must never be treated as broadcast seconds.
 const shift=(origin-Date.parse(r.date))/1000-r.origin;
 const from=Math.max(0,start+shift-30),until=Math.min(vod.media.duration,end+shift+30);
 if(until<=from||until-from<end-start-.15)return null;
 return {reference:{start,duration:end-start},source:{start:from,duration:until-from},expected:shift};
}
function isMuted(radar,timing,offset){
 if(!Number.isFinite(offset)||!Number.isFinite(radar?.origin)||!Array.isArray(radar.muted))return false;
 const start=radar.origin+timing.reference.start+offset;
 return radar.muted.some(gap=>valid(gap)&&gap.start<start+timing.reference.duration&&gap.end>start);
}
function classify(spans,timing,radar){
 const kinds=new Set();
 const offsets=[];
 let cursor=0,ambiguous=false,minSound=Infinity,maxSound=-Infinity;
 for(const span of spans){
  if(span.conflict||Math.abs(span.start-cursor)>.025||span.choices.length!==1){ambiguous=true;continue}
  const choice=span.choices[0];
  cursor=span.end;
  if(!valid(choice)||choice.confidence!=='strong')ambiguous=true;
  const delta=choice.start-span.start-timing.reference.start;
  offsets.push(delta,choice.end-span.end-timing.reference.start);
  if(choice.soundBounds){
   const {min,max}=choice.soundBounds;
   if(!Number.isFinite(min)||!Number.isFinite(max)||min>max)ambiguous=true;
   else{
    minSound=Math.min(min,minSound);
    maxSound=Math.max(max,maxSound);
    offsets.push(min-timing.reference.start,max-timing.reference.start);
   }
  }
  for(const item of choice.evidence)kinds.add(item.kind);
 }
 const offset=offsets[0];
 const soundSpread=Number.isFinite(minSound)?Math.round((maxSound-minSound)*1000)/1000:null;
 if(!Number.isFinite(offset)||offset<0||Math.abs(offset-timing.expected)>30||
   soundSpread>soundTolerance||offsets.some(n=>Math.abs(n-offset)>soundTolerance+1e-9)||Math.abs(cursor-timing.reference.duration)>.025)ambiguous=true;
 const muted=!ambiguous&&isMuted(radar,timing,offset);
 const complete=!ambiguous&&!muted&&['image','sound','dialogue'].every(k=>kinds.has(k));
 return {eligible:complete,evidence:[...kinds],offset:complete?offset:null,soundSpread,...(muted?{muted:true}:{}),
  ...(soundSpread>soundTolerance?{soundDriftMs:Math.round(soundSpread*1000)}:{}),conflict:conflictFor(spans,timing),
  choices:spans.map(s=>({start:s.start,end:s.end,alternatives:s.choices.map(c=>({start:c.start,end:c.end}))}))};
}
function relative(lines,range){
 return lines.filter(l=>valid(l)&&!l.loopAdjusted&&!l.repetitionDetected&&l.start>=range.start&&l.end<=range.start+range.duration)
  .map(l=>({...l,start:l.start-range.start,end:l.end-range.start}));
}
function register(app,{get,save,all,enqueue,localLines,readMatch=sample,matchMedia=matchLocal}){
 const active=new Set();
 const kind='archive-comparison';
 function pair(clipId,sourceId){
  const clip=get(clipId,'clip'),live=get(clip?.sourceId,'source'),vod=get(sourceId,'source');
  requireMatch(clip&&!clip.trashedAt&&[live,vod].every(s=>s&&!s.trashedAt&&!s.temporary&&s.file&&fs.existsSync(s.file)),'De twee lokale bronnen zijn nodig.');
  const timing=clock(clip,live,vod);
  requireMatch(timing,'De uitzendtijd of de bron komt niet overeen.');
  const signature=JSON.stringify([stamp(live),stamp(vod),clip.id,clip.revision,timing]);
  return {live,vod,clip,timing,signature};
 }
 // The existing file signature keeps old reports and draft IDs accessible.
 // A manual hint also depends on the selected transcript and the absolute VOD
 // clock, which can change without altering either file or relative shift.
 function inputs({live,vod,timing}){
  const reference=relative(live.transcript||localLines(live),timing.reference);
  const source=relative(vod.transcript||localLines(vod),timing.source);
  const cues=lines=>lines.map(l=>[l.start,l.end,l.text]);
  const {vod:id,streamId,date,origin,mediaEnd,muted}=vod.radar;
  const key=createHash('sha256').update(JSON.stringify([id,streamId,date,origin,mediaEnd,muted,
   cues(reference),cues(source)])).digest('hex');
  return {reference,source,key,radar:vod.radar};
 }
 // Keep past comparisons and existing copies intact. An old positive result
 // without the full clock check cannot authorise a new draft. A rejection
 // always takes precedence over any unconsumed positive for the same edit.
 function alignmentKey(lines,report){
  return createHash('sha256').update(JSON.stringify(['sound-windows-v1',lines.key,report.soundSpread,
   report.offset,report.evidence,report.choices])).digest('hex');
 }
 function currentReport(signature,lines){
  const rows=all(kind).filter(row=>row.signature===signature);
  return rows.find(row=>row.copyId)||rows.find(row=>!row.eligible)||
   rows.find(row=>!isMuted(lines.radar,row.timing,row.offset)&&row.alignmentKey===alignmentKey(lines,row));
 }
 function route(fn){
  return async(req,res)=>{
   if(!req.is('application/json'))return res.sendStatus(400);
   try{await fn(req,res)}
   catch(error){res.status(400).json({error:error.archiveMatch?error.message:'Vergelijking mislukt. Controleer de twee bronbestanden.'})}
  };
 }
 app.post('/api/radar/compare',route(async(req,res)=>{
  const {clipId,sourceId}=req.body;
  const initial=pair(clipId,sourceId),{live,vod,timing,signature}=initial;
  const lines=inputs(initial),recent=currentReport(signature,lines);
  const extra=req.body.diagnostic===true;
  if(!extra&&recent&&(recent.eligible||recent.conflict===null))return res.json(recent);
  const current=recent?.conflict&&recent.evidenceKey===lines.key;
  if(extra)requireMatch(current&&recent.eligible===false&&!recent.copyId&&
   (req.body.id==null||req.body.id===recent.id),'Vergelijk eerst de twee opnames opnieuw.');
  if(current&&(!extra||recent.diagnostic))return res.json(recent);
  requireMatch(!active.has(signature),'Deze scène wordt al vergeleken.');
  const controller=new AbortController();
  res.once('close',()=>controller.abort());
  active.add(signature);
  try{
   const result=await enqueue(async()=>{
    const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(120000)]);
    async function inspect(source,range,cues,rate){
     signal.throwIfAborted();
     return {...range,lines:cues,...await readMatch(source,range,signal,rate)};
    }
    const a=await inspect(live,timing.reference,lines.reference,extra?4:0);
    const b=await inspect(vod,timing.source,lines.source,extra?12:0);
    signal.throwIfAborted();
    const spans=await matchMedia(a,b,signal),match=classify(spans,timing,vod.radar);
    signal.throwIfAborted();
    if(!extra)return match;
    const diagnostic=await diagnose(a,b,spans,match,timing,vod.radar,recent.conflict,signal);
    signal.throwIfAborted();
    return {diagnostic};
   });
   const latest=pair(clipId,sourceId);
   requireMatch(latest.signature===signature&&(!(extra||result.eligible||result.conflict)||inputs(latest).key===lines.key),
    'De bron of montage is gewijzigd. Vergelijk opnieuw.');
   // Refresh stale or legacy conflict details, never a rejected decision. An
   // optional pass can only attach observations to the original comparison.
   const report=recent?{...recent}:{id:randomUUID(),clipId,liveId:live.id,sourceId,signature,timing,...result};
   if(extra)report.diagnostic=result.diagnostic;
   else{
    delete report.diagnostic;
    report.conflict=result.conflict;
    if(report.eligible)report.alignmentKey=alignmentKey(lines,report);
    if(report.conflict)report.evidenceKey=lines.key;
    else delete report.evidenceKey;
   }
   save(kind,report);res.json(report);
  }finally{active.delete(signature)}
 }));
 app.post('/api/radar/copy',route(async(req,res)=>{
  const report=get(req.body.id,kind);
  requireMatch(report?.eligible&&!report.conflict&&!report.diagnostic&&req.body.confirmed===true,
   'Controleer eerst beide beelden, de tekst en de synchronisatie.');
  if(report.copyId)return res.json({id:report.copyId});
  const initial=pair(report.clipId,report.sourceId),{clip,vod,signature}=initial;
  requireMatch(report.signature===signature,'De bron of montage is gewijzigd. Vergelijk opnieuw.');
  requireMatch(!isMuted(vod.radar,initial.timing,report.offset),'Dit archiefstuk bevat gedempt geluid. Controleer de oorspronkelijke opname.');
  requireMatch(currentReport(signature,inputs(initial))?.id===report.id,
   'Vergelijk de opnames opnieuw. De eerdere tijdcontrole ontbreekt of de brongegevens zijn veranderd.');
  const draft=copyDraft(clip,{sourceId:vod.id,offset:report.offset},vod.media.duration);
  for(const key of ['monitorId','captureId','liveStart','liveEnd','liveWindow','results','editorialFeedback','extendedFrom'])delete draft[key];
  draft.archiveCopy={clipId:clip.id,revision:clip.revision,offset:report.offset,comparisonId:report.id};
  draft.title=(clip.title||'Clip').slice(0,100)+' (archief)';
  draft.checkBeforeUse=true;draft.radar=true;
  save('clip',draft);
  save(kind,{...report,copyId:draft.id});
  res.status(201).json({id:draft.id});
 }));
}
module.exports={clock,classify,relative,register};
