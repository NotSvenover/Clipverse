'use strict';
const {timedWords}=require('./short-captions');
const {protectQuote,privacyRisk}=require('./privacy-cues');
const {boundaries,terms}=require('./discourse');
const {bounds,validated,durationOf}=require('../public/cut-order');

// Input and output use source seconds. The quick live transcript can veto
// a cut for privacy, but its words can never support a new editorial claim.
const sentenceEnd=/[.!?]["'”’)]?$/u;
const fragment=/(?:\.{2,}|…|\b(?:because|but|or|and|unless|if|to|waiting for|going to|about to)[.!]?)$/i;
const reset=/\b(?:next (?:round|video|clip|game|question|challenge)|moving on|new (?:topic|round|game)|ad break|sponsor(?:ed)?|promo code|commercial break|thanks for watching|home address|phone number|pass(?:word|code)|doxx?)\b/i;
const retract=/\b(?:just (?:kidding|joking)|only joking|not true|i lied|didn['’]t happen|actually (?:no|not)|correction|made (?:it|that) up)\b/i;
const continuation=/^(?:but|because|except|unless|actually|wait|no|i mean|to be clear|in fact|which|until|even though)\b/i;
const reaction=/^(?:wow|whoa|yes|no way|unbelievable|oh(?: my)?(?: god| gosh)?|let's go|congratulations|congrats|ha(?:ha)+)(?: bro| man| dude)?$/;
const key=s=>s.toLowerCase().replace(/’/g,"'").replace(/[^a-z0-9']+/g,' ').trim();
const interval=p=>Number.isFinite(p?.start)&&p.start>=0&&Number.isFinite(p.end)&&p.end>p.start;

function measured(c){
 if(c.timing!=='duration'||!Number.isFinite(c.quality)||c.quality<.8||c.quality>1||
    c.manual||c.blocked||c.sensitive||c.privacyReview||c.checkText||c.estimated||c.sparse||c.loopAdjusted||c.laugh||
    c.repetitionDetected||c.uncertainSpeech||c.translated||c.language&&c.language!=='en'||
    !Array.isArray(c.words)||!c.words.length||[...c.words].some(w=>typeof w?.text!=='string'||!w.text.trim()||
     w.estimated||w.manual||w.blocked||w.sensitive)||
    !timedWords(c))return false;
 // sparseSegment exempts any internally consistent word list. A handful
 // of words stretched over a long pause still isn't measured speech here.
 return c.end-c.start<=Math.max(3,1+c.words.length*.9)&&
  c.words.every((w,i)=>w.start>=c.start&&w.end<=c.end&&w.end-w.start<=2&&
   (!i||w.start>=c.words[i-1].end&&w.start-c.words[i-1].end<=.9));
}

// Display cues can split one utterance on a pause or the decoder's word
// limit. Never start a reply in the middle of an uncertain longer sentence.
function sentences(rows){
 const list=[];
 for(let i=0;i<rows.length;){
  const first=i;
  do{i++}while(i<rows.length&&!sentenceEnd.test(rows[i-1].text.trim())&&rows[i].start-rows[i-1].end<=1.6);
  const cues=rows.slice(first,i),text=cues.map(c=>c.text.trim()).join(' ');
  const speakers=new Set(cues.map(c=>c.speaker).filter(s=>s!=null));
  const timed=cues.every(measured);
  const ok=timed&&sentenceEnd.test(text)&&!fragment.test(text)&&!/[“”"]/.test(text)&&speakers.size<=1&&
   cues.every(c=>!c.words.some(w=>w.checkText));
  list.push({first,last:i-1,start:cues[0].start,end:cues.at(-1).end,text,key:key(text),
   speaker:speakers.values().next().value,timed,ok});
 }
 return list;
}

// A repeated predicate with opposite polarity is evidence for a reply.
// Keep its object and modal verb, so a change of topic or tense can't
// produce an apparent disagreement. Pronouns do not identify a speaker.
function statement(s){
 if(!s?.ok||s.text.includes('?'))return;
 const match=/^(?:(?:well|hey|no|yes|actually|but|oh(?: my (?:god|gosh))?) )*(i|we|you|they) (?:(do not|don't|do|can not|can't|cannot|can|will not|won't|will) )?([a-z]{3,}(?: [a-z0-9']+){0,5})$/.exec(s.key);
 if(!match)return;
 const [,subject,aux='do',action]=match;
 if(/\b(?:never|not|no|if|maybe|but|or|unless|think|guess|said|thought|pretend|joking)\b/.test(action))return;
 return {subject,action,modal:aux[0],negative:/not|n't/.test(aux)};
}
function reply(lines,i){
 const answer=lines[i],a=statement(answer);
 if(!a)return;
 let j=i-1;
 const interjection=lines[j];
 if(interjection?.ok&&interjection.end-interjection.start<=3&&
    /^(?:(?:hey|wait|look)(?: [a-z]+)? )?(?:listen(?: to me)?|hold on|hey|wait|look)$/.test(interjection.key)&&
    !interjection.text.includes('?'))j--;
 const prompt=lines[j],b=statement(prompt);
 if(!b||a.subject===b.subject||a.modal!==b.modal||a.negative===b.negative||a.action!==b.action||
    answer.start-prompt.end>3.5||answer.speaker!=null&&answer.speaker===prompt.speaker)return;
 return {j,action:a.action,modal:a.modal};
}

const numbers='zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty'.split(' ');
function countdown(s){
 if(!s.ok||s.text.includes('?'))return;
 const m=/^(?:(?:i'm|we're|i am|we are|just|only|now|still|there are) )*([a-z]+|\d{1,5})(?: ([a-z]+))? (?:away|left|remaining|to go|short)$/.exec(s.key);
 if(!m)return;
 const count=/^\d+$/.test(m[1])?Number(m[1]):numbers.indexOf(m[1]);
 if(count>0)return {count,unit:m[2]?.replace(/s$/,'')};
}
const achieved=/^(?:(?:yes|wow|hey|bro) )?(?:i|we) (?:just |finally )?(?:did|made|hit|got|nailed|won|reached) (?:it|there)$/;
const milestone=/^(?:(?:yes|wow|hey|bro) )?(?:i|we) (?:just |finally )?(?:hit|reached|met|beat|broke|passed|made|cleared) (?:my|our|the|a) (?:personal |new )?(?:goal|record|target|quota|milestone|limit)$/;
const stakes=/\b(?:bet|if|unless|must|need to|have to|win|lose|otherwise|because|risk|promise|goal|record|target|penalty|challenge)\b/i;

function progress(lines,{j,action:predicate},peak){
 // Two distinct confirmations around the peak and a decreasing count
 // link the distant opening to the live event. A cheer alone cannot.
 const before=lines.slice(0,j);
 const goal=before.findLastIndex(s=>s.ok&&milestone.test(s.key)&&!s.text.includes('?')&&
  s.start<=peak+10&&lines[j].start-s.end<=14);
 if(goal<1)return;
 const action=before.slice(0,goal).findLastIndex(s=>s.ok&&achieved.test(s.key)&&!s.text.includes('?')&&
  s.end>=peak-4&&s.start<=peak+4);
 if(action<2)return;
 const bridge=lines.slice(goal+1,j);
 if(lines[j].start-lines[goal].end>3&&!bridge.some(s=>s.ok&&reaction.test(s.key))||
    bridge.some(s=>!s.ok||!reaction.test(s.key)&&!/^(?:that|this) means\b/.test(s.key)))return;
 const updated=before.slice(0,action).findLastIndex(s=>countdown(s));
 if(updated<1||lines[action].start-lines[updated].end>12||lines[updated].start>peak)return;
 const opening=before.slice(0,updated).findLastIndex(s=>countdown(s));
 if(opening<0)return;
 const early=countdown(lines[opening]),later=countdown(lines[updated]);
 if(!early.unit||later.unit&&early.unit!==later.unit||early.count<=later.count||
    lines[updated].start-lines[opening].end>60)return;
 let last=opening;
 const detail=lines[opening+1];
 const outcome=terms(lines.slice(updated,goal+1).filter(s=>s.ok).map(s=>s.text).join(' '));
 // A bare reaction can refer back to the result. A new named object in
 // the exchange needs a direct match earlier in the event.
 const stance=/^(?:agree|disagree|care|mind|believe|understand|like|love|hate|accept|doubt|remember|get|buy|see)(?: it| this| that| you)?$/;
 const objects=terms(predicate.split(' ').slice(1).join(' '));
 if(!stance.test(predicate)&&(!objects.size||[...objects].some(t=>!outcome.has(t))))return;
 const attached=detail!==lines[updated]&&detail.ok&&detail.start-lines[opening].end<.8;
 const shared=attached&&[...terms(detail.text)].some(t=>outcome.has(t));
 if(!later.unit&&!shared)return;
 if(shared||attached&&stakes.test(detail.text))last++;
 // Only skip a separate, closed conversational detour before progress
 // resumes. Leave the entire action, pauses and subsequent replies intact.
 const between=lines.slice(last+1,updated);
 const aside=between.some((s,k)=>k&&k<between.length-1&&s.text.endsWith('?')&&
  [...terms(s.text)].some(t=>!outcome.has(t)&&terms(between[k-1].text).has(t)));
 const jump=aside&&lines[updated].start-lines[last].end>7&&
  between.every(s=>s.ok&&!stakes.test(s.text)&&!achieved.test(s.key));
 return {opening,main:jump?updated:opening,lead:jump?last:null,
  reason:'De laatste reactie valt buiten de selectie. Luister of de telling en de repliek bij elkaar horen.'};
}

function question(lines,{j,action,modal},peak){
 const q=lines[j-1];
 if(!q?.ok||!q.text.endsWith('?')||q.start>peak||lines[j].start-q.end>3||
    lines[j].end<peak-2||lines[j].start>peak+4||!terms(action).size||
    q.key[0]!==modal||!/^(?:do|can|will) (?:i|we|you|they) /.test(q.key)||
    q.key.split(' ').slice(2).join(' ')!==action)return;
 return {opening:j-1,main:j-1,lead:null,
  reason:'De vraag en beide antwoorden blijven samen. Controleer de stemmen en de ondertitels.'};
}

// A replayed seam is not a new turn. Even valid clocks can repeat text
// when two overlapping speech windows have been joined incorrectly.
function repeated(rows,units){
 const seen=new Set();
 for(const s of units){
  if(s.key.split(' ').length<3)continue;
  if(seen.has(s.key))return true;
  seen.add(s.key);
 }
 for(let i=1;i<rows.length;i++){
  const left=key(rows[i-1].text),right=key(rows[i].text);
  if(left&&left===right)return true;
  if(rows[i].start-rows[i-1].end>.45)continue;
  const a=left.split(' '),b=right.split(' ');
  for(let n=sentenceEnd.test(rows[i-1].text.trim())?2:1;n<=Math.min(a.length,b.length);n++){
   if(a.slice(-n).join(' ')===b.slice(0,n).join(' '))return true;
  }
 }
 return false;
}

function draft(input,lines,i,plan){
 const {item,source,transcript,breaks=[]}=input;
 const {opening,main,lead,reason}=plan,first=lines[opening].first;
 let tail=i;
 while(lines[tail+1]?.ok&&lines[tail+1].start-lines[tail].end<.75&&
    reaction.test(lines[tail+1].key)&&!lines[tail+1].text.includes('?'))tail++;
 const last=lines[tail].last,next=lines[tail+1];
 if(lines.slice(tail+1).some(s=>s.start-lines[tail].end<3&&(continuation.test(s.text)||retract.test(s.text))))return;
 if(next&&next.start-lines[tail].end<.25)return;
 const passage=transcript.slice(first,last+1),units=lines.slice(opening,tail+1);
 if(units.some(s=>!s.timed||reset.test(s.text)||retract.test(s.text))||repeated(passage,units)||
    boundaries(passage).length||lines.slice(main+1,tail+1).some((s,k)=>s.start-lines[main+k].end>5))return;
 function span(a,b){
  const left=lines[a],right=lines[b];
  return {start:Math.max(0,left.start-.18,transcript[left.first-1]?.end??0),
   end:Math.min(source.media.duration,right.end+.36,transcript[right.last+1]?.start??Infinity)};
 }
 const parts=lead==null?[]:[span(opening,lead)];
 parts.push(span(main,tail));
 const {start,end}=bounds(parts),segments=validated(parts,start,end);
 if(!segments||!segments.some(p=>p.start<=item.peak&&item.peak<p.end)||
    end-lines[tail].end<.1||end-start>180)return;
 const range={start:Math.min(item.start,start),end};
 const flagged=c=>(c?.sensitive||c?.privacyReview)&&(!interval(c)||c.start<end&&c.end>range.start);
 if(breaks.some(b=>!interval(b)||b.confirmed!==false&&b.start<range.end&&b.end>range.start)||
    transcript.some(flagged)||Array.isArray(source.transcript)&&source.transcript.some(flagged)||
    privacyRisk(transcript,range)||privacyRisk(source.transcript,range))return;
 return {start,end,peak:item.peak,segments,duration:durationOf({segments}),reason,checkBeforeUse:true};
}

function suggest(input){
 const {item,source,transcript,breaks=[]}=input||{};
 const duration=source?.media?.duration;
 if(!interval(item)||!item.sourceId||source?.id!==item.sourceId||!Number.isFinite(duration)||item.end>duration||
    !Number.isFinite(item.peak)||item.peak<item.start||item.peak>=item.end||item.missing||item.manual||item.segments||
    source.missing||source.sensitive||source.privacyReview||item.capture&&source.liveWindow?.captureId&&item.capture!==source.liveWindow.captureId||
    !Array.isArray(breaks)||!Array.isArray(transcript)||protectQuote(item,source.transcript).sensitive)return null;
 let previousEnd=0;
 // Iterate empty slots too. Never silently sort or repair a broken clock.
 for(const c of transcript){
  if(!interval(c)||typeof c.text!=='string'||!c.text.trim()||c.end>duration+.001||c.start<previousEnd)return null;
  previousEnd=c.end;
 }
 const lines=sentences(transcript);
 let found=null;
 for(let i=2;i<lines.length;i++){
  if(lines[i].end<=item.end+.35||lines[i].end>item.peak+45)continue;
  const pair=reply(lines,i);
  if(!pair)continue;
  const plan=question(lines,pair,item.peak)||progress(lines,pair,item.peak);
  if(!plan)continue;
  const result=draft(input,lines,i,plan);
  if(!result)continue;
  if(found)return null;
  found=result;
 }
 return found;
}
module.exports={suggest};
