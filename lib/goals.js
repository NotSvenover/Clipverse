const fs=require('node:fs');
const path=require('node:path');
function measurement(data){
 if(!['youtube','tiktok'].includes(data?.platform)||typeof data.title!=='string'||!data.title.trim()||data.title.length>90)throw Error('Kies een platform en geef de clip een naam.');
 const row={platform:data.platform,title:data.title.trim()};
 for(const field of ['followers','views','likes','comments','saves','shares',...(row.platform==='youtube'?['shown','stayed']:[])]){
  const n=data[field];
  if(n==null&&field!=='views')continue;
  if(!Number.isFinite(n)||n<0||(field==='stayed'?n>100:!Number.isSafeInteger(n)))throw Error('Controleer de cijfers en het percentage.');
  row[field]=n;
 }
 return row;
}
function register(app,{all,save,DATA}){
 const initial=path.join(DATA,'learning','goals.json');
 const seed=fs.existsSync(initial)?JSON.parse(fs.readFileSync(initial,'utf8')):[];
 const rows=()=>[...all('growth'),...require('./social-results').snapshot(DATA),...seed].sort((a,b)=>b.at-a.at);
 app.get('/api/goals',(_,res)=>res.json(rows()));
 app.post('/api/goals',(req,res)=>{
  let record;
  try{record=measurement(req.body)}catch(error){return res.status(400).json({error:error.message})}
  save('growth',{...record,id:require('node:crypto').randomUUID(),at:Date.now()});
  res.json(rows());
 });
}
module.exports={measurement,register};
