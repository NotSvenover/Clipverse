'use strict';
// A source transfer can serve several independent jobs. Individual cancellation
// detaches immediately. Keep the producer alive until the last consumer leaves.
function sharedWork(){
 const active=new Map();
 function join(key,signal,produce,observe=()=>{}){
  if(signal?.aborted)return Promise.reject(signal.reason);
  let group=active.get(key);
  if(!group||group.abort.signal.aborted){
   group={abort:new AbortController(),listeners:new Set(),latest:null};
   active.set(key,group);
   const send=message=>{
    group.latest=message;
    for(const entry of group.listeners)entry.update(message);
   };
   group.work=Promise.resolve().then(()=>{
    group.abort.signal.throwIfAborted();
    return produce(group.abort.signal,send);
   }).finally(()=>{
    if(active.get(key)===group)active.delete(key);
   });
  }
  return new Promise((resolve,reject)=>{
   let finished=false;
   const finish=(fn,value)=>{
    if(finished)return;
    finished=true;
    group.listeners.delete(listener);
    signal?.removeEventListener('abort',cancel);
    if(!group.listeners.size&&active.get(key)===group)group.abort.abort();
    fn(value);
   };
   const cancel=()=>finish(reject,signal.reason);
   const listener={update:message=>{
    try{observe(message)}catch(error){finish(reject,error)}
   }};
   group.listeners.add(listener);
   signal?.addEventListener('abort',cancel,{once:true});
   group.work.then(value=>finish(resolve,value),error=>finish(reject,error));
   if(group.latest!==null)listener.update(group.latest);
  });
 }
 // Await abandoned producers during a controlled application restart.
 async function drain(){await Promise.allSettled([...active.values()].map(g=>g.work))}
 return {join,drain,size:()=>active.size};
}
function requestKey(match,body,options,signals,videoKey){
 const prepare=body.prepareOnly===true;
 return JSON.stringify([videoKey(match),prepare,!!body.authorization||body.authorized===true,
  prepare?null:options,signals??null]);
}
// Only share preflight reads for ordinary YouTube videos. Never retain
// live status, cancelled requests or an entire playlist of signed URLs.
function videoInspector(ingest,work,now=Date.now){
 const {importError}=require('./task-recovery');
 const recent=new Map();
 function retain(key,entry,ms){
  if(recent.size>=4)recent.delete(recent.keys().next().value);
  recent.set(key,{...entry,until:now()+ms});
 }
 return async function inspect(input,signal,refresh=false){
  signal?.throwIfAborted();
  const match=ingest.recognize(input);
  if(match.platform!=='YouTube'||match.kind!=='video')return ingest.inspect(input,signal);
  const key='metadata:'+match.url;
  if(refresh)recent.delete(key);
  for(const [id,entry] of recent)if(entry.until<=now())recent.delete(id);
  const hit=recent.get(key);
  if(hit?.error)throw hit.error;
  if(hit)return hit.value;
  return work.join(key,signal,async active=>{
   try{
    const value=await ingest.inspect(match.url,active);
    active.throwIfAborted();
    if(['video','replay'].includes(value.meta.liveStatus))retain(key,{value},60000);
    return value;
   }catch(error){
    active.throwIfAborted();
    const reason=importError(error);
    if(reason.code==='YOUTUBE_VERIFICATION')retain(key,{error:reason},30000);
    throw reason;
   }
  });
 };
}
module.exports={sharedWork,requestKey,videoInspector};
