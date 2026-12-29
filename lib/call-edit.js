'use strict';
const {validated,position}=require('../public/cut-order');
const {timedWords}=require('./short-captions');
const switchTopic=/\b(?:sponsor|ad break|new (?:topic|subject)|changing the subject|moving on|next (?:one|box|package|game|clip|round|question)|subscribe|promo code|unrelated|anyway|by the way)\b/i;
const protectedLine=/\b(?:denied|deny|actually said|just kidding|joking|prank|parody|fake|scripted|allegedly|not confirmed|unconfirmed|confirmed|correction|i was wrong|didn.t happen|never happened|didn.t say|wasn.t true|rumou?r|out of context|not real|no evidence)\b/i;
const calling=/\b(?:call (?:him|her|them)|facetime|ring (?:him|her)|have (?:his|her|their) number)\b/i;
const reaction=/\b(?:did [a-z'’-]{2,22} just (?:leak|confirm|say|admit|tell|hang up)|i can.t believe (?:he|she|they)|he just (?:said|hung up)|she just (?:said|hung up))\b/i;
const normalized=text=>text.toLowerCase().replace(/['’]/g,'').replace(/[^a-z0-9]+/g,' ').trim();
function recap(rows,tail){
 const from=tail.findIndex(r=>reaction.test(r.text));
 if(from<1||tail[from].start-tail[0].start<3||tail.slice(0,from).some(r=>protectedLine.test(r.text)))return false;
 const opening=normalized(tail[0].text);
 return rows.some(r=>{
  const phrase=normalized(r.text).replace(/^(?:wait|wow|oh|yo) /,'');
  return phrase.split(' ').length>=4&&(' '+opening+' ').includes(' '+phrase+' ');
 });
}
const unsafe=r=>r.manual||r.blocked||r.uncertain||r.loopAdjusted||r.repetitionDetected||
 r.language==='nl'||r.quality===null||r.quality<.5||switchTopic.test(r.text);
// The gap after picking up can contain a laugh even with no transcript.
// Keep the build-up to the question. Never collapse an answer delay, a
// marked reaction or a gap flagged for missing speech.
function protectedSpan(clip,start,end){
 const n=clip.narrative||{},overlap=r=>r.start<end&&r.end>start;
 return clip.laughCut||clip.laughEnd||clip.components?.laughter||n.laughter||
  n.reaction&&overlap(n.reaction)||
  (n.beats||[]).some(overlap)||(n.audienceTimes||[]).some(t=>t>=start&&t<=end)||
  (n.gaps||[]).some(g=>overlap(g)&&!['quiet','unknown'].includes(g.kind))||
  clip.captions.some(r=>overlap(r)&&(r.laugh||r.gapAfter||/\b(?:laughs?|laughing|laughter|giggles?|chuckles?|haha+)\b/i.test(r.text)));
}
const greeting=/^(?:hello|hi|hey|yo|whats up|how are you|can you hear me)$/;
const question=r=>/\?$/.test(r.text.trim());
function restart(left,r,right){
 // Only an unfinished repetition followed by the same, explicit denial.
 // A full "No!" or an uncertain change of mind is part of the answer.
 if(!question(left)||!/^no(?:[, ]+no){1,2}(?:\.{2,}|…)$/i.test(r.text.trim())||
    r.speaker!=null&&right.speaker!=null&&r.speaker!==right.speaker||
    !/^no[, ]+[^?!]*\b(?:not|never|isn.t|wasn.t|didn.t|don.t|can.t)\b[^?!]*\.$/i.test(right.text)||
    /\b(?:yes|yeah|actually|but|instead|maybe)\b/i.test(right.text))return false;
 const words=normalized(left.text).split(' ');
 return normalized(right.text).split(' ').some(w=>w.length>=5&&words.includes(w));
}
function echo(left,r,right){
 if(!question(right)||!/\w\.$/.test(left.text)||!/\w\.$/.test(r.text)||protectedLine.test(r.text)||
    !/^(?:okay|ok|alright|all right|got it)[, ]+/i.test(r.text))return false;
 const repeated=normalized(r.text).replace(/^(?:okay|ok|alright|all right|got it) /,'');
 return repeated===normalized(left.text).replace(/^(?:but|and|so) /,'')&&repeated.split(' ').length>=3&&
  !/\b(?:no|not|never|maybe|think|can.t|won.t|didn.t|wasn.t|isn.t|don.t)\b/i.test(r.text);
}
const reliable=r=>!unsafe(r)&&!r.sensitive&&!r.privacyReview&&!r.chapterStart&&!r.chapterEnd&&
 !r.gapAfter&&!r.laugh&&!r.translated&&r.timing!=='estimated'&&timedWords(r)&&
 r.words.every(w=>!w.manual&&!w.estimated&&!w.uncertain&&!w.checkText);
// The original recognition sometimes includes more of a stammer than
// the shorter caption. Use only a verbatim, fully timed answer at its
// end. Keep the corrected spelling, punctuation and the original source.
function answerClock(original,r,right,next){
 if(!reliable(original)||Math.abs(original.start-r.start)>.4||
    original.speaker!=null&&right.speaker!=null&&original.speaker!==right.speaker||
    Math.abs(original.end-right.end)>.5||original.end>next.start)return;
 const tail=original.words.slice(-right.words.length);
 const lead=original.words.slice(0,-right.words.length);
 if(lead.length<2||!/^no no\b/.test(normalized(original.text))||/[?!]/.test(original.text)||
    !lead.every(w=>/^(?:no|i|he|she|they|we|you|it|im|hes|shes|theyre|were|its|gonna|uh|um|[a-z])$/.test(normalized(w.text)))||
    !tail.every((w,i)=>normalized(w.text)===normalized(right.words[i].text))||
    Math.abs(tail[0].start-right.start)>.45||tail[0].start-lead.at(-1).end<.06||tail.at(-1).end>next.start)return;
 return {...right,start:tail[0].start,end:tail.at(-1).end,timing:original.timing,
  words:right.words.map((w,i)=>({...w,start:tail[i].start,end:tail[i].end}))};
}
function tighten(clip,rows,dial,complete,spoken){
 const cuts=[],clocks=new Map();
 function omit(start,end,removed,{right,answer,source}={}){
  if(end-start<.6||start-(cuts.at(-1)?.end??rows[dial].start)<1.2||clip.end-end<2||
     start<=clip.peak&&clip.peak<=end||protectedSpan(clip,start,end))return;
  const overlaps=r=>r.start<end&&r.end>start;
  if(clip.captions.some(r=>r!==removed&&!(answer&&r===right)&&(overlaps(r)||r.words?.some(overlaps)))||
     spoken.some(r=>r!==source&&overlaps(r)&&(!removed||!reliable(r)||normalized(r.text)!==normalized(removed.text)))||
     removed?.words.some(w=>w.start<start||w.end>end))return;
  cuts.push({start,end});
  if(answer)clocks.set(right,answer);
 }
 for(let i=dial+1;i<rows.length-2&&cuts.length<3;i++){
  const left=rows[i-1],r=rows[i],right=rows[i+1];
  if(left.end>r.start||r.end>right.start||![left,r,right].every(reliable)||!complete(left)||!complete(right))continue;
  if(right.end<=clip.peak&&greeting.test(normalized(r.text))&&complete(r)&&question(right)&&
     right.start-r.end>=3.5&&right.start-r.end<=5&&clip.peak-right.end<=1.2){
   const pickup=spoken.find(q=>q.start<=r.start&&q.end>=r.end&&q.end-r.end<=.5&&
    normalized(q.text).endsWith(normalized(r.text)));
   const start=Math.max(r.end+.16,pickup?.end??0);
   omit(start,Math.min(start+1.6,right.start-2.45));
  }else if(left.start>clip.peak&&r.start-left.end<=1&&right.start-r.end<=1.5&&
     r.end-r.start<=1&&[left,r,right].every(q=>q.timing==='aligned')&&restart(left,r,right)){
   const source=spoken.find(q=>q.start<r.end&&q.end>right.start);
   const answer=source&&answerClock(source,r,right,rows[i+2]);
   if(source&&!answer)continue;
   omit(Math.min(left.end+.4,r.start),answer?answer.start-.02:Math.max(right.start-.12,r.end),r,{right,answer,source});
  }else if(left.start>clip.peak&&r.start-left.end<=.3&&right.start-r.end<=.3&&
     r.end-r.start<=2&&echo(left,r,right)){
   omit(r.start,r.end,r);
  }
 }
 return {cuts,clocks};
}
function plan(clip,rows,after,{timed,complete,usable,blocked,spoken=[]}){
 if(clip.keepOriginalEdit||clip.stageTrack||clip.tracking||clip.manualCrop||clip.interruption||clip.fastLive||
    rows.length<6||rows.some(unsafe)||!Number.isFinite(clip.peak)||
    !/\b(?:bye|see you|talk (?:to you )?later|gotta go|that.s all i.m saying)\b/i.test(rows.at(-1).text))return;
 const dial=rows.findIndex(r=>calling.test(r.text));
 if(dial<1||rows[dial].start>=clip.peak||!rows.slice(dial).some(r=>r.start<clip.peak&&/\?$/.test(r.text)))return;
 const turns=rows.slice(0,dial);
 const intro=turns[1]&&turns[1].end-clip.start<5&&/\b(?:called out|challenged|versus|vs\.?)\b/i.test(turns[1].text)?1:0;
 const left=turns[intro],right=rows[dial],between=turns.slice(intro+1);
 const parts=[];
 let at=clip.start;
 if(between.length>=2&&left.end-clip.start>=1.4&&complete(left)&&timed(left)&&timed(right)&&
    left.end<=between[0].start&&complete(between.at(-1))&&between.at(-1).end<=right.start&&
    right.start-left.end>=3&&right.start-left.end<=18&&
    !between.some(r=>protectedLine.test(r.text)||r.chapterStart||r.chapterEnd)&&!protectedSpan(clip,left.end,right.start)&&
    !clip.captions.some(r=>[left.end,right.start].some(t=>r.start<t-.001&&r.end>t+.001||
     r.words?.some(w=>w.start<t-.001&&w.end>t+.001)))){
  parts.push({start:at,end:left.end});
  at=right.start;
 }
 // Only the immediate response to this call is admissible. A second
 // question can finish a false start. Do not select a later unrelated quote.
 const tail=[];
 let suffix=[];
 for(const r of after){
  if(r.end-clip.end>10||unsafe(r)||r.chapterStart||r.start<(tail.at(-1)?.end??clip.end)||
     r.start-(tail.at(-1)?.end??clip.end)>1.2)break;
  const isReaction=reaction.test(r.text);
  if(suffix.length&&!isReaction)break;
  tail.push(r);
  if(isReaction&&usable(tail))suffix=tail.slice();
  if(r.chapterEnd)break;
 }
 if(rows.at(-1).chapterEnd||suffix.length&&after.some(r=>r.start>=suffix.at(-1).end&&r.start-suffix.at(-1).end<2&&protectedLine.test(r.text)))suffix=[];
 const introCut=parts.length>0;
 const {cuts:inner,clocks}=tighten(clip,rows,dial,complete,spoken);
 if(!introCut&&!suffix.length&&!inner.length)return;
 for(const gap of inner){
  parts.push({start:at,end:gap.start});
  at=gap.end;
 }
 const end=suffix.at(-1)?.end??clip.end;
 if(recap(rows.slice(0,dial+4),suffix)&&!protectedSpan(clip,clip.end,end)&&!suffix.some(r=>r.laugh||r.gapAfter)){
  parts.push({start:at,end:clip.end});
  parts.push({start:suffix.find(r=>reaction.test(r.text)).start,end});
 }else parts.push({start:at,end});
 if(!validated(parts,clip.start,end)||blocked({start:clip.start,end}))return;
 const turn=position(parts,clip.peak);
 if(!turn.inCut)return;
 const cuts=parts.length-1,extra=suffix.length>0;
 return {
  changes:{end,segments:parts,captions:[...clip.captions.map(r=>clocks.get(r)??r),...suffix]},
  plan:{chapter:'call',cuts,extra,turnAt:turn.elapsed,
   reason:[introCut?'Van het onderwerp direct naar het bellen.':'',
    inner.length?'Controleer de ingekorte wachttijd of herhaling in het gesprek.':'',
    extra?'De reactie na het ophangen blijft erin.':''].filter(Boolean).join(' ')}
 };
}
module.exports={plan};
