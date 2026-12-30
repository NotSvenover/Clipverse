'use strict';
// Work on the joined source transcript, before overlap and duration ranking.
// Only extend a continuous machine proposal. The existing turns, their word
// clocks, the peak and any quiet footage between them stay where they were.
const {automatic,decoderLoop}=require('./episode');
const {timedWords}=require('./short-captions');
const {terms,boundaries}=require('./discourse');
const {privacyRisk,privacyRisks}=require('./privacy-cues');
const {overlap:sharesFootage}=require('./interruptions');

const eps=.001;
const key=s=>s.toLowerCase().replace(/[’']/g,'').replace(/[^a-z0-9]+/g,' ').trim();
const stop=s=>/[.!?]["'’”)]?$/.test(s.trim())&&!/(?:\.{2,}|…|\b(?:and|because|so|if|unless|but|or|when|to|of|the|a|an)[.!?]*)$/i.test(s.trim());
const reset=/\b(?:moving on|next (?:gift|person|one|clip|story|round|game|video|question|challenge|up)|new (?:topic|round|subject|game)|by the way|on another note|sponsor(?:ed)?|subscribe|ad break|promo code|commercial break|thanks for watching|phone number|home address|credit card|password|doxx?)\b/i;
const reversal=/\b(?:just (?:kidding|joking)|only joking|not true|i lied|i made (?:it|that) up|actually no|correction|never mind)\b/;
const common=new Set(('again always anyone anything around away back believe better bought come doing dont every everyone everything even first found give going good great guess happy hell here just last little look love made make much need never nice okay only other people please pretty really right same seeing some someone still stuff sure talk tell thank thanks thing things think time today trying want wanted watch which wrong years').split(' '));
const topics=text=>[...terms(key(text))].filter(t=>!common.has(t)&&!/^\d+$/.test(t));
const overlap=(text,story)=>topics(text).some(w=>story.has(w));
const locked=x=>!x||x.manual||x.private||x.privacyReview||x.sensitive||x.blocked||x.locked||x.protected||
 x.translated||x.loopAdjusted||x.repetitionDetected;
const uncertain=x=>x.uncertain||x.estimated||x.checkText||x.cutSound;
const unsafe=r=>locked(r)||r.laugh||r.music||r.sparse||r.uncertainSpeech||r.language&&!/^en(?:-|$)/i.test(r.language)||
 r.words!=null&&(!Array.isArray(r.words)||r.words.some(locked));
function measured(r){
 return !unsafe(r)&&!uncertain(r)&&['duration','aligned'].includes(r.timing)&&Number.isFinite(r.quality)&&r.quality>=.7&&r.quality<=1&&
  !!timedWords(r)&&r.end-r.start<=Math.max(3,1+r.words.length*.95)&&
  r.words.every(w=>!uncertain(w)&&w.start>=r.start-eps&&w.end<=r.end+eps&&w.end-w.start<=2);
}
const join=(left,right,limit)=>left&&right&&!left.chapterEnd&&!right.chapterStart&&
 right.start>=left.end-eps&&right.start-left.end<=limit;
const text=rows=>rows.map(r=>r.text.trim()).join(' ');

// A pronoun by itself is insufficient. Require a later mention of the
// subject, a repeated predicate with a name, or an explicit reading task.
const vague=/^(?:(?:oh my (?:god|gosh)|wow|wait|okay|well|oh|bro|yo|so|look) )*(?:(?:he|hes|she|shes|they|theyre|it|its|thats|this is) |(?:what|why|how|where|when) (?:did|does|do|is|was|are|were) (?:he|she|they|it|this|that|those|these)\b|(?:did|does|can|will|is|was) (?:he|she|it|that|this)\b|whats (?:this|that|in it|in there)\b|(?:look at|watch|open|check out) (?:it|this|that|them)\b|what (?:the \w+ )?am i supposed to do with (?:it|this|that)\b|no way$|are you serious$)/;
const reading=/^how (?:the \w+ )?(?:(?:do|did|would) )?you (?:say|pronounce|read|spell)(?: it| this| that)?$/;
function setup(rows,i,inside){
 const first=rows[i],intro=key(first.text);
 if(!i||first.chapterStart||!measured(first)||!vague.test(intro)&&!reading.test(intro))return i;
 let a=i-1;
 // At most a short, adjacent interjection between subject and reference.
 if(a&&/^(?:wait|look|watch|listen|hold on)$/.test(key(rows[a].text))&&rows[a].end-rows[a].start<1)a--;
 while(a&&!stop(rows[a-1].text)&&join(rows[a-1],rows[a],1.2)&&i-a<4)a--;
 const prior=rows.slice(a,i),line=text(prior),s=key(line);
 if(first.start-rows[a].start>9||!stop(line)||prior.some((r,j)=>!measured(r)||!join(r,rows[a+j+1],2))||
    a&&!stop(rows[a-1].text)&&join(rows[a-1],rows[a],1.2)||reversal.test(s)||reset.test(line)||
    s===intro||!topics(line).length||/^(?:and|but|because|then|which|until|so that)\b/.test(s))return i;
 if(reading.test(intro))return prior.length===1&&/^[A-Z][a-zA-Z'-]{2,}(?: [A-Z][a-zA-Z'-]{2,}){0,2}[.!]$/.test(line)?a:i;
 const action=/^(?:he|she|they) ((?:got|bought|sent|gave|made|showed|told|asked) (?:me|us|you))\b/.exec(intro);
 if(action&&new RegExp('\\b[A-Z][a-z]{2,} '+action[1]+'\\b').test(line)&&
   !/^(?:he|she|they|you|who|that|this|what) /.test(s))return a;
 const later=new Set(topics(text(inside.slice(1).filter(measured))));
 if(/^(?:oh my (?:god|gosh) )?(?:he|hes|she|shes|they|theyre) /.test(intro)){
  // An unrelated object can reappear later. For a missing person, keep
  // only an explicit address or a named subject of the preceding sentence.
  const name=/^(?:(?:Hey|Yo|Look)[, ]+)?([A-Z][a-z]{3,})\b/.exec(line)?.[1];
  return name&&topics(name).some(w=>later.has(w))?a:i;
 }
 return overlap(line,later)?a:i;
}

// A closed emotional response can land after a pause. A new question,
// a filler word or an isolated cheer never buys extra footage on its own.
const emotion=/\b(?:i (?:cant believe|never thought|thought|was wrong|didnt expect|didnt think|never expected|knew)|you (?:actually|really|were right|remembered|did it)|thats (?:why|exactly)|i(?:m| am) (?:so |really )?(?:sorry|happy|proud)|i(?:ve| have) (?:always|never)|thank you|that means|that was|we (?:finally|actually)|i (?:love|hate|needed)|im (?:keeping|gonna)|ill (?:keep|never forget))\b/;
const verdict=/^(?:thats|this is|that is|its) (?:really |very |absolutely |so )?(?:nice|beautiful|love|amazing|perfect|incredible|awesome|great)(?: right there| bro| dude)?$/;
const consequence=/^(?:thatll (?:find|have) a (?:nice |good |special )?(?:spot|place)|i(?:ll|m gonna|m going to) (?:put|hang|keep|wear|display|frame) (?:it|that|this) (?:in|on|at|every)|this (?:is going to|is gonna|will) (?:go|hang|stay) (?:in|on))\b/;
const direct=/^(?:(?:oh my god|oh|wow|bro|and|but|no way|like|yes) )*(?:i (?:really |actually |absolutely |literally )?(?:love|hate|needed|appreciate) (?:this|that|it|these|them)(?: so much)?|i (?:still )?cant believe (?:you|he|she|we|they) (?:actually |really |finally )?(?:did|got|made|found|remembered|pulled off) (?:it|this|that)(?: back)?|thank you (?:so much )?for (?:it|this|that)|i thought (?:i|you|we|he|she) (?:had )?(?:lost|broke|forgot|sold) (?:it|that|them)|i was wrong about (?:it|this|that)|you were right about (?:it|this|that)|ill never forget (?:this|that)|that means (?:so much|the world) to me)$/;
function closing(rows,j,inside){
 const last=rows[j];
 if(!measured(last)||last.chapterEnd||!join(last,rows[j+1],5))return j;
 const topic=new Set(topics(text(inside.slice(-8).filter(measured))));
 const recent=key(text(inside.slice(-3).filter(measured)));
 const reacting=emotion.test(recent)||verdict.test(key(last.text))||/\b(?:no way|oh my|are you serious|wow|incredible|amazing|crazy|insane|unbelievable)\b/.test(recent);
 let through=j,from=j+1;
 for(let k=from;k<rows.length&&k<=j+6;k++){
  const row=rows[k];
  if(row.end-last.end>15||!join(rows[k-1],row,k===j+1?5:1.6)||!measured(row)||reset.test(row.text))break;
  const line=text(rows.slice(from,k+1)),s=key(line);
  if(reversal.test(s)||line.includes('?')||!s)break;
  if(!stop(line))continue;
  if(k===j+1&&/^(?:wow|oh my god|oh my gosh|no way|holy cow|oh wow)$/.test(s))continue;
  const linked=emotion.test(s)&&overlap(line,topic);
  const personal=reacting&&(direct.test(s)||consequence.test(s))&&rows[from].start-rows[from-1].end<=2;
  // Keep the continuous reaction through a concrete decision, but never
  // end later on the strength of a string of generic compliments.
  if(reacting&&k<=j+2&&verdict.test(s)&&row.end-last.end<2.5){from=k+1;continue;}
  const split=through===j&&!stop(last.text)&&reacting&&rows[from].start-last.end<1&&
   /^(?:and|because|that|when|what|how|you|he|she|they|we)\b/.test(s);
  if(!(linked||personal||split)||recent.includes(s)||rows[k+1]?.start<row.end-eps)break;
  through=k;
  from=k+1;
 }
 if(through===j)return j;
 const after=rows.slice(through+1,through+4).filter(r=>r.start-rows[through].end<=2.5);
 if(reversal.test(key(text(after)))||/^(?:but|except|unless|because|actually|i mean)\b/.test(key(after[0]?.text||'')))return j;
 return through;
}

function complete(picks,rows,{job={},source,options,insets=new Set(),blocked=()=>false,trace,used=[]}={}){
 const duration=source?.media?.duration;
 if(!picks.length||!Array.isArray(rows)||!rows.length||!options||!source?.media?.audio||
    !Number.isFinite(duration)||(!source.radar&&duration<=240)||
    !['YouTube','Twitch'].includes(source.platform)||!automatic(options,source)||options.language==='nl'||
    locked(job)||locked(source)||job.comedyBatch||source.temporary||source.trashedAt||source.retained||
    !Array.isArray(used)||job.sourceId&&job.sourceId!==source.id)return picks;
 // Index once. If a restored block has a broken clock, do not infer which
 // copy a candidate came from or silently drop a conflicting row.
 const index=new Map();
 for(let i=0;i<rows.length;i++){
  const r=rows[i];
  if(!Number.isFinite(r?.start)||!Number.isFinite(r.end)||r.start<0||r.end<=r.start||
     typeof r.text!=='string'||!r.text.trim()||i&&rows[i-1].start>=r.start)return picks;
  index.set(Math.round(1000*r.start),i);
 }
 const risks=privacyRisks(rows),originalRisks=privacyRisks(source.transcript);
 const breaks=[...(source.breaks||[]),...(job.breaks||[])];
 // Also reserve each accepted extension. Otherwise two disjoint picks
 // could both claim the same sentence and lose one in duplicate removal.
 const reserved=picks.slice();
 function safe(original,range,passage){
  if(range.start<0||range.end>duration||range.start>=range.end||blocked(range)||
     source.radar&&!require('./reveal-stories').enabled(source,options,range)||
     used.some(other=>sharesFootage(other,range))||
     reserved.some((other,k)=>sharesFootage(other,range)&&!sharesFootage(picks[k],original))||
     breaks.some(b=>b.confirmed!==false&&b.start<range.end&&b.end>range.start)||
     privacyRisk(rows,range,risks)||privacyRisk(source.transcript,range,originalRisks)||
     Array.isArray(source.transcript)&&source.transcript.some(r=>r&&sharesFootage(r,range)&&
      (locked(r)||Array.isArray(r.words)&&r.words.some(locked)))||
     boundaries(passage).length||decoderLoop(passage))return false;
  for(let t=Math.floor(range.start);t<range.end;t++)if(insets.has(t))return false;
  return true;
 }
 return picks.map((p,position)=>{
  const c=p?.captions,n=p?.narrative;
  if(locked(p)||p.screenReaction||!p.viewerEvidence||p.segments?.length||p.vodContext||p.locks||p.storyEdit||p.export||p.id||
     p.review4||p.sourceComedy||p.laughCut||p.fastLive||p.monitorId||p.unresolved||p.radar&&!source.radar?.scan||
     n?.tight||n?.dependencies||n?.narrated||n?.ending||!Array.isArray(c)||c.length<2||c.some(unsafe)||
     !(p.start>=0&&p.start<=p.peak&&p.peak<p.end&&p.end<=duration)||privacyRisk(c,p))return p;
  const i=index.get(Math.round(1000*c[0].start)),j=i+c.length-1;
  if(i==null||j>=rows.length||c.some((r,k)=>{
   const raw=rows[i+k];
   return unsafe(raw)||raw.text!==r.text||Math.abs(raw.start-r.start)>eps||Math.abs(raw.end-r.end)>eps||
    k&&raw.start<rows[i+k-1].end-eps||reset.test(raw.text);
  }))return p;
  const first=rows[i],last=rows[j];
  if(first.start-p.start>1||last.end>p.end+eps||rows[i-1]?.end>first.start+eps||rows[j+1]?.start<last.end-eps)return p;
  let a=setup(rows,i,c),b=n?.nextTurn!=null||n?.nextCueStart!=null||n?.spokenStop||p.end-last.end>1?j:closing(rows,j,c);
  const clipped=first.start<p.start-eps;
  if(clipped&&(!measured(first)||p.start-first.start>3||first.end<=p.start))return p;
  let start=p.start,end=p.end;
  if(a<i||clipped){
   const left=Math.max(0,rows[a].start-.15,rows[a-1]?.end??0);
   if(left<=rows[a].start&&safe(p,{...p,start:left},rows.slice(a,j+1)))start=left;
   else if(clipped)return p;
   else a=i;
  }
  if(b>j){
   const right=Math.min(duration,rows[b].end+.4,rows[b+1]?.start??duration);
   if(right>p.end&&right>=rows[b].end&&safe(p,{...p,start,end:right},rows.slice(a,b+1)))end=right;
   else b=j;
  }
  if(start===p.start&&end===p.end)return p;
  const prefix=rows.slice(a,i),suffix=rows.slice(j+1,b+1);
  const result={...p,start,end,captions:[...prefix,...c,...suffix],checkBeforeUse:true,
   vodContext:{originalStart:p.start,originalEnd:p.end,opening:i-a,closing:b-j,clipped}};
  if(prefix.length)result.viewerEvidence={...p.viewerEvidence,context:text(prefix)};
  if(n){
   const beats=[...(n.beats||[])],gaps=[...(n.gaps||[])];
   if(prefix.length)beats.unshift({role:'lead',start:rows[a].start,end:prefix.at(-1).end});
   if(suffix.length){
    beats.push({role:'closing',start:suffix[0].start,end:rows[b].end});
    if(suffix[0].start-last.end>=2)gaps.push({start:last.end,end:suffix[0].start,kind:'unknown'});
   }
   result.narrative={...n,beats,gaps,leadLimit:start<p.start?0:n.leadLimit};
  }
  trace?.mark(result,'deferred','window_rank','context');
  reserved[position]=result;
  return result;
 });
}
module.exports={complete};
