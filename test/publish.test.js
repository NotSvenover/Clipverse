const test=require('node:test'),assert=require('node:assert/strict');
const {accounts,scopes}=require('../lib/accounts');
const {register,metadata,transfer,status}=require('../lib/publish');
const express=require('express'),fs=require('node:fs'),path=require('node:path');
test('Pas platformbewijs bevestigt openbare publicatie',async()=>{
 const tik={platform:'tiktok',remote:'fixture'};
 for(const [state,ids,delivery] of [
  ['SEND_TO_USER_INBOX',[],'inbox'],['PUBLISH_COMPLETE',[],'completed'],['PUBLISH_COMPLETE',['123'],'published']
 ]){
  await status(tik,'mock',async()=>({body:{data:{status:state,publicaly_available_post_id:ids}}}));
  assert.equal(tik.delivery,delivery);
 }
 const yt={platform:'youtube',remote:'fixture'};
 for(const [privacyStatus,uploadStatus,delivery] of [
  ['private','processed','uploaded'],['public','uploaded','uploaded'],['public','processed','published']
 ]){
  await status(yt,'mock',async()=>({body:{items:[{status:{privacyStatus,uploadStatus}}]}}));
  assert.equal(yt.delivery,delivery);
 }
 for(const at of [undefined,Date.now()+60000]){
  const scheduled={...yt,at};
  await status(scheduled,'mock',async()=>({body:{items:[{
   status:{privacyStatus:'public',uploadStatus:'processed'},
   processingDetails:{processingStatus:'failed'}
  }]}}));
  assert.equal(scheduled.delivery,'uploaded');
  assert.match(scheduled.status,/Mislukt bij YouTube/);
 }
});
for(const p of ['youtube','tiktok'])test(p+' OAuth · weigering, vervalsing, PKCE, hergebruik, refresh en verwijderen',async()=>{
 let c={client:'sample',secret:'fixture',approved:true},tokens=0;
 const a=accounts(async(_,v)=>v?c=v:c,async(url,o)=>{
  if(url.includes('revoke'))return {};
  if(url.includes('token')){
   tokens++;
   assert.equal(o.body.get('client_secret'),'fixture');
   return {body:{access_token:'access',refresh_token:'refresh',scope:scopes[p].join(','),expires_in:tokens===1?10:3600}};
  }
  return {body:{items:[{id:'sample',snippet:{title:'Test'}}],data:{user:{open_id:'sample',display_name:'Test'}}}};
 });
 const start=async()=>new URL(await a.start(p)).searchParams;
 const q=await start();
 assert.equal(q.get('code_challenge').length,p==='youtube'?43:64);
 await assert.rejects(a.finish(p,{state:'x',code:'x'}));
 await assert.rejects(a.finish(p,{state:q.get('state'),error:'denied'}));
 await assert.rejects(a.finish(p,{state:q.get('state'),code:'x'}));
 assert.equal(tokens,0);
 const b={state:(await start()).get('state'),code:'mock'};
 await a.finish(p,b);await assert.rejects(a.finish(p,b));
 await Promise.all([a.check(p),a.check(p)]);assert.equal(tokens,2);
 assert.equal(JSON.stringify(await a.info(p)).includes('fixture'),false);
 await a.disconnect(p);assert.equal(c.refresh,undefined);await assert.rejects(a.check(p));
});
const d={title:'Test',description:'voorbeeld',privacy:'private',kids:'no',youtube:'a',tiktok:'b'};
test('Verlopen callback en onvoldoende rechten leveren geen account op',async t=>{
 let calls=0;
 const a=accounts(async()=>({client:'fixture',approved:true}),async()=>{calls++;return {body:{access_token:'fixture',expires_in:3600,scope:'user.info.basic'}}});
 const start=async()=>({state:new URL(await a.start('tiktok')).searchParams.get('state'),code:'test'});
 const q=await start(),now=Date.now();
 t.mock.method(Date,'now',()=>now+301000);
 await assert.rejects(a.finish('tiktok',q));assert.equal(calls,0);
 await assert.rejects(a.finish('tiktok',await start()));assert.equal(calls,1);
 assert.equal((await a.info('tiktok')).profile,undefined);
});
test('Afbreken stopt de volgende chunk en quota leidt niet tot herhaling',async t=>{
 const c=new AbortController();let sent=0;
 await assert.rejects(transfer('youtube','fixture',Buffer.alloc(16777217),d,{},()=>{},c.signal,
 async()=>({headers:new Headers({location:'https://www.googleapis.com/example'})}),
 async()=>{sent++;c.abort();return new Response(null,{status:308,headers:{Range:'bytes=0-16777215'}})}));
 assert.equal(sent,1);
 const mock=t.mock.method(global,'fetch',async()=>Response.json({error:{errors:[{reason:'quotaExceeded'}]}},{status:403}));
 await assert.rejects(transfer('youtube','fixture',Buffer.alloc(10),d,{},()=>{},new AbortController().signal),/Limiet bereikt/);
 assert.equal(mock.mock.callCount(),1);
 mock.mock.mockImplementation(async()=>Response.json({error:{code:500}},{status:500}));
 await assert.rejects(transfer('youtube','fixture',Buffer.alloc(10),d,{},()=>{},new AbortController().signal),{rejected:false});
});
test('Doelgroep en zichtbaarheid verplicht',()=>{
 assert.throws(()=>metadata({...d,privacy:''}));assert.throws(()=>metadata({...d,kids:''}));
 assert.equal(metadata(d).status.selfDeclaredMadeForKids,false);
});
test('Goedkeuring, gewijzigde export, herstart, dubbele verzending en gedeeltelijk resultaat',async t=>{
 const DATA=fs.mkdtempSync(path.resolve('test-output','pub-')),file=path.join(DATA,'exports','test.mp4');
 fs.mkdirSync(path.dirname(file));fs.writeFileSync(file,'fixture');
 t.after(()=>fs.rmSync(DATA,{recursive:true,force:true}));
 const records=new Map(),save=(k,o)=>records.set(k+o.id,structuredClone(o)),get=(id,k)=>structuredClone(records.get(k+id)),all=k=>[...records].filter(([key])=>key.startsWith(k)).map(([,v])=>structuredClone(v));
 const source={id:'source',media:{width:1920,height:1080}};
 save('source',source);
 const clip={id:'video',sourceId:source.id,revision:2,export:{file:'test.mp4',revision:2}};save('clip',clip);
 let uploads=0,width=1080;
 async function connect(){
  const app=express();app.use(express.json());
  register(app,{DATA,port:0,get,save,all,probe:async()=>({width,height:1920,duration:20,fps:30,format:'video/mp4'}),account:{info:async()=>({}),check:async(p,id)=>({token:'fixture',profile:{id,name:p}})},
   call:async url=>{
    if(url.includes('uploadType'))return {headers:new Headers({location:'https://www.googleapis.com/example'})};
    if(url.includes('inbox'))return {body:{data:{upload_url:'https://open-upload.tiktokapis.com/example',publish_id:'inbox'}}};
    if(url.includes('status/fetch'))return {body:{data:{status:'SEND_TO_USER_INBOX'}}};
    return {body:{items:[{status:{uploadStatus:'uploaded',privacyStatus:'private'},processingDetails:{processingStatus:'processing'}}]}};
   },
   put:async url=>{uploads++;if(url.hostname.includes('tiktok'))throw Error('offline');return Response.json({id:'videoid',snippet:{channelId:'a'}})}
  });
  const server=app.listen(0,'127.0.0.1');await require('events').once(server,'listening');t.after(()=>server.close());
  const origin='http://127.0.0.1:'+server.address().port;
  return async(a,b={},o=origin)=>{
   const r=await fetch(origin+'/api/publishing/'+a,{method:'POST',headers:{origin:o,'Content-Type':'application/json'},body:JSON.stringify({id:'video',d,...b})});
   return r.status===403?403:r.json();
  };
 }
 let send=await connect();
 assert.equal(await send('accounts',{},'https://example.invalid'),403);
 await send('draft');send=await connect();assert.deepEqual((await send('preview')).draft,d);
 width=4200;
 assert.match((await send('prepare',{key:(await send('preview')).key})).error,/TikTok-inbox vereist/);
 width=270;
 assert.match((await send('prepare',{key:(await send('preview')).key})).error,/Full HD/);
 width=1080;
 const youtube={...d,tiktok:''};
 const original=(await send('preview')).key;
 const ticketHD=(await send('prepare',{key:original,d:youtube})).ticket;
 assert.ok(ticketHD);
 save('source',{...source,media:{width:640,height:360}});
 const blocked=await send('preview');
 assert.match(blocked.publicationIssue,/640 × 360/);
 assert.match((await send('confirm',{ticket:ticketHD,confirm:true,d:youtube})).error,/hoofdbron/);
 assert.match((await send('prepare',{key:blocked.key,d:youtube})).error,/Full HD/);
 assert.equal(all('submission').length,0);
 assert.equal(uploads,0);
 save('source',source);
 async function prepare(){return (await send('prepare',{key:(await send('preview')).key})).ticket}
 const gate=require('../lib/tiktok-review');
 function review(id){
  const c=get(id,'clip');
  save('preflight',{id:'pf-'+id,clipId:id,platform:'tiktok',revision:c.revision,created:new Date().toISOString(),
   hash:require('node:crypto').createHash('sha256').update(fs.readFileSync(file)).digest('hex'),
   tiktokBinding:gate.binding(c,source,[],''),items:['feed','rights','contribution','disclosure','overlay'].map(id=>({id,state:'checked',basis:'own',platformCheck:'unavailable',note:'fixture'}))});
 }
 assert.match((await send('prepare',{key:(await send('preview')).key})).error,/Controleer eerst/);
 review('video');
 let ticket=await prepare();
 assert.equal(uploads,0);assert.ok((await send('confirm',{ticket,d:{...d,privacy:'public'},confirm:true})).error);
 ticket=await prepare();fs.writeFileSync(file,'modified');
 assert.ok((await send('confirm',{ticket,confirm:true})).error);assert.equal(uploads,0);
 assert.match((await send('prepare',{key:(await send('preview')).key})).error,/gewijzigd/);
 review('video');
 ticket=await prepare();await send('confirm',{ticket,confirm:true});
 assert.ok((await send('confirm',{ticket,confirm:true})).error);
 // Confirmation acknowledges a queued transfer. Wait for both fake
 // providers to persist their result before simulating a clean restart.
 // An earlier restart correctly reports an interrupted transfer.
 const deadline=Date.now()+5000;
 while(all('submission').some(job=>job.running)&&Date.now()<deadline)
  await require('node:timers/promises').setTimeout(10);
 assert.deepEqual(all('submission').filter(job=>job.running),[]);
 send=await connect();
 const rows=await send('history');assert.equal(rows.length,2);
 assert.match(rows.find(x=>x.platform==='youtube').status,/processing/);
 const j=rows.find(x=>x.platform==='tiktok');assert.match(j.status,/mogelijk ontvangen/);
 assert.equal((await send('status',{jobId:j.id})).find(x=>x.id===j.id).status,'Afronden in TikTok');
 assert.ok((await send('confirm',{ticket:await prepare(),confirm:true})).error);assert.equal(uploads,2);
 save('clip',{...clip,id:'copy'});
 const key=(await send('preview',{id:'copy'})).key;
 review('copy');
 const copied=await send('prepare',{id:'copy',key});
 assert.match((await send('confirm',{id:'copy',ticket:copied.ticket,confirm:true})).error,/Al aangeboden/);
 assert.equal(uploads,2);
 save('clip',{...clip,revision:3});assert.ok((await send('preview')).error);
 save('clip',clip);fs.unlinkSync(file);assert.ok((await send('preview')).error);
});
test('TikTok markeert de laatste chunk alleen bij 201 als overgedragen',async()=>{
 const init=async()=>({body:{data:{upload_url:'https://open-upload.tiktokapis.com/example',publish_id:'inbox'}}});
 const job={};
 const upload=status=>transfer('tiktok','fixture',Buffer.alloc(10),d,job,()=>{},new AbortController().signal,
  init,async()=>new Response(null,{status}));
 await assert.rejects(upload(206),/Onvolledige overdracht/);
 assert.equal(job.percent,undefined);
 await upload(201);
 assert.equal(job.percent,100);
});
test('Resumable upload controleert 308 en bytebereiken',async()=>{
 const ranges=[],size=16*1024*1024;
 await transfer('youtube','fixture',Buffer.alloc(size+1),d,{account:'a'},()=>{},new AbortController().signal,
 async()=>({headers:new Headers({location:'https://www.googleapis.com/example'})}),
 async(u,o)=>{ranges.push(o.headers['Content-Range']);return ranges.length===1?new Response(null,{status:308,headers:{Range:'bytes=0-'+(size-1)}}):Response.json({id:'video',snippet:{channelId:'a'}})});
 assert.deepEqual(ranges,['bytes 0-16777215/16777217','bytes 16777216-16777216/16777217']);
});
test('TikTok staat een nieuwe beoordeling alleen toe bij een interne mislukking vóór inboxlevering',async()=>{
 const job={platform:'tiktok',remote:'fixture',delivery:'uploaded'};
 const report=(value,reason)=>status(job,'fixture',async()=>({body:{data:{status:value,fail_reason:reason}}}));
 await report('FAILED','internal');
 assert.equal(job.retryable,true);
 await report('FAILED','spam_risk');
 assert.equal(job.retryable,false);
 await report('SEND_TO_USER_INBOX');
 await report('FAILED','internal');
 assert.equal(job.retryable,false);
});
