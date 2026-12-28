'use strict';

// Recover the specific utterance a comparison depends on and a reply that
// resolves the closing question. These checks only move source boundaries.
// They must not invent a speaker, edit any word or alter a saved cut.
const {timedWords}=require('./short-captions');
const dependent=/\b(?:what|who|which)(?:['’]s| (?:is|was|were|are|about)) (?:the )?other(?: (?:one|two|ones|option|choice|person))?\s*\?$/i;
const alternative=/\b(?:one|first|second|last|former|latter)(?:['’]s| (?:is|was|has|costs?|looks?|sounds?|seems?|goes|went))\s+([\w'’ -]{2,62})[.!]?$/i;
const options='(?:one|two|three|ones|options|choices|variants)';
const request=String.raw`(?:(?:you|we|i) (?:don['’]t|do not|didn['’]t|still don['’]t) know |do you know |can you tell (?:me|us) )?what (?:the )?other ${options} (?:looks? like|sounds? like|feels? like|costs?)`;
const direct=`what (?:does|do) (?:the )?other ${options} (?:look like|sound like|feel like|cost)`;
const comparisonPrompt=new RegExp(`^(?:(?:yeah|yes|but|so|okay|and|wait)[, ]+){0,3}(?:${request}|${direct})[.?!]$`,'i');
const question=/\?["'”’]?\s*$/;
const final=/[.!]["'”’]?\s*$/;
const topicBreak=/\b(?:ad break|sponsor(?:ed)?|coming up|up next|back to (?:the|our)|new (?:topic|game|round)|next (?:one|round|game|topic|question)|by the way|on another note|let['’]s move on)\b/i;
const article=/^(?:the|and|she|they|that|them|these|which|just|very|here|there|thing|something|nothing|other|about|would|could|first|really|with|this|like|actually|going|have|right|your|from|when|were|what|some|then|still|yeah|guess|gonna|been|think|more|much|because|even|look|know|feel|well|does|only|over|want|come|every|stuff|should|somebody)$/;
const words=text=>new Set((text.toLowerCase().match(/[a-z0-9]{3,}/g)||[]).filter(w=>!article.test(w)));
const metaprompt=/^(?:(?:wait|yo|bro|but|like|so)[, ]+)*(?:what(?:['’]s| is) (?:so )?(?:funny|wrong|happening|going on)|why (?:do you (?:think|say) that|are you (?:laughing|smiling|crying))|what (?:do you mean|did you say))\s*\?$/i;
const predicate=/\byou(?:['’]re| (?:are|were|seem|look|sound|feel))\s+([^?!.]{2,65})[.!]$/i;
const self=/^(?:(?:yes|no|nah|ok|okay|yeah|well|bro|honestly|actually|really|but|and|man|dude|like)[,!: ]+)*i(?:['’]m| (?:am|was|feel|felt))\b/i;

// An admission has to echo the actual predicate. Matching an incidental
// time word or a topic later in the reply is not enough.
function head(phrase){
 const text=phrase.toLowerCase().replace(/^(?:(?:not|no|very|just|so|really|too|still|totally|absolutely|finally|also|quite|genuinely|extremely|pretty|actually|kind of|a bit|a little)\s+)+/,'');
 const token=text.match(/^[a-z]{3,}\b/)?.[0];
 return token&&!article.test(token)&&!/^(?:tomorrow|today|yesterday|now|later|earlier|here|there|bro|literally|sorry|almost|probably|always|usually|definitely|totally|sure|being|getting|doing|more|much|because)$/.test(token)?token:null;
}
function index(rows,blocked){
 const valid=Array.isArray(rows)&&rows.every(r=>r&&Number.isFinite(r.start)&&Number.isFinite(r.end)&&r.end>r.start);
 const source=valid?[...rows].sort((a,b)=>a.start-b.start):[];
 const before=[];
 let furthest=-Infinity;
 for(const r of source){before.push(furthest);furthest=Math.max(furthest,r.end);}
 const at=new Map(source.map((r,j)=>[r.start,j]));
 const match=(l,r)=>r&&r.end===l.end&&typeof r.text==='string'&&r.text.trim()===l.text;
 const eligible=r=>r.language==='en'&&Number.isFinite(r.quality)&&r.quality>=.75&&r.quality<=1&&
  (r.timing==='duration'||r.timing==='aligned')&&!r.manual&&!r.sensitive&&!r.blocked&&!r.sparse&&
  !r.privacyReview&&!r.uncertainSpeech&&!r.loopAdjusted&&!r.repetitionDetected&&!r.laugh&&
  !blocked(r)&&!topicBreak.test(r.text)&&Array.isArray(r.words)&&timedWords(r)&&
  !r.words.some(w=>w.estimated||w.manual||w.sensitive||w.blocked||w.privacyReview);
 // Work against the unfiltered clock. A short omitted or protected row must
 // not appear to be a quiet pause between otherwise consecutive sentences.
 function adjacent(lines,a,b,firstGap=1.5){
  const k=at.get(lines[a]?.start);
  if(k===undefined||a<0||b>=lines.length||before[k]>source[k].start)return false;
  for(let j=a;j<=b;j++){
   const r=source[k+j-a],p=source[k+j-a-1];
   if(!match(lines[j],r)||!eligible(r))return false;
   if(j>a&&(p.chapterEnd||r.chapterStart||r.start<p.end-.001||r.start-p.end>(j===a+1?firstGap:1.5)))return false;
  }
  return !(source[k+b-a+1]?.start<lines[b].end);
 }
 // A named choice may be misheard the first time. Two distinct later
 // turns must name the same object, first as an echo and then as the
 // other person's preference. A chant, refusal or unrelated noun is not
 // a decision. Inspect the unfiltered source for omitted interruptions.
 function confirmedChoice(lines,i,limit){
  const first=lines[i];
  const object=first.text.match(/^(?:take|pick|choose|keep|steal|trade|swap) (?:that|this|the) ([a-z]{4,24})[.!]$/i)?.[1]?.toLowerCase();
  if(!object||article.test(object)||/^(?:thing|stuff|everything|anything|nothing|other|option|choice|someone|something|time|game|next|back|away|easy)$/.test(object))return;
  let echo;
  for(let k=i+1;k<=Math.min(i+5,limit);k++){
   const line=lines[k],value=line.text.toLowerCase();
   if(line.end-first.end>8||/\b(?:no|don['’]t|not|never|instead|another|wrong|different|change|forgot|kidding)\b/.test(value))return;
   const named=value.match(/^(?:wait,? )?(?:that|this|the) ([a-z]+)\?$/)?.[1];
   if(named){
    if(named!==object||echo)return;
    echo=line;continue;
   }
   const confirmation=value.match(/^(?:you|he|she|they) (?:wanted|chose|picked|lost) (?:that|this|the) ([a-z]+)(?:,? (?:right|huh))?[.?!]$/)?.[1];
   if(confirmation)return !!echo&&confirmation===object&&adjacent(lines,i,k,2.5);
   if(value.endsWith('?')||/^(?:take|pick|choose|keep|swap|steal|trade)\b/.test(value))return;
  }
 }
 // Keep a short direct answer immediately following a request. Unrelated
 // filler and the next speaker's new question are not part of the answer.
 function acknowledgement(lines,i){
  const request=lines[i-1],response=lines[i];
  return i>0&&response.start-request.end<=.65&&response.end-response.start<=2&&
   /\b(?:let me (?:get|have|take)|can i (?:get|have|take)|give me|pass me|could i have)\b.{1,55}[.!?]$/i.test(request.text)&&
   /^(?:no|nah|yeah|yep|yes|sure|okay|ok)(?:,? (?:bro|dude|man|mate|of course|go ahead|take it))[.!]$/i.test(response.text)&&
   !(request.speaker!=null&&request.speaker===response.speaker)&&adjacent(lines,i-1,i);
 }
 // An attempt can start with the question about which move to make,
 // separated by a short call to the player. Keep only a complete question.
 function strategy(lines,i){
  if(!/^make it (?:a|an|the) \w/i.test(lines[i].text))return;
  for(let j=i-1;j>=0&&j>=i-5&&lines[i].start-lines[j].start<=5;j--){
   const prev=lines[j];
   if(/^(?:are (?:you|we) )?going for (?:a|an|the) [a-z -]{3,30}\?$/i.test(prev.text))
    return adjacent(lines,j,i)?j:undefined;
   if(prev.text.includes('?')||prev.end-prev.start>1.3||prev.text.split(/\s+/).length>5)return;
  }
 }
 function origin(lines,i){
  const first=lines[i];
  if(!dependent.test(first.text))return i;
  const prior=lines[i-1];
  if(!prior||prior.end-prior.start>3||!adjacent(lines,i-1,i))return -1;
  const value=prior.text.match(alternative)?.[1];
  if(!value||!words(value).size||/^(?:not )?(?:it|him|her|them|this|that|there|mine|yours|his|hers|ours|theirs|wrong|okay|fine)$/i.test(value.trim()))return -1;
  return i-1;
 }
 // A short label ("one is ...") can depend on a question split across
 // cues. Recover only the measured phrase, never the unfinished sentence
 // before it. This is separate from changing ASR text or its confidence.
 function premise(lines,i,choice){
  if(i<1)return;
  const prev=lines[i-1],row=source[at.get(prev.start)];
  if(!choice){
   // A hesitation followed by a request for the name of the object is
   // often one split question. Require a concrete attempted name first.
   if(!/^(?:um+|uh+|erm+)[, ]+what(?:['’]s| is) (?:it|that|this) called\b[^.?!]*\?$/i.test(lines[i].text)||
      prev.end-prev.start>3||lines[i].start-prev.end>.4||!adjacent(lines,i-1,i))return;
   const name=/^(?:is|was) (?:it|that|this) (?:an? |the )?([a-z][\w-]{3,})\?$/i.exec(prev.text)?.[1];
   if(!name||!words(name).size||source[at.get(lines[i].start)].words.some(w=>w.checkText)||/^(?:true|false|real|fake|right|wrong|cool|okay|fine|over|funny|working|possible|safe|good|ready)$/i.test(name)||
      row.words.slice(1).some(w=>w.checkText)||
      row.speaker!=null&&lines[i].speaker!=null&&row.speaker!==lines[i].speaker)return;
   return {start:prev.start,end:prev.end,text:prev.text,speaker:prev.speaker,cut:Math.max(0,before[at.get(prev.start)],prev.start-.1)};
  }
  for(const a of [i-1,i-2]){
   if(a<0||!adjacent(lines,a,i))break;
   const cues=source.slice(at.get(lines[a].start),at.get(lines[i].start));
   if(new Set(cues.map(r=>r.speaker).filter(s=>s!=null)).size>1||
      cues.some((r,j)=>j&&r.start-cues[j-1].end>.45))break;
   if(cues.some(r=>r.words.map(w=>w.text).join(' ')!==r.text.trim()))break;
   const tokens=cues.flatMap(r=>r.words),first=cues[0];
   for(let j=0;j<first.words.length;j++){
    const onset=tokens[j].start,prior=j?tokens[j-1].end:before[at.get(first.start)];
    if(onset<prior||lines[i].start-onset>4||j&&onset-prior<.12&&!/[?!.]$/.test(tokens[j-1].text))continue;
    const phrase=tokens.slice(j);
    if(phrase.at(-1).end>lines[i].start||onset<first.start-.001)continue;
    if(phrase.length>18||phrase.some((w,k)=>w.checkText||k&&(w.start<phrase[k-1].end-.001||w.start-phrase[k-1].end>.55)))continue;
    const text=phrase.map(w=>w.text).join(' ');
    if(!comparisonPrompt.test(text))continue;
    return {start:onset,end:prev.end,text,speaker:first.speaker,cut:Math.max(0,prior,onset-.1)};
   }
  }
 }
 function answer(lines,last,groupEnd){
  const tail=lines[last],next=lines[last+1];
  if(!question.test(tail.text)||!next||next.start-tail.end>1.5||tail.chapterEnd||next.chapterStart)return;
  // A return question about the reaction may separate the two speakers.
  const bridge=metaprompt.test(next.text);
  const a=last+(bridge?2:1);
  if(!lines[a]||a>groupEnd||question.test(lines[a].text))return;
  const parts=[];
  let b=a;
  while(b<=groupEnd&&b-a<3&&lines[b].end-tail.end<=7){
   if(question.test(lines[b].text)||b>a&&lines[b].speaker!=null&&lines[b-1].speaker!=null&&lines[b].speaker!==lines[b-1].speaker)return;
   parts.push(lines[b].text);
   if(final.test(lines[b].text))break;
   b++;
  }
  if(b>groupEnd||b>=a+3||!parts.length||!final.test(parts.at(-1))||!adjacent(lines,last,b))return;
  const claim=parts.join(' ').match(predicate)?.[1];
  if(!claim)return;
  const pivot=head(claim),reply=lines[b+1];
  if(!pivot||!reply||b+1>groupEnd||reply.end-tail.end>9||!self.test(reply.text)||!final.test(reply.text))return;
  if(!adjacent(lines,b,b+1)||reply.speaker!=null&&lines[b].speaker===reply.speaker)return;
  const response=reply.text.replace(self,'').replace(/^[, ]+/,'')
   .replace(/^(?:man|bro|dude)[, ]+i(?:['’]m| (?:am|was|feel|felt))\s+/i,'');
  if(head(response)!==pivot)return;
  return {last:b+1,answer:a};
 }
 // A row omitted from the display may be just outside a recovered
 // boundary. Do not silently include it as padding or a laughter tail.
 function limits(row){
  const k=at.get(row.start);
  return {start:before[k],end:source[k+1]?.start??Infinity};
 }
 return {valid,origin,premise,answer,limits,confirmedChoice,acknowledgement,strategy};
}
module.exports={index};
