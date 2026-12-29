'use strict';

// Evidence for a self-contained exchange. Use the same time and chapter
// rules as other episodes. Each proposal must contain a listener's answer
// to the actual subject, not simply three consecutive bursts of excitement.
const correction=/\b(?:oh[, ]+)?i (?:did|do) (?:say|tell|ask|want|need)\b|\b(?:you (?:were|are) right|i was wrong|i take (?:that|it) back)\b/i;
const fact=/\b(?:said|told|asked|promised|heard|remember)\b/i;
const desire=/\b(?:want(?:ed)?|need(?:ed)?|asked for|begged for)\b/i;
const denial=/\b(?:won.t|wouldn.t|don.t|doesn.t|didn.t|never|lying|lie|making (?:it|that) up|for (?:him|her|your)self)\b/i;
const ack=/\b(?:i.m glad|that makes sense|i get it|you were right|you win|i owe you|i told you|my bad|fair enough|i.m sorry|i apologize)\b/i;
const pastLoss=/\b(?:lost|broke|ruined|stolen|misplaced|left behind)\b/i;
const replacement=/\b(?:replac\w*|got you|bought you|found you|another (?:one|pair)|new (?:one|pair)|got (?:it|them) back)\b/i;
const confirmation=/\b(?:i (?:did |really |actually |literally )?(?:lose|lost|broke|break|had)|the only (?:one|pair)|my (?:only|last|favorite)|that.s (?:exactly|the one))\b/i;
const size=/\b(?:(?:(?:\d{1,2}|double|triple|quadruple) ?)?x{1,4}[ls]|size (?:\d{1,2}|small|medium|large)|too (?:big|large|small|short|long|tight))\b/i;
const expected=/\b(?:i (?:thought|figured|assumed|hoped)|you (?:said|told me)|supposed to|meant to)\b/i;
const mismatch=/\b(?:fit|size|wear|small|medium|large|big|tall|tight|short|long)\b/i;
const resolve=/\b(?:(?:i.ll|i.m (?:going to|gonna)|i can|we (?:can|will)) (?:just )?(?:use|put|hang|wear|display|keep|donate|give|sell|swap|switch|trade|return|exchange|frame|try|send)|(?:trade|return|exchange) it)\b/i;
const {terms}=require('./discourse');
const filler=new Set('mine knew thing some told pair only lost nice same always every love much back year never remember feel wanted thought give bought found literally first good second kind thank thanks need even going sure make other brother again little today anything ever their made gift gifts doing alright then also open which next people basically stuff honestly trying getting though another person look exactly still sorry broke lose break nothing course saying whatever damn needed guess shit fuck fucking well time'.split(' '));
const subject=s=>new Set([...terms(s)].filter(w=>!filler.has(w)));
function same(a,b){
 const words=subject(a);
 return [...subject(b)].some(w=>words.has(w));
}
// A scene can keep developing for as long as it needs. Renew the search
// only for a new detail about the original subject or a verified next beat.
// A repeated line, filler or uninterrupted room noise cannot keep it open.
const reset=/\b(?:new (?:topic|round|subject)|changing (?:the )?subject|moving on|next (?:one|round|up|game|player|question|gift|clip)|on another note|ad break|sponsor(?:ed)?|promo code|subscribe|phone number|password|credit card|home address)\b/i;
function progress(first,seconds,backwards=false){
 const topic=subject(first.text);
 const seen=new Set([first.text.toLowerCase()]);
 let through=backwards?-first.start:first.end;
 return (row,beat=false)=>{
  if((backwards?-row.end:row.start)-through>seconds||reset.test(row.text))return false;
  const text=row.text?.toLowerCase();
  if(!text||seen.has(text))return true;
  const detail=subject(text);
  if(beat||detail.size>1&&[...detail].some(t=>topic.has(t))){
   seen.add(text);
   through=Math.max(through,backwards?-row.start:row.end);
   if(beat)for(const t of detail)topic.add(t);
  }
  return true;
 };
}
const handoff=/^(?:(?:okay|and|so|now|wait|alright)[, ]+)*(?:part (?:two|three|\d+)|this (?:one )?is for |another one|next (?:person|one|item)|let.s move|new (?:game|topic))\b/i;
// An unexpected double purchase or double pick. The disputed option must
// have been named before the objection and confirmed after it. Don't use
// a yes/no answer or an isolated swear as the end of the story.
const objection=/\byou (?:didn.t|never|couldn.t) (?:pick(?:ed)?|take|took|buy|bought|get|got|choose|chose|order(?:ed)?|select(?:ed)?)\b/i;
const possession=/\b(?:i|we) (?:got|had|bought|picked|chose|ordered|took|selected)\b/i;
const consequence=/\b(?:ruined|it.s over|wasted|lost the bet|now what|start again|do i do now|out of luck|send it back|have to return|have to restart)\b/i;
function doubleChoice(lines,duration,opts,{joined,stop,finish}){
 const result=[];
 for(let i=1;i<lines.length-3;i++){
  const dispute=lines[i];
  if(!objection.test(dispute.text))continue;
  const topic=subject(dispute.text);
  for(const w of ['didn','couldn','pick','picked','choose','chose','order','ordered','select','selected','bought','took','ones','both'])topic.delete(w);
  if(!topic.size)continue;
  const mentions=r=>[...r.words].some(w=>topic.has(w));
  let start=-1;
  const earlier=progress(dispute,15,true);
  for(let k=i-1;k>=0&&joined(lines[k],lines[k+1])&&earlier(lines[k]);k--){
   const r=lines[k];
   if(handoff.test(r.text)||objection.test(r.text))break;
   if(mentions(r)&&stop(r))start=k;
   if(start>=0&&desire.test(r.text)&&stop(r)&&
      (mentions(r)||/\b(?:it|this|that|one|them)\b/i.test(r.text))){start=k;break}
  }
  if(start<0)continue;
  let proof=-1,both=-1;
  const active=progress(dispute,30);
  for(let k=i+1;k<lines.length&&joined(lines[k-1],lines[k]);k++){
   const r=lines[k];
   if(handoff.test(r.text)||!active(r,possession.test(r.text)&&(mentions(r)||/\bboth\b/i.test(r.text))))break;
   if(possession.test(r.text)){
    if(mentions(r))proof=k;
    if(/\bboth\b/i.test(r.text))both=k;
    continue;
   }
   if(proof<0||both<0||!stop(r)||!consequence.test(r.text))continue;
   const p=finish(lines,duration,opts,start,i,k,'double-choice','Twee keuzes met een onverwacht gevolg');
   if(p)result.push(p);
   break;
  }
 }
 return result;
}
function exchanges(lines,duration,opts,{joined,stop,finish}){
 const result=doubleChoice(lines,duration,opts,{joined,stop,finish});
 for(let a=0;a<lines.length-3;a++){
  const cue=lines[a].text;
  if(/^(?:and|but|because|that|which|then)\b/i.test(cue))continue;
  const reported=fact.test(cue);
  const preference=/\b(?:i know you|you.re (?:a |an )?|you (?:love|always|really like)|big fan|favorite)\b/i.test(cue);
  if(!reported&&!preference)continue;
  let b=a;
  while(b<a+2&&!/[.?!]$/.test(lines[b].text)&&joined(lines[b],lines[b+1])&&!handoff.test(lines[b+1].text))b++;
  if(!/[.?!]$/.test(lines[b].text))continue;
  const premise=lines.slice(a,b+1).map(r=>r.text).join(' ');
  const loss=reported&&pastLoss.test(premise);
  const claim=reported&&desire.test(premise);
  if(!claim&&!loss&&!preference)continue;
  let objection=-1,replaced=-1,measure=-1,defence=-1,answer=-1;
  const active=progress({text:premise,end:lines[b].end},30);
  let mentioned=false;
  for(let k=b+1;k<lines.length&&joined(lines[k-1],lines[k]);k++){
   const line=lines[k],s=line.text;
   if(handoff.test(s)||!active(line,loss&&replaced<0&&replacement.test(s)||
      claim&&objection>=0&&answer<0&&correction.test(s)))break;
   function add(turn,end,type,label){
    const p=finish(lines,duration,opts,a,turn,end,type,label);
    if(p)result.push(p);
    return p;
   }
   if(loss){
    if(replaced<0&&replacement.test(s)){replaced=k;continue}
    if(replaced<0||!stop(line)||!confirmation.test(s)||!same(premise,s))continue;
    if(add(replaced,k,'replacement','Verlies, verrassing en herkenning'))break;
   }
   if(claim&&!loss){
    if(objection<0&&denial.test(s)){objection=k;continue}
    if(objection>=0&&answer<0&&correction.test(s)){answer=k;continue}
    if(answer>=0&&stop(line)&&ack.test(s)&&line.end-lines[answer].end<12){
     let end=k;
     while(joined(lines[end],lines[end+1])&&lines[end+1].end-line.end<4&&stop(lines[end+1])&&
       /^(?:okay,? so i.m glad|i.m glad|(?:yeah,? )?it.s (?:a|an|the) )/i.test(lines[end+1].text))end++;
     if(add(answer,end,'recall','Wie had er gelijk?'))break;
    }
   }
   if(preference){
    mentioned||=same(premise,s);
    if(measure<0&&size.test(s)&&mentioned){measure=k;continue}
    if(measure<0)continue;
    if(defence<0&&expected.test(s)&&mismatch.test(s)){defence=k;continue}
    if(defence<0||line.end-lines[defence].end>12||!resolve.test(s)||!stop(line))continue;
    if(!lines.slice(defence+1,k).some(r=>mismatch.test(r.text)))continue;
    if(add(measure,k,'misfit','Verkeerde maat en een uitweg'))break;
   }
  }
 }
 return result;
}
// Rank the story before suppressing overlaps. A reaction to an unnamed
// object is a poor cold open unless we can point to what followed it.
const vague=/^(?:(?:wait|oh|um|okay|but then|yo|bro|hey)[ ,.!]+)*(?:what (?:does (?:this|that|it) mean|is (?:that|this|it)|did (?:we|you) get)|what.s (?:in (?:it|there)|the problem|that)|look at (?:the \w+ look at )?(?:that|this)|which one (?:you got|is it))\s*[!?.]*$/i;
const explanation=/\b(?:because|instead|turns out|i (?:thought|wanted|needed|was (?:gonna|going to)|need to|used to)|you (?:said|promised)|when (?:we|i|you)|the fact that|that.s why|the first time|my (?:first|last|only)|i.ve (?:always|never))\b/i;
const change=/\b(?:this (?:one )?is for|who.s next|time for (?:the )?next|next (?:person|one|up)|your turn)\b/i;
const strong=new Set(['misfit','recall','replacement','double-choice']);
function review(p){
 const n=p.narrative;
 if(!n||p.manual||n.sequence||n.dependencies||n.narrated||p.segments?.length)return p;
 // Use the existing conversation tier for an explicit cause, dispute
 // and resolution. A bare exclamation should not win the overlap tie.
 if(strong.has(n.episode))return {...p,score:Math.max(p.score,89)};
 if((n.episode&&n.episode!=='callback')||
   n.beats?.some(b=>['stakes','choice','decision','callback','attempt'].includes(b.role)))return p;
 const start=p.viewerEvidence?.context?.trim();
 if(!start||!vague.test(start))return p;
 const lines=(p.captions||[]).filter(r=>r.text&&!r.laugh&&r.start>=p.start-.3&&r.end<=p.end+.3);
 if(lines.length<2)return p;
 const after=lines.slice(1).map(r=>r.text).join(' ');
 if(change.test(after))return;
 if(explanation.test(after)||n.laughter||n.chat)return p;
 const reply=p.replyEvidence||'';
 const turn=p.turnEvidence||'';
 if(!(turn!==reply&&same(turn,reply))&&
   !same(lines.slice(1,3).filter(r=>r.text!==reply).map(r=>r.text).join(' '),reply))return;
 return p;
}
// A shorter generic reaction can share the exact peak. Only replace it
// when the new evidence contains the entire old cut and adds context.
function covers(p,old){
 const n=old.narrative;
 return strong.has(p.narrative?.episode)&&n&&!n.episode&&!n.sequence&&!n.narrated&&!n.dependencies&&!old.manual&&
  !old.segments?.length&&!n.beats?.some(b=>['stakes','choice','decision','callback','attempt'].includes(b.role))&&
  p.start<=old.start&&p.end>=old.end&&p.start<old.start;
}
module.exports={exchanges,review,covers,progress};
