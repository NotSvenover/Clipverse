const PlanTime=(()=>{
 const zone='Europe/Amsterdam';
 const fmt=new Intl.DateTimeFormat('sv-SE',{timeZone:zone,dateStyle:'short',timeStyle:'short'});
 const local=ms=>fmt.format(ms).replace(' ','T');
 function options(value){
  if(!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(value))return [];
  const t=Date.parse(value+'Z');
  return [2,1].map(h=>t-h*3600000).filter(ms=>Number.isFinite(ms)&&local(ms)===value);
 }
 function resolve(value,choice,now=Date.now()){
  const times=options(value);
  if(!times.length)throw Error('Ongeldige tijd of overgang naar zomertijd. Kies een andere tijd.');
  if(times.length>1&&!times.includes(Number(choice)))throw Error('Dubbele wintertijd. Kies de UTC-offset.');
  const ms=times.length===1?times[0]:Number(choice);
  if(ms<=now)throw Error('Dit moment is verstreken. Kies een toekomstige tijd.');
  return ms;
 }
 const tiktok=Object.freeze({gap:180,max:4,times:Object.freeze(['13:15','16:30','19:45','23:15'])});
 function conflict(ms,occupied){
  const day=local(ms).slice(0,10);
  let count=0;
  for(const reserved of occupied){
   if(!Number.isFinite(reserved))continue;
   if(Math.abs(reserved-ms)<tiktok.gap*60000)return 'Laat minimaal 3 uur tussen TikToks, ook rond middernacht.';
   if(local(reserved).startsWith(day+'T'))count++;
  }
  return count>=tiktok.max?'Er staan al vier TikToks op deze dag, inclusief nachtposts. Kies een andere dag.':'';
 }
 function slots(ids,days,times,used=[],now=Date.now(),tiktokTimes=null){
  const reserved=tiktokTimes&&[...tiktokTimes];
  const todo=[...new Set(ids)],out=new Map(),busy=new Set(used);
  const start=Date.parse(local(now).slice(0,10)+'T00:00Z');
  for(let i=0;i<3660&&todo.length;i++){
   const day=new Date(start+i*86400000);
   if(!days.includes(day.getUTCDay()))continue;
   for(const time of [...new Set(times)].sort()){
    const s=day.toISOString().slice(0,10)+'T'+time,opts=options(s);
    if(todo.length&&opts.length===1&&opts[0]>now&&!busy.has(s)){
     if(reserved&&conflict(opts[0],reserved))continue;
     reserved?.push(opts[0]);
     out.set(todo.shift(),s);busy.add(s);
    }
   }
  }
  if(todo.length)throw Error('Onvoldoende vrije tijdsloten. Kies dagen en tijden.');
  return out;
 }
 return {zone,local,options,resolve,slots,tiktok,conflict};
})();
if(typeof module!=='undefined')module.exports=PlanTime;
