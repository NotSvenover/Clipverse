const fs=require('node:fs');
const path=require('node:path');
const count=n=>Number.isSafeInteger(n)&&n>=0;
const key=r=>r.platform+':'+r.video;
function read(folder,name){
 try{return JSON.parse(fs.readFileSync(path.join(folder,'learning',name),'utf8').replace(/^\uFEFF/,''))}
 catch{return null}
}
function snapshot(folder,measurements=[]){
 const rows=read(folder,'social.json'),exclusions=read(folder,'own-shares.json');
 const unique=new Map(),corrections=new Map();
 for(const row of [...(Array.isArray(rows)?rows:[]),...measurements]){
  const {platform,video,at,title}=row||{};
  if(typeof video!=='string'||!(platform==='tiktok'?/^\d{15,22}$/:platform==='youtube'?/^[\w-]{11}$/:null)?.test(video)||
    typeof title!=='string'||!count(at)||!count(row.views))continue;
  if(['likes','comments','shares','saves','followers'].some(k=>row[k]!=null&&!count(row[k])))continue;
  const id=key(row);
  if(!unique.has(id)||unique.get(id).at<=at)unique.set(id,row);
  if(row.ownShares!=null&&(!corrections.has(id)||corrections.get(id).at<=at))corrections.set(id,row);
 }
 return [...unique.values()].map(r=>{
  const correction=corrections.get(key(r));
  const n=correction?.ownShares??exclusions?.[key(r)];
  // Unknown is not an explicit zero. Reject a correction if either snapshot
  // contradicts it, including a later downward revision of the raw counter.
  const valid=count(n)&&count(r.shares)&&n<=r.shares&&(!correction||count(correction.shares)&&n<=correction.shares);
  return {...r,ownShares:valid?n:null};
 }).sort((a,b)=>b.at-a.at);
}
function organic(r){return count(r.shares)&&count(r.ownShares)?Math.max(0,r.shares-r.ownShares):null}
function median(a){
 a.sort((a,b)=>a-b);
 return a.length?(a[Math.floor((a.length-1)/2)]+a[Math.floor(a.length/2)])/2:null;
}
function comparable(rows){
 return rows.filter(r=>r.platform==='tiktok'&&r.comparable===true&&count(r.views)&&r.views>=300&&
  Number.isFinite(r.seconds)&&r.seconds>0&&[r.likes,r.comments,r.shares,r.saves].every(count));
}
function retentionAt(data){
 return [3,10].map(t=>{
  const values=data.filter(r=>r.seconds>=t).map(r=>r.studio?.ret?.[t]).filter(v=>Number.isFinite(v)&&v>=0&&v<=100);
  return {n:values.length,value:median(values)};
 });
}
// Account-level followers never enter a per-post conversion denominator.
function byMetric(data,value){
 const measured=data.filter(r=>count(value(r)));
 const views=measured.reduce((n,r)=>n+r.views,0);
 const total=measured.reduce((n,r)=>n+value(r),0);
 return {count:views?total:null,perThousand:views?Math.round(total*10000/views)/10:null,posts:measured.length};
}
// Historical snapshots have no matched ages. Keep raw counters available on
// their own rows. A partial set of exclusions cannot establish a group total.
function archive(rows,posts=[]){
 const {hasNotice}=require('./eligibility');
 const blocked=new Set(posts.filter(p=>p.restricted||p.snapshots?.some(hasNotice)).map(key));
 const unique=new Map();
 for(const r of rows){
  if(!r.video||blocked.has(key(r)))continue;
  const previous=unique.get(key(r));
  if(!previous||r.at>previous.at)unique.set(key(r),r);
 }
 const data=comparable([...unique.values()]);
 const groups=[data.filter(r=>r.seconds<20),data.filter(r=>r.seconds>=20)];
 function net(r,k){
  const total=k==='followers'?r.studio?.gained:r[k];
  const omitted=r.excluded?r.excluded[k]:k==='shares'?r.ownShares:null;
  if(k==='shares'&&count(r.ownShares)&&omitted<r.ownShares)return null;
  return count(total)&&count(omitted)&&omitted<=total?total-omitted:null;
 }
 function total(k){
  const values=data.map(r=>net(r,k));
  return values.length&&values.every(count)?values.reduce((a,b)=>a+b,0):null;
 }
 const known=data.map(r=>r.ownShares).filter(count);
 const totals={saves:total('saves'),shares:total('shares'),excluded:known.length?known.reduce((a,b)=>a+b,0):null};
 const rates=groups.map(group=>{
  const values=group.map(r=>{
   const actions=['likes','comments','saves','shares'].map(k=>net(r,k));
   return actions.every(count)?1000*actions.reduce((a,b)=>a+b,0)/r.views:null;
  });
  return values.every(Number.isFinite)?median(values):null;
 });
 return {comments:byMetric(data,r=>net(r,'comments')),followers:byMetric(data,r=>net(r,'followers')),
  pressure:0,retention:retentionAt(data),totals,weighted:[null,null],counts:groups.map(g=>g.length),rates,preferred:null};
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
 // Publication counters belong to the archive. The legacy scorer consumes
 // only already-adjusted aggregate samples with no publication identity.
 if(rows.some(r=>r.video!=null))return archive(rows);
 const data=comparable(rows).filter(r=>r.ownShares===undefined||count(r.ownShares)&&r.ownShares<=r.shares)
  .map(r=>({...r,ownShares:r.ownShares??0}));
 const groups=[data.filter(r=>r.seconds<20),data.filter(r=>r.seconds>=20)];
 const rates=groups.map(group=>{
  const a=group.map(r=>1000*(r.likes+r.comments+r.saves+organic(r))/r.views).sort((a,b)=>a-b);
  return a.length?(a[Math.floor((a.length-1)/2)]+a[Math.floor(a.length/2)])/2:null;
 });
 const ready=groups.every(g=>g.length>=3);
 const baseline=median(data.map(r=>r.views));
 const weighted=groups.map(g=>median(g.map(r=>utility(r,baseline))));
 const delta=ready?weighted[1]-weighted[0]:0;
 const retention=retentionAt(data);
 const pressure=retention.filter(({n,value},i)=>n>=3&&value<[60,40][i]).length;
 const totals=data.reduce((a,r)=>({saves:a.saves+r.saves,shares:a.shares+organic(r),excluded:a.excluded+Math.min(r.shares,r.ownShares||0)}),{saves:0,shares:0,excluded:0});
 return {comments:byMetric(data,r=>r.comments),followers:byMetric(data,r=>r.studio?.gained),pressure,retention,totals,weighted,counts:groups.map(g=>g.length),rates,preferred:Math.abs(delta)<5?null:delta>0?'long':'short'};
}
module.exports={snapshot,feedback,archive,openingBonus,organic};
