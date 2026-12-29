'use strict';
// Detect opinions with a contradictory verdict, and audience corrections
// that can be checked against the speaker's own numbers. Never use a
// viewer clip title, a creator name or a view count as transcript evidence.
const terminal=r=>/[.!?]["'’”]?$/.test(r?.text?.trim()||'');
const reject=/\b(?:ad break|sponsor|next (?:one|item|up|operator|player)|switching to|moving on|talking about someone else)\b/;
const rating=/^(?:but|yet|still|however|even so|and yet)\b.*\b(?:s tier|top tier|best in the game|ten out of ten|10 out of 10|number one|the best)\b/;
const dislike=/\b(?:hate|hated|despise|cant stand|worst|dumbest|delete[ds]?|remove[ds]?|ban(?:ned)?)\b/;
const reason=/\b(?:because|you dont need|you can just|makes it|the problem|the whole point|the beautiful thing|ruins? the|doesnt even)\b/;
const label=/\b(title|caption|scoreboard|goal|counter|price|rating)\b/;
const original=/\b(?:originally|original|supposed to (?:say|be)|used to (?:say|be)|before they changed it)\b/;
const numbers=s=>[...s.matchAll(/\b\d{1,5}\b/g)].map(m=>Number(m[0]));
const contains=(s,w)=>s.split(' ').includes(w);
const solo=/\bsolo (?:q|queue|qing|queuing|queueing|ranked)\b/;
const team=/\b(?:in (?:a|the|my) (?:\w+ )?(?:stack|team|squad)|with (?:friends|a team))\b/;
const tier=t=>t.match(/\b([sabcdef]) tier\b/)?.[1];
// Compare the same pick in two distinct game modes. The explanation is
// required on both sides, so an arbitrary run of letter grades cannot pass.
function* teamContrast(rows){
 for(let i=1;i<rows.length;i++){
  const high=rows[i-1],low=rows[i];
  if(!team.test(high.key)||!solo.test(low.key)||!terminal(high)||!terminal(low)||
     !/^[sa]$/.test(tier(high.key))||!/^[def]$/.test(tier(low.key))||low.start-high.end>1.5)continue;
  for(let a=i-2;a>=0&&low.start-rows[a].start<28;a--){
   const first=rows[a];
   if(!solo.test(first.key)||!/\b(?:teammates?|randoms?|team mates?)\b/.test(first.key))continue;
   let b=a;
   while(b<i-2&&!terminal(rows[b]))b++;
   if(!terminal(rows[b])||b+1>=i-1)continue;
   const subject=rows[b+1].key.match(/\b(?:playing|using|running|picking|locking in) (\w{3,})\b/)?.[1];
   if(!subject||!terminal(rows[b+1])||!high.key.split(' ').some(w=>w===subject||w===subject+'s'))continue;
   if(!/\b(?:hes|shes|its|theyre|he|she|it|they)\b/.test(low.key)&&!contains(low.key,subject))continue;
   for(let j=i+1;j<rows.length&&rows[j].start-low.end<24;j++){
    if(!solo.test(rows[j].key)||!contains(rows[j].key,subject)||!terminal(rows[j]))continue;
    let tail=j;
    for(let n=j+1;n<rows.length&&rows[n].end-rows[j].start<=12;n++){
     if(team.test(rows[n].key)||reject.test(rows[n].key)||rows[n].start-rows[n-1].end>1.5)break;
     if(terminal(rows[n])&&/\b(?:support|help|teammates?|randoms?|trust)\b/.test(rows[n].key))tail=n;
    }
    if(tail===j||rows.slice(a,tail+1).some(r=>reject.test(r.key)))break;
    const parts=b+1===i-2?[[a,i]]:[[a,b+1],[i-1,i]];
    if(j===i+1)parts.at(-1)[1]=tail;
    else parts.push([j,tail,.25]);
    yield {type:'team',parts,beat:i,name:rows.slice(a,b+1).map(r=>r.text).join(' ')};
    break;
   }
   break;
  }
 }
}
const hundreds='zero one two three four five six seven eight nine'.split(' ');
const numeral=s=>s.replace(/\b(one|two|three|four|five|six|seven|eight|nine) hundred\b/g,(_,n)=>String(hundreds.indexOf(n)*100));
const amount=s=>numeral(s).match(/\b\d{2,5} (?:elo|points|wins|trophies|stars|rating)\b/)?.[0];
// Long effort versus brief success. Keep the requested concession, the
// actual attempt and the loss. Only collapse repeated pleas and reactions.
function* lostMilestone(rows){
 const result=/\b(?:there goes|lost|goodbye|back below|bye bye|so much for)\b/;
 for(let i=1;i<rows.length-1;i++){
  const score=amount(rows[i].key);
  if(!score||!result.test(rows[i].key)||!terminal(rows[i])||!terminal(rows[i+1])||
    !/\b(?:had|held|lasted|kept)\b.*\b(?:second|minute)s?\b/.test(rows[i+1].key)||rows[i+1].start-rows[i].end>2)continue;
  for(let a=i-3;a>=0&&rows[i].start-rows[a].start<95;a--){
   if(!/^(?:i|we) (?:just |finally )*(?:reached|hit|earned|made it to|got to)\b/.test(rows[a].key))continue;
   let b=a;
   while(b<i-2&&!terminal(rows[b]))b++;
   const setup=rows.slice(a,b+1).map(r=>r.key).join(' ');
   if(amount(setup)!==score||!/\b(?:after|took)\b.*\b(?:weeks?|months?|years?|days?)\b/.test(setup))break;
   const scene=rows.slice(a,i+2);
   if(scene.some(r=>reject.test(r.key)||/\b(?:never|didnt|not a loss|did not|almost reached)\b/.test(r.key)))break;
   const plea=b+1;
   if(!terminal(rows[plea])||!/\b(?:please|can we|could we)\b.*\b(?:draw|tie|truce)\b/.test(rows[plea].key))break;
   const action=rows.findIndex((r,k)=>k>plea&&k<i&&/^(?:i|we) (?:just )?(?:offered|sent|requested) (?:it|a draw|the offer)\b/.test(r.key));
   if(action<0||!terminal(rows[action]))break;
   const outcome=rows.findIndex((r,k)=>k>action&&k<i&&/\b(?:loss|lost|defeat|checkmate|resigned|declined)\b/.test(r.key));
   if(outcome<0||!terminal(rows[outcome])||!rows.slice(action,outcome+1).some(r=>/\b(?:draw|tie|truce)\b/.test(r.key)))break;
   const parts=[[a,plea,.35,.21]];
   const stake=rows.findIndex((r,k)=>k>plea&&k<action&&amount(r.key)===score&&/\bneed\b/.test(r.key)&&terminal(r));
   if(stake>plea&&rows[stake].start-rows[plea].end>1.5){
    const please=stake>plea+1&&rows[stake-1].key==='please'&&rows[stake-1].start>rows[plea].end+.6;
    parts.push([please?stake-1:stake,stake,.2]);
   }
   const react=outcome+1;
   const repeat=react<i-1&&terminal(rows[react])&&rows.slice(react+1,i).every(r=>
    r.key.split(' ').every(w=>contains(rows[react].key,w)));
   if(repeat)parts.push([action,react,.25],[i,i+1,.28]);
   else parts.push([action,i+1,.28]);
   yield {type:'milestone',parts,beat:i,name:rows.slice(a,b+1).map(r=>r.text).join(' ')};
   break;
  }
 }
}
function* proposals(rows){
 yield* lostMilestone(rows);
 yield* teamContrast(rows);
 for(let i=0;i<rows.length;i++){
  const last=rows[i],k=last.key;
  if(!terminal(last))continue;
  if(rating.test(k)&&!/\b(?:not|never|wouldnt|isnt|isn t|if|unless|no longer)\b/.test(k)){
   // The opener must name its subject. Link an explanation to that same
   // subject and require a second negative verdict immediately before the turn.
   const pre=rows[i-1];
   if(!pre||!terminal(pre)||!dislike.test(pre.key)||last.start-pre.end>2)continue;
   for(let a=i-3;a>=0&&last.start-rows[a].start<65;a--){
    const line=rows[a],claim=line.key.match(/^(.{2,42}?) (?:should|needs? to|has to) (?:just |literally )?(?:be |get )?(?:deleted|removed|banned|nerfed)\b/);
    if(!claim||!terminal(line))continue;
    const topic=claim[1].split(' ').filter(x=>x.length>2&&!/^(he|she|they|him|her|this|that|the|who|you|everyone|these|those|think|honestly|literally|why|just|bro|guy|player|operator|game|one|and|man)$/.test(x)).at(-1);
    if(!topic||/^(?:why|do|if|maybe|what|not|dont)\b/.test(claim[1]))continue;
    const spoken=rows.slice(a,i+1);
    if(spoken.some((r,t)=>reject.test(r.key)||t&&r.start-spoken[t-1].end>4))break;
    const pronoun=/\b(?:hes|shes|its|theyre|he is|she is|it is|they are|him|her|them)\b/.test(k);
    if(!contains(k,topic)&&!pronoun)break;
    const b=rows.findIndex((r,t)=>t>a&&t<i-1&&reason.test(r.key)&&contains(rows.slice(t,Math.min(t+4,i-1)).map(x=>x.key).join(' '),topic));
    if(b<0)break;
    let end=a;
    if(dislike.test(rows[a+1].key)&&terminal(rows[a+1])&&a+1<b)end++;
    // Only collapse a digression at whole-sentence boundaries.
    const parts=b>end+1&&terminal(rows[b-1])&&rows[b].start-rows[end].end>2?
     [[a,end],[b,i,.32]]:[[a,i,.32]];
    yield {type:'rating',parts,beat:i,name:line.text};
    break;
   }
  }
  if(!original.test(k))continue;
  const noun=k.match(label)?.[1],values=numbers(k);
  if(!noun||values.length!==1)continue;
  const expected=values[0];
  for(let n=i-1;n>=0&&last.start-rows[n].end<=14;n--){
   const read=rows[n].key,seen=numbers(read);
   if(seen.length!==1||seen[0]===expected)continue;
   // Same sentence with two readings. Independent confirmation is either
   // the exact difference in the reaction, or a repeated corrected value.
   const shared=read.split(' ').filter(w=>w.length>=4&&contains(k,w)&&!contains('what that this when only said just there they from here have with will about really',w));
   if(!shared.length||!terminal(rows[n]))continue;
   const reply=rows[i+1];
   if(!reply||reply.start-last.end>3||!terminal(reply)||!/\b(?:saying|changed|serious|lost|wrong|thats|kidding|really|what|why|how|you think)\b/.test(reply.key))continue;
   const difference=Math.abs(seen[0]-expected);
   if(!numbers(reply.key).includes(difference)&&!numbers(reply.key).includes(expected))continue;
   let ask,chat;
   for(let a=n-1;a>=0&&rows[n].start-rows[a].end<=30;a--){
    const r=rows[a];
    if(!contains(r.key,noun)||!terminal(r))continue;
    if(/^(?:what|whats|wait|who|why|let me|look at)\b/.test(r.key))ask=a;
    if(/\b(?:chat|everyone|everybody|everyones|everybodys|people|you guys)\b/.test(r.key)&&/\b(?:saying|says|said|check|typing)\b/.test(r.key))chat=a;
   }
   if(chat==null||ask==null||ask<=chat||rows.slice(chat,i+2).some(r=>reject.test(r.key)))continue;
   const tail=rows[i+2];
   // A question that spells out the entire discrepancy can land on its
   // own. A progress update after a pause just explains the same joke.
   // Preserve an immediate retort, a correction or a new score.
   const recap=tail&&tail.start-reply.end>=.65&&/\?["'’”]?$/.test(reply.text.trim())&&
    numbers(reply.key).includes(difference)&&
    /^(?:im|i am|were|we are|i was|we were) (?:only |just )?(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten) (?:wins?|points?|games?|matches?|levels?) (?:away |off )?(?:from|until|to) (?:hitting |reaching )?\d+$/.test(tail.key)&&
    numbers(tail.key).at(-1)===expected;
   const end=!recap&&terminal(tail)&&tail.start-reply.end<2&&numbers(tail.key).includes(expected)?i+2:i+1;
   const parts=chat+1<ask&&rows[ask].start-rows[chat].end>2?[[chat,chat],[ask,end,.3]]:[[chat,end,.3]];
   yield {type:'changed',parts,beat:i,name:rows[ask].text};
   break;
  }
 }
}
module.exports={proposals};
