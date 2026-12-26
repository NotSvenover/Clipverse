'use strict';
const fs=require('node:fs');
const {randomUUID}=require('node:crypto');
const {sample}=require('./remake');
const {matchLocal}=require('./remake-match');
const {copyDraft}=require('./extend-source');
const {version,valid}=require('./archive');

function requireMatch(ok,message){
 if(!ok)throw Object.assign(Error(message),{status:400,archiveMatch:true});
}
function stamp(source){
 const file=fs.statSync(source.file);
 return [source.id,file.size,file.mtimeMs,source.sha256||null];
}
function clock(clip,live,vod){
 const origin=live?.liveWindow?.estimatedStartedAt,r=vod?.radar;
 if(!live||!vod||clip.sourceId!==live.id||live.platform!=='Twitch'||vod.platform!=='Twitch'||r?.version!==version||
    !live.broadcastId||!r.streamId||String(live.broadcastId)!==String(r.streamId)||!Number.isFinite(origin)||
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
function classify(spans,timing){
 const kinds=new Set();
 const offsets=[];
 let cursor=0,ambiguous=false;
 for(const span of spans){
  if(Math.abs(span.start-cursor)>.025||span.choices.length!==1){ambiguous=true;continue}
  const choice=span.choices[0];
  cursor=span.end;
  if(!valid(choice)||choice.confidence!=='strong')ambiguous=true;
  const delta=choice.start-span.start-timing.reference.start;
  offsets.push(delta,choice.end-span.end-timing.reference.start);
  for(const item of choice.evidence)kinds.add(item.kind);
 }
 const offset=offsets[0];
 if(!Number.isFinite(offset)||offset<0||Math.abs(offset-timing.expected)>30||
   offsets.some(n=>Math.abs(n-offset)>.15)||Math.abs(cursor-timing.reference.duration)>.025)ambiguous=true;
 const complete=!ambiguous&&['image','sound','dialogue'].every(k=>kinds.has(k));
 return {eligible:complete,evidence:[...kinds],offset:complete?offset:null,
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
 function route(fn){
  return async(req,res)=>{
   if(!req.is('application/json'))return res.sendStatus(400);
   try{await fn(req,res)}
   catch(error){res.status(400).json({error:error.archiveMatch?error.message:'Vergelijking mislukt. Controleer de twee bronbestanden.'})}
  };
 }
 app.post('/api/radar/compare',route(async(req,res)=>{
  const {clipId,sourceId}=req.body;
  const {live,vod,timing,signature}=pair(clipId,sourceId);
  const recent=all(kind).find(row=>row.signature===signature);
  if(recent)return res.json(recent);
  requireMatch(!active.has(signature),'Deze scène wordt al vergeleken.');
  const controller=new AbortController();
  res.once('close',()=>controller.abort());
  active.add(signature);
  try{
   const result=await enqueue(async()=>{
    const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(120000)]);
    const inspect=async(source,range)=>({...range,lines:relative(source.transcript||localLines(source),range),
     ...await readMatch(source,range,signal)});
    const a=await inspect(live,timing.reference),b=await inspect(vod,timing.source);
    signal.throwIfAborted();
    return classify(await matchMedia(a,b,signal),timing);
   });
   requireMatch(pair(clipId,sourceId).signature===signature,'De montage is gewijzigd. Vergelijk opnieuw.');
   const report={id:randomUUID(),clipId,liveId:live.id,sourceId,signature,timing,...result};
   save(kind,report);res.json(report);
  }finally{active.delete(signature)}
 }));
 app.post('/api/radar/copy',route(async(req,res)=>{
  const report=get(req.body.id,kind);
  requireMatch(report?.eligible&&req.body.confirmed===true,'Controleer eerst beide beelden, de tekst en de synchronisatie.');
  if(report.copyId)return res.json({id:report.copyId});
  const {clip,vod,signature}=pair(report.clipId,report.sourceId);
  requireMatch(report.signature===signature,'De bron of montage is gewijzigd. Vergelijk opnieuw.');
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
