'use strict';
const path=require('node:path');
const {existsSync}=require('node:fs');
const {randomUUID}=require('node:crypto');
const {spawn}=require('node:child_process');
const files=require('./desktop-library');
const playback=require('./verified-playback');

const duplicateWarning='Kopiëren naar de gekozen map is mislukt. De MP4 staat in Mijn clips.';
const conflict='Deze clip is veranderd. Open de bestandslocatie opnieuw.';
function requireValue(value,message,status=400){
 if(!value)throw Object.assign(Error(message),{publicStatus:status});
}
function clipFor(env,id){
 const clip=env.get(id,'clip');
 requireValue(clip&&!clip.trashedAt&&/^[\w-]+$/.test(id)&&id===clip.id,'Clip niet gevonden.',404);
 return clip;
}
function current(env,clip){
 const latest=clipFor(env,clip.id);
 requireValue(latest.revision===clip.revision&&latest.export?.file===clip.export?.file&&latest.export?.artifact===clip.export?.artifact&&
  latest.export?.delivery?.token===clip.export?.delivery?.token,conflict,409);
 return latest;
}
function internalFile(env,clip){
 const file=clip.export?.file;
 requireValue(clip.export?.revision===clip.revision&&Number.isSafeInteger(clip.revision)&&
  file==='clip-'+clip.id+'-'+clip.revision+'.mp4','Exporteer eerst de huidige versie.',409);
 return path.join(env.DATA,'exports',file);
}
function options(env,clip){
 const item=env.get('delivery-options:'+clip.id,'delivery-options');
 return {mode:item?.mode||(env.desktopRoot?'desktop':'library'),folder:item?.folder||'',name:item?.name||''};
}
function location(file){
 const dir=path.dirname(file);
 const parts=dir.split(path.sep);
 const desktop=parts.findLastIndex(p=>/^(desktop|bureaublad)$/i.test(p));
 // Only the guarded status endpoint returns a full path. The shared clip
 // state gets a short breadcrumb even for files moved away from the desktop.
 return (desktop<0?parts.slice(-2):['Bureaublad',...parts.slice(desktop+1)]).join(' › ');
}
function plan(env,clip){
 const choice=options(env,clip);
 const desktop=!!env.desktopRoot;
 const folder=desktop&&location(files.destination(env.desktopRoot,clip,env.get(clip.sourceId,'source'),new Date(),choice));
 return {id:clip.id,revision:clip.revision,title:clip.title||clip.hook||'Mijn clip',choice,desktop,
  planned:choice.mode==='library'?'Clipverse › Mijn clips':folder||'Gekozen map niet beschikbaar',
  defaultName:files.filename(clip),name:files.filename(clip,choice.name)};
}
function preferences(env,clip,input){
 const {mode,folder='',name=''}=input;
 requireValue(mode==='library'||(mode==='desktop'&&env.desktopRoot),'Kies een beschikbare map.');
 for(const value of [folder,name]){
  requireValue(typeof value==='string'&&value===files.label(value,'')&&value.length<=72,
   'Gebruik een gewone naam van maximaal 72 tekens, zonder pad of speciale tekens.');
 }
 env.save('delivery-options',{id:'delivery-options:'+clip.id,mode,folder,name});
}
const receiptId=clip=>'delivery-file:'+clip.id+':'+clip.revision;
function receipt(env,clip){
 const info=clip.export?.delivery;
 if(info?.clipId!==clip.id)return null; // A duplicated clip gets its own library file.
 const record=env.get(receiptId(clip),'delivery-file');
 requireValue(info.token&&record?.token===info.token&&record?.file===clip.export.file&&record.artifact===clip.export.artifact&&
  Number.isSafeInteger(record.size)&&record.size>0&&/^[a-f0-9]{64}$/.test(record.sha256),
  'Exportgegevens ontbreken. Exporteer deze clip opnieuw.',409);
 return record;
}
function remember(env,clip,verified,target,failed=false){
 // Merge only after all async file work so a rating, edit or trash action cannot
 // be rolled back by the completion of a slow desktop copy.
 const latest=current(env,clip);
 const token=randomUUID();
 const record={id:receiptId(clip),file:clip.export.file,artifact:clip.export.artifact,token,target,sha256:verified.sha256,size:verified.size};
 const delivery={token,clipId:clip.id,location:target?location(target):'Clipverse › Mijn clips',
  filename:target?path.basename(target):files.filename(clip,options(env,clip).name),
  desktop:failed?'failed':target?'verified':'off'};
 const warnings=(latest.export.warnings||[]).filter(s=>s!==duplicateWarning);
 if(failed)warnings.push(duplicateWarning);
 latest.export={...latest.export,delivery,warnings};
 env.save('delivery-file',record);
 env.save('clip',latest);
 return latest;
}
async function complete(env,clip,source){
 const verified=await files.inspect(internalFile(env,clip));
 requireValue(verified.mp4,'De export is geen herkenbare MP4.',409);
 current(env,clip);
 const choice=options(env,clip);
 let target,failed=false;
 if(choice.mode==='desktop'){
  try{
   target=await files.archive(env.desktopRoot,path.join(env.DATA,'exports'),clip,source,choice,verified);
   if(!target)failed=true;
  }catch{failed=true}
 }
 return remember(env,clip,verified,target,failed);
}
async function check(file,expected){
 if(!file)return {state:'off'};
 try{
  const verified=await files.inspect(file,expected);
  if(!verified.mp4)return {state:'changed'};
  return {state:'verified',file,verified};
 }catch(error){
  return {state:error.code==='ENOENT'?'missing':error.code==='EUNVERIFIED'?'changed':'unavailable'};
 }
}
async function health(env,clip,operation='status'){
 const file=internalFile(env,clip);
 const record=receipt(env,clip);
 // Hash only the requested copy on repeat actions. A visible status always
 // checks both, and an older clip still needs its internal file as proof.
 const onlyExternal=(record?.target&&operation==='reveal')||(record&&operation==='relink');
 const internal=onlyExternal?{state:'unchecked'}:await check(file,record);
 const expected=record||internal.verified;
 // Historical records have no receipt. Only the exact clip/revision in the
 // managed library may authenticate a historical archive or replacement.
 let target=record?.target;
 if(!record&&internal.verified&&env.desktopRoot){
  target=files.destination(env.desktopRoot,clip,env.get(clip.sourceId,'source'),internal.verified.mtime);
 }
 const needsExternal=['status','restore','reveal'].includes(operation)||operation==='download'&&!internal.file;
 const external=needsExternal?await check(target,expected):{state:'unchecked'};
 if(!target&&record&&clip.export.delivery?.desktop==='failed')external.state='failed';
 current(env,clip);
 return {internal,external,expected,target};
}
async function status(env,clip){
 const summary=plan(env,clip);
 if(!clip.export||clip.export.revision!==clip.revision){
  return {...summary,state:clip.export?'stale':'draft'};
 }
 const {internal,external,expected,target}=await health(env,clip);
 const file=external.file||internal.file;
 const output={...summary,artifact:clip.export.artifact??'',state:file?'ready':'missing',internal:internal.state,external:external.state,
  canRelink:!!expected,canReveal:!!env.allowReveal&&(!!env.reveal||process.platform==='win32'),
  receipt:clip.export.delivery?.clipId===clip.id?clip.export.delivery.token:undefined,filename:file&&path.basename(file),
  path:file,location:external.file?location(file):internal.file?'Clipverse › Mijn clips':null,
  expectedLocation:target&&location(target),size:expected?.size};
 return output;
}

function local(req,write=true){
 const port=req.socket.localPort,host=req.get('host'),origin=req.get('origin'),site=req.get('sec-fetch-site');
 if(!['127.0.0.1','::ffff:127.0.0.1','::1'].includes(req.socket.remoteAddress)||
    !['127.0.0.1:'+port,'localhost:'+port,'[::1]:'+port].includes(host)||
    Object.keys(req.headers).some(key=>key==='forwarded'||key.startsWith('x-forwarded-'))||
    (site&&site!=='same-origin'))return false;
 if(write)return origin==='http://'+host&&req.is('application/json');
 return origin?origin==='http://'+host:site==='same-origin';
}
function explorer(file){
 requireValue(process.platform==='win32'&&files.localPath(file),'Verkenner is niet beschikbaar. Kopieer het pad of download de MP4.',409);
 return new Promise((resolve,reject)=>{
  const exe=path.join(process.env.SystemRoot||'C:\\Windows','explorer.exe');
  // Explorer parses commas as switches. localPath forbids quotes and control
  // characters, so the exact absolute file is always a single quoted operand.
  const child=spawn(exe,['/select,"'+file+'"'],{shell:false,windowsVerbatimArguments:true,stdio:'ignore',windowsHide:true});
  child.once('error',reject);
  child.once('spawn',()=>{child.unref();resolve()});
 });
}
// A rerender can keep the edit revision. An empty artifact pins an older
// export that predates artifact IDs. Omission keeps legacy callers working.
function checkOutput(clip,input){
 if(input.artifact!==undefined)requireValue(typeof input.artifact==='string'&&input.artifact===(clip.export?.artifact??'')&&
  input.revision===clip.revision&&clip.export?.revision===clip.revision,conflict,409);
 if(input.receipt!==undefined)requireValue(input.receipt===clip.export?.delivery?.token,conflict,409);
}
async function action(env,clip,kind,input){
 checkOutput(clip,input);
 if(kind==='plan')return plan(env,clip);
 if(kind==='status')return status(env,clip);
 requireValue(input.revision===clip.revision,conflict,409);
 if(kind==='settings'){
  preferences(env,clip,input);
  return plan(env,clip);
 }
 requireValue(['copy','restore','relink','reveal'].includes(kind),'Onbekende bestandsactie.',404);
 const {internal,external,expected,target}=await health(env,clip,kind==='reveal'&&input.library?'library':kind);
 if(kind==='reveal'){
  requireValue(env.allowReveal,'Verkenner is niet beschikbaar. Kopieer het pad of download de MP4.',409);
  requireValue(Object.keys(input).every(k=>k==='revision'||k==='receipt'||k==='artifact'||k==='library')&&
   (input.library===undefined||typeof input.library==='boolean'),'Kies een opgeslagen export.');
  const file=input.library?internal.file:target?external.file:internal.file;
  requireValue(file,'Dit bestand is niet teruggevonden. Kies Bestand zoeken.',409);
  await (env.reveal||explorer)(file);
  return {requested:true};
 }
 if(kind==='restore'){
  requireValue(internal.state==='missing'&&external.file,'Herstel kan alleen als de interne MP4 ontbreekt.',409);
  env.checkSpace?.(expected.size);
  await files.copyVerified(external.file,internalFile(env,clip),expected,{rename:false});
  current(env,clip);
 }else if(kind==='relink'){
  requireValue(expected,'Geen controlebestand gevonden. Exporteer opnieuw vanuit de editor.',409);
  const candidate=input.path;
  requireValue(files.localPath(candidate)&&/\.mp4$/i.test(candidate)&&candidate.length<=1024&&
   path.relative(internalFile(env,clip),candidate)!=='','Plak het volledige lokale pad van de verplaatste MP4.');
  const selected=await check(candidate,expected);
  requireValue(selected.file,'Deze MP4 is niet gevonden of komt niet overeen met de export.',409);
  clip=remember(env,clip,selected.verified,selected.file);
 }else{
  const choice=options(env,clip);
  requireValue(internal.file&&choice.mode==='desktop'&&env.desktopRoot,'Kies een map en controleer de interne MP4.',409);
  const output=await files.archive(env.desktopRoot,path.join(env.DATA,'exports'),clip,env.get(clip.sourceId,'source'),choice,internal.verified);
  requireValue(output,'De extra kopie is niet gemaakt.',409);
  clip=remember(env,clip,internal.verified,output);
 }
 return status(env,clip);
}
function historical(env,id,jobId){
 const owner=clipFor(env,id);
 const job=env.get(jobId,'job'),revision=job?.output?.revision;
 if(!job||job.id!==jobId||job.type!=='export'||job.status!=='done'||job.clipIds?.length!==1||
    job.clipIds[0]!==owner.id||!Number.isSafeInteger(revision)||revision<1||revision>=owner.revision||
    typeof job.output.artifact!=='string'||!job.output.artifact)return;
 const item=env.get(receiptId({id,revision}),'delivery-file');
 if(!item||item.artifact!==job.output.artifact||item.file!=='clip-'+id+'-'+revision+'.mp4')return;
 const internal=playback.receipt(path.join(env.DATA,'exports'),{...item,relative:item.file});
 // A verified, previously linked copy can outlive the internal MP4. Never
 // substitute a same-named file or hide a changed file still in the library.
 if(!internal||!files.localPath(item.target)||existsSync(internal.full))return internal;
 return playback.receipt(path.dirname(item.target),{...item,relative:path.basename(item.target)});
}
function register(app,env){
 const play=playback.player();
 function route(handler,write){
  return async(req,res)=>{
   res.set({'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
   try{
    requireValue(local(req,write),'Deze actie kan alleen vanuit de lokale Clipverse-app.',403);
    const clip=clipFor(env,req.params.id);
    await handler(req,res,clip);
   }catch(error){
    if(res.headersSent)return;
    const message=error.publicStatus?error.message:'Bestandsactie mislukt. Controleer de map, de vrije ruimte en je toegangsrechten.';
    res.status(error.publicStatus||409).json({error:message});
   }
  };
 }
 app.post('/api/delivery/:id/:action',route(async(req,res,clip)=>{
  const result=await action(env,clip,req.params.action,req.body||{});
  res.json(result);
 },true));
 app.get('/api/delivery/:id/history/:job',route((req,res,clip)=>
  play(req,res,()=>historical(env,clip.id,req.params.job)),false));
 app.get('/api/delivery/:id/download',route(async(req,res,clip)=>{
  requireValue(req.query.revision===String(clip.revision),conflict,409);
  checkOutput(clip,{revision:clip.revision,artifact:req.query.artifact,receipt:req.query.receipt});
  const {internal,external}=await health(env,clip,'download');
  const file=internal.file||external.file;
  requireValue(file,'Geen gecontroleerde MP4 gevonden.',409);
  res.on('finish',()=>{if(req.method==='GET'&&res.statusCode===200)env.recordDownload?.([clip.id])});
  res.download(file,files.filename(clip,options(env,clip).name));
 },false));
}
module.exports={register,complete};
