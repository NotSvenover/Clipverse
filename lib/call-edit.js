'use strict';
const {validated}=require('../public/cut-order');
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
function plan(clip,rows,after,{timed,complete,usable,blocked}){
 if(clip.stageTrack||clip.tracking||clip.manualCrop||clip.interruption||clip.fastLive||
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
    !between.some(r=>protectedLine.test(r.text)||r.chapterStart||r.chapterEnd)&&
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
 if(!parts.length&&!suffix.length)return;
 const end=suffix.at(-1)?.end??clip.end;
 if(recap(rows.slice(0,dial+4),suffix)){
  parts.push({start:at,end:clip.end});
  parts.push({start:suffix.find(r=>reaction.test(r.text)).start,end});
 }else parts.push({start:at,end});
 if(!validated(parts,clip.start,end)||blocked({start:clip.start,end}))return;
 const cuts=parts.length-1,extra=suffix.length>0;
 return {
  changes:{end,segments:parts,captions:[...clip.captions,...suffix]},
  plan:{chapter:'call',cuts,extra,turnAt:clip.peak-at+(at>clip.start?parts[0].end-clip.start:0),
   reason:[at>clip.start?'Van het onderwerp direct naar het bellen.':'',extra?'De reactie na het ophangen blijft erin.':''].filter(Boolean).join(' ')}
 };
}
module.exports={plan};
