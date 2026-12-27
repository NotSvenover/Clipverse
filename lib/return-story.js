'use strict';
// A single narrator can carry both sides of the action. Look for an
// apparent resolution, the same problem returning, and a consequence.
// No name, channel, amplitude, chat count or platform metric is required.
const {timedWords}=require('./short-captions');
const {privacyRisk,privacyRisks}=require('./privacy-cues');
const stop=/\b(?:ad break|sponsor(?:ed)?|subscribe|promo code|commercial break|thanks? for watching|next (?:round|question|game|story|player|video)|new round|home address|phone number|password|credit card|doxx?\w*|made (?:it|that) up|just kidding|hypothetical|imagine if|not true|unconfirmed|allegedly)\b/i;
const duration=/\b(?:an?|one|two|three|four|five|ten|fifteen|twenty|thirty|forty|fifty|half an?|several|a few|\d+)\s+(?:more\s+)?(?:seconds?|mins?|minutes?|hours?|days?|weeks?|months?|years?)\b/i;
const apparent=/\b(?:(?:finally|eventually|at last)\b.{0,48}\b(?:leaves?|left|go(?:es)? away|went away|gone|stops?|stopped|done|fixed|solved|over|ends?|ended|finished|safe|clear)|(?:thought|figured|assumed|convinced)\b.{0,48}\b(?:gone|over|done|fixed|finished|solved|ended|left|safe|stopped))\b/i;
const back=/\b(?:came|comes?|coming|go(?:es)?|went|walks?|walked|drove|shows?|showed|runs?|ran|turns?|turned|pops?|popped|gets?|got|is|was|were|are|they.re|he.s|she.s|it.s)\s+(?:right |straight |running |walking |up )?back\b|\b(?:returns?|returned|reappear(?:s|ed)?|happens? again|happened again)\b/i;
const same=/\b(?:the |that )?same ([a-z]{3,})\b/i;
const offsetCue=/\b(?:all of a sudden|suddenly|right (?:when|as)|just (?:as|when)|out of nowhere|next thing|a (?:little|bit) later|until|then (?:we|i|he|she|they)|again)\b/i;
const denied=/\b(?:never|won.t|wouldn.t|wasn.t|weren.t|isn.t|didn.t|don.t|doesn.t|ain.t|not|if|unless|wish|hoping|maybe)\b/i;
const action=/\b(?:so|then|ended up|eventually|decided|that.s (?:why|when)|had to|made (?:us|me|him|her|them)|forced (?:us|me|him|her|them))\b/i;
const because=/^(?:cause|cuz|cos|because|so that|which (?:made|meant)|and (?:then|now|that's)|for (?:the|another))\b/i;
const sentence=/[.!?]["'’)]*$/;
const unfinished=/\b(?:and|so|but|or|the|my|a|an|if|when|that|to|of|then|because|is|was|were|like)[., ]*$/i;
const speaker=/\b(?:i|i.m|we|my|our|us|me)\b/i;
const setup=/\b(?:want(?:s|ed)? to|tr(?:y|ied|ying) to|ask(?:s|ed)? (?:if|to|for|me|us)|show(?:s|ed)? up|came (?:over|to)|turned up|got (?:a|an|the)|had (?:a|an|the)|we were|i was|i look(?:ed)?|we look(?:ed)?|went to|started)\b/i;
const textOf=rows=>rows.map(r=>r.text).join(' ');
const terms=t=>new Set(t.toLowerCase().match(/[a-z]{3,}/g)||[]);
function connected(a,b){
 return !a.chapterEnd&&!b.chapterStart&&b.start>=a.end-.055&&b.start-a.end<=4;
}
function usable(l,total,live){
 if(!l||typeof l.text!=='string'||!l.text.trim()||l.text.length>380||l.manual||l.sensitive||l.blocked||l.privacyReview||
    l.loopAdjusted||l.repetitionDetected||l.language==='nl'||l.laugh||stop.test(l.text)||
    !Number.isFinite(l.start)||!Number.isFinite(l.end)||l.start<0||l.end>total||l.end<=l.start||l.end-l.start>13||
    (l.quality!=null&&(!Number.isFinite(l.quality)||l.quality<.72||l.quality>1)))return false;
 if(l.words!=null&&(!Array.isArray(l.words)||l.words.some(w=>typeof w?.text!=='string'||w.manual||w.sensitive||w.blocked||w.privacyReview)))return false;
 if(live)return true; // An estimated phrase can only trigger private listening.
 return ['duration','aligned'].includes(l.timing)&&Number.isFinite(l.quality)&&!!timedWords(l);
}
function prepare(rows,total,live,blocked){
 return rows.map(l=>usable(l,total,live)&&!blocked(l)?{...l,text:l.text.trim()}:null);
}
function locate(lines,i,live){
 const relief=lines[i];
 if(!relief||!apparent.test(relief.text)||denied.test(relief.text))return;
 let a=i,b=i;
 while(a>0&&i-a<46&&lines[a-1]&&connected(lines[a-1],lines[a])&&relief.start-lines[a-1].start<=73)a--;
 while(b+1<lines.length&&b-i<30&&lines[b+1]&&connected(lines[b],lines[b+1])&&lines[b+1].end-relief.end<=55)b++;
 const lead=lines.slice(a,i),before=textOf(lead),actors=terms(before);
 if(!speaker.test(before)||actors.size<(live?8:16)||lead.length<2)return;
 let turn=-1;
 for(let j=i+1;j<=b&&lines[j].start-relief.end<=31;j++){
  const t=lines[j].text,subject=same.exec(t)?.[1]?.toLowerCase();
  if(denied.test(t)||/\?$/.test(t))continue;
  const repeated=subject&&!/^(?:time|thing|way|day|one|place|amount|story|game|round|team|people)$/.test(subject)&&actors.has(subject);
  if(!repeated&&!back.test(t))continue;
  const now=textOf(lines.slice(i+1,j+1));
  if(!offsetCue.test(now)&&!duration.test(now))continue;
  // A return of the speaker alone is not the return of a problem.
  if(!repeated&&/\b(?:I|we) (?:came|come|got|went) back\b/i.test(t))continue;
  if(!repeated&&!/\b(?:he|they|she|it|him|her|them|they.re|it.s|he.s|she.s)\b/i.test(t)&&
     ![...terms(t)].some(w=>w.length>=5&&actors.has(w)))continue;
  turn=j;break;
 }
 if(turn<0)return;
 const through=textOf(lines.slice(a,turn+1));
 const consequence=lines.slice(turn+1,b+1);
 if(!duration.test(through)||!speaker.test(textOf(lines.slice(i+1,b+1))))return;
 let response=consequence.findIndex(l=>action.test(l.text)&&!denied.test(l.text)&&l.text.split(/\s+/).length>=4);
 if(response<0)return;
 response+=turn+1;
 if(lines[response].start-lines[turn].end>17)return;
 let last=response;
 if(last<b&&because.test(lines[last+1].text))last++;
 while(last<b&&last-response<3&&(!sentence.test(lines[last].text)||unfinished.test(lines[last].text)))last++;
 if(unfinished.test(lines[last].text)||!sentence.test(lines[last].text)||lines[last].end-lines[response].start>16)return;
 const resolved=textOf(lines.slice(turn+1,last+1));
 if(terms(resolved).size<6||!/\b(?:so|then|had to|ended up|decided|forced)\b/i.test(resolved))return;
 // Do not turn a repeated noun and a denied return into an event.
 if(!lines.slice(turn,last+1).some(l=>!denied.test(l.text)&&!/[?]$/.test(l.text)&&
    (back.test(l.text)||/\bagain\b/i.test(l.text))))return;
 if(!duration.test(before)&&!duration.test(resolved))return;
 let first=lead.findIndex((l,k)=>setup.test(l.text)&&speaker.test(textOf(lead.slice(k,k+3)))&&
   (k===0||sentence.test(lead[k-1].text))&&!/^(?:and|but|because|which|until)\b/i.test(l.text));
 if(first<0&&!live)return;
 first=first<0?a:a+first;
 if(lines[first].start>=relief.start-1||lines[last].end-lines[first].start>119)return;
 return {first,i,turn,response,last};
}
function scan(rows,total,{offset=0,live=false,openEnd=false,blocked=()=>false}={}){
 if(!Array.isArray(rows)||!Number.isFinite(total)||total<=0||!Number.isFinite(offset)||offset<0)return [];
 const lines=prepare(rows,total,live,blocked);
 let risks;
 const found=[];
 for(let i=0;i<lines.length;i++){
  const item=locate(lines,i,live);
  if(!item)continue;
  const {first,turn,response,last}=item;
  const opening=lines[first],close=lines[last],peak=lines[turn].start;
  const previous=rows[first-1],next=rows[last+1];
  if((openEnd&&close.end>total-.4)||previous&&(!Number.isFinite(previous.end)||previous.end>opening.start+.001)||
     next&&(!Number.isFinite(next.start)||next.start<close.end-.001)||found.some(p=>peak<=p.end))continue;
  const start=Math.max(0,previous?.end||0,opening.start-.11),end=Math.min(total,next?.start??total,close.end+.19);
  if(start>=peak||peak>=end||end-start<9)continue;
  const beats=[],gaps=[];
  const point=(role,l)=>beats.push({role,start:l.start+offset,end:l.end+offset});
  point('setup',opening);point('turn',lines[turn]);point('response',lines[response]);
  if(last>response)point('closing',close);
  for(let k=first;k<last;k++){
   const a=lines[k].end,b=lines[k+1].start;
   if(b-a>=1.2)gaps.push({start:a+offset,end:b+offset,kind:'unknown'});
  }
  const share='Het leek voorbij, maar het gebeurde weer';
  const warning='Controleer het begin, de terugkeer en de afloop. Luister ook naar wat er in de stiltes gebeurt.';
  // A masked result must never echo raw dialogue in a card or decision log.
  const privacy=privacyRisk(rows,{start,end},risks??=privacyRisks(rows));
  const evidence=privacy?'Terugkeer controleren':lines[turn].text;
  found.push({start,end,peak,storyArc:true,score:89,kind:share,shareReason:share,checkBeforeUse:true,
   turnEvidence:evidence,replyEvidence:privacy?'Afloop controleren':lines[response].text,
   viewerEvidence:{context:privacy?'Verhaal controleren':opening.text,curiosity:share,payoff:evidence,story:true,share},
   narrative:{beats,gaps,leadLimit:0,sequence:'reported-return',warnings:[warning],chat:false,laughter:false,audienceTimes:[]},
   components:{responseSignal:true,laughter:false},explanation:warning});
 }
 return found;
}
module.exports={scan};
