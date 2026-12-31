'use strict';
// A single VOD clock prevents overlapping HLS windows from providing two
// votes for one hit, and makes repeated dialogue elsewhere compete with it.
const fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto');
const {createReadStream}=require('node:fs');
const {storage,defaults}=require('./resources');
const {idPattern,version,valid,union,missing,duration,fail,category}=require('./archive');
const {url,verify}=require('./archive-discovery');
const {unchanged}=require('./archive-file');
const archive=require('./archive-media');
const audio=require('./footage-match');
const hz=50,limit=48*3600,maxChunk=3600;
const directory=(DATA,id)=>path.join(DATA,'vod-sound-v1',id);
const name=m=>Math.round(m.start*1000)+'-'+Math.round(m.end*1000)+'.f32';
const digest=bytes=>crypto.createHash('sha256').update(bytes).digest();
const disk=DATA=>storage(DATA,()=>defaults).check;

function validLevels(levels){
 for(let i=0;i<levels.length;i++){
  const value=levels[i];
  if(!(value>=0&&value<=11))return false;
 }
 return true;
}

function validSpan(m,id){
 return valid(m)&&m.id===id&&m.start>=0&&m.end<=limit+30&&m.end-m.start<=maxChunk&&
  Number.isSafeInteger(m.group)&&m.group>=0&&Array.isArray(m.muted)&&
  m.muted.every(s=>valid(s)&&s.start>=m.start&&s.end<=m.end);
}
// Only numeric clock metadata, mute intervals, an integrity digest and
// 20 ms log-RMS levels are persisted. No extractor payload or media paths.
async function restore(dir,id,file,signal){
 const location=path.join(dir,file),stat=await fs.lstat(location);
 if(!stat.isFile()||stat.size<40||stat.size>maxChunk*hz*4+65536)return;
 const data=await fs.readFile(location,{signal}),body=data.subarray(32);
 if(!digest(body).equals(data.subarray(0,32)))return;
 const split=body.indexOf(10),size=body.length-split-1;
 if(split<0||split>=65536||size%4)return;
 let m;
 try{m=JSON.parse(body.toString('utf8',0,split))}catch{return}
 if(!validSpan(m,id)||name(m)!==file||!size||size!==4*m.frames||Math.abs(size/(hz*4)-(m.end-m.start))>.3)return;
 // Variable-length metadata can put the first frame off a four-byte
 // boundary. Otherwise the verified buffer can be viewed directly.
 const offset=body.byteOffset+split+1;
 const levels=offset%4===0?new Float32Array(body.buffer,offset,size/4):
  new Float32Array(body.buffer.slice(offset,offset+size));
 if(!validLevels(levels))return;
 return {m,levels};
}

async function index(source,DATA,signal,check,id,rehash){
 signal.throwIfAborted();check();
 const r=source?.radar,hash=source?.sha256;
 const m={id,start:r?.origin,end:r?.mediaEnd,group:r?.group,muted:r?.muted};
 if(typeof id!=='string'||!idPattern.test(id)||r?.version!==version||r.vod!==id||
    source.platform!=='Twitch'||source.attributionUrl!==url(id)||!validSpan(m,id)||
    !valid(r.scan)||r.scan.start<m.start||r.scan.end>m.end||
    r.start!==r.scan.start-m.start||r.end!==r.scan.end-m.start||
    !source.media?.audio||!(Math.abs(source.media.duration-(m.end-m.start))<=1.5)||
    !/^[a-f0-9]{64}$/.test(hash)||typeof source.file!=='string'||!path.isAbsolute(source.file))
  fail('Geen geldig gecontroleerd Twitch-tijdvak.','identity');
 const verifyFile=async()=>{
  const stat=await fs.lstat(source.file);
  if(!stat.isFile()||stat.size>600e6||!unchanged(stat,r.identity,hash))fail('De zoekkopie is gewijzigd.','identity');
 };
 await verifyFile();
 // collect already computed the hash immediately before its callback.
 if(rehash){
  const sha=crypto.createHash('sha256');
  for await(const buf of createReadStream(source.file,{signal}))sha.update(buf);
  if(sha.digest('hex')!==hash)fail('De zoekkopie komt niet overeen.','identity');
 }
 const {levels,hz:rate}=await audio.read(source.file,signal);
 await verifyFile();signal.throwIfAborted();
 if(rate!==hz||!(levels instanceof Float32Array)||!levels.length||
    Math.abs(levels.length/hz-(m.end-m.start))>.3||!validLevels(levels))
  fail('De geluidsduur wijkt af van het Twitch-tijdvak.','timing');
 m.frames=levels.length;m.muted=union(m.muted,m);
 for(const s of m.muted)levels.fill(0,Math.floor((s.start-m.start)*hz),Math.ceil((s.end-m.start)*hz));
 const body=Buffer.concat([Buffer.from(JSON.stringify(m)+'\n'),Buffer.from(levels.buffer,levels.byteOffset,levels.byteLength)]);
 check(body.length+32);
 const dir=directory(DATA,id),temp=path.join(dir,crypto.randomUUID()+'.part');
 await fs.mkdir(dir,{recursive:true});
 try{
  await fs.writeFile(temp,Buffer.concat([digest(body),body]),{flag:'wx',signal});
  signal.throwIfAborted();
  await fs.rename(temp,path.join(dir,name(m)));
 }finally{await fs.rm(temp,{force:true})}
 return {m,levels};
}
async function seed({source,DATA,signal=new AbortController().signal,check=disk(DATA)}){
 const {m}=await index(source,DATA,signal,check,source?.radar?.vod,true);
 return {start:m.start,end:m.end};
}

function smallest(raw){
 const height=f=>Number(f.height)||Number(/^(\d+)p/i.exec(f.format_id)?.[1])||Infinity;
 for(const f of [...(raw.formats||[])].sort((a,b)=>height(a)-height(b)||a.tbr-b.tbr)){
  try{return archive.select({formats:[f]})}
  catch(error){if(error.archiveCode!=='unavailable')throw error}
 }
 fail('Geen bruikbare Twitch-zoekkopie.','unavailable');
}
function windowsFor(gaps,format,total){
 // Leave room for HLS rounding and variable bitrate below the 600 MB cap.
 const cap=format.tbr>0?Math.floor(4000000/format.tbr)-66:300;
 if(cap<30)fail('De laagste kwaliteit is te groot voor een zoekkopie.','size');
 const size=Math.min(1500,total/2,cap),overlap=Math.min(3,size/5);
 const picks=[];
 for(const gap of gaps)for(let start=gap.start;start<gap.end;start+=size){
  const end=Math.min(start+size,gap.end);
  picks.push({start,end,mediaStart:Math.max(gap.start,start-overlap),mediaEnd:Math.min(gap.end,end+overlap)});
 }
 return picks;
}

async function locate({vod,DATA,signal=new AbortController().signal,check=disk(DATA),reference,windows,progress=()=>{},offline=false}){
 signal.throwIfAborted();
 const id=vod?.id,total=vod?.duration;
 if(typeof id!=='string'||!idPattern.test(id)||!Number.isFinite(total)||total<=0||total>limit)
  fail('Gebruik een directe Twitch-opnamelink.','identity');
 const info=verify(vod.inspection,id);
 if(!(reference?.levels instanceof Float32Array)||reference.hz!==hz||total<6||
    !windows.some(w=>valid(w)&&w.start>=0&&w.end<=reference.duration+.001&&w.end-w.start>=6&&
      Number.isFinite(w.peak)&&w.start<=w.peak&&w.peak<w.end))return windows.map(()=>null);
 const range={start:0,end:total},dir=directory(DATA,id);
 if(!missing(range,vod.muted||[]).length)return windows.map(()=>null);
 const levels=new Float32Array(Math.floor(total*hz+1e-6)),original={levels,hz,duration:Math.max(total,levels.length/hz)};
 const covered=[],groups=new Map(),blocked=[...(vod.muted||[])],breaks=[];
 const report=()=>progress({seconds:Math.min(total,duration(union(covered,range))),total});
 function add({m,levels:part}){
  if(m.start>=total)return;
  const from=Math.min(levels.length,Math.round(m.start*hz));
  const stop=Math.min(levels.length,Math.round(m.end*hz),from+part.length);
  levels.set(part.subarray(0,stop-from),from);
  covered.push(m);blocked.push(...m.muted);
  if(!groups.has(m.group))groups.set(m.group,[]);
  groups.get(m.group).push({start:m.start,end:Math.min(m.end,(stop+.5)/hz)});
 }
 const files=await fs.readdir(dir).catch(e=>{if(e.code==='ENOENT')return [];throw e});
 for(const file of files.sort((a,b)=>parseInt(a)-parseInt(b))){
  signal.throwIfAborted();
  if(!/^\d+-\d+\.f32$/.test(file))continue;
  const entry=await restore(dir,id,file,signal);
  if(entry)add(entry);
 }
 report();
 // Cache files describe what was audible when they were written. A later
 // mute, gap or HLS clock reset can also affect an already indexed interval.
 // Keep the signed playlist in this call only and share it with collect.
 let format,manifest;
 if(offline!==true){
  signal.throwIfAborted();check();
  format=smallest(info.raw);
  let playlist;
  try{
   manifest=await archive.download(format.url,signal,check,()=>{});
   signal.throwIfAborted();
   playlist=archive.segments(manifest.toString('utf8'),format.url);
  }catch(error){
   signal.throwIfAborted();
   if(error.code==='CLIPVERSE_STORAGE'||error.name==='AbortError')throw error;
   // Transport errors can include the signed link. Return only the archive category.
   const reason=category(error);
   fail(reason.error,reason.code);
  }
  if(!(playlist.duration>0)||Math.abs(playlist.duration-total)>1.5)
   fail('De tijdlijn van de Twitch-opname kon niet worden bevestigd.','timing');
  blocked.push(...playlist.muted,...playlist.gaps);
  if(playlist.duration<total)blocked.push({start:playlist.duration,end:total});
  breaks.push(...playlist.breaks);
 }
 signal.throwIfAborted();
 const gaps=missing(range,[...covered,...blocked]);
 if(gaps.length){
  // An unexamined interval may contain a second copy of the same exchange.
  if(offline===true)return windows.map(()=>null);
  signal.throwIfAborted();check();
  const request={...vod,picks:windowsFor(gaps,format,total),mode:'full',quality:'scan'};
  Object.defineProperty(request,'inspection',{enumerable:false,value:{...info,raw:{...info.raw,formats:[{...format}]}}});
  const result=await archive.collect(request,DATA,signal,async source=>{
   if(path.dirname(path.resolve(source.file))!==path.resolve(DATA,'uploads')||path.basename(source.file)!==source.id+'.mp4')
    fail('Ongeldig tijdelijk archiefbestand.','identity');
   try{
    add(await index(source,DATA,signal,check,id,false));
    report();
   }finally{await fs.rm(source.file,{force:true})}
  },{check,fetchBytes:async(link,active,storage,report)=>{
   active.throwIfAborted();
   return link===format.url?manifest:archive.download(link,active,storage,report);
  }});
  signal.throwIfAborted();
  if(result.failed?.length)fail('Niet alle zoekkopieën zijn gecontroleerd. Probeer opnieuw.','temporary');
  blocked.push(...result.absent);
 }
 signal.throwIfAborted();
 if(!groups.size)return windows.map(()=>null);
 const unavailable=union(blocked,range);
 for(const s of unavailable)levels.fill(0,Math.floor(s.start*hz),Math.ceil(s.end*hz));
 const spans=[...groups.values()].flatMap(items=>union(items,range));
 // Share scans only inside this fully checked and freshly masked VOD.
 const hits=await audio.locateMany(reference,original,windows,signal);
 signal.throwIfAborted();
 const matches=[];
 for(const hit of hits){
  signal.throwIfAborted();
  // Never let surrounding dialogue carry a match across an unavailable
  // span, a mute or two independent HLS timestamp groups.
  if(!hit||!spans.some(s=>s.start<=hit.start&&s.end>=hit.end)||
     unavailable.some(s=>s.start<hit.end&&s.end>hit.start)||breaks.some(t=>hit.start<t&&t<hit.end)){
   matches.push(null);continue;
  }
  const {start,peak,end,confidence}=hit;
  matches.push({start,peak,end,confidence});
 }
 return matches;
}
module.exports={locate,seed};
