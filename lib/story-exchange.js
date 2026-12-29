'use strict';
const {timedWords}=require('./short-captions');
const {validated}=require('../public/cut-order');
const {privacyRisk}=require('./privacy-cues');

// Only extend a continuous conversation. A topic match further away does
// not grant permission to skip intervening speech, a chapter or a pause.
const epsilon=1e-6;
const clean=s=>s.toLowerCase().replace(/['’]/g,'').replace(/[^a-z0-9]+/g,' ').trim();
const done=r=>/[.?!]["’”']?\s*$/.test(r.text)&&!/(?:\.{2,}|…)\s*$/.test(r.text);
const stop=/\b(?:next (?:clip|video|one|gift|present|topic|game|round|question|player)|new (?:topic|game|question)|anyway|moving on|by the way|on another note|sponsor(?:ed)?|subscribe|ad break|promo code|commercial break|lets move on|back to (?:the )?game)\b/;
const guarded=r=>!r||r.sensitive||r.private||r.privacyReview||r.manual||r.locked||r.blocked||r.uncertain||
 r.uncertainSpeech||r.loopAdjusted||r.repetitionDetected||r.sparse||r.music||r.cutSound||r.translated;
function usable(r,borrow){
 return !guarded(r)&&typeof r.text==='string'&&r.text.trim()&&(!r.language||r.language==='en')&&
  ['duration','aligned'].includes(r.timing)&&!r.estimated&&(!borrow||!r.checkText&&!r.laugh)&&
  (r.quality===undefined||r.quality>=.8&&r.quality<=1)&&Array.isArray(r.words)&&
  r.words.every((w,i)=>!guarded(w)&&typeof w.text==='string'&&w.text.trim()&&(!borrow||
   !w.checkText&&!w.estimated&&w.start>=r.start-epsilon&&w.end<=r.end+epsilon&&(i===r.words.length-1||!done(w))))&&
  !!timedWords(r);
}
function joined(a,b,allowPause=false){
 return !a.chapterEnd&&!b.chapterStart&&!a.gapAfter&&b.start>=a.end-epsilon&&(allowPause||b.start-a.end<=1.2)&&
  b.words[0].start>=a.words.at(-1).end-epsilon;
}
// A row can end halfway through an answer. Don't take an incomplete
// sentence or turn a flagged word into evidence. Leave all timings intact.
function sentences(rows){
 const result=[];
 let group=[];
 for(const r of rows){
  if(group.length&&!joined(group.at(-1),r))return result;
  group.push(r);
  if(!done(r))continue;
  const text=clean(group.flatMap(q=>q.words.map(w=>w.checkText||w.estimated||q.checkText?'unknown':w.text)).join(' '));
  result.push({text,first:group[0],last:r,question:/\?["'”’]?\s*$/.test(r.text)});
  group=[];
 }
 return result;
}
const request=/^(?:wait |hey )?(?:ask (?:me )?(?:the|that) question(?: you (?:just )?asked me| again)?|what did you (?:just )?ask(?: me)?|tell (?:them|us) what you (?:just )?(?:asked|thought))$/;
const reported=/^(?:oh |well |so )?i (?:asked|thought|heard|read|was told)\b/;
const question=/^(?:wait |so )?(?:did|have|were|are|can) (?:you|they|he|she|we)\b/;
const denial=/^(?:no |well |actually )?(?:i|we|they|he|she) (?:did not|didnt|never|havent|have not|wasnt|was not|werent|were not)\b/;
const joking=/^(?:(?:i was |we were |im |were )+(?:only |just )?(?:joking|kidding)|(?:that|it) was (?:only |just )?a joke|thats not true)$/;
const reaction=/^(?:oh no|oh my (?:god|gosh)|no way|what|wait what|really|wow|whoa|no|thats (?:crazy|insane|wild|unbelievable)|that is (?:crazy|insane|wild|unbelievable)|i cant believe (?:it|that)|now it makes sense|that explains (?:it|everything))$/;
const source=/\b(?:saw|seen|see|seeing|heard|hear|read|watched|watching)\b.{0,45}\b(?:on|in|from|at) (?:the )?([a-z]{4,})\b/;
const ignored=new Set('unknown really already actually about thought asked never heard there where would should could after before because something anything everyone someone people didnt doesnt wasnt things order bought purchase ordered bring travel drive borrow steal watch leave return cancel build paint design today yesterday tomorrow'.split(' '));
function shared(a,b){
 const words=new Set(b.split(' '));
 return a.split(' ').some(w=>w.length>=5&&!ignored.has(w)&&words.has(w));
}
function correction(turns){
 const matches=[];
 for(const [i,t] of turns.entries()){
  if(!denial.test(t.text)||t.question)continue;
  for(let j=i-1;j>=0&&t.first.start-turns[j].first.start<=16;j--){
   const q=turns[j];
   if(!(reported.test(q.text)||q.question&&question.test(q.text))||!shared(q.text,t.text))continue;
   const action=q.text.match(/^(?:wait |so )?did (?:you|they|he|she|we) (?:really |actually )?([a-z]+)\b/)?.[1];
   if(action&&!t.text.replace(denial,'').trim().split(' ').includes(action))continue;
   const between=turns.slice(j+1,i);
   if(between.some(r=>!reaction.test(r.text.replace(/^and its like /,''))&&!source.test(r.text)&&
      !/^(?:cause |because )?(?:you (?:saw|heard|read) (?:it|that) where|where did you (?:see|hear|read) (?:it|that))$/.test(r.text)))continue;
   const first=j&&request.test(turns[j-1].text)?j-1:j;
   const origin=between.map(r=>r.text.match(source)?.[1]).find(Boolean);
   let last=i;
   if(joking.test(turns[last+1]?.text))last++;
   // Follow a real consequence back to its source. A second question
   // alone or a laugh does not establish that there was an answer.
   if(origin&&!ignored.has(origin)){
    let echoed=false;
    for(let k=last+1;k<turns.length;k++){
     const r=turns[k];
     if(r.text.match(source)?.[1]===origin&&r.text.endsWith(' '+origin)){
      if(echoed&&!r.question){last=k;break;}
      echoed=true;
     }else if(!reaction.test(r.text)&&!/^(?:and |so )?i (?:couldnt wait|was (?:going|about) to|wanted to)\b.{0,55}\b(?:call|phone|tell|ask|text|get (?:his|her|your|my|their) (?:mother|father|mom|dad))\b/.test(r.text))break;
    }
   }
   if(last===i)continue;
   const close=turns[last+1];
   if(close&&!close.question&&reaction.test(close.text)&&close.text!=='no'&&close.first.start-turns[last].last.end<=.55)last++;
   matches.push({first,last,turn:t,reason:'Bewaar de vraag, de ontkenning en de reactie die de vergissing verklaart.'});
  }
 }
 if(matches.length===1)return matches[0];
}
// A request to display an object has a stronger ending than a polite
// thank you when the recipient actually says where they would put it.
function placement(turns,first,edge){
 const previous=turns.slice(first,edge+1);
 const wish=previous.find(r=>/\b(?:if you|could you|can you|please|hope you)\b.{0,32}\b(?:hang|hung|put|display)\b/.test(r.text));
 const place=wish?.text.match(/\b(wall|shelf|desk|room|office|studio)\b/)?.[1];
 const approval=turns[edge];
 if(!place||!approval||!/\b(?:i (?:really )?love (?:this|it)|this is (?:beautiful|amazing|perfect))\b/.test(approval.text))return;
 let k=edge+1;
 if(/\b(?:make|made|want)\b.{0,34}\b(?:bigger|huge|smaller|the size of)\b/.test(turns[k]?.text))k++;
 const answer=turns[k];
 if(!answer||answer.question||!/\bi (?:would|will|could|might|can|wanna|want to|am going to) (?:put|hang|display) (?:this|it|that)\b/.test(answer.text)||
    !answer.text.split(' ').some(w=>w===place||w===place+'s'))return;
 if(/^(?:like )?(?:this is|its|thats) (?:so |really )?(?:beautiful|amazing|perfect)(?: man| dude)?$/.test(turns[k+1]?.text))k++;
 return {first,last:k,turn:answer,reason:'Laat na het verzoek ook horen waar de ontvanger het werk wil ophangen of neerzetten.'};
}

function plan(c,rows,lines,{duration,blocked}){
 if(c.preset!=='viral-streamer'||!c.autoGenerated||c.export||c.revision>1||c.fastLive||c.captureId||
    c.dialoguePlan||c.private||c.hookEnabled||c.titleDecision?.review||c.titleDecision?.code==='duplicate'||
    c.narrative?.episode==='call-answer'||c.narrative?.ending||c.narrative?.sequence||c.narrative?.narrated||
    c.narrative?.gaps?.some(g=>g.kind==='audio')||rows.length<2||rows.length!==c.captions.length||
    !Array.isArray(lines)||!lines.length||!rows.every(r=>usable(r,false)))return;
 const nearby=lines.filter(r=>r&&r.end>c.start-14&&r.start<c.end+14).sort((a,b)=>a.start-b.start);
 if(nearby.some(r=>!Number.isFinite(r.start)||!Number.isFinite(r.end)||r.end<=r.start))return;
 const before=nearby.filter(r=>r.end<=c.start+epsilon),after=nearby.filter(r=>r.start>=c.end-epsilon);
 const body=sentences(rows);
 if(!body.length||body.at(-1).last!==rows.at(-1))return;
 const lead=[],tail=[];
 for(let i=before.length-1;i>=0;i--){
  const prev=before[i];
  if(prev.start<0||prev.start<c.start-14||!usable(prev,true)||!joined(prev,lead[0]||rows[0])||stop.test(clean(prev.text)))break;
  lead.unshift(prev);
 }
 for(const next of after){
  if(next.end>duration||next.end>c.end+14||!usable(next,true)||!joined(tail.at(-1)||rows.at(-1),next)||stop.test(clean(next.text)))break;
  tail.push(next);
 }
 const prefix=sentences(lead),suffix=sentences(tail);
 const turns=[...prefix,...body,...suffix],edge=prefix.length+body.length-1;
 const handmade=c.narrative?.episode==='handmade';
 const choice=handmade?placement(turns,prefix.length,edge):correction(turns);
 if(!choice)return;
 const {first,last,turn,reason}=choice;
 if(turn.first.start<c.start-epsilon||turn.last.end>c.end+epsilon&&!handmade||
    turns.slice(first,last+1).some(r=>stop.test(r.text)))return;
 const a=turns[first].first,b=turns[last].last;
 let start=c.start,end=c.end;
 // Only remove an unrelated lead after a distinct conversational reset.
 // Never discard a held reaction or an unexplained continuation.
 if(first<prefix.length){
  if(prefix.at(-1).last!==lead.at(-1))return;
  start=a.start;
 }
 else if(first>prefix.length){
  const prev=turns[first-1].last;
  if(!request.test(turns[first].text)||a.start-prev.end<.7||a.start-c.start>6)return;
  start=a.start;
 }
 if(last>edge)end=b.end;
 else if(last<edge){
  const rest=turns.slice(last+1,edge+1);
  const next=rest[0].first;
  if(!stop.test(rest[0].text)||next.start-b.end<.55||rest.some(q=>shared(q.text,turn.text)))return;
  end=b.end+Math.min(.36,(next.start-b.end)/2);
 }
 const trimming=start>c.start||end<c.end;
 if(start===c.start&&end===c.end||c.peak<start||c.peak>=end||
    trimming&&(!Number.isFinite(c.peak)||c.laughCut||c.laughEnd||c.narrative?.laughter||
     rows.some(r=>(r.start<start||r.end>end)&&(r.laugh||r.gapAfter||!usable(r,true))))||
    c.narrative?.beats?.some(b=>b.start<start-epsilon||b.end>end+epsilon)||
    !c.vodEditDuration&&end-start>90||blocked({start,end})||privacyRisk(nearby,{start,end}))return;
 const segments=validated([{start,end}],start,end,c);
 if(!segments)return;
 const captions=[...lead,...rows,...tail].filter(r=>r.start>=start-epsilon&&r.end<=end+epsilon);
 if(!captions.length||privacyRisk(captions,{start,end})||captions.some((r,i)=>i&&
    !joined(captions[i-1],r,handmade&&r.end<=c.end+epsilon&&captions[i-1].start>=c.start-epsilon)))return;
 const following=nearby.find(r=>r.start>=end-epsilon);
 if(end>c.end&&following&&following.start-end<.5&&
    /^(?:but|except|unless|although|actually|i mean|no wait|just kidding)\b/i.test(following.text))return;
 // A missing caption, overlapping ASR cue or chapter edge must not become
 // a hole in the new edit, even if a different cue supplies the same words.
 if(nearby.some(r=>r.end>start+epsilon&&r.start<end-epsilon&&(
    guarded(r)||r.start<start-epsilon||r.end>end+epsilon||
    r.chapterStart&&r.start>start+epsilon||r.chapterEnd&&r.end<end-epsilon||
    Array.isArray(r.words)&&r.words.some(w=>guarded(w)||w.start<start-epsilon||w.end>end+epsilon)||
    (r.start<c.start-epsilon||r.end>c.end+epsilon)&&!captions.includes(r))))return;
 return {changes:{start,end,captions,segments,checkBeforeUse:true},
  plan:{chapter:'exchange',reason,extra:start<c.start||end>c.end,cuts:0,
   turnAt:turn.first.start-start,turnDuration:turn.last.end-turn.first.start}};
}
module.exports={plan};
