'use strict';
const {timedWords}=require('./short-captions');
const {runs}=require('../public/cut-order');

const key=s=>s.toLowerCase().replace(/[^\p{L}0-9]/gu,'');
const pivot=/\b(?:new topic|moving on|next question|next round|by the way|unrelated|sponsor|promo code|volgende vraag|ander onderwerp)\b/i;
const reaction=/^(?:what|wait|really|seriously|oh no|oh my god|no way|are you serious|wat|wacht|serieus|echt waar|oh nee)$/;
const asked=/\?["'”’]*$/;
const end=/[.!?…]["'”’]*$/;
const detail=/\b(?:where|when|how much|how many|waar|wanneer|hoeveel)\b/;
const generic=/^(?:something|nothing|everyone|again|really|actually|saying|anything|right|never|always|because|there|here|where|which|about|doing|think|iedereen|alweer|gewoon|eigenlijk)$/;
const uncertain=/\b(?:maybe|not|never|think|probably|guess|no idea|dont know|dont remember|misschien|geen idee|niet|nooit)\b/;

// Use speech boundaries rather than ASR rows. A single answer can be
// split over multiple cues or share a cue with the following reaction.
function sentences(c){
 const result=[];
 let id=0,words=[],speaker;
 const reset=()=>{words=[];speaker=undefined;id++;};
 for(const part of runs(c.segments?.length?c.segments:[c])){
  reset();
  for(const cue of c.captions){
   if(cue.end<=part.start||cue.start>=part.end)continue;
   const list=timedWords(cue);
   if(!list||cue.manual||cue.blocked||cue.laugh||cue.music||cue.uncertain||cue.sensitive||
      cue.privacyReview||cue.translated||cue.quality<.5||cue.loopAdjusted||cue.repetitionDetected||
      cue.timing==='estimated'||pivot.test(cue.text)){reset();continue;}
   if(cue.chapterStart)reset();
   for(const w of list){
    if(w.start<part.start||w.end>part.end||w.manual||w.checkText||w.cutSound||w.estimated||w.uncertain){
     reset();continue;
    }
    const last=words.at(-1)??(result.at(-1)?.id===id?result.at(-1):undefined);
    if(last&&(w.start<last.end-.001||w.start-last.end>1.6)||
       speaker!=null&&cue.speaker!=null&&speaker!==cue.speaker)reset();
    speaker??=cue.speaker;
    words.push(w);
    if(!end.test(w.text))continue;
    const keys=words.map(t=>key(t.text));
    result.push({id,start:words[0].start,end:w.end,speaker,keys,text:keys.join(' '),
     question:asked.test(w.text),words});
    words=[];speaker=undefined;
   }
   if(cue.chapterEnd||cue.gapAfter)reset();
  }
 }
 return result;
}

// One grounded beat per clip. Let the original shot carry the pause and
// show the whole scene again at the consequence. Never guess who's speaking.
function emphasis(c){
 const lines=sentences(c),reveals=[],echoes=[];
 for(let i=1;i<lines.length-1;i++){
  const q=lines[i-1],a=lines[i],r=lines[i+1];
  if(!q.question||q.id!==r.id||!detail.test(q.text)||a.question||a.words.length>9||
     a.start-q.end>1.2||a.end-a.start>3||!reaction.test(r.text)||
     q.speaker!=null&&q.speaker===a.speaker||a.speaker!=null&&a.speaker===r.speaker)continue;
  const term=a.keys.at(-1);
  if(!term||term.length<4||generic.test(term)||uncertain.test(a.text)||q.keys.includes(term))continue;
  const last=a.words.at(-1);
  if(last.end-last.start>=.72&&last.end-last.start<=1.7)
   reveals.push({start:last.start,end:last.end,from:q.start,through:r.end});
  // The host may repeat a surprising answer much later. Require the
  // same new detail in both the question and its actual explanation.
  for(let j=i+2;j<lines.length-1;j++){
   const echo=lines[j],explain=lines[j+1];
   if(explain.id!==q.id||echo.start-a.end>18)break;
   if(!echo.question||echo.keys.at(-1)!==term||echo.words.length>8||echo.words.length<2||
      echo.start-a.end<2||echo.end-echo.start<.8||echo.end-echo.start>2.6||
      explain.question||explain.start-echo.end>.45||explain.words.length<4||
      !explain.keys.includes(term)||explain.text===echo.text)continue;
   echoes.push({start:echo.start,end:echo.end,from:q.start,through:explain.end});
  }
 }
 const choices=echoes.length?echoes:reveals;
 if(choices.length===1)return choices[0];
}
module.exports={emphasis};
