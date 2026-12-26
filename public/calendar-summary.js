'use strict';
(function(){
 const T=typeof module==='object'?require('./plan-time'):PlanTime;
 const active=new Set(['studio','completed','screenshot','vidiq']);
 const validTime=value=>Number.isFinite(Date.parse(value));
 const localDate=ms=>T.local(ms).slice(0,10);
 // Generate local calendar days without adding 24 hours to Amsterdam instants.
 function plus(day,count){
  const n=Date.parse(day+'T12:00Z');
  if(!Number.isFinite(n))throw Error('Kies een geldige datum.');
  return new Date(n+count*86400000).toISOString().slice(0,10);
 }
 function summarize(items){
  const byDay=new Map(),seen=new Set(),alerts=new Map();
  let previous;
  const rows=items.filter(row=>validTime(row.at)).sort((a,b)=>Date.parse(a.at)-Date.parse(b.at));
  for(const row of rows){
   const ms=Date.parse(row.at),stamp=T.local(ms),day=stamp.slice(0,10);
   if(!byDay.has(day))byDay.set(day,{TikTok:{day:0,night:0},YouTube:{day:0,night:0}});
   if(!active.has(row.status)||!['TikTok','YouTube'].includes(row.platform))continue;
   const key=row.platform+'-'+(row.videoId||row.postId||row.id||row.at);
   if(seen.has(key))continue;
   seen.add(key);
   const p=byDay.get(day)[row.platform];
   if(+stamp.slice(11,13)<6)p.night++;else p.day++;
   if(row.platform==='TikTok'){
    if(previous){
     const minutes=(ms-Date.parse(previous.at))/60000;
     if(minutes<150)alerts.set(row,{minutes,previous});
    }
    previous=row;
   }
  }
  return {byDay,alerts,rows,invalid:items.length-rows.length};
 }
 const api={plus,localDate,summarize};
 if(typeof module==='object')module.exports=api;
 else window.cvCalendar=api;
})();
