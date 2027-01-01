// Layer positions refer to the finished timeline. A replay's seek refers to the
// unedited local recording, even when withMontage has built a temporary sequence.
const fs=require('node:fs');
const {dimensions}=require('./finishing');
const cropSource=require('../public/layer-crop');
const {box,span,limits,speeds,sourceTime,sourceLength,graphic,inputCount,ducking}=require('../public/layers');
const kinds=['text','insert','replay','effect','transition','sound','comparison','detail'];
// Adjust luma and chroma together. Repeated alpha blending on subsampled
// chroma turns saturated red into brown instead of dimming it as on canvas.
const channel=(ratio,pivot='(maxval+minval)/2')=>'(val-'+pivot+')*'+ratio+'+'+pivot;
const adjust=(ratio,pivot)=>'lutyuv=y='+channel(ratio,pivot)+':u='+channel(ratio)+':v='+channel(ratio);
const effects={gray:'hue=s=0',dim:adjust(.65,'minval'),contrast:adjust(1.3)};
const transitions=['black','white','in','out'];

function number(value,min,max,fallback){
 if(value===undefined&&fallback!==undefined)return fallback;
 if(!Number.isFinite(value)||value<min||value>max)throw Error('Controleer de tijd, positie of sterkte van je montagelaag.');
 return Math.round(value*100000)/100000;
}
function flag(value,fallback=false){
 if(value===undefined)return fallback;
 if(typeof value!=='boolean')throw Error('Kies aan of uit voor deze montagelaag.');
 return value;
}
function id(value){
 if(typeof value!=='string'||!/^[a-zA-Z0-9_-]{1,96}$/.test(value))throw Error('Ongeldige laag of mediabron.');
 return value;
}
function audio(item,volume,mute=false){
 return {volume:number(item.volume,0,1,volume),mute:flag(item.mute,mute),
  fadeIn:number(item.fadeIn,0,30,0),fadeOut:number(item.fadeOut,0,30,0)};
}
function layer(item){
 const kind=item?.kind;
 if(!kinds.includes(kind))throw Error('Kies tekst, beeld, geluid, effect of overgang.');
 if(item.crop!==undefined&&!['insert','replay'].includes(kind))throw Error('Alleen een beeldlaag kan worden bijgesneden.');
 const row={id:id(item.id),kind,enabled:flag(item.enabled,true),at:number(item.at,0,360),duration:number(item.duration,.04,360)};
 if(item.editorial_reason!==undefined){
  if(typeof item.editorial_reason==='string'&&/^[a-z][a-z0-9_]{0,99}$/.test(item.editorial_reason))
   row.editorial_reason=item.editorial_reason;
  else if(kind!=='comparison')throw Error('Controleer de redactionele reden van de laag.');
 }
 if(kind==='detail'){
  if(typeof item.assetId!=='string'||!/^[a-f0-9]{64}$/.test(item.assetId)||
     !['repost','paw','plain'].includes(item.badge)||!['smooth','none'].includes(item.motion??'smooth')||
     item.mute===false||item.volume||row.duration>2.5)throw Error('Controleer het stille momentbeeld.');
  const available=number(item.available,.04,2.5,row.duration);
  if((item.seek??0)+row.duration>available+.002)throw Error('Houd het momentbeeld binnen het bewaarde fragment.');
  return {...row,assetId:item.assetId,badge:item.badge,motion:item.motion??'smooth',available,
   hit:number(item.hit,0,2.5,.5),seek:number(item.seek,0,2.5,0),volume:0,mute:true,
   x:number(item.x,0,1,.5),y:number(item.y,0,1,.115),size:number(item.size,.1,1,.52)};
 }
 if(kind==='comparison'){
  // An incomplete draft is editable but never yields a partial graphic.
  const picture=p=>({
   assetId:typeof p?.assetId==='string'&&/^[a-f0-9]{64}$/.test(p.assetId)?p.assetId:'',
   credit:typeof p?.credit==='string'&&p.credit.length<=160?p.credit.trim():'',
   identity:p?.identity===true,relevant:p?.relevant===true,cleared:p?.cleared===true
  });
  return {...row,left:picture(item.left),right:picture(item.right),reverse:flag(item.reverse),
   x:number(item.x,0,1,.5),y:number(item.y,.55,.8,.62),size:number(item.size,.1,.3,.22)};
 }
 if(kind==='text'){
  const clean=(value,limit,required)=>{
   if(typeof value!=='string'||value.length>limit||required&&!value.trim()||/[\\{}\p{Cc}\p{Cf}\p{Extended_Pictographic}]/u.test(value))
    throw Error('Controleer de korte tekst. Gebruik gewone letters en cijfers zonder emoji of opmaakcodes.');
   return value.trim().replace(/\s+/gu,' ');
  };
  if(item.tint!==undefined&&(typeof item.tint!=='string'||!/^[\dA-F]{6}$/i.test(item.tint)))throw Error('Kies een tekstkleur.');
  if(item.motion!==undefined&&!['none','fade','smooth'].includes(item.motion))throw Error('Kies een beschikbare tekstanimatie.');
  return {...row,label:clean(item.label??'',40,false),text:clean(item.text,56,true),
   ...(item.keepClear===undefined?{}:{keepClear:flag(item.keepClear,false)}),
   ...(item.headline===undefined?{}:{headline:flag(item.headline)}),
   ...(item.claughAccent===undefined?{}:{claughAccent:flag(item.claughAccent)}),
   ...(item.alignImageEdge===undefined?{}:{alignImageEdge:flag(item.alignImageEdge)}),
   ...(item.motion===undefined?{}:{motion:item.motion}),
   tint:item.tint?.toUpperCase(),x:number(item.x,0,1,.5),y:number(item.y,0,1,.22),size:number(item.size,.1,1,.62)};
 }
 if(kind==='effect'||kind==='transition'){
  if(!(kind==='effect'?Object.keys(effects):transitions).includes(item.style))throw Error('Kies een beschikbaar effect of een overgang.');
  return {...row,style:item.style};
 }
 if(kind!=='replay'){
  if(item.cleared!==true||typeof item.credit!=='string'||!item.credit.trim()||item.credit.length>160)
   throw Error('Bevestig het gebruiksrecht en vermeld de bron van je beeld of geluid.');
  Object.assign(row,{assetId:id(item.assetId),cleared:true,credit:item.credit.trim()});
 }
 if(kind==='replay'&&item.rate!==undefined){
  if(!speeds.includes(item.rate))throw Error('Kies een snelheid voor de herhaling.');
  row.rate=item.rate;
 }
 if(item.crop!==undefined)row.crop=cropSource.validate(item.crop);
 if(kind==='replay'&&item.freeze===true){
  if(!row.crop||item.mute===false||row.rate&&row.rate!==1)throw Error('Gebruik voor een chatbericht een stil en bijgesneden bronbeeld.');
  row.freeze=true;
 }
 const sound=kind==='sound';
 if(sound&&item.duck!==undefined)row.duck=flag(item.duck);
 Object.assign(row,{seek:number(item.seek,0,604800,0)},audio(item,sound?.35:1,!sound));
 if(!sound)Object.assign(row,{x:number(item.x,0,1,.5),y:number(item.y,0,1,.5),size:number(item.size,.1,1,.6)});
 return row;
}
function options(input,previous={}){
 const layers=input.layers===undefined?previous.layers:input.layers;
 const source=input.sourceAudio===undefined?previous.sourceAudio:input.sourceAudio;
 const settings={};
 for(const [key,min] of [['cutawayStart',0],['cutawayLimit',.04]]){
  const value=input[key]===undefined?previous[key]:input[key];
  if(value!==undefined)settings[key]=value===null?null:number(value,min,360);
 }
 if(input.hideGroupShot!==undefined||previous.hideGroupShot!==undefined)
  settings.hideGroupShot=flag(input.hideGroupShot,previous.hideGroupShot===true);
 if(layers!==undefined){
  if(!Array.isArray(layers)||layers.length>limits.layers)throw Error('Gebruik maximaal '+limits.layers+' lagen per montage.');
  settings.layers=layers.map(layer);
  if(new Set(settings.layers.map(item=>item.id)).size!==layers.length)throw Error('Elke laag heeft een eigen nummer nodig.');
  if(inputCount(settings.layers)>limits.inputs)
   throw Error('Gebruik maximaal '+limits.inputs+' actieve beeld- en geluidsfragmenten per montage.');
 }
 if(source!==undefined){
  if(source!==null&&(typeof source!=='object'||Array.isArray(source)))throw Error('Controleer het oorspronkelijke geluid.');
  settings.sourceAudio=source===null?null:{...audio(source,1),offset:number(source.offset,-30,30,0)};
 }
 return settings;
}

// Older suggestions remain attached to their vetted asset and caption cue.
// The editor may shorten them, but it never reads beyond the selected media.
function legacyTiming(clip,insert){
 if(!insert||clip.cutawayStart==null&&clip.cutawayLimit==null)return insert;
 const cutawayStart=clip.cutawayStart==null?null:number(clip.cutawayStart,0,360);
 const cutawayLimit=clip.cutawayLimit==null?null:number(clip.cutawayLimit,.04,360);
 return require('../public/reaction-interval').adjust({...clip,cutawayStart,cutawayLimit},insert);
}

// Never accept a file name or a filter expression from a saved draft. Lookup is
// the server's own record reader; disabled or trimmed-out layers need no file.
function resolve(clip,row,get){
 const sound=row.kind==='sound',replay=row.kind==='replay';
 const asset=get?.(id(replay?clip.sourceId:row.assetId),sound?'music':'source');
 const file=asset?.file,media=sound?asset:asset?.media;
 if(!asset||asset.trashedAt||asset.temporary&&!replay||typeof file!=='string'||!/^([a-z]:[\\/]|\/[^/])/i.test(file)||
    !Number.isFinite(media?.duration)||!fs.statSync(file,{throwIfNoEntry:false})?.isFile())
  throw Error('Een laag mist lokaal beeld of geluid. Vervang de bron of zet de laag uit.');
 if(!sound&&(!Number.isFinite(media.width)||!Number.isFinite(media.height)||media.width<=0||media.height<=0))
  throw Error('Dit tussenbeeld heeft geen bruikbare afmetingen.');
 if(row.seek>=media.duration||sourceTime(row,row.duration)>media.duration+.002)
  throw Error('Het gekozen fragment is te kort. Verlaag ‘Vanaf bron’ of de duur van de laag.');
 return {file,media};
}

const sec=value=>Number(value.toFixed(5));
const when=(start,end)=>":enable='gte(t,"+sec(start)+")*lt(t,"+sec(end)+")'";
function transition(row){
 const {at,duration,style}=row,end=at+duration;
 const color=style==='white'?'white':'black';
 const fade=(type,a,b)=>'fade=t='+type+':st='+sec(a)+':d='+sec(b-a)+':color='+color+when(a,b);
 if(style==='in'||style==='out')return fade(style,at,end);
 const mid=at+duration/2;
 return fade('out',at,mid)+','+fade('in',mid,end);
}
function fades(row,video=false){
 // Hard camera cuts cover a silent backing shot. Short audio ramps
 // suppress clicks without flashing that backing image for a frame.
 if(!video&&row.kind==='insert'&&row.editorial_reason==='archive_dialogue'&&!row.fadeIn&&!row.fadeOut){
  row={...row,fadeIn:.008,fadeOut:.018};
 }
 let result='';
 const filter=video?',fade=alpha=1:':',afade=';
 if(row.fadeIn)result+=filter+'t=in:d='+row.fadeIn;
 if(row.fadeOut)result+=filter+'t=out:st='+sec(row.duration-row.fadeOut)+':d='+row.fadeOut;
 return result;
}
function overlay(row,index,media,w,h,position){
 const rect=row.crop?cropSource.validate(row.crop,media):media;
 const frame=position??box(row,w,h,rect.width*(media.sar||1),rect.height);
 const crop=row.crop?',crop='+rect.width+':'+rect.height+':'+rect.left+':'+rect.top:'';
 const timed=row.rate&&row.rate!==1;
 // Canvas elapsed time is rounded to 1/100000 s. Compare on that same
 // integer grid, even when a frame is at e.g. 2/30 s and at is 0.06667.
 const start=Math.round(row.at*1e5),end=start+Math.round(row.duration*1e5);
 const gate=":enable='gte(round(t*100000),"+start+")*lt(round(t*100000),"+end+")'";
 // Make frame zero available at the lower edge of its rounding interval.
 // This is an integer AVTB offset. Only the half-open gate controls visibility.
 const offset=Math.max(0,start*10-5);
 const clock='settb=AVTB,setpts='+(timed?'(PTS-STARTPTS)/'+row.rate:'PTS-STARTPTS');
 // Freeze after cropping so a scrolling chat can never switch viewers mid-line.
 const pad=row.freeze?2*Math.round(w/108):0;
 // Render the soft corners once, before duplicating the selected frame.
 const card=row.freeze?",pad=iw+"+2*pad+":ih+"+2*pad+":"+pad+":"+pad+":color=0x0a090d,geq=lum='lum(X,Y)':cb='cb(X,Y)':cr='cr(X,Y)':a='255*clip("+
  (pad+1)+"-sqrt(pow(max(0,"+pad+"-min(X,W-1-X)),2)+pow(max(0,"+pad+"-min(Y,H-1-Y)),2)),0,1)',tpad=stop_mode=clone:stop_duration="+row.duration:'';
 // On any playback rate the input can end between two output ticks.
 // Keep its last picture available until the first inactive output frame.
 return '[layerBase'+index+'];['+index+':v:0]'+clock+crop+(row.freeze?',trim=end_frame=1':'')+',scale='+frame.w+':'+frame.h+
  ',setsar=1,format=yuva420p'+card+fades(row,true)+',setpts=PTS+'+offset+'[layer'+index+'];[layerBase'+index+'][layer'+index+
  ']overlay='+(frame.x-pad)+':'+(frame.y-pad)+':eof_action=repeat:repeatlast=1'+gate;
}
const stereo='aresample=48000,aformat=channel_layouts=stereo';
const delay=seconds=>seconds>0?',adelay='+Math.round(seconds*48000)+'S:all=1':'';
function duckFilter(windows){
 if(!windows.length)return '';
 const {attack,release,depth}=ducking;
 const envelope=windows.map(([a,b])=>
  'clip(min(1+(t-'+a+')/'+attack+',1+('+b+'-t)/'+release+'),0,1)').join('+');
 return "volume='1-"+depth+"*("+envelope+")':eval=frame";
}
function soundtrack(source,audioFilter,tracks,duration,hasAudio,clip){
 const {limiter:protect,normalize}=require('./finishing');
 const protectedMix=audioFilter.endsWith(','+protect);
 // Protect the finished mix after track gain instead of applying two limiters.
 if(protectedMix)audioFilter=audioFilter.slice(0,-protect.length-1);
 // A spoken full-screen opener is part of the dialogue. Normalizing
 // only the underlying recording changes the relative edit levels.
 const joint=protectedMix&&audioFilter.includes(normalize)&&tracks.some(({row})=>
  row.kind==='insert'&&row.at===0&&row.size===1&&row.volume>0&&!row.mute&&!row.duck);
 if(joint)audioFilter=audioFilter.replace(normalize,'');
 const shift=source?.offset||0,lead=Math.max(0,shift);
 const gain=source?.mute?0:source?.volume??1;
 const primary=hasAudio&&gain&&Math.abs(shift)<duration?
  '[0:a:0]atrim=duration='+duration+',asetpts=PTS-STARTPTS,'+audioFilter+','+stereo+
  (shift<0?',atrim=start='+(-shift)+',asetpts=PTS-STARTPTS':'')+',volume='+gain+
  (source?fades(span({...source,at:0,duration:duration-Math.abs(shift)},duration)):'')+delay(lead)+',apad':
  'anullsrc=r=48000:cl=stereo';
 let graph=primary+',atrim=duration='+duration+'[voice]';
 if(!tracks.length)return protectedMix?graph.replace(/\[voice\]$/,','+protect+'[voice]'):graph;
 const labels=['[voice]'],beds=[];
 for(const {row,index} of tracks){
  const label='[sound'+index+']';
  const tempo=row.rate&&row.rate!==1?',atempo='+row.rate:'';
  graph+=';['+index+':a:0]asetpts=PTS-STARTPTS,'+stereo+tempo+',atrim=duration='+row.duration+',volume='+row.volume+
   fades(row)+delay(row.at)+label;
  (row.duck?beds:labels).push(label);
 }
 if(beds.length){
  const filter=duckFilter(ducking.windows(clip,duration,hasAudio,source));
  if(!filter)labels.push(...beds);
  else{
   // Apply one envelope after all delays, including simultaneous music layers.
   graph+=';'+beds.join('')+(beds.length>1?'amix=inputs='+beds.length+':duration=longest:normalize=0,':'')+
    'asetnsamples=n=480:p=0,'+filter+'[bed]';
   labels.push('[bed]');
  }
 }
 return graph+';'+labels.join('')+'amix=inputs='+labels.length+':duration=first:normalize=0,'+
  (joint?normalize+'aresample=48000,':'')+(protectedMix?protect:'alimiter=limit=0.94:level=0:latency=1')+'[mix]';
}

// Build inputs once. Retrying an encode without loudness normalization must not
// append duplicate media inputs or move any layers to another output timestamp.
function compose(clip,inputMedia,filter,extra,formats,get,warnings,scratch){
 const {layers=[],sourceAudio}=scratch?.settings??options(clip);
 if(!layers.length&&!sourceAudio)return audioFilter=>[...filter,'-af',audioFilter];
 const duration=sec(clip.end-clip.start),[w,h]=dimensions(clip,inputMedia);
 let graph=filter[1];
 const tracks=[];
 for(const raw of layers){
  if(!raw.enabled)continue;
  const row=span(raw,duration);
  if(row.duration+0.002<raw.duration)warnings.push('Een laag valt deels of helemaal buiten de montage. De oorspronkelijke tijden zijn bewaard.');
  if(row.duration<=0||row.kind==='text')continue;
  let operation;
  if(row.kind==='detail'){
   const prepared=scratch?.details?.get(row.id);
   if(!prepared)throw Error('Het momentbeeld kon niet worden voorbereid.');
   const index=1+extra.filter(arg=>arg==='-i').length;
   formats[index]='image2pipe';
   extra.push('-f','image2pipe','-framerate',String(prepared.fps),'-c:v','png','-i',prepared.file);
   operation=overlay(row,index,require('../public/context-motion'),w,h);
  }else if(row.kind==='comparison'){
   if(!graphic.ready(row))continue;
   const frame=graphic.shelf(row,w,h,require('./short-captions').safeZone(clip));
   if(!frame)continue;
   const file=require('./comparison-art').prepare(row,get,scratch);
   if(!file)continue;
   const index=1+extra.filter(arg=>arg==='-i').length;
   formats[index]='rawvideo';
   extra.push('-f','rawvideo','-pixel_format','rgba','-video_size',3*graphic.side+'x'+graphic.side,'-i',file);
   operation=overlay(row,index,null,w,h,frame);
  }else if(row.kind==='effect')operation=','+effects[row.style]+when(row.at,row.at+row.duration);
  else if(row.kind==='transition')operation=','+transition(row);
  else{
   const sound=row.kind==='sound';
   if(sound&&(row.mute||!row.volume))continue;
   const {file,media}=resolve(clip,row,get);
   const index=1+extra.filter(arg=>arg==='-i').length;
   if(sound)formats[index]='wav,mp3,flac,ogg,aac,mov';
   extra.push('-ss',String(row.seek),'-t',String(sourceLength(row)),'-i',file);
   if(!sound)operation=overlay(row,index,media,w,h);
   if(!row.mute&&row.volume){
    if(sound||media.audio)tracks.push({row,index});
    else warnings.push('Het tussenbeeld heeft geen geluid.');
   }
  }
  if(operation){
   if(!graph.includes(',ass='))throw Error('De beeldlaag kan niet vóór de ondertitels worden geplaatst.');
   graph=graph.replace(',ass=',()=>operation+',ass=');
  }
 }
 if(filter[0]==='-vf')graph='[0:v]'+graph+'[out]';
 const video=['-map','[out]'];
 if(!tracks.length&&(!sourceAudio||!inputMedia?.audio))return audioFilter=>
  ['-filter_complex',graph,...video,'-map','0:a:0?','-af',audioFilter];
 const mix=audioFilter=>['-filter_complex',graph+';'+soundtrack(sourceAudio,audioFilter,tracks,duration,inputMedia?.audio,clip),
  ...video,'-map',tracks.length?'[mix]':'[voice]'];
 mix.addedAudio=tracks.length>0;
 return mix;
}
function usesSource(clip,id){
 return Boolean(id&&clip?.layers?.some(item=>item.kind==='insert'&&item.assetId===id));
}
module.exports={options,compose,usesSource,legacyTiming};
