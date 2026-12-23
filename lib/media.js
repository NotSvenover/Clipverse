const { spawn } = require('node:child_process');
const {ffmpegFailure} = require('./task-recovery');
const path = require('node:path');
const fs = require('node:fs/promises');
const syncfs = require('node:fs');
const crypto = require('node:crypto');
const {captionsFor,safeZone,goldTitle,titleBands,stageTitle}=require('./short-captions');
const ffmpeg = path.join(__dirname,'..','data','tools','ffmpeg.exe');
function scratchDirectory(){
  const root=path.join(__dirname,'..');
  const testRun=process.env.CLIPVERSE_TEST_RUN;
  return /^[a-z0-9-]+$/.test(testRun||'')?path.join(root,'test-output',testRun,'api','tmp'):path.join(root,'data','tmp');
}

let runtime={};
function configure(options){runtime=options;}
function run(args, onLine, maxBytes = 256 * 1024 * 1024, cwd, signal, generatedInput=false) {
  return new Promise((resolve, reject) => {
    if(signal?.aborted)return reject(signal.reason);
    runtime.check?.();
    // File descriptors also work in restricted Windows hosts that deny anonymous pipes.
    const temp=scratchDirectory();
    syncfs.mkdirSync(temp,{recursive:true});
    const base=path.join(temp,crypto.randomUUID()), out=base+'.out', err=base+'.err';
    const outFd=syncfs.openSync(out,'w'),errFd=syncfs.openSync(err,'w');
    let child;
    let input=0;
    const restrictedArgs=args.flatMap(a=>{
      if(a!=='-i'||generatedInput===true)return [a];
      const formats=(Array.isArray(generatedInput)?generatedInput[input++]:generatedInput)||'mov,matroska,webm,avi';
      return ['-protocol_whitelist','file,pipe','-format_whitelist',formats,'-i'];
    });
    const threads=runtime.threads?.();
    const threaded=threads?restrictedArgs.flatMap(arg=>arg==='-i'?['-threads',String(threads),arg]:[arg]):restrictedArgs;
    if(threads)threaded.splice(Math.max(0,threaded.length-1),0,'-threads',String(threads));
    try { child = spawn(ffmpeg, ['-hide_banner', '-nostdin', ...(threads?['-filter_threads',String(threads),'-filter_complex_threads',String(threads)]:[]), ...threaded], { windowsHide: true, cwd,stdio:['ignore',outFd,errFd] }); }
    catch(e){syncfs.closeSync(outFd);syncfs.closeSync(errFd);syncfs.rmSync(out,{force:true});syncfs.rmSync(err,{force:true});return reject(e);}
    syncfs.closeSync(outFd);syncfs.closeSync(errFd);
    const abort=()=>child.kill();
    signal?.addEventListener('abort',abort,{once:true});
    let failure;
    const watch=setInterval(()=>{
      try{
        runtime.check?.();
        if(syncfs.statSync(out).size>maxBytes)child.kill();
      }catch(error){failure=error;child.kill();}
    },500);
    child.on('error', e => { clearInterval(watch);reject(e); });
    child.on('close', code => {
      signal?.removeEventListener('abort',abort);
      clearInterval(watch);
      const log=syncfs.readFileSync(err,'utf8').slice(-200000),size=syncfs.statSync(out).size;
      const data=size<=maxBytes?syncfs.readFileSync(out):Buffer.alloc(0);
      syncfs.rmSync(out,{force:true});syncfs.rmSync(err,{force:true});onLine?.(log);
      signal?.aborted ? reject(signal.reason) : failure ? reject(failure) : code===0&&size<=maxBytes ? resolve({data,log}) : reject(ffmpegFailure(code,log,size,maxBytes));
    });
  });
}
async function probe(file,signal) {
  let log;
  const result = await run(['-i', file, '-t', '0', '-f', 'null', '-'],undefined,undefined,undefined,signal); log = result.log;
  const d = /Duration: (\d+):(\d+):([\d.]+)/.exec(log);
  const v = /Video:.*? (\d{2,5})x(\d{2,5})/.exec(log);
  if (!d || !v) throw new Error('Bestand heeft geen leesbare video met eindige duur.');
  const sar=/SAR (\d+):(\d+)/.exec(v.input.split('Video:').pop().split('\n')[0]);
  const rotation=Math.abs(Number(/rotation of (-?[\d.]+) degrees/.exec(log)?.[1]||0))%180;
  const rotated=rotation>89&&rotation<91;
  const fps=Number(log.match(/([\d.]+) fps[,\s]/)?.[1])||null;
  const format=/Input #0, matroska,webm/.test(log)?'video/webm':/Input #0, avi/.test(log)?'video/x-msvideo':'video/mp4';
  return { fps,format,needsProxy:!(/Video: (h264|vp9|vp8|av1)\b/.test(log)&&(!/Audio:/.test(log)||/Audio: (aac|opus|vorbis|mp3)\b/.test(log))),sar:sar&&+sar[2]?(rotated?+sar[2]/+sar[1]:+sar[1]/+sar[2]):1, duration: +d[1] * 3600 + +d[2] * 60 + +d[3], width: +v[rotated?2:1], height: +v[rotated?1:2], audio: /Audio:/.test(log) };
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
async function render(source,clip,dir,onProgress,signal) {
  if(clip.preset==='original')clip={...require('./short-presets').presetSettings('original'),...clip};
  const inputMedia=clip.inputMedia??(clip.eraseSubtitles||clip.outputRatio==='original'?await probe(source,signal):undefined);
  const ass = `captions-${clip.id}-${clip.revision}.ass`, output=`clip-${clip.id}-${clip.revision}.mp4`;
  const professional=goldTitle(clip)||clip.captionProfile==='dynamic'||Boolean(clip.outputRatio)||clip.preset==='viral-streamer'||clip.layout==='viral'||['blur','headline'].includes(clip.layout)||Boolean(clip.captionFont);
  const insert=require('./cutaways').placement(clip);
  const subtitles=professional?captionsFor(clip,insert):{ass:subtitleText(clip.hideCaptions?[]:clip.captions,clip.start,clip.end,clip.color,clip.captionStyle),warnings:[]};
  await fs.writeFile(path.join(dir,ass),subtitles.ass);
  let repair='';
  if(clip.eraseSubtitles){
    const {width,height}=inputMedia;
    const y=Math.max(2,Math.floor(height*(clip.eraseY??72)/100));
    const h=Math.min(height-y-2,Math.ceil(height*(clip.eraseH??10)/100));
    if(!(h>=2&&width>8))throw Error('Kies een hogere tekststrook.');
    repair='delogo=x=2:y='+y+':w='+(width-4)+':h='+h+',';
  }
  const trim=(clip.layout==='track'||clip.layout==='blur'&&clip.dialogueContrast)&&clip.trimFooter>0&&clip.trimFooter<.2?'crop=iw:trunc(ih*'+(1-clip.trimFooter)+'/2)*2:0:0,':'';
  const normalize=repair+trim+(professional?"scale=w='max(2,trunc(iw*sar/2)*2)':h=ih,setsar=1,":'');
  const zone=safeZone(clip);
  const foregroundHeight=clip.layout==='headline'?960:1920;
  const foregroundTop=(1920-foregroundHeight)/2;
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
  const filter=clip.layout==='camera'?['-filter_complex',cameraGraph,'-map','[out]','-map','0:a:0?']:['blur','headline'].includes(clip.layout)
    ? ['-filter_complex',`[0:v]${normalize}split[bg][fg];[bg]scale=270:480:force_original_aspect_ratio=increase:force_divisible_by=2,crop=270:480,gblur=sigma=${clip.blur??22},eq=brightness=-0.11,scale=1080:1920[back];[fg]${trimSides}scale=1080:${foregroundHeight}:force_original_aspect_ratio=decrease:force_divisible_by=2[front];[back][front]overlay=(W-w)/2:${foregroundTop}+(${foregroundHeight}-h)/2,setsar=1,ass=${ass}[out]`,'-map','[out]','-map','0:a:0?']
    : clip.layout==='split'
    ? ['-filter_complex',`[0:v]${repair}split[wide][inset];[wide]scale=1080:1080:force_original_aspect_ratio=decrease,pad=1080:1080:(ow-iw)/2:(oh-ih)/2,setsar=1[top];[inset]crop=iw/2:ih/2:iw/2:ih/2,scale=1080:840:force_original_aspect_ratio=decrease,pad=1080:840:(ow-iw)/2:(oh-ih)/2,setsar=1[bottom];[top][bottom]vstack,ass=${ass}[out]`,'-map','[out]','-map','0:a:0?']
    : ['-vf',`${normalize}${positioned},setsar=1,ass=${ass}`];
  if(clip.layout==='camera'&&clip.gameTop)filter[1]=filter[1].replace('[upper][lower]vstack','[lower][upper]vstack');
  if(stageTitle(clip))filter[1]=filter[1].replace('setsar=1,ass=', 'pad=1080:1920:0:348:color=0x040509,setsar=1,ass=');
  if(titleBands(clip)){
    // Reserve equal strips before applying captions so lettering stays sharp.
    const bands='split[goldSrc][goldCenter];[goldSrc]scale=108:192,crop=108:20:0:24,gblur=sigma=6,eq=brightness=-0.16:contrast=0.56,scale=1080:198,setsar=1,split[goldTop][goldMirror];[goldMirror]vflip[goldBottom];[goldCenter]crop=1080:1524:0:198[goldPicture];[goldTop][goldPicture][goldBottom]vstack=inputs=3,setsar=1,ass=';
    if(clip.layout==='camera'){
      filter[1]=filter[1].replace('scale=1080:768','scale=1080:676').replaceAll('1080:1152','1080:848')
       .replace('vstack=inputs=2,','vstack=inputs=2,pad=1080:1920:0:198,');
    }
    filter[1]=filter[1].replace('ass=',bands);
  }
  require('./finishing').applyFilter(filter,clip,inputMedia);
  if(clip.titleStyle==='vault'){
    const fonts=path.join(__dirname,'..','public','fonts').replaceAll('\\','/').replace(':','\\:').replaceAll("'","'\\''");
    filter[1]=filter[1].replace('ass='+ass,()=>"ass="+ass+":fontsdir='"+fonts+"'");
  }
  // Insert only the picture, before ASS. Stream zero owns the timeline and audio.
  const extra=[];
  if(insert){
    const group=await require('./cutaways').groupShot(source,clip,insert,signal);
    const edge=require('./short-captions').imageEdge(clip)??600;
    const h=Math.min(1200,Math.max(720,2*(960-edge)));
    for(const [i,p] of [insert,group].entries()){
      if(!p)continue;
      const walk=p.web&&clip.cutaway.theme==='limp';
      if(p.seek!=null)extra.push('-ss',String(walk?0:p.seek));
      extra.push('-t',String(p.sourceLength??p.length),'-i',p.file);
      const box=p.web&&require('./cutaways').reactionBox(clip,zone);
      const fit=box?'scale='+box.width+':'+h+':force_original_aspect_ratio=decrease:force_divisible_by=2,pad=1080:'+h+':'+box.left+'+('+box.width+'-iw)/2:(oh-ih)/2':
        p.web&&!walk?'scale=1080:'+h+':force_original_aspect_ratio=decrease:force_divisible_by=2,pad=1080:'+h+':(ow-iw)/2:(oh-ih)/2':
        'scale=1080:'+h+':force_original_aspect_ratio=increase,crop=1080:'+h+(walk?':(iw-ow)*0.1:0':'');
      const timing=p.sourceLength?'(PTS-STARTPTS)*'+(p.length/p.sourceLength)+',fps=60,tpad=stop_mode=clone:stop_duration=0.25,setpts=PTS':'PTS-STARTPTS';
      const overlay='[main'+i+'];['+(i+1)+':v]'+fit+',setsar=1,setpts='+timing+'+'+p.at+'/TB[detail'+i+'];'+
        "[main"+i+"][detail"+i+"]overlay=0:"+(960-h/2)+":eof_action=pass:repeatlast=0:enable='between(t,"+p.at+","+(p.at+p.length)+")',ass=";
      filter[1]=filter[1].replace(',ass=',()=>overlay);
    }
  }
  const script=path.join(dir,ass+'.filter');
  const fromScript=filter[0]==='-vf'&&filter[1].length>12000;
  if(fromScript)await fs.writeFile(script,filter[1]);
  try{
    const audio=(clip.denoise?'afftdn=nf=-28,':'')+
      (clip.normalizeAudio===false?'':'loudnorm=I=-16:TP=-1.5:LRA=11,')+
      (professional&&clip.preset!=='original'?'afade=t=in:d=0.045,afade=t=out:st='+Math.max(0,clip.end-clip.start-.09)+':d=0.09':'anull');
    const encode=audioFilter=>withVideoEncoder(codec=>run(['-y','-ss',String(clip.start),'-i',source,...extra,'-t',String(clip.end-clip.start),
      '-filter_complex_threads','2','-filter_threads','2',...(fromScript?['-filter_script:v',script]:filter),
      '-af',audioFilter,...codec,...require('./finishing').encoding(clip),'-pix_fmt','yuv420p','-c:a','aac','-ar','48000','-movflags','+faststart',
      path.join(dir,output)],onProgress,undefined,dir,signal),signal,professional?18:22,professional?23:26);
    let result;
    try{result=await encode(audio);}
    catch(error){
      if(clip.normalizeAudio===false||!/Input contains \(near\) NaN\/\+-Inf/.test(error.message))throw error;
      result=await encode(audio.replace('loudnorm=I=-16:TP=-1.5:LRA=11,',''));
      subtitles.warnings.push('Luidheidsnormalisatie overgeslagen wegens ongeldige audiowaarden.');
    }
    return {output,encoder:result.encoder,log:result.log,warnings:subtitles.warnings};
  }finally{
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
module.exports={verifyDownload,configure,run,probe,audioFeatures,visualFeatures,selectCandidates,overlap,subtitleText,render,ffmpeg,scratchDirectory,withVideoEncoder,assTime};

