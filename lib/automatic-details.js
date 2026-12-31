'use strict';
const cues=require('./context-cues');
const shots=require('./context-shots');
const video=require('./context-video');
const {replay}=require('./source-evidence');
const {limits,inputCount}=require('../public/layers');
const {durationOf}=require('../public/cut-order');
const {options}=require('./layers');
const {captionsFor,captionBounds,montageCaptions}=require('./short-captions');

function eligible(clip,source){
 return replay(clip,source)&&clip.id&&
  clip.preset==='viral-streamer'&&['9:16',undefined].includes(clip.outputRatio)&&
  ['blur','viral','track','speaker','auto','center'].includes(clip.layout)&&!clip.hostCamera&&
  !clip.reducedMotion&&
  !clip.preserveScreen&&!clip.keepScreen&&!clip.narrative?.preserveScreen&&!clip.frameLayers&&!clip.dialoguePlan&&
  !clip.groupShot&&!clip.editorial&&!clip.stageTrack&&
  Math.abs(source.media.width/source.media.height-16/9)<.02&&(source.media.sar||1)===1;
}

function visibleCaptions(clip){
 const cut=clip.segments?.length?{...clip,segments:undefined,start:0,end:durationOf(clip),captions:montageCaptions(clip)}:clip;
 return captionsFor(cut).preview.map(c=>({...c,bounds:captionBounds(c,cut)}));
}
function collision(rows,cue){
 return rows.some(r=>r.to>cue.at&&r.from<cue.at+cue.duration&&
  (r.style!=='Caption'||!r.bounds||r.bounds.top<715&&r.bounds.bottom>200));
}
function memo(cache,key,load){
 if(!cache.has(key))cache.set(key,load().catch(err=>{cache.delete(key);throw err;}));
 return cache.get(key);
}
// This cache lives only for one source/job. No frame buffers or transcript
// copies survive rendering, and an ambiguous topic costs no extra video scan.
async function add(clip,source,settings,storage,io={...shots,store:video.store}){
 const {signal,blocked,context}=settings;
 if(settings.private||settings.skipChat||settings.reducedMotion||!context?.spoken?.length||!eligible(clip,source))return 0;
 const candidates=cues.cues(clip);
 if(!candidates.length)return 0;
 const rows=context.index??=cues.index(context.spoken);
 const cache=context.cache??=new Map();
 const used=new Set(),layers=[...clip.layers||[]];
 const captions=visibleCaptions(clip);
 let count=0,previousEnd=-Infinity,checks=0;
 for(const cue of candidates){
  signal?.throwIfAborted();
  if(count>=2||checks>=4||layers.length>=limits.layers||inputCount(layers)>=limits.inputs)break;
  const topic=cue.name||cue.type;
  if(used.has(topic)||cue.at-previousEnd<1.25||collision(captions,cue)||blocked?.({start:cue.from,end:cue.from+cue.duration}))continue;
  const anchors=cues.anchors(rows,cue,clip,blocked).filter(p=>p.end<=source.media.duration);
  if(!anchors.length)continue;
  checks++;
  if(!await memo(cache,['clear',source.id,cue.from,cue.duration].join('/'),()=>io.clear(source,cue,signal)))continue;
  for(const loc of anchors){
   signal?.throwIfAborted();
   const key=[source.id,cue.type,loc.cls,loc.start,loc.end].join('/');
   const rect=await memo(cache,key,()=>io.locate(source,loc,cue,signal));
   if(!rect)continue;
   signal?.throwIfAborted();
   const badge=cue.type==='post'?'repost':cue.type==='pet'||[15,16].includes(cue.cls)?'paw':'plain';
   const assetId=await memo(cache,'asset/'+key,()=>io.store(source,loc,rect,badge,clip.id,storage,signal));
   signal?.throwIfAborted();
   let index=layers.length;
   while(layers.some(l=>l.id==='moment-'+index))index++;
   layers.push({kind:'detail',id:'moment-'+index,editorial_reason:badge==='repost'?'post_request':'spoken_subject',
    at:cue.at,duration:cue.duration,hit:cue.hit,badge,assetId,x:.5,y:.103,size:.49,motion:'smooth',mute:true});
   previousEnd=cue.at+cue.duration;
   used.add(topic);
   count++;
   break;
  }
 }
 if(count)clip.layers=options({layers}).layers;
 return count;
}
module.exports={eligible,add,collision,visibleCaptions};
