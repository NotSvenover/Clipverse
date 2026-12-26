'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const {Readable}=require('node:stream');
const {createHash}=require('node:crypto');
const {ZipArchive}=require('archiver');

const invalid='Kies 1 tot 250 verschillende MP4’s.';
function check(value){
 if(!value)throw Object.assign(Error(invalid),{status:400});
}
function selection(req){
 // Old clients send just the IDs. New clients pin the edit and the particular
 // render, since an export can be replaced without editing the project.
 const legacy=req.method==='GET';
 let items=legacy?String(req.query.ids||'').split(',').map(id=>({id})):req.body?.items;
 if(typeof items==='string'){
  try{items=JSON.parse(items)}catch{check(false)}
 }
 check(Array.isArray(items)&&items.length&&items.length<=250);
 const unique=new Map();
 for(const item of items){
  check(typeof item?.id==='string'&&/^[a-f0-9-]{36}$/.test(item.id));
  if(!legacy){
   check(Number.isSafeInteger(item.revision)&&item.revision>0&&!unique.has(item.id));
   check(item.artifact===null||typeof item.artifact==='string'&&item.artifact.length>0&&item.artifact.length<=256);
  }
  unique.set(item.id,item);
 }
 return {legacy,items:[...unique.values()]};
}

function conflict(clip){
 const title=clip?.title?'“'+String(clip.title).slice(0,100)+'”':'Een gekozen clip';
 return Error('ZIP niet gedownload. '+title+' is gewijzigd of ontbreekt. Controleer je selectie en probeer opnieuw.');
}
function resolve(env,item,legacy){
 const clip=env.get(item.id,'clip'),out=clip?.export;
 if(!clip||clip.trashedAt||!out||out.revision!==clip.revision||
    !legacy&&(clip.revision!==item.revision||(out.artifact??null)!==item.artifact)||
    typeof out.file!=='string'||!/^[-\w. ]+\.mp4$/i.test(out.file))throw conflict(clip);
 const receipt=out.delivery?.clipId===clip.id?env.get('delivery-file:'+clip.id+':'+clip.revision,'delivery-file'):null;
 if(out.delivery?.clipId===clip.id&&(!receipt||receipt.token!==out.delivery.token||receipt.file!==out.file||
    receipt.artifact!==out.artifact||!Number.isSafeInteger(receipt.size)||!/^[a-f0-9]{64}$/.test(receipt.sha256)))throw conflict(clip);
 return {title:clip.title,receipt,file:out.file,artifact:out.artifact??null,id:clip.id,revision:clip.revision};
}

// Keep each checked descriptor open until its entry is written. A later
// rename must never swap in another MP4 between validation and streaming.
async function openFile(env,row){
 const file=path.join(env.DATA,'exports',row.file);
 try{
  const stat=await fs.lstat(file,{bigint:true});
  if(!stat.isFile()||stat.size<=0n||row.receipt&&BigInt(row.receipt.size)!==stat.size)throw conflict(row);
  row.handle=await fs.open(file,'r');
  row.stat=await row.handle.stat({bigint:true});
  if(row.stat.dev!==stat.dev||row.stat.ino!==stat.ino||row.stat.size!==stat.size)throw conflict(row);
 }catch{throw conflict(row)}
}
async function* bytes(row){
 const digest=row.receipt&&createHash('sha256');
 let count=0;
 for await(const chunk of row.handle.createReadStream({autoClose:false})){
  count+=chunk.length;
  digest?.update(chunk);
  yield chunk;
 }
 const after=await row.handle.stat({bigint:true});
 if(BigInt(count)!==row.stat.size||after.mtimeNs!==row.stat.mtimeNs||
    digest&&digest.digest('hex')!==row.receipt.sha256)throw conflict(row);
}

function register(app,env){
 const send=async(req,res)=>{
  const opened=[];
  let zip,input,stopped=false;
  const stop=()=>{
   if(stopped)return;
   stopped=true;
   input?.destroy();
   zip?.abort();
   for(const row of opened)void row.handle?.close().catch(()=>{});
  };
  const fail=()=>{
   stop();
   if(!res.destroyed)res.destroy();
  };
  res.set('Cache-Control','private, no-store');
  try{
   const {legacy,items}=selection(req);
   const rows=items.map(item=>resolve(env,item,legacy));
   const names=new Set();
   for(const row of rows){
    if(res.destroyed)return stop();
    if(names.has(row.file.toLowerCase()))throw conflict(row);
    names.add(row.file.toLowerCase());
    opened.push(row);
    await openFile(env,row);
   }
   if(res.destroyed)return stop();
   // Recheck the entire set after the asynchronous file opens, before headers.
   for(const row of rows){
    const now=resolve(env,row,false);
    if(now.file!==row.file||now.receipt?.token!==row.receipt?.token)throw conflict(row);
   }
   zip=new ZipArchive({store:true});
   res.attachment('clipverse-clips.zip');
   res.once('close',stop);
   res.once('finish',()=>{if(!stopped)env.recordDownload(rows.map(row=>row.id))});
   zip.on('error',fail).on('warning',fail);
   zip.pipe(res);
   let index=0;
   const next=()=>{
    if(stopped)return;
    const row=rows[index++];
    if(!row){void zip.finalize().catch(fail);return;}
    input=Readable.from(bytes(row),{objectMode:false});
    input.on('error',fail);
    zip.append(input,{name:row.file});
   };
   zip.on('entry',next);
   next();
  }catch(problem){
   stop();
   if(res.destroyed)return;
   if(res.headersSent)return res.destroy();
   res.removeHeader('Content-Disposition');
   res.status(problem.status===400?400:409).json({error:problem.status===400?invalid:
    problem.message?.startsWith('ZIP niet gedownload.')?problem.message:'ZIP niet gedownload. Controleer je selectie en probeer opnieuw.'});
  }
 };
 app.get('/api/downloads',send);
 app.post('/api/downloads',require('express').urlencoded({extended:false,limit:'128kb',parameterLimit:1}),send);
}
module.exports={register};
