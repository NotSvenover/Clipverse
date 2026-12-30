'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const {access,endpoint}=require('../lib/vidiq-access');
const {resolveVideo,transfer}=require('../lib/vidiq-import');
const source='https://www.youtube.com/watch?v=abcdefghijk';
const cdn='https://storage.googleapis.com/vidiq-user-videos/sample.mp4';
const signal=new AbortController().signal;
test('OAuth keeps state local, accepts a single callback and serializes refresh',async()=>{
 let saved={},exchanged=0;
 const vault=async(key,value)=>{
  assert.equal(key,'vidiq');if(value)saved=value;return saved;
 };
 const provider=access(vault,async(url,options)=>{
  if(url===endpoint+'/register')return Response.json({client_id:'app'});
  assert.equal(url,endpoint+'/token');exchanged++;
  assert.equal(options.body.get('grant_type'),exchanged===1?'authorization_code':'refresh_token');
  return Response.json({access_token:'token'+exchanged,token_type:'Bearer',refresh_token:'refresh',expires_in:exchanged===1?10:7200});
 });
 const u=new URL(await provider.begin());
 assert.equal(u.searchParams.get('code_challenge_method'),'S256');
 const callback={state:u.searchParams.get('state'),code:'sample'};
 await assert.rejects(provider.finish({...callback,state:'other'}));
 assert.equal(await provider.connected(),false);
 await provider.finish(callback);await assert.rejects(provider.finish(callback));
 assert.deepEqual(await Promise.all([provider.token(),provider.token()]),['token2','token2']);
 assert.equal(exchanged,2);
});
function mock({cost=0,videoUrl=cdn}={}){
 const calls=[];
 async function request(url,options){
  assert.equal(url,endpoint);
  assert.equal(options.redirect,'error');
  const {id,method,params}=JSON.parse(options.body);
  if(method==='initialize')return Response.json({id,result:{protocolVersion:'2025-11-25'}},{headers:{'mcp-session-id':'abc'}});
  assert.equal(options.headers['Mcp-Session-Id'],'abc');
  if(method==='notifications/initialized')return new Response(null,{status:202});
  if(method==='tools/list')return Response.json({id,result:{tools:['vidiq_job_poll','vidiq_video_upload'].map(name=>({name,description:'Cost: '+cost+' credit(s) per call.'}))}});
  assert.equal(method,'tools/call');calls.push(params.name);
  if(params.name==='vidiq_video_upload'){
   assert.deepEqual(params.arguments,{url:source});
   return Response.json({id,result:{structuredContent:{status:'inprogress',mcpJobId:'a'}}});
  }
  assert.deepEqual(params.arguments,{mcpJobId:'a'});
  const data={id,result:{structuredContent:{status:'completed',result:{status:'ready',videoUrl}}}};
  return new Response('event: message\r\ndata: '+JSON.stringify(data)+'\r\n\r\n',{headers:{'content-type':'text/event-stream'}});
 }
 return {request,calls};
}
test('only two free import tools, canonical source, exact storage bucket and job ID',async()=>{
 const good=mock();
 assert.equal(await resolveVideo(source,'fixture',signal,good.request,async()=>{}),cdn);
 assert.deepEqual(good.calls,['vidiq_video_upload','vidiq_job_poll']);
 const paid=mock({cost:1});
 await assert.rejects(resolveVideo(source,'fixture',signal,paid.request),/Gratis/);
 assert.equal(paid.calls.length,0);
 await assert.rejects(resolveVideo(source+'&foo=bar','fixture',signal,paid.request),/Ongeldige/);
 for(const videoUrl of ['https://other.invalid/example.mp4','http://127.0.0.1/','https://storage.googleapis.com/other/sample.mp4']){
  await assert.rejects(resolveVideo(source,'fixture',signal,mock({videoUrl}).request,async()=>{}),/niet importeren/);
 }
});
test('metered transfer checks total bytes and releases capacity on failure',async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'cv-import-'));
 let releases=0,received=0;
 const network={startDownload:async()=>({rate:100000,received:b=>received+=b,release:()=>releases++})};
 try{
  for(const size of [4,5]){
   const file=path.join(dir,String(size));
   const run=transfer(cdn,file,signal,()=>{},()=>{},network,async(url,options)=>{
    assert.equal(options.redirect,'error');assert.equal(options.headers,undefined);
    return new Response('test',{headers:{'content-length':String(size)}});
   });
   if(size===4){await run;assert.equal(await fs.readFile(file,'utf8'),'test')}
   else await assert.rejects(run,/niet importeren/);
  }
  assert.equal(releases,2);assert.equal(received,8);
 }finally{await fs.rm(dir,{recursive:true,force:true})}
});
