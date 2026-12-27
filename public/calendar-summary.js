'use strict';
(function(){
 const T=typeof module==='object'?require('./plan-time'):PlanTime;
 const platforms=Object.freeze(['TikTok','YouTube','Instagram']);
 const platform=value=>typeof value==='string'?platforms.find(p=>p.toLowerCase()===value.toLowerCase()):undefined;
 const active=new Set(['studio','completed','screenshot','vidiq']);
 const validTime=row=>Number.isFinite(Date.parse(row?.at))&&
  (platform(row.platform)!=='Instagram'||/(?:Z|[+-]\d\d:\d\d)$/i.test(row.at));
 const localDate=ms=>T.local(ms).slice(0,10);
 const canPropose=(row,now=Date.now())=>!row.ambiguous&&!!platform(row.platform)&&
  (platform(row.platform)!=='Instagram'||row.status==='studio'&&validTime(row)&&Date.parse(row.at)>now);
 // Imported confirmations have a stable local id even before the native
 // planner exposes a post id. Never match different posts by title or date alone.
 function distinct(items){
  const groups=new Set(),index=new Map();
  const verified=r=>Date.parse(r.verifiedAt||r.checkedAt)||0;
  const rank=r=>r.status==='cancelled'?4:r.status==='completed'?3:active.has(r.status)?2:r.id?1:0;
  for(const item of items){
   const p=platform(item?.platform);
   if(!p){groups.add({row:item});continue}
   const row=p===item.platform?item:{...item,platform:p};
   const ids=['id','videoId','postId','jobId','draftId'].filter(k=>row[k]).map(k=>[k,row[k]]);
   const digest=row.localCopy?.sha256;
   if(p==='Instagram'&&!row.videoId&&!row.postId&&validTime(row)&&/^[a-f0-9]{64}$/.test(digest)){
    ids.push(['media',row.account||'',digest,Date.parse(row.at)]);
   }
   const keys=ids.map(parts=>JSON.stringify([p,...parts]));
   const matches=[...new Set(keys.map(k=>index.get(k)).filter(Boolean))];
   const group=matches[0]||{row,keys:new Set()};
   groups.add(group);
   for(const other of matches.slice(1)){
    groups.delete(other);
    for(const key of other.keys)keys.push(key);
   }
   for(const candidate of [row,...matches.slice(1).map(m=>m.row)]){
    const previous=group.row;
    if(verified(candidate)>verified(previous)||verified(candidate)===verified(previous)&&rank(candidate)>rank(previous))group.row=candidate;
   }
   for(const key of keys){group.keys.add(key);index.set(key,group)}
  }
  return [...groups].map(group=>group.row);
 }
 // Generate local calendar days without adding 24 hours to Amsterdam instants.
 function plus(day,count){
  const n=Date.parse(day+'T12:00Z');
  if(!Number.isFinite(n))throw Error('Kies een geldige datum.');
  return new Date(n+count*86400000).toISOString().slice(0,10);
 }
 function summarize(items){
  const byDay=new Map(),alerts=new Map();
  let previous;
  const dated=items.filter(validTime);
  const supported=dated.filter(row=>platform(row.platform));
  const rows=distinct(supported).sort((a,b)=>Date.parse(a.at)-Date.parse(b.at));
  for(const row of rows){
   const ms=Date.parse(row.at),stamp=T.local(ms),day=stamp.slice(0,10);
   if(!byDay.has(day))byDay.set(day,{TikTok:{day:0,night:0},YouTube:{day:0,night:0}});
   const p=byDay.get(day)[row.platform]??={day:0,night:0};
   if(row.platform==='Instagram'?!['studio','completed'].includes(row.status):!active.has(row.status))continue;
   if(+stamp.slice(11,13)<6)p.night++;else p.day++;
   if(row.platform==='TikTok'){
    if(previous){
     const minutes=(ms-Date.parse(previous.at))/60000;
     if(minutes<150)alerts.set(row,{minutes,previous});
    }
    previous=row;
   }
  }
  return {byDay,alerts,rows,invalid:items.length-dated.length,unsupported:dated.length-supported.length};
 }
 const api={plus,localDate,summarize,platforms,platform,distinct,canPropose};
 if(typeof module==='object')module.exports=api;
 else window.cvCalendar=api;
})();
