'use strict';
// A low-quality YouTube file is a search key only. Every accepted scene
// uses one independently probed full-size source, including its own sound.
const fs=require('node:fs/promises');
const {fullHD}=require('./source-quality');
const {identity,unchanged}=require('./archive-file');
const {context,target,idPattern}=require('./archive');
const discovery=require('./archive-discovery');
const media=require('./media');
const footage=require('./footage-match');
const acquisition=require('./archive-media');
const {permitted,same}=require('./story-pass');

function request(input,source,options){
 const {id}=target(input);
 if(!id||!idPattern.test(id))throw Error('Plak de link naar de oorspronkelijke Twitch-opname.');
 if(source?.platform!=='YouTube'||source.kind!=='video'||!source.media?.audio||fullHD(source.media)||
    !permitted({},source,options))throw Error('Dit kan alleen met een brede YouTube-zoekvideo met geluid, langer dan vier minuten.');
 return id;
}
function direct(source,id){
 if(!idPattern.test(id)||!source?.file||!source.sha256||source.platform!=='Twitch'||
    source.kind&&source.kind!=='vod'||!source.media?.audio||
    !fullHD(source.media)||source.media.width/source.media.height<=1.45||source.temporary||source.trashedAt||
    source.liveWindow||source.radar||source.watermarkParent||source.protected||source.retained||source.sensitive||
    source.privacyReview||source.private||source.locked||source.blocked||source.manual||
    !Number.isFinite(source.media.duration)||source.media.duration<=240)return false;
 const page=discovery.url(id),segment=source.originalSegment;
 if([source.attributionUrl,source.originalUrl].some(url=>url&&url!==page))return false;
 // An attributed upload can be a short excerpt. Only a whole import can
 // establish global uniqueness without consulting the VOD index first.
 if(!segment)return source.originalUrl===page&&source.kind==='vod';
 return source.attributionUrl===page&&segment.vod===id&&Number.isFinite(segment.origin)&&segment.origin>=0&&
  (segment.mediaEnd===undefined||Number.isFinite(segment.mediaEnd)&&segment.mediaEnd>segment.origin&&
   Math.abs(segment.mediaEnd-segment.origin-source.media.duration)<=1.5);
}
function safe(match,source){
 return !!match&&Number.isFinite(match.confidence)&&match.confidence>=.935&&match.confidence<=1&&Number.isFinite(match.start)&&
  Number.isFinite(match.peak)&&Number.isFinite(match.end)&&match.start>=0&&match.start<match.peak&&
  match.peak<match.end&&Number.isFinite(source.media.duration)&&match.end<=source.media.duration+.001&&
  !source.breaks?.some(r=>r.confirmed&&match.start<r.end&&match.end>r.start);
}
function range(hit,duration){
 const start=Math.max(0,hit.start-16),end=Math.min(duration,hit.end+15);
 // At either VOD edge keep enough of the other handle for the >240 s
 // story pass, without moving the actual search window.
 const mediaStart=Math.max(0,Math.min(start-context,duration-245));
 return {start,end,mediaStart,mediaEnd:Math.min(duration,Math.max(end+context,mediaStart+245))};
}
const shift=(hit,seconds)=>({start:hit.start+seconds,peak:hit.peak+seconds,end:hit.end+seconds,confidence:hit.confidence});
// Independent encodes can differ by a few audio frames. A coincident peak
// alone must not approve a different lead-in or a different ending.
const agrees=(a,b)=>['start','peak','end'].every(k=>Math.abs(a[k]-b[k])<=.35);
async function match({job,source,windows,signal,DATA,check,event,all,get,save,accept,
 probe=media.probe,reader=footage,collect=acquisition.collect,inspect=require('./ingest').inspect,
 locate=args=>require('./vod-sound-index').locate(args)}){
 const id=job.originalVod;
 if(!idPattern.test(id)||!windows.length)return;
 signal.throwIfAborted();
 const reference=await reader.read(source.file,signal);
 const pending=new Set(windows);
 const seen=[],expected=new Map();
 const update=()=>{job.stories.matched=seen.length;job.stories.edited=job.clipIds.length};
 const used=hit=>seen.some(s=>same(s,hit));
 async function verify(master,fresh=false){
  if(!direct(master,id))return;
  const segment=master.originalSegment,origin=segment?.origin??0;
  const candidates=[...pending].filter(window=>{
   if(!segment)return true;
   const entry=expected.get(window);
   return entry&&!used(entry)&&entry.end<=(segment.mediaEnd??Infinity)&&safe(shift(entry,-origin),master);
  });
  if(!candidates.length)return;
  const before=await fs.lstat(master.file).catch(e=>{if(e.code!=='ENOENT'||fresh)throw e});
  if(!before||!before.isFile())return;
  const proof=segment?.identity||identity(before,master.sha256);
  if(!unchanged(before,proof,master.sha256))return;
  const info=await probe(master.file,signal);
  if(!fullHD(info)||!info.audio||!Number.isFinite(info.duration)||Math.abs(info.duration-master.media.duration)>1||
    info.width!==master.media.width||info.height!==master.media.height)return;
  const original=await reader.read(master.file,signal);
  // An early end to the audio track can hide a second copy of the scene.
  if(!Number.isFinite(original?.duration)||Math.abs(original.duration-info.duration)>1)return;
  for(const window of candidates){
   signal.throwIfAborted();
   const entry=expected.get(window);
   if(!pending.has(window)||entry&&used(entry))continue;
   const hit=await reader.locate(reference,original,window,signal);
   signal.throwIfAborted();
   if(!safe(hit,master)||!safe(hit,{media:info}))continue;
   const absolute=shift(hit,origin);
   if(used(absolute)||segment&&(!agrees(absolute,entry)||absolute.end>(segment.mediaEnd??Infinity)))continue;
   if(!unchanged(await fs.lstat(master.file),proof,master.sha256))throw Error('De opname is gewijzigd. Probeer opnieuw.');
   signal.throwIfAborted();
   if(fresh){
    save('source',master);
    // Owned by the library from this point, even when a render is cancelled.
    master.committed=true;fresh=false;
   }
   const current=get(master.id,'source');
   if(!direct(current,id)||current.id!==master.id||current.file!==master.file||current.sha256!==master.sha256||
      current.originalSegment?.origin!==(segment?origin:undefined)||!safe(hit,current)||
      current.media.width!==info.width||current.media.height!==info.height||
      Math.abs(current.media.duration-info.duration)>1)continue;
   seen.push(absolute);
   pending.delete(window);update();
   event(job,'Full HD gevonden','Origineel beeld en geluid bevestigd · '+job.stories.matched+' van '+windows.length+'.');
   const {start,end,peak}=hit,confidence=Math.min(hit.confidence,entry?.confidence??1);
   await accept(current,{start,end,peak,confidence,kind:window.kind,reviewed:window.reviewed===true,
    reference:{start:window.start,peak:window.peak,end:window.end}});
   update();
  }
 }
 const local=all('source').filter(s=>direct(s,id));
 for(const item of local){
  if(!pending.size)break;
  if(!item.originalSegment)await verify(item);
 }
 if(!pending.size)return;
 event(job,'Originele opname zoeken','Geluidsfragmenten vergelijken met de gekozen Twitch-opname.');
 const info=discovery.verify(await inspect(discovery.url(id),signal),id);
 const vod={id,host:info.meta.creator||'Twitch',date:info.meta.published||null,duration:info.meta.duration,
  inspection:info,mode:'full'};
 if(!(Number.isFinite(vod.duration)&&vod.duration>0))throw Error('Duur van de oorspronkelijke opname ontbreekt.');
 const stream=acquisition.select(info.raw);
 if(stream.height&&stream.height<1080||stream.width&&stream.width<1920)
  throw Error('Ook het Twitch-origineel biedt geen Full HD. De zoekvideo blijft bewaard.');
 const todo=[...pending];
 let last=-1;
 const remote=await locate({vod,DATA,signal,check,reference,windows:todo,progress:({seconds,total})=>{
  const percent=Math.floor(seconds/total*100);
  if(percent===last||!Number.isFinite(percent))return;
  last=percent;
  event(job,'Originele opname zoeken','Geluid van de Twitch-opname controleren · '+percent+'%.');
 }});
 signal.throwIfAborted();
 if(!Array.isArray(remote)||remote.length!==todo.length)throw Error('Onvolledige broncontrole. Probeer opnieuw.');
 for(const [i,hit] of remote.entries())if(safe(hit,{media:vod}))expected.set(todo[i],hit);
 for(const item of local)if(item.originalSegment)await verify(item);
 for(const [window,hit] of expected){
  signal.throwIfAborted();
  if(!pending.has(window)||used(hit))continue;
  const part=range(hit,vod.duration);
  event(job,'Full HD ophalen','Alleen dit moment en de bewerkbare aanloop en afloop ophalen.');
  const result=await collect({...vod,picks:[part]},DATA,signal,async raw=>{
   const {radar, ...master}=raw;
   try{
    if(radar?.vod!==id||!Number.isFinite(radar.mediaEnd))return;
    master.originalSegment={vod:id,origin:radar.origin,mediaEnd:radar.mediaEnd,identity:radar.identity};
    master.breaks=(radar.muted||[]).map(r=>({start:r.start-radar.origin,end:r.end-radar.origin,confirmed:true,reason:'Gedempt geluid'}));
    await verify(master,true);
   }finally{
    if(master.committed)raw.committed=true;
    else await fs.rm(master.file,{force:true});
   }
  },{check});
  if(result.failed.length||result.absent.length)job.stories.state='interrupted';
 }
 update();
 if(pending.size)event(job,'Broncontrole',pending.size+' momenten overgeslagen zonder bevestigd Full HD-origineel.');
}
module.exports={request,direct,safe,range,match};
