'use strict';

// Whisper rows are not sentences. Match successive *utterances* in a
// continuous scene, keeping the original word clock for the editor.
// Each path requires an independent response, not a tally of keywords.
const end=/[.!?]["'’”]?$/;
const switchTopic=/\b(?:up next|next (?:package|box|clip|task)|back to (?:the )?game|commercial break|another (?:package|round)|here.s the next|different subject|new game|cut to|let.s move on)\b/i;
const acclaim=/\b(?:love (?:this|it|that)|(?:that.s|this is|it.s|that is) (?:actually |so |absolutely |really |pretty )*(?:nice|fire|beautiful|perfect|pretty|amazing|good quality)|great job|looks? (?:so |really )?(?:good|perfect)|that.s (?:straight up )?love|thank you so much)\b/i;
const astonished=/\b(?:oh my (?:god|gosh|goodness)|wow|whoa|no way|are you serious|oh wow|holy|how did you|how are people|look at (?:this|that)|i can.t believe)\b/i;
const decline=/\b(?:i (?:can.t|couldn.t|won.t|don.t (?:even )?want to) (?:take|accept)|you (?:didn.t|don.t) have to|i refuse)\b/i;
const resolution=/\b(?:that.s (?:how|why)|that.s (?:perfect|right)|i told (?:you|y.all)|thank you|you were right|i was wrong|i get it|that makes sense|fair enough|you got me)\b/i;
const recollection=/\b(?:(?:last|this past) (?:year|summer|winter|season|month|week)|(?:years?|months?|weeks?) ago|back (?:when|in \d{4})|i used to|when i was)\b/i;
const change=/\b(?:fast forward|(?:months?|years?|weeks?) later|(?:now|today) (?:i|we)(?:.ve|.m|.re| (?:have|own|get|can|finally)))\b/i;
const verdict=/\b(?:never seen|i.ve never|can.t believe|kidding|you.re joking|i (?:was|am) joking|didn.t expect|no way|never thought)\b/i;
const rules=[
 ['keep-going','Doorgaan na een misser?',/^(?:what )?if (?:i|we)\b[^?!.]{0,135}\b(?:miss|lose|fail|brick|fall|strike out)\b[^?!.]{0,80}\b(?:should|do|can) (?:i|we) (?:still )?keep \w+ing\b[^?!.]{0,28}\?/i,
  [/^(?:yes[,! ]+|yeah[,! ]+)?keep (?:fucking |on )?\w+ing\b/i,/^(?:i (?:like|love) (?:it|that)|that.s (?:right|what i wanted)|let.s go|say less)\b/i],
  /^(?:i (?:like|love) (?:it|that)|keep (?:fucking |on )?\w+ing)\b/i,4],
 ['bad-present','Waarom zou iemand dit opsturen?',/\b(?:what (?:the \w+ )?(?:am i|are we) supposed to do with|what do i (?:even )?do with|who would (?:buy|send|want))\b/i,
  [/\b(?:read|written|book|wrote|author|chapter|title)\b/i,/\b(?:how to|guide to|step one|chapter \w+|rule \w+)\b/i,/\b(?:wasted|why would|not (?:gonna|going to) read|send it back|who (?:reads|buys))\b/i],
  /\b(?:not (?:gonna|going to)|why would|send me)\b/i,5],
 ['changed-priorities','Wat er nu echt toe doet',/\b(?:last time|as a kid|when i was|fast forward|growing up|i used to)\b/i,
  [/\b(?:to get|to win|i wanted|all i (?:ever )?wanted|to receive|i cared about)\b/i,/\b(?:i.m excited to|to give|now i|now we|instead i|want to give|i get to)\b/i,/\b(?:family|makes me happy|give (?:them|back)|grateful|thankful|means more)\b/i],
  /\b(?:happy|makes me|means more|grateful)\b/i,4],
 ['first-meeting','De eerste ontmoeting loopt anders',/\b(?:first time (?:meeting|seeing)|(?:meeting|seeing|meet|see) .{1,35} (?:for the )?first time)\b/i,
  [/\b(?:look at|watch|check out|look how)\b/i,/\b(?:usually|normally|always|every time)\b/i,/\b(?:couldn.t care less|doesn.t|won.t even|didn.t even|instead|ignored|ignoring|not even|does not)\b/i],
  /\b(?:because|instead|ignoring|doesn.t care)\b/i,4],
 // Before -> setback -> time jump -> concrete new circumstances.
 ['turnaround','Van tegenslag naar doorbraak',recollection,
  [/\b(?:alone|lost|nothing|worried|broke|couldn.t|fell apart|afraid|hardest|failed|gave up|stuck|struggling)\b/i,change,
   /\b(?:our own|my own|we (?:have|made|did)|won|finally|achieved|grew|tripled|doubled|business|dream|record|proud)\b/i],
  /\b(?:now|own|thank you|means the world|proud|amazing|dream)\b/i,9],
 // Argument -> call -> same subject in a question -> answer -> end of call.
 ['call-answer','Bellen om het uit te zoeken',/\b(?:versus|vs\.?|called out|rumor|rumour|challenged|bet that|supposed to (?:fight|play))\b/i,
  [/\b(?:call (?:him|her|them|you)|on the phone|facetime|ring (?:him|her))\b/i,/\?$/, /^(?:yes|yeah|nah|no|he is|she is|we are|they are|it.s true)\b/i,/\b(?:bye|see you|talk (?:to you )?later|gotta go|that.s all i.m saying)\b/i],
  /\b(?:bye|take care)\b/i,5],
 // Someone's effort and the recipient's judgement after seeing the result.
 ['handmade','Het werk achter het cadeau',/\b(?:i (?:painted|drew|built|crafted|designed|handmade|made (?:these|this|you))|(?:make you|made you|custom) (?:a |an )?\w+|took me (?:about |around )?\w+ (?:hours|days|weeks|months)|drawings i made)\b/i,
  [/\b(?:hope you|until you|for you|it would mean|i handmade|i thought|because|can.t wait|trying to|the first (?:is|one)|hung this|like them|a lot of time)\b/i,astonished,acclaim],
  acclaim,6],
 ['backfire','Een plan dat averechts werkt',/\b(?:stealing|taking (?:it|the .+) back|trade (?:me|you)|swap (?:it|with)|bet you|i.m going to win|i.m gonna win)\b/i,
  [/\b(?:can.t|never.ending|not allowed|against the rules|doesn.t work|you have to|can only)\b/i,/\b(?:got played|backfired|played yourself|you lost|you lose|got scammed|outsmarted|tricked|got you)\b/i,/\b(?:that.s (?:how|why)|that.s (?:the|what)|you win|you got me|fair enough|i lost|my bad|can.t believe)\b/i],
  resolution,3],
 ['refusal','Eerst weigeren en dan toch aannemen',/\b(?:why (?:are|would|did) you (?:give|giving|buy|buying|send|sending)|this is (?:way )?too much)\b/i,
  [decline,/\b(?:you (?:have|need) to|it.s (?:yours|a gift)|i insist|can.t (?:say no|not))\b/i,/\b(?:i.ll|we.ll|i will|we will|fine|okay|alright|thank you)\b/i],
  /\b(?:take (?:it|that|this)|thank you|keep it)\b/i,3],
 ['double-take','Een cadeau met een dubbele bodem',/\b(?:he|she|they|you) (?:just )?(?:got|sent|bought|made) me (?:a|an|this|the)\b/i,
  [/\b(?:it.s not|that.s not|not really|that was actually|that.s actually)\b/i,/\b(?:that was|it was|actually|that.s me|for real|i swear|i told)\b/i,resolution],
  resolution,5],
 ['surprise-fit','Precies wat iemand wilde',/\b(?:how did you know|how.d you know|i.ve been looking for|how do you know i)\b/i,
  [/\b(?:for years|he has|she has|(?:been|was) (?:looking|talking)|months|years|mentioned|told me|i remembered)\b/i,/\b(?:what is it|what.s that|is (?:that|this) a|it.s a|this is a)\b/i,astonished],
  acclaim,4],
 ['disbelief','Van grap naar werkelijkheid',/\b(?:we (?:thought|worked) (?:very |really |so )?hard|you (?:asked|wanted|wished) for|you said you (?:wanted|liked)|remember (?:when you|you said))\b/i,
  [astonished,verdict,/\b(?:i.m (?:literally|gonna|going to)|i.ll|can.t wait|i love|wear (?:it|this)|look at me|you.ve got to see)\b/i],
  /^(?:and |with |plus |oh my |yes[!,])|look at (?:it|that|this)/i,7],
 ['history-check','Een gok en de ontknoping',/\b(?:we (?:have|got)|i (?:have|got)|here.s|this is) (?:a |an |the )?.{2,50}(?:trophy|medal|award|ring|jersey|autograph|signature)\b/i,
  [/\b(?:i (?:think|might be)|is it real|is this|who.s|whose|which|engraved)\b/i,/\b(?:who won|who was|who did|when did|where did)\b/i,/\b(?:it was|i think|that was|he was|they were)\b/i,/^(?:no|yes|yeah|wrong|correct|right|exactly)[.!]/i],
  resolution,3],
 ['near-miss','Wat had kunnen zijn',/\b(?:a (?:trophy|medal|prize)|award|of the year)\b/i,
  [/\b(?:could.ve|could have|should.ve|should have|would.ve|would have|almost won)\b/i,/\b(?:maybe one day|next (?:year|time)|never again|one day i|we.ll get|someday)\b/i,/thank|appreciate/i],
  /thank|appreciate/i,2],
 ['advice','Een tip met een onverwachte waarschuwing',/\b(?:you (?:said|asked).{0,55}(?:advice|tips|recommendations|help))\b/i,
  [/\b(?:can i|how do|where do|do i|what does|what is)\b/i,/\b(?:don.t|do not|you shouldn.t|never use|be careful)\b/i,/\b(?:you.ll|or else|otherwise|because|it.ll|you might)\b/i],
  resolution,2],
 ['repeat-question','Het echte verhaal achter de vraag',/\b(?:ask (?:me )?(?:that|the) question|tell (?:them|us) what you (?:just )?(?:asked|thought)|what did you just ask)\b/i,
  [/\b(?:asked|heard|told|read|saw|thought)\b/i,/\b(?:i did not|i didn.t|i was (?:just )?kidding|not true|that.s false|i never|i was joking)\b/i,/\b(?:kidding|joking|believed|fell for|saw it|because|that.s why)\b/i],
  /\b(?:saw|seeing|heard|that.s crazy|that is crazy|believed|couldn.t wait|unbelievable)\b/i,9]
];

// Allow a little extra time to open a package or answer the phone.
// Keep the gap on the existing audio review path, never cross a chapter.
function find(lines,duration,opts,{block,joined,stop,finish}){
 const out=[];
 // Test at the leading row, even when the transcription engine split a
 // phrase mid-sentence. A continuation can never supply the next beat too.
 function match(i,pattern){
  const a=lines[i],b=lines[i+1];
  if(pattern.test(a.text))return i;
  if(!end.test(a.text)&&b&&joined(a,b)&&b.start-a.end<1&&!switchTopic.test(b.text)){
   const combined=pattern.exec(a.text+' '+b.text);
   if(combined&&combined.index<a.text.length&&combined.index+combined[0].length>a.text.length)return i+1;
  }
  return -1;
 }
 for(let first=0;first<lines.length-2;first++){
  const cue=lines[first];
  if(block(cue)||switchTopic.test(cue.text))continue;
  const previous=lines[first-1];
  if(previous&&joined(previous,cue)&&!end.test(previous.text)&&cue.start-previous.end<1)continue;
  for(const [episode,share,opening,path,tail,grace] of rules){
   const opened=match(first,opening);
   if(opened<0)continue;
   const slow=episode==='handmade'||episode==='call-answer';
   const steps=[];
   let last,until;
   for(let j=opened+1;j<lines.length;j++){
    const a=lines[j-1],b=lines[j];
    if(switchTopic.test(b.text))break;
    if(!joined(a,b)&&!(slow&&b.start-a.end<=5&&!a.chapterEnd&&!b.chapterStart&&!block(b)))break;
    if(!steps.length&&b.start-cue.start>(slow?25:20))break;
    if(steps.length&&b.start-lines[steps.at(-1)].end>((slow||episode==='first-meeting')?32:20))break;
    if(steps.length<path.length){
     const hit=match(j,path[steps.length]);
     if(hit<0)continue;
     // A phone greeting is not the question we called about.
     if(episode==='call-answer'&&steps.length===1&&(!/\b(?:is|are|did|does|do|will|would|can)\b/i.test(b.text)||
       !lines.slice(first,steps[0]).some(r=>[...r.words].some(w=>b.words.has(w)||lines[hit].words.has(w)))))continue;
     steps.push(j);
     j=hit;
     if(steps.length<path.length)continue;
     until=lines[j].end+grace;
    }else if(b.end>until||leadChange(b.text))break;
    if(stop(lines[j])&&(last===undefined||tail.test(lines[j].text)))last=j;
    if(last===undefined&&end.test(lines[j].text))break;
    // Once an unresolved question follows the payoff, do not attach
    // a generic reaction from the next exchange.
    if(last!==undefined&&/\?$/.test(lines[j].text))break;
   }
   if(last===undefined)continue;
   const pivot=steps.at(-2);
   if(episode==='history-check'&&!lines.slice(steps[0],steps[1]).some(r=>
      [...r.words].some(w=>w.length>=4&&lines[steps[2]].words.has(w))))continue;
   if(episode==='handmade'&&lines[steps[1]].start-cue.start<5)continue;
   if(episode==='turnaround'&&lines[pivot].start-cue.start<6)continue;
   if(episode==='changed-priorities'&&!lines.slice(first,steps[1]).some(r=>
      [...r.words].some(w=>w.length>=5&&lines.slice(steps[1],last+1).some(l=>l.words.has(w)))))continue;
   let begin=first;
   if(episode==='keep-going'){
    const verb=s=>s.match(/\bkeep (?:fucking |on )?(\w+ing)\b/i)?.[1].toLowerCase();
    const action=verb(lines.slice(first,opened+1).map(l=>l.text).join(' '));
    if(!action||action!==verb(lines[pivot].text)||pivot!==opened+1||lines[pivot].start-lines[opened].end>2||
       steps[1]!==pivot+1||lines[steps[1]].start-lines[pivot].end>2.5)continue;
    if(lines.slice(steps[1],last+1).some(l=>verb(l.text)&&verb(l.text)!==action))continue;
    if(previous&&joined(previous,cue)&&/^question[.!?]$/i.test(previous.text)){
     begin--;
     if(joined(lines[begin-1],previous)&&/^coach\b/i.test(lines[begin-1].text)&&
        cue.start-lines[begin-1].start<=2.5)begin--;
    }
   }
   if(episode==='handmade'){
    // Keep the subject of "I made every one" and a specific appraisal,
    // instead of ending on the first polite thanks before the reveal.
    const subjective=/\b(?:beautiful|great job|looks?|perfect|quality|metallic|hang|put this|i (?:actually )?love (?:it|this)|amazing|that.s (?:actually )?fire)\b/i;
    let stronger=subjective.test(lines[last].text)?last:-1;
    for(let k=steps[1]+1;k<lines.length&&lines[k].end-lines[steps[1]].start<=21;k++){
     if(k>last&&(!joined(lines[k-1],lines[k])||switchTopic.test(lines[k].text)||leadChange(lines[k].text)))break;
     if(stop(lines[k])&&subjective.test(lines[k].text))stronger=k;
    }
    if(stronger<0)continue;
    last=Math.max(last,stronger);
    for(let k=first-1;k>=0&&cue.start-lines[k].start<6&&joined(lines[k],lines[k+1]);k--){
     if(switchTopic.test(lines[k].text))break;
     if(/\b(?:custom|made for|collection of|worked on)\b/i.test(lines[k].text)){
      begin=k;
      while(begin>0&&!end.test(lines[begin-1].text)&&cue.start-lines[begin-1].start<7&&joined(lines[begin-1],lines[begin]))begin--;
      break;
     }
    }
   }
   const p=finish(lines,duration,opts,begin,pivot,last,episode,share);
   if(!p)continue;
   if(episode==='keep-going')p.viewerEvidence.context=p.viewerEvidence.curiosity=lines.slice(first,opened+1).map(l=>l.text).join(' ');
   // Prefer the earlier introduction over a repeated setup for the same answer.
   if(out.some(other=>other.peak===p.peak&&other.narrative.episode===episode))continue;
   out.push(p);
  }
 }
 return out;
}
const leadChange=s=>/^(?:okay (?:next|now)|next|let.s (?:move|see)|what.s (?:this|next)|here we go|alright chat|moving on|now (?:we|let))\b/i.test(s);
module.exports={find};
