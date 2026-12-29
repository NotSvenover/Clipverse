'use strict';
const fs=require('node:fs'),path=require('node:path');
const selection=require('./selection-five');
const H=3600000;
function due(rows,measurements,now){
 const found=new Map(measurements.map(m=>[m.id,m]));
 const jobs=new Map();
 for(const row of rows){
  const platform=row.platform?.toLowerCase(),video=row.videoId;
  if(row.status!=='studio'||!row.clip||!(platform==='tiktok'?/^\d{15,22}$/:platform==='youtube'?/^[\w-]{11}$/:null)?.test(video))continue;
  const age=(now-Date.parse(row.at))/H;
  for(const hour of [1,6,24,72]){
   const id='post5:'+platform+':'+video+':'+hour;
   const old=found.get(id);
   if(age>=hour&&age<hour+({1:.5,6:1,24:3,72:6})[hour]&&(!old||old.error&&now-old.at>=15*60000))
    jobs.set(id,{id,video,platform,hour,clip:row.clip,planned:row.at});
  }
 }
 return [...jobs.values()];
}
function number(v){
 if(v==null||v===''||!Number.isSafeInteger(+v)||+v<0)return null;
 return +v;
}
function tiktok(html,video){
 const raw=html.match(/<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__"[^>]*>(.*?)<\/script>/s);
 const d=raw&&JSON.parse(raw[1]).__DEFAULT_SCOPE__?.['webapp.video-detail']?.itemInfo?.itemStruct;
 if(d?.id!==video||d.secret||!d.stats)throw Error('Geen openbare TikTok-meting');
 const s=d.stats;
 return {views:number(s.playCount),likes:number(s.diggCount),comments:number(s.commentCount),saves:number(s.collectCount),shares:number(s.shareCount),published:Number(d.createTime)*1000};
}
async function collect(job,config,account){
 if(job.platform==='tiktok'){
  if(!/^[a-zA-Z0-9._]{2,30}$/.test(config.handle||''))throw Error('TikTok-naam ontbreekt');
  const r=await fetch('https://www.tiktok.com/@'+config.handle+'/video/'+job.video,{signal:AbortSignal.timeout(12000),redirect:'error',headers:{'User-Agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'}});
  if(!r.ok)throw Error('Geen openbare TikTok-meting');
  return tiktok(await r.text(),job.video);
 }
 const {auth,yt,request}=require('./accounts');
 const info=await account.info('youtube');
 if(!info.profile?.id)throw Error('YouTube opnieuw koppelen');
 const {token,profile}=await account.check('youtube',info.profile.id);
 const {body}=await request(yt+'videos?part=snippet,status,statistics&id='+job.video,{headers:auth(token),signal:AbortSignal.timeout(12000)});
 const item=body.items?.[0];
 if(item?.status?.privacyStatus!=='public'||item.snippet.channelId!==profile.id)throw Error('Geen openbare Short');
 const s=item.statistics;
 return {views:number(s.viewCount),likes:number(s.likeCount),comments:number(s.commentCount),published:Date.parse(item.snippet.publishedAt)};
}
function register(app,{all,get,save,DATA,account,enabled}){
 const config=()=>get('config5','config5')||{};
 const list=()=>all('post5');
 const read=()=>{try{return JSON.parse(fs.readFileSync(path.join(DATA,'calendar.json'),'utf8')).rows||[]}catch{return []}};
 // These public counters have no eligibility or retention context.
 // Keep them available for inspection but out of candidate ranking.
 function context(){
  return {topics:selection.topics(get('viral-feed-cache','viral-feed')?.snapshot?.cache?.items,config(),Date.now())};
 }
 let running=false;
 async function tick(){
  if(!enabled||running||!config().track)return;
  running=true;
  try{
   for(const job of due(read(),list(),Date.now()).slice(0,8)){
    if(!config().track)break;
    const at=Date.now();
    try{
     const sample=await collect(job,config(),account);
     if(sample.views==null||!Number.isFinite(sample.published)||Math.abs(sample.published-Date.parse(job.planned))>15*60000)throw Error('Tijd of meting wijkt af');
     save('post5',{...job,...sample,at});
    }catch{save('post5',{...job,at,error:job.platform==='youtube'?'Controleer YouTube-koppeling of zichtbaarheid':'Geen openbare meting beschikbaar'})}
   }
  }finally{running=false}
 }
 function report(){
  const cfg=config(),titles=new Map(read().map(r=>[r.clip,r.name]));
  const restricted=new Set(require('./evidence').posts(all).filter(p=>p.restricted).map(p=>p.platform+':'+p.video));
  return {...context(),terms:cfg.until>Date.now()?cfg.terms:[],track:!!cfg.track,handle:cfg.handle||'',
   results:list().slice().sort((a,b)=>b.at-a.at).slice(0,40).map(x=>({...x,title:get(x.clip,'clip')?.hook||titles.get(x.clip),restriction:restricted.has(x.platform+':'+x.video)}))};
 }
 app.post('/api/five/feedback',(req,res)=>{
  const {id,dimension,verdict}=req.body||{},clip=get(id,'clip');
  const preferences=require('./editorial-preferences');
  if(!clip||clip.trashedAt)return res.status(400).json({error:'Kies een bestaand concept.'});
  if(!preferences.validChoice(dimension,verdict))return res.status(400).json({error:'Kies een beoordeling voor dit onderdeel.'});
  const feedback=preferences.vote(clip,req.body);
  if(!feedback)return res.status(409).json({error:'Deze beoordeling past niet bij de huidige versie. Open de clip opnieuw.'});
  if(Object.keys(feedback).length)clip.editorialFeedback=feedback;
  else delete clip.editorialFeedback;
  save('clip',clip);
  res.json({id,verdict,feedback});
 });
 app.get('/api/five',(_,res)=>res.json(report()));
 app.post('/api/five',(req,res)=>{
  const {terms,track,handle}=req.body||{};
  if(!Array.isArray(terms)||terms.length>20||terms.some(x=>typeof x!=='string'||!x.trim()||x.length>70)||typeof track!=='boolean'||typeof handle!=='string'||!/^([a-zA-Z0-9._]{2,30})?$/.test(handle))return res.status(400).json({error:'Controleer de TikTok-naam en maximaal 20 zoektermen.'});
  const old=config(),keep=req.body.keepTerms===true;
  save('config5',{id:'config5',terms:keep?old.terms||[]:[...new Set(terms.map(x=>x.trim()))],until:keep?old.until||0:Date.now()+48*H,track,handle});
  res.json(report());
 });
 return {context,tick};
}
module.exports={register,collect,tiktok,due};
