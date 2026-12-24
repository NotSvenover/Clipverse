const fs=require('node:fs');
const path=require('node:path');
const T=require('../public/plan-time');
function validate(row,body,now=Date.now()){
 const {local,title,text,tags,privacy,comments,category,action}=body;
 if(!['change','cancel'].includes(action))throw Error('Kies een actie.');
 if(action==='cancel')return {action};
 const at=T.resolve(local,body.offset,now);
 const yt=row.platform==='YouTube';
 if(typeof text!=='string'||text.length>(yt?5000:2200)||(!yt&&!text.trim()))throw Error('Controleer de tekst.');
 if(yt&&(typeof title!=='string'||!title.trim()||title.length>100||typeof tags!=='string'||tags.length>500||!/^\d{1,3}$/.test(String(category))))throw Error('Controleer titel, categorie en tags.');
 if(!['public','private',...(yt?['unlisted']:[])].includes(privacy))throw Error('Controleer zichtbaarheid.');
 if(!yt&&typeof comments!=='boolean')throw Error('Controleer reacties.');
 return {action,at:new Date(at).toISOString(),text,privacy,...(yt?{title,tags,category:Number(category)}:{comments})};
}
function register(app,{DATA,get,save}){
 const file=path.join(DATA,'calendar.json');
 function read(){
  const data=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):{rows:[],checkedAt:null};
  const trial={},tiktokTrial={};
  for(const row of data.rows){
   if(!Number.isFinite(Date.parse(row.at)))continue;
   const day=T.local(Date.parse(row.at)).slice(0,10);
   tiktokTrial[day]??=require('./shorts-trial').trial(data.rows,day,'TikTok');
   trial[day]??=require('./shorts-trial').trial(data.rows,day);
  }
  return {...data,trial,tiktokTrial,rows:data.rows.map(row=>({...row,edit:get('calendar:'+row.id,'calendarEdit')}))};
 }
 app.get('/api/calendar',(req,res)=>res.set('Cache-Control','no-store').json(read()));
 app.post('/api/calendar/edit',(req,res)=>{
  try{
   if(!req.is('application/json'))throw Error('JSON vereist.');
   const b=req.body,data=read(),row=data.rows.find(r=>r.id===b.id);
   if(!row||data.checkedAt!==b.checkedAt||(row.edit?.version||0)!==b.version)return res.status(409).json({error:'Planning is gewijzigd. Lees opnieuw in.'});
   const changes=b.action==='reset'?null:validate(row,b);
   const item={id:'calendar:'+row.id,version:b.version+1,source:data.checkedAt,changes};
   save('calendarEdit',item);
   res.json(item);
  }catch(e){res.status(400).json({error:e.message})}
 });
}
module.exports={register,validate};
