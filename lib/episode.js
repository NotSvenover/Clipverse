'use strict';

// Budget for work, never a target. A long recording gets more room, but an
// empty passage contributes no candidate and explicit counts are unchanged.
function limit(o,source,enabled=automatic(o,source)){
 if(o.selection!=='auto'||o.preset!=='viral-streamer')return o.limits[o.selection]??Infinity;
 if(!enabled)return 10;
 const span=source.radar?.scan?source.radar.end-source.radar.start:source.media.duration;
 return Number.isFinite(span)?Math.max(10,Math.ceil(span/150)):10;
}
function automatic(o,source){
 return o.preset==='viral-streamer'&&o.selection==='auto'&&o.range==='story'&&o.storyMix&&o.asr&&
  !o.humorOnly&&!source.liveWindow&&!o.fastLive&&(!source.radar||!!source.radar.scan);
}
const pause=/\b(?:ad break|sponsor(?:ed)?|subscribe|discount code|code at checkout|address|phone number|password|credit card|new topic|moving on|next (?:one|round|up|game|player|question|gift)|my turn now|another video|anyway guys|by the way|on another note)\b/i;
const pending=/(?:\.{2,}|…|\b(?:and|but|the|until|because|so|if|then|for|to|a|an|you.ll see|wait for it|let me|about to|hold on|watch this|wait|show me|open it|one more thing|going to|gonna|here we go)[.!, ]*)$/i;
const stop=r=>r&&/[.!]["'’”]?$/.test(r.text)&&!pending.test(r.text);
const block=r=>!r?.text?.trim()||r.blocked||r.manual||r.loopAdjusted||r.repetitionDetected||r.language==='nl'||r.quality===null||
 Number.isFinite(r.quality)&&r.quality<.5||pause.test(r.text);
const joined=(a,b)=>a&&b&&!a.chapterEnd&&!b.chapterStart&&!block(a)&&!block(b)&&b.start-a.end<=4;
const surprise=/\b(?:oh my (?:god|gosh)|no way|are you (?:serious|kidding)|i can.t believe|holy (?:cow|shit)|that.s (?:crazy|insane|wild)|this is (?:crazy|insane)|oh wow|you.re kidding|what the hell)\b/i;
const suspense=/\b(?:what(?:.s| is) (?:in (?:there|here|the)|inside|it|this|that)|is (?:that|this) (?:a|an|the)|which (?:one|of)|guess (?:who|what)|how (?:did|do|much)|i (?:bet|hope) you|if (?:you|i|we|it.s)|you (?:said|told|promised)|i thought (?:you|we|he|she|they)|you (?:would|were) never|(?:you|i) (?:lost|broke|forgot) (?:this|that|my|your|those|the)|open (?:this|that|it|the))\b/i;
const personal=/\b(?:i (?:was (?:gonna|going to|about to) (?:get|buy|order)|(?:did say i |really |always |actually )?wanted (?:this|that|it|one|these|to get)|never thought|can.t believe you|was wrong about|thought you (?:lost|forgot|sold|broke))|i.ve (?:always wanted|been looking for)|you (?:actually |really )?(?:remembered|found it|got (?:it|them|him|her) (?:right )?back|bought me|got me (?:one|the)|kept your promise)|(?:this is|that.s) (?:actually |literally )?(?:exactly (?:what|the)|perfect for|my favorite|the best))\b/i;
const affirm=/\b(?:thank you|thanks (?:man|bro|so)|love (?:it|this|that|you)|that.s (?:literally |actually )?(?:love|perfect|amazing|thoughtful|so|too)|this is (?:literally |actually )?(?:so|perfect|amazing)|i.m glad|(?:you )?got (?:it|him|her|them) (?:right )?back|i appreciate|that.s (?:real )?attention|i was wrong)\b/i;
const emotion=r=>r&&(surprise.test(r.text)||affirm.test(r.text)||personal.test(r.text));
const echoed=(a,b)=>[...a.words].some(w=>w.length>4&&!/^(?:would|these|those|might|crazy|literally|could|thank|right|never|remember|something|always|thought|brother|other|about|amazing|little|please|perfect|there|thing|already|again|gonna|before|everyone|because|wanted|everything)$/.test(w)&&b.words.has(w));
const follow=/^(?:(?:and|but|because|so|that.s why|the fact|of course|i mean)\b|(?:oh|wow|ooh|damn|yeah|nah|no|bro|nice|class|what)[ ,.!]*$)/i;
const lead=/^(?:oh |wait[, ]+|yo[, ]+|bro[, ]+|so[, ]+)*(?:this (?:one )?is for |i (?:got|bought) you |(?:now )?let.s (?:start|move)|next |we.re back|here.s (?:the next|another)|(?:now|alright),? (?:this is|next))/i;

function develop(lines,duration,{offset=0,openEnd=false}={}){
 const out=[];
 // Start at a meaningful response and look backward for its cause. Require
 // either a callback to a concrete subject or an independent reaction.
 for(let i=1;i<lines.length-1;i++){
  const pivot=lines[i];
  if(block(pivot)||!personal.test(pivot.text))continue;
  let last=-1,first=-1,excited=false;
  for(let k=i+1;k<lines.length&&lines[k].end-pivot.start<=12&&joined(lines[k-1],lines[k]);k++){
   const r=lines[k];
   if(lead.test(r.text))break;
   if(stop(r)&&emotion(r)&&r.start>=pivot.end&&r.text.toLowerCase()!==pivot.text.toLowerCase()){last=k;break}
  }
  if(last<0)continue;
  for(let k=i-1;k>=0&&pivot.start-lines[k].start<=30&&joined(lines[k],lines[k+1]);k--){
   const r=lines[k];
   if(surprise.test(r.text))excited=true;
   if(suspense.test(r.text)&&r.end<=pivot.start&&pivot.start-r.start>=3&&
      (echoed(r,pivot)||excited||surprise.test(lines[last].text))){
    first=k;
    if(echoed(r,pivot)||!/\bwhat (?:is|was) (?:that|this|it)\b/i.test(r.text))break;
   }
   if(lead.test(r.text))break;
  }
  if(first<0)continue;
  const cue=lines[first];
  if(!/[.?!]$/.test(cue.text)||/^(?:and|because|but then|which is)\b/i.test(cue.text))continue;
  if(lines[first-1]?.end>cue.start)continue;
  // Include a related answer or the sentence completing the reaction.
  for(let k=last+1;k<lines.length&&joined(lines[k-1],lines[k])&&lines[k].end-pivot.end<=15;k++){
   const next=lines[k];
   if(lead.test(next.text)||next.start-lines[k-1].end>2.2)break;
   if(stop(lines[k-1])&&!emotion(next)&&!follow.test(next.text)&&!echoed(next,pivot))break;
   if(stop(next))last=k;
  }
  const extra=lines[last+1];
  const q=joined(lines[last],extra)&&stop(extra)&&/!$/.test(extra.text)&&extra.end-lines[last].end<=2?last+2:last+1;
  const identity=lines[q];
  if(joined(lines[q-1],identity)&&/\b(?:what|which|who)\b[^?]{0,42}\?$/i.test(identity.text)&&identity.start-lines[last].end<2){
   for(let k=q+1;k<=q+2&&joined(lines[k-1],lines[k])&&lines[k].end-identity.start<=6;k++){
    if(stop(lines[k])&&/^(?:it.s|that.s|he.s|she.s|it is|that is) [a-z0-9]/i.test(lines[k].text)&&lines[k].words.size){
     last=k;break;
    }
   }
  }
  const proposal=finish(lines,duration,{offset,openEnd},first,i,last,'callback','Persoonlijke reactie met aanleiding');
  if(proposal)out.push(proposal);
 }
 return out.concat(reveals(lines,duration,{offset,openEnd}));
}
function finish(lines,duration,{offset=0,openEnd=false},first,i,last,episode,share){
  const cue=lines[first],pivot=lines[i],reply=lines[last],next=lines[last+1];
  if(lines[first-1]?.end>cue.start||cue.end>pivot.start||pivot.end>reply.start||next?.start<reply.end||reply.end-cue.start<9||reply.end-cue.start>48||openEnd&&duration-reply.end<2)return;
  const range=lines.slice(first,last+1);
  if(range.some(x=>x.end>reply.end)||new Set(range.flatMap(r=>[...r.words])).size<5)return;
  const start=Math.max(0,cue.start-.15,lines[first-1]?.end||0),end=Math.min(duration,next?.start??duration,reply.end+.45);
  const beats=[cue,pivot,reply].map((r,n)=>({role:['setup','turn','response'][n],start:offset+r.start,end:offset+r.end}));
  const gaps=[];
  for(let k=1;k<range.length;k++)if(range[k].start-range[k-1].end>=2)
   gaps.push({start:offset+range[k-1].end,end:offset+range[k].start,kind:'unknown'});
  return {start,end,peak:pivot.start,score:84,kind:share,shareReason:share,storyArc:true,checkBeforeUse:true,
   turnEvidence:pivot.text,replyEvidence:reply.text,components:{responseSignal:true},
   viewerEvidence:{context:cue.text,curiosity:cue.text,payoff:pivot.text,story:true,share},
   narrative:{episode,beats,gaps,leadLimit:0,chat:false,laughter:false,audienceTimes:[],warnings:['Controleer of de reactie bij de aanleiding hoort.']},
   explanation:share+'. Vergelijk de aanleiding met de reactie.'};
}

const preparation=/\b(?:unbox|open(?:ing)? (?:this|the|that|it)|pack(?:age)?|unwrap)\b/i;
const hold=/\b(?:(?:wait[,\s]+){2}wait|(?:need|get|find|grab|bring)(?: me)? (?:a |the |some )?(?:\w+ )?(?:knife|scissors|opener)|don.t show|not yet|hold on)\b/i;
const handoff=/\b(?:this (?:one )?is for \w+|(?:difficult|hard|easy) (?:person )?to (?:buy|shop|get|give)|i (?:got|bought|made) you |i hope you like)\b/i;
const evaluation=/\b(?:nice (?!one|try|to|of)\w{3,}|(?:he.s|she.s|it.s|that.s) (?:a |an )?(?:monster|beast|legend|beauty|classic|rare|incredible|perfect)|i love (?:this|it|that)|thank you (?:for|so much))\b/i;

// Resolve a delayed reveal only when we hear both an intervening reaction
// and a specific appraisal. Never jump over a chapter to complete a setup.
function reveals(lines,duration,opts){
 const out=[];
 for(let first=0;first<lines.length-2;first++){
  const cue=lines[first];
  const opening=preparation.test(cue.text)&&/^(?:wait,? |so |now )?(?:is|do|how|what|which|can|open|unbox)/i.test(cue.text);
  if((!opening&&!handoff.test(cue.text))||block(cue)||/^(and|but|because)\b/i.test(cue.text))continue;
  if(!/[.?!]$/.test(cue.text)&&!(opening&&joined(cue,lines[first+1])&&/\?$/.test(lines[first+1].text)))continue;
  let ready=false,pivot=-1;
  for(let k=first+1;k<lines.length&&lines[k].end-cue.start<=42&&joined(lines[k-1],lines[k]);k++){
   const r=lines[k];
   if(/^((?:alright|ok(?:ay)?),? )?(?:number two|second one|this (?:one )?is for |another one|time for )\b/i.test(r.text))break;
   if(hold.test(r.text)){ready=false;pivot=-1;continue}
   if(opening?/\b(?:first (?:one|card|item)|number one|turn it over|flip it|show us|here it is)\b/i.test(r.text):handoff.test(r.text)){
    ready=true;continue;
   }
   if(!ready)continue;
   if(pivot<0&&surprise.test(r.text)&&r.start-cue.start>=2){pivot=k;continue}
   if(pivot<0||!stop(r)||!evaluation.test(r.text)||r.end-lines[pivot].end>18)continue;
   if(!lines.slice(pivot+1,k+1).some(l=>l.words.size&&!surprise.test(l.text)))continue;
   let last=k;
   while(last+1<lines.length&&lines[last+1].end-r.end<=3&&joined(lines[last],lines[last+1])&&
     stop(lines[last+1])&&/^(class|wow|nice|perfect|amazing|thank you)[.!]$/i.test(lines[last+1].text))last++;
   const p=finish(lines,duration,opts,first,pivot,last,'reveal','Onthulling met oordeel');
   if(p)out.push(p);
   break;
  }
 }
 return out;
}

// Preserve existing complex edits. On a continuous shot we can safely
// retain a closing thank-you when it explicitly mentions the same object.
function resolve(p,lines,duration,{offset=0,openEnd=false}={}){
 const n=p.narrative;
 if(!n||n.dependencies||n.sequence||n.narrated||n.tight||p.segments?.length||p.manual||n.episode)return p;
 const at=lines.findIndex(r=>r.start===p.peak);
 if(at<0)return p;
 const scene=lines.filter(r=>r.start>=p.start&&r.start<p.end);
 if(scene.some(r=>preparation.test(r.text))){
  const unfinished=scene.findLastIndex(r=>r.start>=p.end-6&&hold.test(r.text));
  if(unfinished>=0&&!scene.slice(unfinished+1).some(r=>emotion(r)||evaluation.test(r.text)))return;
 }
 const pivot=lines[at];
 if(!/^(?:that.s|it.s|this is|that is) (?:a|an|the) /i.test(pivot.text)||!pivot.words.size)return p;
 let appreciation=false;
 for(let k=at+1;k<lines.length&&lines[k].end-p.end<=10&&joined(lines[k-1],lines[k]);k++){
  const r=lines[k],next=lines[k+1];
  if(lead.test(r.text)||r.start-lines[k-1].end>2)break;
  if(r.start<p.end)continue;
  if(affirm.test(r.text)||/\bperfect (?:addition|fit|match)\b/i.test(r.text))appreciation=true;
  if(!appreciation||!stop(r)||!/\b(?:thanks|thank you|appreciate)\b/i.test(r.text)||
     ![...pivot.words].some(w=>r.words.has(w))||next?.start<r.end||openEnd&&duration-r.end<2)continue;
  const end=Math.min(duration,next?.start??duration,r.end+.35);
  return {...p,end,narrative:{...n,beats:[...n.beats.filter(b=>b.role!=='closing'),{role:'closing',start:offset+r.start,end:offset+r.end}]}};
 }
 return p;
}

module.exports={limit,automatic,develop,resolve};
