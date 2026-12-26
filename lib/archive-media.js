'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {setTimeout:delay}=require('node:timers/promises');
const media=require('./media');
const {network,retryDelay}=require('./resources');
const {inspect}=require('./ingest');
const {url,verify}=require('./archive-discovery');
const {context,version,valid,union,missing,clip,fail,category}=require('./archive');

function segments(text,base){
 if(!text.startsWith('#EXTM3U')||/#EXT-X-(?:KEY|BYTERANGE)|BYTERANGE=/.test(text))fail('Deze afspeellijst kan niet veilig worden gelezen. Kies een eigen bestand.','unsupported');
 const parts=[],gaps=[],breaks=[],muted=[];
 let at=0,seconds,init,group=0,gap=false;
 function safe(s){
  const u=new URL(s,base);
  if(u.protocol!=='https:'||u.origin!==new URL(base).origin||u.username||u.password||!/\.(ts|mp4|m4s)$/i.test(u.pathname))throw Error('Ongeldig videofragment');
  return u.href;
 }
 for(const raw of text.split(/\r?\n/)){
  const line=raw.trim();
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
  await network.waitForBackground(signal);
  const started=Date.now();
  let res;
  try{
   res=await fetch(link,{signal:AbortSignal.any([signal,AbortSignal.timeout(30000)]),redirect:'error'});
   network.probe(Date.now()-started,res.status!==429&&res.status<500);
   if(!res.ok||Number(res.headers.get('content-length'))>25e6){
    await res.body?.cancel();
    throw Error('Twitch '+res.status);
   }
   const chunks=[];let total=0;
   for await(const buf of res.body){
    report(buf.length);
    await network.consume(buf.length,signal);
    if((total+=buf.length)>25e6)fail('Een fragment overschrijdt de downloadgrens.','size');
    check(total);
    chunks.push(buf);
   }
   if(!total)throw Error('Leeg fragment');
   return Buffer.concat(chunks,total);
  }catch(e){
   signal.throwIfAborted();
   if(!res)network.probe(Date.now()-started,false);
   if(attempt||e.archiveCode||e.code==='CLIPVERSE_STORAGE'||res&&res.status>=400&&res.status<500)throw e;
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
 const order=quality==='edit'?['1080p60','1080p','Source','720p60','720p','480p']:['480p','360p','720p','720p60','Source'];
 const stream=order.map(id=>raw.formats?.find(x=>x.format_id===id&&!x.has_drm&&x.vcodec!=='none'&&x.url?.startsWith('https://'))).find(Boolean);
 if(!stream)fail('Geen geschikte afspeellijst. Kies een eigen videobestand.','unavailable');
 return stream;
}
async function collect(vod,DATA,signal,accept,{check=()=>{},update=()=>{},before=()=>{},load=inspect,fetchBytes=download,mux=windowFile,probe=media.probe}={}){
 const label=url(vod.id);
 if(!vod.inspection)await network.waitForBackground(signal);
 const {raw}=verify(vod.inspection||await load(label,signal),vod.id);
 const stream=select(raw,vod.quality);
 let bytes=0;
 const read=link=>fetchBytes(link,signal,check,n=>{bytes+=n;update({bytes})});
 const playlist=segments((await read(stream.url)).toString('utf8'),stream.url);
 const picks=vod.picks.map(p=>valid(p)?p:{start:p.offset,end:p.offset+p.duration,mediaStart:Math.max(0,p.offset-context),
  mediaEnd:p.offset+p.duration+context,anchor:p});
 const windows=split(playlist,picks);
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
    if(Math.abs(source.media.duration-(w.end-origin))>1.5)fail('De tijdcode en de gedownloade duur verschillen.','timing');
    source.radar.mediaEnd=Math.min(w.end,origin+source.media.duration);
    source.radar.scan={start:core.start,end:Math.min(core.end,source.radar.mediaEnd)};
    if(!valid(source.radar.scan))fail('Dit tijdvak ontbreekt.','timing');
    source.radar.end=source.radar.scan.end-origin;
    const hash=crypto.createHash('sha256');
    for await(const buf of fs.createReadStream(file)){signal.throwIfAborted();hash.update(buf)}
    source.sha256=hash.digest('hex');
    const {size,mtimeMs}=await fs.promises.stat(file);
    source.radar.identity={size,mtimeMs,sha256:source.sha256};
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
module.exports={segments,split,select,collect};
