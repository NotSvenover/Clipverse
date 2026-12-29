'use strict';

// A supervisor can hand one specific active session to its next worker.
// A preference to watch a channel across normal app starts is separate.
function ticket(m,worker){
 if(!worker||m.groupRun||m.watchlist||!Number.isFinite(m.startedAt))return;
 const until=m.resumeUntil??(m.minutes==null?null:m.startedAt+m.minutes*60000);
 if(until!==null&&!Number.isFinite(until))return;
 return {id:'resume-'+m.id,monitorId:m.id,worker,startedAt:m.startedAt,until};
}

function restore(m,pending,previous,now=Date.now()){
 const fromWorker=Boolean(previous&&pending&&pending.worker===previous&&
  pending.monitorId===m.id&&pending.startedAt===m.startedAt&&Number.isFinite(m.startedAt));
 const waiting=m.status==='waiting';
 const clear=Boolean(m.resumeOnce||m.resumeUntil!=null||pending||m.enabled);
 delete m.resumeOnce;
 if(m.groupRun){
  // The group poller is the sole owner of its channels and its expiry.
  delete m.resumeUntil;
  m.enabled=false;
 }else if(m.watchlist){
  delete m.resumeUntil;
  if(m.enabled)return 'watchlist';
 }else{
  m.enabled=false;
  const deadline=m.resumeUntil;
  delete m.resumeUntil;
  if(fromWorker&&pending.until===null&&m.minutes==null){
   m.resumeOnce=true;
   return 'handoff';
  }
  // An explicit fixed-time request already queued for a slot is also
  // durable, even if the previous worker didn't reach shutdown.
  const until=fromWorker?pending.until:!pending&&m.minutes>0&&waiting?deadline:null;
  if(Number.isFinite(until)&&m.minutes>0){
   if(until<=now)return 'expired';
   m.resumeUntil=until;
   return 'handoff';
  }
 }
 if(clear||waiting||['connecting','live','offline','upcoming','reconnecting','stopping','paused'].includes(m.status))return 'interrupted';
 return 'unchanged';
}
module.exports={ticket,restore};
