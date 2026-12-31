'use strict';
const director=require('./local-director');
const stories=require('./dialogue-stories');
const reveals=require('./reveal-stories');
const {privacyRisk,privacyRisks}=require('./privacy-cues');
const {duplicate}=require('./highlights');
const {cleanCues}=require('./stream-review');
const media=require('./media');

function same(a,b){
 return Math.min(a.end,b.end)-Math.max(a.start,b.start)>.55*Math.min(a.end-a.start,b.end-b.start)||
  Math.abs(a.peak-b.peak)<1.5&&a.start<b.end&&a.end>b.start;
}
function distinct(list){
 const keep=[];
 for(const window of list){
  if(![window.start,window.end,window.peak].every(Number.isFinite)||window.end<=window.start||
    window.peak<window.start||window.peak>=window.end||keep.some(other=>same(window,other)))continue;
  keep.push(window);
 }
 return keep;
}
const permitted=(job,source,options)=>!job.sensitive&&!job.privacyReview&&!job.private&&!job.protected&&!job.comedyBatch&&
 reveals.enabled(source,options);
async function search({rows,picks,job,source,options,signal,settings,current=()=>settings,blocked,event,read=director,readerCache,beforeRead,betweenReads}){
 signal.throwIfAborted();
 if(!permitted(job,source,options))return [];
 const risks=privacyRisks(rows);
 const skip=p=>blocked(p)||!!privacyRisk(rows,p,risks)||source.breaks?.some(r=>r.confirmed&&p.start<r.end&&p.end>r.start);
 const scheduled=distinct([...picks.map(p=>({start:p.start,end:p.end,peak:p.peak,kind:p.discovery?.kind||'selection'})),
  ...stories.windows(rows,skip)].filter(p=>!skip(p)));
 const details=job.stories={examined:scheduled.length,matched:0,edited:job.clipIds?.length||0,held:0,read:0,total:0,state:'off'};
 // A system-wide LLM is optional. No installation, external service, inference
 // while gaming or model autostart from the application or its test suite.
 const local=(!process.env.CLIPVERSE_TEST_RUN||process.env.CLIPVERSE_TEST_READER==='1'||read!==director)&&
  !director.suspended(current());
 if(local){
  // The merged transcript and normal ranking are already available. A
  // slower optional reader may ADD distinct stories, not hold these up.
  // A low-resolution search copy never goes to the renderer.
  if(beforeRead&&picks.length&&!job.originalVod&&!source.radar&&source.media.height>=1080){
   await beforeRead();
   signal.throwIfAborted();
  }
  const progress=(step,total)=>{
   details.total=total;details.read=step-1;details.state='reading';
   event(job,'Gesprekken lezen','Tekstblok '+step+' van '+total+' controleren op aanleiding en afloop.');
  };
  const {result,stats}=await read.find(rows,{signal,blocked:skip,settings,current,progress,cache:readerCache,betweenReads});
  signal.throwIfAborted();
  Object.assign(details,stats);
  const review=distinct(result.filter(p=>!skip(p)&&!scheduled.some(other=>same(p,other))));
  details.examined+=review.length;
  for(const [i,p] of review.entries()){
   signal.throwIfAborted();
   if(scheduled.some(other=>same(p,other)))continue;
   await betweenReads?.();
   signal.throwIfAborted();
   const active=current();
   if(director.suspended(active)){details.state='interrupted';break;}
   event(job,'Gesprekken vergelijken','Aanloop en reactie controleren · '+(i+1)+' van '+review.length+'.');
   let story;
   try{story=await read.review(rows,p,{signal,settings:active,blocked:skip,risks,cache:readerCache});}
   catch{signal.throwIfAborted();details.state='interrupted';break;}
   signal.throwIfAborted();
   if(story&&!skip(story)&&!scheduled.some(other=>same(story,other)))scheduled.push({...story,reviewed:true});
  }
 }
 details.held=details.examined-scheduled.length;
 return scheduled;
}
async function listen(source,p,transcribe,signal,lead=16){
 // Use the original clock, not the often re-cut reference. Pull both sides
 // of the line, including delayed replies. No transcription is overwritten.
 const start=Math.max(0,Math.floor(p.start-lead)),end=Math.min(source.media.duration,Math.ceil(p.end+15));
 if(end<=start||end-start>300)return [];
 const {data}=await media.run(['-ss',String(start),'-i',source.file,'-t',String(end-start),
  '-vn','-ac','1','-ar','16000','-f','f32le','pipe:1'],undefined,undefined,undefined,signal);
 const {samples,levels}=media.audioFeatures(data);
 if(!levels.some(level=>level>.001))return [];
 const speech=await transcribe(samples,null,'en',[],false,signal);
 signal.throwIfAborted();
 const aligned=await require('./speech-names').match(speech,source.title,samples,0,signal,require('./alignment').alignStory);
 signal.throwIfAborted();
 const shift=r=>({...r,start:r.start+start,end:r.end+start});
 return cleanCues(aligned,samples,source.creator).map(r=>({...shift(r),words:r.words?.map(shift)}));
}
// A retry, unlike a search hint, consists of whole, independently timed
// utterances from the master. Its neighbours were not cleared for this cut.
function retakeBounds(rows,w){
 const last=rows.length-1;
 if(last<2||rows[0].start!==w.start||rows[last].end!==w.end||w.end-w.start<4||
    !(w.start<w.peak&&w.peak<w.end)||!stories.continuous(rows,0,last)||
    rows.some((r,i)=>!director.verified(r)||r.uncertainSpeech||r.checkText||r.cutSound||
     i&&r.start-rows[i-1].end>3.5||r.words.some(t=>t.start<w.start||t.end>w.end)))return;
 const ends=r=>/[.?!]["’”']?$/.test(r.text.trim());
 const question=r=>/\?["’”']?$/.test(r.text.trim());
 const opening=rows.findIndex(ends);
 if(opening<0||!ends(rows[last]))return;
 const prompt=rows.slice(0,opening+1).map(r=>r.text).join(' ');
 const price=w.kind==='unit-price';
 const direct=question(rows[opening])&&require('./discourse').terms(prompt).size>0;
 const request=/\b(?:(?:tell|text|message|send|show|ask|remind) (?:me|us)|(?:was |am )?wondering)\b.*\b(?:what|when|who|where|why|which|how|if|whether)\b/i.test(prompt);
 const answerOnly=r=>/^(?:yes|yeah|yep|nope|because|from the|(?:i|we) (?:can|could) (?:tell|give|show) you)\b/i.test(r.text);
 if(price){
  const ask=rows.findIndex(r=>question(r)&&r.end>=w.peak-.1&&r.start<=w.peak+3);
  const reply=rows[ask+1];
  if(ask<0||!reply||reply.start-rows[ask].end>2||
     !/^(yes|yeah|yep|correct|exactly|right)(?:[ ,!]+\1)*[.!]$/i.test(reply.text.trim()))return;
 }
 // Never enter on the second half of a sentence. An answer can have an
 // immediate question of its own, following an unrelated earlier remark.
 function sentence(i){
  while(i>0&&!ends(rows[i-1]))i--;
  return i;
 }
 function lead(i){
  const first=sentence(i);
  if(price||request||direct&&first<=opening+1)return 0;
  if(first>0&&answerOnly(rows[first])&&question(rows[first-1])&&rows[first].start-rows[first-1].end<=2)
   return sentence(first-1);
  return first;
 }
 function complete(p){
  const begin=rows.findIndex(r=>r.start===p.start),turn=rows.findIndex(r=>r.start===p.peak);
  let to=rows.findIndex(r=>r.end===p.end);
  if(begin<0||turn<=begin||turn>to)return;
  const first=lead(begin);
  if(price)to=last;
  else if(to<last&&w.end-rows[to].end<=4){
   const tail=rows.slice(to+1);
   const reply=tail.map(r=>r.text).join(' ');
   if(tail[0].start-rows[to].end<1.5&&!tail.some(question)&&
      (question(rows[to])||/^(?:yes|yeah|yep|no)\b|\b(?:but|actually|unless|except)\b/i.test(reply)||
       /^(?:i|we)\b/i.test(reply)&&reply.split(/\s+/).length<=3))to=last;
  }
  if(question(rows[to])||answerOnly(rows[first]))return;
  return {...p,start:rows[first].start,end:rows[to].end};
 }
 function bound(p){
  if(p.segments?.length!==1)return p;
  const start=Math.max(p.start,w.start),end=Math.min(p.end,w.end);
  const stop=p.captions?.findIndex(ends);
  if(stop>0&&p.hook===p.captions[0].text){
   const hook=p.captions.slice(0,stop+1).map(r=>r.text).join(' ');
   p={...p,hook,fastTitle:hook,viewerEvidence:{...p.viewerEvidence,context:hook,curiosity:hook}};
  }
  if(start===p.start&&end===p.end)return p;
  return {...p,start,end,segments:[{...p.segments[0],start,end}]};
 }
 function valid(p){
  const first=rows.findIndex(r=>r.start===p.captions[0].start);
  return p.segments?.length===1&&p.end-p.start>=4&&p.start>=w.start&&p.end<=w.end&&
   first>=0&&lead(first)===first&&!answerOnly(rows[first])&&(!price||p.captions.at(-1).end===w.end)&&
   !question(p.captions.at(-1))&&!rows.some(r=>r.words.some(t=>
    t.start<p.start&&t.end>p.start||t.start<p.end&&t.end>p.end));
 }
 return {complete,bound,valid};
}
async function evaluate(rows,window,{source,signal,options,blocked,trace,used=[],insets,settings,
  review=director.review,current=()=>settings,readerCache},retry=false){
 if(!rows.length||privacyRisk(rows,window)||blocked(window))return {rows,picks:[]};
 const frame=retry&&retakeBounds(rows,window);
 if(retry&&!frame)return {rows,picks:[]};
 // Nearby locked or loosely timed words must not become part of the final
 // cut when the editor adds a lead-in. Ignore unrelated cues outside it.
 const unreliable=rows.filter(r=>!director.verified(r));
 const skip=p=>blocked(frame?frame.bound(p):p)||unreliable.some(r=>r.end>p.start&&r.start<p.end);
 if(skip(window))return {rows,picks:[]};
 const context={source,options,blocked:skip,trace,used,insets};
 if(frame&&trace)context.trace={...trace,propose:(p,route)=>trace.propose(frame.bound(p),route)};
 const valid=p=>same(p,window)&&p.start<=window.peak+1&&p.end>=window.peak-1&&!skip(p);
 function select(reviewed){
  const picks=reveals.scan(rows,{...context,reviewed});
  return (frame?picks.map(frame.bound).filter(frame.valid):picks).filter(valid);
 }
 // Independently corroborated itemised quote + surprised question +
 // confirmation. Pass through the same dialogue, timing and edit gates.
 const reaction=frame&&window.kind==='unit-price'&&Number.isFinite(window.unitReaction)&&
  window.unitReaction===rows.at(-2).start;
 let picks=select(reaction?[{kind:'dialogue-story',start:window.start,end:window.end,peak:window.unitReaction}]:[]);
 const active=current();
 if(!picks.length&&(window.reviewed||window.kind==='unit-price'||window.kind==='dialogue-story')&&
    settings.localReader&&!director.suspended(active)){
  const approved=await review(rows,window,{signal,settings:active,blocked,verifiedOnly:true,cache:readerCache});
  signal.throwIfAborted();
  if(approved&&valid(approved)){
   const decision=frame?frame.complete(approved):approved;
   if(decision&&valid(decision))picks=select([decision]);
  }
 }
 // A fresh transcript can propose an action even if the reference had
 // none. Verify the movement and rebuild the bridge on this file's clock.
 picks=await require('./action-story').verify(picks,rows,{...context,signal});
 signal.throwIfAborted();
 return {rows,picks};
}
async function develop(state){
 const {source,window,read=listen,transcribe,signal,blocked,settings,used=[],job,event,
  current=()=>settings,choose}=state;
 const count=key=>{
  if(!job?.stories)return;
  const checks=job.stories.checks??={};
  checks[key]=(checks[key]||0)+1;
 };
 signal.throwIfAborted();
 const empty={rows:[],picks:[]};
 if(blocked(window))return empty;
 if(used.some(c=>c.id&&duplicate(c,window))){count('used');return empty;}
 const rows=await read(source,window,transcribe,signal,8);
 signal.throwIfAborted();
 if(!rows.length||privacyRisk(rows,window)||blocked(window)){count('held');return empty;}
 const first=await evaluate(rows,window,state);
 if(first.picks.length)return first;
 // Only retry a verified original if the audio needs a second alignment.
 // A model veto on clear speech is final. No retries for protected edits,
 // a simple low score, a duplicate, a busy PC or a missing local model.
 const reviewable=r=>director.verified(r)&&!r.checkText&&r.words.every(w=>!w.checkText&&!w.cutSound);
 const uncertain=rows.some(r=>r.end>window.start&&r.start<window.end&&!reviewable(r));
 count(uncertain?'uncertain':'noStory');
 if(!uncertain||!window.reference||!['dialogue-story','unit-price'].includes(window.kind)||
    !settings.localReader||director.suspended(current())||!director.canRecheck(rows,window,blocked))return first;
 event?.(job,'Gesprek terugluisteren','Onzekere woorden vergelijken met een tweede lezing van dezelfde opname.');
 const takes=[rows],tested=new Set();
 for(const lead of [17,4]){
  signal.throwIfAborted();
  if(director.suspended(current())||blocked(window))break;
  const take=await read(source,window,transcribe,signal,lead);
  signal.throwIfAborted();
  if(!take.length||!director.canRecheck(take,window,blocked))break;
  takes.push(take);
  const options=(choose||require('./dialogue-retake').choose)(takes,window);
  for(const candidate of options){
   const w=candidate.window;
   if(!same(w,window)||w.start<window.start-15||w.end>window.end+12||
     w.start>window.peak+1||w.end<window.peak-1||blocked(w)||!candidate.rows.length||
     takes.some(t=>privacyRisk(t,w))||director.suspended(current()))continue;
   const key=JSON.stringify(candidate.rows.filter(r=>r.end>w.start&&r.start<w.end).map(r=>r.text));
   if(tested.has(key))continue;
   tested.add(key);
   const retry=await evaluate(candidate.rows,w,state,true);
   if(retry.picks.length){count('recovered');return retry;}
  }
 }
 return first;
}
async function extend(state,windows){
 const {job,rows,blocked,picks,used,signal,event}=state;
 const risks=privacyRisks(rows);
 const checks=distinct(windows.filter(p=>!blocked(p)&&!privacyRisk(rows,p,risks)&&!picks.some(q=>same(q,p))&&!used.some(c=>duplicate(c,p))));
 for(const [i,p] of checks.entries()){
  signal.throwIfAborted();
  if(picks.some(q=>same(q,p)))continue;
  await state.betweenReads?.();
  signal.throwIfAborted();
  event(job,'Gesprek terugluisteren','De vraag en de reactie in de opname controleren · '+(i+1)+' van '+checks.length+'.');
  try{
   const fresh=await develop({...state,window:p});
   for(const candidate of fresh.picks){
    if(privacyRisk(rows,candidate,risks)||blocked(candidate)||picks.some(c=>same(c,candidate)))continue;
    picks.push(candidate);
   }
  }catch(error){
   signal.throwIfAborted();
   if(error.code==='CLIPVERSE_STORAGE')throw error;
   if(job.stories)job.stories.state='interrupted';
  }
 }
 if(job.stories)job.stories.matched=distinct(picks).length;
 return picks;
}
function finish(job){
 if(!job.stories)return;
 const s=job.stories;
 s.edited=job.clipIds.length;
 s.examined=Math.max(s.examined,s.edited);
 s.held=s.examined-s.edited;
}
module.exports={distinct,same,permitted,search,listen,develop,extend,finish};
