'use strict';
const {randomUUID}=require('node:crypto');
const {bounds,union,valid,idPattern,target,day,fail}=require('./archive');

const kind='live-gap',ms=1000;
const realTime=n=>Number.isSafeInteger(n)&&n>=1262304000000&&n<=8640000000000000;
const validId=s=>typeof s==='string'&&idPattern.test(s);
const validName=s=>typeof s==='string'&&/^[a-z0-9_]{2,25}$/.test(s);

// One wall-clock origin per connection. Concatenating recorder seconds across
// reconnects would send a gap to an earlier, unrelated point in an archive.
// Keep only identity and timing here, never a playback URL or access token.
function session({monitor,meta,base,opened,save}){
 if(meta?.platform!=='Twitch'||!validId(String(meta.broadcastId||''))||
    !realTime(opened)||!Number.isFinite(base)||base<0)return;
 let channel;
 try{channel=target(monitor.url).name}catch{return}
 if(!validName(channel))return;
 const streamId=String(meta.broadcastId);
 const liveStart=realTime(meta.broadcastStarted)&&meta.broadcastStarted<=opened?meta.broadcastStarted:null;
 const prior=monitor.archiveClock;
 const oldEnd=prior?.streamId===streamId&&prior.channel===channel&&realTime(prior.end)?prior.end:null;
 const unplugged=oldEnd&&opened-oldEnd>=30000&&opened-oldEnd<=3*3600*ms;
 const id='live-gap-'+randomUUID();
 let last='',seen=false;
 return function record(ending=false){
  const edge=monitor.capturedSeconds;
  if(!Number.isFinite(edge)||edge<=base)return;
  // Include a truncated last window only when recording actually stopped.
  // Never count the normal pending live tail as a missing scan.
  const ranges=(monitor.analysisGaps||[]).filter(valid);
  if(ending)ranges.push({start:Math.max(base,monitor.analyzedSeconds||0),end:edge});
  const wall=t=>opened+Math.round((t-base)*ms);
  const items=union(ranges,{start:base,end:edge}).map(g=>({start:wall(g.start),end:wall(g.end),reason:'analysis'}));
  if(unplugged)items.unshift({start:oldEnd,end:opened,reason:'connection'});
  monitor.archiveClock={streamId,channel,end:wall(edge)};
  const signature=JSON.stringify(items);
  if(signature===last||(!seen&&!items.length))return;
  last=signature;seen=true;
  const row={id,monitorId:monitor.id,channel,streamId,liveStart,items};
  save(kind,row);
  monitor.archiveChanged=randomUUID();
  monitor.lastGapCount=items.length;
 };
}
function rows(entry){
 if(!entry||!/^live-gap-[a-f0-9-]{36}$/.test(entry.id)||!validName(entry.channel)||!validId(entry.streamId))return [];
 return (Array.isArray(entry.items)?entry.items:[]).filter(g=>realTime(g.start)&&realTime(g.end)&&g.end>g.start&&
  g.end-g.start<=7*86400*ms).map(g=>({
   id:entry.id+'_'+g.start+'_'+g.end,channel:entry.channel,streamId:entry.streamId,
   monitorId:entry.monitorId,start:g.start,end:g.end,liveStart:realTime(entry.liveStart)?entry.liveStart:null,
   reason:g.reason==='connection'?'connection':'analysis'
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
 return all(kind).flatMap(rows).sort((a,b)=>b.start-a.start).map(({id,monitorId,channel,start,end,reason})=>
  ({id,monitorId,channel,start,end,reason}));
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
    if(gaps.length)entry.summary={count:gaps.length,seconds:Math.round(gaps.reduce((sum,g)=>sum+(g.end-g.start),0)/ms)};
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
module.exports={kind,session,rows,list,locate,rangeFor,preview,verify,coverageIndex};
