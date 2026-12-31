'use strict';
const {timedWords}=require('./short-captions');
const {protectQuote}=require('./privacy-cues');
// Manual ordering wins. Between completed blocks give the live and preview
// lanes alternating turns, with at least every fourth turn reserved for bulk.
function scheduler(){
 let streak=0,last='live';
 function sequence(queue,ordering,active,commit){
  const lanes={front:[],live:[],edit:[],bulk:[],back:[]};
  const cursor={front:0,live:0,edit:0,bulk:0,back:0};
  const lane=q=>active.get(q.id)?.options?.fastLive?'live':['preview','export','edit','montage'].includes(q.kind)?'edit':'bulk';
  const priority=q=>ordering.get(q.id)?.priority||0;
  for(const q of queue){
   if(ordering.get(q.id)?.paused)continue;
   const p=priority(q);
   lanes[p>0?'front':p<0?'back':lane(q)].push(q);
  }
  for(const group of [lanes.front,lanes.back])group.sort((a,b)=>priority(b)-priority(a));
  const result=[],take=k=>lanes[k][cursor[k]]&&lanes[k][cursor[k]++];
  let count=streak,previous=last;
  while(true){
   const q=take('front')||(count>=3&&take('bulk'))||take(previous==='live'?'edit':'live')||take(previous)||take('bulk')||take('back');
   if(!q)break;
   const k=lane(q);
   if(k==='bulk')count=0;
   else{previous=k;count=Math.min(3,count+1);}
   if(commit){streak=count;last=previous;return q;}
   result.push(q);
  }
  return commit?undefined:result;
 }
 const next=(queue,ordering,active)=>sequence(queue,ordering,active,true);
 next.preview=(queue,ordering,active)=>sequence(queue,ordering,active,false);
 // A long optional reader already owns the worker. At a chapter boundary
 // it can lend that worker to ONE self-contained editor render. Never run
 // another reader, storage change or nested queue consumer here.
 next.betweenReads=async(queue,ordering,active,signal)=>{
  signal.throwIfAborted();
  const ready=queue.filter(q=>q.interactive&&(q.kind==='export'||q.kind==='preview'));
  const task=ready.length&&next(ready,ordering,active);
  if(!task)return;
  queue.splice(queue.indexOf(task),1);
  await task.run();
  signal.throwIfAborted();
 };
 return next;
}

// A fast live pass estimates word timing from energy. Its quality is a
// window-level retry signal, not verification of the recognized sentence.
// Manual formatting and forced alignment alone do not verify words either.
function quotable(line){
 if(line.timing!=='duration'||!Number.isFinite(line.quality)||line.quality<.8||line.quality>1||
    line.blocked||line.loopAdjusted||line.repetitionDetected||line.checkText||
    !line.text.trim()||line.text.length>120||!Array.isArray(line.words)||
    line.words.some(w=>typeof w?.text!=='string'||w.checkText||w.estimated))return false;
 return !!timedWords(line);
}
// Keep detector text, frame data and other unreviewed fields out of cards
// and drafts. A saved hint can be read again after a crash or an upgrade.
function rectangle(box){
 if(!box)return;
 const {x,y,w,h,cx,cy}=box;
 if(![x,y,w,h].every(Number.isFinite)||x<0||y<0||w<=0||h<=0||x+w>1||y+h>1)return;
 const clean={x,y,w,h};
 if(Number.isFinite(cx)&&cx>=x&&cx<=x+w)clean.cx=cx;
 if(Number.isFinite(cy)&&cy>=y&&cy<=y+h)clean.cy=cy;
 return clean;
}
function screenEvidence({start,end,peak,screenReaction:signal}){
 if(!signal||signal.sensitive||signal.privacyReview||signal.private||signal.blocked||signal.unresolved)return;
 const {anchor,response}=signal;
 if(![start,end,peak,anchor].every(Number.isFinite)||start<0||end-start<5||
    anchor<start||anchor>=peak||peak!==response||peak>=end)return;
 const camera=rectangle(signal.camera),inset=signal.inset==null?null:rectangle(signal.inset);
 if(!camera||inset===undefined)return;
 const clean={anchor,response,camera,inset};
 if(['portrait','inset','change'].includes(signal.screen))clean.screen=signal.screen;
 return clean;
}
// Rebuild the card from the source on read, including legacy reviews. A
// half-open interval assigns a shared boundary to the speaker who starts
// there. Neither a pause nor overlapping speakers identify a unique quote.
function present(item,source){
 const {start,end,peak}=item;
 if(item.screenReaction)item={...item,screenReaction:screenEvidence(item)};
 const cues=Array.isArray(source?.transcript)&&(!item.sourceId||source.id===item.sourceId)?source.transcript:[];
 // A code can straddle the cut or be in a different cue than the reaction.
 // Inspect the old quote too, before replacing it or losing its warning.
 const safe=protectQuote(item,cues,source);
 if(safe.sensitive){
  const {screenReaction,...warning}=safe;
  return {...warning,quote:'',quoteStatus:'check'};
 }
 const active=cues.filter(l=>typeof l?.text==='string'&&Number.isFinite(l.start)&&Number.isFinite(l.end)&&
  l.start<=peak&&peak<l.end);
 const line=active[0];
 const hint={...item,quote:'',quoteStatus:'check'};
 if(!item.missing&&[start,end,peak].every(Number.isFinite)&&start>=0&&active.length===1&&
    line.start>=start&&line.end<=end&&quotable(line)){
  hint.quote=line.text.trim();
  hint.quoteStatus=line.manual?'manual':'automatic';
 }else if(hint.reason==='Verraste reactie')hint.reason='Reactie controleren';
 else if(hint.reason==='Beeldwissel met reactie')hint.reason='Beeldwissel';
 return hint;
}

// Selection uses the usable lines. A discarded or sparse cue may still
// contain a sensitive word, so check the unfiltered transcript if supplied.
const exclude=/commercial break|thanks? for watching|subscribe|sponsor|ad break|promo code|phone number|home address/i;
function candidates({lines=[],transcript=lines,hits=[],picks=[],visual=[],from=0,screenFrom=from,duration,breaks=[]}){
 const choices=[
  ...visual,
  ...picks.filter(p=>!p.screenReaction&&p.score>=50&&!p.sensitive&&!p.unresolved&&(p.storyArc||p.liveLaugh||p.components?.laughter||p.turnEvidence)).map(p=>({peak:p.peak,rank:p.score,reason:'Mogelijke reactie'})),
  ...hits.filter(h=>h.score>=.35).map(h=>({peak:h.time,rank:65+h.score*20,reason:'Mogelijk gelach'})),
  ...lines.filter(l=>/\b(no way|are you serious|you just said|what the hell|wait what|you.re kidding|bro what|that.s insane|what did you say)\b/i.test(l.text))
   .map(l=>({peak:l.start,rank:45,reason:'Verraste reactie'}))
 ];
 // Keep the entire linked event. A fixed strip around the last peak loses
 // the apparent resolution, the second signal and the narrator's response.
 // In a fast scan this only requests private review of the recording.
 const found=require('./return-story').scan(transcript,duration,{live:true})
  .filter(p=>p.peak>=from&&p.peak<=duration-1&&!breaks.some(b=>b.confirmed&&b.start<p.end&&b.end>p.start))
  .map(({start,end,peak})=>present({start,end,peak,rank:78,reason:'Verhaal met een terugkeer'},{transcript}));
 // A measured screen change and response can span silence. Keep their
 // entire cut ahead of shorter dialogue or laughter hints for that moment.
 for(const p of picks.filter(p=>p.screenReaction&&Number.isFinite(p.score)&&p.score>=50).sort((a,b)=>b.score-a.score)){
  const {start,end,peak,score:rank}=p,screenReaction=screenEvidence(p);
  if(!screenReaction||p.private||p.blocked||p.sensitive||p.privacyReview||p.unresolved||p.sponsored||
     !(peak>=screenFrom&&peak<=duration-1&&end<=duration)||breaks.some(b=>b.confirmed&&b.start<end&&b.end>start))continue;
  const cues=transcript.filter(l=>l&&l.start<end&&l.end>start);
  if(cues.some(l=>l.blocked||l.private||l.sponsored||Array.isArray(l.words)&&l.words.some(w=>w?.blocked||w?.private))||
     exclude.test(cues.map(l=>l.text).join(' ')))continue;
  const hint={start,end,peak,rank,screenReaction,reason:'Mogelijke reactie op het schermbeeld'};
  if(!found.some(other=>overlap(hint,other)))found.push(present(hint,{transcript}));
 }
 for(const {peak,reason,fromCue,rank} of choices.sort((a,b)=>b.rank-a.rank)){
  if(!Number.isFinite(peak)||peak<from||peak>duration-1)continue;
  const cues=lines.filter(l=>l.start>=(fromCue??peak-14)&&l.start<=peak+5&&l.end<=duration);
  if(cues.length<2||fromCue==null&&!cues.some(l=>l.start<peak-1&&l.end>=peak-6))continue;
  const text=cues.map(l=>l.text).join(' ');
  if(new Set(text.toLowerCase().match(/[a-z]+/g)).size<(fromCue==null?8:4)||exclude.test(text))continue;
  const start=Math.max(0,cues[0].start-.35),end=Math.min(duration,Math.max(peak+3,cues.at(-1).end+.35));
  if(end-start<6||breaks.some(b=>b.confirmed&&b.start<end&&b.end>start))continue;
  const hint={start,end,peak,reason,rank};
  if(!found.some(other=>overlap(hint,other)))found.push(present(hint,{transcript}));
 }
 return found;
}
// Compare the actual cuts, not the longer shared source windows or a cooldown.
function overlap(a,b){
 const left=Math.max(a.start,b.start),right=Math.min(a.end,b.end);
 // One-Hz samples in adjoining windows can land on neighbouring seconds.
 // Distinct changes and responses can still share most of their setup.
 if(a.screenReaction&&b.screenReaction){
  return right>left&&(Math.abs(a.peak-b.peak)<=1.05||
   Math.abs(a.screenReaction.anchor-b.screenReaction.anchor)<=1.05&&Math.abs(a.peak-b.peak)<=5);
 }
 return right>left&&right-left>=.65*Math.min(a.end-a.start,b.end-b.start)&&
  [a.peak,b.peak].every(p=>!Number.isFinite(p)||p>=left&&p<=right);
}
function absolute(item){
 const offset=item.position-item.peak;
 const span={start:item.start+offset,end:item.end+offset,peak:item.position};
 if(Number.isFinite(item.screenReaction?.anchor))span.screenReaction={anchor:item.screenReaction.anchor+offset};
 return span;
}
function ranked(items){
 return [...items].sort((a,b)=>(b.rank||0)-(a.rank||0)||b.at-a.at||a.id.localeCompare(b.id));
}
function page(rows,query,writableBytes){
 const limit=Math.min(48,Math.max(1,Math.floor(Number(query.limit)||12)));
 const last=Math.max(0,Math.ceil(rows.length/limit)-1)*limit;
 const offset=Math.min(last,Math.max(0,Math.floor(Number(query.offset)||0)));
 const files=new Map(rows.map(r=>[r.sourceId,r.bytes||0]));
 const bytes=[...files.values()].reduce((sum,n)=>sum+n,0);
 const warning=writableBytes<=0?'Opslaggrens bereikt. Maak ruimte vrij om verder op te nemen.':
  writableBytes<1024**3?'Minder dan 1 GiB opnameruimte over. Controleer je opslag.':'';
 return {items:rows.slice(offset,offset+limit),offset,total:rows.length,bytes,warning};
}
function shelf({db,DATA,all,get,save,createDraft,release}){
 const fs=require('node:fs'),path=require('node:path');
 const remove=(kind,id)=>db.prepare('DELETE FROM records WHERE kind=? AND id=?').run(kind,id);
 function commit(work){
  db.exec('BEGIN');
  try{const result=work();db.exec('COMMIT');return result}
  catch(error){db.exec('ROLLBACK');throw error}
 }
 function collect(source,hints){
  const {captureId:capture,start}=source.liveWindow;
  const existing=[...all('live-review'),...all('review-decision')].filter(r=>r.capture===capture).map(absolute);
  for(const clip of all('clip')){
   if(clip.captureId===capture&&clip.export)existing.push({start:clip.liveStart,end:clip.liveEnd});
  }
  const channel=source.creator||source.name.split(' (live)')[0];
  const bytes=fs.statSync(source.file).size,at=Date.now();
  commit(()=>{
   for(const hint of hints){
    const position=start+hint.peak;
    const item={...hint,id:'review-'+source.id+'-'+hint.peak,sourceId:source.id,channel,at,capture,position,bytes};
    const interval=absolute(item);
    if(existing.some(other=>overlap(interval,other)))continue;
    existing.push(interval);
    save('live-review',present(item,source));
   }
   delete source.reviewHint;delete source.reviewHints;
   save('source',source);
  });
 }
 // Only release owned scratch media, never uploads, saved edits or another review's source.
 function disposable(source){
  if(!source?.temporary||source.file!==path.join(DATA,'tmp','live-analysis',source.id+'.mp4'))return false;
  const saved=get(source.id,'source');
  if(!saved?.temporary||saved.file!==source.file)return false;
  return !db.prepare(`SELECT 1 FROM records WHERE kind IN ('live-review','clip','job')
   AND json_extract(body,'$.sourceId')=?
   AND (kind!='job' OR json_extract(body,'$.status') IN ('queued','running','waiting')) LIMIT 1`).get(source.id);
 }
 function cleanup(source){
  if(!disposable(source))return;
  fs.rmSync(source.file,{force:true});
  remove('source',source.id);
  release(source.id);
 }
 function choose(id,action,suggestion){
  if(!['keep','dismiss'].includes(action))return {status:400,error:'Onbekende keuze.'};
  const item=get(id,'live-review');
  if(!item){
   const decision=get('decision-'+id,'review-decision');
   if(action==='keep'&&decision?.draftId&&get(decision.draftId,'clip'))return decision;
   return {status:404,error:'Dit moment staat niet meer in de lijst.'};
  }
  const s=get(item.sourceId,'source');
  const {sourceId,capture,position,peak}=item;
  const {start,end}=suggestion??item;
  const warning=action==='keep'&&protectQuote({...item,start:Math.min(start,item.start),end:Math.max(end,item.end)},s?.transcript,s).privacyReview;
  if(suggestion&&(action!=='keep'||warning||suggestion.peak!==peak||
   !Number.isFinite(peak)||peak<start||peak>=end))
   return {status:409,error:'Controleer dit moment opnieuw.'};
  const decision={id:'decision-'+id,start,end,sourceId,capture,position,peak,action};
  const screenReaction=screenEvidence(item);
  if(screenReaction)decision.screenReaction={anchor:screenReaction.anchor};
  const placement=!suggestion&&!warning?screenReaction:undefined;
  if(suggestion)decision.original={start:item.start,end:item.end};
  let original;
  if(action==='keep'){
   if(!s?.file||!fs.existsSync(s.file))return {status:404,error:'Bron ontbreekt.'};
   if(!Number.isFinite(start)||!Number.isFinite(end)||start<0||end>s.media.duration||end-start<1||!placement&&end-start>180)
    return {status:409,error:'Het moment valt buiten de bewerkbare opname.'};
   if(s.temporary){
    const archive=path.join(DATA,'uploads',s.id+'.mp4');
    if(fs.existsSync(archive))return {status:409,error:'Bron bestaat al.'};
    try{fs.renameSync(s.file,archive)}catch{return {status:409,error:'Sluit eerst de speler en probeer opnieuw.'}}
    original=s.file;
    s.file=archive;delete s.temporary;delete s.reviewHint;delete s.reviewHints;
   }
  }
  try{
   commit(()=>{
    if(original)save('source',s);
    if(action==='keep')decision.draftId=createDraft(s,start,end,true,peak,suggestion,warning,placement).id;
    save('review-decision',decision);
    remove('live-review',id);
   });
  }catch(error){
   if(original)fs.renameSync(s.file,original);
   throw error;
  }
  if(action==='dismiss'&&s?.temporary){
   try{cleanup(s)}catch{return {...decision,warning:'Moment overgeslagen. De tijdelijke opname is nog in gebruik.'}}
  }
  return decision;
 }
 function recover(conflict){
  // A crash between moving a file and committing its draft leaves the review intact.
  for(const id of new Set(all('live-review').map(item=>item.sourceId))){
   const s=get(id,'source');
   if(!s?.temporary||fs.existsSync(s.file))continue;
   const archive=path.join(DATA,'uploads',id+'.mp4');
   if(fs.existsSync(archive)){
    s.file=archive;delete s.temporary;
    save('source',s);
   }
  }
  // Job completion and saving the review are consecutive, separate writes.
  for(const row of db.prepare(`SELECT body FROM records WHERE kind='source' AND instr(body,'"reviewHints":[')>0`).all()){
   const s=JSON.parse(row.body);
   if(!s.reviewHints?.length||!s.liveWindow||!fs.existsSync(s.file))continue;
   const job=get(s.transcriptJobId,'job');
   if(job?.status==='done')collect(s,s.reviewHints.filter(h=>!conflict(job,h)));
  }
 }
 return {collect,choose,cleanup,recover};
}
module.exports={scheduler,candidate:input=>candidates(input)[0],candidates,present,overlap,ranked,page,shelf};
