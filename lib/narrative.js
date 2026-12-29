'use strict';
const {progress}=require('./exchange');

// These are evidence for a draft, never proof of a prize, a winner or a speaker's identity.
const boundary=/\b(?:who.s next|next (?:round|player|video|clip|question|challenge|turn)|moving on|start over|new round|my turn now|sponsor(?:ed)?|promo code|subscribe|phone number|home address|credit card|password|doxx?|thanks for watching)\b/i;
const wager=/\b(?:i bet you|if (?:i|you|we|he|she|they) (?:win|lose|miss|make|beat|fail)|last (?:try|attempt|chance)|winner gets|loser has to|on the line)\b/i;
const choice=/\b(?:you (?:just )?(?:targeted|picked|chose|selected)|i (?:want to|get to|will|can) (?:take|pick|choose|open)|i.ll (?:go with|pick|take|choose)|pick (?:a|one|your)|choose (?:a|one|your))\b/i;
const prompt=/\b(?:what(?:.s| is| was| does| did) (?:in|inside|behind|under|on|your|it|this|that|the)|which (?:one|of|would|do|did)|who (?:wins|gets|would|do|did)|how (?:much|many)|why (?:would|did|do)|can you (?:show|guess|make|beat|solve)|show (?:me|us)|look at (?:this|that)|watch (?:this|me)|open (?:it|the)|turn (?:it|the .+) over)\b/i;
const attempt=/\b(?:let.s (?:go|roll|try)|here we go|mak(?:e|ing) (?:it|that)|give it a shot|go for it|your turn|ready|last shot)\b/i;
const result=/\b(?:(?:i|you|he|she|we|they) (?:just |actually )?(?:won|lost|made it|did it|missed|failed|beat|found it|picked|chose)|it (?:worked|broke|disappeared)|there it is|the answer is|turns out|it says|that.s (?:right|wrong)|correct|incorrect|game over|time.s up)\b/i;
const instruction=/^(?:take|give|pick|return|swap|trade|steal|keep|choose|lose|open|drop|replace|pay|buy|sell|remove|send|draw|switch|pass|read|flip) (?:a |an |the |that |your |my |this |one |all )?\w+/i;
const decision=/\b(?:who|what|which) (?:one |of .{1,20} )?(?:do|did|will|would|are|can|should) (?:you|i|we|they)\b.*\?/i;
const reaction=/\b(?:oh my|no way|holy|damn|wow|i knew it|i can.t believe|that.s (?:crazy|insane|impossible|wild|amazing|hilarious)|are you (?:serious|kidding)|how (?:did|could)|why (?:did|would)|you (?:actually|really|lied|were right|did it)|i (?:thought|was wrong)|i.m (?:dead|done)|what the|i (?:lost|needed|wanted)|i was hoping|you.re (?:a|so|such))\b/i;
const continuation=/^(?:(?:no|yeah|yes|wait|nah|right|oh|bro|damn|really|wow|o+h+)[!?. ,]*$|(?:but|because|you.re|you made|you did|(?:wait,? )?that.s|i lost|let me|give me|can i have|you know|i mean|nah,? i.m)\b)/i;
const endMark=/[!?.]["'’”]?$/;
const phrase=s=>new Set(s.toLowerCase().match(/[a-z]{4,}/g)?.filter(x=>!/^(?:with|that|this|there|right|what|when|your|would|could|have|just|they|know|from|want|going|about|think|like|make|yeah|wait|really|actually|gonna|here|take|them|will|look)$/.test(x)));
const linked=(a,b)=>[...a.words].some(w=>b.words.has(w));
const changed=(a,b)=>a.speaker!=null&&b.speaker!=null&&a.speaker!==b.speaker;
const enabled=o=>o.preset==='viral-streamer'&&!o.humorOnly&&(o.storyMix===true||o.range==='story');
const directive=line=>instruction.test(line.text)&&[...line.words].some(w=>!line.text.toLowerCase().startsWith(w));
const restart=/\b(?:your turn|new attempt|next up|(?:make|take|try) (?:this|another|your) (?:shot|turn|challenge))\b/i;
const addressedTool=/\b(?:jarvis|siri|alexa|copilot|chat ?gpt|gemini|assistant|ai)\b/i;
const operation=/\b(?:type|put|add|remove|play|draw|open|close|move|show|send|change|set|turn|write|switch|display|share|paste|click|delete|hide|replace|find|make|resize)\b/i;
const object=/\b(?:window|tab|song|text|screen|video|file|chat|playlist|volume|picture|image|message|page|game|document|camera|sound|music|background|monitor|browser|button|email|stream|track|light|lights)\b/i;
const request=/\b(?:can you|could you|please|would you|i (?:need|want|asked|told) (?:you|it|the ai) to)\b/i;
const undo=/\b(?:go back|undo (?:it|that|this)|turn (?:it|that) off|stop (?:it|that|playing)|take (?:it|that) (?:back|off|down)|change (?:it|that) back|switch (?:it|that) back|put it back|cancel (?:it|that))\b/i;
const issue=/\b(?:fix (?:it|that)|wrong (?:one|screen|window|tab|song)|not (?:that|this|what i)|why (?:are you|did it)|it.s (?:cut|broken)|too (?:big|small|loud)|i didn.t (?:say|ask))\b/i;
const closed=/\b(?:i.m done|we.re done|thank you|that.s (?:it|enough|better)|never mind|nevermind|much better|all good|that works|perfect)\b/i;
function newTask(lines,i){
 const line=lines[i];
 if(!addressedTool.test(line.text)||line.blocked)return false;
 let setup=line.text;
 for(let j=i+1;j<lines.length&&j<=i+3&&lines[j].start-line.start<7;j++){
  if(lines[j].blocked||lines[j].start-lines[j-1].end>3)break;
  setup+=' '+lines[j].text;
 }
 return request.test(setup)&&operation.test(setup)&&object.test(setup);
}
// A spoken request can be followed by a silent change on screen. Require
// evidence of the problem and a separate attempt to undo it. Do not infer
// that the request succeeded or name the person speaking.
function reversal(group,episodes){
 let task='',assigned,problem,objection,reply,closing;
 const active=episodes&&progress(group[0],30);
 for(const line of group){
  if(line.loopAdjusted||line.repetitionDetected||
     (active?!active(line,!assigned||!problem&&issue.test(line.text)):line.start-group[0].start>50))break;
  if(!assigned){
   task+=' '+line.text;
   if(operation.test(task)&&object.test(task)&&request.test(task))assigned=line;
   continue;
  }
  if(!episodes&&line.start-assigned.end>30&&!reply)break;
  if(!reply){
   if((problem||objection)&&undo.test(line.text)){
    reply=closing=line;
    continue;
   }
   if(issue.test(line.text))problem??=line;
   if(reaction.test(line.text))objection??=line;
   continue;
  }
  if(line.start-closing.end>2.5||line.end-reply.end>8||closed.test(closing.text)||
     !(undo.test(line.text)||closed.test(line.text)))break;
  closing=line;
 }
 if(!reply||!closing||!closed.test(closing.text)&&!problem)return;
 // Only protect a screen when it is part of the actual request. A later
 // mention of a monitor or a request to change the music is insufficient.
 const preserveScreen=/\b(?:text|message|subtitle|caption|screen|display|email|window|tab|page|document|browser)\b/i.test(task);
 return {turn:problem||objection,reply,closing,preserveScreen};
}

const pending=/\b(?:wait (?:until|till|for it)|(?:you|we).?(?:ll|re going to) (?:see|find out)|here.s (?:the thing|what happens)|(?:i.m|we.re) (?:gonna|going to|about to) (?:show|reveal|tell|open)|watch what happens|but first|to be continued|one more thing|coming up|find out (?:soon|later|next))\b/i;
// Some decoders omit punctuation on the last row of an audio block.
// A complete closing phrase plus quiet and a distinctly later task are
// stronger evidence than punctuation alone. Never infer a stop at a live edge.
function heardStop(line,next,levels){
 if(!next||next.start-line.end<2.5||next.manual||line.manual||
    !/\b(?:i.m done|we.re done|thank you|that.s (?:it|enough|better)|never mind|nevermind|all good|that works|perfect|you win|i give up|i was wrong)\s*$/i.test(line.text)||
    !(/^(?:(?:all right|okay|so|alright|now|hey|well)[,!. ]+|(?:what|who|why|which|how|where|when) )/i.test(next.text)||next.blocked))return false;
 const before=levels.slice(Math.max(0,Math.floor(line.end)-1),Math.ceil(line.end));
 const following=levels[Math.ceil(line.end)];
 if(!before.length||!before.every(Number.isFinite)||!Number.isFinite(following))return false;
 return following>=0&&following<.01&&Math.max(...before)>.012&&following*5<Math.max(...before);
}
const dangling=/(?:\.{2,}|…|\b(?:because|but|and then|unless|about to|going to|gonna|so that|as soon as|the reason is)[,.!]?)$/i;

// Missing ASR is not silence. Ignore partial seconds shared with adjacent
// words, and never label a non-silent interval as confirmed speech.
function gapKind(start,end,levels){
 const samples=levels.slice(Math.ceil(start),Math.floor(end));
 if(!samples.length||!samples.every(Number.isFinite))return 'unknown';
 if(samples.every(v=>v<.001))return 'quiet';
 return samples.some(v=>v>.004)?'audio':'unknown';
}
const direct=/(?:\b(?:who|what|where|why|how|when|are|can|did|do|will|would|could)\b[^?!.]{0,28}\byou\b[^?!.]{0,80}|^you [a-z]+(?:[ ,]+[a-z]+){0,3})\?/i;
const comparison=/\byour\b[^?!.]{1,60}\b(?:more|less|than|always|every|again|worse|better)\b/i;
const refusal=/\b(?:i(?:['’]m| am| was| did)|we(?:['’]re| are| were| did)) (?:not|never)\b/i;
const redirects=/\byou(?:['’]re| are| were| did| should| can| have to)\b/i;

// Require the original exchange and a concrete conversational return.
// Merely greeting a stranger or hearing a second voice is not an ending.
function exchange(group,episodes){
 const first=group[0],answer=group[1];
 if(!answer||answer.start-first.end>4||answer.text.endsWith('?'))return;
 const addressed=direct.test(first.text);
 const active=episodes&&progress(first,addressed?18:40);
 for(let k=2;k<group.length&&(active?active(group[k]):group[k].start-first.end<=40);k++){
  const challenge=group[k],next=group[k+1];
  if(pending.test(challenge.text)||restart.test(challenge.text))break;
  if(!next||!direct.test(challenge.text))continue;
  if(!addressed){
   // A check-in after visible activity must be answered by someone else
   // or echoed explicitly. A cut, a raised voice or motion alone is weak.
   if(challenge.movement&&next.start-challenge.end<=2&&
     (changed(first,answer)||/^(?:that['’]s|that is|don['’]t|stop|no)\b/i.test(answer.text))&&
     (linked(challenge,next)||changed(challenge,next)&&/^(?:yes|no|yeah|i am)\b/i.test(next.text))){
    return {turn:answer,question:challenge,reply:next};
   }
   continue;
  }
  if(!episodes&&challenge.start-first.end>18||!challenge.movement&&!changed(answer,challenge))continue;
  for(let j=k+1;j<group.length&&group[j].end-challenge.start<=24;j++){
   const line=group[j],tail=group[j+1];
   if(pending.test(line.text)||restart.test(line.text)||line.start-group[j-1].end>4)break;
   if(!refusal.test(line.text)||!tail||tail.start-line.end>2||pending.test(tail.text)||restart.test(tail.text))continue;
   const pivot=line.text+' '+tail.text;
   const after=pivot.slice(pivot.search(refusal)).split(redirects);
   if(after.length<2)continue;
   const echoed=phrase(after[1]);
   if(![...phrase(after[0])].some(w=>echoed.has(w)))continue;
   // If ASR ran the retort into the next cue, keep the full answer for
   // inspection. The normal sentence and overlap guards still apply.
   const reply=redirects.test(line.text.slice(line.text.search(refusal)))?line:tail;
   const closing=group[group.indexOf(reply)+1];
   return {turn:challenge,reply,closing:closing&&closing.start-reply.end<1&&
     (!endMark.test(reply.text)||linked(reply,closing))?closing:reply};
  }
 }
}

// An extended audio hole can hide the entire action, including its answer.
// Preserve a review location, never a purported reveal or automatic export.
function missingDialogue(lines,duration,motion,levels,laughs,trace){
 let covered=-1;
 for(const hit of laughs){
  if(!(hit.score>=.32&&hit.time>covered&&hit.time<duration))continue;
  const prior=lines.findLast(l=>l.start<=hit.time),next=lines.find(l=>l.start>hit.time);
  if(!prior||prior.blocked||hit.time-prior.end<4||hit.time-prior.end>24)continue;
  let start=Math.max(prior.end,hit.time-20),end=Math.min(next?.start??duration,hit.time+12);
  while(start<hit.time&&!Number.isFinite(levels[Math.floor(start)]))start++;
  while(end>hit.time&&!Number.isFinite(levels[Math.ceil(end)-1]))end--;
  if(end-start<10||end-hit.time<2)continue;
  const range=levels.slice(Math.ceil(start),Math.floor(end));
  if(!range.length||!range.every(Number.isFinite)||range.filter(v=>v>.004).length<range.length*.7)continue;
  const active=motion.slice(Math.ceil(start),Math.floor(end)).filter(v=>v>.055);
  if(active.length<range.length*.5||Math.max(...active)<Math.min(...active)*1.5)continue;
  const beats=[{role:'audio-gap'},{role:'visual-change'},{role:'laughter'}];
  trace.mark({start,end,peak:hit.time,narrative:{beats}},'deferred','speech_missing','context');
  covered=end;
 }
}
function scan(rows,duration,{motion=[],levels=[],audience=[],laughs=[],offset=0,trace,openEnd=false,sequenceRows,reactions,episodes=false}={}){
 const lines=rows.filter(c=>c.text?.trim()&&!c.laugh&&c.start>=0&&c.end<=duration&&c.end>c.start)
  .map(c=>({...c,text:c.text.trim(),words:phrase(c.text),blocked:c.manual||episodes&&c.blocked||boundary.test(c.text)})).sort((a,b)=>a.start-b.start);
 const found=[];
 const edges=sequenceRows?require('./conversation-edges').index(sequenceRows,l=>boundary.test(l.text)):null;
 const tasks=new Set(lines.filter((l,i)=>newTask(lines,i)));
 if(trace&&motion.length&&levels.length)missingDialogue(lines,duration,motion,levels,laughs,trace);
 for(const [i,first] of lines.entries()){
  if(first.blocked||first.loopAdjusted||first.repetitionDetected||first.language==='nl')continue;
  const stakes=wager.test(first.text),chosen=choice.test(first.text);
  const task=tasks.has(first);
  const standard=task||stakes||chosen||prompt.test(first.text);
  const social=!stakes&&!chosen&&(direct.test(first.text)||comparison.test(first.text));
  if(!standard&&!social)continue;
  const group=[first];
  // Speech density varies widely. In automatic offline mode keep looking
  // while the same topic progresses, regardless of caption count or runtime.
  const active=episodes&&progress(first,45);
  for(let j=i+1;j<lines.length&&(episodes||j<=i+100);j++){
   const line=lines[j],prev=group.at(-1),gap=line.start-prev.end;
   if(line.blocked||line.chapterStart||prev.chapterEnd||tasks.has(line)||gap>14||
      line.start-first.start>8&&(wager.test(line.text)||restart.test(line.text)))break;
   if(active){
    if(!active(line,decision.test(line.text)||directive(line)||result.test(line.text)))break;
   }else if(line.end-first.start>120)break;
   const movement=gap>1&&motion.slice(Math.ceil(prev.end),Math.floor(line.start)).some(v=>v>.055);
   const delayed=gap<=12&&reaction.test(line.text)&&
    (result.test(prev.text)||linked(first,line))&&gapKind(prev.end,line.start,levels)==='quiet';
   if(gap>5&&!movement&&!delayed)break;
   group.push({...line,movement});
  }
  const dialogue=task?reversal(group,episodes):social?exchange(group,episodes):undefined;
  if(task&&!dialogue)continue;
  if(!standard&&!dialogue)continue;
  const defer=reason=>trace?.mark({start:first.start,end:dialogue?.closing?.end??group.at(-1).end,peak:dialogue?.turn.start??first.start,
   ...(dialogue?{narrative:{beats:[{role:'setup'},{role:'turn'},{role:'response'}]}}:{})},'deferred',reason,'context',{route:'story'});
  if(group.length<2){defer('missing_turn');continue;}
  // A named answer corroborated by the next speaker or a correction can precede
  // a much later personal callback. A bare exclamation cannot supply the answer.
  let turn,reply,action,question,visual,closing,promise,callback,confirmedLater,decisionActive;
  const setupActive=episodes&&!stakes&&progress(first,30);
  if(dialogue){
   ({turn,reply,question}=dialogue);
   closing=dialogue.closing||reply;
  }
  for(let k=dialogue?group.indexOf(closing)+1:1;!task&&k<group.length;k++){
   const line=group[k],prev=group[k-1],next=group[k+1],text=line.text;
   if(turn&&pending.test(text)&&line.start-(closing||action||turn).end<=2.5){
    promise=line;
    continue;
   }
   if(promise){
    if(line.start-promise.end>18)break;
    if(result.test(text)&&!pending.test(text)&&!text.includes('?')){
     callback=line;promise=undefined;reply=closing=undefined;
    }
    continue;
   }
   if(!turn){
    if(!chosen&&!stakes&&/\?/.test(text)&&!reaction.test(text)&&!linked(first,line)&&
       /^(?:who|what|which|why|how|where|when) /i.test(text))break;
    if(line.movement&&reaction.test(text)&&!stakes){
     visual={start:prev.end,end:line.start};
     turn=visual;reply=closing=line;
     continue;
    }
    if(!stakes&&(setupActive?!setupActive(line):line.start-first.end>30))break;
    if(!endMark.test(text)||text.includes('?')||line.loopAdjusted||line.repetitionDetected)continue;
    const named=!stakes&&next&&line.words.size&&text.length<=64&&linked(line,next)&&
     (changed(line,next)||/^(?:no|it.s not|that.s not|wait|but)\b/i.test(next.text));
    const answer=!stakes&&line.start-first.end<4&&line.words.size&&next&&reaction.test(next.text)&&
     (changed(first,line)||/^(?:it.s |it is |that.s |the |a |an |i.d |i.ll )/i.test(text));
    if(result.test(text)||!stakes&&(directive(line)||named||answer))turn=line;
    continue;
   }
   if(!question&&decision.test(text)&&line.start-turn.end<=9){
    if(episodes)decisionActive=progress({text:[first.text,turn.text,text].join(' '),end:line.end},45);
    question=line;closing=reply=undefined;continue;
   }
   if(question&&!action&&!dialogue){
    if(decisionActive?!decisionActive(line):line.start-question.end>45)break;
    // Rule -> open choice -> concrete decision. A future intention or refusal
    // without an identified object does not close that question.
    if(!/[.!]$/.test(text)||!line.words.size)continue;
    if(!group.slice(Math.max(0,k-6),k).some(p=>linked(p,line))){
     if(directive(line)&&edges?.confirmedChoice(lines,i+k,i+group.length-1)){
      action=line;confirmedLater=true;
     }
     continue;
    }
    if(directive(line)||/\b(?:i (?:chose|picked|took|choose|pick)|i.ll (?:take|go with))\b/i.test(text))action=line;
    continue;
   }
   const outcome=callback||action||turn;
   if(!reply&&(line.start-outcome.end>12||prompt.test(text)&&!reaction.test(text))||
      reply&&line.start-closing.end>4&&!line.movement)break;
   if(reaction.test(text)||chosen&&/\b(?:(?:need|want)(?:ed)? (?:this|that|those|these)|let me (?:get|have)|give me (?:that|the))\b/i.test(text)||
      reply&&(continuation.test(text)||linked(closing,line)||!visual&&linked(outcome,line)||
       dialogue&&/^(?:yes|no|well|right|yeah|nah)[ ,]+(?:because|but|so)\b/i.test(text))||
      reply&&(!endMark.test(closing.text)||/\.{2,}$/.test(closing.text))){
    if(text===outcome.text)continue;
    reply||=line;closing=line;
   }else if(chosen&&reply&&closing===prev&&edges?.acknowledgement(lines,i+k)){
    closing=line;
   }else if(reply&&line.start-closing.end>2)break;
  }
  if(promise){defer('cliffhanger');continue;}
  if(!turn||!reply){defer(!turn?'missing_turn':question&&!action?'missing_decision':'missing_response');continue;}
  const spokenStop=!!closing&&!endMark.test(closing.text)&&heardStop(closing,lines[i+group.indexOf(closing)+1],levels);
  if(!closing||!endMark.test(closing.text)&&!spokenStop||dangling.test(closing.text)||pending.test(closing.text)||
     closing.loopAdjusted||closing.repetitionDetected||closing.text.endsWith('?')&&!reaction.test(closing.text)){
   defer('open_sentence');continue;
  }
  const ordinary=edges&&!task&&!dialogue&&!chosen&&!stakes;
  let begin=ordinary?edges.origin(lines,i):i;
  if(begin<0){defer('missing_context');continue;}
  const priorChoice=begin!==i;
  const call=lines[i-1];
  if(dialogue&&call&&!call.blocked&&call.text.endsWith('!')&&call.end-call.start<=2&&
     first.start-call.end<=2&&first.start>=call.end&&!changed(call,first))begin=i-1;
  if(chosen){
   for(let j=i-1;j>=0&&first.start-lines[j].start<=12;j--){
    if(lines[j].blocked||lines[j+1].start-lines[j].end>7||episodes&&(lines[j].chapterEnd||lines[j+1].chapterStart))break;
    if(attempt.test(lines[j].text)||wager.test(lines[j].text))begin=j;
   }
  }
  if(chosen&&begin<i&&edges)begin=edges.strategy(lines,begin)??begin;
  let last=i+group.indexOf(closing);
  let exchangeTail=ordinary&&edges.answer(lines,last,i+group.length-1);
  if(exchangeTail&&(dangling.test(lines[exchangeTail.last].text)||pending.test(lines[exchangeTail.last].text)))exchangeTail=null;
  if(exchangeTail){
   last=exchangeTail.last;
   closing=lines[last];
  }
  // Keep the entire overlapping reply rather than slicing a second speaker
  // mid-word. Defer if it belongs to a different round or never resolves.
  let final=closing;
  while(lines[last+1]?.start<final.end&&!lines[last+1].blocked&&lines[last+1].end-closing.end<4){
   const extra=lines[++last];
   if(extra.end>final.end)final=extra;
  }
  if(final!==closing&&(!endMark.test(final.text)||pending.test(final.text)||dangling.test(final.text))){
   defer('overlapping_speech');continue;
  }
  const answered=chosen&&final===closing&&last>i&&edges?.acknowledgement(lines,last);
  const stop=Math.min(duration,lines[last+1]?.start??duration,exchangeTail||answered?edges.limits(final).end:Infinity);
  // Keep the continuous laugh following a confirmed response. A single
  // classifier hit, a gap or a new turn cannot extend the cut.
  const tail=[];
  for(const hit of laughs){
   if(hit.score<.32||hit.time<final.end-.45||hit.time>=stop)continue;
   if(hit.time-(tail.at(-1)?.time??final.end)>.9||!episodes&&hit.time-final.end>6)break;
   tail.push(hit);
  }
  const tailGap=stop-final.end;
  const keepAnswer=answered&&last<i+group.length-1&&tailGap>.55&&tailGap<=1.5&&
   [Math.floor(final.end),Math.floor(stop-.01)].every(t=>Number.isFinite(levels[t])&&levels[t]>.004);
  const hold=keepAnswer?stop:
   tail.length>1?Math.min(stop,tail.at(-1).time+.5):final.end;
  if(openEnd&&duration-hold<1.5){defer('awaiting_tail');continue;}
  // An explicitly timed reaction before a remark can establish whom it
  // addresses. Never infer it from a loud opening or a different scene.
  const lead=dialogue&&begin===i&&rows.findLast(r=>r.laugh&&!r.manual&&r.end>r.start&&r.start>=(call?.end??0)&&
    r.end<=first.start&&first.start-r.end<=1&&first.start-r.start<=3);
  const tightStart=Math.max(0,(lead||lines[begin]).start-.15,lines[begin-1]?.end||0,priorChoice?edges.limits(lines[begin]).start:0);
  const premise=ordinary&&edges.premise(lines,begin,priorChoice);
  const start=premise?premise.cut:tightStart;
  const end=Math.min(stop,Math.max(final.end+(exchangeTail?.last===last ? .3 : .55),hold));
  if(end-start<4||start>lines[begin].start||end<final.end){defer(end-start<4?'too_short':'overlapping_speech');continue;}
  const span=lines.slice(begin,last+1);
  if(episodes&&span.some((l,j)=>j&&(l.chapterStart||span[j-1].chapterEnd)||l.loopAdjusted||l.repetitionDetected||l.quality===null||
    Number.isFinite(l.quality)&&l.quality<.5||l.language==='nl')){
   defer('missing_context');continue;
  }
  const handoff=span.find((l,j)=>j&&changed(span[j-1],l));
  const gaps=[];
  let through=span[0].end;
  for(const l of span.slice(1)){
   if(l.start-through>=2)gaps.push({start:offset+through,end:offset+l.start,kind:gapKind(through,l.start,levels)});
   through=Math.max(through,l.end);
  }
  const peak=(action||turn).start;
  const chat=audience.some(a=>a.time>=peak&&a.time<end);
  const laughter=laughs.some(h=>h.score>=.32&&h.time>=peak&&h.time<end);
  const beats=[],warnings=[];
  const actors=new Map();
  const beat=(role,b)=>{
   if(!b)return;
   const point={role,start:b.start+offset,end:b.end+offset};
   if(b.speaker!=null){
    if(!actors.has(b.speaker))actors.set(b.speaker,actors.size+1);
    point.actor=actors.get(b.speaker);
   }
   beats.push(point);
  };
  if(premise)beat('lead',premise);
  if(begin!==i)beat(dialogue||priorChoice?'lead':'attempt',lines[begin]);
  if(lead)beat('laughter',lead);
  beat(stakes?'stakes':chosen?'choice':'setup',first);
  beat(visual?'visual-change':'turn',turn);
  beat('question',question);beat('decision',action);beat('callback',callback);beat('response',reply);
  if(exchangeTail)beat('callback',lines[exchangeTail.answer]);
  if(closing!==reply)beat('closing',closing);
  if(final!==closing)beat('overlap',final);
  if(hold>final.end+.55)beat(keepAnswer?'audio-gap':'laughter',{start:final.end,end:hold});
  beat('speaker-change',handoff);
  if(premise)warnings.push('Controleer of de extra aanloop bij de vraag hoort. Je kunt het begin inkorten in de editor.');
  if(confirmedLater)warnings.push('De keuze wordt later herhaald. Controleer welk voorwerp je ziet en hoort.');
  if(keepAnswer)warnings.push('Na het antwoord hoor je nog geluid. Luister of de laatste woorden ondertiteling nodig hebben.');
  if(priorChoice)warnings.push('De vraag verwijst naar een eerdere keuze. Controleer of je beide opties in beeld of in het gesprek herkent.');
  if(exchangeTail)warnings.push('Na de vraag volgt een antwoord. Controleer of de spreker dat bevestigt of tegenspreekt.');
  if(spokenStop)warnings.push('Einde bepaald met de stilte na de laatste zin. Controleer het laatste woord.');
  if(visual)warnings.push('Controleer wat er tijdens de stilte in beeld verandert.');
  if(task)warnings.push('Controleer of de opdracht én de verandering op het scherm te zien zijn.');
  else if(dialogue)warnings.push('Controleer wie op wie reageert en of het antwoord volledig is.');
  if(span.some(c=>c.timing==='estimated'||c.loopAdjusted||c.repetitionDetected))warnings.push('Controleer de eerste en laatste woorden en de timing van de reactie.');
  if(gaps.some(g=>g.kind==='audio'))warnings.push('Geluid zonder ondertiteling. Controleer de ontbrekende woorden.');
  if(gaps.some(g=>g.kind==='unknown'&&g.end-g.start>4))warnings.push('Lange pauze in het transcript. Controleer beeld, spraak en timing.');
  if(final!==closing)warnings.push('Controleer waar de stemmen door elkaar lopen.');
  const share=task?'Opdracht en verzoek om te stoppen':dialogue?'Opmerking en weerwoord':action?'Keuze en gevolg':stakes?'Inzet en afloop':visual?'Beeldwisseling en reactie':'Onverwachte reactie';
  const payoff=action?.text||turn.text||'Beeldwisseling';
  // Reuse the viewer-check story tier. A visual change alone cannot identify
  // what happened, so it remains lower priority and explicitly needs review.
  const score=visual?72:89;
  const previous=lines[begin-1];
  const locked=previous&&(previous.blocked||previous.chapterEnd||changed(previous,lines[begin])||
   previous.timing==='aligned'||previous.manual)||lines[begin].chapterStart;
  const leadLimit=lead||priorChoice||premise?0:Math.min(.9,start,locked?Math.max(0,start-(previous?.end??start)):Infinity);
  found.push({start,end,peak,score,kind:share,storyArc:true,checkBeforeUse:true,shareReason:share,turnEvidence:payoff,replyEvidence:exchangeTail?closing.text:reply.text,
   viewerEvidence:{context:premise?premise.text+' '+lines[begin].text:lines[begin].text,curiosity:first.text,payoff,story:true,share},
   narrative:{beats:beats.sort((a,b)=>a.start-b.start),warnings,chat,laughter,gaps,leadLimit,...(spokenStop?{spokenStop}:{}),
    ...(premise?{tight:{start:offset+tightStart,end:offset+end}}:{}),
    ...(action&&final===closing&&closing!==reply&&end===final.end&&lines[last+1]?.start===end?
     {nextTurn:offset+end}:{}),
    ...(priorChoice||exchangeTail?{dependencies:{priorChoice,reply:!!exchangeTail}}:{}),
    ...(task&&dialogue.preserveScreen?{preserveScreen:true}:{}),
    audienceTimes:audience.filter(a=>a.time>=peak&&a.time<end).slice(0,8).map(a=>a.time+offset)},
   components:{responseSignal:true,laughter},explanation:share+'. Controleer opbouw, uitkomst en laatste reactie.'});
 }
 // Keep sparse and blocked turns in the time map. A hole formed by filtering
 // them out is not an interval of untranscribed physical action.
 if(edges?.valid){
  const blocked=l=>boundary.test(l.text);
  const spans=[
   ...require('./return-story').scan(sequenceRows,duration,{offset,openEnd,blocked}),
   ...require('./sequence-evidence').detect(sequenceRows,duration,{motion,levels,audience,laughs,offset,openEnd,blocked,reactions})
  ];
  for(const span of spans){
   const existing=found.find(p=>p.start<span.peak&&p.end>span.peak&&span.start<p.peak&&span.end>p.peak);
   if(!existing)found.push(span);
   else trace?.reject(span,'nested_alternative','context');
  }
 }
 // Nested questions often describe the same decision. Preserve the earliest
 // setup and keep the tighter cut as an editable alternative.
 if(episodes){
  const episode=require('./episode');
  for(let i=found.length-1;i>=0;i--){
   const resolved=episode.resolve(found[i],lines,duration,{offset,openEnd});
   if(resolved)found[i]=resolved;
   else found.splice(i,1);
  }
  found.push(...episode.develop(lines,duration,{offset,openEnd,motion,gapKind:(a,b)=>gapKind(a,b,levels)}));
 }
 const events=new Map();
 for(const p of found){
  const original=events.get(p.peak);
  if(!original)events.set(p.peak,trace?trace.propose(p):p);
  else if(episodes&&require('./exchange').covers(p,original)){
   const richer=trace?trace.propose(p):p;
   richer.narrative.tight={start:offset+original.start,end:offset+original.end};
   events.set(p.peak,richer);
   trace?.reject(original,'nested_reaction','context',{parent:richer.selectionId});
  }else {
   original.narrative.tight={start:offset+p.start,end:offset+p.end};
   trace?.reject(p,'nested_alternative','context',{parent:original.selectionId});
  }
 }
 return [...events.values()];
}

// A rule and a later attempt can have different peaks but exactly the same
// closing reply. Before duplicate removal, preserve the complete attempt as
// an editor option. No change to the selected cut, score or export history.
function linkedAttempt(story,stories){
 const main=story.narrative;
 if(!main||main.tight||main.dependencies||main.sequence||story.segments?.length||!main.beats.some(b=>b.role==='stakes'))return story;
 const closing=main.beats.find(b=>b.role==='closing');
 if(!closing||!Number.isFinite(closing.start)||closing.end!==story.end)return story;
 const options=stories.filter(p=>{
  const n=p.narrative;
  if(p===story||p.score!==story.score||!Number.isFinite(p.score)||p.end!==story.end||p.segments?.length||
     n.dependencies||n.sequence||n.tight||!(story.start<p.start&&p.start<p.peak&&p.peak<story.peak&&story.peak<closing.start))return false;
  const at=role=>n.beats.find(b=>b.role===role),attempt=at('attempt'),choice=at('choice'),turn=at('turn'),response=at('response'),tail=at('closing');
  return tail?.start===closing.start&&tail.end===closing.end&&attempt?.start===p.start&&
   attempt.end<=choice?.start&&choice.end<=turn?.start&&turn.end<=response?.start&&response.end<=story.peak;
 });
 if(options.length!==1)return story;
 return {...story,narrative:{...main,tight:{start:options[0].start,end:story.end}}};
}

// Called only after eligibility and source-clock conversion. A loud fragment
// of the very same beat can otherwise evict the story during overlap ranking.
function preferComplete(picks,trace){
 const stories=picks.filter(p=>p.narrative&&p.narrative.beats.some(b=>b.role==='turn'));
 if(!stories.length)return picks;
 const alternatives=new Map();
 const independent=picks.filter(p=>{
  if(!p.review4||p.storyArc||p.review4.kind==='story')return true;
  const story=stories.find(s=>p.start>=s.start&&p.end<=s.end&&s.narrative.beats.some(b=>
   b.role!=='speaker-change'&&b.start<p.end&&b.end>p.start));
  if(!story)return true;
  trace?.reject(p,'nested_reaction','context',{parent:story.selectionId});
  const current=alternatives.get(story);
  if(!current||current.score<p.score)alternatives.set(story,{start:p.start,end:p.end,peak:p.peak,score:p.score});
  return false;
 });
 return independent.map(p=>{
  const kept=linkedAttempt(p,stories);
  return alternatives.has(p)?{...kept,narrative:{...kept.narrative,reaction:alternatives.get(p)}}:kept;
 });
}

// Re-open only substantiated gaps in a selected story. Never replace a cue,
// duplicate a neighbouring word, or fill a quiet reveal with guessed dialogue.
async function recover(captions,candidate,decode){
 const result={captions:[...captions],tried:0,inserted:0,interrupted:false};
 for(const gap of candidate.narrative?.gaps||[]){
  if(result.tried>=2)break;
  const {start,end}=gap;
  if(gap.kind!=='audio'||!(start>=candidate.start&&end<=candidate.end&&end-start>=2&&end-start<=14))continue;
  if(result.captions.some(c=>c.start<end&&c.end>start))continue;
  result.tried++;
  const retry=await decode(start,end);
  for(const cue of retry){
   if(!cue.text?.trim()||cue.manual||cue.repetitionDetected||cue.loopAdjusted||cue.quality===null)continue;
   // Window confidence is shared across all cues. Accept a borderline phrase
   // for draft review only with independent acoustic alignment. A short name
   // or interjection is too little evidence even if it can be force-aligned.
   const supported=cue.timing==='aligned'&&cue.words?.length>=4&&cue.quality>=.5;
   if(cue.quality<.65&&!supported)continue;
   if(!(cue.start>=0&&cue.end>cue.start&&cue.end<=end-start+.001))continue;
   if(boundary.test(cue.text)||restart.test(cue.text)){
    result.interrupted=true;
    result.interruption={start:start+cue.start,end:start+cue.end};
    return result;
   }
   if(cue.words?.some(w=>!(w.start>=cue.start&&w.end<=cue.end&&w.end>w.start)))continue;
   const shift=c=>({...c,start:start+c.start,end:Math.min(end,start+c.end)});
   const row={...shift(cue),words:cue.words?.map(shift),recovered:true,checkBeforeUse:true};
   if(result.captions.some(c=>c.start<row.end&&c.end>row.start))continue;
   result.captions.push(row);result.inserted++;
  }
 }
 result.captions.sort((a,b)=>a.start-b.start);
 return result;
}

// An optional greeting before a *spoken command* can contain the tail of
// the previous conversation. Keep the actual address and all instructions.
// No shortening on overlap, laughter, a running start or manual boundaries.
function address(first,narrative,start,samples){
 if(!narrative.preserveScreen||first.timing!=='aligned'||first.language!=='en'||!first.words?.length||
    first.chapterStart||first.start<start-.01||first.start>start+.25||narrative.beats.some(b=>b.role==='laughter'&&b.start<first.end))return;
 const words=first.words;
 const i=words.findIndex(w=>addressedTool.test(w.text));
 if(i<1||i>2||words.length<i+3||words[i].start-start>1.1||
    !words.slice(0,i).every(w=>/^(?:okay|ok|yo|hey|um|uh)[,!]?$/i.test(w.text))||
    words.some(w=>w.estimated||w.manual||w.breakBefore||w.emphasis!=null))return;
 const edge=require('./story-onset').beforeWord(samples,start,words[i].start);
 if(!(edge>words[i-1].end+.02&&edge>start&&edge<words[i].start))return;
 const remaining=words.slice(i);
 return {...first,start:edge,words:remaining,text:remaining.map(w=>w.text).join(' ')};
}

// Look only inside the acoustic lead and release of an aligned edge word.
// The CTC locator pads an uncapped final word by 180 ms. Preserve at least
// 60 ms of that pad, and never shorten a visual reaction after speech.
function refine(candidate,captions,samples){
 const {start,end,narrative}=candidate;
 const original={candidate,captions};
 if(!narrative||!captions.length||candidate.segments?.length||captions.some(c=>c.manual))return original;
 const first=captions[0],last=captions.at(-1);
 const onset=first.words?.[0]?.start,release=last.words?.at(-1)?.end;
 function pause(lo,hi){
  if(!(hi>lo))return;
  const energy=t=>{
   const at=Math.round((t-start)*16000);
   let sum=0;
   for(let i=at-480;i<at+480;i++)sum+=samples[i]*samples[i];
   return Math.sqrt(sum/960);
  };
  let best,contrast=0;
  for(let t=lo;t<=hi;t+=.01){
   const near=energy(t);
   const before=Math.max(energy(t-.10),t-start>.20?energy(t-.17):0);
   const after=Math.max(energy(t+.10),end-t>.20?energy(t+.17):0);
   const sides=Math.min(before,after);
   const ratio=sides/Math.max(.001,near);
   if(sides>.008&&ratio>=2.5&&ratio>contrast){best=t;contrast=ratio;}
  }
  return best;
 }
 const heldOpening=narrative.beats.some(b=>b.role==='laughter'&&b.start<first.start);
 const direct=!heldOpening&&first!==last&&address(first,narrative,start,samples);
 const left=direct?direct.start:!heldOpening&&first.timing==='aligned'&&first.start>=start-.001?
  pause(start+.13,Math.min(start+.55,onset-.08)):undefined;
 const right=narrative.sequence?require('./sequence-evidence').release(candidate,last,samples):
  last.timing==='aligned'&&Math.abs(end-last.end)<.01&&release<last.end-.001?
   pause(Math.max(end-.55,release-.12,last.words.at(-1).start+.08),end-.13):undefined;
 if(!left&&!right)return original;
 const a=left??start,b=right??end;
 if(b-a<4||candidate.peak<a||candidate.peak>b||
    captions.some(c=>c!==first&&c.start<a||c!==last&&c.end>b))return original;
 const trim=c=>({...c,start:Math.max(c.start,a),end:Math.min(c.end,b)});
 const adjusted=captions.map(c=>c===first&&direct?direct:c===first||c===last?{...trim(c),words:c.words?.map(trim)}:c);
 if(adjusted.some(c=>c.end<=c.start||c.words?.some(w=>w.end<=w.start)))return original;
 return {candidate:{...candidate,start:a,end:b,narrative:{...narrative,original:{start,end},...(direct?{addressTrim:true}:{}),beats:narrative.beats.map(trim)}},captions:adjusted};
}

module.exports={enabled,scan,preferComplete,recover,refine};
