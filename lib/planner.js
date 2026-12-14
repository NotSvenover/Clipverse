const Time=require('../public/plan-time');
const {random,yt,auth,post}=require('./accounts');
const {randomUUID}=require('node:crypto');
const manage='https://www.googleapis.com/auth/youtube.force-ssl';
function check(ok,message='Ongeldig plannerverzoek'){
 if(!ok)throw Object.assign(Error(message),{safe:message});
}
const clean=s=>String(s||'').replace(/[<>]/g,'').replace(/\s+/g,' ').trim();
const cut=(s,n)=>[...s].length<=n?s:[...s].slice(0,n-1).join('').trimEnd()+'…';
function suggest(c,source={},pref={},variant=0){
 const segments=c.segments||[c];
 const lines=(c.captions?.length?c.captions:(source.transcript||[]).filter(a=>segments.some(s=>a.start>=s.start&&a.end<=s.end)))
 .map(a=>clean(a.text)).filter(Boolean);
 const ranked=[...new Set(lines)].sort((a,b)=>score(b)-score(a));
 function score(s){return Math.min(s.length,70)+(s.endsWith('?')?30:0)-(s.length>95?50:0)}
 const quote=ranked[variant%ranked.length]||'',subject=clean(c.title||source.name);
 const en=pref.language==='en',language=en?'en':'nl';
 const words=(quote+' '+subject+' '+lines.join(' ')).match(/[\p{L}\p{N}]{4,30}/gu)||[];
 const tags=[...new Set(words.filter(w=>! /^(this|what|that|with|from|they|your|have|just|maar|deze|voor|naar|zijn|niet|wordt|hier|heeft|over|clip|montage|nieuwe|eigen|highlight|want|when|then|there|waar|echt|meer|allemaal|gaat|jullie|even|geen|door)$/i.test(w)))].slice(0,7);
 const context=clean(source.name).replace(/\.(mp4|mov|webm|mkv)$/i,'');
 const by=source.originalUrl?clean(source.creator):'';
 const detail=[context,by].filter(Boolean).join(' · ');
 const duration=c.export.media?.duration||c.end-c.start||1;
 const cover=String(Math.max(0,Math.min(duration-.1,(c.peak??c.start)-c.start||duration*.35)).toFixed(2));
 const playlist=pref.match&&[subject,context,...lines].join(' ').toLowerCase().includes(pref.match.toLowerCase())?pref.playlist:'';
 const hook=quote?'“'+cut(quote,115)+'”':cut(subject,115);
 const extra=lines.find(s=>s!==quote&&s.length>12);
 return {missing:!lines.length,values:{
  title:cut(quote||subject,100),description:[extra&&'“'+cut(extra,240)+'”',detail&&(en?'From ':'Uit ')+detail].filter(Boolean).join('\n')||subject,
  caption:extra?'“'+cut(extra,150)+'”':detail?(en?'Watch the moment from ':'Bekijk het moment uit ')+detail:subject,
  hook,hashtags:tags.slice(0,3).map(w=>'#'+w).join(' '),tags:tags.join(', '),
  category:pref.category||'22',language,playlist:playlist||'',cover,privacy:pref.privacy||'',interactions:pref.interactions||''
 }};
}
function future(ms){check(Number.isFinite(ms)&&ms>Date.now(),'Moment verstreken. Opnieuw beoordelen.')}
function validate(d,p,media,size,metadata){
 const g=p==='youtube';
 check(['now','later'].includes(d.mode)&&['upload','reminder'].includes(d.route),'Kies moment en route.');
 check(d.mode==='later'||d.route==='upload','Kies een tijd voor de herinnering.');
 let at;
 if(d.mode==='later'){
  try{at=Time.resolve(d.local,d.offset)}catch(e){check(false,e.message)}
 }
 check(d.cover!==''&&Number(d.cover)>=0&&Number(d.cover)<media.duration,'Kies een omslag binnen de clip.');
 if(g){
  check(['yes','no'].includes(d.paid)&&['yes','no'].includes(d.synthetic),'Beantwoord beide verklaringen.');
  metadata(payload(d));
  if(d.route==='upload'){
   check(d.privacy==='private'||d.audit==='yes','Bevestig toegang tot niet-private uploads.');
   if(at)check(d.privacy==='public','Kies Openbaar voor publicatie na de privéfase.');
  }
 }else{
  check([d.hook,d.caption,d.hashtags].join('\n').length<=2200,'TikTok-tekst langer dan 2200 tekens.');
  if(d.route==='upload')check(media.format==='video/mp4'&&[media.width,media.height].every(n=>n>=360&&n<=4096)&&media.duration>0&&media.duration<=600&&media.fps>=23&&media.fps<=60&&size<=4e9,'Controleer TikTok MP4, 360–4096 px, 23–60 fps, maximaal 10 min en 4 GB.');
 }
 return at;
}
function payload(d){
 return {title:d.title,description:d.description,hashtags:d.hashtags,tags:d.tags,category:d.category,language:d.language,
 privacy:d.privacy,kids:d.kids,paid:d.paid==='yes',synthetic:d.synthetic==='yes'};
}
function reconcile(j,v){
 const s=v.status;
 j.visibility=s.privacyStatus;
 j.observed=s.publishAt||null;
 if(['failed','rejected','deleted'].includes(s.uploadStatus)||v.processingDetails?.processingStatus==='failed')return 'Mislukt bij YouTube';
 if(s.privacyStatus==='public')return s.uploadStatus==='processed'?'Gepubliceerd':'Openbaar · verwerken';
 if(s.privacyStatus==='private'&&Date.parse(s.publishAt)===j.at)return 'Gepland bij YouTube';
 if(s.privacyStatus==='private'&&!s.publishAt&&j.intent==='cancel')return 'Geannuleerd · privé bevestigd';
 return 'Planning niet bevestigd · controleer YouTube Studio';
}
function createPlanner({all,get,save,file,account,call,metadata,run,status,active}){
 const tickets=new Map(),busy=new Set();
 const persist=j=>save('submission',j);
 const draftId=(id,p)=>'plan-'+id+'-'+p;
 const current=j=>get(j.id,'submission');
 const rows=()=>all('submission');
 const preference=(p,id)=>'preferences-'+p+'-'+id;
 function launch(j,bytes){
  const ctrl=new AbortController();
  j.running=true;j.waiting=false;j.status='Bezig met uploaden';persist(j);
  active.set(j.id,ctrl);
  void run(j,bytes,payload(j.settings),ctrl);
 }
 async function inspect(j){
  if(busy.has(j.id)||active.has(j.id)||!j.remote)return;
  busy.add(j.id);
  try{
   await status(j,(await account.check(j.platform,j.account)).token,call);
   j.running=false;j.checked=Date.now();persist(j);
  }catch{j.status='Uitkomst onbekend · controleer het platform';j.checked=Date.now();persist(j)}
  finally{busy.delete(j.id)}
 }
 async function change(j,at){
  check(j.platform==='youtube'&&j.remote&&j.at&&!j.reminder&&!busy.has(j.id)&&!active.has(j.id),'Controleer eerst de externe status.');
  busy.add(j.id);
  try{
   const {token}=await account.check(j.platform,j.account);
   const read=async()=> (await call(yt+'videos?part=snippet,status&id='+encodeURIComponent(j.remote),{headers:auth(token)})).body.items?.[0];
   const v=await read();
   check(v?.snippet.channelId===j.account&&v.status.privacyStatus==='private'&&Date.parse(v.status.publishAt)===j.at,'Externe planning gewijzigd. Controleer YouTube Studio.');
   future(j.at);
   if(at)future(at);
   const s=v.status;
   const body={id:j.remote,status:{privacyStatus:'private',license:s.license,embeddable:s.embeddable,publicStatsViewable:s.publicStatsViewable,selfDeclaredMadeForKids:s.selfDeclaredMadeForKids,containsSyntheticMedia:s.containsSyntheticMedia,publishAt:at?new Date(at).toISOString():undefined}};
   j.intent=at?'move':'cancel';j.previous=j.at;
   if(at)j.at=at;
   j.status='Wijziging controleren';persist(j);
   await call(yt+'videos?part=status',{...post(token,body),method:'PUT'});
   j.status=reconcile(j,await read());persist(j);
  }catch(e){
   j.status='Wijziging niet bevestigd · controleer YouTube Studio';persist(j);throw e;
  }finally{busy.delete(j.id)}
 }
 async function deliver(j){
  if(busy.has(j.id))return;
  busy.add(j.id);
  try{
   if(j.reminder){j.waiting=false;j.status='Herinnering · zelf afronden';persist(j);return}
   future(j.at+60000);
   const f=await file(j.clip);
   check(f.key===j.key,'Export gewijzigd');
   future(j.at+60000);
   if(current(j).waiting)launch(j,f.bytes);
  }catch(e){
   if(current(j).waiting){j.waiting=false;j.retryable=true;j.status=(e.safe||'Bestand ontbreekt')+' · opnieuw beoordelen';persist(j)}
  }finally{busy.delete(j.id)}
 }
 async function tick(){
  for(const j of rows()){
   if(j.waiting&&j.at<=Date.now())await deliver(j);
   else if(j.planned&&j.remote&&!/^(Gepubliceerd|Geannuleerd|Mislukt|Afronden|TikTok meldt|Privé bevestigd|Verborgen bevestigd)/.test(j.status)&&Date.now()-(j.checked||0)>300000)await inspect(j);
  }
 }
 async function action(a,b){
  const {id,p,key,d,jobId}=b;
  if(a==='planList')return {jobs:rows().map(j=>({...j,running:active.has(j.id),status:j.running&&!active.has(j.id)?'Onderbroken · controleer het platform':j.status})),drafts:all('planDraft')};
  if(['planCancel','planCheck','planMove'].includes(a)){
   const j=get(jobId,'submission');check(j);
   if(a==='planCheck')await inspect(j);
   else if(a==='planMove'){
    check(b.confirm===true&&j.at===b.previous&&j.hash===b.hash);
    let at;try{at=Time.resolve(b.local,b.offset)}catch(e){check(false,e.message)}
    await change(j,at);
   }else if(j.waiting){j.waiting=false;j.status='Geannuleerd';j.retryable=true;persist(j)}
   else if(active.has(j.id))active.get(j.id).abort();
   else await change(j);
   return {};
  }
  check(['youtube','tiktok'].includes(p)&&typeof id==='string');
  const uid=draftId(id,p),old=get(uid,'planDraft');
  if(a==='planPref'){
   const u=(await account.info(p)).profile;check(u&&u.id===b.account);
   const values=Object.fromEntries(['language','category','privacy','interactions','playlist','match'].map(k=>[k,String(d[k]||'').slice(0,150)]));
   save('planPref',{id:preference(p,u.id),values});return {};
  }
  if(a==='planSave'){
   check(d&&Object.values(d).every(x=>typeof x==='string')&&JSON.stringify(d).length<30000);
   check((old?.version||0)===b.version,'Concept elders gewijzigd. Open opnieuw.');
   const version=b.version+1;
   save('planDraft',{id:uid,clip:id,p,key,d,version,locks:b.locks});return {version};
  }
  check(old&&old.key===key&&old.version===b.version&&JSON.stringify(old.d)===JSON.stringify(d),'Concept gewijzigd. Opnieuw controleren.');
  const f=await file(id,true);check(f.key===key,'Export gewijzigd.');
  const at=validate(d,p,f.info,f.bytes.length,metadata),reminder=d.route==='reminder';
  if(a==='planReview'){
   let u={id:'local',name:'Lokaal'};
   if(!reminder){
    check(d.account,'Kies het account.');
    if(p==='youtube'&&at)check((await account.info(p)).granted?.includes(manage),'Koppel opnieuw met planningsrechten.');
    u=(await account.check(p,d.account)).profile;check(u.id===d.account);
   }
   const ticket=random();
   for(const [k,v] of tickets)if(v.until<Date.now()||v.uid===uid)tickets.delete(k);
   tickets.set(ticket,{uid,key,version:old.version,until:Date.now()+120000,account:u.id,name:u.name});
   return {ticket,hash:f.hash,name:u.name,account:u.id,at};
  }
  const v=tickets.get(b.ticket);tickets.delete(b.ticket);
  check(a==='planConfirm'&&b.confirm===true&&v?.uid===uid&&v.key===key&&v.until>Date.now()&&v.version===get(uid,'planDraft').version&&v.version===old.version,'Goedkeuring verlopen of gewijzigd.');
  if(at)future(at);
  check(!rows().some(j=>j.platform===p&&j.account===v.account&&j.hash===f.hash&&!j.retryable),'Al aangeboden. Controleer de planner.');
  const j={id:randomUUID(),planned:true,platform:p,account:v.account,name:v.name,clip:id,title:f.c.title,key,hash:f.hash,revision:f.c.revision,file:f.c.export.file,
   settings:d,created:new Date().toISOString(),at,reminder,percent:0};
  if(reminder||at&&p==='tiktok'){
   j.waiting=true;j.status=reminder?'Herinnering gepland':'Wacht op inboxlevering';persist(j);
  }else launch(j,f.bytes);
  return {jobId:j.id};
 }
 function suggestions(c,p,u,variant){
  const old=get(draftId(c.id,p),'planDraft'),pref=get(preference(p,u?.id),'planPref')?.values;
  const source=get(c.sourceId,'source')||{};
  if(!c.captions?.length&&!source.transcript?.length)source.transcript=all('transcript').filter(r=>r.sourceId===c.sourceId).flatMap(r=>r.segments);
  return {...suggest(c,source,pref,variant),old,pref};
 }
 return {action,tick,suggestions};
}
module.exports={createPlanner,manage,suggest,validate,reconcile,future};
