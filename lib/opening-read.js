'use strict';
const {runs,durationOf}=require('../public/cut-order');
const {timedWords}=require('./short-captions');
const {privacyRisks}=require('./privacy-cues');

// Speech evidence only. A silent or unrecognised opening can work on screen.
const observations={
 question:['direct','Je hoort meteen een vraag over een concreet onderwerp.'],
 prompt:['direct','Je hoort meteen wat de opdracht is.'],
 stakes:['direct','Je hoort meteen wat er op het spel staat.'],
 context:['unclear','Uit de eerste woorden alleen blijkt nog niet waar het over gaat.'],
 greeting:['unclear','Je hoort eerst een begroeting.']
};
function describe(value){
 if(typeof value?.reason!=='string'||!Object.hasOwn(observations,value.reason))return '';
 const [level,message]=observations[value.reason];
 return value.level===level?message:'';
}
const span=r=>Number.isFinite(r?.start)&&r.start>=0&&Number.isFinite(r.end)&&r.end>r.start;
const unreliable=r=>r.sensitive||r.private||r.privacyReview||r.blocked||r.unresolved||r.uncertainSpeech||r.uncertain||
 r.estimated||r.translated||r.loopAdjusted||r.repetitionDetected||r.cutSound||r.checkText||r.sparse||
 r.timing!=null&&!['aligned','duration','source'].includes(r.timing)||
 r.quality!==undefined&&(!Number.isFinite(r.quality)||r.quality<.65||r.quality>1);

// Source speech is concatenated in edit order, sped up, then shifted in
// output seconds. Keep cuts distinct so they cannot manufacture a question.
function opening(c){
 const parts=c.segments??[c],audio=c.sourceAudio,speed=c.speed??1,offset=audio?.offset??0;
 if(unreliable(c)||c.audio===false||c.media?.audio===false||audio?.mute||audio?.volume===0||
    !Number.isFinite(speed)||speed<.5||speed>2||!Number.isFinite(offset)||
    !Array.isArray(parts)||!parts.length||!Array.isArray(c.captions))return;
 for(const p of parts)if(!span(p))return;
 for(const row of c.captions)if(!span(row))return;
 const limit=Math.min(3,durationOf(c)/speed),played=[],epsilon=1e-8;
 let at=offset;
 for(const part of runs(parts)){
  if(at>=limit)break;
  const start=part.start+Math.max(0,-at)*speed,end=Math.min(part.end,part.start+(limit-at)*speed);
  at+=(part.end-part.start)/speed;
  if(end<=start+epsilon)continue;
  const cues=c.captions.filter(r=>r.start<end-epsilon&&r.end>start+epsilon).sort((a,b)=>a.start-b.start);
  for(const r of cues){
   if(unreliable(r)||r.manual||r.laugh||r.music||r.silence||r.language&&!['en','nl'].includes(r.language)||
      typeof r.text!=='string'||!Array.isArray(r.words))return;
   for(const w of r.words)if(typeof w?.text!=='string'||!/^\s*\S+\s*$/u.test(w.text))return;
   if(!timedWords(r))return;
   for(const w of r.words){
    if(w.end<=start+epsilon||w.start>=end-epsilon)continue;
    if(w.start<start-epsilon||unreliable(w)||w.manual)return;
    // Never use a word whose ending would be heard after the third second.
    if(w.end>end+epsilon){
     if(at<limit-epsilon)return;
     break;
    }
    const prev=played.at(-1),same=prev?.part===part;
    if(same&&w.start<prev.end-.001)return;
    const boundary=!same||w.start-prev.end>speed||prev.row!==r&&
     (r.chapterStart||prev.row.chapterEnd||prev.row.gapAfter||r.speaker!=null&&prev.row.speaker!=null&&r.speaker!==prev.row.speaker);
    played.push({text:w.text,start:w.start,end:w.end,part,row:r,boundary});
   }
  }
 }
 // A splice can put two parts of a disclosure next to each other even
 // when their source timestamps are far apart.
 if(!played.length||privacyRisks([{text:played.map(w=>w.text).join(' ')}]).length)return;
 const words=[];
 for(const w of played){
  if(words.length&&w.boundary)break;
  words.push(w.text);
  if(/[.!?…]["'”’)]*$/u.test(w.text))break;
 }
 return words.join(' ');
}

const question=/^(?:what|whats|which|who|whos|why|when|where|wheres|how|did|do|does|can|could|would|is|are|wie|wat|welk|welke|waarom|wanneer|waar|hoe|hoeveel|heb|heeft|hebben|kan|kun|wil|zou)\b/;
const prompt=/^(?:guess|pick|choose|name|find|show me|raad|kies|noem|zoek|laat me zien)\b/;
const stakes=/^(?:if (?:i|we|you) (?:win|lose|miss)|i (?:bet|dare) you|als (?:ik|je|jij|we) .+ (?:win|wint|winnen|verlies|verliest|verliezen))\b/;
const topic=/^(?:a|an|the|my|your|our|his|her|their|this|that|which|what|many|een|de|het|mijn|jouw|onze|haar|hun|deze|dit|dat|welk|welke|hoeveel)$/;
const vague=new Set(('i me we you he him she it us they them its thats these those here there someone something anything one thing things stuff '+
 'am is are was were do did does doing been have had has would could should can will just going happen happens happened happening work works mean know say said with about from to '+
 'and but then because now really like again even right exactly yeah yes no okay so well uh um wait bro man guys guy chat up hell heck fuck '+
 'ik me mij jij je jou wij we hij hem zij ze die daar hier iets iemand er ben zijn was waren doe doet deed gedaan doen heb heeft hebben '+
 'kan kun zou bedoel bedoelt weet zeg zei met van over aan en maar toch nou nu ja nee dus echt dan ook weer wel niet even').split(' '));
function classify(raw){
 const words=raw.toLowerCase().replace(/['’]/g,'').match(/[\p{L}\d]+/gu)||[];
 const text=words.join(' ');
 if(/^(?:hey|hello|hi|yo|hallo|hoi)\b|^(?:whats up|how are you|hoe gaat het)(?: guys| bro| man)?$/.test(text))return 'greeting';
 if(words.length<2)return;
 const concrete=words.some((w,i)=>i>0&&topic.test(words[i-1])&&w.length>=3&&!topic.test(w)&&!vague.has(w));
 if(concrete){
  if(question.test(text))return 'question';
  if(prompt.test(text))return 'prompt';
  if(stakes.test(text))return 'stakes';
 }
 if(words.every(w=>vague.has(w)||topic.test(w)||question.test(w)))return 'context';
}
function assess(clip){
 const raw=clip&&opening(clip),reason=raw&&classify(raw);
 return reason?{level:observations[reason][0],reason}:{level:'unknown',reason:'insufficient'};
}
// Check the finished playing order. A review hint describes speech alone,
// never a verdict on footage, a distribution prediction or a title to burn in.
function hint(clip){
 if(!clip?.autoGenerated||clip.revision!==1||clip.monitorId||clip.hookEnabled!==false&&clip.hook||
    clip.layers?.some?.(l=>l?.text&&l.at<=1&&!l.hidden))return '';
 const result=assess(clip);
 return result.level==='unclear'?describe(result):'';
}
// Internal test for edits that depend on a particular spoken setup. Do
// not expose the transcript or treat text from a later cut as an opener.
function opensWith(clip,expected){
 const line=opening(clip);
 if(!line)return false;
 const words=line.toLowerCase().replace(/['’]/g,'').replace(/[^a-z0-9]+/g,' ').trim();
 return typeof expected==='string'?words===expected:expected.test(words);
}
module.exports={assess,describe,hint,opensWith};
