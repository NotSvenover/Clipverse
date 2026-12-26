'use strict';

// Progress inside a block is observational only. A durable checkpoint is
// the only point we can resume from. Do not write large jobs on every sample.
function positions(clock=Date.now){
 const active=new Map();
 let generation=0;
 function clear(id){if(active.delete(id))generation++}
 function track(job,stage,origin){
  const total=job.totalAnalysisSeconds;
  if(!Number.isFinite(total)||total<=0||!Number.isFinite(origin)||origin<0)return;
  return elapsed=>{
   if(job.status!=='running'||job.stage!==stage||!Number.isFinite(elapsed)||elapsed<0)return;
   const now=clock(),seconds=Math.min(total,Math.floor(origin+elapsed+1e-6));
   const last=active.get(job.id);
   if(last&&last.stage===stage&&last.origin===origin&&
     (seconds<=last.seconds||seconds!==total&&now>=last.at&&now-last.at<4000))return;
   active.set(job.id,{stage,origin,total,seconds,at:now});
   generation++;
  };
 }
 function attach(rows){
  if(!active.size)return;
  for(const row of rows){
   const item=active.get(row.id);
   if(row.status==='running'&&item&&item.stage===row.stage){
    row.readPosition={at:item.at,seconds:item.seconds,total:item.total};
   }
  }
 }
 return {track,attach,clear,get generation(){return generation}};
}
function framesToClock(report,bytesPerFrame,rate=1){
 if(!report)return;
 if(!(Number.isFinite(bytesPerFrame)&&bytesPerFrame>0&&Number.isFinite(rate)&&rate>0))throw Error('Ongeldige beeldmeting.');
 return bytes=>report(Math.floor(bytes/bytesPerFrame)/rate);
}
module.exports={positions,framesToClock};
