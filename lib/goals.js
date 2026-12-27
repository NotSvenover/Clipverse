const fs=require('node:fs');
const path=require('node:path');
function measurement(data){
 if(data?.platform==='instagram')throw Error('Registreer de Reel bij Resultaten onder Instagram Reels.');
 if(!['youtube','tiktok'].includes(data?.platform)||typeof data.title!=='string'||!data.title.trim()||data.title.length>90)throw Error('Kies een platform en geef de clip een naam.');
 const row={platform:data.platform,title:data.title.trim()};
 for(const field of ['followers','views','likes','comments','saves','shares',...(row.platform==='youtube'?['shown','stayed']:[])]){
  const n=data[field];
  if(n==null&&field!=='views')continue;
  if(!Number.isFinite(n)||n<0||(field==='stayed'?n>100:!Number.isSafeInteger(n)))throw Error('Controleer de cijfers en het percentage.');
  row[field]=n;
 }
 if(row.platform==='tiktok'&&data.video){
  if(typeof data.video!=='string'||!/^\d{15,22}$/.test(data.video)||!Number.isFinite(data.seconds)||data.seconds<=0||
     [row.likes,row.saves,row.shares,row.comments].includes(undefined))throw Error('Vul de TikTok-ID, duur en alle interacties in.');
  if(data.ownShares!=null){
   if(!Number.isSafeInteger(data.ownShares)||data.ownShares<0||data.ownShares>row.shares)throw Error('Controleer je eigen shares.');
   row.ownShares=data.ownShares;
  }
  const ret={};
  for(const t of [3,10]){
   const v=data['ret'+t];
   if(v==null)continue;
   if(!Number.isFinite(v)||v<0||v>100||t>data.seconds)throw Error('Controleer het kijkersbehoud.');
   ret[t]=v;
  }
  Object.assign(row,{video:data.video,seconds:data.seconds,comparable:data.comparable===true,studio:{ret}});
 }
 return row;
}
function register(app,{all,save,DATA}){
 const initial=path.join(DATA,'learning','goals.json');
 const seed=fs.existsSync(initial)?JSON.parse(fs.readFileSync(initial,'utf8')):[];
 const rows=()=>[...all('growth').filter(r=>!r.video),...require('./social-results').snapshot(DATA,all('growth')),...seed].sort((a,b)=>b.at-a.at);
 app.get('/api/goals',(_,res)=>res.json(rows()));
 app.post('/api/goals',(req,res)=>{
  let record;
  try{record=measurement(req.body)}catch(error){return res.status(400).json({error:error.message})}
  save('growth',{...record,id:require('node:crypto').randomUUID(),at:Date.now()});
  res.json(rows());
 });
}
module.exports={measurement,register};
