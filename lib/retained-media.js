'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const {createHash}=require('node:crypto');
const {isDeepStrictEqual}=require('node:util');
const media=require('./media');

const tracks=['-map','0:V:0','-map','0:a:0?'];
const packetOutput=['-f','framehash','pipe:1'];
const seconds=n=>n.toFixed(6);
function check(condition,message='Beeld of geluid wijkt af van het origineel.'){
 if(!condition)throw Error(message);
}
async function stamp(file){
 const s=await fs.lstat(file,{bigint:true});
 check(s.isFile()&&s.size>0n,'Ongeldig videobestand.');
 return [s.dev,s.ino,s.size,s.mtimeNs,s.ctimeNs].join(':');
}
function sameMedia(a,b){
 return a&&a.width===b.width&&a.height===b.height&&a.sar===b.sar&&a.audio===b.audio&&
  a.format===b.format&&a.startTime===b.startTime;
}

// Digest each stream independently. MP4 interleaving may change, but packet
// order, PTS, DTS, duration, byte length, hash and codec parameters may not.
function manifest(data,audio){
 const rows=Array.from({length:audio?2:1},()=>({hash:createHash('sha256'),count:0}));
 const text=data.toString('utf8');
 check(/^#hash: SHA256\r?$/m.test(text));
 for(const [line] of text.matchAll(/[^\r\n]+/g)){
  if(line.startsWith('#')){
   const header=/^#(tb|media_type|codec_id|dimensions|sar|sample_rate|channel_layout_name|extradata) (\d+)[:,]\s*(.+)$/.exec(line);
   if(!header)continue;
   const row=rows[+header[2]];
   check(row);
   if(header[1]==='tb'){
    const [n,d]=header[3].split('/').map(Number);
    check(n>0&&d>0&&Number.isSafeInteger(n)&&Number.isSafeInteger(d));
    row.tick=n/d;
   }
   if(header[1]==='codec_id')row.codec=header[3];
   row.hash.update(line+'\n');
   continue;
  }
  const parsed=/^([01]),\s*(-?\d+),\s*(-?\d+),\s*(\d+),\s*(\d+),\s*([0-9a-f]{64})(?:,|$)/.exec(line);
  check(parsed);
  const row=rows[+parsed[1]],dts=+parsed[2],pts=+parsed[3],duration=+parsed[4],size=+parsed[5];
  check(row?.tick&&[dts,pts,duration,size].every(Number.isSafeInteger)&&duration>0&&size>0);
  if(!row.count){row.first=pts*row.tick;row.decodeStart=dts*row.tick;row.firstHash=parsed[6]}
  row.end=Math.max(row.end??0,(pts+duration)*row.tick);
  row.count++;
  row.hash.update([dts,pts,duration,size,parsed[6]].join(',')+'\n');
 }
 for(const row of rows){
  check(row.count&&row.codec&&row.end>0,'Ontbrekende of onleesbare beeld- of geluidsstroom.');
  row.sha256=row.hash.digest('hex');
  delete row.hash;
 }
 return {video:rows[0],audio:rows[1]??null};
}
async function inspect(args,audio,signal,limit=32*1024**2){
 signal?.throwIfAborted();
 const {data}=await media.run(['-v','error','-xerror',...args,...packetOutput],undefined,limit,undefined,signal);
 signal?.throwIfAborted();
 return manifest(data,audio);
}

async function verifySamples(file,copy,first,start,end,audio,signal){
 // Seek both decoders on the same tenth-second grid (whole audio samples
 // at 44.1 and 48 kHz). Compare native pictures and every channel as PCM.
 const offsets=new Set([start,(start+end)/2,end-.4].map(t=>Math.max(0,Math.floor((t-first)*10)/10)));
 const decode=(input,at)=>inspect(['-ss',seconds(at),'-i',input,...tracks,'-t','0.5',
  '-c:v','rawvideo','-enc_time_base:v','demux','-fps_mode','passthrough',
  '-c:a','pcm_f32le'],audio,signal,1024**2);
 const samples=[];
 for(const offset of offsets){
  const original=await decode(file,first+offset);
  const retained=await decode(copy,offset);
  check(isDeepStrictEqual(original,retained),'Gedecodeerde controle wijkt af van de bron.');
  samples.push({at:first+offset,video:original.video.sha256,audio:original.audio?.sha256??null});
 }
 return samples;
}

// The caller decides which downloads may be reduced. This function only
// creates a new, checked file. It never replaces a path or unlinks a source.
async function retainMedia({file,output,start,end,media:info,signal}){
 signal?.throwIfAborted();
 check(typeof file==='string'&&typeof output==='string'&&path.extname(output).toLowerCase()==='.mp4'&&
  path.resolve(file)!==path.resolve(output),'Kies een nieuw MP4-bestand.');
 check([start,end].every(Number.isFinite)&&start>=0&&start<end&&end<=info?.duration+1e-6,
  'Ongeldige grenzen voor het te bewaren fragment.');
 try{
  await fs.lstat(output);
  throw Object.assign(Error('Het doelbestand bestaat al.'),{code:'EEXIST'});
 }catch(e){if(e.code!=='ENOENT')throw e}
 const identity=await stamp(file);
 const source=await media.probe(file,signal);
 check(sameMedia(info,source)&&Math.abs(info.duration-source.duration)<.011&&source.startTime===0&&
  source.format==='video/mp4'&&source.streams.videoCount===1&&source.streams.audioCount<=1&&
  !source.streams.attachedPictures&&!source.streams.subtitleCount,'De bron heeft geen eenduidige MP4-tijdlijn.');
 // A copy seek returns the preceding random-access packet. Its presentation
 // timestamp, not its decode timestamp, defines zero for all local edits.
 const keyframe=async at=>(await inspect(['-copyts','-start_at_zero','-ss',seconds(at),
  '-i',file,'-map','0:V:0','-c','copy','-frames:v','1'],false,signal,64*1024)).video;
 const key=await keyframe(Math.max(0,start-.25));
 const first=key.first;
 check(first>=0&&first<=start,'Geen bruikbaar sleutelbeeld voor het fragment.');
 // Stopping arbitrarily in decode order can strand a future reference
 // without the preceding B frames. End on a complete group instead. Stop
 // video at the next key's DTS and audio at its PTS, using separate bounds.
 let next;
 for(const gap of [.8,2.5,8,30]){
  if(end+gap>=source.duration)break;
  const candidate=await keyframe(end+gap);
  if(candidate.first>=end+.5&&candidate.decodeStart>end){next=candidate;break}
 }
 const tail=!next;
 check(next||source.duration-end<=30,'Geen betrouwbaar einde voor dit venster gevonden.');
 const input=until=>['-ss',seconds(first),...(until?['-t',seconds(until-first)]:[]),'-i',file];
 const separate=source.audio&&next&&next.first!==next.decodeStart;
 const inputs=[...input(next?.decodeStart),...(separate?input(next.first):[])];
 const copyArgs=['-map','0:V:0',...(source.audio?['-map',separate?'1:a:0':'0:a:0']:[]),'-c','copy'];
 const dir=await fs.mkdtemp(path.join(path.resolve(path.dirname(output)),'.retain-'));
 const temp=path.join(dir,'part.mp4');
 try{
  // The second muxer receives the same shifted packets as the MP4 muxer.
  // Keeping negative decode timestamps preserves B frames and audio preroll.
  const original=await inspect(['-n',...inputs,...copyArgs,
   '-map_chapters','-1','-avoid_negative_ts','disabled','-movie_timescale','1000000','-use_editlist','1',
   temp,...copyArgs],source.audio,signal);
  check(original.video.first===0&&original.video.firstHash===key.firstHash,'Het sleutelbeeld is verschoven.');
  const written=await stamp(temp);
  const result=await media.probe(temp,signal);
  check(sameMedia(result,source),'De bewaarde video heeft andere sporen of afmetingen.');
  const packets=await inspect(['-copyts','-start_at_zero','-i',temp,...tracks,'-c','copy'],source.audio,signal);
  check(isDeepStrictEqual(packets,original),'Pakketten of tijdcodes zijn gewijzigd.');
  const duration=Math.max(packets.video.end,packets.audio?.end??0);
  check(Math.abs(result.duration-duration)<.011,'De duur van de bewaarde video wijkt af.');
  // The bundled probe reports centiseconds. Use the packet clock for edits
  // and honour the original rounded duration when the complete tail survived.
  const stop=first+duration;
  if(tail)check(Math.abs(stop-source.duration)<.011,'De laatste bronpakketten ontbreken.');
  result.duration=tail?source.duration-first:duration;
  check(first+result.duration>=end-1e-6,'Het bewaarde fragment is te kort.');
  // A complete last AAC/Opus packet can cross the last frame boundary.
  // Do not mistake a longer silent or pictureless extension for coverage.
  if(packets.audio)check(Math.abs(packets.video.end-packets.audio.end)<=1/(source.fps||30)+.03,
   'De bewaarde beeld- en geluidssporen lopen niet gelijk.');
  for(const row of [packets.video,packets.audio].filter(Boolean)){
   const pad=tail?Math.max(.011,1/(source.fps||30))+.005:1e-6;
   check(row.first<=start-first+1e-6&&first+row.end>=end-pad,'Een beeld- of geluidsspoor is te kort.');
  }
  const decoded=await verifySamples(file,temp,first,start,end,source.audio,signal);
  check(identity===await stamp(file)&&written===await stamp(temp),'Bestand gewijzigd tijdens de controle.');
  signal?.throwIfAborted();
  // The link is the publish point. It also refuses a target created during
  // verification. Staging in the same directory keeps this on one volume.
  await fs.link(temp,output);
  return {start:first,end:first+result.duration,media:result,
   proof:{version:1,method:'stream-copy',requested:{start,end},packets,decoded}};
 }finally{
  await fs.unlink(temp).catch(()=>{});
  await fs.rmdir(dir).catch(()=>{});
 }
}
module.exports={retainMedia};
