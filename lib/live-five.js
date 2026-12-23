'use strict';
const {randomUUID}=require('node:crypto');
const defaults=['lacy','jynxzi','stableronaldo','marlon','jasontheween','caseoh_','clix','xqc','kaicenat'];
function channels(input){
 if(!Array.isArray(input)||!input.length||input.length>24||input.some(n=>typeof n!=='string'||!/^[a-z0-9_]{2,25}$/i.test(n)))throw Error('Kies 1 tot 24 geldige Twitch-namen.');
 return [...new Set(input.map(n=>n.toLowerCase()))];
}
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
function register(app,{all,get,save,inspect,launch,monitors,limit,stopping,optionsFor}){
 const key='live-five',read=()=>get(key,key)||{id:key,names:defaults,until:0,status:{}};
 let polling=false;
 const active=()=>new Map(all('monitor').filter(m=>monitors.has(m.id)||m.enabled).map(m=>[m.url,m]));
 async function poll(){
  const session=read();
  if(polling||session.until<=Date.now()||stopping())return;
  polling=true;
  const valid=()=>!stopping()&&session.until>Date.now()&&read().run===session.run;
  try{
   const queue=session.names.slice();
   const slots=()=>[...active().values()].filter(m=>m.status!=='offline'&&m.status!=='waiting').length;
   async function worker(){
    while(queue.length&&valid()){
     const name=queue.shift(),url='https://www.twitch.tv/'+name;
     if(active().has(url))continue;
     let state;
     try{
      const {meta}=await inspect(url,AbortSignal.timeout(20000),true);
      if(!valid()||!read().names.includes(name))continue;
      state=meta.liveStatus==='live'?'waiting':'offline';
      if(state==='waiting'&&slots()<limit()&&!active().has(url)){
       launch({id:randomUUID(),groupRun:session.run,url,kind:'channel',platform:'Twitch',created:new Date().toISOString(),
        minutes:session.untilShutdown?null:(session.until-Date.now())/60000,resumeUntil:session.untilShutdown?null:session.until,enabled:false,watchlist:false,
        options:optionsFor({fastLive:true,preset:'viral-streamer',storyMix:true,language:'en',selection:'1',threshold:58,duration:26})});
       state='connecting';
      }
     }catch{state='error'}
     if(valid()){const current=read();current.status[name]={state,at:Date.now()};save(key,current)}
    }
   }
   await Promise.all([worker(),worker()]);
  }finally{polling=false}
 }
 function stop(){
  const s=read();
  save(key,{...s,until:0,run:null});
  for(const m of active().values())if(s.run&&m.groupRun===s.run)monitors.get(m.id)?.abort();
 }
 function summary(){
  const s=read(),running=active();
  return {untilShutdown:!!s.untilShutdown&&s.until>Date.now(),until:s.until,limit:limit(),names:s.names,channels:s.names.map(name=>{
   const m=running.get('https://www.twitch.tv/'+name);
   return {name,...s.status[name],...(m?{state:m.status,fast:!!m.options?.fastLive,scans:m.scans,reason:m.lastSignal,skipped:Math.round(m.missedSeconds??m.skippedSeconds??0),lag:Number.isFinite(m.analyzedSeconds)?Math.max(0,Math.round((m.capturedSeconds||0)-m.analyzedSeconds)):null,scanSeconds:m.scanSeconds}:{})};
  })};
 }
 const tick=()=>poll().catch(e=>console.warn('Livegroep',e.message));
 app.get('/api/live-five',(_,res)=>res.json(summary()));
 app.post('/api/live-five',(req,res)=>{
  if(req.body?.stop===true){stop();return res.json(summary())}
  const {names,minutes}=req.body||{};
  if(read().until>Date.now())return res.status(409).json({error:'Stop eerst de huidige groepssessie.'});
  const untilShutdown=req.body?.untilShutdown===true;
  if(!untilShutdown&&(!Number.isFinite(minutes)||minutes<1||minutes>720))return res.status(400).json({error:'Kies 1 tot 720 minuten.'});
  let list;try{list=channels(names)}catch(e){return res.status(400).json({error:e.message})}
  save(key,{id:key,run:randomUUID(),untilShutdown,until:untilShutdown?8640000000000000:Date.now()+minutes*60000,names:list,status:{}});
  void tick();res.json(summary());
 });
 function exclude(m){
  const current=read();
  if(current.until<=Date.now())return;
  current.names=current.names.filter(name=>m.url!=='https://www.twitch.tv/'+name);
  save(key,current);
 }
 // A managed update keeps the current session. A cold start must never resume it.
 function startup(updating){if(!updating&&read().untilShutdown)stop()}
 return {tick,summary,stop,exclude,startup};
}
module.exports={trigger,screen,register,channels};
