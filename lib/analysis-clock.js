'use strict';

// A checkpoint survives restarts. Throughput measurements belong to one
// attempt only. Never transfer an old worker's speed, idle time or render ETA.
function attempt(job,now=Date.now){
 const clock=job.analysisClock={startedAt:now(),workMs:0,
  resumed:!!(job.checkpoint||job.type==='analyze'&&job.started)};
 delete job.renderEtaSeconds;
 delete job.renderStarted;
 let samples=[],nextOffset,savedAt;
 function clearEstimate(){
  delete job.analysisEtaSeconds;
  delete job.analysisTotalSeconds;
 }
 clearEstimate();
 function enter(offset,total,stride,span){
  // The scheduler may have waited or paused between blocks. Start after dispatch.
  const start=now();
  if(offset!==nextOffset||start<savedAt||start-savedAt>=300000){
   samples=[];
   clearEstimate();
  }
  clock.block=1+offset/stride;
  clock.blocks=1+Math.max(0,Math.ceil((total-span)/stride));
  clock.blockStartedAt=start;
  nextOffset=undefined;
 }
 function saved({offset,total,stride,span,workMs,visualReuse,speechReuse,deferredRender}){
  delete clock.blockStartedAt;
  clearEstimate();
  if(!(Number.isFinite(workMs)&&workMs>=0))return;
  clock.workMs+=workMs;
  const unseen=total-offset-span;
  if(unseen<=0){
   job.analysisEtaSeconds=0;
   job.analysisTotalSeconds=Math.ceil(job.checkpoint.workMs/1000);
   return;
  }
  nextOffset=offset+stride;
  savedAt=now();
  // Skip the cold first read, fully cached rereads and blocks that also
  // produce exports. Comparable interior blocks read one stride of new media.
  if(!deferredRender||offset===0||workMs<1000||!Number.isFinite(visualReuse)||
     Math.abs(visualReuse-(span-stride))>2||!Number.isFinite(speechReuse)||speechReuse>span-stride+2){
   samples=[];return;
  }
  if(samples.length&&Math.abs(samples.at(-1).speechReuse-speechReuse)>30)samples=[];
  samples.push({workMs,speechReuse});
  if(samples.length>3)samples.shift();
  if(samples.length<2)return;
  const times=samples.map(item=>item.workMs).sort((a,b)=>a-b);
  if(times.at(-1)>1.5*times[0])return;
  const typical=times.length===2?(times[0]+times[1])/2:times[1];
  // Estimate only the unseen part, including a partial final stride.
  job.analysisEtaSeconds=Math.ceil(unseen/stride*typical/1000);
  job.analysisTotalSeconds=Math.ceil(job.checkpoint.workMs/1000)+job.analysisEtaSeconds;
 }
 return {enter,saved};
}
module.exports={attempt};
