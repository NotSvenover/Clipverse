'use strict';
const {randomUUID}=require('node:crypto');
const defaults=['lacy','jynxzi','stableronaldo','marlon','jasontheween','caseoh_','clix','xqc','kaicenat'];
function channels(input){
 const invalid=()=>{throw Error('Vul geldige Twitch-namen of kanaallinks in. Voeg een YouTube-link apart toe.')};
 if(!Array.isArray(input)||!input.length)invalid();
 return [...new Set(input.map(value=>{
  if(typeof value!=='string')invalid();
  const name=value.trim().replace(/^@/,'');
  if(!/^[a-z0-9_]{2,25}$/i.test(name)&&!/^(?:https?:\/\/)?(?:(?:www|m)\.)?twitch\.tv\/[a-z0-9_]+(?:\/(?:videos|about|schedule))?\/?(?:[?#]\S*)?$/i.test(name))invalid();
  const link=name.includes('/')?name:'twitch.tv/'+name;
  const match=require('./ingest').recognize(/^https?:/i.test(link)?link:'https://'+link);
  if(match.kind!=='channel'||match.platform!=='Twitch')invalid();
  return match.url.split('/').pop();
 }))];
}
const channelUrl=name=>'https://www.twitch.tv/'+name;
// Screen the tail first. The expensive pass still sees the entire setup.
function trigger(audio,hits,chat=false){
 const levels=[];
 for(let i=0;i+4000<=audio.length;i+=4000){
  let sum=0;for(let j=i;j<i+4000;j++)sum+=audio[j]*audio[j];
  levels.push(Math.sqrt(sum/4000));
 }
 if(chat)return 'Chatpiek';
 if(hits?.some((h,i)=>h.score>=.21&&hits.some((b,j)=>j!==i&&b.score>=.16&&Math.abs(b.time-h.time)<1.5)))return 'Lachreactie';
 const sorted=[...levels].sort((a,b)=>a-b);
 const threshold=Math.max(.045,3.2*(sorted[Math.floor(sorted.length/2)]||0));
 if(levels.some((v,i)=>v>threshold&&levels[i+1]>threshold*.75))return 'Stem- of geluidspiek';
 return null;
}
async function screen(media,file,end,chat,signal){
 const {data}=await media.run(['-ss',String(Math.max(0,Math.floor((end-21)/.48)*.48)),'-i',file,'-t','22','-vn','-ar','16000','-ac','1','-f','f32le','pipe:1'],undefined,2*1024*1024,undefined,signal);
 const audio=new Float32Array(data.buffer.slice(data.byteOffset,data.byteOffset+data.length));
 const hits=await require('./laughter').scan(audio,signal);
 return trigger(audio,hits,chat);
}
function register(app,{all,get,save,inspect,launch,monitors,limit,stopping,optionsFor,network=require('./resources').network}){
 const key='live-five',read=()=>get(key,key)||{id:key,names:defaults,until:0,status:{}};
 // New names join the front of the current probe queue. Keep two probes in
 // flight across edits, including a stop followed immediately by a new run.
 const queue=[],probing=new Map();
 const active=()=>new Map(all('monitor').filter(m=>monitors.has(m.id)||m.enabled||m.resumeOnce||m.resumeUntil>Date.now()).map(m=>[m.url,m]));
 const owns=(s,m)=>s.run&&m.groupRun===s.run;
 const running=s=>s.until>Date.now();
 const slots=map=>[...map.values()].filter(m=>!['offline','upcoming','waiting','reconnecting'].includes(m.status)).length;
 const broadcast=m=>m.meta?.broadcastId||m.probeBroadcastId;
 function sharedSource(info,busy){
  const m=info?.owner&&busy.get(info.owner);
  return m?.platform==='Twitch'&&info.broadcastId&&String(broadcast(m))===info.broadcastId?m:null;
 }
 // A recording may still serve other names after the name that opened it
 // leaves the group. Keep its original controller and clock until the final
 // verified consumer leaves. Never take ownership of an independent session.
 function releaseUnused(s,urls,busy=active()){
  const used=new Set();
  for(const name of s.names){
   used.add(channelUrl(name));
   const shared=sharedSource(s.status[name],busy);
   if(shared)used.add(shared.url);
  }
  for(const url of urls){
   const m=busy.get(url);
   if(m&&owns(s,m)&&!used.has(url))abort(m);
  }
 }
 let draining;
 async function probe(name,run,controller){
  const valid=s=>!controller.signal.aborted&&!stopping()&&running(s)&&run===s.run&&s.names.includes(name);
  const url=channelUrl(name);
  if(!valid(read())||active().has(url))return;
  let result;
  try{
   // Queue time, including provider backoff, is not time spent asking
   // Twitch. inspect starts its own 16s deadline after network admission.
   const {meta,raw}=await inspect(url,controller.signal,true);
   const s=read(),busy=active();
   if(!valid(s)||busy.has(url))return;
   const live=meta.liveStatus==='live',id=live&&meta.broadcastId?String(meta.broadcastId):null;
   const shared=id&&[...busy.values()].find(m=>m.platform==='Twitch'&&String(broadcast(m))===id);
   const channelId=String(raw?.channel_id||meta.channelId||'').trim();
   // Only collapse aliases verified by this session's platform metadata.
   // Similar display names, or two distinct broadcasts, are not sufficient.
   const canonical=channelId&&s.names.find(other=>{
    const known=s.status[other];
    return other!==name&&known?.channelId===channelId&&known.broadcastId===id;
   });
   if(canonical){
    const owner=s.status[name]?.owner;
    s.names=s.names.filter(n=>n!==name);
    s.aliases={...s.aliases,[name]:canonical};
    delete s.status[name];
    save(key,s);
    if(owner)releaseUnused(s,[owner]);
    return;
   }
   result={state:live?'waiting':'offline',at:Date.now(),broadcastId:id,channelId:channelId||null};
   const reason=live&&!shared&&network?.waitReason(raw);
   if(shared){
    result.state='shared';result.owner=shared.url;
   }else if(reason){
    result.waitingSince=s.status[name]?.waitingSince||result.at;
    result.waitReason=reason;
   }else if(live&&slots(busy)<limit()){
    // Keep the original recorder clock across a transport failure. A fresh
    // lookup must first verify this exact run, name and broadcast. Removing a
    // name also removes its pointer, so a later addition starts independently.
    const ref=s.status[name]?.monitorId||s.status[name]?.previousId;
    const prior=id&&ref&&!monitors.has(ref)&&get(ref,'monitor');
    const resume=prior&&owns(s,prior)&&prior.url===url&&prior.platform==='Twitch'&&
     prior.broadcastId==='Twitch:'+id&&prior.captureId&&!['done','stopping'].includes(prior.status)?prior:null;
    result.monitorId=resume?.id||randomUUID();
    launch({...resume,id:result.monitorId,groupRun:s.run,url,kind:'channel',platform:'Twitch',created:resume?.created||new Date().toISOString(),
     probeBroadcastId:id,minutes:s.untilShutdown?null:(s.until-Date.now())/60000,resumeUntil:s.untilShutdown?null:s.until,enabled:false,watchlist:false,
     options:optionsFor({preset:'viral-streamer',storyMix:true,language:'en',selection:'1',threshold:58,duration:26,...s.options,fastLive:true})},
     {meta,raw,at:result.at});
    result.state='connecting';
   }else if(live)result.waitingSince=s.status[name]?.waitingSince||result.at;
  }catch(error){
   const failures=(read().status[name]?.failures||0)+1;
   const kind=error?.name==='TimeoutError'?'CLIPVERSE_TIMEOUT':error?.code;
   const failure=['CLIPVERSE_ACCESS','CLIPVERSE_TIMEOUT','CLIPVERSE_RATE','CLIPVERSE_NETWORK'].includes(kind)?kind:null;
   const delay=failure==='CLIPVERSE_RATE'?120000:30000;
   const backoff=failure==='CLIPVERSE_ACCESS'?3600000:Math.min(600000,delay*2**Math.min(5,failures-1));
   result={state:'error',at:Date.now(),failures,failure,retryAt:Date.now()+Math.round(backoff*(.8+Math.random()*.2))};
  }
  const current=read();
  if(valid(current)){
   const previous=current.status[name];
   const ref=previous?.monitorId||previous?.previousId;
   const transient=result.state==='error'&&result.failure!=='CLIPVERSE_ACCESS';
   if(ref&&previous.broadcastId&&(transient||result.state==='waiting'&&result.broadcastId===previous.broadcastId)){
    result.previousId=ref;
    result.broadcastId=previous.broadcastId;
   }
   if(previous?.owner&&transient){
    // A failed check is not evidence that the broadcast ended.
    result.owner=previous.owner;
    result.broadcastId=previous.broadcastId;
   }
   current.status={...current.status,[name]:result};
   save(key,current);
   if(previous?.owner&&(previous.owner!==result.owner||previous.broadcastId!==result.broadcastId))
    releaseUnused(current,[previous.owner]);
  }
 }
 function pump(){
  while(queue.length&&probing.size<2&&!stopping()){
   const index=queue.findIndex(item=>!probing.has(item.name));
   if(index<0)break;
   const {name,run}=queue.splice(index,1)[0],controller=new AbortController();
   probing.set(name,controller);
   probe(name,run,controller).catch(e=>console.warn('Livegroep',e.message)).finally(()=>{
    probing.delete(name);
    pump();
   });
  }
  if(!probing.size&&draining){
   queue.length=0;
   draining.resolve();
   draining=null;
  }
 }
 function poll(added){
  const s=read();
  if(!running(s)||stopping())return;
  if(added){
   for(let i=added.length-1;i>=0;i--)queue.unshift({name:added[i],run:s.run});
  }else if(!draining){
   // The oldest unmet request gets a chance before fresh checks on each sweep.
   const priority=name=>s.status[name]?.waitingSince??Infinity;
   const busy=active();
   // A recorder can reconnect to a different stream while its last shared
   // consumer is backing off. Only a confirmed ID change invalidates a link.
   const changed=new Set();
   for(const info of Object.values(s.status)){
    const id=info?.owner&&busy.get(info.owner)?.meta?.broadcastId;
    if(id&&String(id)!==info.broadcastId)changed.add(info.owner);
   }
   if(changed.size)releaseUnused(s,changed,busy);
   const names=s.names.filter(n=>!busy.has(channelUrl(n))&&!(s.status[n]?.retryAt>Date.now()));
   names.sort((a,b)=>priority(a)-priority(b));
   for(const name of names)queue.push({name,run:s.run});
  }
  if(!draining)draining=Promise.withResolvers();
  const promise=draining.promise;
  pump();
  return promise;
 }
 function cancel(names){
  for(let i=queue.length-1;i>=0;i--)if(names.has(queue[i].name))queue.splice(i,1);
  for(const name of names)probing.get(name)?.abort();
 }
 function remove(s,names){
  const removed=new Set(names);
  cancel(removed);
  const urls=new Set(names.map(channelUrl));
  const remaining=s.names.filter(name=>!removed.has(name));
  s.aliases=Object.fromEntries(Object.entries(s.aliases||{}).filter(([,owner])=>!removed.has(owner)));
  for(const name of names){
   if(s.status[name]?.owner)urls.add(s.status[name].owner);
   delete s.status[name];
  }
  save(key,remaining.length?{...s,names:remaining}:{...s,names:[],until:0,run:null});
  releaseUnused({...s,names:remaining},urls);
 }
 function abort(m){
  if(monitors.has(m.id))monitors.get(m.id).abort();
  else if(m.resumeUntil){
   delete m.resumeUntil;
   save('monitor',{...m,status:'stopped',enabled:false,detail:'Groepssessie gestopt.'});
  }
 }
 function stop(){
  const s=read();
  cancel(new Set(s.names));
  save(key,{...s,until:0,run:null,status:{},aliases:{}});
  for(const m of active().values())if(owns(s,m))abort(m);
 }
 function summary(){
  const s=read(),busy=active();
  const channels=s.names.map(name=>{
   const {previousId,...info}=s.status[name]||{},own=busy.get(channelUrl(name));
   const m=own||sharedSource(info,busy);
   if(!m){
    // Admission may change while launch rechecks the source. Keep that
    // result visible after its controller closes, until the next probe.
    const last=info.monitorId&&get(info.monitorId,'monitor');
    if(last&&owns(s,last)){
     if(last.status==='waiting')return {name,...info,state:'waiting',waitReason:last.detail};
     if(last.status==='failed')return {name,...info,state:'error'};
     if(last.meta?.liveStatus==='offline')return {name,...info,state:'offline'};
    }
    return {name,...info,state:['connecting','shared'].includes(info.state)?'checking':info.state};
   }
   return {name,...info,monitorId:m.id,state:m.status,shared:!own,manual:!owns(s,m),fast:!!m.options?.fastLive,
    scans:m.scans,reason:m.lastSignal,processing:m.processing,waitReason:m.status==='waiting'?m.detail:undefined,
    skipped:Math.round(m.missedSeconds??m.skippedSeconds??0),
    backlog:Math.round(m.deferredSeconds||0),deferredReason:m.deferredReason,
    recovered:Math.round(m.recoveredSeconds||0),
    lag:Number.isFinite(m.analyzedSeconds)?Math.max(0,Math.round((m.capturedSeconds||0)-m.analyzedSeconds)):null,scanSeconds:m.scanSeconds};
  });
  const grouped=new Set(running(s)?s.names.map(channelUrl):[]);
  const manual=[...busy.values()].filter(m=>!grouped.has(m.url)&&!m.groupRun).map(m=>({monitorId:m.id,name:m.meta?.creator||m.url,url:m.url,state:m.status,manual:true,processing:m.processing,waitReason:m.status==='waiting'?m.detail:undefined}));
  return {network:network?.snapshot(),run:s.run,untilShutdown:!!s.untilShutdown&&running(s),until:s.until,limit:limit(),names:s.names,channels,manual,recording:[...busy.values()].filter(m=>m.status==='live').length};
 }
 const tick=async added=>{try{await poll(added)}catch(e){console.warn('Livegroep',e.message)}};
 app.get('/api/live-five',(_,res)=>res.json(summary()));
 app.post('/api/live-five',(req,res)=>{
  const s=read(),{names,minutes,run,add,remove:drop}=req.body||{};
  if(run&&run!==s.run)return res.status(409).json({error:'De groep is gewijzigd. Controleer de huidige sessie.'});
  if(req.body?.stop===true){stop();return res.json(summary())}
  let list;try{list=channels(names)}catch(e){return res.status(400).json({error:e.message})}
  if(add===true||drop===true){
   if(!running(s))return res.status(409).json({error:'Deze groep is afgelopen. Start een nieuwe groep.'});
   list=[...new Set(list.map(n=>Object.hasOwn(s.aliases||{},n)?s.aliases[n]:n))];
   if(drop===true){remove(s,list);return res.json(summary())}
   const known=new Set(s.names),added=list.filter(name=>!known.has(name));
   if(added.length){
    save(key,{...s,names:[...s.names,...added]});
    void tick(added);
   }
   return res.json({...summary(),added,duplicates:list.filter(name=>known.has(name))});
  }
  if(running(s))return res.status(409).json({error:'De groep is al actief. Kies Kanaal toevoegen.'});
  const untilShutdown=req.body?.untilShutdown===true;
  if(!untilShutdown&&(!Number.isFinite(minutes)||minutes<1||Date.now()+minutes*60000>8640000000000000))return res.status(400).json({error:'Kies een geldige duur vanaf 1 minuut.'});
  const options=req.body.options?optionsFor(req.body.options):undefined;
  save(key,{id:key,run:randomUUID(),untilShutdown,until:untilShutdown?8640000000000000:Date.now()+minutes*60000,names:list,status:{},options});
  void tick(list);res.json(summary());
 });
 function exclude(m){
  const s=read();
  if(running(s)&&owns(s,m))remove(s,s.names.filter(name=>m.url===channelUrl(name)));
 }
 // A managed update keeps the current session. A cold start must never resume it.
 function startup(updating){if(!updating&&read().untilShutdown)stop()}
 return {tick,summary,stop,exclude,startup};
}
module.exports={trigger,screen,register,channels};
