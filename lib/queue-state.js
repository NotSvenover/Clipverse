'use strict';
const {randomUUID}=require('node:crypto');
const recovery=require('./analysis-recovery');
const revisions=new WeakMap();

// Only an explicit conditional read can skip building the full project. An
// opaque, process-local token prevents reusing a revision after a restart.
function revision({db,queue,monitors,liveAudience,radarState,storageEpoch,readEpoch},now=Date.now()){
 const local=db.prepare('SELECT total_changes() AS n').get().n;
 const external=db.prepare('PRAGMA data_version').get().data_version;
 const stamp=JSON.stringify([local,external,storageEpoch,readEpoch,queue.map(q=>[q.id,q.queuedAt,q.kind]),[...monitors.keys()],
  [...liveAudience].map(([id,a])=>[id,a.captureId,a.eventsAt]),radarState]);
 const previous=revisions.get(db);
 // File moves, disk pressure and tool availability can change outside SQLite.
 if(previous?.stamp===stamp&&now>=previous.at&&now-previous.at<10000)return previous.token;
 const token=randomUUID();
 revisions.set(db,{stamp,at:now,token});
 return token;
}

function conditional(req,res,context){
 const token=revision(context)+(req.get('X-CV-Layout')==='compact'?'.c':'');
 res.set('Cache-Control','no-store');
 res.set('X-CV-State',token);
 res.set('X-CV-Uptime',String(Math.floor(process.uptime())));
 res.set('X-CV-Queue',String(context.queue.length));
 const requestId=req.get('X-CV-Request-Id');
 if(/^[0-9a-f-]{36}$/i.test(requestId))res.set('X-CV-Request-Id',requestId);
 return req.get('X-CV-State')===token;
}

function annotate(jobs,queue,ordering,ready,hasSource){
 const queued=new Map(),positions=new Map();
 const busySources=new Set(jobs.filter(j=>j.sourceId&&['queued','running'].includes(j.status)).map(j=>j.sourceId));
 for(const item of queue)if(item.id&&!queued.has(item.id))queued.set(item.id,item);
 ready.forEach((item,index)=>{if(item.id&&!positions.has(item.id))positions.set(item.id,index+1)});
 for(const job of jobs){
  if(['analyze','url'].includes(job.type)&&['failed','cancelled'].includes(job.status)){
   if(busySources.has(job.sourceId))job.retryBlocked='busy';
   else if(job.checkpoint&&job.totalAnalysisSeconds>0){
    try{recovery.checkpoint(job.checkpoint,job.totalAnalysisSeconds,150)}
    catch{job.retryBlocked='checkpoint'}
   }
  }
  if(job.checkpoint)delete job.checkpoint.best;
  if(job.selectionTrace){
   const {counts,stages,compacted}=job.selectionTrace;
   job.selectionSummary={counts,stages,compacted};
   delete job.selectionTrace;
  }
  // Temporary live sources aren't exposed in the public project collection.
  if(job.type==='live'&&['failed','cancelled'].includes(job.status))job.retryAvailable=hasSource(job.sourceId);
  if(!['queued','running'].includes(job.status))continue;
  const order=job.type==='analyze'?ordering.get(job.id):null;
  if(job.type==='analyze')job.pauseRequested=Boolean(order?.paused);
  const task=queued.get(job.id);
  job.waitingForWorker=Boolean(task);
  if(task?.queuedAt){
   job.queuedAt=task.queuedAt;
   // A pause takes effect only at a block boundary. A resumed wait
   // starts at resume, never at the start of the preceding pause.
   if(Date.parse(order?.changedAt)>Date.parse(task.queuedAt))job.queuedAt=order.changedAt;
   if(order?.paused&&order.changedAt)job.pausedAt=job.queuedAt;
  }
  if(positions.has(job.id))job.queuePosition=positions.get(job.id);
 }
}
module.exports={revision,conditional,annotate};
