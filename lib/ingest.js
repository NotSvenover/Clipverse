const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const {spawn} = require('node:child_process');
const {setTimeout: delay} = require('node:timers/promises');
const {ffmpeg,scratchDirectory} = require('./media');
const {network} = require('./resources');
const {sourceFailure,downloadMeter} = require('./transfer-meter');
const tool = path.join(path.dirname(ffmpeg), 'yt-dlp-wheels.json');
const hasTool = () => fs.existsSync(tool);

function recognize(input) {
  const links=String(input).match(/https?:\/\/[^\s<>"']+/gi);
  if(links?.length===1){
    const prefix=String(input).split(links[0])[0];
    if(/(?:[a-z][a-z0-9+.-]*:|[/\\])$/i.test(prefix))throw Error('Ongeldige bronlink.');
  }
  if(links?.length===1)input=links[0].replace(/[.,!;)\]}]+$/,'');
  if(links?.length>1||String(input).includes('\\'))throw Error('Plak één geldige link.');
  let url;
  try { url = new URL(String(input).trim()); } catch { throw Error('Plak een volledige YouTube-, TikTok-, Kick- of Twitch-link.'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.port) throw Error('Ongeldige bronlink.');
  const host = url.hostname.replace(/^(www|m)\./, '');
  const parts = url.pathname.split('/').filter(Boolean);
  const [first, second, third] = parts;
  if (host === 'youtube.com' || host === 'youtu.be') {
    const id = host === 'youtu.be' ? first : first === 'watch' ? url.searchParams.get('v') : ['live', 'shorts', 'embed'].includes(first) ? second : null;
    if (/^[\w-]{11}$/.test(id || '')) return {platform:'YouTube', kind:first === 'live' ? 'stream' : 'video', url:'https://www.youtube.com/watch?v=' + id};
    const channel = /^@[\w.-]+$/.test(first || '') ? first : ['channel','c','user'].includes(first) && /^[\w.-]+$/.test(second || '') ? first + '/' + second : null;
    if (host === 'youtube.com' && channel) return {platform:'YouTube',kind:'channel',url:'https://www.youtube.com/' + channel + '/live'};
  }
  if(host==='tiktok.com'&&first==='share'&&second==='video'&&/^\d{10,25}$/.test(third)&&parts.length===3)
    return {platform:'TikTok',kind:'shortlink',url:'https://www.tiktok.com/share/video/'+third+'/'};
  if (host === 'tiktok.com' && /^@[a-z\d_.]+$/i.test(first || '') && second === 'video' && /^\d{10,25}$/.test(third || '') && parts.length === 3) {
    return {platform:'TikTok',kind:'video',url:'https://www.tiktok.com/' + first + '/video/' + third};
  }
  if ((['vm.tiktok.com','vt.tiktok.com'].includes(host) && parts.length === 1 && /^[a-z\d]+$/i.test(first || '')) ||
      (host === 'tiktok.com' && first === 't' && parts.length === 2 && /^[a-z\d]+$/i.test(second || ''))) {
    return {platform:'TikTok',kind:'shortlink',url:'https://' + host + '/' + parts.join('/') + '/'};
  }
  if (host === 'kick.com' && /^[\w-]{1,64}$/.test(first || '') && !/^(?:video|categories|search|auth|settings|browse|clips|videos)$/i.test(first)) {
    const channel = 'https://kick.com/' + first.toLowerCase();
    const clip = parts.length === 1 ? url.searchParams.get('clip') : second === 'clips' && parts.length === 3 ? third : null;
    if (/^clip_[\w-]{1,128}$/.test(clip || '')) return {platform:'Kick',kind:'clip',url:channel+'/clips/'+clip};
    if (second === 'videos' && parts.length === 3 && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(third)) {
      return {platform:'Kick',kind:'vod',url:channel+'/videos/'+third.toLowerCase()};
    }
    if (parts.length === 1 && clip === null) return {platform:'Kick',kind:'channel',url:channel};
  }
  if (host === 'clips.twitch.tv' || host === 'twitch.tv' || host === 'go.twitch.tv') {
    const slug = host === 'clips.twitch.tv' ? (parts.length === 1 ? first : null)
      : first === 'clip' && parts.length === 2 ? second
      : /^[a-z0-9_]{2,25}$/i.test(first) && second === 'clip' && parts.length === 3 ? third : null;
    if (/^[\w-]{1,150}$/.test(slug || '')) return {platform:'Twitch',kind:'clip',url:'https://clips.twitch.tv/'+slug};
  }
  if (host === 'twitch.tv') {
    if (first === 'videos' && /^\d+$/.test(second || '') && !third) return {platform:'Twitch',kind:'vod',url:'https://www.twitch.tv/videos/' + second};
    if (/^[a-z0-9_]{2,25}$/i.test(first || '') && (!second || (['videos','about','schedule'].includes(second) && !third)) && !['directory','downloads','settings','subscriptions','videos','search'].includes(first.toLowerCase())) return {platform:'Twitch',kind:'channel',url:'https://www.twitch.tv/' + first.toLowerCase()};
  }
  throw Error('Gebruik een YouTube- of TikTok-video, Twitch- of Kick-clip, replay of ondersteund kanaal.');
}

async function resolveLink(input, signal) {
  const match=recognize(input);
  if(match.kind!=='shortlink')return match;
  return backgroundInfo('redirect',signal,()=>followLink(match,signal));
}
async function followLink(match,signal) {
  for (let hop=0; hop<4; hop++) {
    const response = await fetch(match.url, {redirect:'manual',signal:AbortSignal.any([AbortSignal.timeout(6000),...(signal?[signal]:[])])});
    const location = response.headers.get('location');
    await response.body?.cancel();
    if(response.status===429||response.status>=500)throw Error('HTTP Error '+response.status);
    if (!location || response.status < 300 || response.status >= 400) break;
    const next=new URL(location,match.url);
    if(next.protocol!=='https:')break;
    match = recognize(next.href);
    if (match.platform !== 'TikTok') break;
    if (match.kind === 'video') return match;
  }
  throw Error('Open de TikTok-deellink en plak de volledige postlink.');
}

// Read the demuxer's origin before FFmpeg normalizes output timestamps.
// The info stream can include signed input and part URLs. Keep it off disk
// and only accept the duration line directly following our own HLS input.
function hlsDiagnostics(url,onStart){
  const header="[info] Input #0, hls, from '"+url+"':";
  let pending='',next=false,done=false;
  const reader=chunk=>{
    const lines=(pending+chunk).split(/\r?\n/);
    pending=lines.pop().slice(-8192);
    for(const line of lines){
      if(next){
        const match=/^\[info\]   Duration: (?:N\/A|\d+:\d\d:\d\d\.\d\d), start: (\d+\.\d{6}), bitrate: /.exec(line);
        next=false;done=true;
        if(match)onStart(Math.round(Number(match[1])*1000));
      }else if(!done&&line===header)next=true;
      const error=/\[(?:error|fatal)\].*?(?:HTTP error |Server returned )([45]\d\d)\b/i.exec(line);
      if(error)reader.error='HTTP Error '+error[1];
    }
  };
  return reader;
}

async function command(exe, args, {cwd, signal, timeout=60000, onOutput, check, pythonPath, rollingLog=false, onSourceStart, hlsMaster}={}) {
  signal?.throwIfAborted();
  const temp = scratchDirectory();
  await fsp.mkdir(temp, {recursive:true});
  const log = path.join(temp, crypto.randomUUID() + '.log');
  const fd = fs.openSync(log,rollingLog?'ax':'wx');
  let child;
  try {
    signal?.throwIfAborted();
    const diagnostics=onSourceStart&&hlsDiagnostics(args[args.indexOf('-i')+1],onSourceStart);
    child = spawn(exe,args,{cwd,windowsHide:true,env:{...process.env,TMP:temp,TEMP:temp,TMPDIR:temp,...(pythonPath?{PYTHONPATH:pythonPath,PYTHONNOUSERSITE:"1"}:{})},stdio:diagnostics?[hlsMaster?'pipe':'ignore','ignore','pipe']:['ignore',fd,fd]});
    if(diagnostics)child.stderr.setEncoding('utf8').on('data',diagnostics).on('error',()=>{});
    if(hlsMaster)child.stdin.on('error',()=>{}).end(hlsMaster);
    let failure, offset=0, stopping;
    const stop = () => {
      if(stopping || child.exitCode!==null || !child.pid)return;
      if(process.platform!=='win32'||!pythonPath){child.kill();return;}
      // yt-dlp can start an FFmpeg child while muxing. Stop the tree we own.
      stopping=new Promise(resolve=>{
        const killer=spawn('taskkill.exe',['/PID',String(child.pid),'/T','/F'],{windowsHide:true,stdio:'ignore'});
        killer.once('error',()=>{child.kill();resolve();});
        killer.once('close',code=>{if(code!==0)child.kill();resolve();});
      });
    };
    const timer = timeout ? setTimeout(()=>{failure=Error('Bronbewerking duurde te lang.');stop();},timeout) : undefined;
    const poll = setInterval(()=>{
      try {
        const size=fs.statSync(log).size;
        if(size>24*1024**2){
          if(!rollingLog)throw Error('Metadatalog te groot.');
          fs.ftruncateSync(fd,0);
          offset=0;
          return;
        }
        check?.();
        if(onOutput && size>offset){
          const reader=fs.openSync(log,'r');
          try{
            const data=Buffer.alloc(size-offset);
            offset+=fs.readSync(reader,data,0,data.length,offset);
            onOutput(data.toString('utf8'));
          }finally{fs.closeSync(reader);}
        }
      } catch(error){failure=error;stop();}
    },500);
    signal?.addEventListener('abort',stop,{once:true});
    try {
      const code=await new Promise((resolve,reject)=>{child.once('error',reject);child.once('close',resolve);});
      await stopping;
      signal?.throwIfAborted();
      if(failure) throw failure;
      clearInterval(poll);
      const contents=await fsp.readFile(log);
      if(onOutput && contents.length>offset)onOutput(contents.toString('utf8',offset));
      const out=contents.toString('utf8');
      if(code!==0){
        if(diagnostics?.error)throw Error(diagnostics.error);
        const detail=out.trim().split(/\r?\n/).find(line=>line.startsWith('ERROR:'))||out.trim().split(/\r?\n/).at(-1);
        throw Error(detail?.replace(/https?:\/\/\S+/g,'[bronlink]').slice(0,500) || `Mediaproces gestopt (exit ${code}).`);
      }
      return out;
    }finally{
      clearTimeout(timer);clearInterval(poll);signal?.removeEventListener('abort',stop);
    }
  }finally{fs.closeSync(fd);await fsp.rm(log,{force:true});}
}

function extractor(args, options){
  if(!hasTool())throw Error('Installeer yt-dlp met npm run setup.');
  const wheels=JSON.parse(fs.readFileSync(tool,'utf8')).map(name=>path.join(path.dirname(tool),name));
  const match=recognize(args.at(-1));
  const restricted=match.kind==='video'&&['YouTube','TikTok'].includes(match.platform);
  const entry=restricted?[path.join(__dirname,'public_ingest.py'),match.platform,'--ignore-config','--no-plugin-dirs','--downloader','native']:['-m','yt_dlp'];
  return command('py.exe',['-3','-B',...entry,...args],{...options,pythonPath:wheels.join(path.delimiter)});
}

const retryArgs=['--socket-timeout','15','--retries','2','--fragment-retries','2','--extractor-retries','1',
  '--retry-sleep','http:exp=1:4','--retry-sleep','fragment:exp=1:4','--retry-sleep','extractor:1'];
const common = ['--ignore-config','--no-cache-dir','--no-playlist','--no-warnings','--no-colors',...retryArgs,'--js-runtimes','node:'+process.execPath,'--ffmpeg-location',ffmpeg];
const tiktokDownloadId=/^download(?:_addr)?(?:-[0-9]+)?$/;
const tiktokDownloadAvailable=raw=>raw.formats?.some(format=>format.url&&!format.has_drm&&tiktokDownloadId.test(format.format_id||''))===true;

// Keep public link resolution and extraction sequential, never nest a slot.
async function backgroundInfo(kind,signal,read){
 return network.runProbe(signal,async()=>{
  const start=Date.now();
  try{
   const result=await read();
   network.probe(Date.now()-start,true,kind);
   return result;
  }catch(error){
   const code=sourceFailure(error);
   if(!signal?.aborted&&code&&code!=='CLIPVERSE_ACCESS')network.probe(Date.now()-start,code==='offline',kind,code);
   throw error;
  }
 },{background:true});
}
// A YouTube master can advertise AAC as a separate rendition without an
// acodec. Only pair formats from the same master and reserve both bitrates.
function youtubePairs(formats){
  const valid=f=>/^https:\/\/(?:[\w-]+\.)*(?:googlevideo|youtube)\.com\/[^\s"]+$/i.test(f.url)&&f.manifest_url;
  const audio=formats.filter(f=>valid(f)&&f.vcodec==='none'&&f.acodec!=='none'&&
    (f.acodec||['233','234'].includes(f.format_id)));
  const rate=f=>f.abr||f.tbr||(f.format_id==='233'?64:128);
  return formats.filter(f=>valid(f)&&f.acodec==='none'&&f.vcodec&&f.vcodec!=='none'&&f.height>0).flatMap(video=>{
    const sound=audio.filter(a=>a.manifest_url===video.manifest_url&&a.url!==video.url)
      .sort((a,b)=>(b.language_preference||0)-(a.language_preference||0)||rate(b)-rate(a))[0];
    if(!sound)return [];
    return [{...video,tbr:video.tbr>0?video.tbr+rate(sound):null,splitAudioUrl:sound.url}];
  });
}
async function inspect(input, signal, liveFormat=false) {
  const match=await resolveLink(input,signal);
  let raw;
  const read=async()=>{
    const start=Date.now();
    const flags=liveFormat?['--socket-timeout','8','--extractor-retries','0','--retries','0']:[];
    try{
      const output=await extractor([...common,...flags,'--dump-single-json','--skip-download','--',match.url],{signal,timeout:liveFormat?16000:60000});
      raw=JSON.parse(output);
      if(!raw||typeof raw!=='object')throw Error('Ongeldige broninformatie.');
      if(liveFormat)network.probe(Date.now()-start,true,'live');
    }catch(error){
      if(signal?.aborted)throw error;
      const code=sourceFailure(error);
      if(liveFormat&&code&&code!=='CLIPVERSE_ACCESS')network.probe(Date.now()-start,code==='offline','live',code);
      if(code==='offline'){
        // YouTube often returns only a playability message before the start.
        // /live/<id> is normalized to /watch?v=<id> when the monitor is saved.
        if(match.platform==='YouTube'&&['video','stream'].includes(match.kind)){
          if(/\b(?:this )?live (?:event|stream) (?:will begin|is scheduled (?:for|to (?:begin|start)))\b/i.test(error.message))return 'upcoming';
          if((liveFormat||match.kind==='stream')&&/\bis (?:currently )?offline\b|\bnot (?:currently )?live\b/i.test(error.message))return 'offline';
        }
        if(match.kind==='channel')return 'offline';
      }
      if(error.code==='ENOENT')throw Error('Installeer yt-dlp met npm run setup.');
      if(code&&code!=='offline')error.code=code;
      throw error;
    }
  };
  const pending=liveFormat?await network.runProbe(signal,read):await backgroundInfo('metadata',signal,read);
  if(pending){
    const title=match.kind==='channel'?match.url.split('/').at(match.platform==='YouTube'?-2:-1):match.url;
    return {meta:{...match,title,liveStatus:pending}};
  }
  if(raw.has_drm)throw Object.assign(Error('Deze bron is beveiligd met DRM.'),{code:'CLIPVERSE_ACCESS'});
  if(raw._type==='playlist') throw Error('Deze bron bevat geen toegankelijke individuele video.');
  const resolved=recognize(raw.webpage_url || match.url);
  if(match.kind==='video'&&['YouTube','TikTok'].includes(match.platform)&&
    (resolved.platform!==match.platform||resolved.kind!=='video'||videoKey(match)!==videoKey(resolved)))throw Error('De videolink verwijst naar een andere post.');
  const thumbnail=typeof raw.thumbnail==='string' && /^https:\/\//.test(raw.thumbnail) ? raw.thumbnail : null;
  const liveStatus=raw.is_live?'live':raw.live_status==='was_live'?'replay':raw.live_status==='post_live'?'processing':raw.live_status==='is_upcoming'?'upcoming':'video';
  if(liveFormat && liveStatus==='live'){
    const hls=(raw.formats||[]).filter(f=>['m3u8','m3u8_native'].includes(f.protocol)&&f.url&&!f.has_drm);
    const variants=hls.filter(f=>f.vcodec!=='none'&&f.acodec!=='none');
    const split=!variants.length&&match.platform==='YouTube';
    const chosen=network.chooseVariant(split?youtubePairs(hls):variants);
    if(!chosen)throw Error('Geen openbare HLS-videostream met beeld en geluid beschikbaar.');
    raw={...raw,...chosen,splitAudioUrl:split?chosen.splitAudioUrl:undefined,tbr:chosen.tbr,http_headers:{...raw.http_headers,...chosen.http_headers}};
  }
  const published=Number.isFinite(raw.timestamp)?new Date(raw.timestamp*1000).toJSON():null;
  // TwitchStreamIE exposes stream.createdAt as timestamp, not release_timestamp.
  const started=match.platform==='Twitch'&&liveStatus==='live'&&Number.isFinite(raw.timestamp)&&raw.timestamp>0?
    raw.timestamp:raw.release_timestamp;
  return {meta:{...match,originalUrl:resolved.url,title:raw.title || match.url,creator:raw.uploader||raw.channel||'',thumbnail,broadcastId:raw.id||null,broadcastStarted:Number.isFinite(started)&&started>0?started*1000:null,duration:Number.isFinite(raw.duration)?raw.duration:null,published,language:raw.language||null,liveStatus,
   width:Number.isFinite(raw.width)?raw.width:null,height:Number.isFinite(raw.height)?raw.height:null,
   views:Number.isFinite(raw.view_count)?raw.view_count:null,
   audioLanguages:[...new Set((raw.formats||[]).filter(f=>f.acodec&&f.acodec!=='none'&&f.language).map(f=>String(f.language)))].slice(0,40),
   subtitleLanguages:Object.keys(raw.subtitles||{}).slice(0,80),
   autoCaptionLanguages:Object.keys(raw.automatic_captions||{}).slice(0,80)},raw};
}

async function download(meta, dir, signal, progress, check, {maxHeight}={}) {
  check?.();
  // TikTok playback variants may omit the visible mark on the official download.
  const bounded=meta.platform==='YouTube'&&[720,1080].includes(maxHeight);
  const format=bounded?'bv*[protocol=https][height<='+maxHeight+']+ba[protocol=https]/b[protocol=https][height<='+maxHeight+']':meta.platform==='TikTok'?'best[protocol=https][format_id~="'+tiktokDownloadId.source+'"]':meta.platform==='YouTube'?'bv*[protocol=https]+ba[protocol=https]/b[protocol=https]':'bv*[height<=1080]+ba/b[height<=1080]/b';
  const post=meta.kind==='video'&&['YouTube','TikTok'].includes(meta.platform);
  const proof=post?['--no-simulate','--print','after_move:CLIPVERSE_POST:%(id)s']:[];
  const lease=await network.startDownload(signal);
  let output;
  try{
    check?.();
    const sort=meta.platform==='YouTube'?['-S','res,fps,br']:[];
    output=await extractor([...common,...proof,...sort,'--limit-rate',String(lease.rate),'--abort-on-unavailable-fragments',
      '--newline','--progress','--progress-delta','2',
      '--progress-template','download:CLIPVERSE:%(progress._percent_str)s|%(progress.downloaded_bytes)s|%(info.format_id)s|%(progress.total_bytes)s|%(info.vcodec)s|%(info.acodec)s',
      '-f',format,'--merge-output-format','mp4','-o','video.%(ext)s','--',meta.originalUrl||meta.url],
      {cwd:dir,signal,timeout:null,rollingLog:true,onOutput:downloadMeter(lease.received,progress),check});
  }finally{lease.release();}
  if(post){
    const link=new URL(meta.originalUrl||meta.url);
    const expected=link.searchParams.get('v')||link.pathname.split('/').pop();
    if(!output.split(/\r?\n/).includes('CLIPVERSE_POST:'+expected))
      throw Error('De gedownloade video komt niet aantoonbaar overeen met de gekozen post. Open het origineel.');
  }
  const files=(await fsp.readdir(dir)).filter(file=>/^video\.(mp4|webm|mkv|avi)$/i.test(file));
  if(files.length!==1) throw Error('Geen verwerkbare videostream ontvangen.');
  return path.join(dir,files[0]);
}

const segmentPattern=/^part-(\d{6})\.mp4$/;
async function capture(raw, dir, signal, seconds, onWindow, windowSize=3, segmentSeconds=30, controls={}) {
  const stream=new URL(raw.url);
  if(!['https:','http:'].includes(stream.protocol) || !['m3u8','m3u8_native'].includes(raw.protocol)) throw Error('Geen openbare HLS-videostream beschikbaar.');
  // Give one HLS demuxer both renditions. Independent inputs can probe
  // different live edges and independently zero the original timestamps.
  // Keep the signed master off disk and out of the FFmpeg command line.
  let hlsMaster;
  if(raw.splitAudioUrl){
    const audio=new URL(raw.splitAudioUrl);
    if(audio.protocol!==stream.protocol||[audio,stream].some(u=>u.username||u.password||u.hash||/["\r\n]/.test(u.href)))
      throw Error('Ongeldige HLS-audiobron.');
    hlsMaster='#EXTM3U\n#EXT-X-VERSION:3\n'+
      '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="sound",NAME="audio",DEFAULT=YES,AUTOSELECT=YES,URI="'+audio.href+'"\n'+
      '#EXT-X-STREAM-INF:BANDWIDTH='+Math.ceil((raw.tbr||7000)*1000)+',AUDIO="sound"\n'+stream.href+'\n';
  }
  const headers=Object.entries(raw.http_headers||{}).filter(([name,value])=>/^[\w-]+$/.test(name)&&!/[\r\n]/.test(value)&&['user-agent','accept','referer','origin'].includes(name.toLowerCase()));
  let retained=0;
  let finished=false, finishedAt, failure, cursor=0, last=-1, lastWasFinal=false, pending, lastSegmentAt=Date.now(), latest=-1;
  const controller=new AbortController();
  // De opnametimer stopt alleen de recorder. Afgeronde segmenten blijven bruikbaar.
  const captureSignal=AbortSignal.any([signal,controller.signal,controls.recordingDeadline].filter(Boolean));
  // Keep the source clock across missing HLS parts. The default 10 s
  // correction can silently close a hole as small as a single segment.
  const onSourceStart=controls.timeline?.sourceClock?.observe||(hlsMaster?()=>{}:undefined);
  const recording=command(ffmpeg,['-hide_banner','-nostdin','-loglevel',...(onSourceStart?['level+info','-nostats']:['error']),'-rw_timeout','60000000','-dts_delta_threshold','60',
    '-protocol_whitelist',hlsMaster?'pipe,https,http,tls,tcp,crypto':'https,http,tls,tcp,crypto','-f','hls',
    ...(!hlsMaster&&headers.length?['-headers',headers.map(([k,v])=>k+': '+v+'\r\n').join('')]:[]),
    '-i',hlsMaster?'pipe:0':stream.href,'-map','0:V:0','-map',hlsMaster?'0:a:0':'0:a:0?','-c','copy',
    ...(seconds?['-t',String(seconds)]:[]),'-f','segment',
    '-segment_time',String(segmentSeconds),'-reset_timestamps','1','-segment_list','parts.csv','part-%06d.mp4'],
    {cwd:dir,signal:captureSignal,timeout:null,rollingLog:true,check:controls.check,onSourceStart,hlsMaster}).catch(error=>{if(!controls.recordingDeadline?.aborted||error.code==='CLIPVERSE_STORAGE')failure??=error;}).finally(()=>{finishedAt=Date.now();finished=true;});
  const backlog=[];
  let windowError,notified=false;
  // Only release the recorder after exit and a final read of its committed
  // rows. Local remux/analysis still owns these files until capture settles.
  function disconnected(){
    if(notified||windowError||signal.aborted||controls.recordingDeadline?.aborted||
      failure?.code==='CLIPVERSE_STORAGE')return;
    if(failure)notified=controls.disconnected?.(failure)!==false;
    // A recorder can exit normally while the channel stays live. Give the
    // pending local scan the usual two seconds before releasing the slot.
    // The owner rechecks channel metadata instead of replaying this playlist.
    else if(pending&&Date.now()-finishedAt>=2000&&controls.onTail)
      notified=controls.onTail()!==false;
  }
  const readParts=async()=>{
    const csv=await fsp.readFile(path.join(dir,'parts.csv'),'utf8').catch(error=>{if(error.code!=='ENOENT')throw error;return '';});
    // Only newline-terminated rows are committed. A killed writer can leave
    // a final timestamp that parses as a number but is still incomplete.
    const rows=csv.split('\n').slice(0,-1).map(line=>line.trim().split(',')).filter(([file,start,end])=>segmentPattern.test(file)&&Number.isFinite(Number(end))&&Number(end)>Number(start));
    const parts=controls.timeline?.normalize?.(rows)??rows;
    if(parts.length-1>latest){
      const fresh=parts.slice(latest+1);
      controls.timeline?.append(fresh);
      if(controls.received){
        let bytes=0,duration=0;
        for(const [name,start,end] of fresh){
          try{bytes+=(await fsp.stat(path.join(dir,name))).size;}catch(error){if(error.code==='ENOENT')continue;throw error;}
          duration+=Number(end)-Number(start);
        }
        controls.received(bytes,duration,'live-file');
      }
      latest=parts.length-1;
      lastSegmentAt=Date.now();
    }
    return parts;
  };
  try {
    while(true){
      await delay(500,undefined,{signal});
      // Only a list read after the recorder exited can prove this is the tail.
      const closed=finished;
      const parts=await readParts();
      const end=Number(parts.at(-1)?.[2]||0);
      const budget=Math.max(windowSize*segmentSeconds,controls.bufferSeconds?.()??Infinity);
      const recovery=controls.recovery?.();
      const catchUp=recovery?.seconds??(controls.catchUpSeconds?.()||0);
      let nextCursor=cursor;
      // A late first list can already exceed the analysis budget. Keep one
      // opening window before favouring the newest footage. Reconnects and
      // later windows retain their original bounded catch-up policy.
      const opening=controls.protectOpening&&last<0&&cursor===0;
      if(!opening){
        while(parts.length-nextCursor>windowSize&&end-Number(parts[nextCursor][1])>budget)nextCursor++;
      }
      if(nextCursor>cursor){
        const skipped=Number(parts[nextCursor][1])-Number(parts[cursor][1]);
        if(catchUp){
          if(backlog.at(-1)?.to===cursor)backlog.at(-1).to=nextCursor;
          else backlog.push({from:cursor,to:nextCursor});
        }
        cursor=nextCursor;
        controls.skipped?.(skipped);
      }
      while(backlog.length){
        const gap=backlog[0];
        while(gap.from<gap.to&&end-Number(parts[gap.from][1])>catchUp)gap.from++;
        if(gap.from<gap.to&&catchUp)break;
        backlog.shift();
      }
      // After EOF a busy decoder can safely queue this work. Other holds
      // (gaming, low memory or eco mode) must never block closing a stream.
      const deferred=backlog.length&&!(closed&&recovery?.hold==='analysis')&&recovery?.hold;
      const outstanding=backlog.reduce((total,g)=>g.from>=g.to?total:
        total+Number(parts[g.to-1][2])-Number(parts[g.from][1]),0);
      controls.progress?.(parts[cursor]?Math.max(0,end-Number(parts[cursor][1])):0,end,
        {seconds:outstanding,hold:deferred||null});
      if(failure?.code==='CLIPVERSE_STORAGE')throw failure;
      if(closed&&parts.length)disconnected();
      // Preserve source handles independently of the much shorter analysis input.
      const oldest=backlog[0]?.from??cursor;
      function firstSegment(at){
        const from=Number(parts[at]?.[1]??end)-(controls.lookback||0);
        const offset=parts[Math.min(at,parts.length-1)]?.[3];
        while(at>retained&&parts[at-1][3]===offset&&Number(parts[at-1][2])>from)at--;
        return at;
      }
      // A keyframe can place the actual first segment before the nominal lookback.
      const keepFrom=Number(parts[firstSegment(oldest)]?.[1]??end)-(controls.retainSeconds||0);
      while(retained<oldest&&Number(parts[retained][2])<=keepFrom){
        await fsp.rm(path.join(dir,parts[retained][0]),{force:true});
        retained++;
      }
      if(closed&&!pending&&!lastWasFinal&&cursor===parts.length&&retained<cursor&&last===latest)cursor--;
      const ready=cursor<parts.length&&(parts.length-cursor>=windowSize||closed||parts[cursor][3]!==parts.at(-1)[3]);
      // Backfill only with a free analysis lane. Never launch a second decoder.
      const gap=!ready&&!pending&&!deferred&&backlog[0];
      if(windowError)throw windowError;
      if(!pending&&(ready||gap)){
        controls.check?.();
        const at=gap?gap.from:cursor;
        // Never splice across a verified hole, including lookback and
        // catch-up. Drain the short prefix before starting the next span.
        let endIndex=Math.min(at+windowSize,parts.length)-1;
        while(endIndex>at&&parts[endIndex][3]!==parts[at][3])endIndex--;
        const boundary=endIndex<latest&&parts[endIndex+1][3]!==parts[at][3];
        const final=!gap&&(boundary||closed&&endIndex===latest);
        const first=firstSegment(at);
        const material=parts.slice(first,endIndex+1);
        const manifest='window.ffconcat';
        await fsp.writeFile(path.join(dir,manifest),material.map(([file,a,b])=>"file '"+file+"'\nduration "+(b-a).toFixed(6)).join('\n'));
        const snapshot=path.join(dir,crypto.randomUUID()+'.mp4');
        await command(ffmpeg,['-hide_banner','-nostdin','-loglevel','error','-protocol_whitelist','file','-f','concat','-safe','1','-i',manifest,'-c','copy',snapshot],{cwd:dir,signal,timeout:null,check:controls.check});
        pending=Promise.resolve().then(()=>onWindow(snapshot,Number(material[0][1]),Number(parts[endIndex][2]),final,
          Number(parts[at][1])-Number(material[0][1]),parts.slice(retained),!!gap))
          .catch(error=>{windowError=error||Error('Liveopname onderbroken.');controller.abort();}).finally(()=>{pending=null;});
        if(!gap){
          lastWasFinal=final&&!boundary;
          last=endIndex;
          cursor=final?endIndex+1:cursor+(controls.stride||1);
        }
        // History in a fresh scan can cover an entire skipped range.
        for(const item of backlog){
          if(first<=item.from&&endIndex>=item.from)item.from=endIndex+1;
          else if(first<item.to&&endIndex>=item.to-1)item.to=first;
        }
      }
      // Never keep a closed recorder alive waiting for gaming mode to end.
      // Unscanned ranges remain visible in coverage and can be found on VOD.
      if(closed&&!pending&&(!backlog.length||deferred)&&(lastWasFinal||cursor>=parts.length&&last>=latest))break;
      if(!closed&&Date.now()-lastSegmentAt>Math.max(90000,segmentSeconds*3000)){
        // Drain completed local segments as at normal EOF, then surface the stall.
        failure??=Error('Geen nieuwe videosegmenten ontvangen.');
        controller.abort();
        await recording;
        // A stall is not a programme end. Do not rescan an unchanged window.
        if((await readParts()).length-1<=last){
          if(pending)disconnected();
          break;
        }
      }
    }
  } finally {
    controller.abort();
    await recording;
    await pending;
    // Manual stop cancels analysis, but keep completed parts for existing drafts.
    if(controls.timeline){
      const parts=await readParts();
      if(parts.length)controls.progress?.(0,Number(parts.at(-1)[2]),{seconds:0,hold:null});
      if(controls.restartReason&&signal.reason===controls.restartReason&&parts.length){
        if(failure?.code!=='CLIPVERSE_STORAGE'&&windowError?.code!=='CLIPVERSE_STORAGE')
          await controls.timeline.handoff(parts.slice(retained),windowSize,controls.lookback||0,onWindow);
      }
    }
  }
  if(windowError)throw windowError;
  if(failure) throw failure;
  return last>=0;
}
function videoKey(match){
 if(match.kind!=='video')return match.url;
 return match.platform==='TikTok'?'tt:'+match.url.split('/').pop():match.url;
}
function youtubeChannel(input){
 const value=typeof input==='string'?input.trim():'';
 const parsed=value.match(/^(?:https:\/\/(?:www\.|m\.)?youtube\.com\/)?(@[\w.-]{3,30}|channel\/UC[\w-]{22})(?:\/(?:streams|videos|live))?\/?$/i);
 if(parsed)return parsed[1];
 if(/^[\w.-]{3,30}$/.test(value))return '@'+value;
 throw Error('Gebruik een YouTube-kanaalnaam of kanaallink.');
}
function youtubeEntries(entries,kind,seen=new Set()){
 const rows=[],ids=new Set();
 for(const e of entries||[]){
  if(!e||!/^[-\w]{11}$/.test(e.id)||ids.has(e.id)||!Number.isFinite(e.duration)||e.duration<=0)continue;
  if(kind==='streams'?e.live_status!=='was_live':!['not_live',null,undefined].includes(e.live_status))continue;
  if(['private','premium_only','subscriber_only','needs_auth'].includes(e.availability))continue;
  const url='https://www.youtube.com/watch?v='+e.id;
  if(seen.has(url))continue;
  ids.add(e.id);
  rows.push({url,title:String(e.title||'Zonder titel'),duration:e.duration,kind,views:Number.isFinite(e.view_count)?e.view_count:null});
 }
 return rows;
}
async function archive(handle,signal,{kind='streams',limit=10,seen}={}){
 const channel=youtubeChannel(handle);
 if(!['streams','videos'].includes(kind)||![10,25,50].includes(limit))throw Error('Ongeldige YouTube-selectie.');
 const wheels=JSON.parse(fs.readFileSync(tool,'utf8')).map(name=>path.join(path.dirname(tool),name));
 const url='https://www.youtube.com/'+channel+'/'+kind;
 const data=await backgroundInfo('catalog',signal,()=>command('py.exe',['-3','-B','-m','yt_dlp','--ignore-config','--no-plugin-dirs',...retryArgs,'--flat-playlist','--playlist-end',String(limit),'--dump-single-json','--skip-download','--no-warnings','--',url],{signal,timeout:30000,pythonPath:wheels.join(path.delimiter)}));
 return youtubeEntries(JSON.parse(data).entries,kind,seen);
}
function captionKey(input){
 try{
  const match=recognize(input);
  if(match.platform==='YouTube'&&match.kind==='video')return new URL(match.url).searchParams.get('v');
 }catch{}
}
async function youtubeCaptions(input,cache,signal){
 const id=captionKey(input);
 if(!id)return [];
 const read=async file=>{
  if((await fsp.stat(file)).size>12000000)throw Error('Ondertiteling te groot.');
  const {events}=JSON.parse(await fsp.readFile(file,'utf8'));
  if(!Array.isArray(events))throw Error('Geen ondertitels.');
  return events;
 };
 const file=path.join(cache,id+'.en.json3');
 signal?.throwIfAborted();
 try{return await read(file)}catch{}
 const lease=await network.startDownload(signal);
 let tmp;
 try{
  signal?.throwIfAborted();
  // Another worker may have filled the cache while we waited.
  try{return await read(file)}catch{}
  await fsp.mkdir(cache,{recursive:true});
  tmp=await fsp.mkdtemp(path.join(cache,'sub-'));
  let received=0;
  const meter=downloadMeter(bytes=>{received+=bytes;lease.received(bytes)});
  const check=()=>{
   for(const name of fs.readdirSync(tmp)){
    if(name.startsWith('source.')&&fs.statSync(path.join(tmp,name),{throwIfNoEntry:false})?.size>12000000)
     throw Error('Ondertiteling te groot.');
   }
  };
  const started=Date.now();
  try{
   await extractor([...common,'--retries','1','--skip-download','--write-auto-subs','--write-subs',
    '--limit-rate',String(lease.rate),'--max-filesize','12000000','--newline','--progress','--progress-delta','1',
    '--progress-template','download:CLIPVERSE:%(progress._percent_str)s|%(progress.downloaded_bytes)s|captions',
    '--sub-langs','en','--sub-format','json3','-o','source.%(ext)s','--',recognize(input).url],
    {cwd:tmp,signal,timeout:45000,onOutput:meter,check});
  }catch(error){
   const code=sourceFailure(error);
   if(!signal?.aborted&&['CLIPVERSE_RATE','CLIPVERSE_TIMEOUT','CLIPVERSE_NETWORK'].includes(code))
    network.probe(Date.now()-started,false,'subtitles',code);
   throw error;
  }
  signal?.throwIfAborted();
  const result=path.join(tmp,'source.en.json3');
  const size=(await fsp.stat(result)).size;
  if(size>received)lease.received(size-received);
  const events=await read(result);
  await fsp.rename(result,file).catch(()=>{});
  return events;
 }finally{
  lease.release();
  if(tmp)await fsp.rm(tmp,{recursive:true,force:true});
 }
}
module.exports={youtubeCaptions,captionKey,youtubeEntries,youtubeChannel,archive,videoKey,recognize,resolveLink,inspect,download,capture,hasTool,tiktokDownloadAvailable};
