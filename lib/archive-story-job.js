'use strict';
const {randomUUID}=require('node:crypto');
const {discover}=require('./archive-story');
const {compose}=require('./archive-story-edit');
const {untouched}=require('./analysis-recovery');

function service(store){
 const {get,all,save,newJob,schedule,enqueue,event,recover,check,autoRenders,render}=store;
 function verify(job){
  const found=discover(job.archiveStory.anchor,store).filter(p=>p.key===job.archiveStory.key);
  if(found.length!==1||found[0].event.source.id!==job.sourceId||
    [found[0].base,found[0].camera,found[0].event].some((w,i)=>w.source.sha256!==job.archiveStory.hashes[i]))
   throw Error('De drie oorspronkelijke opnames zijn niet meer eenduidig gekoppeld.');
  return found[0];
 }
 function start(job){
  schedule(job,async signal=>{
   job.status='running';
   job.started??=new Date().toISOString();
   event(job,'Streams koppelen','De uitspraak vergelijken met beide camera’s en de oorspronkelijke uitzending.');
   const p=verify(job);
   const id=job.archiveStory.clip;
   if(get(id,'clip')){
    await recover(job,p.event.source,signal);
   }else await enqueue(async()=>{
    signal.throwIfAborted();
    check();
    event(job,'Timer controleren','De echte klok, stemmen en uitsnede controleren.',15);
    const draft=await compose(p,signal,store);
    signal.throwIfAborted();
    if(!draft)return;
    verify(job);
    if(get(id,'clip'))return;
    const c={...draft,id,created:new Date().toISOString(),analysisJobId:job.id};
    save('clip',c);
    const controller=new AbortController();
    autoRenders.set(id,controller);
    try{
     event(job,'Montage maken','De twee camerahoeken en de oorspronkelijke reactie monteren.',55);
     await render(c,p.event.source,AbortSignal.any([signal,controller.signal]));
    }finally{autoRenders.delete(id);}
   },job.id,'montage');
   signal.throwIfAborted();
   const c=get(id,'clip');
   if(c&&!c.trashedAt&&!c.export&&untouched(c))throw Error('De gekoppelde montage is niet geëxporteerd.');
   job.status='done';
   job.clipIds=c?.export&&!c.trashedAt?[id]:[];
   job.highlights=job.clipIds.length;
   event(job,'Klaar',job.highlights?'Gesprek en originele timer staan in Mijn clips.':'Geen betrouwbare nieuwe montage gevonden.',100);
  },false);
 }
 function queue(id){
  const matches=discover(id,store);
  if(!matches.length)return [];
  const existing=new Set(all('job').map(j=>j.archiveStory?.key));
  const jobs=[];
  for(const p of matches){
   if(existing.has(p.key)||matches.filter(m=>m.key===p.key).length!==1)continue;
   const sourceId=p.event.source.id;
   if(all('clip',sourceId).some(c=>c.storyEdit?.key===p.key))continue;
   const archiveStory={anchor:id,key:p.key,clip:randomUUID(),hashes:[p.base,p.camera,p.event].map(w=>w.source.sha256)};
   const job=newJob({type:'montage',sourceId,archiveStory});
   existing.add(p.key);
   start(job);
   jobs.push(job);
  }
  return jobs;
 }
 return {start,queue};
}
module.exports={service};
