'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const {setTimeout:delay}=require('node:timers/promises');
const {endpoint}=require('./vidiq-access');
const failure='vidIQ kon deze video niet importeren. Controleer de beschikbaarheid en de koppeling.';
async function rpcBody(response,id){
 if(!response.headers.get('content-type')?.includes('text/event-stream'))return response.json();
 const decoder=new TextDecoder();
 let pending='',size=0;
 for await(const chunk of response.body){
  size+=chunk.length;
  if(size>8*1024**2)break;
  const messages=(pending+decoder.decode(chunk,{stream:true})).split(/\r?\n\r?\n/);
  pending=messages.pop();
  for(const event of messages){
   const data=event.split(/\r?\n/).filter(s=>s.startsWith('data:')).map(s=>s.slice(5)).join('\n');
   if(!data.trim())continue;
   const obj=JSON.parse(data);
   if(obj.id===id)return obj;
  }
 }
 throw Error(failure);
}
async function resolveVideo(url,token,signal,request=fetch,sleep=delay){
 if(!/^https:\/\/www\.youtube\.com\/watch\?v=[\w-]{11}$/.test(url))throw Error('Ongeldige YouTube-link.');
 const headers={Authorization:'Bearer '+token,'Content-Type':'application/json',Accept:'application/json, text/event-stream'};
 let seq=0,version='2025-11-25';
 async function rpc(method,params,notify=false){
  const id=notify?undefined:++seq;
  const res=await request(endpoint,{method:'POST',headers:{...headers},redirect:'error',
   signal:AbortSignal.any([signal,AbortSignal.timeout(45000)]),body:JSON.stringify({jsonrpc:'2.0',id,method,params})});
  if(!res.ok)throw Error(failure);
  if(notify){await res.body?.cancel();return}
  if(method==='initialize'&&res.headers.has('mcp-session-id'))headers['Mcp-Session-Id']=res.headers.get('mcp-session-id');
  const obj=await rpcBody(res,id);
  if(obj.id!==id||!obj.result||obj.error)throw Error(failure);
  return obj.result;
 }
 const init=await rpc('initialize',{protocolVersion:version,capabilities:{},clientInfo:{name:'Clipverse Studio',version:'2.0.0'}});
 if(!['2025-03-26','2025-06-18',version].includes(init.protocolVersion))throw Error(failure);
 headers['MCP-Protocol-Version']=init.protocolVersion;
 await rpc('notifications/initialized',{},true);
 const allowed=new Set();
 let cursor;
 for(let page=0;page<10;page++){
  const list=await rpc('tools/list',{cursor});
  for(const tool of list.tools){
   if(['vidiq_video_upload','vidiq_job_poll'].includes(tool.name)&&/\bCost:\s*0\s+credit/i.test(tool.description))allowed.add(tool.name);
  }
  cursor=list.nextCursor;
  if(!cursor||allowed.size===2)break;
 }
 if(allowed.size!==2)throw Error('Gratis import via vidIQ is niet bevestigd. Geen import gestart.');
 async function call(name,args){
  if(!allowed.has(name))throw Error(failure);
  const out=await rpc('tools/call',{name,arguments:args});
  if(out.isError)throw Error(failure);
  return out.structuredContent||JSON.parse(out.content.find(item=>item.type==='text').text);
 }
 let job=await call('vidiq_video_upload',{url});
 const mcpJobId=job.mcpJobId;
 for(let attempt=0;mcpJobId&&job.status==='inprogress';attempt++){
  if(attempt>=90)throw Error(failure);
  await sleep(attempt<6?4000:10000,undefined,{signal});
  job=await call('vidiq_job_poll',{mcpJobId});
 }
 const result=job.status==='completed'?job.result:job;
 if(!result||result.status!=='ready'||!result.videoUrl)throw Error(failure);
 const address=new URL(result.videoUrl);
 if(address.origin!=='https://storage.googleapis.com'||address.username||address.password||
    !address.pathname.startsWith('/vidiq-user-videos/')||!address.pathname.endsWith('.mp4'))throw Error(failure);
 return address.href;
}
async function transfer(address,file,signal,check,report,network,request=fetch){
 const lease=await network.startDownload(signal);
 try{
  const res=await request(address,{signal:AbortSignal.any([signal,AbortSignal.timeout(3600000)]),redirect:'error'});
  const total=Number(res.headers.get('content-length'));
  if(res.status!==200||!Number.isSafeInteger(total)||total<=0||total>16*1024**3){await res.body?.cancel();throw Error(failure)}
  let out;
  try{check(total);out=await fs.open(file,'wx')}
  catch(error){await res.body?.cancel().catch(()=>{});throw error}
  let bytes=0,last=0;
  const start=Date.now();
  try{
   for await(const chunk of res.body){
    signal.throwIfAborted();bytes+=chunk.length;
    if(bytes>total)throw Error(failure);
    check(chunk.length);
    await out.writeFile(chunk);
    lease.received(chunk.length);
    if(bytes===total||Date.now()-last>750){
     last=Date.now();report(100*bytes/total,{key:'vidiq',bytes,total});
    }
    const wait=start+1000*bytes/lease.rate-Date.now();
    if(wait>50)await delay(wait,undefined,{signal});
   }
   if(bytes!==total)throw Error(failure);
  }finally{await out.close()}
 }finally{lease.release()}
}
function provider(access,network){
 return async function download(link,dir,signal,check,report){
  const file=path.join(dir,'vidiq.mp4');
  try{
   const url=await resolveVideo(link.url,await access.token(),signal);
   await transfer(url,file,signal,check,report,network);
   return file;
  }catch(e){
   signal.throwIfAborted();
   if(e.code==='CLIPVERSE_STORAGE'||e.message.startsWith('Gratis import')||e.message.startsWith('Koppel vidIQ'))throw e;
   throw Error(failure);
  }
 };
}
module.exports={provider,resolveVideo,transfer};
