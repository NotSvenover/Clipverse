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

// Low seated presenters can still fill a vertical crop. Reserve the strip
// between a verified upper insert and the highest face across the *whole*
// montage. The track is horizontal; none of the head is cut off vertically.
function detailCaptionY(clip,samples){
 if(!clip?.layers?.some(l=>l.kind==='detail')||clip.hostCamera||clip.groupScene||clip.frameLayers||
    clip.preserveScreen||clip.keepScreen||clip.narrative?.preserveScreen||clip.hookEnabled||
    clip.trimFooter||clip.gameTop||clip.stageTrack||clip.cutaway||clip.outputRatio!=='9:16'||
    clip.captionStyle!=='claugh'||clip.captionFlow!=='focus'||clip.captionBottom||clip.captionX)return;
 if(!clip.soloCaptionY&&(!untouched(clip)||clip.locks?.captions||clip.manual||
    clip.layers.some(l=>!['detail','sound'].includes(l.kind))))return;
 let top=1920,stable=0;
 for(const {faces} of samples){
  if(!faces.length)continue;
  const f=faces[0];
  if(faces.length!==1||!Number.isFinite(f.score)||Math.abs(f.x-.5)>.15||f.y+f.h*.5>.989)return;
  // portraitTrack checks coverage, framing and movement. For caption
  // clearance count only confident observations, but reserve every face.
  if(f.score>=.8)stable++;
  top=Math.min(top,(f.y-f.h*.5)*1920);
 }
 const margin=Math.ceil((clip.captionSize||100)*1.1)+(clip.captionOutline??8);
 const anchor=clip.soloCaptionY||606+margin;
 if(stable>=samples.length*.9&&anchor>=606+margin&&anchor+margin+32<=top)return anchor;
}
module.exports={soloCaptionY,detailCaptionY};
