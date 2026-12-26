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
module.exports={sharedWork,requestKey};
