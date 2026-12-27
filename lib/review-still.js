'use strict';
const fs=require('node:fs');
const {present}=require('./live-review');

function eligible(item,source){
 return !!source?.file&&!!source.liveWindow&&item?.sourceId===source.id&&
  !item.missing&&!item.sensitive&&!item.privacyReview&&!source.privacyReview&&!source.sensitive&&
  (item.quoteStatus==='automatic'||item.quoteStatus==='manual')&&!!item.quote&&
  Number.isFinite(item.peak)&&item.peak>=item.start&&item.peak<item.end&&item.peak<source.media?.duration;
}
async function grab(file,peak,signal){
 const {data}=await require('./media').run(['-ss',String(peak),'-i',file,'-an','-frames:v','1',
  '-vf','scale=480:270:force_original_aspect_ratio=decrease:force_divisible_by=2','-f','image2pipe',
  '-c:v','mjpeg','-q:v','5','-threads','1','pipe:1'],undefined,256*1024,undefined,signal);
 return data;
}
// Decoration must not create a new worker lane or compete with a real job.
// Skip (including stale requests) rather than queue up an entire shelf.
function create({get,idle,read=grab}){
 let active=false;
 const cache=new Map();
 function find(id){
  const row=get(id,'live-review'),s=row&&get(row.sourceId,'source');
  if(!s||!eligible(present(row,s),s))return;
  const f=fs.statSync(s.file,{bigint:true,throwIfNoEntry:false});
  if(!f?.isFile()||!f.size)return;
  return {file:s.file,at:row.peak,key:[id,s.file,row.peak,f.size,f.dev,f.ino,f.mtimeNs,f.ctimeNs].join('|')};
 }
 async function poster(id,signal){
  if(active||!idle()||signal.aborted)return;
  active=true;
  try{
   const source=find(id);
   if(!source)return;
   if(cache.has(source.key))return cache.get(source.key);
   const abort=new AbortController();
   const lifetime=AbortSignal.any([signal,abort.signal,AbortSignal.timeout(6000)]);
   const guard=setInterval(()=>{if(!idle())abort.abort()},150);
   guard.unref();
   try{
    const result=await read(source.file,source.at,lifetime);
    if(lifetime.aborted||!idle()||find(id)?.key!==source.key||!Buffer.isBuffer(result)||
       !result.length||result.length>256*1024)return;
    if(cache.size>=12)cache.delete(cache.keys().next().value);
    cache.set(source.key,result);
    return result;
   }finally{clearInterval(guard)}
  }catch{return}
  finally{active=false}
 }
 return {poster,available:(item,source)=>idle()&&eligible(item,source)};
}
module.exports={create,eligible};
