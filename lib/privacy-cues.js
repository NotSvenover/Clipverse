'use strict';

// Local review signals only. Never copy a matched word, number or quote into
// a reason, finding or diagnostic. Keep the original media and editor cues.
const messages={
 flagged:'Controleer dit fragment op privégegevens in beeld, geluid en ondertitels.',
 code:'Mogelijke bestel- of toegangscode. Controleer beeld, geluid en ondertitels handmatig. Verwijder privégegevens vóór gebruik.',
 disclosure:'Mogelijk zijn inloggegevens gedeeld. Controleer beeld, geluid en ondertitels handmatig. Verwijder privégegevens vóór gebruik.'
};
const single=/^(?:zero|oh|one|two|three|four|five|six|seven|eight|nine|nul|een|twee|drie|vier|vijf|zes|zeven|acht|negen)$/;
const teens=/^(?:ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|tien|elf|twaalf|dertien|veertien|vijftien|zestien|zeventien|achttien|negentien)$/;
const tens=/^(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|twintig|dertig|veertig|vijftig|zestig|zeventig|tachtig|negentig)$/;
const pair=/^(?:een|twee|drie|vier|vijf|zes|zeven|acht|negen)en(?:twintig|dertig|veertig|vijftig|zestig|zeventig|tachtig|negentig)$/;
const repeat=/^(?:double|triple|dubbel|driedubbel)$/;
const unit=/^(?:dollars?|euros?|pounds?|bucks?|cents?|points?|goals?|scores?|tokens?|bits?|subs?|donations?|donated|gifted|likes?|viewers?|percent|procent|off|korting|punten|abonnees|kijkers|[$€£%])$/;
const label=/^(?:code|pin|passcode|otp|pincode|toegangscode|verificatiecode|bevestigingscode|inlogcode|bezorgcode|bestelcode|bestelnummer|afhaalcode|ophaalcode|deurcode)$/;
const commercial=/\b(?:promo|promotional|discount|coupon|voucher|creator|referral|affiliate|sponsor|zip|area|dress|source|cheat|game|lobby|post|kortings|actie|use(?: (?:my|our|the))?)$/;
const credential=/\b(?:access|auth|oauth|login|refresh|session|api|security|private|secret|stream|toegangs)$/;
const leak=/^(?:leak(?:ed|ing|s)?|gelekt|lekken)$/;
const disclosure=/^(?:expos(?:e|ed|ing)|reveal(?:ed|ing)?|show(?:ed|ing|n)?|visible|getoond|zichtbaar)$/;
const privateLabel=/^(?:login|access|verification|security|delivery|door|gate|pickup|order|atm|card|bank|debit)$/;
const link=/^(?:is|was|the|my|your|it|s|its|that|number|for|uh|um|yeah|okay|ok|yes|here|right|de|het|mijn|je|ja|eh|nummer|delivery|driver|order|bezorger)$/;

// Count digits without assembling the value. ASR may split a pair of spoken
// numbers across captions, spell a digit out or leave a number as one chunk.
function digits(words,start){
 let count=0,i=start;
 for(;i<words.length&&i<start+16;i++){
  const word=words[i];
  if(/^\d+$/.test(word))count+=word.length;
  else if(single.test(word))count++;
  else if(teens.test(word)||tens.test(word)||pair.test(word)){
   count+=2;
   if(tens.test(word)&&single.test(words[i+1]))i++;
  }else if(repeat.test(word)&&(single.test(words[i+1])||/^\d$/.test(words[i+1]))){
   count+=/^(?:triple|driedubbel)$/.test(word)?3:2;
   i++;
  }else if(!count||!/^(?:uh|um|eh|dash|streepje)$/.test(word))break;
 }
 if(count>=4&&!unit.test(words[i])&&!unit.test(words[start-1]))return i;
}

// Restrict the highlighted range to the disclosure and its subject. The
// search window is not evidence that neighbouring dialogue is sensitive.
function exposure(words,i,subject,plainToken){
 const left=Math.max(0,i-9),right=Math.min(words.length,i+10);
 let best;
 for(let j=left;j<right;j++){
  const phrase=words[j]==='on'&&/^(?:screen|stream)$/.test(words[j+1])||words[j]==='in'&&words[j+1]==='beeld';
  if(!leak.test(words[j])&&(plainToken||!phrase&&!disclosure.test(words[j])))continue;
  if(!best||Math.abs(i-j)<best.distance)best={distance:Math.abs(i-j),start:Math.min(j,subject),end:Math.max(i,j+Number(phrase))};
 }
 return best;
}

function inspect(words,rows,add){
 for(let i=0;i<words.length;i++){
  const word=words[i],prev=words[i-1];
  // A third party tracking a private home can be described across cues
  // without speaking the actual address. Avoid flagging ordinary home talk,
  // shopping for a home online or the name of a game location on their own.
  if(/^(?:house|apartment|home|address|huis|woning|adres)$/.test(word)){
   const a=Math.max(0,i-10),b=Math.min(words.length,i+10);
   const phrase=words.slice(a,b).join(' ');
   const possessive=words.slice(Math.max(a,i-4),i).join(' ');
   if(/\b(?:my|our|his|her|their|mijn|ons|onze|haar|zijn|hun)\b/.test(possessive)&&
      /\b(?:they|he|she|fans?|someone|friends?|strangers?|vriend(?:in)?|hij|ze|zij|iemand)\b/.test(phrase)&&
      /\b(?:found|tracked|located|leaked|posted|shared|exposed|gevonden|gedeeld|gelekt)\b/.test(phrase)&&
      /\b(?:online|internet|address|adres|posted|leaked|shared|exposed|gelekt|gedeeld|tracked)\b/.test(phrase)){
    add('flagged',rows[i],rows[i]);
   }
  }
  const order=word==='number'&&prev==='order';
  const lastFour=word==='digits'&&/^(?:4|four)$/.test(prev)&&words[i-2]==='last';
  const code=label.test(word)||order||lastFour;
  const account=/^(?:password|wachtwoord|passkey|toegangstoken|accesstoken|token|key|sleutel)$/.test(word);
  if(!code&&!account)continue;
  const before=words.slice(Math.max(0,i-4),i).join(' ');
  const personal=/\b(?:my|your|his|her|mijn|jouw|zijn|haar)$/.test(before);
  const plainToken=word==='token'&&personal;
  if(account&&/^(?:token|key|sleutel)$/.test(word)&&!credential.test(before)&&!plainToken)continue;
  if(code&&word==='code'&&commercial.test(before))continue;
  const subject=lastFour?i-2:order||privateLabel.test(prev)||credential.test(before)?i-1:i;
  const unambiguous=account||word!=='code'&&word!=='pin'||privateLabel.test(prev)||word==='pin'&&personal;
  const shared=unambiguous&&exposure(words,i,subject,plainToken);
  const dictated=account&&!plainToken&&/\b(?:my|your|mijn|jouw)\b/.test(before)&&words[i+1]==='is'&&words[i+2]&&
   !/^(?:not|niet|safe|veilig|wrong|invalid|expired|verlopen|missing|hidden|secret|private|protected)$/.test(words[i+2]);
  if(shared)add('disclosure',rows[shared.start],rows[shared.end]);
  else if(dictated)add('disclosure',rows[subject],rows[Math.min(words.length-1,i+9)]);
  if(!code)continue;
  let start=i+1;
  while(start<=i+6&&(link.test(words[start])||lastFour&&/^(?:of|phone|card)$/.test(words[start])))start++;
  const end=digits(words,start);
  if(end){
   add('code',rows[subject],rows[end-1]);
   continue;
  }
  // A read-back can precede its label ("… is my PIN").
  let last=subject;
  while(last>subject-4&&link.test(words[last-1]))last--;
  if(!words.slice(last,i).some(w=>w==='is'||w==='was'))continue;
  for(let j=Math.max(0,last-12);j<last;j++){
   if(digits(words,j)===last){add('code',rows[j],rows[i]);break;}
  }
 }
}

function privacyRisks(cues){
 const risks=[],seen=new Set();
 if(!Array.isArray(cues))return risks;
 function add(kind,first,last){
  const start=Number.isFinite(first?.start)?first.start:null;
  const end=Number.isFinite(last?.end)?last.end:null;
  const id=[kind,start,end].join('/');
  if(seen.has(id))return;
  seen.add(id);
  risks.push({kind,message:messages[kind],start,end});
 }
 // A word can be drawn together with the rest of a line, even outside
 // its spoken interval. Withhold the entire flagged line from previews.
 for(const cue of cues){
  if(!cue)continue;
  const flagged=c=>c?.sensitive||c?.privacyReview;
  if(!flagged(cue)&&!(Array.isArray(cue.words)&&cue.words.some(flagged)))continue;
  const valid=Number.isFinite(cue.start)&&Number.isFinite(cue.end)&&cue.end>cue.start;
  const item=valid?cue:null;
  add(cue.privacyReview?.kind==='code'?'code':'flagged',item,item);
 }
 // A caption edit can leave the aligned speech intact. Scan the two readings
 // independently, never concatenate them to manufacture a longer number.
 function scan(aligned){
  let words=[],rows=[],previous,different=false;
  for(const cue of cues){
   if(!cue)continue;
   if(Number.isFinite(previous?.end)&&Number.isFinite(cue.start)&&cue.start-previous.end>3){
    inspect(words,rows,add);
    words=[];rows=[];
   }
   const speech=Array.isArray(cue.words)?cue.words.map(w=>w?.text).join(' ').trim():'';
   if(speech&&cue.text&&speech!==cue.text)different=true;
   const text=aligned&&speech||cue.text||speech;
   const tokens=String(text).normalize('NFKD').toLowerCase().replace(/\p{M}/gu,'').match(/[\p{L}]+|\d+|[$€£%]/gu)||[];
   for(const token of tokens){words.push(token);rows.push(cue);}
   previous=cue;
  }
  inspect(words,rows,add);
  return different;
 }
 if(scan(false))scan(true);
 return risks;
}
// Find the complete statement first. Its label or final digits can be just
// outside the proposed cut. Touching-but-disjoint statements stay separate.
function privacyRisk(cues,range,risks=privacyRisks(cues)){
 const ranges=range?.segments?.length?range.segments:[range];
 return risks.find(r=>r.start===null||r.end===null||ranges.some(p=>
  !Number.isFinite(p?.start)||!Number.isFinite(p?.end)||r.start<p.end&&r.end>p.start))||null;
}
// A legacy record can carry fields from a different version. Only pass
// through the category and times, rebuilding the message from local text.
function savedRisk(value){
 if(!value)return null;
 const kind=['code','flagged'].includes(value.kind)?value.kind:'disclosure';
 const timed=Number.isFinite(value.start)&&Number.isFinite(value.end)&&value.end>value.start;
 return {kind,message:messages[kind],start:timed?value.start:null,end:timed?value.end:null};
}
function protectQuote(hint,cues,source){
 const marker=entry=>savedRisk(entry?.privacyReview)||(entry?.sensitive?savedRisk({kind:'flagged'}):null);
 const risk=privacyRisk(cues,hint)||marker(hint)||marker(source)||privacyRisk([{text:hint.quote}]);
 if(!risk)return hint;
 return {...hint,quote:'',quoteStatus:'check',sensitive:true,privacyReview:risk,reason:risk.message};
}
function markPrivacy(clip,cues,sourceRisks){
 const risk=privacyRisk(cues,clip,sourceRisks)||(cues!==clip.captions&&privacyRisk(clip.captions,clip))||
  savedRisk(clip.privacyReview)||privacyRisk([{text:clip.title},{text:clip.hook}]);
 if(!risk)return null;
 Object.assign(clip,{sensitive:true,checkBeforeUse:true,privacyReview:risk,
  warnings:[...new Set([...(clip.warnings||[]),risk.message])]});
 if(clip.autoGenerated){
  Object.assign(clip,{title:'Privacy controleren',hook:'',hookAccent:'',hookEnabled:false,explanation:risk.message});
  delete clip.titleDecision;
 }
 return risk;
}
module.exports={privacyRisk,privacyRisks,savedRisk,protectQuote,markPrivacy};
