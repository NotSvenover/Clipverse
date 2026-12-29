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
 if(!required&&(value==null||value===''))return null;
 check(typeof value==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d{1,3})?)?(Z|[+-]\d\d:\d\d)$/.test(value)&&Date.parse(value)<=until,'Controleer datum, tijdzone en volgorde van de metingen.');
 check(new Date(value.slice(0,10)).toISOString().slice(0,10)===value.slice(0,10),'Controleer de kalenderdatum.');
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
function identity(input){
 const {platform,video}=input;
 if(platform==='instagram'){
  check(typeof video==='string'&&/^[\w-]{1,64}$/.test(video),'Controleer de code van de Instagram Reel.');
  return {platform,video};
 }
 return validate({platform,video,percent:0,views:0});
}
function postInfo(input,clip){
 const {platform,video}=identity(input);
 const standaloneReel=platform==='instagram'&&!clip&&input.withoutExport===true;
 const publishedAt=time(input.publishedAt,Date.now(),!standaloneReel);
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
// Public Reels may show a relative date only. A later exact time must agree
// with every observation. An established publication time is immutable.
function datedReel(post,input){
 if(post.platform!=='instagram'||!post.withoutExport||input.publishedAt==null||input.publishedAt==='')return post;
 const publishedAt=time(input.publishedAt,Date.now(),true);
 check(!post.publishedAt||post.publishedAt===publishedAt,'De plaatsingstijd van deze Reel staat al vast.');
 check(post.snapshots.every(s=>publishedAt<=s.at),'De Reel is eerder gemeten. Controleer de plaatsingstijd.');
 return {...post,publishedAt};
}
function snapshot(input,post){
 const {seconds,platform}=post;
 const at=time(input.at,Date.now(),true);
 const end=Date.parse(at);
 check(post.publishedAt==null?platform==='instagram'&&post.withoutExport===true:at>=post.publishedAt,'Meting ligt vóór de publicatie.');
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
 if(platform==='youtube'||platform==='instagram'){
  s.period=choice(input.period||(platform==='instagram'?'item':'lifetime'),platform==='instagram'?['lifetime','7d','28d','item','insight']:['lifetime','7d','28d','item']);
  if(['7d','28d'].includes(s.period)){
   const day=field(input.periodEnd,10);
   check(/^\d{4}-\d{2}-\d{2}$/.test(day)&&Number.isFinite(Date.parse(day))&&new Date(day).toISOString().slice(0,10)===day&&Date.parse(day)<=end+14*hour,'Vul de laatste dag van de Studio-periode in.');
   s.periodEnd=day;
  }
 }
 if(platform==='instagram'){
  // Plays can include replays. Reach is an estimate of unique accounts
  // and average watch time is a separate Insights measurement.
  s.promotion=choice(input.promotion||'unknown',['unknown','organic','boosted']);
  // Excluding self/friend activity does not remove paid traffic.
  s.adjusted={...s.organic};
  if(s.promotion!=='organic')for(const key of actions)s.organic[key]=null;
  // A dashboard can explicitly report viewers and the share of plays by
  // non-followers while showing neither reach nor a post-level date range.
  s.viewers=number(input.viewers,undefined,true);
  s.nonFollowerShare=number(input.nonFollowerShare,100);
  s.reach=number(input.reach,undefined,true);
  s.initialViews=number(input.initialViews,undefined,true);
  s.watchTotal=number(input.watchTotal);
  if(s.period==='item')check([s.viewers,s.nonFollowerShare,s.reach,s.initialViews,s.watchTotal,s.watch,s.followers,s.drop].every(v=>v==null)&&!input.retention?.length,
   'Kies voor Reel-inzichten een meetperiode. Bewaar de openbare teller apart.');
 }else if(platform==='youtube'){
  for(const key of ['shown','feedViews','engaged','feedEngaged'])s[key]=number(input[key],undefined,true);
  s.recognition=choice(input.recognition||'unknown',['unknown','short','other']);
  s.stayed=number(input.stayed,100);
  s.feedShare=number(input.feedShare,100);
  s.viewed=number(input.viewed,1000);
 }else{
  s.quickCheck=choice(input.quickCheck||'unknown',['unknown','unavailable','warning','noWarning']);
  s.completion=number(input.completion,100);
  s.forYou=number(input.forYou,100);
  // Studio can report a like peak and a loss at the same instant.
  // Neither timestamp identifies viewers or supplies an interaction count.
  s.likePeak=number(input.likePeak,seconds);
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
function feedTraffic(s){return s.feedViews>0||s.feedShare>0||s.feedEngaged>0}
// A rounded traffic-source share is not an impression count. Neither 0%
// nor zero total views establishes that the Short has never been displayed.
function conflictingFeed(s){
 return (s.shown===0||s.views===0)&&feedTraffic(s)||
  s.views!=null&&(s.feedViews>s.views||s.engaged>s.views||s.feedEngaged>s.views)||
  s.feedViews===0&&s.feedShare>0||s.feedViews!=null&&s.feedEngaged>s.feedViews||
  s.engaged!=null&&s.feedEngaged>s.engaged;
}
function guide(platform,s){
 if(platform==='tiktok'&&notices.hasNotice(s))return notices.reminder(s);
 if(s.eligibility==='restricted'||s.appeal==='denied')return 'Controleer eerst de beperking en de datum van het besluit. De aantallen verklaren de reden niet.';
 if(s.visibility!=='public')return 'Controleer de juiste versie, zichtbaarheid en verwerking voordat je de montage beoordeelt.';
 if(platform==='instagram'){
  if(s.period==='item')return 'De openbare teller van een Reel kan herhalingen bevatten. Neem de bereikte accounts en kijktijd alleen over als je die bij deze Reel kunt zien.';
  if(s.promotion==='boosted')return 'Deze Reel is gepromoot. Houd betaald bereik apart van organische resultaten.';
  if(s.period==='insight')return 'Instagram vermeldt hier geen meetperiode. Kijkers en bereikte accounts blijven apart. Het aandeel niet-volgers gaat over weergaven.';
  if(s.reach==null)return 'Vul de bereikte accounts in als Instagram dit toont. Het aantal weergaven van een Reel kan herhalingen bevatten.';
  if(s.promotion==='unknown')return 'Controleer of deze Reel is gepromoot voordat je het bereik beoordeelt.';
  if(s.watch==null)return 'Neem de gemiddelde kijktijd van deze Reel over uit Instagram. Herhalingen tellen mee voor de totale kijktijd.';
  return 'Vergelijk deze Reel alleen met even oude Reels uit dezelfde periode. Houd weergaven, bereik en nieuwe volgers uit elkaar.';
 }
 if(platform==='youtube'){
  if(s.period==='item')return 'De openbare teller zegt niets over vertoningen in de Shorts-feed. Controleer de verkeersbron in Studio.';
  if(s.recognition!=='short')return 'Controleer of Studio deze video als Short herkent. '+(s.shown==null?'Feedbereik onbekend.':'De distributie via de feed is nog niet beoordeeld.');
  if(conflictingFeed(s))return (s.shown===0?'Studio meldt nul vertoningen en toch verkeer. ':'De cijfers passen niet bij elkaar. ')+'Controleer de periode en de verkeersbron in Studio.';
  if(s.shown==null){
   const traffic=feedTraffic(s)?' Er kwamen wél kijkers via de Shorts-feed.':
    s.feedShare===0&&s.feedViews==null?' Studio toont een aandeel van 0%. Het aantal weergaven uit de feed ontbreekt.':'';
   const choice=s.stayed!=null?' ‘Bleef kijken’ beschrijft de kijkkeuze. Het aantal vertoningen blijft onbekend.':
    ' Neem ‘Weergegeven in feed’ alleen over als Studio dit aantal bij deze Short toont.';
   return 'Feedbereik onbekend.'+traffic+choice;
  }
  if(!s.shown)return 'Studio meldt nul vertoningen in de Shorts-feed. Controleer periode en rapportvertraging. Beoordeel de opening nog niet.';
  if(s.feedViews==null)return 'Vertoningen bekend. Zoek in Studio bij verkeersbron Shorts-feed naar de weergaven uit diezelfde periode.';
  if(s.shown<100||s.feedViews<30)return 'Nog weinig waarnemingen uit de feed. Vergelijk eerst de distributie van even oude Shorts. Kies nog geen betere opening.';
  if(s.views==null)return 'Vul de totale weergaven uit dezelfde periode in voordat je de kijkersreactie beoordeelt.';
  if(s.stayed==null)return 'Bleef kijken ontbreekt. Neem dit percentage over als Studio het toont. Je kunt het niet afleiden uit ‘Volledige weergaven’.';
  if(s.engaged==null||s.viewed==null)return 'Bekijk eerst welk aandeel bleef kijken. Studio laat bij ‘Gemiddeld percentage bekeken’ zien hoe ver die kijkers gemiddeld kwamen.';
  return 'Vergelijk bij vergelijkbaar bereik eerst wie bleef kijken, daarna de kijkdiepte. Bekijk de opening alleen bij terugkerend vroeg verlies.';
 }
 if(s.likePeak!=null&&s.likes===0)return 'Er staat een tijdstip met de meeste likes bij een totaal van nul likes. Controleer of beide gegevens bij dezelfde meting horen.';
 if(s.views==null||s.views<100)return 'Nog weinig kijkgegevens. Controleer de verkeersbron en meet later opnieuw. Het aantal views bewijst geen beperking.';
 if(s.likePeak!=null){
  if(s.drop==null)return 'Bekijk de scène met de meeste likes. Controleer apart waar kijkers afhaken als Studio dat toont.';
  if(s.likePeak===s.drop)return 'De meeste likes en de grootste uitval zijn op hetzelfde tijdstip gemeld. Het kan om verschillende kijkers gaan. Bekijk de scène terug.';
  return 'Bekijk de momenten met de meeste likes en de grootste uitval apart. Vergelijk het kijkersbehoud met even oude TikToks.';
 }
 if(!s.retention?.some(p=>p.sec<=3&&p.sec>0))return 'Noteer retentie na 1 en 3 seconden. Het aandeel Voor jou vertelt niet hoe vaak de clip is aangeboden.';
 return 'Vergelijk de eerste seconden en het uitkijken met even oude TikToks. Bekijk de scène bij terugkerende uitval.';
}
function summarize(post){
 const snapshots=post.snapshots.slice().sort((a,b)=>a.at.localeCompare(b.at));
 const published=Date.parse(post.publishedAt);
 let last=null,inconsistent=false;
 for(const s of snapshots){
  s.age=Number.isFinite(published)?(Date.parse(s.at)-published)/hour:null;
  s.velocity=null;
  if(s.age==null||!cumulative(s)||s.views==null)continue;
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
  if(!Number.isFinite(s.age)||!cumulative(s)||s.views==null)continue;
  const h=hours.find(h=>Math.abs(s.age-h)<=Math.min(h*.10,3));
  if(h&&(!result[h]||Math.abs(s.age-h)<Math.abs(result[h].age-h)))result[h]=s;
 }
 return result;
}
function median(values){
 const a=values.filter(Number.isFinite).sort((a,b)=>a-b);
 return a.length?(a[Math.floor((a.length-1)/2)]+a[Math.floor(a.length/2)])/2:null;
}
// A publication normally occupies one database row. Repeated inputs must
// not add votes or turn a conflicting history into a usable observation.
function publications(rows){
 const unique=new Map();
 for(const p of rows){
  const key=p.platform+':'+p.video;
  const prior=unique.get(key);
  if(!prior)unique.set(key,p);
  else if(prior.sourceId!==p.sourceId||prior.publishedAt!==p.publishedAt||p.inconsistent||p.restricted){
   unique.set(key,{...prior,inconsistent:true});
  }
 }
 return [...unique.values()];
}
// Compare distribution before comparing openings. One observation per upload
// per age, including zero-view uploads and independent of local media access.
function shortsReach(rows){
 const reports=hours.map(h=>({h,reported:0,unusable:0,unconfirmed:0,shown:0,zero:0,unknown:0,
  traffic:0,noTraffic:0,zeroShare:0,noBreakdown:0,zeroViews:0,missingViews:0,stayed:[]}));
 const shorts=publications(rows.filter(p=>p.platform==='youtube'));
 for(const p of shorts){
  for(const r of reports){
   const dist=s=>Math.abs(s.age-r.h);
   const s=p.snapshots.filter(s=>cumulative(s)&&dist(s)<=Math.min(r.h*.10,3))
    .sort((a,b)=>dist(a)-dist(b)||b.at.localeCompare(a.at))[0];
   if(!s)continue;
   if(p.inconsistent||p.restricted||s.visibility!=='public'||s.recognition!=='short'||conflictingFeed(s)||
     [s.views,s.shown,s.feedViews,s.feedShare,s.feedEngaged,s.stayed].every(v=>v==null)){
    r.unusable++;continue;
   }
   r.reported++;
   if(s.eligibility==='unknown')r.unconfirmed++;
   if(s.views===0)r.zeroViews++;
   if(s.views==null)r.missingViews++;
   if(s.shown==null)r.unknown++;else if(s.shown>0)r.shown++;else r.zero++;
   if(feedTraffic(s))r.traffic++;
   else if(s.feedViews===0)r.noTraffic++;
   else if(s.feedShare===0)r.zeroShare++;
   else r.noBreakdown++;
   if(Number.isFinite(s.stayed))r.stayed.push(s.stayed);
  }
 }
 // Each Short contributes its own reported choice once. The sample size is
 // the number of Shorts, never an inferred number of viewers or impressions.
 return {total:shorts.length,reports:reports.map(r=>({...r,stayed:{n:r.stayed.length,value:median(r.stayed)}}))};
}
// Count one actual reading per TikTok at each publication age. This is a
// descriptive view of delivery. It supplies neither labels nor ranking scores.
function tiktokReach(rows){
 const posts=publications(rows.filter(p=>p.platform==='tiktok'));
 const reports=[.5,1,...hours].map(h=>{
  const r={h,reported:0,restricted:0,unusable:0,unknown:0,zero:0,feed:0,sourceUnknown:0,views:null,readings:[]};
  const counts=[];
  for(const p of posts){
   let best=null,delta=Infinity;
   for(const s of p.snapshots){
    if(!cumulative(s)||!Number.isFinite(s.age))continue;
    const d=Math.round(Math.abs(s.age-h)*hour);
    // Compare in milliseconds so that readings at the exact tolerance
    // are included even when floating point hours cannot represent it.
    if(d>Math.round(Math.min(h*.10,3)*hour))continue;
    if(d<delta||(d===delta&&s.at>best.at)){best=s;delta=d}
   }
   if(!best)continue;
   if(p.restricted){r.restricted++;continue}
   if(p.inconsistent||best.visibility!=='public'||!Number.isSafeInteger(best.views)||best.views<0||
     (best.views===0&&best.forYou>0)){r.unusable++;continue}
   counts.push(best.views);
   r.reported++;
   // Preserve the actual pair. Public totals are descriptive, never training data.
   const likes=Number.isSafeInteger(best.likes)&&best.likes>=0?best.likes:null;
   const excluded=best.excluded?.likes;
   const net=Number.isSafeInteger(excluded)&&excluded>=0&&likes!==null&&excluded<=likes?likes-excluded:null;
   const rate=n=>best.views>0&&n!==null&&n<=best.views?100*n/best.views:null;
   // The post field is attribution, not an account total. Never borrow a
   // numerator from a reading at another age, even on the same post.
   const followers=Number.isSafeInteger(best.followers)&&best.followers>=0&&best.followers<=best.views?best.followers:null;
   const omit=best.excluded?.followers;
   const adjusted=followers!=null&&Number.isSafeInteger(omit)&&omit>=0&&omit<=followers?followers-omit:null;
   r.readings.push({video:p.video,title:p.title,at:best.at,age:best.age,views:best.views,likes,
    followers,adjustedFollowers:adjusted,followersPer1000:followers!=null&&best.views?1000*followers/best.views:null,
    likesPer100:rate(likes),correctedPer100:rate(net),watch:best.watch??null,drop:best.drop??null});
   if(!['eligible','noNotice'].includes(best.eligibility))r.unknown++;
   if(best.views===0)r.zero++;
   if(best.forYou>0)r.feed++;
   else if(best.forYou==null)r.sourceUnknown++;
  }
  r.readings.sort((a,b)=>b.at.localeCompare(a.at)||String(a.video).localeCompare(String(b.video)));
  const known=r.readings.filter(s=>s.views>0&&s.followers!=null);
  if(known.length){
   const total=key=>known.reduce((n,s)=>n+s[key],0);
   const views=total('views'),followers=total('followers');
   // An adjusted result is comparable only over the same denominator.
   const adjusted=known.every(s=>s.adjustedFollowers!=null)?total('adjustedFollowers'):null;
   r.follows={n:known.length,views,followers,per1000:1000*followers/views,
    adjustedPer1000:adjusted==null?null:1000*adjusted/views};
  }
  r.views=median(counts);
  return r;
 });
 return {total:posts.length,reports};
}
// Adjacent physical observations give an exact change, even if neither
// falls inside a comparison band. Do not mix periods or bridge notices.
function recentChange(p){
 if(p.platform!=='tiktok'||p.restricted||p.inconsistent)return null;
 const [a,b]=p.snapshots.slice(-2);
 if(!a||!b||![a,b].every(s=>cumulative(s)&&s.visibility==='public'&&
    Number.isSafeInteger(s.views)&&s.views>=0&&!(s.views===0&&s.forYou>0)))return null;
 const elapsed=Date.parse(b.at)-Date.parse(a.at);
 if(!(elapsed>0)||b.views<a.views)return null;
 return {elapsed,from:a.views,to:b.views};
}
// Group comparable observations only. Counts and medians are descriptive.
// Match within a 5-second band, same creator, topic, format, slot & age.
function cohorts(rows){
 const groups=new Map();
 for(const post of publications(rows)){
  if(!['tiktok','youtube'].includes(post.platform))continue;
  if(post.withoutExport||post.inconsistent||post.restricted||!post.creator||!post.topic||!post.format||!post.slot)continue;
  const checks=checkpoints(post);
  const usable=s=>s?.visibility==='public'&&['eligible','noNotice'].includes(s.eligibility)&&s.views!=null&&
   (post.platform!=='youtube'||s.recognition==='short'&&!conflictingFeed(s));
  for(const [h,s] of Object.entries(checks)){
   if(!usable(s))continue;
   const band=5*Math.floor(post.seconds/5);
   const fields=[post.platform,post.creator,post.topic,post.format,post.slot,band,+h,s.eligibility];
   const key=JSON.stringify(fields);
   if(!groups.has(key))groups.set(key,{fields,items:[]});
   const before=checks[6];
   const growth=+h===48&&usable(before)&&before.eligibility===s.eligibility?s.views-before.views:null;
   groups.get(key).items.push({post,s,growth});
  }
 }
 return [...groups.values()].filter(g=>g.items.length>=2);
}
function compare(rows){
 return cohorts(rows).map(({fields,items})=>{
  const variants=[];
  const platformMetrics=fields[0]==='youtube'?['shown','feedViews','feedShare','engaged','feedEngaged','stayed','viewed']:['completion'];
  for(const [variant,group] of Map.groupBy(items,i=>i.post.variant||'Onbekend')){
   const stats={};
   for(const k of ['views','growth',...platformMetrics,'watch','early',...actions]){
    const values=group.map(({s,growth})=>k==='growth'?growth:k==='early'?s.retention?.find(p=>p.sec===3)?.percent:actions.includes(k)?adjustedRate(s,k):s[k]).filter(Number.isFinite);
    if(values.length)stats[k]={n:values.length,value:median(values)};
   }
   variants.push({variant,n:group.length,stats});
  }
  return {fields,variants};
 });
}
// Per-edit feedback is anchored to the saved render clock. Use the same
// inverse mapping as the comparison player, including speed and repeated shots.
// A decision can be restored in the editor, but it is never a rendered
// component a viewer can point to or provide feedback about.
const {elements:restorable,groups}=require('../public/versions');
const elements=Object.fromEntries(Object.entries(restorable).filter(([key])=>key!=='review'));
const beats={none:'Niet van toepassing',opening:'Opening',setup:'Aanloop',reveal:'Onthulling',reaction:'Reactie',ending:'Einde'};
function reviewTarget(input,clip,raw){
 const element=choice(input.element??'all',Object.keys(elements));
 const beat=choice(input.beat??'none',Object.keys(beats));
 const point=number(input.point,clip.seconds);
 const target={element,beat,point,sourcePoint:null};
 if(point===null)return target;
 check(Number.isFinite(clip.seconds)&&point<clip.seconds,'Kies een moment vóór het einde van deze versie.');
 if(!raw)return target;
 const timeline=require('./creative-timeline');
 const parts=raw.segments??[raw];
 if(Array.isArray(parts)&&parts.length&&parts.length<=500){
  const bound=Math.max(...parts.map(p=>p.end));
  if(Number.isFinite(bound)&&bound>0){
   const plan=timeline.plan(raw,{duration:clip.seconds,fps:raw.export?.media?.fps},bound);
   target.sourcePoint=timeline.sourceAt(plan,point);
  }
 }
 return target;
}

// Compare the selected properties, never the publication or an unrelated
// revision. Omit the old settings from the response, especially media paths.
function projection(doc,element){
 if(element==='all')return require('./versions').snapshot(doc);
 const state=Object.fromEntries(groups[element].map(k=>[k,doc[k]]));
 if(element==='audio'||element==='inserts')
  state.layers=(doc.layers||[]).filter(layer=>(layer.kind==='sound')===(element==='audio'));
 if(['camera','gameplay','layout'].includes(element)){
  const key=element==='layout'?'background':element;
  state.frame=doc.frameLayers?.[key];
  state.shots=(doc.frameLayers?.shots||[]).filter(s=>s[key]!==undefined).map(s=>[s.start,s.end,s[key]]);
 }
 return state;
}
function followUp(row,prior,raw,versions){
 check(prior&&prior.clipId===row.clipId&&prior.sourceId&&prior.sourceId===row.sourceId&&
  Number.isSafeInteger(prior.revision)&&prior.revision<row.revision&&
  (prior.element??'all')===row.element&&prior.correction,'Kies een eerdere correctie voor dit onderdeel van dezelfde clip.');
 let changed=null;
 if(versions){
  try{
   const original=versions.load(raw,prior.revision);
   changed=!require('node:util').isDeepStrictEqual(projection(original,row.element),projection(raw,row.element));
  }catch(e){if(e.status!==404)throw e}
 }
 return {...row,previous:{id:prior.id,revision:prior.revision,changed}};
}

// The post already owns its dated metrics. Keep only links to matching
// reviews, leaving older, unpublished and differently rendered edits separate.
function reviewIndex(reviews){
 const index=new Map(),key=p=>p.stamp&&p.clipId&&p.sourceId&&Number.isSafeInteger(p.revision)?
  JSON.stringify([p.sourceId,p.clipId,p.revision,p.stamp]):null;
 for(const r of reviews){
  const id=key(r);if(!id)continue;
  if(!index.has(id))index.set(id,[]);
  index.get(id).push(r.id);
 }
 return post=>index.get(key(post))||[];
}
function review(input,clip,raw){
 const story=choice(input.story||'unknown',['unknown','approve','reject','duplicate']);
 const edit=choice(input.edit||'unknown',['unknown','approve','reject']);
 const correction=field(input.correction,800);
 check(story!=='unknown'||edit!=='unknown'||correction,'Kies een oordeel of beschrijf een correctie.');
 const target=reviewTarget(input,clip,raw);
 check(story!=='duplicate'||whole(target),'Kies de hele clip om een vergelijkbaar verhaal over te slaan.');
 return {...clip,...target,id:'review:'+crypto.randomUUID(),story,edit,correction,at:new Date().toISOString()};
}
const whole=r=>(r.element??'all')==='all'&&(r.beat??'none')==='none'&&r.point==null;
// Older imports may retain a derived rate without its underlying exclusions.
// Reconcile the raw total, corrections and denominator before counting a vote.
function adjustedRate(s,k){
 const total=s[k],omitted=s.excluded?.[k];
 if(!Number.isSafeInteger(s.views)||s.views<=0||!Number.isSafeInteger(total)||
    !Number.isSafeInteger(omitted)||omitted<0||omitted>total)return null;
 const rate=1000*(total-omitted)/s.views;
 return s.rates?.[k]===rate?rate:null;
}
// Conservative ranking tie-breaker, never a filter or duration target.
// Product safeguards, not external thresholds. Each source votes once.
// A story vote is independent of edit approval. Two matched social groups
// must agree on both retention and adjusted shares within a single platform.
function selector(all,platform,get){
 const votes=new Map(),add=(band,v)=>{
  if(!votes.has(band))votes.set(band,[]);
  votes.get(band).push(v);
 };
 const band=seconds=>Math.floor(seconds/5);
 const reviews=all('evidence-review').filter(r=>whole(r)&&
  ['approve','reject','duplicate'].includes(r.story)&&r.sourceId&&r.seconds>0).sort((a,b)=>a.at.localeCompare(b.at));
 // A corrected duplicate cancels a previous judgement on this exact edit.
 // It cannot cancel an independent choice from the same recording.
 const editKey=r=>JSON.stringify([r.sourceId,r.clipId,r.revision,r.stamp]);
 const perEdit=new Map(reviews.map(r=>[editKey(r),r]));
 // The server calls this for each analysis window. Read only the reviewed
 // clips instead of deserialising the entire library on each pass.
 const clips=new Map(!get&&reviews.length?all('clip').map(c=>[c.id,c]):[]);
 const current=reviews.filter(r=>{
  if(r.story==='duplicate'||perEdit.get(editKey(r))!==r)return false;
  if(get&&!clips.has(r.clipId))clips.set(r.clipId,get(r.clipId,'clip'));
  const c=clips.get(r.clipId);
  if(!c||c.sourceId!==r.sourceId||c.revision!==r.revision)return true;
  const f=c.editorialFeedback,ref=f?.momentReview;
  if(r.linkedMoment&&!ref)return false;
  if(ref&&ref.revision===r.revision&&ref.artifact===(c.export?.artifact??'')&&ref.at>=r.at)
   return f.momentVerdict===(r.story==='approve'?'keep':'reject');
  return true;
 });
 const latest=[...new Map(current.map(r=>[r.sourceId,r])).values()];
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
   const valid=items.filter(({post:p,s})=>p.sourceId&&!used.has(p.sourceId)&&s.checked===true&&s.views>=300&&
    adjustedRate(s,'shares')!=null&&Number.isFinite(s[metric])&&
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
// Percentages shown under Interactie refer to all likes on this one reading.
// Keep them out of snapshots, corrected rates, and the automatic selector.
// A later correction appends a version and must identify the version it saw.
function recordLikeTiming(post,input){
 check(post?.platform==='tiktok'&&post.id===input.postId,'Kies een TikTok-meting.');
 const snapshot=post.snapshots.find(s=>s.at===input.at);
 check(snapshot?.likes>0,'Kies een meting met het totale aantal likes.');
 const versions=post.likeTimings||[];
 const last=versions.findLast(v=>v.at===snapshot.at);
 check((last?.version??0)===input.version,'De verdeling is gewijzigd. Open de meting opnieuw.');
 const raw=input.points;
 check(Array.isArray(raw)&&raw.length>0&&raw.length<=1000,'Geef 1 tot 1.000 meetpunten op.');
 const points=raw.map(p=>{
  const sec=number(p?.sec,post.seconds??86400,true),percent=number(p?.percent,100);
  check(sec!=null&&percent!=null,'Gebruik per regel een hele seconde en een percentage.');
  return {sec,percent};
 }).sort((a,b)=>a.sec-b.sec);
 check(new Set(points.map(p=>p.sec)).size===points.length,'Gebruik elke seconde één keer.');
 // Whole-number percentages can add up to 101% or more. Check the lowest
 // plausible total, without normalising, filling gaps or demanding a full series.
 const lowerBound=points.reduce((sum,p)=>sum+Math.max(0,p.percent-.5),0);
 check(lowerBound<=100+1e-8,'Deze percentages kunnen samen geen verdeling van de likes zijn.');
 check(!last||JSON.stringify(points)!==JSON.stringify(last.points),'Deze verdeling is al bewaard.');
 const row={at:snapshot.at,version:input.version+1,recordedAt:new Date().toISOString(),source:'TikTok Studio · Interactie',points};
 return {...post,likeTimings:[...versions,row]};
}
function register(app,{all,get,save,DATA,desktopRoot,versions,db}){
 app.get('/api/evidence',(req,res)=>{
  const history=all('clip');
  const clips=history.filter(c=>!c.trashedAt).map(c=>describe(c,DATA)).sort((a,b)=>String(b.created).localeCompare(String(a.created)));
  const rows=posts(all);
  const find=require('./calendar').linkedCopies(DATA,desktopRoot);
  const reviews=all('evidence-review'),matching=reviewIndex(reviews);
  res.json({clips,posts:rows.map(p=>{
   const near=checkpoints(p);
   return {...p,reviewIds:matching(p),receipt:find(p),recentChange:recentChange(p),incident:p.platform==='tiktok'?notices.history(p.snapshots):null,snapshots:p.snapshots.map(s=>({...s,guidance:guide(p.platform,s)})),checkpoints:hours.map(h=>({h,views:near[h]?.views??null}))};
  }),cohorts:compare(rows),reviews,elements,beats,shortsReach:shortsReach(rows),tiktokReach:tiktokReach(rows),
   legacyFeed:all('yt-feed').map(({video,shown,at,stayed})=>({video,shown,at,stayed})).sort((a,b)=>b.at.localeCompare(a.at)),
   metrics:reports(DATA,history,all('metric'),rows).map(({platform,video,clipId,revision,views,percent})=>({platform,video,clipId,revision,views,percent})),
   growth:require('./social-results').snapshot(DATA,all('growth')).map(({platform,video,at,views,shares,ownShares,saves,comments,studio})=>({
    platform,video,at,views,shares,ownShares:ownShares??null,saves,comments,ret3:studio?.ret?.[3],ret10:studio?.ret?.[10],followers:studio?.gained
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
   if(route==='review'&&whole(record)&&record.story!=='unknown'){
    // Keep the player's single moment choice and the append-only review in
    // sync. Both writes use the same local transaction and export identity.
    const clip=get(record.clipId,'clip');
    const verdict=record.story==='approve'?'keep':record.story;
    clip.editorialFeedback=require('./editorial-preferences').vote(clip,{verdict});
    clip.editorialFeedback.momentReview.at=record.at;
    record.linkedMoment=true;
    db?.exec('BEGIN IMMEDIATE');
    try{
     save('evidence-review',record);
     save('clip',clip);
     db?.exec('COMMIT');
    }catch(error){db?.exec('ROLLBACK');throw error}
   }else save(route==='review'?'evidence-review':'evidence',record);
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
  const raw=get(clip.clipId,'clip'),row=review(input,clip,raw);
  if(!input.follows)return row;
  check(typeof input.follows==='string'&&input.follows.length<=90);
  return followUp(row,get(input.follows,'evidence-review'),raw,versions);
 });
 function compatible(post){
  const metric=get('metric:'+post.platform+':'+post.video,'metric');
  check(!metric?.clipId||metric.clipId===post.clipId&&(metric.revision==null||metric.revision===post.revision),'De bestaande meting is aan een andere versie gekoppeld.');
 }
 write('like-timing',input=>{
  check(typeof input.postId==='string'&&input.postId.startsWith('evidence:tiktok:'),'Kies een TikTok-meting.');
  return recordLikeTiming(get(input.postId,'evidence'),input);
 });
 write('attach',input=>{
  const {platform,video}=identity(input);
  const previous=get('evidence:'+platform+':'+video,'evidence');
  check(previous?.withoutExport&&previous.id===input.postId,'Kies een bestaande meting zonder export.');
  const post=postInfo({...input,publishedAt:datedReel(previous,input).publishedAt},current(input));
  compatible(post);
  for(const s of previous.snapshots){
   check(!(s.drop>post.seconds||s.likePeak>post.seconds||s.retention.some(p=>p.sec>post.seconds)),'Deze export is korter dan de vastgelegde meetpunten.');
  }
  if(previous.likeTimings){
   const latest=new Map(previous.likeTimings.map(v=>[v.at,v.points]));
   check([...latest.values()].every(points=>points.every(p=>p.sec<=post.seconds)),'Deze export is korter dan de vastgelegde likeverdeling.');
   post.likeTimings=previous.likeTimings;
  }
  return {...post,creator:post.creator||previous.creator||'',originalTitle:previous.title,linkedAt:new Date().toISOString(),snapshots:previous.snapshots};
 });
 write('snapshot',input=>{
  const {platform,video}=identity(input);
  const id='evidence:'+platform+':'+video;
  const previous=get(id,'evidence');
  check(!previous||input.postId===id,'Deze publicatie bestaat al. Kies de bestaande koppeling.');
  check(previous||!input.postId,'Publicatie niet gevonden.');
  const post=previous?datedReel(previous,input):postInfo(input,input.withoutExport===true?null:current(input));
  if(!previous&&!post.withoutExport)compatible(post);
  const s=snapshot(input,post);
  check(!post.snapshots.some(r=>r.at===s.at&&(r.period||'lifetime')===(s.period||'lifetime')&&r.periodEnd===s.periodEnd),'Op dit tijdstip is al een meting voor deze periode opgeslagen.');
  return {...post,snapshots:[...post.snapshots,s]};
 });
 return {selector:(read,platform)=>selector(read,platform,get)};
}
module.exports={register,posts,stamp,selector,compare,checkpoints,snapshot,summarize,review,postInfo,guide,shortsReach,tiktokReach,recentChange};
