'use strict';
const review=require('./name-review');
const media=require('./media');
const alignment=require('./alignment');
const path=require('node:path');

// This is optional evidence for a confirmation. It is never a reason to
// block editing, retry a whole transcription or request a model download.
async function measure(clip,source,evidence,signal,engine={media,alignment}){
 if(!evidence||!Number.isSafeInteger(clip?.revision)||source?.temporary||source?.trashedAt||
    typeof source?.file!=='string'||!path.isAbsolute(source.file)||signal.aborted)return;
 const ctx={clipId:clip.id,analysisJobId:clip.analysisJobId,sourceId:clip.sourceId,source,modelEvidence:evidence};
 const pair=review.suggestions(clip,ctx).find(x=>x.join&&x.basis==='transcript');
 if(!pair)return;
 const {i,j,to}=pair;
 const left=clip.captions[i],right=clip.captions[i+1];
 const {start}=left,{end}=right;
 if(left.language!=='en'||left.translated||right.translated||end-start>8||
    left.words.length+right.words.length>33)return;
 const text=[...left.words.slice(0,j).map(w=>w.text),to,...right.words.slice(1).map(w=>w.text)].join(' ');
 if(text.length>240)return;
 const cue={start,end,text,timing:'estimated',language:'en'};
 const from=Math.max(0,start-.6),duration=end+.6-from;
 const {data}=await engine.media.run(['-threads','1','-ss',String(from),'-i',source.file,
  '-t',String(duration),'-vn','-ar','16000','-ac','1','-f','f32le','pipe:1'],undefined,undefined,undefined,signal);
 if(signal.aborted||!data?.length||data.length>10*64000||data.length%4)return;
 const samples=engine.media.audioFeatures(data).samples;
 if(samples.length<(end-from-.02)*16000)return;
 let clock;
 // Recheck local support for every word. A sentence may align even when
 // the corrected name itself is inaudible, in which case return no clock.
 await engine.alignment.align([cue],samples,from,signal,true,(row,_,scores,origin)=>{
  const strict=engine.alignment.locate(row,scores,origin,true);
  if(!strict||strict.map(w=>w.text).join(' ')!==text)return;
  clock={i,at:start,revision:clip.revision,times:strict.map(w=>[w.start,w.end])};
 });
 if(!clock||signal.aborted)return;
 const checked=review.suggestions(clip,{...ctx,modelEvidence:{...evidence,clock}});
 if(checked.some(x=>x.join&&x.i===i&&x.clock))return clock;
}

function create(idle,check=measure){
 let running=false;
 return async(clip,source,evidence,signal)=>{
  if(!evidence||running||!idle()||signal.aborted)return;
  running=true;
  try{return await check(clip,source,evidence,signal)}
  catch{return undefined}
  finally{running=false}
 };
}
module.exports={measure,create};
