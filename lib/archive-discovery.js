'use strict';
const {day,seconds,bounds,fail,idPattern,plan,context,valid}=require('./archive');
const {network}=require('./resources');
const {inspect}=require('./ingest');
let auth;
const url=id=>'https://www.twitch.tv/videos/'+id;
// Keep the latency sample comparable to earlier header timings, but only
// count success after the body completes. Local pacing and storage checks
// must not spend the remote timeout or turn into provider failures.
async function readArchive(request,signal,{timeout=30000,report,check,onTransportFailure}={}){
 await network.waitForBackground(signal);
 signal.throwIfAborted();
 const deadline=new AbortController(),active=AbortSignal.any([signal,deadline.signal]);
 const started=performance.now();
 let timer,began,latency,remaining=timeout;
 function resume(){
  began=performance.now();
  timer=setTimeout(()=>deadline.abort(new DOMException('Archive read timed out','TimeoutError')),Math.max(1,remaining));
 }
 function pause(){
  clearTimeout(timer);
  timer=undefined;
  remaining-=performance.now()-began;
 }
 resume();
 try{
  const res=await request(active);
  latency=performance.now()-started;
  signal.throwIfAborted();
  if(!res.ok){
   pause();
   const rate=res.status===429;
   network.probe(latency,!rate&&res.status<500,'archive',rate?'CLIPVERSE_RATE':undefined);
   await res.body?.cancel().catch(()=>{});
   throw Object.assign(Error('Twitch '+res.status),{status:res.status});
  }
  if(Number(res.headers.get('content-length'))>25e6){
   pause();
   await res.body?.cancel().catch(()=>{});
   fail('Een fragment overschrijdt de downloadgrens.','size');
  }
  const chunks=[];
  let total=0;
  for await(const buf of res.body){
   pause();
   report?.(buf.length);
   await network.consume(buf.length,signal);
   if((total+=buf.length)>25e6)fail('Een fragment overschrijdt de downloadgrens.','size');
   check?.(total);
   chunks.push(buf);
   resume();
  }
  signal.throwIfAborted();
  if(!total)throw Error('Leeg fragment');
  pause();
  network.probe(latency,true);
  return Buffer.concat(chunks,total);
 }catch(error){
  if(timer!==undefined&&!signal.aborted){
   network.probe(latency??performance.now()-started,false);
   onTransportFailure?.();
  }
  signal.throwIfAborted();
  throw error;
 }finally{clearTimeout(timer)}
}
async function get(resource,params,signal){
 auth??=require('./twitch-access').access();
 const credentials=await auth.get();
 if(!credentials.clientId||!credentials.token)fail('Koppel Twitch in Instellingen of plak de directe opnamelink.','credentials');
 let body;
 try{
  body=await readArchive(active=>fetch('https://api.twitch.tv/helix/'+resource+'?'+new URLSearchParams(params),{
   signal:active,redirect:'error',
   headers:{'Client-Id':credentials.clientId,Authorization:'Bearer '+credentials.token}}),signal,{timeout:15000});
 }catch(error){
  if(error.status===401)fail('Controleer de Twitch-koppeling of gebruik een opnamelink.','credentials');
  throw error;
 }
 const data=JSON.parse(new TextDecoder().decode(body));
 if(!Array.isArray(data.data))throw Error('Twitch response');
 return data;
}
function video(row,user){
 if(!idPattern.test(row?.id)||!Number.isFinite(Date.parse(row.created_at)))return;
 if(row.viewable&&row.viewable!=='public')return;
 let duration;
 try{duration=seconds(row.duration)}catch{return}
 if(!duration)return;
 return {id:row.id,streamId:row.stream_id||null,host:row.user_name||user?.display_name||row.user_login||'Twitch',
  login:row.user_login||user?.login,userId:row.user_id||user?.id,date:row.created_at,duration,
  title:String(row.title||'').slice(0,200),
  muted:Array.isArray(row.muted_segments)?row.muted_segments.filter(s=>Number.isFinite(s.offset)&&s.offset>=0&&s.duration>0)
   .map(s=>({start:s.offset,end:Math.min(duration,s.offset+Number(s.duration))})):null};
}
// An explicit VOD time range may already be archived while the channel is live.
// Never infer one from a rolling channel, automatic search or a saved checkpoint.
const fixed=(t,opts)=>!!t.id&&opts.mode!=='gaps'&&(t.mark!=null||opts.from!=null||opts.to!=null);
function verify(info,id,range){
 const {raw,meta}=info||{};
 if(!raw||raw.has_drm||raw.is_ad||raw.is_advertisement)fail('Geen toegankelijke losse opname.','restricted');
 if(meta?.originalUrl!==url(id)||raw.id!=null&&String(raw.id).replace(/^v/,'')!==id)fail('De opgehaalde opname hoort bij een andere bron.','identity');
 if(raw.is_live||raw.live_status==='is_live'||meta.liveStatus==='live'){
  if(raw.is_live!==true||raw.was_live!==true||raw.extractor_key!=='TwitchVod'||raw.id!=='v'+id||
    meta.platform!=='Twitch'||meta.kind!=='vod'||!Number.isFinite(Date.parse(meta.published))||
    raw.availability!=null&&raw.availability!=='public'||!Number.isFinite(meta.duration)||!Number.isFinite(raw.duration))
   fail('Geen toegankelijke losse opname.','restricted');
  if(!valid(range)||range.start<0||range.end+context>Math.min(meta.duration,raw.duration))
   fail('Deze uitzending loopt nog. Kies een tijdvak dat minstens 2½ minuut geleden eindigde.','growing');
 }
 return info;
}
async function lookup(t,opts,used,signal,{helix=get,load=inspect,list=false}={}){
 if(t.id){
  // ID lookup never falls through to the newest upload on the channel.
  let page;
  try{page=await helix('videos',{id:t.id},signal)}
  catch(e){if(e.archiveCode!=='credentials')throw e}
  if(page){
   const row=page.data.find(x=>x.id===t.id);
   if(row?.viewable&&row.viewable!=='public')fail('Toegang tot deze opname is beperkt.','restricted');
   const vod=video(row);
   if(vod)return [vod];
   fail('Twitch vindt deze opname niet. Verwijderd, verlopen of beperkt is niet vast te stellen.','unavailable');
  }
  signal.throwIfAborted();
  await network.waitForBackground(signal);
  const info=await load(url(t.id),signal),meta=info?.meta;
  verify(info,t.id,fixed(t,opts)&&info?.raw?.is_live?bounds(meta?.duration,opts,t.mark):undefined);
  const vod={id:t.id,host:meta.creator||'Twitch',date:meta.published||null,duration:meta.duration,
   title:String(meta.title||'').slice(0,200),muted:null,streamId:null,anchorState:'unavailable'};
  // Keep signed URLs only in memory and never serialize the extractor payload.
  Object.defineProperty(vod,'inspection',{value:info});
  return [vod];
 }
 const [user]=(await helix('users',{login:t.name},signal)).data;
 if(!user)fail('Onbekend kanaal. Controleer de Twitch-naam.','channel');
 const rows=[],ids=new Set(),cursors=new Set();
 let after;
 for(let page=0;page<20;page++){
  signal.throwIfAborted();
  const result=await helix('videos',{user_id:user.id,type:'archive',first:100,sort:'time',...(after?{after}:{})},signal);
  let past=false;
  for(const row of result.data){
   if(ids.has(row.id))continue;
   ids.add(row.id);
   const item=video(row,user);
   if(!item)continue;
   const local=day.format(new Date(item.date));
   if(opts.date&&local<opts.date){past=true;continue}
   if(opts.date&&opts.date!==local)continue;
   // The hourly check only admits new broadcasts. A manual full scan can
   // still fill in a previously sampled recording through its checkpoints.
   if(!list&&!opts.date&&used.has(item.id)){
    if(opts.latestOnly)fail('De nieuwste opname staat al in de studio.','seen');
    if(opts.mode!=='full'&&opts.mode!=='gaps')continue;
   }
   rows.push(item);
   if(!list)return rows;
  }
  after=result.pagination?.cursor;
  if(!after||past||list&&!opts.date&&rows.length>=100)break;
  if(cursors.has(after)||page===19)fail('Twitch levert geen volgende pagina. Probeer de exacte opnamelink.','pagination');
  cursors.add(after);
 }
 if(!rows.length)fail(opts.date?'Geen opname gestart op deze datum. Kies een andere dag of plak een link.':'Geen nieuwe opname gevonden.','empty');
 return rows;
}
async function anchors(vod,signal,helix=get,now=Date.now()){
 const from=Math.floor(Date.parse(vod.date)/60000)*60000;
 // Include clips made after the broadcast. The provider truncates to minutes.
 const end=Math.min(Math.ceil(now/60000)*60000,from+(Math.ceil(vod.duration/60)+1+1440)*60000);
 const ranges=[[from,end]],seen=new Set(),rows=[];
 let pages=0,partial=false;
 while(ranges.length&&pages<24){
  const [a,b]=ranges.shift();
  if(!Number.isFinite(a)||b<=a)continue;
  const cursors=new Set();
  let after,size=0;
  do{
   signal.throwIfAborted();
   const result=await helix('clips',{broadcaster_id:vod.userId,started_at:new Date(a).toISOString(),
    ended_at:new Date(b).toISOString(),first:100,...(after?{after}:{})},signal);
   pages++;size+=result.data.length;
   for(const c of result.data){
    if(c.video_id!==vod.id||c.broadcaster_id&&c.broadcaster_id!==vod.userId||
      !Number.isFinite(c.vod_offset)||c.vod_offset<0||c.vod_offset>=vod.duration||!c.id||seen.has(c.id))continue;
    seen.add(c.id);rows.push(c);
   }
   after=result.pagination?.cursor;
   if(size>=1000){
    // Split saturated queries, with a minute of overlap and bounded budget.
    if(b-a>3*60000){
     const mid=Math.floor((b+a)/120000)*60000;
     ranges.push([a,mid+60000],[mid,b]);
    }else partial=true;
    break;
   }
   if(after&&(cursors.has(after)||pages>=24)){partial=true;break}
   cursors.add(after);
  }while(after);
 }
 return {rows,partial:partial||!!ranges.length};
}
function cluster(clips,vod,count){
 const list=[],seen=new Set();
 for(const c of clips.filter(c=>!/(?:address|doxx?|phone number|leak(?:ed|ing)?|private info)/i.test(c.title)&&c.video_id===vod.id&&
   Number.isFinite(c.vod_offset)&&c.vod_offset>=0&&c.vod_offset<(vod.duration??Infinity)&&Number.isFinite(c.duration)&&c.duration>0)
   .sort((a,b)=>a.vod_offset-b.vod_offset)){
  if(c.id&&seen.has(c.id))continue;
  if(c.id)seen.add(c.id);
  const end=Math.min(c.vod_offset+Math.min(c.duration,60),vod.duration??Infinity);
  const views=Math.max(0,Number(c.view_count)||0),title=String(c.title||'').slice(0,200);
  const ref=/^https:\/\/(?:clips\.twitch\.tv|(?:www\.)?twitch\.tv)\/[\w/-]+$/.test(c.url||'')?c.url:undefined;
  const prev=list.at(-1);
  if(prev&&prev.offset+prev.duration>c.vod_offset){
   prev.votes++;
   prev.duration=Math.max(prev.duration,end-prev.offset);
   if(views>prev.views)Object.assign(prev,{views,title,ref});
  }else list.push({offset:c.vod_offset,duration:end-c.vod_offset,views,votes:1,title,ref});
 }
 const weight=x=>Math.log1p(x.views)+Math.min(3,x.votes-1)*.5;
 list.sort((a,b)=>weight(b)-weight(a));
 if(count!=='auto')return list.slice(0,count);
 if(!list.length)return [];
 const median=list[Math.floor(list.length/2)].views;
 const floor=Math.max(1,median,list[0].views*.12);
 return list.filter(p=>p.views>=floor||p.votes>=2);
}
async function discover(t,opts,used,signal,services={}){
 const [vod]=await lookup(t,opts,used,signal,services);
 vod.range=bounds(vod.duration,opts,t.mark);
 if(fixed(t,opts))vod.fixedWindow=true;
 vod.mode=opts.mode;vod.count=opts.count;vod.marks=opts.marks;
 vod.anchors=[];
 // An empty, delayed or unavailable optional anchor feed is not a missing VOD.
 if(vod.userId&&opts.mode==='quick'&&vod.range.mark==null){
  try{
   const result=await anchors(vod,signal,services.helix);
   vod.anchors=cluster(result.rows,vod,opts.count);
   vod.anchorState=result.partial?'partial':vod.anchors.length?'available':'empty';
  }catch(e){
   signal.throwIfAborted();
   vod.anchorState=/429/.test(e.message)?'limit':'unavailable';
  }
 }
 vod.picks=plan(vod);
 return vod;
}
module.exports={url,get,readArchive,video,verify,lookup,anchors,cluster,discover};
