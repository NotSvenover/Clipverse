const {createPlanner,reconcile,future,frameSuggestion}=require('./planner');
const {publicationIssue,requirePublicationQuality}=require('./publication-quality');
const fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto');
const {accounts,request,auth,post,random,base,yt,scopes}=require('./accounts');
function ensure(ok,message='Ongeldig verzoek'){if(!ok)throw Object.assign(Error(message),{safe:message})}
const platforms=Object.keys(scopes);
const digest=b=>crypto.createHash('sha256').update(b).digest('hex');
const block=16*1024*1024;
async function snapshot(file,size){
 const hash=crypto.createHash('sha256'),parts=[];
 async function read(start,end){
  const handle=await fs.open(file,'r');
  try{
   const data=Buffer.alloc(end-start);
   const {bytesRead}=await handle.read(data,0,data.length,start);
   ensure(bytesRead===data.length,'MP4 gewijzigd tijdens lezen.');
   return data;
  }finally{await handle.close()}
 }
 for(let offset=0;offset<size;offset+=block){
  const data=await read(offset,Math.min(offset+block,size));
  hash.update(data);parts.push(digest(data));
 }
 return {length:size,hash:hash.digest('hex'),async subarray(start,end){
  const data=await read(start,end);
  for(let i=0;i<data.length;i+=block)ensure(digest(data.subarray(i,i+block))===parts[(start+i)/block],'MP4 gewijzigd, overdracht gestopt.');
  return data;
 }};
}
function metadata(d){
 ensure(['title','description','caption','hashtags'].every(k=>typeof (d[k]??'')==='string')&&['paid','synthetic'].every(k=>d[k]===undefined||typeof d[k]==='boolean'));
 const description=[d.caption,d.description,d.hashtags].filter(Boolean).join('\n\n');
 ensure(d.title?.trim()&&[...d.title].length<=100&&!/[<>]/.test(d.title+description)&&Buffer.byteLength(description)<=5000,'Controleer titel (1–100 tekens), tekst (5000 bytes) en verwijder < of >.');
 ensure(['private','unlisted','public'].includes(d.privacy)&&['yes','no'].includes(d.kids),'Kies zichtbaarheid en doelgroep.');
 const tags=(d.tags||'').split(',').map(s=>s.trim()).filter(Boolean);
 ensure(tags.map(s=>s.includes(' ')?'"'+s+'"':s).join(',').length<=500&&!/[<>]/.test(tags.join()),'Controleer zoektags (maximaal 500 tekens inclusief aanhalingstekens).');
 ensure((!d.language||['nl','en'].includes(d.language))&&(!d.category||/^\d{1,3}$/.test(d.category)),'Controleer taal en categorie.');
 return {snippet:{title:d.title,description,...(tags.length?{tags}:{}),categoryId:d.category||undefined,defaultLanguage:d.language||undefined},status:{privacyStatus:d.privacy,selfDeclaredMadeForKids:d.kids==='yes',containsSyntheticMedia:d.synthetic===true},paidProductPlacementDetails:{hasPaidProductPlacement:d.paid===true}};
}
async function transfer(p,t,bytes,d,job,save,signal,call=request,put=fetch){
 const g=p==='youtube',size=bytes.length,chunk=Math.min(size,block),count=g?Math.ceil(size/chunk):Math.floor(size/chunk);
 const data=g?metadata(d):null;
 if(g&&job.at){
  future(job.at);
  data.status.privacyStatus='private';
 }
 if(!g&&job.at)future(job.at+60000);
 const options=post(t,g?data:{source_info:{source:'FILE_UPLOAD',video_size:size,chunk_size:chunk,total_chunk_count:count}});
 if(g)Object.assign(options.headers,{'X-Upload-Content-Length':String(size),'X-Upload-Content-Type':'video/mp4'});
 const {headers,body}=await call(g?'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status,paidProductPlacementDetails&notifySubscribers=false':base+'post/publish/inbox/video/init/',{...options,signal:AbortSignal.any([signal,AbortSignal.timeout(30000)])});
 const url=new URL(g?headers.get('location'):body.data.upload_url);
 ensure(url.protocol==='https:'&&(g?url.hostname==='www.googleapis.com'||url.hostname.endsWith('.googleapis.com'):url.hostname.endsWith('.tiktokapis.com')));
 if(!g){job.remote=body.data.publish_id;ensure(job.remote);save()}
 for(let i=0;i<count;i++){
  const start=i*chunk,end=i===count-1?size:start+chunk;
  signal.throwIfAborted();
  const body=await bytes.subarray(start,end);
  if(job.at&&(g||!i))future(job.at+(g?0:60000));
  const r=await put(url,{method:'PUT',redirect:'manual',body,signal:AbortSignal.any([signal,AbortSignal.timeout(120000)]),headers:{...(g?auth(t):{}),'Content-Type':'video/mp4','Content-Range':'bytes '+start+'-'+(end-1)+'/'+size}});
  if(i<count-1)ensure(g?r.status===308&&r.headers.get('range')==='bytes=0-'+(end-1):r.status===206,'Onvolledige overdracht, controleer de dienst');
  else{
   ensure(g?r.ok:r.status===201,r.status===206?'Onvolledige overdracht, controleer de dienst':r.status===429?'Limiet bereikt':r.status===401?'Koppeling verlopen':'Overdracht geweigerd ('+r.status+')');
   if(g){
    const result=await r.json();
    ensure(result.id&&result.snippet?.channelId===job.account);
    job.remote=result.id;job.link='https://youtu.be/'+encodeURIComponent(result.id);
    job.visibility=result.status?.privacyStatus;
   }
  }
  job.percent=Math.floor(end*100/size);save();
 }
 job.delivery='uploaded';
 job.status='Upload voltooid · verwerking controleren';
}
async function status(job,t,call){
 const g=job.platform==='youtube';
 const {body}=await call(g?yt+'videos?part=status,processingDetails&id='+encodeURIComponent(job.remote):base+'post/publish/status/fetch/',g?{headers:auth(t)}:post(t,{publish_id:job.remote}));
 if(g){
  const v=body.items?.[0];ensure(v?.status,'Video nog niet beschikbaar');
  job.visibility=v.status.privacyStatus;
  if(v.processingDetails?.processingStatus==='failed'){
   job.delivery='uploaded';
   job.status='Mislukt bij YouTube';
   return;
  }
  job.delivery=v.status.privacyStatus==='public'&&v.status.uploadStatus==='processed'?'published':'uploaded';
  if(job.at){job.status=reconcile(job,v);return}
  if(v.status.uploadStatus==='processed'){
   job.status=({public:'Gepubliceerd',private:'Privé bevestigd',unlisted:'Verborgen bevestigd'})[job.visibility]||'Controleer zichtbaarheid';return;
  }
  job.status='YouTube · '+[v.status.uploadStatus,v.processingDetails?.processingStatus,v.status.failureReason,v.status.rejectionReason].filter(Boolean).join(' · ');
 }else{
  const s=body.data.status;
  if(s==='FAILED'){
   const reason=body.data.fail_reason;
   job.retryable=reason==='internal'&&!['inbox','completed','published'].includes(job.delivery);
   job.status='TikTok mislukt · '+(reason||'onbekend')+(job.retryable?' · opnieuw beoordelen':'');
   return;
  }
  job.retryable=false;
  if(s==='SEND_TO_USER_INBOX')job.delivery='inbox';
  if(s==='PUBLISH_COMPLETE'){
   // An inbox workflow can finish without a publicly visible post.
   const ids=body.data.publicaly_available_post_id;
   job.delivery=Array.isArray(ids)&&ids.some(id=>/^\d+$/.test(String(id)))?'published':'completed';
  }
  job.status=({SEND_TO_USER_INBOX:'Afronden in TikTok',PUBLISH_COMPLETE:'TikTok meldt voltooiing'})[s]||'TikTok verwerkt · '+s;
 }
}
function register(app,{get,save,all,DATA,probe,account=accounts(),call=request,put=fetch,port=3212,canPoll=()=>true}){
 const tickets=new Map(),active=new Map();
 const local=req=>['127.0.0.1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress)&&['127.0.0.1','localhost'].some(h=>req.get('host')===h+':'+(port||req.socket.localPort));
 app.get('/oauth/:p',async(req,res)=>{
  res.set({'Cache-Control':'no-store','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'"});
  try{
   ensure(local(req)&&req.hostname==='127.0.0.1'&&platforms.includes(req.params.p));
   await account.finish(req.params.p,req.query);
   res.send('Gekoppeld. Sluit dit venster en vernieuw Accounts.');
  }catch{res.status(400).send('Koppeling geweigerd of verlopen. Start opnieuw vanuit Accounts.')}
 });
 function clip(id){
  const c=get(id,'clip');
  ensure(c&&!c.trashedAt&&c.export?.file&&c.export.revision===c.revision&&path.basename(c.export.file)===c.export.file,'Maak eerst een actuele MP4-export.');
  return c;
 }
 async function file(id){
  const c=clip(id),f=path.join(DATA,'exports',c.export.file);
  const stat=await fs.stat(f).catch(()=>null);
  ensure(stat?.size,'MP4 ontbreekt. Exporteer opnieuw.');
  const bytes=await snapshot(f,stat.size),hash=bytes.hash;
  const info=await probe(f);
  const key=digest(JSON.stringify([id,c.revision,c.export.file,hash]));
  const current=clip(id);
  ensure(current.revision===c.revision&&current.export.file===c.export.file,'Export gewijzigd');
  return {bytes,key,hash,info,c:current};
 }
 function checkTikTok(c,hash,d,planned=false){
  require('./preflight').checkTikTok({all,get},c,hash,d,planned);
 }
 function history(id){return all('submission').filter(j=>j.clip===id).reverse().map(j=>({...j,running:active.has(j.id),status:j.running&&!active.has(j.id)?'Onderbroken · controleer de dienst vóór verdere actie':j.status}))}
 async function run(job,bytes,d,controller,info){
  const persist=()=>save('submission',job);
  const checkDraft=()=>{
   const draft=get('plan-'+job.clip+'-'+job.platform,'planDraft');
   ensure(JSON.stringify(draft?.d)===JSON.stringify(job.settings)&&
    (job.draftVersion===undefined||draft.version===job.draftVersion),'Concept gewijzigd');
  };
  let started=false;
  try{
   const {token}=await account.check(job.platform,job.account);
   controller.signal.throwIfAborted();
   const c=clip(job.clip);
   ensure(c.revision===job.revision&&c.export.file===job.file,'Export gewijzigd');
   requirePublicationQuality(c,get,info);
   if(job.planned)checkDraft();
   if(job.at)future(job.at+(job.platform==='youtube'?0:60000));
   if(job.platform==='tiktok')checkTikTok(c,bytes.hash,job.settings,job.planned);
   started=true;
   await transfer(job.platform,token,bytes,d,job,persist,controller.signal,call,put);
   persist();
   if(job.at&&job.platform==='youtube'){
    const {body}=await call(yt+'videos?part=snippet,status&id='+encodeURIComponent(job.remote),{headers:auth(token)});
    const v=body.items?.[0];
    ensure(v?.snippet?.channelId===job.account&&v.status?.privacyStatus==='private'&&!v.status.publishAt&&job.visibility==='private','Privé-upload niet bevestigd.');
    controller.signal.throwIfAborted();
    future(job.at);
    const current=clip(job.clip);
    ensure(current.revision===job.revision&&current.export.file===job.file,'Export gewijzigd');
    requirePublicationQuality(current,get,info);
    checkDraft();
    const s={...metadata(d).status,privacyStatus:'private',publishAt:new Date(job.at).toISOString(),license:v.status.license,embeddable:v.status.embeddable,publicStatsViewable:v.status.publicStatsViewable};
    await call(yt+'videos?part=status',{...post(token,{id:job.remote,status:s}),method:'PUT',signal:AbortSignal.any([controller.signal,AbortSignal.timeout(30000)])});
   }
   try{await status(job,token,call)}catch{job.status+=' · status nog onbekend'}
  }catch(e){
   job.retryable=!started||!!e.rejected&&!job.remote;
   job.status=(controller.signal.aborted?(job.retryable?'Geannuleerd':'Stop gevraagd'):e.safe||'Verbinding of accountcontrole mislukt')+(job.retryable?' · niet verzonden':' · controleer de dienst, mogelijk ontvangen');
  }finally{active.delete(job.id);job.running=false;persist()}
 }
 const planner=createPlanner({checkTikTok,DATA,all,get,save,file,account,call,metadata,run,status,active});
 let polls=0, polling=false;
 if(port){
  setInterval(async()=>{
   if(!canPoll())return;
   const localOnly=polling;
   if(!localOnly)polling=true;
   polls++;
   try{await planner.tick(localOnly)}catch{console.warn('Plannercontrole mislukt. Controleer de lokale opslag.')}
   finally{polls--;if(!localOnly)polling=false}
  },5000).unref();
 }
 app.post('/api/publishing/:action',async(req,res)=>{
  res.set('Cache-Control','no-store');
  if(!local(req)||req.get('origin')!=='http://'+req.get('host')||!req.is('application/json'))return res.sendStatus(403);
  try{
   const {id,p,d,key,ticket,jobId}=req.body,a=req.params.action;
   const info=async()=>Object.fromEntries(await Promise.all(platforms.map(async x=>[x,await account.info(x).catch(()=>({required:scopes[x],redirect:'http://127.0.0.1:3212/oauth/'+x,status:'Windows-kluis niet beschikbaar'}))])));
   if(a.startsWith('plan'))return res.json(await planner.action(a,req.body));
   if(a==='accounts')return res.json(await info());
   if(['start','disconnect','check'].includes(a)){
    ensure(platforms.includes(p));
    if(a==='start')return res.json({url:await account.start(p,req.body.planning===true)});
    if(a==='disconnect'){
     for(const [k,v] of tickets)if(v.targets.some(x=>x.platform===p))tickets.delete(k);
     for(const [k,v] of active)if(get(k,'submission').platform===p)v.abort();
     planner.disconnect(p);await account.disconnect(p);
    }else await account.check(p);
    return res.json(await info());
   }
   if(a==='history')return res.json(history(id));
   if(a==='cancel'||a==='status'){
    const j=get(jobId,'submission');ensure(j&&j.clip===id&&!j.planned);
    if(a==='cancel')active.get(j.id)?.abort();
    else{
     ensure(j.remote&&!active.has(j.id));
     await status(j,(await account.check(j.platform,j.account)).token,call);
     j.running=false;save('submission',j);
    }
    return res.json(history(id));
   }
   if(a==='preview'){
    const {c,key,info:media}=await file(id);
    const profiles=await info();
    if(req.body.readOnly!==true&&!get('frame-'+key,'frameSuggestion')&&media.duration>0&&media.duration<=600&&probe===require('./media').probe){
     const time=await frameSuggestion(path.join(DATA,'exports',c.export.file),media.duration,require('./media').run).catch(()=>null);
     if(time)save('frameSuggestion',{id:'frame-'+key,time});
    }
    c.frameTime=get('frame-'+key,'frameSuggestion')?.time;
    const plans=Object.fromEntries(platforms.map(p=>[p,planner.suggestions(c,p,profiles[p].profile,Number(req.body.variant)||0,req.body.language)]));
    return res.json({key,revision:c.revision,title:c.title,media,publicationIssue:publicationIssue(c,get,media),
     draft:get('publication-'+id,'publicationDraft')?.d,accounts:profiles,history:history(id),plans});
   }
   if(a==='draft'||a==='prepare'){
    clip(id);
    ensure(d&&JSON.stringify(d).length<24000);
    save('publicationDraft',{id:'publication-'+id,d});
    if(a==='draft')return res.json({});
    const f=await file(id);
    ensure(f.key===key,'Export gewijzigd, open opnieuw.');
    requirePublicationQuality(f.c,get,f.info);
    const targets=[];
    for(const platform of platforms)if(d[platform]){
     ensure(typeof d[platform]==='string','Kies een account.');
     if(platform==='youtube')metadata(d);
     else{
      const {width,height,duration,fps,format}=f.info;
      ensure(format==='video/mp4'&&[width,height].every(n=>n>=360&&n<=4096)&&duration>0&&duration<=600&&fps>=23&&fps<=60&&f.bytes.length<=4_000_000_000,
       'TikTok-inbox vereist een MP4 van maximaal 10 minuten en 4 GB, 360–4096 pixels per zijde en 23–60 beelden per seconde.');
     }
     if(platform==='tiktok')checkTikTok(f.c,f.hash,d);
     const {profile}=await account.check(platform,d[platform]);
     ensure(profile.id===d[platform],'Account gewijzigd');
     targets.push({platform,account:profile.id,name:profile.name,handle:profile.handle});
    }
    ensure(targets.length,'Kies een gekoppeld account.');
    for(const [k,v] of tickets)if(v.until<Date.now()||v.id===id)tickets.delete(k);
    const code=random();
    tickets.set(code,{id,key,d,targets,until:Date.now()+120000});
    return res.json({ticket:code,targets,d,revision:f.c.revision,hash:f.hash});
   }
   ensure(a==='confirm'&&req.body.confirm===true);
   const v=tickets.get(ticket);tickets.delete(ticket);
   ensure(v&&v.id===id&&v.until>Date.now()&&JSON.stringify(v.d)===JSON.stringify(d),'Bevestiging ongeldig of verlopen.');
   const f=await file(id);
   ensure(v.until>Date.now()&&f.key===v.key&&JSON.stringify(get('publication-'+id,'publicationDraft')?.d)===JSON.stringify(d),'Export of concept gewijzigd of bevestiging verlopen.');
   requirePublicationQuality(f.c,get,f.info);
   if(v.targets.some(x=>x.platform==='tiktok'))checkTikTok(f.c,f.hash,d);
   const previous=all('submission');
   for(const x of v.targets)ensure(!previous.some(j=>j.hash===f.hash&&j.platform===x.platform&&j.account===x.account&&!j.retryable),'Al aangeboden aan '+x.platform+'. Controleer de geschiedenis.');
   if(v.targets.some(x=>x.platform==='tiktok'))require('./tiktok-cadence').guard(DATA,previous);
   for(const x of v.targets){
    const j={...x,id:crypto.randomUUID(),clip:id,file:f.c.export.file,revision:f.c.revision,hash:f.hash,settings:d,created:new Date().toISOString(),running:true,status:'Bezig met uploaden',percent:0};
    save('submission',j);
    const controller=new AbortController();active.set(j.id,controller);
    void run(j,f.bytes,d,controller,f.info);
   }
   res.json(history(id));
  }catch(e){res.status(400).json({error:e.safe||'Controle mislukt. Controleer Accounts, de MP4 en je verbinding.'})}
 });
 return {busy:()=>active.size>0||polls>0||Boolean(account.connecting?.())};
}
module.exports={register,metadata,transfer,status};
