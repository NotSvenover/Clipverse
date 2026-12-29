'use strict';
const discourse=require('./discourse');
const viewer=require('./viewer-check');
const narrative=require('./narrative');
const {duplicate}=require('./highlights');
const {separate}=require('./adjacent-stories');
const {sparseSegment}=require('./short-captions');
const {review}=require('./exchange');
const {assess}=require('./moment-value');

// Keep provisional picks with their own transcript block. The job row is
// rewritten on every progress tick and must not grow with the full ranking.
// The same offset replaces the previous attempt after an interruption.
function stage(save,job,source,offset,segments,picks,samples){
 const id=job.id+'-transcript-'+offset;
 const insets=[];
 for(let i=0;i<samples.length;i++)if(samples[i].inset?.w)insets.push(offset+i);
 const block={id,jobId:job.id,sourceId:source.id,offset,segments,pendingPicks:picks,insets};
 // Only archive rechecks need this one-second grid. An empty list of
 // detections is evidence only for seconds that were actually measured.
 if(source.platform==='Twitch'&&source.radar?.scan&&job.archiveVersion===require('./archive').version&&
    source.radar.version===job.archiveVersion&&samples.every(s=>Object.hasOwn(s,'inset')))
  block.insetSamples=samples.length;
 save('transcript',block);
}
function collect(get,job,source,offset,stride){
 const rows=[],picks=[],pending=[],insets=new Set();
 for(let pos=0;pos<=offset;pos+=stride){
  const id=job.id+'-transcript-'+pos;
  const block=get(id,'transcript');
  if(!block||block.id!==id||block.offset!==pos||block.jobId!==job.id||block.sourceId!==source.id)continue;
  for(const row of block.segments)rows.push(row);
  if(!Array.isArray(block.pendingPicks))continue; // Pre-upgrade checkpoints.
  for(const p of block.pendingPicks)picks.push(p);
  for(const t of block.insets||[])insets.add(t);
  pending.push(id);
 }
 return {rows,picks,pending,insets};
}
function clear(get,save,job,source,pending){
 for(const id of pending){
  const block=get(id,'transcript');
  if(block?.jobId!==job.id||block?.sourceId!==source.id||!Array.isArray(block.pendingPicks))continue;
  delete block.pendingPicks;
  if(block.insetSamples==null)delete block.insets;
  save('transcript',block);
 }
}
function conversations(rows,duration,options){
 return viewer.scan(rows,duration,options).filter(p=>p.evidence.story).map(p=>({
  ...p,viewerEvidence:p.evidence,interest:true,storyArc:true,shareReason:p.evidence.share,
  turnEvidence:p.evidence.payoff,fastTitle:p.hook,components:{responseSignal:true}
 }));
}
function cutsBetween(start,end,margin,stride){
 // A peak belongs to exactly one block. Its opening or response may lie
 // outside that block even though a neighbouring block saw the words.
 const i=Math.max(1,Math.floor((start-margin)/stride)+1);
 return i*stride+margin<end;
}
function joinStories(rows,{duration,margin,stride,threshold,insets,anchor,trace,blocked,used=[]}){
 if(!rows.length)return [];
 const seen=new Set(),spoken=[];
 for(const r of rows){
  if(!(r.start>=0&&r.end>r.start&&r.end<=duration)||!r.text?.trim())continue;
  const id=JSON.stringify([r.start,r.end,r.text]);
  if(seen.has(id))continue;
  seen.add(id);
  spoken.push(r);
 }
 spoken.sort((a,b)=>a.start-b.start||a.end-b.end);
 const usable=spoken.filter(r=>!sparseSegment(r));
 const prefs={episodes:true,openEnd:false};
 const options=[
  ...conversations(usable,duration,prefs),
  ...narrative.scan(usable,duration,prefs),
  ...require('./reported-story').scan(spoken,prefs),
  ...require('./interest').detect(usable,duration,{fullSearch:true})
 ];
 const marks=discourse.boundaries(spoken);
 const result=[];
 for(const raw of options){
  if(![raw.start,raw.end,raw.peak,raw.score].every(Number.isFinite)||raw.start<0||raw.end>duration||
    raw.peak<raw.start||raw.peak>raw.end||raw.score<threshold||
    !cutsBetween(raw.start,raw.end,margin,stride)||anchor&&!(raw.peak>=anchor.start&&raw.peak<anchor.end)||
    raw.sensitive||raw.unresolved||blocked(raw)||discourse.crossing(raw,marks)||used.some(r=>duplicate(r,raw)))continue;
  // Only repair transcript-based events. Inset compositions still need
  // the visual checks of the individual window. Do not invent a new crop.
  let inset=false;
  for(let t=Math.floor(raw.start);t<raw.end;t++)if(insets.has(t)){inset=true;break;}
  if(inset)continue;
  const captions=spoken.filter(r=>r.start<raw.end&&r.end>raw.start);
  if(captions.some(r=>r.sensitive||r.manual||r.blocked||r.privacyReview||r.loopAdjusted||r.repetitionDetected||
    sparseSegment(r)||r.start<raw.start-.3||r.end>raw.end+.3))continue;
  const reviewed=review({...raw,captions,radar:!!anchor});
  if(!reviewed)continue;
  const qualified=viewer.qualify(reviewed);
  if(qualified&&qualified.score>=threshold)result.push(trace.propose(qualified,'story'));
 }
 return result;
}
// The detector score still controls technical eligibility. Use editorial
// evidence when resolving overlaps, then again after the duration preference.
function prioritize(picks){
 // A correction, a concrete consequence and a return to the same subject
 // can carry a short story even without a duration bonus.
 const linked=p=>!!p.momentValue?.evidence?.includes('callback');
 const order=p=>{
  const value=p.momentValue;
  if(value?.tier==='strong')return linked(p)&&value.evidence.includes('consequence')?3:2;
  return value?.tier==='routine'?0:1;
 };
 const score=p=>p.score+(p.editorialPreference?.preferred?3:0)+
  (Number.isFinite(p.editorialPreference?.pattern)?p.editorialPreference.pattern:0);
 const sorted=[...picks].sort((a,b)=>order(b)-order(a)||score(b)-score(a)||linked(b)-linked(a));
 // Compare starts of the same beat within their existing positions. A
 // question in another scene must not take precedence over a better story.
 const groups=new Map();
 sorted.forEach((p,i)=>{
  if(!Number.isFinite(p.peak))return;
  const key=order(p)+':'+p.peak;
  if(!groups.has(key))groups.set(key,[]);
  groups.get(key).push(i);
 });
 for(const indices of groups.values()){
  if(indices.length===1)continue;
  const opening=require('./opening-read');
  const variants=indices.map(i=>({pick:sorted[i],
   rank:score(sorted[i])+(opening.assess(sorted[i]).level==='direct'?2:0)}));
  variants.sort((a,b)=>b.rank-a.rank);
  indices.forEach((i,j)=>{sorted[i]=variants[j].pick});
 }
 return sorted;
}
function ranked(picks,trace,blocked,{editorial=true,minimum=58,storyMix=false}={}){
 const best=[];
 // Short uploads and restored checkpoints can enter without a viewer
 // check. An ineligible excerpt should never evict a complete alternative.
 const checked=editorial&&storyMix?
  trace.retain(picks,picks.map(viewer.qualify).filter(Boolean),'viewer_context'):picks;
 const complete=narrative.preferComplete(checked,trace).filter(p=>{
  if(!blocked(p))return true;
  trace.reject(p,'interruption');
  return false;
 });
 const pending=editorial?prioritize(complete.map(p=>({...p,momentValue:assess(p)}))):complete.sort((a,b)=>b.score-a.score);
 // A below-floor favourite must not displace an overlapping eligible cut
 // and then disappear in shortlist(). Leave the final threshold to that step.
 const floor=Math.max(58,minimum);
 const qualifies=p=>Number.isFinite(p.score)&&p.score+(storyMix?viewer.preference(p):0)>=floor;
 if(editorial){
  const eligible=new Set(pending.filter(qualifies));
  pending.sort((a,b)=>eligible.has(b)-eligible.has(a));
  // Give a complete game its first excerpt's place only after both
  // passed the quality floor. Unrelated scenes keep their relative order.
  const {gameKind,gameExcerpt}=require('./stream-exchanges');
  for(const story of eligible){
   if(!gameKind(story.discovery?.kind))continue;
   const at=pending.indexOf(story);
   const first=pending.findIndex((other,i)=>i<at&&gameExcerpt(story,other));
   if(first>=0)pending.splice(first,0,...pending.splice(at,1));
  }
 }
 proposals:for(const original of pending){
  let pick=original;
  const changes=[];
  for(let i=0;i<best.length;i++){
   const other=best[i];
   if(!duplicate(other,pick))continue;
   const pair=editorial&&qualifies(pick)&&qualifies(other)&&separate(other,pick);
   if(!pair||!pair.every(qualifies)){
    if(other.selectionId!==original.selectionId)trace.reject(original,'duplicate','selection',{parent:other.selectionId});
    continue proposals;
   }
   changes.push([i,pair[0]]);
   pick=pair[1];
  }
  // Commit only after every collision is resolved. A rejected alternative
  // must not shorten a winner, even by one frame.
  for(const [i,revised] of changes){
   best[i]=revised;
   trace.mark(revised,'deferred','window_rank');
  }
  trace.mark(pick,'deferred','window_rank');
  best.push(pick);
 }
 return best;
}
module.exports={stage,collect,clear,conversations,cutsBetween,joinStories,ranked,prioritize};
