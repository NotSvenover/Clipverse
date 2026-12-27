'use strict';
// Optional Windows CPU decoder. Only the exact reviewed static executable
// may be used. No discovery, installer, PATH lookup or request-supplied pin.
const fs=require('node:fs');
const path=require('node:path');
const {createHash}=require('node:crypto');
// Provenance, Authenticode and licence details in docs/local-av1.md.
const build={
 bytes:81734496,
 sha256:'44de507a99559d2b0015682fa6281b4a8412dd43ac5670ebd9b3d9c351e0d978'
};
const local=file=>typeof file==='string'&&/^[a-z]:[\\/]/i.test(file)&&!file.slice(2).includes(':');
const storageError=error=>['CLIPVERSE_STORAGE','ENOSPC','EDQUOT'].includes(error?.code)||
 /no space left on device|disk (?:is )?full|disk quota exceeded/i.test(error?.message);
function configured(env=process.env,platform=process.platform,arch=process.arch){
 if(platform!=='win32'||arch!=='x64'||env.CLIPVERSE_AV1==='0')return;
 // An explicit choice takes precedence even if unavailable or invalid.
 const file=env.CLIPVERSE_AV1_FFMPEG??(local(env.LOCALAPPDATA)&&
  path.win32.join(env.LOCALAPPDATA,'Medal','recorder-2651.4580.1','ffmpeg7.exe'));
 if(local(file)&&/\.exe$/i.test(file))return path.win32.normalize(file);
}
async function verified(file,signal){
 signal?.throwIfAborted();
 try{
  const before=await fs.promises.lstat(file,{bigint:true});
  if(!before.isFile()||before.size!==BigInt(build.bytes))return;
  const actual=await fs.promises.realpath(file);
  if(actual.toLowerCase()!==file.toLowerCase())return;
  // Recheck on each launch. An updater may replace an installation while
  // Clipverse is open. Do not retain or copy the executable.
  const hash=createHash('sha256');
  for await(const data of fs.createReadStream(file,{signal,highWaterMark:1024*1024}))hash.update(data);
  if(hash.digest('hex')!==build.sha256)return;
  const after=await fs.promises.lstat(file,{bigint:true});
  if(!after.isFile()||['dev','ino','size','mtimeNs','ctimeNs'].some(k=>before[k]!==after[k]))return;
  return file;
 }catch{signal?.throwIfAborted()}
}

// Keep codec evidence from the bundled probe in memory, separate from
// project metadata. Existing records need no database migration.
const probes=new WeakMap();
function supportedTrack(video,section,mapping=''){
 if(/rotation of|displaymatrix|DOVI|HDR|mastering display|content light|film grain|smpte2084|bt2020|arib-std-b67/i.test(section))return false;
 if(/^av1 \(Main\).*?, yuv420p\(tv, bt709, progressive\),/.test(video))return true;
 // Some MP4 tracks only expose the scan mode on the probed AVFrame.
 // Accept that one missing flag only, from the mapped first output of
 // the unfiltered local probe. Never infer codec, size or SAR from output.
 return /^av1 \(Main\).*?, yuv420p\(tv, bt709\),/.test(video)&&
  /^  Stream #0:0 -> #0:0 \(av1 \([^)]+\) -> wrapped_avframe \(native\)\)\r?$/m.test(mapping)&&
  /^  Stream #0:0(?:\([^)]+\))?: Video: wrapped_avframe, yuv420p\(tv, bt709, progressive\),/m.test(mapping);
}
function record(info,file,video,section,mapping){
 probes.set(info,{file,supported:supportedTrack(video,section,mapping)});
}
function eligible({file,info,start,length},portrait=false){
 const streams=info?.streams;
 return local(file)&&info?.format==='video/mp4'&&info.startTime===0&&info.sar===1&&
  info.canRemux===false&&info.needsProxy===false&&streams?.videoCount===1&&streams.video===0&&
  streams.audioCount<=1&&streams.subtitleCount===0&&streams.attachedPictures===0&&
  (Number.isInteger(start)||portrait===true&&Number.isFinite(start))&&start>=0&&
  Number.isFinite(length)&&length>=1&&Number.isFinite(info.duration)&&
  start+length<=info.duration+.001;
}
async function choose(request,probe,portrait=false){
 const {file,info,signal}=request;
 if(!eligible(request,portrait))return;
 const candidate=configured();
 if(!candidate)return;
 let seen=probes.get(info);
 if(seen?.file!==file){
  // Old saved sources have already been inspected by a previous process.
  // A cheap local stat avoids a new probe on machines without this tool.
  try{
   const stat=await fs.promises.lstat(candidate);
   if(!stat.isFile()||stat.size!==build.bytes)return;
   const fresh=await probe(file,signal);
   seen=probes.get(fresh);
   if(!seen||seen.file!==file||!eligible({...request,info:fresh},portrait))return;
   probes.set(info,seen);
  }catch(error){
   signal?.throwIfAborted();
   if(storageError(error))throw error;
   return;
  }
 }
 if(seen.supported)return verified(candidate,signal);
}
// Both routes verify the binary on each launch. A failed trial owns only
// its optional temporary gray stream, never the source or audio.
async function attempt(request,probe,read,select,portrait,complete,cleanup){
 const {signal}=request;
 signal?.throwIfAborted();
 const binary=await select(request,probe,portrait);
 signal?.throwIfAborted();
 if(binary){
  try{
   const result=await read(binary);
   if(await complete(result)){
    signal?.throwIfAborted();
    return result;
   }
  }catch(error){
   signal?.throwIfAborted();
   if(storageError(error)||error?.name==='AbortError')throw error;
  }
  await cleanup?.();
  signal?.throwIfAborted();
 }
 return read();
}
function decode(request,probe,read,select=choose){
 const {length,width,height,aux}=request,count=Math.round(length);
 return attempt(request,probe,read,select,false,async result=>
  result.data.length===count*width*height*3&&(await fs.promises.stat(aux)).size===count*64*36,
  ()=>fs.promises.rm(aux,{force:true}));
}
function decodePortrait(request,probe,read,select=choose){
 return attempt(request,probe,read,select,true,result=>
  Buffer.isBuffer(result.data)&&result.data.length===request.expected);
}
module.exports={configured,verified,supportedTrack,record,eligible,choose,decode,decodePortrait};
