'use strict';
const {fullHD}=require('./source-quality');
const {playbackDuration}=require('../public/cut-order');
const {span}=require('../public/layers');

function measured(media){
 return [media?.width,media?.height].every(n=>Number.isSafeInteger(n)&&n>0);
}
function problem(label,media){
 const message=measured(media)?label+' is '+media.width+' × '+media.height+' pixels.':
  'De resolutie van '+label.toLowerCase()+' is onbekend.';
 return message+' Gebruik voor publicatie minimaal Full HD (1920 × 1080 of 1080 × 1920). '+
  (label==='De MP4'?'Exporteer opnieuw.':'Gebruik de originele opname en exporteer opnieuw. Opschalen voegt geen detail toe.');
}

// Only inspect source records and the measured export. An output preset, a
// proxy or a 1080p canvas cannot establish the resolution of the original.
function publicationIssue(clip,get,output=clip?.export?.media){
 const checked=new Set(),pending=new Set();
 function inspect(id,label,retained=false){
  if(checked.has(id))return '';
  if(!id||pending.has(id))return problem(label);
  const source=get(id,'source');
  // Retention verifies unchanged dimensions and stream-copies the packets
  // before intentionally removing the full recording.
  if(!source&&retained){
   // A saved moment image can still point at that original source ID.
   checked.add(id);
   return '';
  }
  if(!fullHD(source?.media))return problem(label,source?.media);
  pending.add(id);
  const parent='De oorspronkelijke opname';
  if(source.watermarkParent){
   const issue=inspect(source.watermarkParent,parent);
   if(issue)return issue;
  }
  if(source.retained?.origin){
   const issue=inspect(source.retained.origin,parent,true);
   if(issue)return issue;
  }
  if(Array.isArray(source.callback?.imports))for(const part of source.callback.imports){
   const issue=inspect(part?.id,parent);
   if(issue)return issue;
  }
  pending.delete(id);
  checked.add(id);
  return '';
 }
 const primary=inspect(clip?.sourceId,'De hoofdbron');
 if(primary)return primary;
 // Layer times run on the final playback clock. A short detail stores a
 // cropped derivative, so check the recording, never the crop or artwork.
 const duration=playbackDuration(clip);
 for(const layer of clip.layers||[]){
  if(layer.enabled===false||!['insert','detail'].includes(layer.kind)||
     span(layer,Number.isFinite(duration)?duration:output?.duration).duration<=0)continue;
  const id=layer.kind==='insert'?layer.assetId:get('context-video:'+layer.assetId,'context-video')?.sourceId;
  const issue=inspect(id,'Het tussenbeeld');
  if(issue)return issue;
 }
 // A deliberate crop can have a shorter long edge. It never exempts the
 // underlying footage, and only the explicitly selected ratio qualifies.
 if(fullHD(output))return '';
 if(['1:1','4:3','4:5'].includes(clip.outputRatio)&&measured(output)){
  const [w,h]=clip.outputRatio.split(':').map(Number);
  if(output.width*h===output.height*w&&Math.min(output.width,output.height)>=1080)return '';
 }
 return problem('De MP4',output);
}
function requirePublicationQuality(clip,get,output){
 const safe=publicationIssue(clip,get,output);
 if(safe)throw Object.assign(Error(safe),{safe});
}
module.exports={publicationIssue,requirePublicationQuality};
