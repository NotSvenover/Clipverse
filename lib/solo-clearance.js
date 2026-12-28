'use strict';
const {untouched}=require('./analysis-recovery');
const {captionPlacement,contextTopFor,safeZone}=require('./short-captions');

// portraitTrack has already ruled out groups and unreliable crops. That
// crop moves horizontally only, so normalized source Y maps to canvas Y.
// Keep one position for the whole clip. Never persist the sampled faces.
function soloCaptionY(clip,samples,interval){
 if(!clip||!untouched(clip)||clip.layout!=='viral'||clip.preset!=='viral-streamer'||clip.captionStyle!=='claugh'||
    clip.captionFlow!=='focus'||clip.outputRatio!=='9:16'||clip.captionBottom||clip.captionX||
    clip.soloCaptionY||clip.locks?.captions||clip.hideCaptions||clip.frameLayers||clip.trimFooter||
    clip.hostCamera||clip.groupScene||clip.cutaway||clip.editorial||clip.layers?.some(row=>row.kind!=='sound')||
    (clip.hookEnabled!==false&&clip.hook?.trim())||!clip.captions?.length||clip.captions.some(c=>c.manual))return;
 const center=captionPlacement(clip).automatic;
 const margin=(clip.captionSize??100)+(clip.captionOutline??8)+4;
 let top=1920,bottom=0,active=0,overlap=0;
 for(const [i,sample] of samples.entries()){
  const face=sample.faces[0];
  if(sample.faces.length!==1||!(face.score>=.8))return;
  const first=(face.y-face.h/2)*1920,last=(face.y+face.h/2)*1920;
  top=Math.min(top,first);
  bottom=Math.max(bottom,last);
  const at=clip.start+i*interval;
  if(!clip.captions.some(c=>c.start<at+interval&&c.end>at))continue;
  active++;
  if(first<center+margin&&last>center-margin)overlap++;
 }
 // Ignore brief incursions. Use the complete trajectory for clearance,
 // including pauses, so changing a word cannot move text onto the face.
 if(overlap*interval<.75||overlap<active*.25)return;
 const gap=24;
 const below=Math.ceil(bottom)+margin+gap;
 if(below<=1920-safeZone(clip).bottom-margin)return below;
 const above=Math.floor(top)-margin-gap;
 if(above>=contextTopFor(clip)+margin)return above;
}

module.exports={soloCaptionY};
