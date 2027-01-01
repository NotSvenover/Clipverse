'use strict';
// A long-distance match needs a concrete signature on BOTH sides. The
// intermediate milestone can be smaller than the goal. Never write a
// caption claiming that the original prediction came true.
const goal=/\b(\d+(?:\.\d+)?)\s*(thousand|million|billion|k|m|b)?\s+(views?|likes?|subscribers?|followers?|points?|wins?|kills?|goals?)\b/i;
const topic=/\b(tiktok|short|reel|video|post|channel|stream|match|game|challenge|tournament)\b/;
const prediction=/\b(?:going to|gonna|will|i bet|i predict|im aiming for|my goal is|need to hit)\b/;
const progress=/\b(?:already at|just (?:got|passed|hit|reached)|we (?:got|hit|passed|reached)|now at|finally (?:at|hit)|its at|we are at|were at)\b/;
const reaction=/\b(?:oh my (?:god|gosh)|no way|holy|what the|lets go|unbelievable|are you serious)\b/;
const next=/\b(?:different|another|other|second|new|next) (?:tiktok|short|video|reel|post|challenge|game|match)\b/;
const end=r=>/[.?!]["']?$/.test(r?.text?.trim());
const amount=/\b(?:\d+|a|one|two|three|four|five|ten|hundred)\s*(?:mill?|thousand|million|billion|k|m|b|hundred|points?|wins?|goals?|kills?)\b/i;
function metric(r){
 const m=goal.exec(r.text);
 if(!m)return;
 const scale={thousand:1e3,million:1e6,billion:1e9,k:1e3,m:1e6,b:1e9};
 const number=Number(m[1])*(scale[m[2]?.toLowerCase()]||1);
 if(number>0&&Number.isSafeInteger(number))return number+' '+m[3].toLowerCase().replace(/s$/,'');
}
function* callbacks(rows){
 const goals=new Map();
 for(const [i,r] of rows.entries()){
  if(/\b(?:switching to|moving on to|posting|uploading|lets try|making) (?:a |the )?(?:different|another|second|new|next) (?:tiktok|short|video|reel|post|challenge|game|match)\b/.test(r.key))goals.clear();
  const key=metric(r);
  if(!key||!end(r)||r.text.trim().endsWith('?'))continue;
  const subject=topic.exec(r.key)?.[1];
  const prior=goals.get(key);
  // An exact result may itself repeat the target, without a second
  // prediction. Require an independent spoken reaction on that outcome.
  if(prior&&prior.subject===subject&&progress.test(r.key)&&!prediction.test(r.key)&&
     !/\b(?:not|almost|if|unless|would|could|maybe)\b/.test(r.key)&&
     r.start-rows[prior.last].end>12&&rows[i+1]?.start-r.end<3&&
     reaction.test(rows[i+1].key)&&end(rows[i+1])){
   yield {type:'targetReturn',parts:[[prior.i,prior.last],[i,i+1]],beat:i,name:rows[prior.i].text,linked:true};
   goals.delete(key);
   continue;
  }
  if(subject&&prediction.test(r.key)&&!/\b(?:not|never|wont|isnt|cant|if|unless)\b/.test(r.key)&&
     !(prior?.subject===subject&&/\b(?:remember|told you|called it|still)\b/.test(r.key))){
   const last=rows[i+1]?.start-r.end<1&&/^(?:mark my words|remember (?:this|that)|watch this)$/.test(rows[i+1].key)?i+1:i;
   goals.set(key,{i,last,subject});
   continue;
  }
  const earlier=prior;
  if(!earlier||r.start-rows[earlier.last].end<12||subject&&subject!==earlier.subject||
     !/\b(?:this|that|we|i|it|told you|called it)\b/.test(r.key))continue;
  // Look back from the repeated target. A bare "we did it" is ambiguous.
  let beat=-1,exclaim=-1,context=-1;
  for(let n=i-1;n>earlier.last&&r.start-rows[n].end<=28;n--){
   const q=rows[n];
   if(next.test(q.key)||q.chapterEnd)break;
   if(q.key.split(' ').includes(earlier.subject))context=n;
   if(beat<0&&progress.test(q.key)&&(amount.test(q.text)||metric(q))&&!/\b(?:dollars?|bucks|euros?)\b/.test(q.key)&&
      (!metric(q)||metric(q).split(' ')[1]===key.split(' ')[1])&&
      !/\b(?:if|maybe|almost|not|unless|would|could)\b/.test(q.key)&&!q.text.includes('?'))beat=n;
   if(beat>=0&&n<beat&&rows[beat].start-q.end<3&&reaction.test(q.key))exclaim=n;
  }
  if(beat<0||context<0&&subject!==earlier.subject||r.start-rows[beat].end>6||
     /\b(?:not|never|wont|isnt|cant)\b/.test(r.key))continue;
  const parts=[[earlier.i,earlier.last]];
  // When the speaker is watching a counter, show the approach before
  // the reaction. Only include a complete sentence about the same number.
  const milestone=amount.exec(rows[beat].text)?.[0].toLowerCase();
  for(let n=beat-1;milestone&&n>earlier.last&&rows[beat].start-rows[n].start<24;n--){
   const cue=rows[n];
   if(next.test(cue.key)||cue.chapterEnd)break;
   if(!/\b(?:about to|almost|close to|away from)\b/.test(cue.key)||!cue.text.toLowerCase().includes(milestone))continue;
   const last=end(cue)?n:n+1;
   if(end(rows[last])&&rows[last].end-cue.start<9&&rows[exclaim>=0?exclaim:beat].start-rows[last].end>1)parts.push([n,last]);
   break;
  }
  if(exclaim>=0&&rows[beat].start-rows[exclaim].end>1.3)parts.push([exclaim,exclaim,.25,.45]);
  const from=exclaim>=0&&parts.at(-1)[0]!==exclaim?exclaim:beat;
  if(r.start-rows[beat].end>1.3)parts.push([from,beat],[i,i]);
  else parts.push([from,i]);
  yield {type:'targetReturn',parts,beat,name:rows[earlier.i].text,linked:true};
  goals.delete(key);
 }
}
// A self-contained request followed by an explicit price, a reaction and
// (when present) a changed offer. Keep the final consent or refusal intact.
const favor=/\b(repost|share|donate|gift|follow|promote|play|join|help|pay|buy|sign|trade|sell)\b/;
const price=/\b(?:equity|dollars?|gifted|cash|percent|bucks|money|pay me|owe me|a mil)\b|[$%]/i;
// A reply can turn a valuation into a joke by keeping the number and
// changing the unit. It is a counteroffer, never a confirmed sale.
function counterpoint(rows,from,action){
 if(from<0)return;
 const value=/\bworth\s+(?:like |about |around )?\$?(\d+(?:\.\d+)?)\s*(thousand|mill?|million|billion|k|m|b)\b/i.exec(rows[from].text);
 if(!value||!price.test(rows[from].text))return;
 const last=end(rows[from])?from:from+1,reply=rows[last+1];
 if(!end(rows[last])||!end(reply)||reply.start-rows[last].end>3||
    !reply.key.split(' ').includes(action)||!/(?:will|gonna|can) (?:get|give|bring) you\b/.test(reply.key))return;
 const number=metric({text:value[1]+' '+value[2].replace(/^mill?$/i,'million')+' views'});
 if(number&&number===metric(reply))return [from,last+1];
}
function* exchanges(rows){
 const at=i=>rows[i]?.key||'';
 for(const [i,r] of rows.entries()){
  const find=(from,seconds,pattern)=>{
   if(from<0)return -1;
   for(let j=from+1;j<rows.length&&rows[j].start-rows[from].end<seconds;j++){
    if(next.test(at(j))||rows[j].chapterStart)break;
    if(pattern.test(at(j)))return j;
   }
   return -1;
  };
  if(/\b(?:ill|i will|i can)\b.+\bif you\b/.test(r.key)&&favor.test(r.key)){
   const ask=find(i,4,/^(?:what|how much|how do)/);
   if(ask!==i+1||!rows[ask].text.includes('?'))continue;
   const cost=ask+1;
   if(!price.test(rows[cost]?.text||'')||rows[cost].start-rows[ask].end>5)continue;
   const shock=find(cost,3,reaction);
   if(shock!==cost+1)continue;
   const parts=rows[cost].start-rows[ask].end>1.4?[[i,ask,.35],[cost,shock,.2,.4]]:[[i,shock]];
   const value=find(shock,16,/\bworth\b/);
   const comeback=counterpoint(rows,value,favor.exec(r.key)[1]);
   if(comeback&&rows[value].start>rows[shock].end+1){
    yield {type:'favorPrice',name:r.text,beat:cost,parts:[...parts,comeback]};
    continue;
   }
   const reject=find(shock,45,/\b(?:not giving|not paying|no deal|no chance|never paying|not doing that)\b/);
   const agree=find(reject,9,/\b(?:ill|i will|i can|you got it|deal)\b/);
   if(agree>reject&&at(agree).split(' ').includes(favor.exec(r.key)[1])&&
     reject>shock+1&&price.test(rows[reject-1].text)&&rows[reject-1].start>rows[shock].end+1){
    const from=/\b(?:how about|what about)$/.test(at(reject-2))?reject-2:reject-1;
    // ASR often splits an immediate repeated acceptance before its
    // final syllable. Keep the whole reply if it confirms the same offer.
    const tail=at(agree+1).includes(favor.exec(r.key)[1])&&/^ill\b/.test(at(agree+1))&&
      rows[agree+1].start-rows[agree].end<.5?agree+1:agree;
    parts.push([from,tail]);
   }
   yield {type:'favorPrice',name:r.text,beat:cost,parts};
  }
  if(/\b(?:im trying to|i want to|we want to|my goal is|i need to)\b.*\b(?:record|beat|win|most viewed)\b/.test(r.key)){
   const ask=find(i,8,/\b(?:could you|can you|will you|would you)\b/);
   if(ask<0||!rows[ask].text.includes('?'))continue;
   const challenge=find(ask,14,/\b(?:dont think i can|think i cant|you doubt|you think i wont)\b/);
   if(challenge<0||!rows[challenge].text.includes('?')||!metric(rows[challenge]))continue;
   const denial=challenge+1;
   if(!/^(?:no|not even close|no chance|no way|never)\b/.test(at(denial)))continue;
   const punch=find(denial,10,/\b(?:more|less|better|worse)\b.*\bthan\b/);
   if(punch<0||!end(rows[punch])||!topic.test(r.key)||!at(punch).split(' ').includes(topic.exec(r.key)[1]))continue;
   const bridge=/\b(?:honest|real with you|truth)\b/.test(at(ask+1))&&/^(?:yeah|yes|sure|go ahead)\b/.test(at(ask+2))&&
    ask+2<challenge?ask+2:ask;
   const reason=challenge-1>bridge&&/\b(?:lose|fail|impossible|too hard|wont|cant|never)\b/.test(at(challenge-1))?
    challenge-1:challenge;
   yield {type:'doubtedGoal',name:rows[challenge].text,beat:denial,parts:[[i,bridge],[reason,punch]]};
  }
 }
}
// A chat claim isn't proof. Only tell this story when the streamer comes
// back to the same action and explicitly challenges what chat told them.
function* reports(rows){
 const calls=new Map(),asks=new Map();
 const verbs={reposted:'repost',followed:'follow',donated:'donat',subscribed:'subscrib',shared:'shar'};
 for(const [i,r] of rows.entries()){
  const declined=/^([a-z0-9]{3,22}) (?:just )?(?:declined me|hung up on me|didnt (?:answer|pick up))$/.exec(r.key);
  if(declined&&end(r)&&!/^(?:she|they|bro|someone|chat)$/.test(declined[1])){
   calls.set(declined[1],i);
   asks.delete(declined[1]);
  }
  const start=/^(?:so |hey |yo )?([a-z0-9]{3,22}) (?:im|i am|were|we are|i was|i need|can you|could you)\b/.exec(r.key);
  if(start&&calls.has(start[1])&&r.start-rows[calls.get(start[1])].end>1){
   for(let j=i;j<rows.length&&rows[j].end-r.start<14;j++){
    const text=rows.slice(i,j+1).map(q=>q.key).join(' ');
    if(!end(rows[j])||!/\b(?:can you|could you|would you|you could|please)\b/.test(text))continue;
    const action=Object.values(verbs).find(v=>text.split(' ').some(w=>w===v||w===v+'e'));
    if(action){asks.set(start[1],{a:i,b:j,action,call:calls.get(start[1])});break;}
   }
  }
  const report=/^([a-z0-9]{3,22}) (reposted|followed|donated|subscribed|shared)$/.exec(r.key);
  if(!report||!r.text.trim().endsWith('?'))continue;
  const [claim,name,verb]=report,ask=asks.get(name);
  if(!ask||ask.action!==verbs[verb]||ask.b>=i||r.start-rows[ask.b].end<3)continue;
  let echo=-1;
  for(let n=i+1;n<rows.length&&rows[n].start-r.end<45;n++){
   const line=rows[n];
   if(line.key.endsWith(' '+claim)&&reaction.test(line.key)&&line.start-r.end<7)echo=n;
   if(echo<0||!/\b(?:lying to me|lied to me|trolling me|tricked me|made that up)\b/.test(line.key)||
      !line.key.split(' ').some(w=>w.startsWith(ask.action))||!end(line))continue;
   if(echo+1>=n||line.start-rows[echo].end<=1)break;
   const last=rows[echo+1].end-rows[echo].end<2&&reaction.test(rows[echo+1].key)?echo+1:echo;
   if(last>=n||!end(rows[last]))break;
   const callEnd=rows[ask.call+1].start-rows[ask.call].end<1&&reaction.test(rows[ask.call+1].key)?ask.call+1:ask.call;
   yield {type:'chatClaim',parts:[[ask.call,callEnd],[ask.a,ask.b],[i,last],[n,n,.35]],beat:n,
    linked:true,name:r.text};
   asks.delete(name);
   break;
  }
 }
}
// A deletion scare has to include the speaker's own retraction. Preserve
// the mistake and its explanation. Do not join speculation from chat or
// omit a correction, a subject change or another person's disagreement.
function* retractions(rows){
 const claim=/^(?:(?:wait|no|oh no|guys|bro) )?i (?:just |accidentally )?deleted (?:the|my|our|that) (tiktok|video|post|reel|short)$/;
 const mistake=/^i (?:thought i was|was only|was just) deleting (?:a|the|one|that) (?:reply|comment)$/;
 const reveal=/^(?:(?:ha|haha|hahaha|nah|guys|chat|bro) )*(?:get (?:trolled|troll|pranked)|i (?:was |am )?(?:just )?(?:trolling|joking|kidding)|i didnt (?:actually )?delete it)$/;
 const echo=/^(?:wait )?(?:no way |i cant believe )?i (?:just )?deleted it$/;
 for(const [i,r] of rows.entries()){
  const m=claim.exec(r.key);
  if(!m||r.text.includes('?'))continue;
  const from=rows[i-1]?.key==='delete'&&r.start-rows[i-1].end<1?i-1:i;
  let j=i+1;
  if(/^(?:no|oh no|no way)$/.test(rows[j]?.key))j++;
  if(!mistake.test(rows[j]?.key)||rows[j].text.includes('?')||rows[j].end-r.end>10)continue;
  const reason=j,parts=[[from,i,.44,.22]];
  if(rows[i+1].start-r.end>1)parts.push([i+1,reason,.39,.45]);
  else parts[0][1]=reason;
  j++;
  if(echo.test(rows[j]?.key))j++;
  const stakes=/^(?:that|this|it) was (?:gonna|going to) be (?:the|my|our) (?:most viewed|biggest|most popular) (tiktok|post|video|reel|short)(?: of all time| ever)?$/.exec(rows[j]?.key);
  if(stakes){
   if(m[1]!==stakes[1]||rows[j].text.includes('?'))continue;
   const last=echo.test(rows[j+1]?.key)?j+1:j;
   if(rows[j].start-rows[reason].end>1)parts.push([j,last,.28,.32]);
   else if(j===reason+1)parts.at(-1)[1]=last;
   else continue;
   j=last+1;
  }
  const reply=rows[j];
  if(!reply||!reveal.test(reply.key)||!end(reply)||reply.text.includes('?')||
    reply.end-r.start>45||reply.end-r.start<5||
    rows.slice(from,j+1).some(q=>q.checkText||q.estimated||!(q.quality>=.7)))continue;
  // Speaker labels are optional and may appear on individual words.
  const speakers=new Set();
  for(let k=from;k<=j;k++){
   const cue=rows[k];
   if(cue.speaker!=null)speakers.add(cue.speaker);
   if(Array.isArray(cue.words))for(const word of cue.words)if(word?.speaker!=null)speakers.add(word.speaker);
  }
  if(speakers.size>1)continue;
  // A correction can follow a short reaction or span two ASR cues.
  const after=[];
  for(let k=j+1;k<rows.length&&rows[k].start-reply.end<3;k++)after.push(rows[k].key);
  if(/\b(?:wait|actually|but|did delete|serious|deleted|(?:not|wasnt) (?:joking|kidding|trolling))\b/.test(after.join(' ')))continue;
  const gap=reply.start-rows[parts.at(-1)[1]].end;
  if(gap>1.3)parts.push([j,j,2.2,Math.min(2,gap*.38)]);
  else if(j===parts.at(-1)[1]+1){parts.at(-1)[1]=j;parts.at(-1)[2]=2.2}
  else continue;
  if(parts.length>1)yield {type:'retractedPost',parts,beat:j,name:r.text};
 }
}
// Compare the amount AND the unit. Do not equate time spent on a game,
// a prediction, or a different player's attempt with time in the room.
function timeKey(key){
 const m=/^(?:(?:thats|after|you lasted|you made it) )?(\d+|[a-z]+(?: [a-z]+)?) (minute|hour|day)s?(?: (?:straight|in a row|on (?:a|the) dot))?$/.exec(key);
 if(!m)return;
 const small='zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
 const tens='twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
 const [a,b]=m[1].split(' ');
 const n=tens.includes(a)?(tens.indexOf(a)+2)*10+(b?small.indexOf(b):0):Number(a)||small.indexOf(a);
 if(n>0&&(!b||tens.includes(a)&&small.indexOf(b)>0&&small.indexOf(b)<10))return n+' '+m[2];
}
function rewind(rows,first,ask,beat,i,reset){
 const key=timeKey(rows[i].key);
 if(!key)return;
 const question=rows.slice(i+1,i+55).findIndex(q=>q.start<rows[i].end+80&&
  /^how long (?:was i|were we|have i been|have we been) (?:really |actually )?(?:in (?:there|here|the room)|inside|locked (?:in|up))$/.test(q.key));
 if(question<0)return;
 const k=i+1+question,q=rows[k],answer=rows[k+1];
 if(!q||!answer||!q.text.trim().endsWith('?')||q.end-q.start>3||answer.start-q.end>1.6||
    !end(answer)||answer.text.includes('?')||timeKey(answer.key)!==key)return;
 const before=rows.slice(Math.max(first-15,0),first);
 const start=before.findLastIndex(r=>/^(?:please |just )?(?:open|unlock) (?:the |that )?(?:door|gate)$|^let (?:me|us|him|her|them) out$/.test(r.key));
 if(start<0)return;
 const door=first-before.length+start;
 const count=before.findLastIndex(r=>/^(?:four |4 )?(?:three|3) (?:two|2)\b/.test(r.key));
 if(count<=start||rows[first].start-rows[door].start>30||rows[first].start-before[count].end>8||
    rows.slice(door,k+2).some(r=>reset.test(r.key)||/\b(?:different|another|second|new|next) (?:attempt|game|room|challenge)\b/.test(r.key)))return;
 // A noisy stream may put an unrelated shout in the countdown cue.
 // Use only timed words with a measurable gap, never a guessed split.
 const j=first-before.length+count,clock=rows[j];
 const words=clock.words;
 if(!Array.isArray(words)||words.some(w=>!w||typeof w.text!=='string'||w.estimated||w.private||w.sensitive||w.locked||w.manual||w.blocked||w.privacyReview))return;
 const stop=words.findIndex(w=>/^(two|2)\b/i.test(w.text));
 if(stop<1)return;
 const tail=words[stop+1],last=words[stop];
 const one=tail&&/^(one|1)\b/i.test(tail.text);
 const pause=words[stop+1+Number(!!one)],final=one?tail:last;
 if(pause&&!(pause.start-final.end>=.26)||words.some(w=>w.start<=final.start&&w.checkText))return;
 if(!/^(?:(?:four|4) )?(?:three|3) (?:two|2)$/.test(words.slice(0,stop+1).map(w=>w.text.toLowerCase().replace(/[^a-z0-9]/g,'')).join(' ')))return;
 const parts=[[door,door,.12,.16],[j,j,.12,.15],[first,first,.21,1.3]];
 // Preserve a specific reaction before the first expression of doubt.
 if(ask>first+1)parts.push([ask-1,ask,.06,.02]);
 else parts[2][1]=ask;
 parts.push([beat,beat,.15,.06],[k,k,.08,.08],[k+1,k+1,0,.24]);
 const at=parts.length-2;
 return {type:'challengeRewind',name:q.text,beat,parts,order:[at,at+1,...parts.slice(0,at).map((_,k)=>k)],
  trim:pause?{index:j,words:words.slice(0,stop+1+Number(!!one)),end:final.end}:null};
}
// Work backwards from a spoken result. A celebration on its own (or an
// unrelated countdown on screen) is not evidence that a challenge ended.
function* milestones(rows){
 const win=/^(?:you|we) (?:finally )?(?:did it|made it|finished it|won)$/;
 const duration=/^(?:(?:thats|after|you lasted|you made it) )?(?:[1-9]\d{0,3}|(?:one|two|three|four|five|six|seven|eight|nine|ten|twelve|fifteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred)(?: (?:one|two|three|four|five|six|seven|eight|nine))?) (?:minutes?|hours?|days?)(?: (?:straight|in a row|on (?:a|the) dot))?$/;
 const reset=/\b(?:actually not|just kidding|just joking|prank|different challenge|just playing|trolling|not really|almost|if you|you didnt|we didnt|you failed|i lied|you lied)\b/;
 for(const [i,r] of rows.entries()){
  if(i<1||!duration.test(r.key)||!end(r))continue;
  const firstLine=rows[i-1];
  if(/^how long (?:was|were|did|have|has)\b/.test(firstLine.key)&&firstLine.text.trim().endsWith('?')){
   // The number is a quote, never a metric to store as verified analytics.
   const [count,yes,reaction,extra,reply]=rows.slice(i+1,i+6);
   if(!reaction||reaction.end-firstLine.start>18||
      !/\b\d+(?: (?:\d{3}|thousand|million|k))? (?:viewers|people watching)\b/.test(count.key)||
      /\b(?:if|will|could|would|not|never|want|need|imagine|goal|fake|bots)\b/.test(count.key)||
      !/^(?:yes|yeah|yep|correct|thats right)$/.test(yes.key)||yes.text.trim().endsWith('?')||
      !/^(?:what|no way|oh my|holy|are you serious)\b/.test(reaction.key)||!end(reaction))continue;
   const more=extra&&reply&&reply.end-reaction.end<6&&
    /\bmore on (?:youtube|twitch|tiktok|kick)\b/.test(extra.key)&&
    /\b(?:watching|viewers|no way|oh my)\b/.test(reply.key)&&end(reply);
   if(!rows.slice(i+1,i+6).some(q=>reset.test(q.key)||/\b(?:bots|fake|wrong count)\b/.test(q.key)))
    yield {type:'audienceReveal',name:firstLine.text,beat:i+3,parts:[[i-1,i+(more?5:3),.2,.18]]};
   continue;
  }
  if(i<3||!win.test(firstLine.key)||!end(firstLine))continue;
  const beat=i-2,realization=rows[beat];
  if(!/\b(?:actually|for real|really|no way|cant believe)\b/.test(realization.key)||
     !end(realization)||r.end-realization.start>9)continue;
  const start=Math.max(0,i-34);
  const window=rows.slice(start,i+1);
  const doubt=window.findLastIndex((q,k)=>k<window.length-3&&
   /\b(?:say on god|are you serious|are you sure|is it really|tell me youre not|youre kidding|you swear)\b/.test(q.key)&&end(q));
  if(doubt<1)continue;
  const opening=window.findIndex((q,k)=>k<doubt&&
   /^(?:happy new year|congratulations|congrats|welcome back|times up|youre free|its over)\b/.test(q.key)&&end(q)&&
   window[doubt].start-q.start<=16);
  if(opening<0)continue;
  const first=start+opening,ask=start+doubt,gap=realization.start-rows[ask].end;
  if(gap<2||gap>25||ask+1===beat||r.end-rows[first].start>45)continue;
  // Keep the immediate question AND its short answer, never the question alone.
  const q=rows[i+1],a=rows[i+2];
  const reply=q&&a&&q.start-r.end<1&&a.start-q.end<1&&a.end-r.end<=5&&
   /^(?:do i|did i|am i|was i|did we|are we)\b/.test(q.key)&&q.text.trim().endsWith('?')&&
   /^(?:yes|yeah|no|you (?:do|did|are|were)|we (?:are|did))\b/.test(a.key)&&end(a);
  const last=reply?i+2:i;
  if(rows.slice(first,last+1).some(q=>reset.test(q.key))||
     rows[first].key.startsWith('happy new year')&&!/\bnew years?\b/.test(rows[ask].key))continue;
  yield {type:'challengeEnd',name:rows[first].text,beat,parts:[[first,ask,.1,1.65],[beat,last,.24,.18]],
   alternative:rewind(rows,first,ask,beat,i,reset)};
 }
}
// A substitute guest is only a payoff if the replacement is proposed,
// called back and responds. A generic shout of "surprise" is insufficient.
function* surprises(rows){
 const plan=/\b(?:i|we) (?:threw|planned|organized|set up|got|made|bought)\b.*\b(?:party|surprise|present|gift|cake)\b/;
 for(const [i,row] of rows.entries()){
  if(!plan.test(row.key)||!end(row))continue;
  const scene=rows.slice(i,i+21);
  const ask=scene[1];
  if(!ask||!ask.text.trim().endsWith('?')||!/(?:who else|anyone else) can (?:we|i) (?:give|invite|surprise|bring)\b/.test(ask.key))continue;
  const leave=scene.findIndex((r,k)=>k>1&&/\bgo (?:downstairs|outside|out|back down)$/.test(r.key));
  const call=scene.findIndex((r,k)=>k>leave&&/\bcome (?:back |on )?(?:in|up|inside|upstairs)$/.test(r.key));
  const reveal=scene.findIndex((r,k)=>k>call&&/^surprise$/.test(r.key));
  const answer=scene[reveal+1];
  if(leave<3||call<=leave+1||reveal<=call||!answer||answer.end-row.start>50||answer.start-scene[reveal].end>2||
     !/\b(?:for me|my party|you did this)\b/.test(answer.key)||!end(answer)||
     scene.slice(0,reveal+2).some(q=>/\b(?:dont|do not|never mind|cancel|just kidding|not for|different party|instead of)\b/.test(q.key)))continue;
  yield {type:'newGuest',name:row.text,beat:i+reveal,parts:[
   [i,i+1,.12,.25],[i+leave,i+leave,.25,.18],[i+call,i+reveal+1,.65,.18]]};
 }
}
// A speaker qualifies "my first one" as "my first FULL one". Let the
// audience's correction and the speaker's own answer close the exchange.
function* counts(rows){
 for(const [i,q] of rows.entries()){
  const m=/^how many ([a-z]{3,18})s (?:have you|did you) (?:eat|eaten|drink|had|have|finish|finished)$/.exec(q.key);
  if(!m||!q.text.trim().endsWith('?')||!/^((its|this is) )?my first (one|[a-z]+)$/.test(rows[i+1]?.key)||
     !rows[i+1].key.endsWith(' one')&&!rows[i+1].key.endsWith(' '+m[1])||rows[i+1].start-q.end>1.5)continue;
  const run=rows.slice(i,i+18),noun=m[1];
  const excuse=run.findIndex((r,k)=>k>=2&&r.key.split(' ').includes(noun)&&/\b(?:didnt|did not) (?:eat|drink|finish|have) (?:the whole|all)\b/.test(r.key));
  if(excuse<0)continue;
  const full=run.findIndex((r,k)=>k>excuse&&k<=excuse+3&&(' '+r.key+' ').includes(' my first full '+noun+' '));
  if(full<0)continue;
  const reply=run.findIndex((r,k)=>k>full&&/^so you (ate|drank|had|finished) (a|one) /.test(r.key)&&r.key.endsWith(' '+noun+' and a half'));
  if(reply<0)continue;
  const finish=run.findIndex((r,k)=>k>reply&&k<=reply+2&&/\b(?:not (?:even |that )?bad|fair enough|you got me)$/.test(r.key)&&end(r));
  if(finish<0||run[finish].end-q.start>68||run.slice(0,finish+1).some(r=>/\b(?:i lied|kidding|different|another question|just joking)\b/.test(r.key)))continue;
  yield {type:'countCorrection',name:q.text,beat:i+reply,parts:[
   [i,i+1,.24,.14],[i+excuse,i+full,.2,.08],[i+reply,i+finish,.18,.23]]};
 }
}
module.exports={callbacks,exchanges,reports,retractions,milestones,surprises,counts};
