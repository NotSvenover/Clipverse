'use strict';
// A cut from a different broadcast must be supported by either shared,
// independently timed dialogue or explicit evidence for a past event.
const {checkedWindow,transcript}=require('./archive-coverage');
const {unsafe}=require('./source-evidence');
const {timedWords}=require('./short-captions');
const {privacyRisk}=require('./privacy-cues');
const {validated,runs,offset}=require('../public/cut-order');
const {ownedWindow}=require('./reveal-stories');
const details=require('./automatic-details');
const recall=require('./action-recall');
const clean=t=>String(t||'').toLowerCase().replace(/['’]/g,'').replace(/[^a-z0-9]+/g,' ').trim();
const clock=r=>Date.parse(r.date)/1000+r.origin;
const overlaps=(a,b)=>a.start<b.end&&a.end>b.start;
const unavailable=q=>unsafe(q)||q.temporary||q.retained||q.liveWindow||q.monitorId||q.unresolved;
const blocked=q=>unavailable(q)||q.music||q.translated||q.timing==='estimated'||q.quality<.65||
 q.words?.some(w=>unsafe(w)||w.estimated);
// Different microphones often split a sentence at different words.
// Match short word runs, preserving their original timestamps.
function anchors(lines){
 const result=[];
 let words=[];
 for(const q of lines){
  if(blocked(q)||!timedWords(q)){words=[];continue;}
  for(const word of q.words){
   if(word.checkText){words=[];continue;}
   const gap=word.start-words.at(-1)?.end;
   if(gap>.45||gap<-.02)words=[];
   words.push(word);
   if(words.length<4)continue;
   if(words.length>4)words.shift();
   const tokens=words.map(w=>clean(w.text));
   if(new Set(tokens).size!==4||tokens.join('').length<12)continue;
   result.push({key:tokens.join(' '),start:words[0].start,end:words.at(-1).end});
  }
 }
 return result;
}
const aliases={stableronaldo:['ron','ronaldo'],jasontheween:['jason'],kaicenat:['kai']};
function named(login,text){
 const words=new Set(clean(text).split(' '));
 return [login,...aliases[login]||[]].some(name=>words.has(name));
}
function safeWindow(s,a){
 return !unavailable(s)&&!unavailable(a)&&s.platform==='Twitch'&&s.radar&&ownedWindow(s)&&
  (!s.liveStatus||s.liveStatus==='replay')&&s.radar.vod===a.vod&&a.streamId&&s.radar.streamId===a.streamId&&
  clean(s.creator)===a.login&&Number.isFinite(clock(s.radar))&&Date.parse(a.date)===Date.parse(s.radar.date)&&
  s.media.audio&&s.media.width>=1920&&s.media.height>=1080&&(s.media.sar??1)===1&&
  Math.abs(s.media.width/s.media.height-16/9)<.015;
}
function denied(s,a,span,job){
 const r=s.radar,absolute={start:r.origin+span.start,end:r.origin+span.end};
 return span.start<0||span.end>s.media.duration||absolute.end>r.mediaEnd||
  [...r.muted||[],...a.muted||[]].some(m=>overlaps(m,absolute))||
  [...s.breaks||[],...job?.breaks||[]].some(m=>m.confirmed&&overlaps(m,span))||
  a.breaks?.some(m=>m.confirmed&&overlaps(m,absolute));
}

// Require distinct phrases on one continuous timeline. A repost, a
// countdown or a single shared expression is insufficient evidence.
function align(lines,other,delta){
 const pairs=[],index=anchors(other);
 for(const q of anchors(lines)){
  const near=index.filter(b=>Math.abs(q.start+delta-b.start)<=12&&b.key===q.key);
  if(near.length===1)pairs.push({q,b:near[0],key:q.key,shift:near[0].start-q.start});
 }
 for(const [i,left] of pairs.entries())for(const right of pairs.slice(i+1)){
  if(left.key===right.key||left.q.end>right.q.start||left.b.end>right.b.start||
     right.q.start-left.q.start<2||right.q.start-left.q.start>18||
     Math.abs(left.shift-right.shift)>.32||Math.abs(left.b.end-left.q.end-left.shift)>.55||
     Math.abs(right.b.end-right.q.end-right.shift)>.55)continue;
  const from=right.q.start,shift=(left.shift+right.shift)/2;
  return {from,loc:{start:from+shift,end:from+shift+2.05},evidence:{start:left.b.start,end:right.b.end},kind:'sync'};
 }
}

// Recaps may point back several hours. Never present one as simultaneous.
// Match the subject in speech or stream title AND the named event, then
// check the donor footage for the named setting before accepting a crop.
function recap(lines,main,archive){
 const words=clean(lines.map(q=>q.text).join(' '));
 if(lines.some(q=>!timedWords(q)||q.words.some(w=>w.checkText)))return;
 const title=clean(archive.title),source=clean(main.title);
 if(!named(archive.login,words+' '+source)||!/\bwhite room\b/.test(words)||
    !/\bwhite room\b/.test(title)||!/\bwhite room\b/.test(source)||
    /\b(?:wasnt|never|not in|fake|imagine|might|if he|what if|another|next)\b/.test(words))return;
 const hours=words.match(/\b(\d+) hours?\b/)?.[1];
 if(!hours||!(' '+title+' ').includes(' '+hours+' hours ')||!/\b(?:was|spent|did|survived|got out|finished|ended|locked)\b/.test(words))return;
 for(const q of lines){
  const words=timedWords(q);
  const i=words?.findIndex((w,i)=>clean(w.text)==='white'&&clean(words[i+1]?.text)==='room');
  if(i>=0&&!words[i].checkText&&!words[i+1].checkText)return words[i].start-.32;
 }
}

// Reuse the same action matcher in the other stream's clock. Only
// convert a literal named subject for matching; never edit the dialogue.
function action(lines,p,archive,s,rows,delta){
 const speech=lines.filter(q=>/^\w+ (threw|tossed|dropped|chucked) /i.test(q.text)&&named(archive.login,q.text.split(' ')[0]));
 if(speech.length!==1||!timedWords(speech[0])||speech[0].words[0].checkText)return;
 const part={start:p.start+delta,end:p.end+delta};
 const captions=lines.map(q=>({...q,start:q.start+delta,end:q.end+delta,
  text:q===speech[0]?q.text.replace(/^\w+/,'I'):q.text,
  words:q.words?.map((w,i)=>({...w,start:w.start+delta,end:w.end+delta,text:q===speech[0]&&!i?'I':w.text}))}));
 const cue=recall.find({...part,captions},s,rows);
 if(cue)return {from:cue.from-delta,loc:cue.loc,kind:'action'};
}

function plans(c,s,main,archives,get,guard=()=>false){
 const result=[],parts=runs(c.segments?.length?c.segments:[c]);
 for(const [i,p] of parts.entries()){
  const lines=c.captions.filter(q=>q.start>=p.start&&q.end<=p.end).sort((a,b)=>a.start-b.start);
  if(lines.length<2||lines.some(blocked)||guard(p))continue;
  for(const a of archives){
   if(a.vod===main.vod||a.streamId===main.streamId||a.login===main.login||unavailable(a)||!Array.isArray(a.entries))continue;
   const time=clock(s.radar)+p.start,age=time-Date.parse(a.date)/1000;
   if(!Number.isFinite(age)||age < -12||age>4*86400)continue;
   const at=recap(lines,main,a);
   const mentioned=lines.some(q=>/^\w+ (threw|tossed|dropped|chucked) /i.test(q.text)&&named(a.login,q.text.split(' ')[0]));
   for(const ref of a.entries){
    if(!ref?.scan||at==null&&(ref.scan.start>age+p.end-p.start+12||ref.scan.end<age-(mentioned?600:12)))continue;
    const {source:b,job,state}=checkedWindow(a,ref,{get});
    if(state!=='review'||unavailable(job)||!safeWindow(b,a)||b.sha256===s.sha256)continue;
    const delta=clock(s.radar)-clock(b.radar);
    const rows=transcript(b,job,get);
    if(!rows.length||rows.length!==job.checkpoint?.transcriptCount)continue;
    let match=align(lines,rows,delta);
    if(!match&&mentioned)match=action(lines,p,a,b,rows,delta);
    if(!match&&at!=null&&at+2.05<=p.end&&at>=p.start){
     // Probe a short sample near the beginning of each verified scan.
     const start=b.radar.start+Math.min(5,(b.radar.end-b.radar.start)/4);
     if(start+2.05>b.radar.end||start+2.05>delta+at)continue;
     match={from:at,loc:{start,end:start+2.05},kind:'recap'};
    }
    if(!match)continue;
    const {from,loc,evidence}=match;
    if(from<p.start||from+2.05>p.end||denied(s,main,{start:from,end:from+2.05}))continue;
    const span=evidence?{start:Math.min(evidence.start,loc.start),end:Math.max(evidence.end,loc.end)}:loc;
    if(denied(b,a,span,job)||privacyRisk(rows,span)||rows.some(q=>overlaps(span,q)&&blocked(q)))continue;
    result.push({...match,source:b,ref,archive:a,at:offset(parts,i)+from-p.start,duration:2.02});
   }
  }
 }
 const sync=result.filter(r=>r.kind==='sync');
 const pool=sync.length?sync:result;
 // A single challenge can span several broadcast IDs. Only a recap
 // can use these interchangeably, never a synchronous angle or throw.
 if(new Set(pool.map(r=>r.archive.vod)).size>1){
  if(!pool.every(r=>r.kind==='recap'&&r.archive.login===pool[0].archive.login&&r.at===pool[0].at))return [];
  const starts=pool.map(r=>Date.parse(r.archive.date));
  if(Math.max(...starts)-Math.min(...starts)>72*3600000)return [];
 }
 return pool.sort((x,y)=>x.at-y.at||clock(y.source.radar)-clock(x.source.radar));
}

// Broad light-neutral background, not just a bright shirt or a flash.
function lightRoom(img){
 let neutral=0,total=0;
 for(let i=91*416*3;i<325*416*3;i+=18){
  const r=img[i],g=img[i+1],b=img[i+2];
  if(r>166&&r<251&&Math.max(r,g,b)-Math.min(r,g,b)<24)neutral++;
  total++;
 }
 return neutral>total*.35;
}
async function locate(plan,signal){
 const {source:s,loc,kind}=plan;
 if(kind==='action')return recall.locate(s,loc,signal);
 const shots=require('./context-shots');
 const images=await shots.frames(s,loc,signal,4);
 if(images.length<7||kind==='recap'&&!images.every(lightRoom))return;
 const xs=[];
 for(const img of images){
  const people=await require('./context-objects').detect(img,416,234,[0],signal);
  if(people.length>1){
   // In a group conversation, allow a single dominant foreground
   // speaker. Never jump between two similar subjects.
   if(kind!=='sync')return;
   people.sort((a,b)=>b.w*b.h-a.w*a.h);
   const [first,second]=people;
   if(first.w*first.h<1.7*second.w*second.h||first.h<.65)return;
  }
  const person=people[0];
  if(person?.score>=.55&&person.h>.32&&person.w>.11)xs.push(person.x);
 }
 if(xs.length<images.length*.7)return;
 xs.sort((a,b)=>a-b);
 if(xs.at(-1)-xs[0]>.25)return;
 const {width:w,height:h}=s.media;
 const center=xs[xs.length>>1];
 if(center<.32||center>.68)return;
 const left=Math.round(Math.max(.08*w,Math.min(.92*w-h,center*w-h/2))/2)*2;
 const rect={left,top:0,width:h,height:h};
 if(shots.moving(images,rect,s.media))return rect;
}

async function add(c,s,settings,store,io={locate,room:recall.room,save:require('./context-video').store}){
 const {context,signal}=settings;
 if(!context?.archives||settings.private||settings.reducedMotion||settings.skipChat||!s?.radar||
    context.source?.id!==s.id||!c.captions?.length||c.manualCrop||c.hideCaptions||c.checkedSpeech||
    c.layers?.length||c.groupScene||c.storyEdit?.manual||c.uncertainCamera||c.favorite||c.preview||
    !validated(c.segments,c.start,c.end,c)||!details.eligible(c,{...s,liveStatus:'replay'}))return;
 const archives=context.catalog??=context.archives();
 const main=archives.find(a=>a.vod===s.radar.vod);
 if(!safeWindow(s,main))return;
 const candidates=plans(c,s,main,archives,store.get,settings.blocked);
 if(!candidates.length)return;
 const captions=details.visibleCaptions(c);
 for(const plan of candidates.slice(0,3)){
  signal?.throwIfAborted();
  if(details.collision(captions,plan))continue;
  // The untouched letterboxed layout has an empty top band. Other
  // layouts need face tracking to prove a cutaway won't cover anyone.
  const band=c.layout==='blur'&&c.wideBackdrop==='ink'&&!c.inset&&!c.tracking&&!c.shared;
  const size=band ? .42 : await io.room(s,plan,signal);
  if(!size)continue;
  const rect=await io.locate(plan,signal);
  if(!rect)continue;
  signal?.throwIfAborted();
  const {source:current,state,job}=checkedWindow(plan.archive,plan.ref,store);
  if(state!=='review'||unavailable(job)||!safeWindow(current,plan.archive)||
     denied(current,plan.archive,plan.loc,job))continue;
  const assetId=await io.save(current,plan.loc,rect,'plain',c.id,store,signal);
  signal?.throwIfAborted();
  if(!assetId)return;
  const layers=[{kind:'detail',id:'linked-'+plan.kind,assetId,at:plan.at,duration:plan.duration,hit:.38,
   editorial_reason:'spoken_subject',badge:'plain',size:Math.min(size,.51),motion:'smooth',mute:true,x:.5,y:.09}];
  const fx=!settings.bedId&&!c.sourceAudio&&require('./challenge-rewind').sounds(store).whoosh;
  if(fx&&fx.duration>.2)layers.push({...fx,kind:'sound',id:'linked-in',at:plan.at,duration:Math.min(.5,fx.duration),
   volume:.075,cleared:true,duck:false,fadeOut:.055});
  c.layers=require('./layers').options({layers}).layers;
  return {creator:current.creator,kind:plan.kind,at:plan.at,offset:plan.loc.start};
 }
}
module.exports={add,align,plans,locate,recap,safeWindow,denied,clock,blocked,unavailable,named};
