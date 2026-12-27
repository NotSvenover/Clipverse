'use strict';
const {randomUUID}=require('node:crypto');
const {bounds,union,valid,idPattern,target,day,fail}=require('./archive');

const kind='live-gap',ms=1000,minReconnect=10*ms;
const realTime=n=>Number.isSafeInteger(n)&&n>=1262304000000&&n<=8640000000000000;
const validId=s=>typeof s==='string'&&idPattern.test(s);
const validName=s=>typeof s==='string'&&/^[a-z0-9_]{2,25}$/.test(s);
// Milliseconds on the 33-bit MPEG clock. Never infer a forward jump across
// a wrap or try to carry a timestamp through an unknown recorder session.
const validPts=n=>Number.isSafeInteger(n)&&n>=0&&n<2**33/90;

// One wall-clock origin per connection. Concatenating recorder seconds across
// reconnects would send a gap to an earlier, unrelated point in an archive.
// Keep only identity and timing here, never a playback URL or access token.
function session({monitor,meta,base,opened,save,gaps=[],sourceClock}){
 if(meta?.platform!=='Twitch'||!validId(String(meta.broadcastId||''))||
    !realTime(opened)||!Number.isFinite(base)||base<0)return;
 let channel;
 try{channel=target(monitor.url).name}catch{return}
 if(!validName(channel))return;
 const streamId=String(meta.broadcastId);
 const liveStart=realTime(meta.broadcastStarted)&&meta.broadcastStarted<=opened?meta.broadcastStarted:null;
 const prior=monitor.archiveClock;
 const oldEnd=prior?.streamId===streamId&&prior.channel===channel&&realTime(prior.end)?prior.end:null;
 // A reconnect is observable, the missing footage is not. Delayed HLS may
 // deliver the whole programme later. Allow one fast segment for a routine
 // rollover, both on the estimated timeline and since the last closed part.
 const lastSeen=realTime(prior?.lastSegmentAt)?prior.lastSegmentAt:oldEnd;
 const unplugged=oldEnd&&opened-oldEnd>=minReconnect&&opened-oldEnd<=3*3600*ms&&
  opened-lastSeen>=minReconnect;
 const id='live-gap-'+randomUUID();
 let last='',seen=false,firstPts,origin=opened;
 let reconnect=unplugged?{start:oldEnd,end:opened,reason:'connection'}:null;
 // A fast process restart can discard buffered parts even when the last
 // closed part was observed only a few seconds ago. Compare the next HLS
 // input PTS with the end of the last committed CSV row. Ignore timestamp
 // rounding, resets, stale edges and jumps inconsistent with the wall clock.
 if(sourceClock)sourceClock.observe=start=>{
  if(firstPts!==undefined||!validPts(start)||monitor.capturedSeconds>base)return;
  firstPts=start;
  if(reconnect||!oldEnd||!realTime(prior.lastSegmentAt)||opened<lastSeen||
     opened-lastSeen>=minReconnect||opened<=oldEnd||opened-oldEnd>3*3600*ms||
     !monitor.captureId||prior.captureId!==monitor.captureId||prior.capturedSeconds!==base||
     !validPts(prior.sourceEndMs))return;
  const jump=start-prior.sourceEndMs;
  if(jump<ms||Math.abs(jump-(opened-oldEnd))>minReconnect)return;
  origin=oldEnd+jump;
  sourceClock.shiftMs=origin-opened;
  reconnect={start:oldEnd,end:origin,reason:'connection',evidence:'source'};
 };
 function record(ending=false){
  const edge=monitor.capturedSeconds;
  if(!Number.isFinite(edge)||edge<=base)return;
  // Include a truncated last window only when recording actually stopped.
  // Never count the normal pending live tail as a missing scan.
  const ranges=(monitor.analysisGaps||[]).filter(valid);
  if(ending)ranges.push({start:Math.max(base,monitor.analyzedSeconds||0),end:edge});
  // Split a delayed scan around missing media so a successful retry cannot
  // erase it. A jump inside an MP4 already occupies time on the muxer clock.
  const items=[];
  const inside=sourceClock?.inside||[];
  let start=base,offset=0,next=0;
  const wall=t=>origin+Math.round((t-base+offset)*ms);
  function unscanned(end){
   if(!ranges.length)return;
   for(const g of union(ranges,{start,end}))items.push({start:wall(g.start),end:wall(g.end),reason:'analysis'});
  }
  function scans(end){
   while(next<inside.length&&inside[next].end<=end){
    const hole=inside[next++];
    if(!valid(hole)||hole.start<start)continue;
    unscanned(hole.start);
    items.push({start:wall(hole.start),end:wall(hole.end),reason:'connection',evidence:'source'});
    start=hole.end;
   }
   unscanned(end);
  }
  for(const gap of gaps){
   const at=base+gap.at;
   if(at>=edge)break;
   scans(at);
   const from=wall(at);
   offset+=gap.seconds;
   items.push({start:from,end:wall(at),reason:'connection',evidence:'source'});
   start=at;
  }
  scans(edge);
  if(reconnect)items.unshift(reconnect);
  monitor.archiveClock={streamId,channel,end:wall(edge)};
  const sourceEndMs=firstPts+Math.round((edge-base+offset)*ms);
  if(validPts(sourceEndMs)&&monitor.captureId)
   Object.assign(monitor.archiveClock,{captureId:monitor.captureId,capturedSeconds:edge,sourceEndMs});
  if(realTime(monitor.lastSegmentAt)&&monitor.lastSegmentAt>=opened)
   monitor.archiveClock.lastSegmentAt=monitor.lastSegmentAt;
  const signature=JSON.stringify(items);
  if(signature===last||(!seen&&!items.length))return;
  last=signature;seen=true;
  const row={id,monitorId:monitor.id,captureId:monitor.captureId,channel,streamId,liveStart,items};
  save(kind,row);
  monitor.archiveChanged=randomUUID();
  monitor.lastGapId=id;
  monitor.lastGapCount=items.length;
 }
 return Object.assign(record,{id});
}

// Only an actually completed retry can close a journalled analysis gap.
// Windows keep their original wall-clock anchor across a managed restart.
function complete(job,source,monitor,{get,save}){
 const w=source.liveWindow;
 if(job.status!=='done'||!w?.captureId||job.monitorId!==w.monitorId||job.sourceId!==source.id||
    (!w.recoveryId&&!w.handoff)||!valid(w))return;
 const start=w.recoveryFrom??w.start;
 if(!Number.isFinite(start)||start<w.start||start>=w.end)return;
 const row=w.recoveryId&&get(w.recoveryId,kind);
 let changed=false;
 if(row){
  if(row.monitorId!==w.monitorId||row.captureId!==w.captureId||row.streamId!==String(source.broadcastId)||
     !Array.isArray(row.items))return;
  const from=Math.round(w.estimatedStartedAt+(start-w.start)*ms),to=Math.round(w.estimatedStartedAt+(w.end-w.start)*ms);
  if(realTime(from)&&realTime(to)&&to>from){
   row.items=row.items.flatMap(g=>{
    if(g.reason!=='analysis'||g.end<=from||g.start>=to)return [g];
    changed=true;
    return [...(g.start<from?[{...g,end:from}]:[]),...(g.end>to?[{...g,start:to}]:[])];
   });
   if(changed)save(kind,row);
  }
 }
 if(monitor?.id!==w.monitorId||monitor.captureId!==w.captureId||
    !Number.isFinite(monitor.capturedSeconds)||monitor.capturedSeconds<w.end-.002)return;
 const before=monitor.recoveredSeconds||0,previous=monitor.analyzedSeconds||0;
 require('./live-retention').coverage(monitor,start,w.end,true);
 monitor.analysisLagSeconds=Math.max(0,monitor.capturedSeconds-monitor.analyzedSeconds);
 if(job.options?.fastLive&&(previous<w.end||monitor.recoveredSeconds>before))monitor.scans=(monitor.scans||0)+1;
 if(changed){
  monitor.archiveChanged=randomUUID();
  if(monitor.lastGapId===row.id)monitor.lastGapCount=row.items.length;
 }
 save('monitor',monitor);
}
function rows(entry){
 if(!entry||!/^live-gap-[a-f0-9-]{36}$/.test(entry.id)||!validName(entry.channel)||!validId(entry.streamId))return [];
 return (Array.isArray(entry.items)?entry.items:[]).filter(g=>realTime(g.start)&&realTime(g.end)&&g.end>g.start&&
  g.end-g.start<=7*86400*ms).map(g=>({
   id:entry.id+'_'+g.start+'_'+g.end,channel:entry.channel,streamId:entry.streamId,
   monitorId:entry.monitorId,start:g.start,end:g.end,liveStart:realTime(entry.liveStart)?entry.liveStart:null,
   reason:g.reason==='connection'?'connection':'analysis',
   ...(g.reason==='connection'&&g.evidence==='source'?{evidence:'source'}:{})
  }));
}
function locate(id,get){
 if(typeof id==='string'&&/^live-gap-[a-f0-9-]{36}_\d{13,16}_\d{13,16}$/.test(id)){
  const found=rows(get(id.split('_')[0],kind)).find(g=>g.id===id);
  if(found)return found;
 }
 fail('Dit tijdvak is inmiddels veranderd. Vernieuw de lijst met gemiste stukken.','changed');
}
function list(all){
 // A replayed journal can refer to the same interval. Keep a real row ID
 // for VOD lookup and prefer a confirmed source jump over a clock estimate.
 const unique=new Map();
 for(const gap of all(kind).flatMap(rows)){
  const {id,monitorId,channel,streamId,start,end,reason,evidence}=gap;
  const key=reason==='connection'?JSON.stringify([monitorId,channel,streamId,start,end]):id;
  if(!unique.has(key)||evidence)unique.set(key,{id,monitorId,channel,start,end,reason,...(evidence?{evidence}:{})});
 }
 return [...unique.values()].sort((a,b)=>b.start-a.start);
}
// Closed wall-clock interruptions only. A scan backlog and an open live tail
// are different measurements. Read the journal once per changed batch, even
// when several names share a monitor or the status order changes.
function coverageIndex(all){
 let cache=new Map();
 return monitors=>{
  const next=new Map(),pending=new Map();
  for(const m of monitors){
   const clock=m.archiveClock;
   if(!m.archiveChanged||m.platform!=='Twitch'||!validId(clock?.streamId)||!validName(clock.channel)||
      !realTime(clock.end)||m.broadcastId!=='Twitch:'+clock.streamId||
      (m.meta?.broadcastId&&String(m.meta.broadcastId)!==clock.streamId))continue;
   const previous=cache.get(m.id);
   if(previous?.revision===m.archiveChanged&&previous.streamId===clock.streamId&&
      previous.channel===clock.channel&&previous.url===m.url&&previous.end<=clock.end){
    next.set(m.id,previous);
    continue;
   }
   try{if(target(m.url).name!==clock.channel)continue}catch{continue}
   const entry={revision:m.archiveChanged,streamId:clock.streamId,channel:clock.channel,url:m.url,end:clock.end};
   next.set(m.id,entry);
   pending.set(m.id,{entry,spans:[]});
  }
  if(pending.size){
   for(const record of all(kind)){
    const item=pending.get(record?.monitorId);
    if(!item||record.streamId!==item.entry.streamId||record.channel!==item.entry.channel)continue;
    for(const gap of rows(record)){
     if(gap.reason==='connection'&&gap.end<=item.entry.end)item.spans.push(gap);
    }
   }
   for(const {entry,spans} of pending.values()){
    const gaps=union(spans);
    if(!gaps.length)continue;
    const seconds=ranges=>Math.round(ranges.reduce((sum,g)=>sum+g.end-g.start,0)/ms);
    entry.summary={count:gaps.length,seconds:seconds(gaps)};
    const source=union(spans.filter(g=>g.evidence==='source'));
    if(source.length)entry.summary.sourceSeconds=seconds(source);
   }
  }
  cache=next;
  return id=>next.get(id)?.summary;
 };
}
function rangeFor(gap,vod){
 const origin=Date.parse(vod.date);
 if(!validId(String(vod.id||''))||String(vod.streamId)!==gap.streamId||!realTime(origin)||
   (vod.login&&String(vod.login).toLowerCase()!==gap.channel))
  fail('Deze opname hoort niet aantoonbaar bij dezelfde uitzending.','identity');
 // Creation timestamps need not equal programme time. Prefer manual review
 // when the two known anchors disagree beyond the 30 second search margin.
 if(gap.liveStart&&Math.abs(gap.liveStart-origin)>30000)
  fail('De starttijden wijken af. Controleer het tijdstip zelf in de opname.','clock');
 const start=(gap.start-origin)/ms,end=(gap.end-origin)/ms;
 if(start < -30||start>=vod.duration||end<=0||end>vod.duration+1)
  fail('Het gemiste stuk staat nog niet volledig in deze opname. Controleer de duur of probeer later opnieuw.','incomplete');
 const range=bounds(vod.duration,{from:Math.max(0,Math.floor(start)-30),to:Math.min(vod.duration,Math.ceil(end)+30)});
 return range;
}
async function preview(id,{get,catalog,signal}){
 const gap=locate(id,get);
 // With no stream-start anchor a gap can be on a different local date. Use
 // the channel list and insist on the original stream id, never a nearby VOD.
 const date=gap.liveStart?day.format(new Date(gap.liveStart)):'';
 const result=await catalog({name:gap.channel},{mode:'gaps',date},new Set(),signal,{list:true});
 const unique=new Map(result.filter(v=>String(v.streamId)===gap.streamId).map(v=>[v.id,v]));
 if(unique.size!==1)fail('Geen unieke opname van deze uitzending gevonden. Controleer de opnamelink.','identity');
 const [vod]=unique.values();
 const range=rangeFor(locate(id,get),vod);
 return {...vod,mode:'gaps',range};
}
function verify(id,opts,vod,get){
 const expected=rangeFor(locate(id,get),vod);
 if(opts.mode!=='gaps'||opts.targets.length!==1||opts.targets[0].id!==vod.id||
   expected.start!==opts.from||expected.end!==opts.to)
  fail('De gekozen opname of periode is gewijzigd. Zoek het gemiste stuk opnieuw.','changed');
}
module.exports={kind,session,complete,rows,list,locate,rangeFor,preview,verify,coverageIndex};
