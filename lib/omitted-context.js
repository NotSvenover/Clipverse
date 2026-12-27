'use strict';
const {timedWords}=require('./short-captions');
const {privacyRisks}=require('./privacy-cues');

// A jump in source time is routine. Only point out a possible missing
// explanation when timed speech links a situation to a first-person response.
// The omitted transcript and its coordinates never leave this function.
const boundary=/\b(?:sponsor(?:ed)?|thanks for watching|new (?:topic|round|game)|moving on|next (?:round|question|player)|by the way|volgende (?:ronde|vraag)|ander onderwerp)\b/i;
const situation=/\b(?:a|the|this|that|my|his|her|our|their|de|het|mijn|zijn|haar|die|dat)\s+[\p{L}]{3,}\b/iu;
const consequence=/\b(?:(?:i|we)\s+(?:did(?:n['’]t)?|don['’]t|do not|couldn['’]t|had to|can['’]t|refused|decided|stopped|started|left|chose)|(?:that['’]s why|so then|so)\s+(?:i|we)|(?:ik|wij|we)\s+(?:kon(?:den)?|moest(?:en)?|beslo(?:ot|ten)|weigerde|deden|deed)|(?:dus|daarom)\s+(?:heb|ben|ga|gaan|zijn|ging|hebben|kon|moest)\s+(?:ik|wij|we))\b/i;
const reason=/\b(?:because|the reason (?:was|is)|turns out|turned out|found out|realized|realised|without (?:telling|asking)|omdat|de reden (?:was|is)|kwam erachter|bleek dat|zonder (?:het|te))\b/i;
const actor=/\b(?:his|her|their|our|my|the|a|hun|zijn|haar|mijn|de|een)\s+(?:[\p{L}]+ ){0,2}[\p{L}]{3,}\b/iu;
const action=/\b(?:brought|told|drove|gave|sent|took|found|taught|showed|invited|asked|offered|followed|liet|gaf|bracht|zei|vroeg|stuurde|vertelde|reed|vond)\b/i;
const recipient=/\b(?:him|her|me|us|them|my|our|his|their|mij|ons|haar|hem|hun|mijn|onze|zijn)\b/i;
function explains(text){
 if(text.split(/\s+/).length<7)return false;
 if(reason.test(text))return true;
 const i=text.search(action);
 return i>0&&actor.test(text.slice(0,i))&&recipient.test(text.slice(i));
}
function reliable(row){
 return !row.manual&&!row.sensitive&&!row.privacyReview&&!row.blocked&&!row.uncertainSpeech&&
  !row.sparse&&!row.loopAdjusted&&!row.repetitionDetected&&!row.laugh&&
  ['en','nl'].includes(row.language)&&row.quality>=.75&&row.quality<=1&&
  (row.timing==='duration'||row.timing==='aligned')&&typeof row.text==='string'&&
  Array.isArray(row.words)&&row.words.every(w=>w&&typeof w.text==='string'&&!w.manual&&
   !w.estimated&&!w.sensitive&&!w.blocked&&!w.privacyReview)&&timedWords(row);
}
function missingContext(segments,transcript,speed,duration){
 const events=[];
 if(segments.length<2||!Array.isArray(transcript)||!transcript.length||!(speed>0))return events;
 let elapsed=0;
 for(let j=1;j<segments.length;j++){
  const left=segments[j-1],right=segments[j];
  elapsed+=left.end-left.start;
  const cut=elapsed/speed;
  const gap=right.start-left.end;
  if(gap<3||gap>45||cut>=duration||right.end-right.start<1)continue;
  const start=Math.max(left.start,left.end-4),end=Math.min(right.end,right.start+4);
  const local=transcript.filter(r=>r&&r.end>start&&r.start<end);
  if(!local.length||local.some((r,i)=>!reliable(r)||i&&(
    r.start<local[i-1].end-.001||r.start-local[i-1].end>3.5||r.chapterStart||local[i-1].chapterEnd||
    r.language!==local[i-1].language)))continue;
  const risks=privacyRisks(local);
  if(risks.some(r=>r.kind!=='flagged'||r.start<left.end||r.end>right.start))continue;
  const words=local.flatMap(r=>r.words);
  const inside=(a,b)=>words.filter(w=>w.start>=a-.025&&w.end<=b+.025);
  const context=inside(start,left.end),response=inside(right.start,end);
  const text=items=>items.map(w=>w.text).join(' ');
  const visible=text([...context,...response]);
  if(boundary.test(risks.length?visible:text(words))||!situation.test(text(context))||!consequence.test(text(response))||
     !context.length||!response.length||left.end-context.at(-1).end>1||response[0].start-right.start>1)continue;
  // For a protected omission, base the question only on the two kept
  // utterances and the duration of uninterrupted missing speech. Do not
  // analyze the withheld wording for a reason, or suggest reinstating it.
  const gapWords=inside(left.end,right.start);
  const used=w=>segments.some(s=>s.start<w.end-.025&&s.end>w.start+.025);
  if(risks.length){
   let span=0;
   for(const w of gapWords){
    span=used(w)?0:span+w.end-w.start;
    if(span>=6){events.push(cut);break;}
   }
   continue;
  }
  // Split on anything already heard elsewhere, including cold opens and
  // flashbacks. Never turn two broken fragments into a new sentence.
  let piece=[];
  for(const w of gapWords){
   if(used(w)){
    if(explains(text(piece)))break;
    piece=[];
   }else piece.push(w);
  }
  if(explains(text(piece)))events.push(cut);
 }
 return events;
}
module.exports={missingContext};
