'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const media=require('./media');
const {unchanged}=require('./archive-file');

const seconds=n=>n.toFixed(6);
const changed='Een bronbestand is gewijzigd tijdens de controle.';
const timing='De beeld- en geluidspakketten sluiten niet aan op de Twitch-tijdlijn.';
function ensure(value,message=timing){
 if(!value)throw Error(message);
}
async function original(s){
 const file=await fs.lstat(s.file);
 ensure(file.isFile()&&s.radar.identity?.stamp&&unchanged(file,s.radar.identity,s.sha256),changed);
 return file.size;
}
async function stamp(pathname){
 const s=await fs.lstat(pathname,{bigint:true});
 ensure(s.isFile()&&s.size>0n&&s.nlink===1n,changed);
 return [s.dev,s.ino,s.size,s.mtimeNs,s.ctimeNs].join(':');
}
function compatible(m,base){
 const s=m?.streams;
 ensure(m?.format==='video/mp4'&&m.canRemux&&m.startTime===0&&m.audio&&
  m.fps>=20&&m.fps<=120&&m.width===base.width&&m.height===base.height&&m.sar===base.sar&&
  s?.videoCount===1&&s.audioCount===1&&!s.subtitleCount&&!s.attachedPictures,
  'Kies aansluitende MP4-vensters met één H.264-beeldspoor en één AAC-geluidsspoor.');
}

// Inspect compressed packets without decoding the VOD. Keep DTS as well as
// PTS: the first packet of a GOP can precede its displayed picture by frames.
async function inspect(file,signal,seek=[]){
 const {data}=await media.run(['-v','error','-xerror','-copyts','-start_at_zero',...seek,'-i',file,
  '-map','0:V:0','-map','0:a:0','-c','copy','-f','framehash','pipe:1'],undefined,32*1024**2,undefined,signal);
 signal?.throwIfAborted();
 const text=data.toString('utf8');
 const header=text.match(/^#(?:extradata|tb|codec_id|dimensions|sar|sample_rate|channel_layout_name) .+$/gm);
 ensure(/^#hash: SHA256\r?$/m.test(text)&&header?.filter(h=>h.startsWith('#extradata ')).length===2);
 const streams=[0,1].map(i=>{
  const time=header.find(h=>h.startsWith('#tb '+i+': '))?.match(/(\d+)\/(\d+)$/);
  const tick=time&&+time[1]/+time[2];
  ensure(tick>0&&tick<.001);
  return {tick,rows:[]};
 });
 for(const [line] of text.matchAll(/^[^#\r\n][^\r\n]*/gm)){
  const m=/^([01]),\s*(-?\d+),\s*(-?\d+),\s*(\d+),\s*(\d+),\s*([0-9a-f]{64})(?:,|$)/.exec(line);
  ensure(m&&+m[4]>0&&+m[5]>0);
  const {tick,rows}=streams[+m[1]];
  const dts=+m[2]*tick,pts=+m[3]*tick;
  ensure(Number.isFinite(dts)&&Number.isFinite(pts)&&(!rows.length||dts>rows.at(-1).dts));
  rows.push({dts,pts,length:+m[4]*tick,hash:m[6]});
 }
 ensure(streams.every(s=>s.rows.length));
 return {header:header.join('\n'),streams};
}

// Match a full second starting at the actual random-access point returned by
// the second seek. Tiny muxer rounding differences are allowed. A shared
// file name, nominal start time or lone packet never establishes continuity.
function seam(a,b,expected,tolerance){
 const first=b.rows[0],choices=[];
 for(let i=1;i<a.rows.length;i++){
  const delta=a.rows[i].dts-first.dts;
  if(delta>expected+tolerance)break;
  if(Math.abs(delta-expected)>tolerance||a.rows[i].hash!==first.hash)continue;
  let j=0;
  while(j<b.rows.length&&i+j<a.rows.length){
   const x=a.rows[i+j],y=b.rows[j];
   if(x.hash!==y.hash||Math.abs(x.dts-y.dts-delta)>.0011||Math.abs(x.pts-y.pts-delta)>.0011)break;
   if(y.dts-first.dts>=1){
    choices.push({delta,at:i});
    break;
   }
   j++;
  }
 }
 ensure(choices.length===1,'Geen eenduidige overlap tussen deze Twitch-vensters.');
 return choices[0];
}
function plan(pieces,packets){
 const first=pieces[0],start=first.source.radar.origin+first.start;
 const total=pieces.at(-1).source.radar.origin+pieces.at(-1).end-start;
 const parts=pieces.map(({source,start:seek},i)=>({
  name:path.basename(source.file),seek,origin:source.radar.origin-start,streams:packets[i].streams
 }));
 for(const s of parts[0].streams)s.offset=parts[0].origin;
 for(let i=1;i<parts.length;i++){
  const a=parts[i-1],b=parts[i];
  const v=seam(a.streams[0],b.streams[0],b.origin-a.streams[0].offset,.035);
  const audio=seam(a.streams[1],b.streams[1],v.delta,.0011);
  for(const [k,match] of [v,audio].entries()){
   a.streams[k].stop=match.at;
   b.streams[k].offset=a.streams[k].offset+match.delta;
  }
  ensure(Math.abs(b.streams[0].offset-b.streams[1].offset)<.0011);
 }
 // The concat demuxer stops *all* streams at the first outpoint. Separate
 // manifests avoid dropping AAC priming or repeating packets at a B frame.
 const lists=[0,1].map(track=>{
  const lines=[],expected=[];
  for(const [i,p] of parts.entries()){
   const next=parts[i+1],s=p.streams[track];
   const end=next?s.rows[s.stop].dts-.000002:total-s.offset;
   ensure(end>p.seek);
   lines.push('file '+p.name,'inpoint '+seconds(p.seek),'outpoint '+seconds(end));
   if(next)lines.push('duration '+seconds(next.streams[track].offset+next.seek-s.offset-p.seek));
   for(const r of s.rows){
    if(r.dts>=end)break;
    expected.push({...r,dts:r.dts+s.offset,pts:r.pts+s.offset});
   }
  }
  return {list:lines.join('\n')+'\n',expected};
 });
 return {lists,total};
}
function verify(got,expected,total,frame){
 // An MP4 edit list hides the partial opening frame and may omit part of
 // the negative AAC pre-roll. Every playable packet must still be present,
 // in order, with the same hash and a single constant clock adjustment.
 const n=expected.length-got.rows.length;
 ensure(n>=0&&(!n||!frame&&expected[n-1].pts+expected[n-1].length<0));
 const shift=got.rows[0].pts-expected[n].pts;
 ensure(Math.abs(shift)<=frame+got.tick*2);
 let end=0;
 for(const [i,r] of got.rows.entries()){
  const e=expected[n+i];
  ensure(r.hash===e.hash&&Math.abs(r.pts-e.pts-shift)<=got.tick*2&&
   Math.abs(r.dts-e.dts-shift)<=got.tick*2);
  if(i)ensure(r.dts-got.rows[i-1].dts<=Math.max(.05,frame*2.5));
  end=Math.max(end,r.pts+r.length);
 }
 ensure(got.rows[0].pts<=.055&&end>=total-.011&&end<=total+Math.max(.05,frame*5));
}

async function assemble(pieces,output,signal,check=()=>{}){
 signal?.throwIfAborted();
 ensure(Array.isArray(pieces)&&pieces.length>=2&&path.isAbsolute(output)&&path.extname(output)==='.mp4');
 try{
  await fs.lstat(output);
  throw Object.assign(Error('Het doelbestand bestaat al.'),{code:'EEXIST'});
 }catch(error){if(error.code!=='ENOENT')throw error}
 const first=pieces[0].source,folder=path.dirname(first.file);
 let bytes=0;
 for(const [i,{source:s,start,end}] of pieces.entries()){
  const r=s.radar,previous=pieces[i-1];
  ensure(path.isAbsolute(s.file)&&path.dirname(s.file)===folder&&/^[a-zA-Z0-9_-][a-zA-Z0-9_.-]*\.mp4$/i.test(path.basename(s.file))&&
   ['vod','streamId','date','group','format'].every(k=>r[k]===first.radar[k])&&
   [r.origin,r.mediaEnd,start,end,s.media.duration].every(Number.isFinite)&&r.origin>=0&&start>=0&&end>start&&
   r.origin+end<=r.mediaEnd+.000001&&r.mediaEnd<=r.origin+s.media.duration+.001);
  if(previous){
   const prev=previous.source.radar;
   ensure(r.origin>prev.origin&&prev.mediaEnd-r.origin>=2&&
    Math.abs(prev.origin+previous.end-r.origin-start)<.00001);
  }
  compatible(s.media,first.media);
  bytes+=await original(s);
 }
 check(bytes);
 const packets=[];
 for(const {source:s,start,end} of pieces){
  const info=await media.probe(s.file,signal);
  compatible(info,first.media);
  ensure(Math.abs(info.duration-s.media.duration)<.011);
  const report=await inspect(s.file,signal,['-ss',seconds(start),'-t',seconds(end-start+2)]);
  ensure(!packets.length||report.header===packets[0].header);
  packets.push(report);
 }
 const {lists,total}=plan(pieces,packets);
 signal?.throwIfAborted();
 const dir=await fs.mkdtemp(path.join(path.dirname(output),'.callback-'));
 const temp=path.join(dir,'source.mp4'),files=[];
 try{
  const inputs=[];
  for(const {list} of lists){
   const file=path.join(folder,randomUUID()+'.ffconcat');
   await fs.writeFile(file,list,{flag:'wx'});
   files.push(file);
   inputs.push('-protocol_whitelist','file','-f','concat','-safe','1','-auto_convert','0','-i',file);
  }
  check(bytes);
  await media.run(['-n','-v','error','-xerror','-copyts',...inputs,'-map','0:V:0','-map','1:a:0',
   '-c','copy','-map_chapters','-1','-avoid_negative_ts','disabled','-movie_timescale','1000000',
   '-use_editlist','1',temp],undefined,undefined,folder,signal,true);
  const written=await stamp(temp);
  const info=await media.probe(temp,signal);
  compatible(info,first.media);
  ensure(info.duration>=total-.011&&info.duration<=total+.25);
  const result=await inspect(temp,signal);
  ensure(result.header===packets[0].header);
  verify(result.streams[0],lists[0].expected,total,1/info.fps);
  verify(result.streams[1],lists[1].expected,total,0);
  check();
  for(const {source} of pieces)await original(source);
  ensure(written===await stamp(temp),changed);
  signal?.throwIfAborted();
  await fs.link(temp,output);
  return info;
 }finally{
  for(const file of [...files,temp])await fs.unlink(file).catch(()=>{});
  await fs.rmdir(dir).catch(()=>{});
 }
}
module.exports={assemble};
