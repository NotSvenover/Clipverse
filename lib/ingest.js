const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const {spawn} = require('node:child_process');
const {setTimeout: delay} = require('node:timers/promises');
const {ffmpeg,scratchDirectory} = require('./media');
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
  let match = recognize(input);
  if (match.kind !== 'shortlink') return match;
  for (let hop=0; hop<4; hop++) {
    const response = await fetch(match.url, {redirect:'manual',signal:AbortSignal.any([AbortSignal.timeout(6000),...(signal?[signal]:[])])});
    const location = response.headers.get('location');
    await response.body?.cancel();
    if (!location || response.status < 300 || response.status >= 400) break;
    const next=new URL(location,match.url);
    if(next.protocol!=='https:')break;
    match = recognize(next.href);
    if (match.platform !== 'TikTok') break;
    if (match.kind === 'video') return match;
  }
  throw Error('Open de TikTok-deellink en plak de volledige postlink.');
}

async function command(exe, args, {cwd, signal, timeout=60000, onOutput, check, pythonPath, rollingLog=false}={}) {
  signal?.throwIfAborted();
  const temp = scratchDirectory();
  await fsp.mkdir(temp, {recursive:true});
  const log = path.join(temp, crypto.randomUUID() + '.log');
  const fd = fs.openSync(log,rollingLog?'ax':'wx');
  let child;
  try {
    signal?.throwIfAborted();
    child = spawn(exe,args,{cwd,windowsHide:true,env:{...process.env,TMP:temp,TEMP:temp,TMPDIR:temp,...(pythonPath?{PYTHONPATH:pythonPath,PYTHONNOUSERSITE:"1"}:{})},stdio:['ignore',fd,fd]});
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
      const out=await fsp.readFile(log,'utf8');
      if(code!==0){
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

const common = ['--ignore-config','--no-cache-dir','--no-playlist','--no-warnings','--no-colors','--socket-timeout','60','--retries','10','--fragment-retries','10','--js-runtimes','node:'+process.execPath,'--ffmpeg-location',ffmpeg];
const tiktokDownloadId=/^download(?:_addr)?(?:-[0-9]+)?$/;
const tiktokDownloadAvailable=raw=>raw.formats?.some(format=>format.url&&!format.has_drm&&tiktokDownloadId.test(format.format_id||''))===true;

async function inspect(input, signal, liveFormat=false) {
  const match=await resolveLink(input,signal);
  let raw;
  try {
    const output=await extractor([...common,'--dump-single-json','--skip-download','--',match.url],{signal});
    raw=JSON.parse(output);
  } catch(error) {
    if(signal?.aborted) throw error;
    if(/offline|not currently live|not live|not live right now|scheduled|will begin|is not live/i.test(error.message) && ['channel','stream'].includes(match.kind)){
      return {meta:{...match,title:match.url.split('/').at(match.platform==='YouTube'?-2:-1),liveStatus:'offline'}};
    }
    if(error.code==='ENOENT') throw Error('Installeer yt-dlp met npm run setup.');
    throw error;
  }
  if(raw.has_drm || raw._type==='playlist') throw Error('Deze bron bevat geen toegankelijke individuele video.');
  const resolved=recognize(raw.webpage_url || match.url);
  if(match.kind==='video'&&['YouTube','TikTok'].includes(match.platform)&&
    (resolved.platform!==match.platform||resolved.kind!=='video'||videoKey(match)!==videoKey(resolved)))throw Error('De videolink verwijst naar een andere post.');
  const thumbnail=typeof raw.thumbnail==='string' && /^https:\/\//.test(raw.thumbnail) ? raw.thumbnail : null;
  const liveStatus=raw.is_live?'live':raw.live_status==='was_live'?'replay':raw.live_status==='post_live'?'processing':raw.live_status==='is_upcoming'?'upcoming':'video';
  if(liveFormat && liveStatus==='live'){
    const variants=(raw.formats||[]).filter(format=>['m3u8','m3u8_native'].includes(format.protocol)&&format.url&&!format.has_drm&&format.vcodec!=='none'&&format.acodec!=='none');
    const chosen=variants.findLast(format=>format.height<=1080)||variants.at(-1);
    if(!chosen)throw Error('Geen openbare HLS-videostream met beeld en geluid beschikbaar.');
    raw={...raw,...chosen,http_headers:{...raw.http_headers,...chosen.http_headers}};
  }
  const published=Number.isFinite(raw.timestamp)?new Date(raw.timestamp*1000).toJSON():null;
  return {meta:{...match,originalUrl:resolved.url,title:raw.title || match.url,creator:raw.uploader||raw.channel||'',thumbnail,broadcastId:raw.id||null,broadcastStarted:raw.release_timestamp?raw.release_timestamp*1000:null,duration:Number.isFinite(raw.duration)?raw.duration:null,published,language:raw.language||null,liveStatus,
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
  const output=await extractor([...common,...proof,'--newline','--progress','--progress-delta','5',
    '--progress-template','download:CLIPVERSE:%(progress._percent_str)s',
    '-f',format,'--merge-output-format','mp4','-o','video.%(ext)s','--',meta.originalUrl||meta.url],
  {cwd:dir,signal,timeout:null,rollingLog:true,onOutput:chunk=>{
    const values=[...chunk.matchAll(/CLIPVERSE:\s*([\d.]+)%/g)];
    if(values.length) progress(Number(values.at(-1)[1]));
  },check});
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
  const headers=Object.entries(raw.http_headers||{}).filter(([name,value])=>/^[\w-]+$/.test(name)&&!/[\r\n]/.test(value)&&['user-agent','accept','referer','origin'].includes(name.toLowerCase()));
  let retained=0;
  let finished=false, failure, cursor=0, last=-1, lastWasFinal=false, pending, lastSegmentAt=Date.now(), latest=-1;
  const controller=new AbortController();
  // De opnametimer stopt alleen de recorder. Afgeronde segmenten blijven bruikbaar.
  const captureSignal=AbortSignal.any([signal,controller.signal,controls.recordingDeadline].filter(Boolean));
  const recording=command(ffmpeg,['-hide_banner','-nostdin','-loglevel','error','-rw_timeout','60000000',
    '-protocol_whitelist','https,http,tls,tcp,crypto','-f','hls',
    ...(headers.length?['-headers',headers.map(([k,v])=>k+': '+v+'\r\n').join('')]:[]),
    '-i',stream.href,'-map','0:v:0','-map','0:a:0?','-c','copy',
    ...(seconds?['-t',String(seconds)]:[]),'-f','segment',
    '-segment_time',String(segmentSeconds),'-reset_timestamps','1','-segment_list','parts.csv','part-%06d.mp4'],
    {cwd:dir,signal:captureSignal,timeout:null,rollingLog:true,check:controls.check}).catch(error=>{if(!controls.recordingDeadline?.aborted||error.code==='CLIPVERSE_STORAGE')failure??=error;}).finally(()=>{finished=true;});
  try {
    while(true){
      await delay(500,undefined,{signal});
      const csv=await fsp.readFile(path.join(dir,'parts.csv'),'utf8').catch(error=>{if(error.code!=='ENOENT')throw error;return '';});
      const parts=csv.split('\n').map(line=>line.trim().split(',')).filter(([file,start,end])=>segmentPattern.test(file)&&Number(end)>Number(start));
      if(parts.length-1>latest){latest=parts.length-1;lastSegmentAt=Date.now();}
      const end=Number(parts.at(-1)?.[2]||0);
      const budget=Math.max(windowSize*segmentSeconds,controls.bufferSeconds?.()??Infinity);
      let nextCursor=cursor;
      while(parts.length-nextCursor>windowSize && end-Number(parts[nextCursor][1])>budget)nextCursor++;
      if(nextCursor>cursor){
        const skipped=Number(parts[nextCursor][1])-Number(parts[cursor][1]);
        // Drop expired files below after accounting for the retained setup.
        cursor=nextCursor;
        controls.skipped?.(skipped);
      }
      controls.progress?.(parts[cursor]?Math.max(0,end-Number(parts[cursor][1])):0,end);
      if(failure?.code==='CLIPVERSE_STORAGE')throw failure;
      // Keep preceding segments without delaying the first window or changing the stride.
      const keepFrom=Number(parts[cursor]?.[1]??end)-(controls.lookback||0);
      while(retained<cursor&&Number(parts[retained][2])<=keepFrom){
        await fsp.rm(path.join(dir,parts[retained][0]),{force:true});
        retained++;
      }
      // When a stream ends on a stride boundary, revisit the reserved reaction tail.
      if(finished&&!pending&&!lastWasFinal&&cursor===parts.length&&retained<cursor&&last===latest)cursor--;
      const window=parts.slice(cursor,cursor+windowSize);
      const endIndex=cursor+window.length-1;
      const needsTail=finished&&endIndex===latest&&!lastWasFinal;
      if(!pending && window.length && (endIndex>last||needsTail) && (window.length===windowSize || finished)){
        controls.check?.();
        const final=finished && endIndex===latest;
        lastWasFinal=final;
        const manifest='window.ffconcat';
        const material=parts.slice(retained,endIndex+1);
        await fsp.writeFile(path.join(dir,manifest),material.map(([file])=>"file '"+file+"'").join('\n'));
        const snapshot=path.join(dir,crypto.randomUUID()+'.mp4');
        await command(ffmpeg,['-hide_banner','-nostdin','-loglevel','error','-protocol_whitelist','file','-f','concat','-safe','1','-i',manifest,'-c','copy',snapshot],{cwd:dir,signal,timeout:null,check:controls.check});
        pending=Promise.resolve().then(()=>onWindow(snapshot,Number(material[0][1]),Number(window.at(-1)[2]),final,Number(window[0][1])-Number(material[0][1])))
          .catch(error=>{failure=error;controller.abort();}).finally(()=>{pending=null;});
        last=endIndex;
        const next=final?parts.length:cursor+(controls.stride||1);
        // The next pass removes only material outside the lookback.
        cursor=next;
      }
      if(controller.signal.aborted)throw failure||Error('Liveopname onderbroken.');
      if(finished && !pending && (lastWasFinal||!window.length&&last>=latest))break;
      if(!finished && Date.now()-lastSegmentAt>Math.max(90000,segmentSeconds*3000)){
        controller.abort();
        throw Error('Geen nieuwe videosegmenten ontvangen.');
      }
    }
  } finally {controller.abort();await recording;await pending;}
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
 const data=await command('py.exe',['-3','-B','-m','yt_dlp','--ignore-config','--no-plugin-dirs','--flat-playlist','--playlist-end',String(limit),'--dump-single-json','--skip-download','--no-warnings','--',url],{signal,timeout:30000,pythonPath:wheels.join(path.delimiter)});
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
 try{return await read(file)}catch{}
 await fsp.mkdir(cache,{recursive:true});
 const tmp=await fsp.mkdtemp(path.join(cache,'sub-'));
 try{
  await extractor([...common,'--retries','1','--skip-download','--write-auto-subs','--write-subs','--sub-langs','en','--sub-format','json3','-o','source.%(ext)s','--',recognize(input).url],{cwd:tmp,signal,timeout:45000});
  const result=path.join(tmp,'source.en.json3');
  const events=await read(result);
  await fsp.rename(result,file).catch(()=>{});
  return events;
 }finally{await fsp.rm(tmp,{recursive:true,force:true})}
}
module.exports={youtubeCaptions,captionKey,youtubeEntries,youtubeChannel,archive,videoKey,recognize,resolveLink,inspect,download,capture,hasTool,tiktokDownloadAvailable};
