// Snapshot of public Shorts and TikTok metadata. Views are a weak signal,
// not audience retention. Compare ranks only within a channel and platform.
const snapshot=require('./short-reference.json');
const canonical=s=>String(s||'').toLowerCase().replace(/[^a-z0-9]/g,'').replace(/^caseohgames$/,'caseoh').replace(/^jynxzilive$/,'jynxzi');
function profile(creator,channels=snapshot.channels){
 const name=canonical(creator),points=[];
 const platforms={};
 for(const channel of Object.keys(channels)){
  const [platform,handle]=channel.split('/');
  const share=canonical(handle)===name?3:handle==='house'?1.5:1;
  platforms[platform]=(platforms[platform]||0)+share;
  const rows=channels[channel].slice().sort((a,b)=>a[1]-b[1]);
  rows.forEach(([seconds,views],i)=>{
   const rank=rows.length===1?.5:(rows.findIndex(r=>r[1]===views)+rows.findLastIndex(r=>r[1]===views))/(2*(rows.length-1));
   points.push({seconds,platform,weight:share*(.5+rank)/rows.length});
  });
 }
 for(const p of points)p.weight/=platforms[p.platform];
 points.sort((a,b)=>a.seconds-b.seconds);
 const total=points.reduce((s,p)=>s+p.weight,0);
 const quantile=q=>{
  let sum=0;
  return points.find(p=>(sum+=p.weight)>=total*q)?.seconds;
 };
 return {count:points.length,quick:quantile(.25),dialogue:quantile(.45),story:quantile(.7)};
}
function suggest(ref,beats,challenge,question,natural){
 if(!ref?.count)return natural;
 const target=challenge?ref.story:question||beats>=5?ref.dialogue:ref.quick;
 // Never stretch the scene to match a popular post.
 return Math.round(natural+Math.max(-4,Math.min(7,(target-natural)*.35)));
}
// Count distinct moments strong enough to stand alongside the best one.
// Ignore scene density and comparisons between different broadcasters.
function shortlist(items,duplicate,{offline=false,minimum=58}={}){
 const kept=[];
 for(const item of [...items].sort((a,b)=>b.score-a.score)){
  // A strong conversation elsewhere in the recording should not erase a
  // verified visual story. Keep its absolute floor and all overlap checks.
  const visualStory=item.viewerEvidence?.story&&item.score>=72&&
   item.narrative?.beats?.some(b=>b.role==='visual-change')&&item.narrative.beats.some(b=>b.role==='response');
  // Another highlight's score cannot change the minimum for this one.
  const floor=offline?Math.max(58,minimum):visualStory?72:Math.max(58,(kept[0]?.score||0)-16);
  if(!Number.isFinite(item.score)||item.score<floor)continue;
  if(kept.some(other=>duplicate(item,other)||!offline&&Math.abs(item.peak-other.peak)<10))continue;
  kept.push(item);
 }
 return kept;
}
module.exports={profile,suggest,shortlist};
