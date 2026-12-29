const {duplicate}=require('./highlights');
const {phrases}=require('./situation');

function planRound(rows){
 const groups=new Map(),used=new Set(),plan=new Map();
 for(const {source,picks} of rows){
  const key=source.creator.toLowerCase().replace(/[^a-z0-9]/g,'').replace(/live$/,'')||source.creator;
  if(!groups.has(key))groups.set(key,[]);
  // An unindexed source gets one exploratory slot.
  const list=picks===undefined?[{score:60}]:picks.filter(p=>p.score>=58);
  for(const pick of list)groups.get(key).push({source,pick});
 }
 for(const list of groups.values())list.sort((a,b)=>b.pick.score-a.pick.score);
 // Exhaust each queue fairly, including aliases of the same creator.
 for(const list of groups.values())list.reverse();
 while([...groups.values()].some(list=>list.length)){
  for(const list of groups.values()){
   while(list.length){
    const {source,pick}=list.pop();
    const row=plan.get(source.id)||{source,picks:[]};
    const keys=phrases(pick.captions||[]);
    if(keys.some(k=>used.has(k))||row.picks.some(p=>duplicate(p,pick)))continue;
    keys.forEach(k=>used.add(k));
    row.picks.push(pick);
    plan.set(source.id,row);
    break;
   }
  }
 }
 return [...plan.values()];
}
module.exports={planRound};
