'use strict';

// Propose transcript relationships only. A spoken report is not proof of
// what chat said, who appears on screen, or whether the claim is true.
const listen=/\b(?:first (?:listen|time (?:i (?:have |ve )?)?(?:hear(?:ing)?|listen(?:ing)?))|never heard|haven t heard|listen to|voor het eerst|nog nooit gehoord|luister naar)\b/;
const recording=/\b(?:music|song|track|album|leak|snippet|record|demo|single|verse|remix|nummer|liedje|muziek|plaat)\b/;
const sound=/\b(?:voice|vocals?|singing|sample[ds]?|verse|chorus|hook|beat|melody|piano|guitar|drums|lyrics|stem|refrein|couplet|gitaar|melodie|zang)\b/;
const ranking=/\b(?:(?:song|track|album) of (?:the |da )?year|(?:best|worst) (?:song|track|album) (?:i|we|of)|(?:nummer|album) van het jaar)\b/;
const show=/\b(?:open(?:ing)?|unwrap(?:ping)?|reveal(?:ing)?|show me|what s in|what is in|look inside|laat (?:eens )?zien|wat zit er in|uitpakken)\b/;
const object=/\b(?:box|package|present|gift|envelope|card|letter|photo|picture|surprise|doos|pakket|cadeau|envelop|kaart|brief|foto)\b/;
const recognition=/\b(?:that s|this is|it s|those are|there s|i (?:remember|recognize|thought|never|didn t)|(?:he|she|they|you) (?:actually|kept|saved|found|brought|used|changed|wrote|made|sent|put)|dat is|dit is|dat zijn|ik (?:herken|dacht|wist)|(?:hij|zij|je) (?:heeft|had|hebt))\b/;
const ordinary=/^(?:the|his|her|she|they|you|your|and|but|that|this|was|are|has|had|who|what|how|why|wait|look|here|there|just|really|actually|first|time|never|thought|remember|recognize|wow|bro|dude|god|damn|way|good|nice|cool|amazing|incredible|insane|wild|crazy|fire|hard|awesome|great|bad|awful|terrible|beautiful|sick|unreal|right|now|chat|says|said|saying|guys|dit|dat|een|het|van|mijn|zijn|hij|zij|heb|heeft|echt|heel|wat|hoe|mooi|goed|gek|bizar|ziek|leuk)$/;
const content=s=>s.split(' ').filter(t=>t.length>=3&&!ordinary.test(t));
const checking=/\b(?:looking|watching|checking|let me (?:see|look|check|watch)|pull (?:it|that|this|him|her) up|show me|kijken|even kijken|ik kijk|laat zien)\b/;
const startled=/\b(?:no way|what the|are you serious|oh my (?:god|gosh)|hold on|wait what|wat de|meen je dat)\b|(?:^| )(?:what|wat)$/;
const correction=/\b(?:wait (?:is|are|did|does|he|she|they)|(?:he|she|they) (?:s |is |are )?(?:still|just|actually|not|only|alive|fine|asleep|sleeping|moving)|turns out|you lied|that s not|i was wrong|wacht (?:is|heeft)|(?:hij|zij) (?:is |ligt )?(?:nog|gewoon|alleen))\b/;
const benefit=/\b(?:at least|i (?:get|can keep|ll take)|more for me|that means|dan krijg ik|tenminste)\b/;
const claim=/\b([\p{L}]{3,}) (?:s |is |has |got |was )?(dead|died|gone|missing|banned|arrested|lost|won|left|quit|back|asleep|sleeping|passed out|dood|weg|verdwenen|gewonnen|verloren|geschorst)\b/gu;

function emptySurprise(text){
 const remaining=text.replace(/\b(?:oh my (?:god|gosh)|no way|what the (?:hell|fuck)|are you (?:serious|kidding me)|i can t believe|wat de (?:hel|fuck)|ik geloof (?:dit|het) niet|dat meen je niet|bro|yo|wow|uh|uhm|um|eh)\b/g,'');
 return !content(remaining).length;
}

function observation(line,listening,subject){
 if(listening&&ranking.test(line))return true;
 const change=/\b(?:switch(?:ed)?|changed|sampled|played|came in|dropped|verandert|wisselt)\b/;
 if(!recognition.test(line)&&!(listening&&change.test(line)))return false;
 if(listening?!sound.test(line):!/\b(?:my|our|your|his|her|mijn|ons|haar|jouw|original|actual|old|oude|kept|saved|wrote|made|found)\b/.test(line))return false;
 return content(line).some(t=>!subject.has(t)&&!sound.test(t));
}

function revised(line,subject,state){
 if(!correction.test(line)||!(line.split(' ').includes(subject)||/\b(?:he|she|they|hij|zij)\b/.test(line)))return false;
 if((' '+line+' ').includes(' '+state+' ')&&!/\b(?:not|isn t|wasn t|didn t|never|niet)\b/.test(line))return false;
 return content(line).some(t=>t!==subject&&t!==state&&!/^(?:still|only|again|did|does|even|nog|alweer)$/.test(t));
}

function claimCheck(rows,text,i){
 if(!(/\?/.test(rows[i].text)||/\b(?:chat|you guys|you re saying|you said|jullie zeggen)\b/.test(text[i])))return;
 const matched=[...text[i].matchAll(claim)].find(m=>!ordinary.test(m[1]));
 if(!matched)return;
 const [,subject,state]=matched,mentions=k=>text[k].split(' ').includes(subject);
 const prior=text[i-1];
 const start=prior&&rows[i].start-rows[i-1].end<=.8&&prior.split(' ').includes(state)&&/^(?:he|she|they|hij|zij)\b/.test(prior)?i-1:i;
 // A check and surprise can be spoken in either order, even within a
 // single ASR row. Do not equate either one with the answer.
 const beats={anchor:start,cue:i};
 for(let k=i+1;k<rows.length&&rows[k].start-rows[start].start<=55;k++){
  const line=text[k];
  if(beats.answer==null){
   if(rows[k].start-rows[i].end>16)break;
   if(checking.test(line))beats.check??=k;
   if(startled.test(line))beats.surprise??=k;
   if(beats.check==null||beats.surprise==null)continue;
   const last=Math.max(beats.check,beats.surprise);
   if(rows[last].start-rows[Math.min(beats.check,beats.surprise)].end>6||rows[k].start-rows[last].end>6)break;
   if(k===last||content(line).every(t=>t===subject||t===state))continue;
   const changed=revised(line,subject,state);
   if(!mentions(k)&&!changed)continue;
   beats.answer=k;
   if(changed)beats.correction=k;
  }else if(revised(line,subject,state)&&rows[k].start-rows[beats.aside??beats.callback??beats.answer].end<=7){
   beats.correction=k;
  }else if(mentions(k)&&line.split(' ').includes(state)){
   beats.callback=k;
   delete beats.aside;
  }else if(benefit.test(line)&&beats.callback!=null&&rows[k].start-rows[beats.callback].end<=4){
   beats.aside=k;
  }
  if(beats.correction!=null)break;
 }
 // Keep a serious report pending until it is questioned or corrected.
 // A tribute, repeated claim or bare "what?!" is not a resolution.
 if(beats.answer==null||beats.correction==null&&(/^(dead|died|gone|missing|arrested|passed out|dood|verdwenen)$/.test(state)||beats.callback!=null))return;
 return {sequence:'claim-check',beats};
}

function sequences(rows,normalize){
 const text=rows.map(r=>normalize(r.text)),found=[];
 for(const [i,line] of text.entries()){
  const report=claimCheck(rows,text,i);
  if(report)found.push(report);
  const listening=listen.test(line)&&(recording.test(line)||/\b(?:first listen|listen to this|luister naar dit)\b/.test(line));
  if(!listening&&!(show.test(line)&&object.test(line)))continue;
  const subject=new Set(content(line));
  for(let k=i+1;k<rows.length&&rows[k].start-rows[i].start<=55;k++){
   if(rows[k].start-rows[i].end<2)continue;
   const reply=text[k];
   const beats={anchor:i,cue:i,answer:k};
   if(!observation(reply,listening,subject)){
    const next=rows[k+1];
    if(!next||next.start-rows[k].end>.7||/[.!?]$/.test(rows[k].text)||observation(text[k+1],listening,subject)||
       !observation(reply+' '+text[k+1],listening,subject))continue;
    beats.completion=k+1;
   }
   found.push({sequence:listening?'first-listen':'reveal',beats});
   break;
  }
 }
 return found;
}

module.exports={sequences,emptySurprise};
