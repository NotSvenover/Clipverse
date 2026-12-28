'use strict';
const {local,tiktok}=require('../public/plan-time');
function trial(rows,day,platform="YouTube"){
 const counted=new Set();
 for(const r of rows){
  if(r.platform!==platform||!['studio','completed','screenshot','vidiq'].includes(r.status)||!Number.isFinite(Date.parse(r.at)))continue;
  const time=local(Date.parse(r.at));
  if(time.startsWith(day+'T')&&(platform==='TikTok'||+time.slice(11,13)>=6))counted.add(r.videoId||r.id||r.at);
 }
 return {count:counted.size,available:Math.max(0,(platform==='TikTok'?tiktok.max:2)-counted.size)};
}
function measurement({video,shown,stayed}){
 const blank=v=>v==null||typeof v==='string'&&!v.trim();
 if(typeof video!=='string'||!/^[\w-]{11}$/.test(video)||
    !(typeof shown==='number'||typeof shown==='string'&&/^\d+$/.test(shown))||
    !Number.isSafeInteger(+shown)||+shown<0)throw Error('Controleer de video-ID en het aantal vertoningen.');
 const percent=blank(stayed)?null:typeof stayed==='string'&&/^\d+(?:[.,]\d+)?$/.test(stayed.trim())
  ?Number(stayed.replace(',','.')):stayed;
 if(percent!==null&&(!Number.isFinite(percent)||percent<0||percent>100||!+shown))throw Error('Gebruik 0–100% of laat leeg bij nul vertoningen.');
 return {video,shown:+shown,stayed:percent,at:new Date().toISOString(),id:'yt-feed:'+require('node:crypto').randomUUID()};
}
function register(app,{save,all}){
 app.get('/api/shorts-feed',(_,res)=>res.json(all('yt-feed').sort((a,b)=>b.at.localeCompare(a.at)).slice(0,30)));
 app.post('/api/shorts-feed',(req,res)=>{
  try{const item=measurement(req.body);save('yt-feed',item);res.json(item)}
  catch(e){res.status(400).json({error:e.message})}
 });
}
module.exports={register,measurement,trial};
