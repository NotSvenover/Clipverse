'use strict';
const {terms,boundaries}=require('./discourse');
const {progress}=require('./exchange');
const {privacyRisk}=require('./privacy-cues');

// An editorial ordering for otherwise eligible moments. Never persist words
// from a private transcript, a creator name or a guessed engagement score.
const messages={
 personal:'Iemand stelt een aanname bij en vertelt wat dat voor een ander betekent.',
 recognition:'Een persoonlijke aanleiding krijgt een concrete reactie.',
 reversal:'De afloop zet de eerdere verwachting op zijn kop.',
 outcome:'Na de uitdaging volgt een uitslag en een reactie.',
 attempt:'Na twijfel probeert iemand het toch. De reactie volgt op de poging. Controleer het beeld.',
 dispute:'De discussie begint bij de uitslag. De uitdaging zelf ontbreekt mogelijk.',
 action:'Een zichtbare verandering gaat samen met een reactie. Controleer het beeld.',
 visual:'Bekijk wat er in beeld verandert en hoe de persoon reageert.',
 explanation:'Het gesprek geeft vooral uitleg. Een verrassend gevolg is onduidelijk.',
 ordinary:'Na de vraag volgt vooral een kort antwoord of een bevestiging.',
 reaction:'De reactie is duidelijker dan de aanleiding of het gevolg.',
 incomplete:'De laatste zin lijkt afgebroken. Beluister het einde.',
 privacy:'Controleer dit moment eerst op privégegevens.',
 uncertain:'Controleer of de aanleiding en de afloop bij elkaar horen.'
};
function describe(value){
 return Object.hasOwn(messages,value?.reason)?messages[value.reason]:messages.uncertain;
}
const result=(tier,reason,...evidence)=>({tier,reason,evidence});

// These detectors have already verified a specific chain of events. A plain
// callback, reveal, question, speaker change or laughter flag cannot do so.
const reversals=new Set(['misfit','recall','double-choice','correction','rebuttal','backfire',
 'turnaround','refusal','bad-present','disbelief','repeat-question']);
const personal=new Set(['replacement','changed-priorities']);
const contests=new Set(['demonstration','challenge']);
const physical=new Set(['impact','inspect','surprise','motion-laugh','close-call','demonstration']);
const generic=new Set(('thank thanks sorry love very much here there what when where which does doing '+
 'then well still thing look hear that this okay sure stuff nice cool going fine maybe good everybody '+
 'every something anything first know another think dont didnt were just about really like great '+
 'question answer asked thought said told never would guess crazy insane amazing please hold stop').split(' '));
const details=text=>[...terms(text)].filter(word=>!generic.has(word));

// Whisper may split a clause anywhere. Look for ordered changes of state in
// the played speech, independently of casing, apostrophes or cue boundaries.
const claim=/\b(?:asked|heard|told|believed|claimed|thought|saw|read|found out|you said)\b/;
const correction=/\b(?:i (?:did not|didnt|never|was (?:just )?(?:joking|kidding))|wasnt true|not true|made (?:it|that) up|you lied|turns out|you were right|i was wrong)\b/;
const consequence=/\b(?:called|calling|on the phone|rang|(?:couldnt|could not) wait to|had to (?:tell|call|pay|return)|told (?:my|your|his|her)|lost (?:my|your|his|her)|got (?:fired|caught|banned)|sold|paid|grounded|showed up)\b/;
const stake=/\b(?:if (?:i|we|you|he|she) (?:win|lose|miss|make|beat)|i bet (?:you|my)|i dare you|last (?:chance|attempt|try)|match point|guess (?:the|which|who|how)|final answer)\b/;
const verdict=/\b(?:(?:i|you|he|she|we|they) (?:(?:actually|just|really) )?(?:won|lost|made it|did it|missed|failed|got it (?:right|wrong))|thats (?:right|wrong|correct)|correct answer|game over|times up)\b/;
const response=/\b(?:no way|are you serious|i (?:cant|cannot) believe|you did it|i knew it|how did you|oh my (?:god|gosh)|that(?:s| is) (?:wild|insane|crazy)|i owe you|you got me)\b/;
const history=/\b(?:for (?:years|months|the first time)|years ago|since i was|never (?:met|seen|thought)|saved up|always wanted|used to|my only|my first)\b/;
const feeling=/\b(?:so proud|proud of you|missed you|means (?:the world|so much)|made my (?:day|year)|(?:about to|going to|gonna) cry|you remembered|i love you|thank you for (?:being|helping|believing|supporting))\b/;
const reason=/\b(?:because|cause the|thats why|that explains|so that|all you (?:do|need)|you (?:have to|need to|just (?:go|take|put|turn|use|click|open|close|press|grab))|not (?:ready|done|finished|installed) yet|theres no \w+(?: \w+){0,3} yet)\b/;
const request=/\b(?:can (?:i|you|we)|could (?:i|you|we)|how (?:do|does|can|are|is)|where (?:is|are|do)|what (?:time|is|are|does)|whats|is (?:that|this|it)|did you|do you|are you)\b/;
const ordinary=/\b(?:thank(?:s| you)|okay|got it|yeah|yes|no|sure|i (?:guess|think) (?:so|i am)|that makes sense|oh (?:right|okay)|of course|all right|sounds good|see you|nice to meet you)(?: (?:bro|man|dude|thanks|then|too))?$/;
const unfinished=/(?:\.{2,}|…|[-–—]|\b(?:a|an|the|of|because|but|and then|unless|about to|going to|gonna|so that|as soon as|the reason is)[,.!]?)\s*$/i;
function after(text,pattern){
 const match=pattern.exec(text);
 return match?text.slice(match.index+match[0].length).trim():'';
}
const normalize=s=>s.toLowerCase().replace(/\bwe['’]re\b/g,'we are').replace(/['’]/g,'').replace(/[^\p{L}\d]+/gu,' ').trim();
const obstacle=/\b(?:cant|cannot|couldnt|wont|impossible|failed|stuck|doesnt work|not (?:gonna|\w+ing)|too (?:big|small|heavy|high|far))\b/;
// Look for an action in progress and its object or destination. A plan
// ("going to ...") or just repeating the question is not an attempt.
const action=/\b(?:im|i am|we are|hes|he is|shes|she is|theyre|they are) (?:(?:actually|really|finally|still|just|now) )?(\w+)ing (?:(?:in|on|into|onto|through|over|under|inside|up|down|with) )?(?:(?:the|a|an|my|your|our|that|this) )?(\w{4,})\b/g;
function linkedAttempt(speech,text){
 if(!obstacle.test(text)||!response.test(text))return;
 for(const match of text.matchAll(action)){
  const [,verb,target]=match,before=text.slice(0,match.index);
  if(!details(target).length||!response.test(text.slice(match.index+match[0].length)))continue;
  const first=(' '+before).indexOf(' '+target+' ');
  if(first<0)continue;
  const bridge=before.slice(first+target.length);
  if(!obstacle.test(bridge))continue;
  // An unrelated complaint between mentions of the same object is weak
  // evidence. Require a reference back to it or to the attempted action.
  const words=new Set(bridge.split(' '));
  if(![target,verb,verb+'e','it','there','that','this','those','them'].some(w=>words.has(w)))continue;
  // Keep the relationship local to one scene, including across split ASR
  // cues. Don't join a setup to an action in a different round or edit.
  const connected=progress(speech[0],45);
  if(!speech.every((r,i)=>(!i||r.start>speech[i-1].start)&&connected(r))||boundaries(speech).length)return;
  const opening=speech.filter(r=>r.start<speech[0].start+3).map(r=>r.text).join(' ');
  const direct=details(normalize(opening)).includes(target);
  return result('strong','attempt','setup','obstacle','attempt','response',...(direct?['callback']:[]));
 }
}
const outcome=/\b(?:win|won|lose|lost)\b/;
const filler=new Set('hell fuck shit damn even myself already literally'.split(' '));
function disputedResult(raw,text){
 const opening=normalize(raw.split(/[.!?]/,1)[0]);
 if(!outcome.test(opening)||details(opening).some(w=>!outcome.test(w)&&!filler.has(w)))return false;
 const account=after(after(text,outcome),claim);
 return /\b(?:no|never|didnt|did not|wasnt|was not|wrong|lied)\b/.test(account);
}
function assess(p){
 const review=result('review','uncertain');
 if(!p||p.manual||p.unresolved||p.blocked)return review;
 const cues=Array.isArray(p.captions)?p.captions:[];
 if(p.sensitive||p.privacyReview||privacyRisk(cues,p))return result('review','privacy');
 const parts=p.segments?.length?p.segments:[p],epsilon=1e-6;
 const rows=parts.flatMap(part=>cues.filter(c=>c?.end>part.start+epsilon&&c.start<part.end-epsilon));
 if(rows.some((c,i)=>c.blocked||c.manual||c.repetitionDetected||c.loopAdjusted||c.quality===null||
   Number.isFinite(c.quality)&&c.quality<.5||i&&(c.chapterStart||rows[i-1].chapterEnd)))return review;
 const played=c=>parts.some(part=>c.start>=part.start-epsilon&&c.end<=part.end+epsilon);
 const n=p.narrative,beats=(n?.beats||[]).filter(b=>b.end>b.start&&played(b));
 const setup=beats.find(b=>['setup','choice','stakes'].includes(b.role));
 const turn=beats.find(b=>b.role==='turn'&&b.start>=setup?.end);
 const reply=beats.find(b=>b.role==='response'&&b.start>=turn?.end);
 const visual=beats.find(b=>b.role==='visual-change');
 const seen=visual&&beats.some(b=>['response','laughter'].includes(b.role)&&b.start>=visual.start);
 const spoken=rows.filter(c=>!c.laugh&&c.text?.trim()),last=spoken.at(-1);
 if(last&&(!played(last)||unfinished.test(last.text)))return result('review','incomplete','unfinished_sentence');
 const speech=spoken.filter(played);
 if(p.discovery&&p.viewerEvidence?.story&&speech.length>=3&&speech.length===spoken.length&&
    speech.some(q=>q.start<=p.peak&&q.end>p.peak)&&speech[0].start<p.peak&&last.start>p.peak){
  if(parts.length>1&&['second-try','broken-expectation','prediction','hidden-identity'].includes(p.discovery.kind))
   return result('strong','reversal','setup','callback','reversal','response');
  if(['called-bluff','corrected-score','disclosure','withdrawn-plan','call-challenge'].includes(p.discovery.kind))
   return result('strong','reversal','setup','reversal','response');
 }
 if(seen&&setup&&setup.start<visual.start&&physical.has(n.sequence))
  return result('strong','action','setup','visual_change','response');
 const fallback=seen?result('review','visual','visual_change','response'):review;
 if(speech.length<2)return fallback;
 const raw=speech.map(c=>c.text).join(' ');
 const text=normalize(raw);
 const specific=details(text).length>=2;
 const question=raw.includes('?')||request.test(text);
 if(specific){
  const account=after(text,claim),denial=correction.exec(account);
  if(denial){
   const subject=new Set(details(account.slice(0,denial.index)));
   const changed=account.slice(denial.index+denial[0].length);
   const callback=details(changed).some(w=>subject.has(w));
   const effect=consequence.exec(changed);
   // The verb inside a denial ("I never called") isn't a consequence.
   if(subject.size&&effect&&changed.slice(0,effect.index).trim())
    return result('strong','personal','claim','correction','consequence',...(callback?['callback']:[]));
   if(callback&&response.test(changed))
    return result('strong','reversal','claim','correction','callback','response');
  }
  const later=after(text,history);
  if(feeling.test(later))return result('strong','recognition','personal_setup','emotional_response');
  const attempt=after(text,stake);
  if(verdict.test(attempt)&&(response.test(after(attempt,verdict))||reply&&setup.role==='stakes'))
   return result('strong','outcome','challenge','verdict','response');
  if(reply){
   if(personal.has(n.episode))return result('strong','recognition','personal_setup','turn','response');
   if(reversals.has(n.episode)||n.report||n.narrated||['reported-return','comeback'].includes(n.sequence))
    return result('strong','reversal','setup','reversal','response');
   if(contests.has(n.episode))return result('strong','outcome','challenge','verdict','response');
  }
  if(question){
   const attemptValue=linkedAttempt(speech,text);
   if(attemptValue)return attemptValue;
  }
 }
 // Ambiguous visual reveals stay reviewable, even with very little speech.
 if(seen||n?.preserveScreen||p.visualLead||n?.episode==='handmade')return fallback;
 if(!setup&&!stake.test(text)&&!response.test(text)&&!consequence.test(text)&&
    !p.components?.laughter&&!n?.laughter&&!rows.some(r=>r.laugh)&&disputedResult(raw,text))
  return result('routine','dispute','result_without_setup','disagreement');
 if(reason.test(text)&&(question||ordinary.test(text))&&!stake.test(text)&&!response.test(text))
  return result('routine','explanation','explanation');
 if(question&&ordinary.test(text)&&!stake.test(text)&&!response.test(text))
  return result('routine','ordinary','question','acknowledgement');
 if(!specific&&response.test(text))return result('routine','reaction','reaction_only');
 return review;
}
module.exports={assess,describe};
