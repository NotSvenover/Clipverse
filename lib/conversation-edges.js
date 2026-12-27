'use strict';

// Recover the specific utterance a comparison depends on and a reply that
// resolves the closing question. These checks only move source boundaries.
// They must not invent a speaker, edit any word or alter a saved cut.
const {timedWords}=require('./short-captions');
const dependent=/\b(?:what|who|which)(?:['’]s| (?:is|was|were|are|about)) (?:the )?other(?: (?:one|two|ones|option|choice|person))?\s*\?$/i;
const alternative=/\b(?:one|first|second|last|former|latter)(?:['’]s| (?:is|was|has|costs?|looks?|sounds?|seems?|goes|went))\s+([\w'’ -]{2,62})[.!]?$/i;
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
 function adjacent(lines,a,b){
  const k=at.get(lines[a]?.start);
  if(k===undefined||a<0||b>=lines.length||before[k]>source[k].start)return false;
  for(let j=a;j<=b;j++){
   const r=source[k+j-a],p=source[k+j-a-1];
   if(!match(lines[j],r)||!eligible(r))return false;
   if(j>a&&(p.chapterEnd||r.chapterStart||r.start<p.end-.001||r.start-p.end>1.5))return false;
  }
  return !(source[k+b-a+1]?.start<lines[b].end);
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
 return {valid,origin,answer,limits};
}
module.exports={index};
