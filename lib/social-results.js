const fs=require('node:fs');
const path=require('node:path');
function snapshot(folder,measurements=[]){
 const file=path.join(folder,'learning','social.json');

 try{
  const rows=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,'')):[];
  const unique=new Map();
  for(const row of [...rows,...measurements]){
   const {platform,video,at,title}=row||{};
   if(!(platform==='tiktok'?/^\d{15,22}$/:platform==='youtube'?/^[\w-]{11}$/:null)?.test(video)||
     typeof title!=='string'||!Number.isSafeInteger(at)||!Number.isSafeInteger(row.views)||row.views<0)continue;
   if(['likes','comments','shares','saves','followers'].some(k=>row[k]!=null&&(!Number.isSafeInteger(row[k])||row[k]<0)))continue;
   const key=platform+':'+video;
   if(!unique.has(key)||unique.get(key).at<at)unique.set(key,row);
  }
  const own=path.join(folder,'learning','own-shares.json');
  const exclusions=fs.existsSync(own)?JSON.parse(fs.readFileSync(own,'utf8').replace(/^\uFEFF/,'')):{};
  return [...unique.values()].map(r=>{
   const n=measurements.filter(m=>m.platform===r.platform&&m.video===r.video&&m.ownShares!=null)
    .sort((a,b)=>b.at-a.at)[0]?.ownShares??exclusions[r.platform+':'+r.video];
   return {...r,ownShares:Number.isSafeInteger(n)&&n>0?n:0};
  }).sort((a,b)=>b.at-a.at);
 }catch{return []}
}
function organic(r){return Math.max(0,r.shares-(r.ownShares||0))}
function median(a){
 a.sort((a,b)=>a-b);
 return a.length?(a[Math.floor((a.length-1)/2)]+a[Math.floor(a.length/2)])/2:null;
}
// One save or external share counts as four likes. Smooth sparse events and
// cap the influence of reach and retention. These are editorial weights.
function utility(r,baseline){
 const interactions=r.likes+2*r.comments+4*(r.saves+organic(r));
 const reach=Math.max(-4,Math.min(4,4*Math.log2(r.views/baseline)));
 return 1000*interactions/(r.views+300)+reach;
}
function openingBonus(lines,start,pressure){
 if(!pressure||!lines?.length)return 0;
 const early=lines.filter(x=>x.end>start&&x.start<start+3);
 if(!early.length||early[0].start-start>1)return -pressure;
 const text=early.map(x=>x.text).join(' ');
 if(/\b(?:why|who|what|how|can i|no way|you just|you said|i bet|i dare|wait a minute)\b|\?/i.test(text)&&text.split(/\s+/).length>=3)return pressure;
 return /^(?:um+|uh+|so yeah|okay guys|hey guys|welcome back)\b/i.test(text)?-pressure:0;
}
// Compare typical results per post. One viral upload must not dominate a group.
function feedback(rows){
 const data=rows.filter(r=>r.platform==='tiktok'&&r.comparable===true&&r.views>=300&&
  Number.isFinite(r.seconds)&&r.seconds>0&&[r.likes,r.comments,r.shares,r.saves].every(n=>Number.isSafeInteger(n)&&n>=0));
 const groups=[data.filter(r=>r.seconds<20),data.filter(r=>r.seconds>=20)];
 const rates=groups.map(group=>{
  const a=group.map(r=>1000*(r.likes+r.comments+r.saves+organic(r))/r.views).sort((a,b)=>a-b);
  return a.length?(a[Math.floor((a.length-1)/2)]+a[Math.floor(a.length/2)])/2:null;
 });
 const ready=groups.every(g=>g.length>=3);
 const baseline=median(data.map(r=>r.views));
 const weighted=groups.map(g=>median(g.map(r=>utility(r,baseline))));
 const delta=ready?weighted[1]-weighted[0]:0;
 const retention=[3,10].map(t=>{
  const values=data.filter(r=>r.seconds>=t).map(r=>r.studio?.ret?.[t]).filter(v=>Number.isFinite(v)&&v>=0&&v<=100);
  return {n:values.length,value:median(values)};
 });
 const pressure=retention.filter(({n,value},i)=>n>=3&&value<[60,40][i]).length;
 const totals=data.reduce((a,r)=>({saves:a.saves+r.saves,shares:a.shares+organic(r),excluded:a.excluded+Math.min(r.shares,r.ownShares||0)}),{saves:0,shares:0,excluded:0});
 // Missing attribution is different from zero followers gained.
 const byMetric=value=>{
  const measured=data.filter(r=>Number.isSafeInteger(value(r))&&value(r)>=0);
  const views=measured.reduce((n,r)=>n+r.views,0);
  const count=measured.reduce((n,r)=>n+value(r),0);
  return {count:views?count:null,perThousand:views?Math.round(count*10000/views)/10:null,posts:measured.length};
 };
 return {comments:byMetric(r=>r.comments),followers:byMetric(r=>r.studio?.gained),pressure,retention,totals,weighted,counts:groups.map(g=>g.length),rates,preferred:Math.abs(delta)<5?null:delta>0?'long':'short'};
}
module.exports={snapshot,feedback,openingBonus,organic};
