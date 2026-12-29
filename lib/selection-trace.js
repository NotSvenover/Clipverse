'use strict';

// Source-clock seconds only. Never copy free text, URLs, paths, errors or ASR
// payloads into job history. One row per proposal, with alternatives linked.
// counts tracks latest verdicts, stages tracks stage entries including retries.
// Compacted rows keep their last verdict in counts. A later replay after
// compaction is counted as another attempt, not a distinct underlying event.
const MAX_EVENTS=160;
const routeOf=p=>p.screenReaction?'screen':p.narrative?'story':p.review4?'dialogue':p.interest?'interest':p.storyArc?'challenge':p.sourceComedy?'indexed':'highlight';
const ms=t=>Math.round(t*1000);
const sec=t=>ms(t)/1000;
const terminal=new Set(['rejected','rendered','failed']);
// Only known codes may become persistent counter keys. Keep these in sync
// with the rejected/deferred verdicts described in public/selection-review.js.
const missedReasons=new Set([
 'dialogue_evidence','dialogue_overlap','strict_dialogue','outside_window','outside_anchor',
 'below_threshold','interruption','already_used','broken_scene','screen_unverified','checkpoint_limit','window_rank',
 'duplicate','repeated_phrase','live_rank','unresolved_reaction','viewer_context','rank_cutoff',
 'personal_rejection','missing_turn','missing_response','missing_decision','missing_context',
 'cliffhanger','open_sentence','topic_change','overlapping_speech','awaiting_tail','too_short',
 'nested_alternative','nested_reaction','speech_missing','speech_disagrees','alignment_missing',
 'alignment_overlap','alignment_repetition','recheck_overlap','indexed_speech','gap_interruption',
 'uncertain_outro','sensitive','unresolved','render_limit','cancelled','not_committed'
]);
const missed=status=>status==='rejected'||status==='deferred';
const safeReason=reason=>missedReasons.has(reason)?reason:'unknown';
function compact(log){
 let idx=log.events.findIndex(r=>r.status==='rejected');
 if(idx<0)idx=log.events.findIndex(r=>terminal.has(r.status));
 const [row]=log.events.splice(Math.max(0,idx),1);
 log.compacted++;
 if(!missed(row.status))return;
 // Add only the evicted row's last verdict. Earlier compactions in restored
 // jobs have no recoverable reason. Retained rows can still change verdict.
 const counts=log.compactedReasons??={rejected:{},deferred:{}};
 const bucket=counts[row.status],code=safeReason(row.reason);
 bucket[code]=(bucket[code]||0)+1;
}
function tracker(job,offset=0){
 function mark(p,status,reason,stage='selection',{route=routeOf(p),parent,clipId,warnings}={}){
  if(!p||![p.start,p.end,p.peak??p.start].every(Number.isFinite))return;
  if(missed(status))reason=safeReason(reason);
  const start=sec(offset+p.start),end=sec(offset+p.end),peak=sec(offset+(p.peak??p.start));
  const id=p.selectionId||[route,ms(start),ms(peak),ms(end)].join('-');
  const log=job.selectionTrace??={version:1,events:[],counts:{},compacted:0};
  log.stages??={};
  let row=log.events.find(r=>r.id===id);
  if(!row){
   if(log.events.length>=MAX_EVENTS)compact(log);
   row={id,route,start,peak,end,steps:[]};
   log.events.push(row);
   log.stages.proposal=(log.stages.proposal||0)+1;
  }
  if(row.status==='rendered'&&status!=='rendered')return id;
  if(row.status)log.counts[row.status]--;
  log.counts[status]=(log.counts[status]||0)+1;
  row.status=status;
  row.reason=reason;
  if(parent)row.parentId=parent;
  if(clipId)row.clipId=clipId;
  const notices=warnings??p.narrative?.warnings?.length;
  if(Number.isFinite(notices)){
   if(notices>0&&!row.warnings)log.stages.warning=(log.stages.warning||0)+1;
   row.warnings=Math.max(row.warnings||0,notices);
  }
  if(Number.isFinite(p.score))row.score=Math.round(p.score*10)/10;
  if(p.narrative?.beats)row.evidence=[...new Set(p.narrative.beats.map(b=>b.role))].slice(0,14);
  if(row.start!==start||row.end!==end)row.revised={start,end};
  const last=row.steps.at(-1);
  if(stage!=='proposal'&&last?.stage!==stage)log.stages[stage]=(log.stages[stage]||0)+1;
  if(last?.stage!==stage||last?.reason!==reason){
   if(row.steps.length>=8)row.steps.splice(1,1);
   row.steps.push({stage,reason});
  }
  return id;
 }
 function propose(p,route){
  const selectionId=mark(p,'proposed','candidate','proposal',{route});
  return {...p,selectionId};
 }
 function reject(p,reason,stage,extra){
  mark(p,'rejected',reason,stage,extra);
  return false;
 }
 function retain(before,after,reason,stage='selection'){
  const kept=new Set(after.map(p=>p.selectionId));
  for(const p of before)if(!kept.has(p.selectionId))reject(p,reason,stage);
  return after;
 }
 return {mark,propose,reject,retain};
}
module.exports={tracker,MAX_EVENTS};
