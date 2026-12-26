'use strict';
// Append-only, local observations. No inferred upload times or platform decisions.
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const {validate,reports}=require('./learning');
const notices=require('./eligibility');
const actions=['likes','comments','shares','saves','followers'];
const hours=[2,6,24,48,72,168];
const hour=3600000;
function check(condition,message='Controleer de ingevoerde waarden.'){
 if(!condition)throw Error(message);
}
function field(value,max=180){
 check(value==null||typeof value==='string'&&value.length<=max,'Tekst ontbreekt of is te lang (max. '+max+').');
 return value?.trim()||'';
}
function choice(value,list){
 check(list.includes(value));
 return value;
}
function number(value,max=Number.MAX_SAFE_INTEGER,count=false){
 if(value==null||value==='')return null;
 check(Number.isFinite(value)&&value>=0&&value<=max&&(!count||Number.isSafeInteger(value)),'Controleer aantallen, percentages en tijdstippen.');
 return value;
}
function time(value,until=Date.now(),required=false){
 if(!required&&!value)return null;
 check(typeof value==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d{1,3})?)?(Z|[+-]\d\d:\d\d)$/.test(value)&&Date.parse(value)<=until,'Controleer datum, tijdzone en volgorde van de metingen.');
 return new Date(value).toISOString();
}
function stamp(c,DATA){
 const file=c?.export?.file;
 if(!file||c.trashedAt||path.basename(file)!==file||!file.endsWith('.mp4'))return null;
 try{
  const stat=fs.lstatSync(path.join(DATA,'exports',file),{bigint:true});
  if(!stat.isFile()||!stat.size)return null;
  return crypto.createHash('sha256').update([file,c.export.revision,stat.ino,stat.size,stat.mtimeNs,stat.birthtimeNs].join('|')).digest('hex');
 }catch{return null}
}
function describe(c,DATA){
 const current=c.export?.revision===c.revision;
 const seconds=current&&c.export?.media?.duration||require('../public/cut-order').playbackDuration(c);
 return {clipId:c.id,sourceId:c.sourceId,revision:c.revision,stamp:current?stamp(c,DATA):null,
  title:c.hook||c.title||'Naamloze clip',seconds,laugh:c.components?.laughter==null?null:!!c.components.laughter,created:c.created};
}
function postInfo(input,clip){
 const {platform,video}=validate({...input,percent:0,views:0});
 const publishedAt=time(input.publishedAt,Date.now(),true);
 if(!clip&&input.withoutExport===true){
  check(!input.clipId&&!input.stamp&&input.revision==null,'Kies één export of meet zonder export.');
  const title=field(input.postTitle)||video;
  return {id:'evidence:'+platform+':'+video,platform,video,publishedAt,title,creator:field(input.postCreator),withoutExport:true,snapshots:[]};
 }
 check(clip?.stamp&&clip.seconds>0&&input.stamp===clip.stamp,'Kies de actuele export die bij deze publicatie hoort.');
 const post={...clip,id:'evidence:'+platform+':'+video,platform,video,publishedAt,snapshots:[]};
 for(const k of ['topic','creator','format','slot','variant','firstFrame','firstLine'])post[k]=field(input[k]);
 for(const k of ['setup','reveal','reaction'])post[k]=number(input[k],clip.seconds);
 const beats=[post.setup,post.reveal,post.reaction].filter(Number.isFinite);
 check(beats.every((v,i)=>!i||v>=beats[i-1]),'Controleer de volgorde van aanloop, onthulling en reactie.');
 return post;
}
function snapshot(input,post){
 const {seconds,platform}=post;
 const at=time(input.at,Date.now(),true);
 const end=Date.parse(at);
 check(at>=post.publishedAt,'Meting ligt vóór de publicatie.');
 const s={at,recordedAt:new Date().toISOString(),source:field(input.source),traffic:field(input.traffic),
  visibility:choice(input.visibility||'unknown',['unknown','public','private','processing']),
  eligibility:choice(input.eligibility||'unknown',['unknown','eligible','noNotice','restricted']),
  scope:choice(input.scope||'unknown',['unknown','account','post']),
  notice:field(input.notice,3000),reference:field(input.reference,500),
  appeal:choice(input.appeal||'unknown',['unknown','none','pending','denied','granted']),
  firstObserved:time(input.firstObserved,end),effectiveAt:time(input.effectiveAt,end),decisionAt:time(input.decisionAt,end),
  views:number(input.views,undefined,true),watch:number(input.watch),drop:number(input.drop,seconds),
  checked:input.checked===true,excluded:{},rates:{},organic:{}};
 check(s.source,'Vul de bron van de meting in.');
 if(s.eligibility==='restricted'||['pending','denied','granted'].includes(s.appeal)){
  check(s.notice&&s.scope!=='unknown','Noteer de letterlijke melding en de reikwijdte.');
 }
 for(const key of actions){
  const count=s[key]=number(input[key],undefined,true);
  const omit=s.excluded[key]=number(input.excluded?.[key],undefined,true);
  check(omit===null||count!==null&&omit<=count,'Vul bij uitsluitingen ook het juiste totaal in.');
  const net=s.organic[key]=omit===null?null:count-omit;
  s.rates[key]=net!==null&&s.views>0?1000*net/s.views:null;
 }
 if(platform==='youtube'){
  for(const key of ['shown','feedViews','engaged','feedEngaged'])s[key]=number(input[key],undefined,true);
  s.recognition=choice(input.recognition||'unknown',['unknown','short','other']);
  s.period=choice(input.period||'lifetime',['lifetime','7d','28d','item']);
  if(['7d','28d'].includes(s.period)){
   const day=field(input.periodEnd,10);
   check(/^\d{4}-\d{2}-\d{2}$/.test(day)&&Number.isFinite(Date.parse(day))&&new Date(day).toISOString().slice(0,10)===day&&Date.parse(day)<=end+14*hour,'Vul de laatste dag van de Studio-periode in.');
   s.periodEnd=day;
  }
  s.stayed=number(input.stayed,100);
  s.feedShare=number(input.feedShare,100);
  s.viewed=number(input.viewed,1000);
 }else{
  s.quickCheck=choice(input.quickCheck||'unknown',['unknown','unavailable','warning','noWarning']);
  s.completion=number(input.completion,100);
  s.forYou=number(input.forYou,100);
 }
 const points=input.retention??[];
 check(Array.isArray(points)&&points.length<=1000);
 s.retention=points.map(p=>{
  const sec=number(p?.sec,seconds),percent=number(p?.percent,1000);
  check(sec!=null&&percent!=null,'Controleer de retentiepunten.');
  return {sec,percent};
 }).sort((a,b)=>a.sec-b.sec);
 check(new Set(s.retention.map(p=>p.sec)).size===points.length,'Gebruik één retentiepercentage per tijdstip.');
 return s;
}
// Dated consumption reports and public item counters are not cumulative
// analytics since upload. Older observations used the latter convention.
function cumulative(s){return !s.period||s.period==='lifetime'}
// A rounded traffic-source share is not an impression count. Neither 0%
// nor zero total views establishes that the Short has never been displayed.
function conflictingFeed(s){
 return (s.shown===0||s.views===0)&&(s.feedViews>0||s.feedShare>0)||
  s.views!=null&&(s.feedViews>s.views||s.engaged>s.views)||
  s.feedViews===0&&s.feedShare>0||s.feedViews!=null&&s.feedEngaged>s.feedViews||
  s.engaged!=null&&s.feedEngaged>s.engaged;
}
function guide(platform,s){
 if(platform==='tiktok'&&notices.hasNotice(s))return notices.reminder(s);
 if(s.eligibility==='restricted'||s.appeal==='denied')return 'Controleer eerst de beperking en de datum van het besluit. De aantallen verklaren de reden niet.';
 if(s.visibility!=='public')return 'Controleer de juiste versie, zichtbaarheid en verwerking voordat je de montage beoordeelt.';
 if(platform==='youtube'){
  if(s.period==='item')return 'De openbare teller zegt niets over vertoningen in de Shorts-feed. Controleer de verkeersbron in Studio.';
  if(s.recognition!=='short')return 'Controleer of Studio deze video als Short herkent. '+(s.shown==null?'Feedbereik onbekend.':'De distributie via de feed is nog niet beoordeeld.');
  if(conflictingFeed(s))return (s.shown===0?'Studio meldt nul vertoningen en toch verkeer. ':'De cijfers passen niet bij elkaar. ')+'Controleer de periode en de verkeersbron in Studio.';
  if(s.shown==null){
   if(s.feedViews>0||s.feedShare>0)return 'Feedbereik onbekend. Er kwamen wél kijkers via de Shorts-feed. Het aantal vertoningen ontbreekt. Bekijk wie bleef kijken zodra er genoeg gegevens zijn.';
   return 'Feedbereik onbekend. Neem ‘Getoond in feed’ over als Studio dit toont. Zonder dat aantal kun je nog niet zeggen of mensen meteen doorswipen.';
  }
  if(!s.shown)return 'Studio meldt nul vertoningen in de Shorts-feed. Controleer periode en rapportvertraging. Beoordeel de opening nog niet.';
  if(s.feedViews==null)return 'Vertoningen bekend. Zoek in Studio bij verkeersbron Shorts-feed naar de weergaven uit diezelfde periode.';
  if(s.shown<100||s.feedViews<30)return 'Nog weinig waarnemingen uit de feed. Vergelijk eerst de distributie van even oude Shorts. Kies nog geen betere opening.';
  if(s.views==null)return 'Vul de totale weergaven uit dezelfde periode in voordat je de kijkersreactie beoordeelt.';
  if(s.stayed==null)return 'Bleef kijken ontbreekt. Neem dit percentage rechtstreeks over uit Studio. Betrokken weergaven geven dat percentage niet.';
  if(s.engaged==null||s.viewed==null)return 'Vergelijk eerst welk aandeel bleef kijken. Vul betrokken weergaven en het gemiddeld bekeken percentage aan voor de kijkdiepte.';
  return 'Vergelijk bij vergelijkbaar bereik eerst wie bleef kijken, daarna de kijkdiepte. Bekijk de opening alleen bij terugkerend vroeg verlies.';
 }
 if(s.views==null||s.views<100)return 'Nog weinig kijkgegevens. Controleer de verkeersbron en meet later opnieuw. Het aantal views bewijst geen beperking.';
 if(!s.retention?.some(p=>p.sec<=3&&p.sec>0))return 'Noteer retentie na 1 en 3 seconden. Het aandeel Voor jou vertelt niet hoe vaak de clip is aangeboden.';
 return 'Vergelijk de eerste seconden en het uitkijken met even oude TikToks. Bekijk de scène bij terugkerende uitval.';
}
function summarize(post){
 const snapshots=post.snapshots.slice().sort((a,b)=>a.at.localeCompare(b.at));
 let last=null,inconsistent=false;
 for(const s of snapshots){
  s.age=(Date.parse(s.at)-Date.parse(post.publishedAt))/hour;
  s.velocity=null;
  if(!cumulative(s)||s.views==null)continue;
  if(last){
   if(s.views<last.views)inconsistent=true;
   else if(s.age>last.age)s.velocity=(s.views-last.views)/(s.age-last.age);
  }
  last=s;
 }
 const restricted=snapshots.some(notices.hasNotice);
 return {...post,snapshots,restricted,inconsistent};
}
function posts(all){return all('evidence').map(summarize)}
function checkpoints(p){
 const result={};
 for(const s of p.snapshots){
  if(!cumulative(s)||s.views==null)continue;
  const h=hours.find(h=>Math.abs(s.age-h)<=Math.min(h*.10,3));
  if(h&&(!result[h]||Math.abs(s.age-h)<Math.abs(result[h].age-h)))result[h]=s;
 }
 return result;
}
function median(values){
 const a=values.filter(Number.isFinite).sort((a,b)=>a-b);
 return a.length?(a[Math.floor((a.length-1)/2)]+a[Math.floor(a.length/2)])/2:null;
}
// Compare distribution before comparing openings. One observation per upload
// per age, including zero-view uploads and independent of local media access.
function shortsReach(rows){
 const reports=hours.map(h=>({h,reported:0,unusable:0,unconfirmed:0,shown:0,zero:0,unknown:0,
  traffic:0,noTraffic:0,noBreakdown:0,zeroViews:0,missingViews:0}));
 const shorts=rows.filter(p=>p.platform==='youtube');
 for(const p of shorts){
  for(const r of reports){
   const dist=s=>Math.abs(s.age-r.h);
   const s=p.snapshots.filter(s=>cumulative(s)&&dist(s)<=Math.min(r.h*.10,3))
    .sort((a,b)=>dist(a)-dist(b)||b.at.localeCompare(a.at))[0];
   if(!s)continue;
   if(p.inconsistent||p.restricted||s.visibility!=='public'||s.recognition!=='short'||conflictingFeed(s)||
     [s.views,s.shown,s.feedViews,s.feedShare].every(v=>v==null)){
    r.unusable++;continue;
   }
   r.reported++;
   if(s.eligibility==='unknown')r.unconfirmed++;
   if(s.views===0)r.zeroViews++;
   if(s.views==null)r.missingViews++;
   if(s.shown==null)r.unknown++;else if(s.shown>0)r.shown++;else r.zero++;
   if(s.feedViews>0||s.feedShare>0)r.traffic++;
   else if(s.feedViews===0)r.noTraffic++;
   else r.noBreakdown++;
  }
 }
 return {total:shorts.length,reports};
}
// Group comparable observations only. Counts and medians are descriptive.
// Match within a 5-second band, same creator, topic, format, slot & age.
function cohorts(rows){
 const groups=new Map();
 for(const post of rows){
  if(post.withoutExport||post.inconsistent||post.restricted||!post.creator||!post.topic||!post.format||!post.slot)continue;
  const checks=checkpoints(post);
  for(const [h,s] of Object.entries(checks)){
   if(s.visibility!=='public'||!['eligible','noNotice'].includes(s.eligibility)||s.views===null||post.platform==='youtube'&&conflictingFeed(s))continue;
   const band=5*Math.floor(post.seconds/5);
   const fields=[post.platform,post.creator,post.topic,post.format,post.slot,band,+h,s.eligibility];
   const key=JSON.stringify(fields);
   if(!groups.has(key))groups.set(key,{fields,items:[]});
   const before=checks[6];
   const growth=+h===48&&before?.views!=null&&before.eligibility===s.eligibility&&before.visibility==='public'?s.views-before.views:null;
   groups.get(key).items.push({post,s,growth});
  }
 }
 return [...groups.values()].filter(g=>g.items.length>=2);
}
function compare(rows){
 return cohorts(rows).map(({fields,items})=>{
  const variants=[];
  for(const [variant,group] of Map.groupBy(items,i=>i.post.variant||'Onbekend')){
   const stats={};
   for(const k of ['views','growth','shown','feedViews','engaged','feedEngaged','stayed','viewed','completion','watch','early',...actions]){
    const values=group.map(({s,growth})=>k==='growth'?growth:k==='early'?s.retention.find(p=>p.sec===3)?.percent:actions.includes(k)?s.rates[k]:s[k]).filter(Number.isFinite);
    if(values.length)stats[k]={n:values.length,value:median(values)};
   }
   variants.push({variant,n:group.length,stats});
  }
  return {fields,variants};
 });
}
function review(input,clip){
 const story=choice(input.story||'unknown',['unknown','approve','reject']);
 const edit=choice(input.edit||'unknown',['unknown','approve','reject']);
 const correction=field(input.correction,800);
 check(story!=='unknown'||edit!=='unknown'||correction,'Kies een oordeel of beschrijf een correctie.');
 return {...clip,id:'review:'+crypto.randomUUID(),story,edit,correction,at:new Date().toISOString()};
}
// Conservative ranking tie-breaker, never a filter or duration target.
// Product safeguards, not external thresholds. Each source votes once.
// A story vote is independent of edit approval. Two matched social groups
// must agree on both retention and adjusted shares within a single platform.
function selector(all,platform){
 const votes=new Map(),add=(band,v)=>{
  if(!votes.has(band))votes.set(band,[]);
  votes.get(band).push(v);
 };
 const band=seconds=>Math.floor(seconds/5);
 const reviews=all('evidence-review').filter(r=>r.story!=='unknown'&&r.sourceId&&r.seconds>0).sort((a,b)=>a.at.localeCompare(b.at));
 const latest=[...new Map(reviews.map(r=>[r.sourceId,r])).values()];
 for(const [b,rows] of Map.groupBy(latest,r=>band(r.seconds))){
  const rates=[true,false].map(flag=>{
   const arm=rows.filter(r=>r.laugh===flag);
   return arm.length>=8?arm.filter(r=>r.story==='approve').length/arm.length:null;
  });
  if(rates.every(Number.isFinite)&&Math.abs(rates[0]-rates[1])>=.5)add(b,Math.sign(rates[0]-rates[1]));
 }
 if(['tiktok','youtube'].includes(platform)){
  const used=new Set(),results=new Map();
  for(const {fields,items} of cohorts(posts(all).filter(p=>p.platform===platform))){
   if(fields[6]!==72||fields[7]!=='eligible')continue;
   const metric=platform==='youtube'?'viewed':'completion';
   const valid=items.filter(({post:p,s})=>p.sourceId&&!used.has(p.sourceId)&&s.checked&&s.views>=300&&s.rates.shares!==null&&s[metric]!=null&&
    (platform!=='youtube'||s.recognition==='short'&&s.engaged>=100&&s.shown>=100&&s.feedViews>=30&&s.stayed!=null&&
     s.feedViews<=s.views&&s.engaged<=s.views&&s.feedEngaged<=s.feedViews&&s.feedEngaged<=s.engaged));
   const unique=[...new Map(valid.map(i=>[i.post.sourceId,i])).values()];
   const arms=[true,false].map(flag=>unique.filter(i=>i.post.laugh===flag));
   if(arms.some(a=>a.length<5))continue;
   const delta=fn=>median(arms[0].map(fn))-median(arms[1].map(fn));
   const retention=delta(i=>i.s[metric]),shares=delta(i=>i.s.rates.shares);
   const b=band(fields[5]);
   if(!results.has(b))results.set(b,[]);
   results.get(b).push(Math.abs(retention)>=5&&Math.abs(shares)>=1&&retention*shares>0?Math.sign(retention):0);
   unique.forEach(i=>used.add(i.post.sourceId));
  }
  for(const [b,signs] of results)if(signs.length>=2&&signs[0]&&signs.every(s=>s===signs[0]))add(b,signs[0]);
 }
 const score=(seconds,laugh)=>{
  const v=votes.get(band(seconds));
  return v&&v.every(s=>s===v[0])?v[0]*(laugh?1:-1):0;
 };
 score.active=!!votes.size;
 score.samples=latest.length;
 return score;
}
function register(app,{all,get,save,DATA,desktopRoot}){
 app.get('/api/evidence',(req,res)=>{
  const history=all('clip');
  const clips=history.filter(c=>!c.trashedAt).map(c=>describe(c,DATA)).sort((a,b)=>String(b.created).localeCompare(String(a.created)));
  const rows=posts(all);
  const find=require('./calendar').linkedCopies(DATA,desktopRoot);
  res.json({clips,posts:rows.map(p=>{
   const near=checkpoints(p);
   return {...p,receipt:find(p),incident:p.platform==='tiktok'?notices.history(p.snapshots):null,snapshots:p.snapshots.map(s=>({...s,guidance:guide(p.platform,s)})),checkpoints:hours.map(h=>({h,views:near[h]?.views??null}))};
  }),cohorts:compare(rows),reviews:all('evidence-review'),shortsReach:shortsReach(rows),
   legacyFeed:all('yt-feed').map(({video,shown,at,stayed})=>({video,shown,at,stayed})).sort((a,b)=>b.at.localeCompare(a.at)),
   metrics:reports(DATA,history,all('metric')).map(({platform,video,clipId,revision,views,percent})=>({platform,video,clipId,revision,views,percent})),
   growth:require('./social-results').snapshot(DATA,all('growth')).map(({platform,video,at,views,shares,ownShares,saves,comments,studio})=>({
    platform,video,at,views,shares,ownShares:ownShares||null,saves,comments,ret3:studio?.ret?.[3],ret10:studio?.ret?.[10],followers:studio?.gained
   }))});
 });
 app.get('/api/evidence/replay/:clipId/:stamp',(req,res)=>{
  const clip=get(req.params.clipId,'clip');
  if(stamp(clip,DATA)!==req.params.stamp)return res.sendStatus(404);
  res.set('Cache-Control','no-store');
  res.sendFile(path.join(DATA,'exports',clip.export.file));
 });
 function write(route,fn){
  app.post('/api/evidence/'+route,(req,res)=>{
   if(!req.is('application/json')||!req.body)return res.sendStatus(400);
   let record;
   try{record=fn(req.body)}
   catch(error){return res.status(400).json({error:error.message})}
   save(route==='review'?'evidence-review':'evidence',record);
   res.json({id:record.id});
  });
 }
 function current(input){
  const c=get(input.clipId,'clip');
  check(c&&!c.trashedAt&&c.revision===input.revision,'Deze clip is veranderd. Open de huidige versie opnieuw.');
  return describe(c,DATA);
 }
 write('review',input=>{
  const clip=current(input);
  check(input.stamp===clip.stamp,'Export gewijzigd. Open de clip opnieuw.');
  return review(input,clip);
 });
 function compatible(post){
  const metric=get('metric:'+post.platform+':'+post.video,'metric');
  check(!metric?.clipId||metric.clipId===post.clipId&&(metric.revision==null||metric.revision===post.revision),'De bestaande meting is aan een andere versie gekoppeld.');
 }
 write('attach',input=>{
  const {platform,video}=validate({...input,percent:0,views:0});
  const previous=get('evidence:'+platform+':'+video,'evidence');
  check(previous?.withoutExport&&previous.id===input.postId,'Kies een bestaande meting zonder export.');
  const post=postInfo({...input,publishedAt:previous.publishedAt},current(input));
  compatible(post);
  for(const s of previous.snapshots){
   check(!(s.drop>post.seconds||s.retention.some(p=>p.sec>post.seconds)),'Deze export is korter dan de vastgelegde meetpunten.');
  }
  return {...post,creator:post.creator||previous.creator||'',originalTitle:previous.title,linkedAt:new Date().toISOString(),snapshots:previous.snapshots};
 });
 write('snapshot',input=>{
  const {platform,video}=validate({...input,percent:0,views:0});
  const id='evidence:'+platform+':'+video;
  const previous=get(id,'evidence');
  check(!previous||input.postId===id,'Deze publicatie bestaat al. Kies de bestaande koppeling.');
  check(previous||!input.postId,'Publicatie niet gevonden.');
  const post=previous||postInfo(input,input.withoutExport===true?null:current(input));
  if(!previous&&!post.withoutExport)compatible(post);
  const s=snapshot(input,post);
  check(!post.snapshots.some(r=>r.at===s.at&&(r.period||'lifetime')===(s.period||'lifetime')&&r.periodEnd===s.periodEnd),'Op dit tijdstip is al een meting voor deze periode opgeslagen.');
  return {...post,snapshots:[...post.snapshots,s]};
 });
}
module.exports={register,posts,stamp,selector,compare,checkpoints,snapshot,summarize,review,postInfo,guide,shortsReach};
