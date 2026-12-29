'use strict';
// A retained source can move every timestamp by the same amount. Compare
// relative cuts, so saving local handles does not invalidate the direction.
const DialogueLayout=(()=>{
 function signature(clip){
  const parts=clip.segments?.length?clip.segments:[clip];
  return parts.map(p=>[p.start,p.end].map(x=>Math.round((x-clip.start)*1000)).join(':')).join(',');
 }
 function reason(clip){
  const plan=clip.dialoguePlan;
  if(plan?.version!==1)return 'Er is geen gespreksmontage.';
  if(clip.dialogueOptions?.enabled===false)return 'Gespreksmontage uitgeschakeld.';
  if(clip.sensitive||clip.unresolved||clip.privacyReview)return 'Controleer eerst de privacy van het fragment.';
  if(clip.layout!==plan.layout||clip.outputRatio&&clip.outputRatio!=='9:16'||clip.frameLayers?.layout===clip.layout||
   (clip.zoom??1)!==1||(clip.cropX??.5)!==.5||(clip.cropY??.5)!==.5||
   clip.eraseSubtitles||clip.cutaway&&!clip.hideCutaway||clip.hookEnabled&&clip.hook||clip.locks?.framing)
    return 'Je eigen beeldindeling, tussenshot of titel krijgt voorrang.';
  if((clip.speed??1)!==1||signature(clip)!==plan.signature)
    return 'De timing is gewijzigd. De eerdere beeldwissels zijn uitgeschakeld.';
  return '';
 }
 return {signature,reason};
})();
if(typeof module==='object')module.exports=DialogueLayout;
