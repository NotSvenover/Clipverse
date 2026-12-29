'use strict';

// All intervals are half-open, in seconds since the first VOD frame. The scan
// core belongs to one job. Its surrounding editable media may overlap others.
const version='twitch-archive-2';
const context=150;
const maxDuration=7*86400;
const idPattern=/^[1-9]\d{0,19}$/;
const day=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Amsterdam',year:'numeric',month:'2-digit',day:'2-digit'});
const clip=(a,b)=>({start:Math.max(a.start,b.start),end:Math.min(a.end,b.end)});
const valid=x=>Number.isFinite(x?.start)&&Number.isFinite(x.end)&&x.end>x.start;
function fail(message,code='input'){throw Object.assign(Error(message),{archiveCode:code})}
function seconds(value){
 if(value==null||value==='')return null;
 const text=String(value).trim();
 let n;
 if(/^\d+(?:\.\d{1,3})?$/.test(text))n=Number(text);
 else if(/^(?:\d+:)?\d{1,2}:[0-5]\d(?:\.\d{1,3})?$/.test(text)){
  const fields=text.split(':').map(Number);
  if(fields.length===3&&fields[1]>59)fail('Gebruik uu:mm:ss of seconden.');
  n=fields.reduce((x,y)=>60*x+y,0);
 }else if(/^(?=\d)(?:\d+h)?(?:\d+m)?(?:\d+(?:\.\d{1,3})?s)?$/i.test(text)){
  n=[...text.toLowerCase().matchAll(/([\d.]+)([hms])/g)].reduce((a,[,x,u])=>a+Number(x)*({h:3600,m:60,s:1}[u]),0);
 }else fail('Gebruik uu:mm:ss of seconden.');
 if(!Number.isFinite(n)||n<0||n>maxDuration)fail('Tijd buiten het ondersteunde bereik.');
 return n;
}
function target(input){
 if(typeof input!=='string'||input.length>500)fail('Plak een Twitch-opname of vul een kanaalnaam in.');
 const raw=input.trim();
 if(idPattern.test(raw))return {id:raw};
 if(/^@?[a-z\d_]{2,25}$/i.test(raw))return {name:raw.replace(/^@/,'').toLowerCase()};
 let u;
 try{u=new URL(/^https?:\/\//i.test(raw)?raw:'https://'+raw)}catch{}
 if(!u||!/^https?:$/.test(u.protocol)||!/^(?:(?:www|m)\.)?twitch\.tv$/i.test(u.hostname)||u.username||u.password||u.port||raw.includes('\\'))fail('Gebruik een Twitch-link of kanaalnaam.');
 const vod=/^\/videos\/([1-9]\d{0,19})\/?$/i.exec(u.pathname);
 if(vod)return {id:vod[1],mark:seconds(u.searchParams.get('t')??new URLSearchParams(u.hash.slice(1)).get('t'))};
 const channel=/^\/([a-z0-9_]{2,25})(?:\/videos)?\/?$/i.exec(u.pathname);
 if(!channel||/^(?:videos|settings|directory|clips|search)$/i.test(channel[1]))fail('Plak een link naar een uitzending of kanaal.');
 return {name:channel[1].toLowerCase()};
}
function request(body){
 if(!body||typeof body!=='object')fail('Kies een Twitch-bron.');
 const direct=body.source||(Number.isSafeInteger(body.vodId)?String(body.vodId):body.vodId);
 const targets=direct?[target(direct)]:Array.isArray(body.names)&&body.names.length<=6?
  body.names.map(n=>{
   if(typeof n!=='string'||!/^[a-z0-9_]{2,25}$/i.test(n))fail('Controleer de kanaalnaam.');
   return {name:n.toLowerCase()};
  }):[];
 if(!targets.length)fail('Kies 1 tot 6 Twitch-kanalen of één opname.');
 const date=targets[0].id?'':body.date||'';
 if(date&&(!/^\d{4}-\d\d-\d\d$/.test(date)||new Date(date+'T00:00:00Z').toJSON()?.slice(0,10)!==date))fail('Kies een geldige datum.');
 const mode=body.mode??'full';
 if(!['quick','full','gaps'].includes(mode))fail('Kies snel zoeken, alles of gemiste stukken.');
 const from=seconds(body.from),to=seconds(body.to);
 if(to!=null&&to<=(from??0))fail('Kies een eindtijd na de begintijd.');
 const count=typeof body.count==='string'&&/^(?:[1235]|10)$/.test(body.count)?Number(body.count):body.count??'auto';
 if(count!=='auto'&&![1,2,3,5,10].includes(count))fail('Kies automatisch of een aantal uit de lijst.');
 const raw=typeof body.marks==='string'?body.marks.trim().split(/[,\s]+/):body.marks??[];
 if(!Array.isArray(raw)||raw.length>12)fail('Kies maximaal twaalf extra tijdstippen.');
 const marks=[...new Set(raw.map(seconds).filter(x=>x!=null))];
 return {targets:[...new Map(targets.map(t=>[t.id||t.name,t])).values()],date,mode,from,to,count,marks,latestOnly:body.latestOnly===true};
}
function bounds(duration,{from,to},mark){
 if(!(duration>0&&duration<=maxDuration))fail('De duur van deze opname is onbekend.','unavailable');
 const at=from!=null&&to==null?from:from==null&&to==null?mark:null;
 if(at!=null&&at>=duration)fail('Dit tijdstip valt na het einde van deze opname.');
 const range=at!=null?{start:Math.max(0,at-context),end:Math.min(duration,at+context)}:{start:from??0,end:to??duration};
 if(!valid(range)||range.end>duration)fail('Dit tijdvak valt buiten de opname.');
 return {...range,mark:at??null};
}
function union(spans,range){
 const result=[];
 for(const span of spans.filter(valid).map(x=>range?clip(x,range):{start:x.start,end:x.end}).filter(valid).sort((a,b)=>a.start-b.start)){
  const last=result.at(-1);
  if(last&&span.start<=last.end)last.end=Math.max(last.end,span.end);
  else result.push(span);
 }
 return result;
}
function missing(range,spans){
 const gaps=[];
 let cursor=range.start;
 for(const {start,end} of union(spans,range)){
  if(start>cursor)gaps.push({start:cursor,end:start});
  cursor=end;
 }
 if(cursor<range.end)gaps.push({start:cursor,end:range.end});
 return gaps;
}
const duration=spans=>Math.round(spans.reduce((sum,r)=>sum+(r.end-r.start),0)*1000)/1000;
function plan(vod,covered=[]){
 const {range,mode,duration:total,anchors=[],count='auto'}=vod;
 let desired=[range];
 const sample=(at,length=60)=>({start:at-length/2,end:at+length/2});
 if(mode==='quick'&&range.mark==null&&range.end-range.start>300){
  // Always include both edges. A fixed count controls extra search cues,
  // never a global limit on useful moments from a stream.
  const cues=anchors.map(a=>clip({start:a.offset,end:a.offset+a.duration},range)).filter(valid);
  const n=count==='auto'?Math.min(6,cues.length):count;
  desired=[sample(range.start+30),sample(range.end-30),sample((range.start+range.end)/2),
   ...cues.slice(0,n).map(x=>({start:x.start-12,end:x.end+12})),
   ...(vod.marks||[]).filter(t=>t>=range.start&&t<range.end).map(at=>sample(at)),
   ...(vod.cues||[]).filter(t=>t>=range.start&&t<range.end).slice(0,3).map(at=>sample(at))];
 }
 const wanted=union(desired,range).flatMap(span=>missing(span,covered));
 const picks=[];
 for(const row of wanted){
  // Avoid a sliver at the end of long ranges and retain the same context at
  // every possible peak, even at a job boundary.
  const blocks=Math.ceil((row.end-row.start)/300);
  const stride=(row.end-row.start)/blocks;
  const boundary=i=>Math.round((row.start+i*stride)*1000)/1000;
  for(let i=0;i<blocks;i++){
   const start=i===0?row.start:boundary(i),end=i+1===blocks?row.end:boundary(i+1);
   const hit=anchors.find(a=>a.offset<end&&a.offset+a.duration>start);
   picks.push({start,end,mediaStart:Math.max(0,start-context),mediaEnd:Math.min(total,end+context),anchor:hit});
  }
 }
 return picks;
}
// Coverage stays chronological. Fetch promising viewer-marked sections first
// on a quick scan, before the generic start/middle/end probes. This ordering
// must never count as editorial evidence, nor drop unfinished windows.
function searchOrder(vod,picks){
 if(vod.mode!=='quick'||vod.range.mark!=null||!vod.anchors?.length)return picks;
 const rank=new Map(vod.anchors.map((a,i)=>[a,i]));
 const priority=p=>rank.get(p.anchor)??rank.size;
 return [...picks].sort((a,b)=>priority(a)-priority(b)||a.start-b.start);
}
function estimate(picks){
 const seconds=duration(union(picks.map(r=>({start:r.mediaStart,end:r.mediaEnd}))));
 const stored=picks.reduce((n,x)=>n+x.mediaEnd-x.mediaStart,0);
 // Illustration at 2 Mbit/s, never presented as a provider measurement.
 return {windows:picks.length,seconds,analysisSeconds:stored,transferMB:Math.ceil(seconds/4),storageMB:Math.ceil(stored/4)};
}
function category(error){
 if(error?.archiveCode)return {code:error.archiveCode,error:error.message};
 const msg=String(error?.message||'');
 if(error?.code==='CLIPVERSE_STORAGE')return {code:'storage',error:'Opslaggrens bereikt. Maak ruimte vrij en hervat.'};
 if(error?.code==='CLIPVERSE_ACCESS')return {code:'restricted',error:'Toegang tot deze opname is beperkt.'};
 if(/deleted|removed by|is verwijderd/i.test(msg))return {code:'deleted',error:'Deze opname is verwijderd.'};
 if(/video (?:has )?expired|opname is verlopen/i.test(msg))return {code:'expired',error:'Deze opname is verlopen.'};
 if(/subscriber[- ]only|subscribers only|restricted|geoblocked|private video|members.only|permission denied|403|401/i.test(msg))return {code:'restricted',error:'Toegang tot deze opname is beperkt.'};
 if(/offline|not currently live/i.test(msg))return {code:'offline',error:'Het kanaal is offline. Probeer een opnamelink.'};
 if(/429|rate limit/i.test(msg))return {code:'limit',error:'Twitch vraagt om even te wachten. Hervat later.'};
 return {code:'temporary',error:'Archief tijdelijk niet beschikbaar. Probeer het later opnieuw.'};
}
module.exports={version,context,day,idPattern,fail,seconds,target,request,bounds,valid,union,clip,missing,duration,plan,searchOrder,estimate,category};
