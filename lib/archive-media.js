'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {setTimeout:delay}=require('node:timers/promises');
const media=require('./media');
const {identity,unchanged}=require('./archive-file');
const {network,retryDelay}=require('./resources');
const {inspect}=require('./ingest');
const {url,verify,readArchive}=require('./archive-discovery');
const {context,version,valid,union,missing,clip,fail,category}=require('./archive');

function segments(text,base,growing=false){
 if(!text.startsWith('#EXTM3U')||/#EXT-X-(?:KEY|BYTERANGE)|BYTERANGE=/.test(text))fail('Deze afspeellijst kan niet veilig worden gelezen. Kies een eigen bestand.','unsupported');
 const parts=[],gaps=[],breaks=[],muted=[];
 let at=0,seconds,init,group=0,gap=false;
 let firstStamp,firstPrecision,lastStamp=-Infinity,lastStampAt=-1;
 function safe(s){
  const u=new URL(s,base);
  if(u.protocol!=='https:'||u.origin!==new URL(base).origin||u.username||u.password||!/\.(ts|mp4|m4s)$/i.test(u.pathname))throw Error('Ongeldig videofragment');
  return u.href;
 }
 for(const raw of text.split(/\r?\n/)){
  const line=raw.trim();
  if(growing&&line.startsWith('#EXT-X-PROGRAM-DATE-TIME:')){
   // The tag describes the next URI, even when placed after its EXTINF.
   // Allow 100 ms of jitter (1 s for whole-second clocks) and half a
   // millisecond of EXTINF rounding per segment. Cap drift at the same
   // 1.5 s as the mux duration check, even on multi-hour recordings.
   const stamp=Date.parse(line.slice('#EXT-X-PROGRAM-DATE-TIME:'.length));
   const precision=line.includes('.')?100:1000;
   firstStamp??=stamp;firstPrecision??=precision;
   const tolerance=Math.min(1500,Math.max(firstPrecision,precision)+.5*(parts.length+gaps.length));
   if(!Number.isFinite(stamp)||stamp<=lastStamp||at===lastStampAt||Math.abs(stamp-firstStamp-at*1000)>tolerance)
    fail('De tijdstempels van de lopende opname sluiten niet op elkaar aan. Probeer het tijdvak later opnieuw.','growing');
   lastStamp=stamp;lastStampAt=at;
  }
  if(line.startsWith('#EXT-X-MAP:')){
   const next=safe(line.match(/URI="([^"]+)"/)?.[1]);
   if(init!==next&&parts.length){group++;breaks.push(at)}
   init=next;
  }
  if(line==='#EXT-X-DISCONTINUITY'){breaks.push(at);group++}
  if(line==='#EXT-X-GAP')gap=true;
  if(line.startsWith('#EXTINF:'))seconds=Number(line.slice(8).split(',')[0]);
  if(!line||line.startsWith('#'))continue;
  if(!(seconds>0&&seconds<=30))throw Error('Ongeldige tijdcode');
  const end=at+seconds,link=safe(line);
  if(gap){
   gaps.push({start:at,end});group++;gap=false;
  }else{
   if(/-muted\.(ts|mp4|m4s)$/i.test(new URL(link).pathname))muted.push({start:at,end});
   parts.push({url:link,at,end,init,group});
  }
  at=end;seconds=0;
 }
 return {parts,init,gaps,breaks,muted:union(muted),duration:at};
}

// Split at real HLS discontinuities. Never join two sides of an unavailable
// interval or silently shift all later timestamps by the duration of a gap.
function split(playlist,picks){
 const groups=[];
 for(const p of playlist.parts){
  const last=groups.at(-1);
  if(!last||last.id!==p.group)groups.push({id:p.group,start:p.at,end:p.end,parts:[p]});
  else{last.parts.push(p);last.end=p.end}
 }
 const windows=[];
 for(const pick of picks){
  for(const g of groups){
   const core=clip(pick,g);
   if(!valid(core))continue;
   const items=g.parts.filter(p=>p.end>pick.mediaStart&&p.at<pick.mediaEnd);
   if(!items.length)continue;
   windows.push({core,anchor:pick.anchor,items,origin:items[0].at,end:items.at(-1).end,group:g.id});
  }
 }
 return windows;
}

async function download(link,signal,check,report){
 for(let attempt=0;;attempt++){
  signal.throwIfAborted();
  let interrupted=false;
  try{
   return await readArchive(active=>fetch(link,{signal:active,redirect:'error'}),signal,
    {report,check,onTransportFailure:()=>{interrupted=true}});
  }catch(e){
   signal.throwIfAborted();
   const retry=interrupted||e.status>=500;
   if(attempt||!retry)throw e;
   await delay(retryDelay(1),undefined,{signal});
  }
 }
}
async function windowFile(w,file,signal,read,check){
 if(w.items.length>1200)fail('Te veel losse fragmenten in dit tijdvak.','size');
 const temp=file+'.part',init=w.items[0].init;
 const handle=await fs.promises.open(temp,'wx');
 let total=0;
 try{
  try{
   for(const link of [init,...w.items.map(p=>p.url)].filter(Boolean)){
    signal.throwIfAborted();
    const buf=await read(link);
    if((total+=buf.length)>600e6)fail('Dit tijdvak overschrijdt de opslaggrens per bestand.','size');
    check(total+buf.length);
    await handle.writeFile(buf);
   }
  }finally{await handle.close()}
  const format=init?'mov':'mpegts';
  await media.run(['-loglevel','error','-f',format,'-i',temp,'-map','0:V:0','-map','0:a:0?','-c','copy',file],
   undefined,undefined,undefined,AbortSignal.any([signal,AbortSignal.timeout(60000)]),[format]);
 }finally{await fs.promises.rm(temp,{force:true})}
}
function select(raw,quality){
 const choices=(raw.formats||[]).filter(f=>!f.has_drm&&f.vcodec!=='none'&&f.acodec!=='none'&&
  f.url?.startsWith('https://')&&(!f.protocol||['m3u8','m3u8_native'].includes(f.protocol))&&
  (f.height>0||/^(?:Source|chunked|\d+p\d*)$/i.test(f.format_id)));
 const rank=f=>{
  const [,height,fps]=/^(\d+)p(\d*)$/.exec(f.format_id)||[];
  const original=/^(?:source|chunked)$/i.test(f.format_id);
  return [f.height||Number(height)||(original?Infinity:0),f.fps||Number(fps)||0,+original,f.tbr||0];
 };
 const best=choices.sort((a,b)=>{
  const left=rank(a),right=rank(b);
  for(let i=0;i<left.length;i++)if(left[i]!==right[i])return right[i]-left[i];
  return 0;
 })[0];
 const stream=quality==='scan'?['480p','360p','720p','720p60','Source'].map(id=>choices.find(f=>f.format_id===id)).find(Boolean)||best:best;
 if(!stream)fail('Geen geschikte afspeellijst. Kies een eigen videobestand.','unavailable');
 return stream;
}
// RFC 8216 §4.3.3.5: an EVENT playlist only grows by appending segments.
// Require the original time zero before interpreting any absolute VOD offsets.
function checkEvent(text,playlist,{meta,raw},range,picks){
 const header=text.split('#EXTINF:',1)[0],start=Date.parse(header.match(/^#EXT-X-PROGRAM-DATE-TIME:(.+)$/m)?.[1]);
 const unique=(tag,value)=>{
  const lines=text.match(new RegExp('^#EXT-X-'+tag+':.*$','gm'));
  return lines?.length===1&&lines[0]==='#EXT-X-'+tag+':'+value&&header.includes(lines[0]);
 };
 if(!unique('PLAYLIST-TYPE','EVENT')||!unique('MEDIA-SEQUENCE','0')||
    /#EXT-X-(?:SKIP|PART|ENDLIST|I-FRAMES-ONLY|DISCONTINUITY-SEQUENCE|Twitch-Elapsed-Secs:(?!0(?:\.0+)?\s*$))/im.test(text)||
    !Number.isFinite(start)||Math.abs(start-Date.parse(meta.published))>10000||playlist.parts[0]?.at!==0||
    Math.abs(playlist.duration-raw.duration)>30||range.end+context>playlist.duration)
  fail('De opname begint niet bij het begin of wordt nog bijgewerkt. Probeer het tijdvak later opnieuw.','growing');
 for(const p of picks){
  if(!valid(p)||p.start<range.start||p.end>range.end||p.mediaStart!==Math.max(0,p.start-context)||
    p.mediaEnd!==p.end+context||p.mediaEnd>playlist.duration||
    playlist.breaks.some(t=>t>p.mediaStart&&t<p.mediaEnd)||playlist.gaps.some(g=>g.start<p.mediaEnd&&g.end>p.mediaStart))
   fail('Dit tijdvak is nog niet volledig beschikbaar met de extra montageruimte. Kies een eerder tijdvak.','growing');
 }
}
async function collect(vod,DATA,signal,accept,{check=()=>{},update=()=>{},before=()=>{},load=inspect,fetchBytes=download,mux=windowFile,probe=media.probe}={}){
 const label=url(vod.id);
 if(!vod.inspection)await network.waitForBackground(signal);
 const info=verify(vod.inspection||await load(label,signal),vod.id,vod.fixedWindow?vod.range:undefined);
 const {raw}=info;
 const stream=select(raw,vod.quality);
 let bytes=0;
 const read=link=>fetchBytes(link,signal,check,n=>{bytes+=n;update({bytes})});
 const text=(await read(stream.url)).toString('utf8'),playlist=segments(text,stream.url,raw.is_live===true);
 const picks=vod.picks.map(p=>valid(p)?p:{start:p.offset,end:p.offset+p.duration,mediaStart:Math.max(0,p.offset-context),
  mediaEnd:p.offset+p.duration+context,anchor:p});
 if(raw.is_live)checkEvent(text,playlist,info,vod.range,picks);
 // Leave headroom for variable bitrate and HLS segment rounding inside
 // the existing 600 MB per-file budget. Preserve context on both sides.
 const stride=stream.tbr>0?Math.floor(4480000/stream.tbr)-2*context:300;
 const bounded=stride>=60&&stride<300?picks.flatMap(p=>{
  const count=Math.ceil((p.end-p.start)/stride);
  if(count<=1)return [p];
  const at=i=>p.start+(p.end-p.start)*i/count;
  return Array.from({length:count},(_,i)=>{
   const start=at(i),end=i===count-1?p.end:at(i+1);
   return {...p,start,end,mediaStart:Math.max(p.mediaStart,start-context),mediaEnd:Math.min(p.mediaEnd,end+context)};
  });
 }):picks;
 const windows=split(playlist,bounded);
 const absent=picks.flatMap(p=>missing(p,windows.map(w=>w.core)));
 const muted=union([...(vod.muted||[]),...playlist.muted]);
 const failed=[];
 update({total:windows.length,format:stream.format_id,absent,breaks:playlist.breaks,muted:muted.length||vod.muted?muted:null});
 // Only cache shared segments, and release them at their final consumer.
 // Never write a playlist, signed URL or access token to disk.
 const users=new Map(),cache=new Map();
 for(const w of windows)for(const link of [w.items[0].init,...w.items.map(p=>p.url)].filter(Boolean))users.set(link,(users.get(link)||0)+1);
 async function cached(link){
  const location=cache.get(link);
  const buf=location?await fs.promises.readFile(location):await read(link);
  const remaining=users.get(link)-1;
  users.set(link,remaining);
  if(!location&&remaining){
   check(buf.length);
   const name=path.join(DATA,'tmp',crypto.randomUUID()+'.segment');
   cache.set(link,name);
   await fs.promises.writeFile(name,buf,{flag:'wx'});
  }else if(location&&!remaining){
   await fs.promises.rm(location,{force:true});cache.delete(link);
  }
  return buf;
 }
 try{
  for(const w of windows){
   signal.throwIfAborted();
   check();
   await before();
   const id=crypto.randomUUID(),file=path.join(DATA,'uploads',id+'.mp4');
   const {origin,core}=w;
   const source={id,file,name:vod.host+'-'+vod.id+'-'+Math.floor(origin)+'.mp4',creator:vod.host,
    platform:'Twitch',attributionUrl:label,broadcastId:vod.streamId||null,created:new Date().toISOString(),
    radar:{version,vod:vod.id,date:vod.date,streamId:vod.streamId||null,origin,scan:core,group:w.group,
     start:core.start-origin,end:core.end-origin,mode:vod.mode,format:stream.format_id,
     muted:union(muted,{start:origin,end:w.end}),anchor:w.anchor}};
   try{
    await mux(w,file,signal,cached,check);
    source.media=await probe(file,signal);
    if(stream.acodec&&source.media.audio===false)fail('De opname mist de verwachte audio. Probeer het tijdvak opnieuw.','quality');
    if(stream.height&&source.media.height&&source.media.height<stream.height||
       stream.fps&&source.media.fps&&Math.round(source.media.fps)<Math.round(stream.fps))
     fail('De opname wijkt af van de gekozen beeldkwaliteit. Probeer het tijdvak opnieuw.','quality');
    if(Math.abs(source.media.duration-(w.end-origin))>1.5)fail('De tijdcode en de gedownloade duur verschillen.','timing');
    source.radar.mediaEnd=Math.min(w.end,origin+source.media.duration);
    source.radar.scan={start:core.start,end:Math.min(core.end,source.radar.mediaEnd)};
    if(!valid(source.radar.scan))fail('Dit tijdvak ontbreekt.','timing');
    source.radar.end=source.radar.scan.end-origin;
    const before=await fs.promises.stat(file);
    const hash=crypto.createHash('sha256');
    for await(const buf of fs.createReadStream(file)){signal.throwIfAborted();hash.update(buf)}
    source.sha256=hash.digest('hex');
    source.radar.identity=identity(before,source.sha256);
    if(!unchanged(await fs.promises.stat(file),source.radar.identity,source.sha256))
     fail('Het tijdelijke bestand is tijdens het inlezen gewijzigd.','timing');
   }catch(e){
    await fs.promises.rm(file,{force:true});
    signal.throwIfAborted();
    const reason=category(e);
    failed.push({...core,...reason});
    update({failed:[...failed]});
    if(e.code==='CLIPVERSE_STORAGE'||['restricted','limit','size'].includes(reason.code)||failed.length>=3)throw e;
    continue;
   }
   try{await accept(source)}catch(e){if(!source.committed)await fs.promises.rm(file,{force:true});throw e}
  }
 }finally{
  for(const file of cache.values())await fs.promises.rm(file,{force:true});
 }
 return {absent,failed,bytes};
}
module.exports={segments,split,select,collect,download};
