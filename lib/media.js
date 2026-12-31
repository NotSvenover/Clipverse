const { spawn } = require('node:child_process');
const {ffmpegFailure} = require('./task-recovery');
const path = require('node:path');
const fs = require('node:fs/promises');
const syncfs = require('node:fs');
const crypto = require('node:crypto');
const {captionsFor,safeZone,goldTitle,titleBands,stageTitle}=require('./short-captions');
const av1=require('./media-av1');
const ffmpeg = path.join(__dirname,'..','data','tools','ffmpeg.exe');
function scratchDirectory(){
  const root=path.join(__dirname,'..');
  const testRun=process.env.CLIPVERSE_TEST_RUN;
  return /^[a-z0-9-]+$/.test(testRun||'')?path.join(root,'test-output',testRun,'api','tmp'):path.join(root,'data','tmp');
}

let runtime={};
function configure(options){
 const previous=runtime;
 runtime=options;
 return ()=>{if(runtime===options)runtime=previous};
}
// Keep automatic feature extraction (including thumbnails, waveforms and
// speech) on the same tracks as the editor. Do not change deliberate mappings,
// generated inputs or caller-defined multi-input filter graphs.
function analysisTracks(args){
 const input=args.indexOf('-i');
 if(input<0||input!==args.lastIndexOf('-i')||args.includes('-map')||args.includes('-filter_complex')||
    args.includes('-filter_complex_script')||args.includes('-filter_script:v'))return args;
 const audio=args.includes('-vn'),video=args.includes('-an')||args.includes('-frames:v')||args.includes('rawvideo');
 if(audio===video)return args;
 return [...args.slice(0,input+2),'-map',audio?'0:a:0':'0:V:0',...args.slice(input+2)];
}
function run(...args){return execute(ffmpeg,...args)}
// Use the caller's single reusable frame. Awaiting paint also bounds
// the decoder when PNG encoding or the disk cannot keep up.
async function runFrames(args,frame,count,paint,signal){
  const limit=frame.length*count;
  if(!(frame instanceof Uint8ClampedArray)||!frame.length||!Number.isSafeInteger(count)||count<=0||limit>256*1024*1024)
    throw Error('Ongeldige grootte van de videobeelden.');
  let filled=0,index=0;
  async function consume(stream){
    for await(const chunk of stream){
      for(let pos=0;pos<chunk.length;){
        signal?.throwIfAborted();
        if(index>=count)throw Error('Meer videobeelden dan verwacht.');
        const n=Math.min(frame.length-filled,chunk.length-pos);
        frame.set(chunk.subarray(pos,pos+n),filled);
        filled+=n;pos+=n;
        if(filled===frame.length){await paint(index++);filled=0;}
      }
    }
  }
  try{
    await run(args,undefined,limit,undefined,signal,false,undefined,consume);
  }catch(error){
    if(index||filled||!['EPERM','EACCES'].includes(error.code)||!error.syscall?.startsWith('spawn'))throw error;
    const {data}=await run(args,undefined,limit,undefined,signal);
    await consume([data]);
  }
  if(index!==count||filled)throw Error('Het momentbeeld is onvolledig.');
}
// Paired, offline 1 Hz analysis. Share the GPU slot with the bundled
// sequence decoder, never use the external executable for rendering.
let decoderBusy=false,decoderFailed=false,archiveDecoderFailed=false;
function runAnalysis(args,request){
  const {file,aux,signal,onBytes}=request;
  const input=args.indexOf('-i');
  if(input<0||input!==args.lastIndexOf('-i')||args[input+1]!==file||
     path.dirname(aux)!==scratchDirectory()||!/^[a-f0-9-]{36}\.raw$/.test(path.basename(aux))||!args.includes(aux))
    throw Error('Ongeldige tijdelijke beeldanalyse.');
  const archive=request.archive===true&&request.info?.canRemux===true;
  const hardware=!decoderBusy&&!(archive?archiveDecoderFailed:decoderFailed)&&av1.acceleratedArgs(args,request,runtime.analysisMode?.());
  const trial=hardware?async binary=>{
    try{
      const result=await execute(binary,hardware,undefined,undefined,undefined,signal,false,onBytes);
      if(!/Video: wrapped_avframe|Video: rawvideo/i.test(result.log)||/hardware frame transfer failed|error while decoding|error submitting|corrupt decoded frame/i.test(result.log))
        throw Error('Onvolledige hardwaredecodering.');
      return result;
    }catch(error){
      if(!signal?.aborted&&error?.name!=='AbortError'&&error?.code!=='CLIPVERSE_STORAGE'){
        if(archive)archiveDecoderFailed=true;
        else decoderFailed=true;
      }
      throw error;
    }
  }:undefined;
  if(trial)decoderBusy=true;
  if(archive&&trial){
    const select=async()=>await av1.archiveVerified(request,probe)?ffmpeg:undefined;
    return av1.decode(request,probe,binary=>binary?trial(binary):run(args,undefined,undefined,undefined,signal,false,onBytes),
      select).finally(()=>{decoderBusy=false});
  }
  return av1.decode(request,probe,binary=>{
    if(!binary)return run(args,undefined,undefined,undefined,signal,false,onBytes);
    const av1Args=[...args.slice(0,input),'-c:v','libdav1d',...args.slice(input)];
    return execute(binary,av1Args,undefined,undefined,undefined,signal,false,onBytes);
  },undefined,trial).finally(()=>{if(trial)decoderBusy=false});
}
// Only these two bounded portrait reads accept fractional AV1 seeks. Keep
// the original independent clocks. No scripts or additional output paths.
function runPortrait({file,info,start,end,kind,width,height,count,signal},override){
  const length=end-start;
  if(![start,end].every(Number.isFinite)||start<0||length<=0)throw Error('Ongeldig beeldvenster.');
  let args,expected,limit;
  if(kind==='faces'&&length<=60.000001&&[width,height].every(n=>Number.isInteger(n)&&n>=96&&n<=384)){
    const frame=width*height*3;
    expected=Math.round(length*4)*frame;
    limit=(Math.ceil(length*4)+1)*frame;
    args=['-ss',String(start),'-i',file,'-t',String(length),'-vf',
      'fps=4:start_time=0,scale='+width+':'+height,'-pix_fmt','bgr24','-an','-f','rawvideo','pipe:1'];
  }else if(kind==='edges'&&Number.isInteger(count)&&count>0&&count*192*108<=48*1024**2){
    const clock=require('./montage-clock');
    expected=limit=count*192*108;
    args=['-vf','scale=192:108:flags=area','-an','-frames:v',String(count),
      '-fps_mode','passthrough','-pix_fmt','gray','-f','rawvideo','pipe:1'];
    clock.alignSource(args,{start,end});
    args=[...clock.input(file,start),...args];
  }else throw Error('Ongeldige portretanalyse.');
  if(override)return override(args,undefined,limit,undefined,signal);
  return av1.decodePortrait({file,info,start,length,expected,signal},probe,binary=>{
    if(!binary)return run(args,undefined,limit,undefined,signal);
    const input=args.indexOf('-i');
    const accelerated=[...args.slice(0,input),'-c:v','libdav1d',...args.slice(input)];
    return execute(binary,accelerated,undefined,limit,undefined,signal);
  });
}
async function execute(binary,args,onLine,maxBytes=256*1024*1024,cwd,signal,generatedInput=false,onBytes,consume){
  signal?.throwIfAborted();
  runtime.check?.();
  if(generatedInput!==true)args=analysisTracks(args);
  let input=0;
  const threads=runtime.threads?.();
  const threaded=args.flatMap(a=>{
    if(a!=='-i')return [a];
    const decode=threads?['-threads',String(threads),a]:[a];
    if(generatedInput===true)return decode;
    const formats=(Array.isArray(generatedInput)?generatedInput[input++]:generatedInput)||'mov,matroska,webm,avi';
    return ['-protocol_whitelist','file,pipe','-format_whitelist',formats,...decode];
  });
  const command=['-hide_banner','-nostdin'];
  if(threads){
    command.push('-filter_threads',String(threads),'-filter_complex_threads',String(threads));
    threaded.splice(Math.max(0,threaded.length-1),0,'-threads',String(threads));
  }
  const options={windowsHide:true,cwd};
  if(binary!==ffmpeg){
    const {SystemRoot,TEMP,TMP}=process.env;
    options.cwd=path.join(SystemRoot||'C:\\Windows','System32');
    options.env={SystemRoot,TEMP,TMP,PATH:options.cwd};
  }
  const temp=scratchDirectory();
  syncfs.mkdirSync(temp,{recursive:true});
  const base=path.join(temp,crypto.randomUUID()),out=base+'.out',err=base+'.err';
  let child,outFd,errFd,watch,failure;
  const abort=()=>{child.stdout?.destroy();child.kill();};
  const fail=error=>{failure??=error;abort();};
  try{
    // Keep descriptor capture for hosts that deny anonymous pipes.
    if(!consume)outFd=syncfs.openSync(out,'w');
    errFd=syncfs.openSync(err,'w');
    options.stdio=['ignore',outFd??'pipe',errFd];
    child=spawn(binary,command.concat(threaded),options);
    const closed=new Promise(resolve=>{
      child.on('error',error=>{failure??=error;});
      child.once('close',resolve);
    });
    signal?.addEventListener('abort',abort,{once:true});
    watch=setInterval(()=>{
      try{
        runtime.check?.();
        // Windows file size can be stale by path until the child closes.
        if(consume)return;
        const size=syncfs.fstatSync(outFd).size;
        if(size>maxBytes)child.kill();
        else if(size>0)onBytes?.(size);
      }catch(error){fail(error);}
    },500);
    const reading=child.stdout&&consume?.(child.stdout).catch(fail);
    const code=await closed;
    if(reading)await reading;
    signal?.throwIfAborted();
    if(failure)throw failure;
    const size=consume?0:syncfs.fstatSync(outFd).size;
    const log=syncfs.readFileSync(err,'utf8').slice(-200000);
    onLine?.(log);
    if(code!==0||size>maxBytes)throw ffmpegFailure(code,log,size,maxBytes);
    const data=size?await fs.readFile(out):Buffer.alloc(0);
    signal?.throwIfAborted();
    return {data,log};
  }finally{
    signal?.removeEventListener('abort',abort);
    clearInterval(watch);
    for(const fd of [outFd,errFd])if(fd!==undefined)syncfs.closeSync(fd);
    if(outFd!==undefined)syncfs.rmSync(out,{force:true});
    if(errFd!==undefined)syncfs.rmSync(err,{force:true});
  }
}
// Chromium assumes Rec.601 for untagged SD H.264 and Rec.709 after scaling to
// HD. Carry the original interpretation across that boundary. Be conservative
// with old or ambiguous metadata, rotations, explicit tags and HDR sources.
function plainSdVideo(log){
  const input=log.split('Output #0')[0];
  const streams=input.match(/^\s*Stream #0:\d+.*?: Video: .+$/gm);
  if(streams?.length!==1)return false;
  const match=streams[0].match(/: Video: h264\b.*?, yuv420p(?:\(progressive\))?, \d+x(\d+)\b/);
  return !!match&&Number(match[1])<720&&!/rotation of|DOVI|HDR|mastering display|content light|smpte2084|bt2020|arib-std-b67/i.test(input);
}
const invalidVideo=()=>Error('Bestand heeft geen leesbare video met eindige duur. Een hoesafbeelding is geen videobeeld.');
const streamVersion=2;
const tracks=['-map','0:V:0','-map','0:a:0?'];
// Some containers include a positive clock origin in their advertised duration.
// Others already report elapsed time. Inspect the final selected packets on
// the same zero-based timeline used by the browser copy. No frames are decoded.
async function elapsedDuration(file,advertised,startTime,signal){
 if(!(startTime>0))return advertised;
 const seeks=new Set([advertised,advertised-startTime].filter(t=>t>0).map(t=>Math.max(0,t-1)));
 for(const seek of seeks){
  // An output -frames limit can drop the last audio packet when video ends
  // earlier. Bound the collected timestamp report by bytes instead.
  const {data}=await run(['-v','error','-copyts','-start_at_zero','-ss',String(seek),'-i',file,...tracks,
   '-c','copy','-f','framecrc','pipe:1'],undefined,1024*1024,undefined,signal);
  const ticks=[];
  let video=false;
  let end=0;
  for(const line of data.toString('utf8').split(/\r?\n/)){
   const base=/^#tb (\d+): (\d+)\/(\d+)/.exec(line);
   if(base){ticks[+base[1]]=Number(base[2])/Number(base[3]);continue}
   if(!/^[01],/.test(line))continue;
   const [id,,pts,length]=line.split(',',4).map(Number);
   if(id===0)video=true;
   const time=(pts+length)*ticks[id];
   if(Number.isFinite(time))end=Math.max(end,time);
  }
  if(end>0&&video)return Math.round(end*1e6)/1e6;
 }
 throw Error('De speelduur van deze opname met vertraagde start is niet betrouwbaar vast te stellen.');
}
async function probe(file,signal) {
  return (await inspectTracks(file,signal)).info;
}
async function inspectTracks(file,signal) {
  let log;
  try{
    ({log}=await run(['-i',file,...tracks,'-t','0','-f','null','-'],undefined,undefined,undefined,signal));
  }catch(error){
    if(/Stream map '0:V:0' matches no streams/.test(error.message))throw invalidVideo();
    throw error;
  }
  // The actual FFmpeg mapping decides the input indices. Its output lines
  // describe decoded streams and must never supply source dimensions or SAR.
  const [input,mapping='']=log.split(/^Stream mapping:\s*$/m);
  const lines=[...input.matchAll(/^  Stream #0:(\d+)\S*?: (Video|Audio|Subtitle|Data|Attachment): (.+)$/gm)];
  const chosen=out=>{
    const id=mapping.match(new RegExp('^  Stream #0:(\\d+) -> #0:'+out+'\\b','m'))?.[1];
    return lines.find(row=>row[1]===id);
  };
  const video=chosen(0),audio=chosen(1);
  const d=/^  Duration: (\d+):(\d+):([\d.]+)(?:,\s+start:\s*(-?[\d.]+))?/m.exec(input);
  const v=video?.[2]==='Video'&&/\s([1-9]\d{0,4})x([1-9]\d{0,4})\b/.exec(video[3]);
  const advertised=d&&(+d[1]*3600 + +d[2]*60 + +d[3]),startTime=Number(d?.[4]??0);
  if(!v||!(advertised>0)||!Number.isFinite(advertised)||!Number.isFinite(startTime))throw invalidVideo();
  const duration=await elapsedDuration(file,advertised,startTime,signal);
  const videos=lines.filter(row=>row[2]==='Video');
  const attachedPictures=videos.filter(row=>/\((?:attached pic|timed thumbnails|still image)\)/i.test(row[3])).length;
  const streams={version:streamVersion,video:+video[1],audio:audio?+audio[1]:null,videoCount:videos.length-attachedPictures,
    audioCount:lines.filter(row=>row[2]==='Audio').length,subtitleCount:lines.filter(row=>row[2]==='Subtitle').length,attachedPictures};
  if((audio&&audio[2]!=='Audio')||(!audio&&streams.audioCount))throw Error('Het eerste audiospoor is niet leesbaar.');
  const section=input.slice(video.index,lines[lines.indexOf(video)+1]?.index);
  const sar=/SAR (\d+):(\d+)/.exec(video[3]);
  const rotation=Math.abs(Number(/rotation of (-?[\d.]+) degrees/.exec(section)?.[1]||0))%180;
  const rotated=rotation>89&&rotation<91;
  const fps=Number(video[3].match(/([\d.]+) fps(?:,|\s|$)/)?.[1])||null;
  const format=/Input #0, matroska,webm/.test(input)?'video/webm':/Input #0, avi/.test(input)?'video/x-msvideo':'video/mp4';
  const needsProxy=startTime>0||videos.length!==1||streams.audioCount>1||streams.subtitleCount>0||
    !/^(h264|vp9|vp8|av1)\b/.test(video[3])||Boolean(audio&&!/^(aac|opus|vorbis|mp3)\b/.test(audio[3]));
  const canRemux=/^h264\b.*?, yuv420p\b/.test(video[3])&&(!audio||/^aac\b/.test(audio[3]));
  const info={fps,format,streams,plainSdVideo:plainSdVideo(input),needsProxy,startTime,canRemux,
    sar:sar&&+sar[1]&&+sar[2]?(rotated?+sar[2]/+sar[1]:+sar[1]/+sar[2]):1,
    duration,width:+v[rotated?2:1],height:+v[rotated?1:2],audio:Boolean(audio)};
  av1.record(info,file,video[3],section,mapping);
  return {info,video:video[3],section,mapping};
}
let sequenceFailed=false;
async function trySequence(clip,source,signal,encode){
  if(clip.storyEdit?.chapter!=='sequence'||decoderBusy||decoderFailed||sequenceFailed)return;
  const sequence=require('./sequence-av1');
  const enabled=()=>sequence.enabled(runtime.mode?.(),runtime.analysisMode?.());
  if(!enabled()||!sequence.candidate(clip,source))return;
  decoderBusy=true;
  try{
    const info=await sequence.attempt(clip,source,signal,enabled,inspectTracks,encode);
    if(info===false)sequenceFailed=true;
    else return info;
  }finally{decoderBusy=false}
}
async function browserCopy(file,target,info,signal,forceTranscode=false){
 const remux=info.needsProxy&&info.canRemux&&!forceTranscode;
 const output=['-map_chapters','-1','-movflags','+faststart',target];
 if(remux){
  try{
   await run(['-y','-copyts','-start_at_zero','-i',file,...tracks,'-c','copy',...output],undefined,undefined,undefined,signal);
   const copy=await probe(target,signal);
   if(!copy.needsProxy&&copy.audio===info.audio&&Math.abs(copy.duration-info.duration)<.15&&
     copy.width===info.width&&copy.height===info.height&&Math.abs(copy.sar-info.sar)<.0001)return 'remux';
  }catch(error){
   signal?.throwIfAborted();
   if(error.code==='CLIPVERSE_STORAGE'||/no space left|disk full|permission denied/i.test(error.message))throw error;
  }
 }
 await run(['-y','-i',file,...tracks,'-vf','scale=trunc(iw/2)*2:trunc(ih/2)*2','-pix_fmt','yuv420p',
  '-c:v','libx264','-preset','veryfast','-threads','3','-c:a','aac',...output],undefined,undefined,undefined,signal);
 if(info.startTime>0){
  const copy=await probe(target,signal);
  if(copy.needsProxy||copy.audio!==info.audio||Math.abs(copy.duration-info.duration)>.25)
   throw Error('De tijdlijn van de afspeelkopie wijkt af van het origineel.');
 }
 return 'transcode';
}
function audioFeatures(buffer) {
  const samples = new Float32Array(buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength));
  const levels = [];
  for (let i = 0; i < samples.length; i += 16000) {
    let sum = 0; const n = Math.min(16000, samples.length - i);
    for (let j = 0; j < n; j++) sum += samples[i+j] ** 2;
    levels.push(Math.sqrt(sum / n));
  }
  return { samples, levels };
}
function visualFeatures(data) {
  const frameSize = 64 * 36, values = []; let previous;
  for (let i = 0; i + frameSize <= data.length; i += frameSize) {
    const frame = data.subarray(i, i + frameSize); let diff = 0;
    if (previous) for (let j = 0; j < frameSize; j++) diff += Math.abs(frame[j] - previous[j]);
    values.push(diff / frameSize / 255); previous = frame;
  }
  return values;
}
function overlap(a,b) { return Math.max(0, Math.min(a.end,b.end)-Math.max(a.start,b.start)) / Math.min(a.end-a.start,b.end-b.start); }
function selectCandidates(levels, visuals, segments, duration, target=30, threshold=25, semantics=[],{startLimit=0,endLimit=duration,limit=8,contextual=false}={}) {
  const mean = levels.reduce((a,b)=>a+b,0)/Math.max(1,levels.length);
  const sd = Math.sqrt(levels.reduce((a,b)=>a+(b-mean)**2,0)/Math.max(1,levels.length));
  const candidates = [];
  for(let t=1;t<duration;t++) {
    if(t<startLimit || t>endLimit)continue;
    const energy = levels[t] || 0, change = Math.abs(energy-(levels[t-1]||0));
    const audio = Math.min(100, Math.max(0,(energy-mean)/(sd||1)*25+change/(mean||1)*20));
    const visual = Math.min(100,(visuals[t]||0)*500);
    const semantic=semantics.find(s=>s.start<=t&&s.end>t);
    if (audio < 25 && visual < 20 && (semantic?.score||0)<35) continue;
    let start = Math.max(0,t-target*.35), end=Math.min(duration,start+target);
    const before = segments.find(s=>s.start<=start && s.end>=start);
    const after = segments.find(s=>s.start<=end && s.end>=end);
    if(before) start=before.start; if(after) end=after.end;
    if(contextual){
      const setup=segments.filter(s=>s.start>=Math.max(0,start-5)&&s.start<=start+1&&s.end<t).at(0);
      if(setup)start=Math.max(0,setup.start-.16);
      const reaction=segments.find(s=>s.start>=end-.25&&s.start<=end+2&&s.end<=end+6&&s.end>t+2);
      if(reaction)end=reaction.end;
      const last=segments.filter(s=>s.start<end&&s.end>t).at(-1);
      if(last && last.end>=end-4 && last.end>=t+2){
        const next=segments.find(s=>s.start>=last.end&&s!==last);
        end=Math.min(duration,last.end+.25,next?.start??Infinity);
      }
      // Trim quiet lead/tail only outside known speech and away from the highlight.
      const first=segments.find(s=>s.end>start);
      const quiet=index=>index>=0&&index<levels.length&&levels[index]<.005&&(visuals[index]||0)<.025;
      while(end-start>15 && start<t-5 && (!first || start+1<first.start) && quiet(Math.floor(start)))start+=1;
      const lastSpoken=segments.filter(s=>s.start<end).at(-1);
      while(end-start>15 && end>t+4 && (!lastSpoken || end-1>lastSpoken.end+.2) && quiet(Math.ceil(end)-1))end-=1;
      const crossingStart=segments.find(s=>s.start<start&&s.end>start);
      const crossingEnd=segments.find(s=>s.start<end&&s.end>end);
      if(crossingStart)start=crossingStart.start;
      if(crossingEnd)end=Math.min(duration,crossingEnd.end);
    }
    if(end-start>120)continue;
    const speech=segments.filter(s=>s.start<end&&s.end>start);
    const context=speech.length ? Math.min(100, speech.reduce((a,s)=>a+s.end-s.start,0)/(end-start)*100) : null;
    const score=Math.round(semantic?audio*.3+visual*.25+semantic.score*.45:audio*.55+visual*.45);
    if(score<threshold) continue;
    candidates.push({start,end,score,components:{audioChange:Math.round(audio),visualChange:Math.round(visual),semanticSimilarity:semantic?Math.round(semantic.score):null,speechCoverage:context===null?null:Math.round(context)},semantic:semantic||null,explanation:`Audioverandering ${Math.round(audio)}/100 en beeldverandering ${Math.round(visual)}/100 rond ${t}s.${semantic?` Transcriptgelijkenis met thema '${semantic.theme}': ${semantic.similarity.toFixed(3)} (cosinus).`:' Geen semantische analyse beschikbaar.'} Dit bewijst geen humor of viraliteit.`,captions:speech.map(s=>({...s})),peak:t});
  }
  const selected=[];
  for(const c of candidates.sort((a,b)=>b.score-a.score)) if(!selected.some(s=>overlap(s,c)>.35)) selected.push(c);
  return selected.slice(0,limit);
}
function assTime(s) { const cs=Math.round(Math.max(0,s)*100); return `${Math.floor(cs/360000)}:${String(Math.floor(cs/6000)%60).padStart(2,'0')}:${String(Math.floor(cs/100)%60).padStart(2,'0')}.${String(cs%100).padStart(2,'0')}`; }
function captionText(segment,start,end){
  const clean=text=>text.replace(/[{}\\\r]/g,'').replace(/\n/g,'\\N');
  if(!Array.isArray(segment.words)||segment.words.map(word=>word.text).join(' ')!==segment.text)return clean(segment.text);
  const words=segment.words.filter(word=>Number.isFinite(word.start)&&Number.isFinite(word.end)&&word.end>start&&word.start<end&&typeof word.text==='string');
  if(!words.length)return clean(segment.text);
  let timeline=Math.max(start,segment.start);
  return words.map(word=>{
    const lead=Math.max(0,Math.round((word.start-timeline)*100));
    const length=Math.max(1,Math.round((Math.min(end,word.end)-Math.max(start,word.start))*100));
    timeline=Math.max(timeline,word.end);
    return (lead?'{\\k'+lead+'} ':'')+'{\\kf'+length+'}'+clean(word.text);
  }).join(' ');
}
function subtitleText(captions,start,end,color='FFFFFF',style='bold') {
  const minimal=style==='minimal';
  return `[Script Info]\nScriptType: v4.00+\nPlayResX: 1080\nPlayResY: 1920\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\nStyle: Default,Arial,${minimal?44:56},&H00${color.match(/../g).reverse().join('')},&H00b19c71,&H00101010,&H80000000,${minimal?0:-1},0,0,0,100,100,0,0,1,${minimal?2:3},1,2,90,90,300,1\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n` + captions.filter(s=>s.end>start&&s.start<end).map(s=>`Dialogue: 0,${assTime(Math.max(0,s.start-start))},${assTime(Math.min(end,s.end)-start)},Default,,0,0,0,,${captionText(s,start,end)}`).join('\n');
}
function cropCenter(points,interval=1,cuts=[]){
  if(!points?.length)return '.5';
  if(points.every(point=>point===points[0]))return points[0].toFixed(4);
  function range(first,last){
    if(first===last){
      const offset=points[first].toFixed(4);
      if(first===points.length-1||cuts.includes(first+1))return offset;
      const change=(points[first+1]-points[first]).toFixed(4);
      return offset+'+('+change+')*(t/'+interval+'-'+first+')';
    }
    const middle=Math.floor((last+first+1)/2);
    return 'if(lt(t,'+middle*interval+'),'+range(first,middle-1)+','+range(middle,last)+')';
  }
  return range(0,points.length-1);
}
let nvenc=process.platform==='win32'&&process.env.CLIPVERSE_CPU_ONLY!=='1'
async function withVideoEncoder(encode,signal,quality=18,quantizer=23){
  const mode=runtime.mode?.();
  if(mode==='quality'){quality=Math.max(14,quality-3);quantizer=Math.max(16,quantizer-4)}
  if(nvenc&&mode!=='eco'){
    try{
      const result=await encode(['-c:v','h264_nvenc','-preset',mode==='performance'?'p3':mode==='quality'?'p6':'p5','-rc','vbr','-cq',String(quantizer),'-b:v','0']);
      return {...result,encoder:'h264_nvenc'};
    }catch(error){
      if(signal?.aborted||error.name==='AbortError'||error.code==='CLIPVERSE_STORAGE')throw error;
      const result=await encode(['-c:v','libx264','-preset','veryfast','-crf',String(quality)]);
      nvenc=false;
      return {...result,encoder:'libx264'};
    }
  }
  return {...await encode(['-c:v','libx264','-preset','veryfast','-crf',String(quality)]),encoder:'libx264'};
}
async function render(source,clip,dir,onProgress,signal,lookup,dialogue) {
  if(clip.preset==='original')clip={...require('./short-presets').presetSettings('original'),...clip};
  const inputMedia=clip.inputMedia??await probe(source,signal);
  const ass = `captions-${clip.id}-${clip.revision}.ass`, output=`clip-${clip.id}-${clip.revision}.mp4`;
  const professional=clip.layers?.some(row=>row.kind==='text'&&row.enabled!==false)||goldTitle(clip)||clip.captionProfile==='dynamic'||Boolean(clip.outputRatio)||clip.preset==='viral-streamer'||clip.layout==='viral'||['blur','headline'].includes(clip.layout)||Boolean(clip.captionFont);
  const suggested=require('./cutaways').placement(clip);
  const insert=require('./layers').legacyTiming(clip,suggested);
  if(dialogue&&!dialogue.manualCaptions)clip={...clip,captionBottom:612,captionSize:clip.captionSize===100?93:clip.captionSize};
  const display=dialogue?require('./dialogue-captions').presentation(clip,dialogue):clip;
  const subtitles=professional?captionsFor(display,insert):{ass:subtitleText(clip.hideCaptions?[]:clip.captions,clip.start,clip.end,clip.color,clip.captionStyle),warnings:[]};
  if(dialogue){
    subtitles.ass=require('./dialogue-captions').decorate(subtitles.ass,dialogue);
    subtitles.warnings.push(...dialogue.warnings);
    if(display!==clip)subtitles.warnings.push('Onzekere aanspreeknaam bij het opnemen weggelaten. Controleer het eerste woord in de editor.');
  }
  if(clip.cutaway&&!clip.hideCutaway&&!insert){
    const reason=require('../public/reaction-interval').inspect(clip).warning;
    subtitles.warnings.push(reason??'Het tussenbeeld is niet beschikbaar. Controleer het bestand of kies een vervanging.');
  }
  await fs.writeFile(path.join(dir,ass),subtitles.ass);
  let repair='';
  if(clip.eraseSubtitles){
    const {width,height}=inputMedia;
    const y=Math.max(2,Math.floor(height*(clip.eraseY??72)/100));
    const h=Math.min(height-y-2,Math.ceil(height*(clip.eraseH??10)/100));
    if(!(h>=2&&width>8))throw Error('Kies een hogere tekststrook.');
    repair='delogo=x=2:y='+y+':w='+(width-4)+':h='+h+',';
  }
  const customFrame=require('../public/framing').activeLayers(clip);
  const trim=!customFrame&&(clip.layout==='track'||clip.layout==='blur'&&clip.dialogueContrast)&&clip.trimFooter>0&&clip.trimFooter<.2?'crop=iw:trunc(ih*'+(1-clip.trimFooter)+'/2)*2:0:0,':'';
  const normalize=repair+trim+(professional?"scale=w='max(2,trunc(iw*sar/2)*2)':h=ih,setsar=1,":'');
  const zone=safeZone(clip);
  const foregroundHeight=clip.layout==='headline'?960:1920;
  const foregroundTop=(1920-foregroundHeight)/2;
  const ink=clip.layout==='blur'&&clip.wideBackdrop==='ink'&&!customFrame;
  const scale=clip.layout==='fit'?'scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2':'scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920';
  const manual=clip.layout==='manual';
  const zoom=clip.zoom||1;
  const manualCrop=`scale=${Math.round(540*zoom)*2}:${Math.round(960*zoom)*2}:force_original_aspect_ratio=increase:force_divisible_by=2,crop=1080:1920:(iw-ow)*${clip.cropX??.5}:(ih-oh)*${clip.cropY??.5}`;
  const trackScale=stageTitle(clip)?scale.replaceAll('1920','1320'):scale;
  const positioned=manual?manualCrop:clip.layout==='track'?trackScale+":x='clip(iw*("+cropCenter(clip.tracking?.points,clip.tracking?.interval,clip.tracking?.cuts)+" )-ow/2,0,iw-ow)'":scale;
  // Only generated filenames enter the filter expression. User captions are data in ASS.
  const rawBox=clip.camera||require('../public/framing').manual(clip,(inputMedia?.width||16)*(inputMedia?.sar||1)/(inputMedia?.height||9));
  const camera=require('../public/framing').fitBox(rawBox,(inputMedia?.width||16)*(inputMedia?.sar||1)/(inputMedia?.height||9),titleBands(clip));
  const gameY=Math.max(0,Math.min(1,clip.gameY??.5));
  const gameFocus=Number.isFinite(clip.gameFocus)?Math.max(0,Math.min(1,clip.gameFocus)):0.5;
  const gameZoom=Number.isFinite(clip.gameZoom)?Math.min(2,Math.max(1,clip.gameZoom)):1;
  const gameCrop=gameZoom===1?'':'crop=iw/'+gameZoom+':ih/'+gameZoom+':(iw-ow)*'+gameFocus+':(ih-oh)*'+gameY+',';
  // Keep the entire inner video. Only the space to either side gets a soft extension.
  const inset=clip.inset;
  const panel=inset?
   'crop=iw*'+inset.w+':ih*'+inset.h+':iw*'+inset.x+':ih*'+inset.y+',split[phone][wash];'+
   '[wash]scale=54:58,gblur=sigma=6,eq=brightness=-0.14:saturation=0.65,scale=1080:1152,setsar=1[fill];'+
   '[phone]scale=1080:1152:force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1[fg];[fill][fg]overlay=(W-w)/2:(H-h)/2':
   gameCrop+'scale=1080:1152:force_original_aspect_ratio=increase:force_divisible_by=2,crop=1080:1152:(iw-ow)*'+gameFocus+':(ih-oh)*'+gameY;
  const shared=clip.shared;
  const trimSides=shared?'crop=iw*'+shared.w+':ih:iw*'+shared.x+':0,':'';
  const cameraGraph='[0:v]'+normalize+'split[cam][game];[cam]crop=iw*'+camera.w+':ih*'+camera.h+':iw*'+camera.x+':ih*'+camera.y+',scale=1080:768,setsar=1[upper];[game]'+panel+',setsar=1[lower];[upper][lower]vstack=inputs=2,ass='+ass+'[out]';
  const extra=[];
  const filter=dialogue?['-filter_complex',require('./dialogue-video').graph(dialogue,inputMedia,normalize,ass,extra,clip),'-map','[out]','-map','0:a:0?']
    :customFrame?['-filter_complex',require('./frame-layers').graph(clip,(inputMedia?.width||16)*(inputMedia?.sar||1)/(inputMedia?.height||9),normalize,ass),'-map','[out]','-map','0:a:0?']
    :clip.layout==='camera'?['-filter_complex',cameraGraph,'-map','[out]','-map','0:a:0?']
    :ink?['-filter_complex',`[0:v]${normalize}${trimSides}scale=1080:1920:force_original_aspect_ratio=decrease:force_divisible_by=2,pad=1080:1920:(ow-iw)/2:(oh-ih)/2:color=0x0b0c10,setsar=1,ass=${ass}[out]`,'-map','[out]','-map','0:a:0?']
    :['blur','headline'].includes(clip.layout)
    ? ['-filter_complex',`[0:v]${normalize}split[bg][fg];[bg]scale=270:480:force_original_aspect_ratio=increase:force_divisible_by=2,crop=270:480,gblur=sigma=${clip.blur??22},eq=brightness=-0.11,scale=1080:1920[back];[fg]${trimSides}scale=1080:${foregroundHeight}:force_original_aspect_ratio=decrease:force_divisible_by=2[front];[back][front]overlay=(W-w)/2:${foregroundTop}+(${foregroundHeight}-h)/2,setsar=1,ass=${ass}[out]`,'-map','[out]','-map','0:a:0?']
    : clip.layout==='split'
    ? ['-filter_complex',`[0:v]${repair}split[wide][inset];[wide]scale=1080:1080:force_original_aspect_ratio=decrease,pad=1080:1080:(ow-iw)/2:(oh-ih)/2,setsar=1[top];[inset]crop=iw/2:ih/2:iw/2:ih/2,scale=1080:840:force_original_aspect_ratio=decrease,pad=1080:840:(ow-iw)/2:(oh-ih)/2,setsar=1[bottom];[top][bottom]vstack,ass=${ass}[out]`,'-map','[out]','-map','0:a:0?']
    : ['-vf',`${normalize}${positioned},setsar=1,ass=${ass}`];
  if(clip.layout==='camera'&&clip.gameTop)filter[1]=filter[1].replace('[upper][lower]vstack','[lower][upper]vstack');
  if(stageTitle(clip))filter[1]=filter[1].replace('setsar=1,ass=', 'pad=1080:1920:0:348:color=0x040509,setsar=1,ass=');
  if(titleBands(clip)){
    // Reserve equal strips before applying captions so lettering stays sharp.
    const bands=ink?'crop=1080:1524:0:198,pad=1080:1920:0:198:color=0x0b0c10,setsar=1,ass=':'split[goldSrc][goldCenter];[goldSrc]scale=108:192,crop=108:20:0:24,gblur=sigma=6,eq=brightness=-0.16:contrast=0.56,scale=1080:198,setsar=1,split[goldTop][goldMirror];[goldMirror]vflip[goldBottom];[goldCenter]crop=1080:1524:0:198[goldPicture];[goldTop][goldPicture][goldBottom]vstack=inputs=3,setsar=1,ass=';
    if(!customFrame&&clip.layout==='camera'){
      filter[1]=filter[1].replace('scale=1080:768','scale=1080:676').replaceAll('1080:1152','1080:848')
       .replace('vstack=inputs=2,','vstack=inputs=2,pad=1080:1920:0:198,');
    }
    filter[1]=filter[1].replace('ass=',bands);
  }
  require('./finishing').applyFilter(filter,clip,inputMedia);
  let captionFilter='ass='+ass;
  if(clip.titleStyle==='vault'){
    const fonts=path.join(__dirname,'..','public','fonts').replaceAll('\\','/').replace(':','\\:').replaceAll("'","'\\''");
    captionFilter+=":fontsdir='"+fonts+"'";
    filter[1]=filter[1].replace('ass='+ass,()=>captionFilter);
  }
  // Insert only the picture, before ASS. Stream zero owns the timeline and audio.
  if(insert){
    const group=clip.hideGroupShot?null:await require('./cutaways').groupShot(source,clip,insert,signal);
    const edge=require('./short-captions').imageEdge(clip)??600;
    const [width,height]=require('./finishing').dimensions(clip,inputMedia);
    const scaled=n=>2*Math.round(n*width/2160);
    const h=scaled(Math.min(1200,Math.max(720,2*(960-edge))));
    for(const [i,p] of [insert,group].entries()){
      if(!p)continue;
      const walk=p.web&&clip.cutaway.theme==='limp';
      if(p.seek!=null)extra.push('-ss',String(walk?0:p.seek));
      extra.push('-t',String(p.sourceLength??p.length),'-i',p.file);
      const box=p.web&&require('./cutaways').reactionBox(clip,zone);
      const fit=box?'scale='+scaled(box.width)+':'+h+':force_original_aspect_ratio=decrease:force_divisible_by=2,pad='+width+':'+h+':'+scaled(box.left)+'+('+scaled(box.width)+'-iw)/2:(oh-ih)/2':
        p.web&&!walk?'scale='+width+':'+h+':force_original_aspect_ratio=decrease:force_divisible_by=2,pad='+width+':'+h+':(ow-iw)/2:(oh-ih)/2':
        'scale='+width+':'+h+':force_original_aspect_ratio=increase,crop='+width+':'+h+(walk?':(iw-ow)*0.1:0':'');
      const timing=p.sourceLength?'(PTS-STARTPTS)*'+(p.length/p.sourceLength)+',fps=60,tpad=stop_mode=clone:stop_duration=0.25,setpts=PTS':'PTS-STARTPTS';
      const overlay='[main'+i+'];['+(i+1)+':v]'+fit+',setsar=1,setpts='+timing+'+'+p.at+'/TB[detail'+i+'];'+
        "[main"+i+"][detail"+i+"]overlay=0:"+((height-h)/2)+":eof_action=pass:repeatlast=0:enable='gte(t,"+p.at+")*lt(t,"+(p.at+p.length)+")',ass=";
      filter[1]=filter[1].replace(',ass=',()=>overlay);
    }
  }
  const script=path.join(dir,ass+'.filter');
  const titleFiles=[];
  let fromScript=false;
  try{
    const [width,height]=require('./finishing').dimensions(clip,inputMedia);
    // Re-probe legacy SD records only. Matrix alone is insufficient in Edge
    // when transfer and primaries are unspecified. These are tags, not filters.
    const sd=height>=720&&inputMedia.height<720&&(inputMedia.plainSdVideo??(await probe(source,signal)).plainSdVideo)===true;
    const color=sd?['-colorspace','smpte170m','-color_primaries','smpte170m','-color_trc','smpte170m']:[];
    const formats=await require('./title-reference').overlayTitles(filter,extra,subtitles.preview,width,dir,titleFiles);
    const scratch={dir,files:titleFiles};
    await require('./context-video').prepare(clip,inputMedia,lookup,scratch,signal);
    const composition=require('./layers').compose(clip,inputMedia,filter,extra,formats,lookup,subtitles.warnings,scratch);
    const audio=require('./finishing').audioPlan(clip,professional);
    const balance=require('./dialogue-balance');
    const dialogueBalance=await balance.measure(source,clip,inputMedia,run,signal,subtitles.warnings);
    const gain=balance.filter(dialogueBalance);
    const encode=async audioFilter=>{
      const args=composition(gain+audioFilter);
      // Some layouts and inserts promote a simple filter to a complex one.
      // Bind the final graph before it can be written to a filter script.
      if(args[0]==='-vf')args.push('-map','0:V:0','-map','0:a:0?');
      else if(args[0]==='-filter_complex')args[1]=args[1].replace(/\[(\d+):v(?::0)?\]/g,'[$1:V:0]');
      const clock=require('./montage-clock');
      clock.alignSource(args,clip);
      args[1]=require('./finishing').subtitleClock(args[1],captionFilter,clip);
      if(args[1].length>12000){
        fromScript=true;
        await fs.writeFile(script,args[1]);
        args.splice(0,2,args[0]==='-vf'?'-filter_script:v':'-filter_complex_script',script);
      }
      return withVideoEncoder(codec=>run(['-y',...clock.input(source,clip.start),...extra,'-t',String(clip.end-clip.start),
        '-filter_complex_threads','2','-filter_threads','2',...args,...codec,...require('./finishing').encoding(clip),
        ...color,'-pix_fmt','yuv420p',...audio.codec,'-movflags','+faststart',
        path.join(dir,output)],onProgress,undefined,dir,signal,formats),signal,professional?18:22,professional?23:26);
    };
    let result;
    try{result=await encode(audio.filter);}
    catch(error){
      if(clip.normalizeAudio===false||!/Input contains \(near\) NaN\/\+-Inf/.test(error.message))throw error;
      result=await encode(audio.fallback);
      subtitles.warnings.push('Luidheidsnormalisatie overgeslagen wegens ongeldige audiowaarden.');
    }
    return {output,encoder:result.encoder,log:result.log,warnings:subtitles.warnings,addedAudio:composition.addedAudio===true,
      ...(gain?{dialogueBalance}:{})};
  }finally{
    for(const file of titleFiles)await fs.rm(file,{force:true});
    if(fromScript)await fs.rm(script,{force:true});
  }
}
async function verifyDownload(file,signal){
 try{
  const info=await probe(file,signal);
  if(!(info.duration>0))throw Error();
  await run(['-xerror','-abort_on','empty_output','-i',file,'-map','0:V:0','-frames:v','1','-f','null','-'],undefined,undefined,undefined,signal);
  return info;
 }catch(e){
  signal?.throwIfAborted();
  if(e.code==='CLIPVERSE_STORAGE')throw e;
  throw Error('Geen afspeelbare video ontvangen. Open het origineel en kies zo mogelijk de officiële download of koppel je eigen bestand.');
 }
}
module.exports={verifyDownload,configure,run,runFrames,runAnalysis,runPortrait,probe,trySequence,streamVersion,browserCopy,plainSdVideo,audioFeatures,visualFeatures,selectCandidates,overlap,subtitleText,render,ffmpeg,scratchDirectory,withVideoEncoder,assTime};

