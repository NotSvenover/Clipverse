'use strict';
const fs=require('node:fs');
const fsp=fs.promises;
const path=require('node:path');
const crypto=require('node:crypto');
const {locate}=require('./creative-process');
const {build}=require('./creative-build');
const {ZipArchive}=require('archiver');
const allowed=['montage.mp4','opening.mp4','bron.mp4','vergelijk.html','film.html','.openfilm/markers.json','marks.json','edl.json','LEES-MIJ.txt'];
const visible=new Set(['montage.mp4','opening.mp4','bron.mp4']);
const changed='Je montage is gewijzigd. Start de controle opnieuw.';
const isId=id=>typeof id==='string'&&/^[\w-]{1,100}$/.test(id);
const validDir=/^(?:work-[A-Za-z0-9]{6}|check-[a-f0-9]{64})$/;
const format=2;
function stat(file){
 try{
  const s=fs.lstatSync(file);
  if(s.isFile()&&s.size>0)return [s.size,s.mtimeMs,s.ino];
 }catch{}
 return null;
}
function identity(data,clip,source){
 if(!clip||clip.trashedAt||!isId(clip.id)||!Number.isSafeInteger(clip.revision)||!source||source.id!==clip.sourceId||source.trashedAt)return;
 const raw=stat(source.file);
 if(!raw)return;
 for(const type of ['export','preview']){
  const item=clip[type],name=(type==='preview'?'preview-':'')+'clip-'+clip.id+'-'+clip.revision+'.mp4';
  if(item?.revision!==clip.revision||item.file!==name)continue;
  const file=path.join(data,'exports',name),render=stat(file);
  if(!render)continue;
  const signature=[format,clip.id,clip.revision,source.id,raw,name,render,item.delivery?.token??''];
  return {file,type,key:crypto.createHash('sha256').update(JSON.stringify(signature)).digest('hex')};
 }
}
function checkedFiles(dir,files){
 if(!Array.isArray(files)||files.length<6||files.length>allowed.length||new Set(files).size!==files.length)return false;
 try{
  if(!fs.lstatSync(dir).isDirectory()||!fs.lstatSync(path.join(dir,'.openfilm')).isDirectory())return false;
  return files.every(f=>allowed.includes(f)&&!!stat(path.join(dir,f)));
 }catch{return false;}
}
function register(app,env){
 const {get,DATA,newJob,schedule,event,exportClip,disk,controllers}=env;
 const tools=env.discover??locate;
 const generate=env.generate??build;
 const root=path.resolve(DATA,'tmp','montagechecks');
 const dirFor=key=>path.join(root,'check-'+key);
 const read=dir=>{
  try{
   if(!fs.lstatSync(dir).isDirectory())return;
   const file=path.join(dir,'result.json');
   if(stat(file)?.[0]<=1024*1024)return JSON.parse(fs.readFileSync(file,'utf8'));
  }catch{}
 };
 const state=id=>{
  const clip=isId(id)&&get(id,'clip');
  if(!clip||clip.trashedAt||id!==clip.id)return {};
  const source=get(clip.sourceId,'source');
  return {clip,source,asset:identity(DATA,clip,source)};
 };
 function cached({asset,clip}){
  if(!asset)return;
  const dir=dirFor(asset.key),result=read(dir);
  if(result?.key!==asset.key||result.id!==clip.id||result.revision!==clip.revision||!checkedFiles(dir,result.files))return;
  return result;
 }
 const status=(res,job)=>{
  const {clip,asset}=state(job.clipIds[0]);
  return res.status(202).json({jobId:job.id,stage:job.stage,status:job.status,progress:job.progress??0,
   renderKey:clip?.revision===job.reviewRevision?asset?.key:undefined});
 };
 const base='/api/clips/:id/montagecheck';
 const stageNames=new Set();
 const remove=async dir=>{
  if(path.dirname(dir)!==root||!validDir.test(path.basename(dir)))throw Error('Ongeldige controlemap.');
  if(!(await fsp.lstat(root)).isDirectory())throw Error('Ongeldige cachemap.');
  await fsp.rm(dir,{recursive:true,force:true,maxRetries:2,retryDelay:120});
 };
 // These are expendable review proxies only, never the canonical render, revision history or source.
 async function sweep({purge,starting=false,keep}={}){
  if(!fs.existsSync(root)||!(await fsp.lstat(root)).isDirectory())return;
  const recent=[];
  for(const entry of await fsp.readdir(root,{withFileTypes:true})){
   if(!entry.isDirectory()||!validDir.test(entry.name))continue;
   const dir=path.join(root,entry.name);
   if(stageNames.has(dir))continue;
   if(entry.name.startsWith('work-')){
    if(starting)await remove(dir);
    continue;
   }
   const result=read(dir);
   if(purge){if(result&&purge.includes(result.id))await remove(dir);continue;}
   if(result?.key===keep)continue;
   if(!result||!isId(result.id)||result.key!==state(result.id).asset?.key||
       !Number.isFinite(result.at)||Date.now()-result.at>24*3600000)await remove(dir);
   else recent.push({dir,at:result.at});
  }
  for(const item of recent.sort((a,b)=>b.at-a.at).slice(keep?7:8))await remove(item.dir);
 }
 function start(job){
  const [id]=job.clipIds;
  schedule(job,async signal=>{
   const live=()=>{
    signal.throwIfAborted();
    const snapshot=state(id);
    if(!snapshot.clip||snapshot.clip.revision!==job.reviewRevision||snapshot.source?.id!==job.sourceId||
      !stat(snapshot.source?.file))throw Error(changed);
    return snapshot;
   };
   const check=()=>{signal.throwIfAborted();disk.check();};
   const progress=(stage,pct)=>{check();event(job,stage,stage,pct);};
   job.status='running';job.started=new Date().toISOString();
   const done=()=>{job.status='done';event(job,'Montage gecontroleerd','Open de controle in de editor. Er is niets weggeknipt.',100);};
   let {clip,asset,source}=live();
   if(cached({clip,asset})){done();return;}
   const setup=tools();
   if(!setup)throw Error('De lokale montagetools zijn niet beschikbaar. Controleer de installatie.');
   disk.check(256*1024*1024);
   if(!asset){
    progress('Voorbeeld maken',5);
    const ok=await exportClip(clip,source,signal,true);
    ({clip,source,asset}=live());
    if(!ok||!asset)throw Error('Er is geen actuele controleversie beschikbaar.');
   }
   await fsp.mkdir(root,{recursive:true});
   if(!(await fsp.lstat(root)).isDirectory())throw Error('Ongeldige cachemap.');
   const stage=await fsp.mkdtemp(path.join(root,'work-'));
   stageNames.add(stage);
   try{
    const assertCurrent=()=>{
     check();
     if(live().asset?.key!==asset.key)throw Error(changed);
    };
    const result=await generate({tools:setup,stage,source,clip,renderFile:asset.file,signal,check:assertCurrent,progress});
    assertCurrent();
    if(!checkedFiles(stage,result.files))throw Error('De controle is onvolledig. Start opnieuw.');
    const data={...result,at:Date.now(),id,revision:job.reviewRevision,key:asset.key,render:asset.type};
    await fsp.writeFile(path.join(stage,'result.json'),JSON.stringify(data));
    const dest=dirFor(asset.key);
    if(fs.existsSync(dest))await remove(dest);
    assertCurrent();
    await fsp.rename(stage,dest);
    try{assertCurrent();}catch(e){await remove(dest);throw e;}
    done();
    await sweep({keep:asset.key}).catch(()=>{});
   }finally{
    stageNames.delete(stage);
    if(fs.existsSync(stage))await remove(stage).catch(()=>{});
   }
  });
 }
 app.post(base,(req,res)=>{
  const snap=state(req.params.id),{clip,source}=snap;
  if(!clip)return res.status(404).json({error:'Clip niet gevonden.'});
  if(clip.revision!==req.body?.revision)return res.status(409).json({error:changed});
  if(!source?.media||source.trashedAt||!stat(source.file))return res.status(409).json({error:'Koppel de oorspronkelijke video opnieuw.'});
  const done=cached(snap);
  if(done)return res.json(done);
  for(const id of controllers.keys()){
   const job=get(id,'job');
   if(!job?.clipIds?.includes(clip.id)||!['queued','running'].includes(job.status))continue;
   if(job.type==='montage'&&job.reviewRevision===clip.revision)return status(res,job);
   if(['preview','export','montage'].includes(job.type))return res.status(409).json({error:'Er loopt al een controle of export voor deze clip.'});
  }
  if(!tools())return res.status(503).json({error:'De lokale montagetools ontbreken of hebben een andere versie. De gewone rendercontrole blijft beschikbaar.'});
  const job=newJob({type:'montage',sourceId:clip.sourceId,stage:'Montage controleren',clipIds:[clip.id],reviewRevision:clip.revision});
  start(job);status(res,job);
 });
 app.get(base,(req,res)=>{
  res.set('Cache-Control','no-store');
  const snapshot=state(req.params.id);
  if(!snapshot.clip)return res.status(404).json({error:'Clip niet gevonden.'});
  if(String(snapshot.clip.revision)!==req.query.revision)return res.status(409).json({error:changed});
  const job=isId(req.query.job)&&get(req.query.job,'job');
  if(!job||job.type!=='montage'||job.clipIds[0]!==snapshot.clip.id||job.reviewRevision!==snapshot.clip.revision)return res.status(404).json({error:'Controle niet gevonden.'});
  if(['queued','running'].includes(job.status))return status(res,job);
  if(job.status==='cancelled')return res.json({status:'cancelled'});
  if(job.status==='failed')return res.json({status:'failed',error:job.error});
  const result=cached(snapshot);
  return result?res.json(result):res.status(409).json({error:'De controle is verlopen. Start opnieuw.'});
 });
 app.get(base+'/:key/:file',(req,res)=>{
  const {key,file}=req.params,snapshot=state(req.params.id);
  if(!key||snapshot.asset?.key!==key)return res.status(404).end();
  res.set('Cache-Control','private, no-store');
  if(file==='render.mp4')return res.sendFile(snapshot.asset.file);
  const result=cached(snapshot);
  if(!result)return res.status(404).end();
  const dir=dirFor(key);
  if(file==='project.zip'){
   const zip=new ZipArchive({zlib:{level:0}});
   res.attachment('Clipverse-montage-v'+snapshot.clip.revision+'.zip');
   res.on('close',()=>zip.abort());
   const fail=err=>res.destroy(err);
   zip.on('error',fail);zip.on('warning',fail);zip.pipe(res);
   for(const name of result.files)zip.file(path.join(dir,name),{name});
   void zip.finalize().catch(fail);return;
  }
  if(!visible.has(file)||!result.files.includes(file))return res.status(404).end();
  res.sendFile(path.join(dir,file));
 });
 return {start,sweep};
}
module.exports={register,identity,checkedFiles};
