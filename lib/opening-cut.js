'use strict';
const {assess}=require('./opening-read');
const {timedWords}=require('./short-captions');
const {beforeWord}=require('./story-onset');

// Compare two starts on the same recorded exchange. Only a separate, fully
// aligned greeting may go. Do not remove context to improve a numeric score.
const greeting=/^(?:(?:hey|hi|hello|yo|okay|ok|alright|all right|hoi|hallo|oké)(?:[ ,]+(?:chat|everyone|guys|everybody|allemaal|mensen))?|(?:um|uh|eh|erm))[.!…]*$/i;
const clean=r=>r?.timing==='aligned'&&!r.chapterStart&&!r.chapterEnd&&!r.manual&&
 !r.sensitive&&!r.private&&!r.blocked&&!r.privacyReview&&!r.unresolved&&!r.laugh&&!r.music&&
 !r.silence&&!r.uncertain&&!r.checkText&&!r.translated&&!r.estimated&&!r.sparse&&
 !r.repetitionDetected&&!r.loopAdjusted&&!r.cutSound&&r.quality>=.65&&r.quality<=1&&
 r.words?.length&&r.words.every(w=>w&&!w.estimated&&!w.manual&&!w.breakBefore&&!w.checkText&&
  !w.sensitive&&!w.uncertain&&w.emphasis==null)&&timedWords(r);
function refine(candidate,captions,samples,origin){
 const current={candidate,captions};
 if(!candidate?.viewerEvidence||candidate.start!==origin||candidate.narrative||candidate.segments?.length||
    candidate.discovery||candidate.review4||candidate.reactionPass||candidate.monitorId||candidate.liveStart!=null||
    candidate.fastLive||candidate.visualLead||candidate.preserveScreen||candidate.keepOriginalEdit||
    candidate.vodContext||candidate.checkedSpeech||candidate.components?.laughter||candidate.components?.visualReveal||
    candidate.sensitive||candidate.privacyReview||candidate.protected||candidate.titleLocked||candidate.manual||
    candidate.locks&&Object.values(candidate.locks).some(Boolean)||candidate.sourceAudio||candidate.layers?.length||
    candidate.speed&&candidate.speed!==1||!Array.isArray(captions)||captions.length<3||!samples?.length||
    captions.some(r=>!r||r.manual||r.sensitive||r.private||r.privacyReview||r.blocked))return current;
 const [intro,next]=captions;
 if(!clean(intro)||!clean(next)||!greeting.test(intro.text.trim())||!/[.!…]$/.test(intro.text.trim())||
    intro.language!==next.language||!['en','nl'].includes(next.language)||intro.speaker!==next.speaker||
    intro.start<origin||intro.start>origin+.35||intro.end>next.start||next.start-intro.end>.6||
    intro.gapAfter||intro.words[0].start-origin>.5||next.words[0].start-origin>3||
    next.words[0].start-origin<.7||!(candidate.peak>=next.end&&candidate.peak<candidate.end)||
    captions.slice(2).some(r=>r.start<next.end-.001))return current;
 const edge=beforeWord(samples,origin,next.words[0].start);
 if(!(edge>=intro.end+.02&&edge>intro.words.at(-1).end+.02&&edge<next.words[0].start&&
      candidate.end-edge>=4))return current;
 const rows=[{...next,start:edge},...captions.slice(2)];
 const alternative={...candidate,start:edge,captions:rows};
 if(assess(alternative).level!=='direct')return current;
 const replace=value=>typeof value==='string'&&value.trim().toLowerCase()===intro.text.trim().toLowerCase()?next.text:value;
 const evidence=candidate.viewerEvidence;
 alternative.viewerEvidence={...evidence,context:replace(evidence.context),curiosity:replace(evidence.curiosity)};
 for(const field of ['hook','fastTitle'])if(field in candidate)alternative[field]=replace(candidate[field]);
 return {candidate:alternative,captions:rows};
}
module.exports={refine};
