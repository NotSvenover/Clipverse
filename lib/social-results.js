const fs=require('node:fs');
const path=require('node:path');
function snapshot(folder){
 const file=path.join(folder,'learning','social.json');
 if(!fs.existsSync(file))return [];
 try{
  const rows=JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''));
  const unique=new Map();
  for(const row of rows){
   const {platform,video,at,title}=row||{};
   if(!(platform==='tiktok'?/^\d{15,22}$/:platform==='youtube'?/^[\w-]{11}$/:null)?.test(video)||
     typeof title!=='string'||!Number.isSafeInteger(at)||!Number.isSafeInteger(row.views)||row.views<0)continue;
   if(['likes','comments','shares','saves','followers'].some(k=>row[k]!=null&&(!Number.isSafeInteger(row[k])||row[k]<0)))continue;
   const key=platform+':'+video;
   if(!unique.has(key)||unique.get(key).at<at)unique.set(key,row);
  }
  return [...unique.values()].sort((a,b)=>b.at-a.at);
 }catch{return []}
}
// Compare typical results per post. One viral upload must not dominate a group.
function feedback(rows){
 const data=rows.filter(r=>r.platform==='tiktok'&&r.comparable===true&&r.views>=300&&
  Number.isFinite(r.seconds)&&r.seconds>0&&[r.likes,r.comments,r.shares,r.saves].every(n=>Number.isSafeInteger(n)&&n>=0));
 const groups=[data.filter(r=>r.seconds<20),data.filter(r=>r.seconds>=20)];
 const rates=groups.map(group=>{
  const a=group.map(r=>1000*(r.likes+r.comments+r.saves+r.shares)/r.views).sort((a,b)=>a-b);
  return a.length?(a[Math.floor((a.length-1)/2)]+a[Math.floor(a.length/2)])/2:null;
 });
 const ready=groups.every(g=>g.length>=3);
 const delta=ready?rates[1]-rates[0]:0;
 return {counts:groups.map(g=>g.length),rates,preferred:Math.abs(delta)<5?null:delta>0?'long':'short'};
}
module.exports={snapshot,feedback};
