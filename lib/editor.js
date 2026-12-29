const fs=require('node:fs/promises');
const path=require('node:path');
const media=require('./media');
const {montageCaptions}=require('./short-captions');
const {validatedLayers,montageLayers}=require('./frame-layers');

const {validated:segmentsFor,editSegments,durationOf}=require('../public/cut-order');
function studioOptions(input,clip){
 const number=(key,min,max,fallback)=>Number.isFinite(input[key])?Math.min(max,Math.max(min,input[key])):clip[key]??fallback;
 const dialogueOptions=require('../public/dialogue-controls').options(clip.dialoguePlan,input.dialogueOptions,clip.dialogueOptions);
 const backdrop=['ink','blur'].includes(input.wideBackdrop)?input.wideBackdrop:clip.wideBackdrop;
 return {
  ...require('./layers').options(input,clip),
  ...(dialogueOptions?{dialogueOptions}:{}),
  ...(['ink','blur'].includes(backdrop)?{wideBackdrop:backdrop}:{}),
  captionCheckText:typeof input.captionCheckText==='boolean'?input.captionCheckText:clip.captionCheckText===true,
  captionFit:typeof input.captionFit==='boolean'?input.captionFit:clip.captionFit===true,
  captionFlow:['focus','reveal'].includes(input.captionFlow)?input.captionFlow:clip.captionFlow??'reveal',
  ...(clip.editorial&&typeof input.noteText==='string'?{editorial:{...clip.editorial,text:input.noteText.trim().slice(0,52)}}:{}),
  speed:number("speed",.5,2,1),...require('./finishing').options(input,clip),wordsPerGroup:Math.round(number('wordsPerGroup',1,8,5)),accent:/^[0-9a-f]{6}$/i.test(input.accent)?input.accent:clip.accent||'DFCC4C',cropX:number('cropX',0,1,.5),cropY:number('cropY',0,1,.5),zoom:number('zoom',1,5,1),
  blur:number('blur',4,35,22),safeInset:number('safeInset',0,120,0),captionSize:number('captionSize',38,100,clip.captionStyle==='minimal'?50:76),
  captionOutline:number('captionOutline',0,12,clip.captionProfile==='dynamic'?0:7),reducedMotion:typeof input.reducedMotion==='boolean'?input.reducedMotion:!!clip.reducedMotion,captionBottom:number('captionBottom',0,1580,0),
  captionX:Math.round(number('captionX',0,1080,0)),
  captionFont:['Arial','Arial Black','Arial Narrow','Verdana','Georgia'].includes(input.captionFont)?input.captionFont:clip.captionFont??'Arial',
  hideCaptions:(input.hideCaptions??clip.hideCaptions)===true,
  cutawayExtra:number('cutawayExtra',0,1.5,0),hideCutaway:(input.hideCutaway??clip.hideCutaway)===true,
  eraseSubtitles:(input.eraseSubtitles??clip.eraseSubtitles)===true,
  eraseY:number('eraseY',1,96,72),eraseH:number('eraseH',2,30,10),
  fitInset:(input.fitInset??clip.fitInset)!==false,
  frameLayers:input.frameLayers===undefined?clip.frameLayers:validatedLayers(input.frameLayers),
  gameZoom:number('gameZoom',1,2,1),gameTop:(input.gameTop??clip.gameTop)===true,gameFocus:number('gameFocus',0,1,.5),
  titlePlacement:['bands','overlay','stage'].includes(input.titlePlacement)?input.titlePlacement:clip.titlePlacement??'bands',
  titleScale:number('titleScale',.6,1,1),titleY:number('titleY',120,1100,180),gameY:number('gameY',0,1,.5),
  titlePoster:typeof input.titlePoster==='boolean'?input.titlePoster:clip.titlePoster===true,
  titleStyle:['gold','story','vault','card','classic'].includes(input.titleStyle)?input.titleStyle:clip.titleStyle??'classic',
  ...require('../public/title-controls').options(input,clip),
  titleTint:['claugh','ice','red','coral','rose','salmon','berry','yellow','mint','pink','orange'].includes(input.titleTint)?input.titleTint:clip.titleTint??'claugh',
  normalizeAudio:typeof input.normalizeAudio==='boolean'?input.normalizeAudio:clip.normalizeAudio!==false
 };
}
async function withMontage(clip,source,tmp,signal,work){
 const speed=clip.speed??1;
 if(speed===1&&!clip.segments?.some((part,i)=>i&&part.start!==clip.segments[i-1].end))return work(clip,source);
 clip={...clip,segments:clip.segments??[{start:clip.start,end:clip.end}]};
 const dir=await fs.mkdtemp(path.join(tmp,'sequence-'));
 const file=path.join(dir,'sequence.mp4');
 try{
  const clock=require('./montage-clock');
  // An input duration would include keyframe pre-roll. The graph already
  // bounds each input by its exact frame and sample counts.
  const runs=require('../public/cut-order').runs(clip.segments);
  const {filter,fps}=clock.graph(runs,source.media,speed);
  let tried=false;
  const encode=async accelerated=>{
   if(tried)await fs.rm(file,{force:true});
   tried=true;
   const args=runs.flatMap(part=>{
    const input=clock.input(source.file,part.start);
    if(accelerated)input.splice(input.indexOf('-i'),0,'-c:v','av1_cuvid','-resize','1920x1080');
    return input;
   });
   const {log}=await media.run(['-y',...(accelerated?['-xerror']:[]),...args,'-filter_complex',filter,
    '-map','[v]',...(source.media.audio?['-map','[a]','-c:a','aac','-b:a','256k']:[]),
    '-r',String(fps),'-c:v','libx264','-preset','ultrafast','-crf',accelerated?'12':'15','-threads','4',file],undefined,undefined,undefined,signal);
   return {info:await media.probe(file,signal),log};
  };
  const info=await media.trySequence(clip,source,signal,()=>encode(true))??(await encode(false)).info;
  if(Math.abs(info.duration-durationOf(clip)/speed)>.22)throw Error('Montageduur wijkt af van de geselecteerde bronsegmenten.');
  const warnings=[...(clip.warnings||[])];
  if(clip.segments.some(p=>clip.captions.some(c=>!c.words?.length&&((c.start<p.start&&c.end>p.start)||(c.start<p.end&&c.end>p.end)))))warnings.push('Een montagesnede kruist een ondertitel zonder woordtijdcodes.');
  let peak=0,offset=0;
  for(const part of clip.segments){
   if(clip.peak>=part.start&&clip.peak<part.end)peak=offset+clip.peak-part.start;
   offset+=part.end-part.start;
  }
  const scaleTime=x=>({...x,start:x.start/speed,end:x.end/speed});
  const captions=montageCaptions(clip).map(c=>({...scaleTime(c),words:c.words?.map(scaleTime)}));
  if(clip.frameLayers)clip={...clip,frameLayers:montageLayers(clip)};
  // Automatic inserts reference source cues. Preserve their identity and
  // calculate once, before the source timestamps are replaced with edit time.
  if(clip.cutaway)clip={...clip,reactionPlan:require('../public/reaction-interval').suggest(clip)};
  return await work({...clip,speed:1,start:0,end:info.duration,segments:undefined,captions,peak:peak/speed,warnings},{...source,file,media:info});
 }finally{
  await fs.rm(file,{force:true});
  await fs.rmdir(dir);
 }
}
// User-supplied centers are normalized positions in output time, never FFmpeg expressions.
function stageTrack(track,duration){
 const points=track?.points,interval=track?.interval;
 if(!Number.isFinite(interval)||interval<.1||interval>1||!Array.isArray(points)||!points.length||
    points.length>Math.ceil(duration/interval)+1||points.some(x=>!Number.isFinite(x)||x<0||x>1))return null;
 const cuts=track.cuts??[];
 if(!Array.isArray(cuts)||cuts.length>points.length||cuts.some(i=>!Number.isInteger(i)||i<=0||i>=points.length))return null;
 return {points,cuts,interval};
}
module.exports={validatedLayers,stageTrack,segmentsFor,editSegments,durationOf,studioOptions,withMontage};
