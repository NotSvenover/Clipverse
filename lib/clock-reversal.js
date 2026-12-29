'use strict';
const {timedWords}=require('./short-captions');

// Follow a player who dismisses the opponent's clock, slips up and
// doubles down. The board and the outcome still need a picture check.
const taunt=/\b(?:you(?:ve)? (?:have |got |have got )?no (?:(?:more|fucking|damn) )?time|youre (?:out of|running out of) time|your (?:clock|time) (?:is )?(?:up|running out|almost gone))\b/;
const seconds=/\b(?:[1-9]\d?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty) seconds?\b/;
const boast=/\b(?:you(?:ve)? (?:already |just )?(?:lost|lose|cant win|cannot win)|youre (?:done|cooked|finished|dead)|i(?:ve)? (?:win|got this)|(?:its|the games|this games) over)(?: (?:already|now|bro|man|dude|buddy|the game|this game|on time))?$/;
const mistake=/\b(?:i|we) (?:(?:just|really|actually|totally|completely) )?(?:blundered|miscalculated|messed up|blew it|choked|threw (?:it|that|the game)|hung (?:my|our|a|the) (?:queen|rook|knight|bishop|pawn)|made (?:a|another) (?:\w+ )?mistake)\b/;
const doubt=/\b(?:if|would|could have|yesterday|last (?:week|game|round)|earlier today|i thought|i said|you said|maybe|probably|might)\b/;
const reply=/\b(?:are you (?:serious|kidding)|wait what|what the|no way|oh my|how (?:did|could)|did (?:that|this) .{0,30}happen|(?:thats|thats just|that was|this is) (?:so |really )?(?:stupid|ridiculous|insane|embarrassing|unbelievable)|i cant believe|i hate|im done)\b/;
const protest=/\b(?:shut (?:the \w+ )?up|stop (?:talking|laughing|coaching|telling me)|leave me alone|dont (?:talk to|tell|coach|laugh at) me|its your fault|you (?:told|cost) me)\b/;
const threat=/\b(?:mate in (?:one|two|1|2)|(?:he|she|they|you) (?:can|will|could|have|has) (?:a )?(?:check ?mate|mate)|(?:my|our) king is (?:exposed|trapped))\b/;
const result=/^(?:(?:wait|no|bro|oh|oh my god|wow) )?(?:(?:i|we) (?:just |actually )?(?:lost|got (?:mated|check ?mated|flagged))|(?:he|she|they|you) (?:just |actually )?(?:won|(?:check ?mated|beat|flagged) (?:me|us)))(?: (?:the game|this game|on time|by check ?mate|bro|man|dude))?$/;
const reset=/\b(?:(?:new|next|another|different|previous) (?:round|game|match|opponent)|rematch|switching games|moving on|sponsored by|ad break|(?:just|was) (?:kidding|joking)|i was wrong about|(?:i|we) (?:actually |just )?won|(?:he|she|they) (?:just )?lost)\b/;
const retract=/\b(?:(?:i|we) (?:actually |really |just )?(?:won|didnt lose|did not lose)|(?:he|she|they|you) (?:actually |just )?(?:lost|didnt win|did not win)|(?:its|thats|it was) (?:a draw|stalemate)|(?:just|was) (?:joking|kidding))\b/;
const end=r=>/[.!?]["'’”]?$/.test(r?.text?.trim()||'')&&!/\.{2,}$/.test(r.text.trim());
const statement=r=>end(r)&&!/[?]/.test(r.text)&&!doubt.test(r.key);
const gap=(rows,i)=>rows[i].start-rows[i-1].end;
const text=(rows,a,b)=>rows.slice(a,b+1).map(r=>r.key).join(' ');

// Whisper can split between a subject and verb. Never start or stop on
// the broken half of an admission or combine two separate sentences.
function clause(rows,i){
 let j=i;
 while(!end(rows[j])&&j+1<rows.length&&j-i<3&&gap(rows,j+1)<.9)j++;
 return j;
}
function opener(rows,i){
 const r=rows[i];
 if(!taunt.test(r.key)&&!(/\byou(?:ve)? (?:have|got|only|just)\b/.test(r.key)&&seconds.test(r.key)))return;
 if(!statement(r)||/\b(?:for|until|before|after|when|unless|pretend|imagine|didnt|did not)\b/.test(r.key))return;
 let b=i;
 if(!boast.test(r.key)){
  if(!statement(rows[i+1])||gap(rows,i+1)>1||!boast.test(rows[i+1].key))return;
  b++;
 }
 // Preserve an immediate emphatic echo, never an unrelated next sentence.
 const echo=statement(rows[b+1])&&gap(rows,b+1)<.75&&taunt.test(rows[b+1].key);
 return {opening:echo?b+1:b,name:rows.slice(i,b+1).map(r=>r.text).join(' ')};
}
const denial=/\b(?:(?:he|she|they|you|this (?:guy|player|girl)|my opponent)(?:s|re)? (?:is |are )?(?:cant|cannot|wont|will not|isnt|arent|not|never) (?:gonna |going to )?(?:win(?:ning)?|(?:check ?)?mat(?:e|ing)|beat(?:ing)? me)|no (?:\w+ )?way (?:he|she|they|you) (?:can )?(?:wins?|(?:check ?)?mates?|beats? me))\b/;
function denialStart(rows,i){
 const r=rows[i];
 if(!statement(r)||!denial.test(r.key))return;
 if(seconds.test(r.key))return i;
 const prior=rows[i-1];
 if(statement(prior)&&gap(rows,i)<1.2&&seconds.test(prior.key)&&
    /\b(?:he|she|they|you|my opponent) (?:only |just )?(?:has|have|got)\b/.test(prior.key))return i-1;
}

// A spoken result needs an immediate human response. If the result is
// silent, insist on a concrete threat AND a change from disbelief to
// talking back. Retain the whole play, including the silent final move.
function finish(rows,from){
 let danger,verdict,upset;
 for(let i=from+1;i<rows.length&&rows[i].start-rows[from].end<35;i++){
  const r=rows[i];
  if(gap(rows,i)>5)return;
  if(statement(r)&&result.test(r.key)){
   verdict=i;
   continue;
  }
  if(!verdict&&statement(r)&&threat.test(r.key)&&!/\b(?:no|never|not|isnt|cant|cannot|wont)\b/.test(r.key))danger=i;
  if(!verdict&&!danger)continue;
  if(rows[i].start-rows[verdict??danger].end>14)return;
  const j=clause(rows,i),key=text(rows,i,j);
  if(end(rows[j])){
   if(protest.test(key)&&(verdict||upset))return {beat:verdict??upset,last:j,danger};
   if(reply.test(key)){
    if(verdict)return {beat:verdict,last:j};
    upset??=i;
   }
  }
  i=j;
 }
}

function story(rows,first,opening){
 const spans=[[first,opening,.22,.32]];
 let aside,slip,insist,surprise;
 for(let i=opening+1;i<rows.length;i++){
  const r=rows[i];
  // Limit how far one piece of evidence can explain another. The
  // duration of the finished selection follows the dialogue itself.
  if(r.start-rows[insist??slip??opening].end>(insist?60:slip?45:135))return;
  if(!slip){
   // A second boast with a comic aside adds a new beat. Ordinary
   // calculation, repeated threats and commentary are disposable.
   if(/\byou\b.*\b(?:cant|cannot|dont have|do not have)\b.*\b(?:mate|checkmate|win)\b/.test(r.key)&&
      statement(r)&&/^(?:pause|wait|hold on|that sounded wrong)$/.test(rows[i+1]?.key)&&
      end(rows[i+1])&&gap(rows,i+1)<.9){
    const c=rows[i+2];
    aside=[i,c&&end(c)&&gap(rows,i+2)<.9&&/^(?:but|no) (?:he|she|they|you) (?:cant|wont|doesnt|dont)$/.test(c.key)?i+2:i+1,.18,.24];
   }
   const j=clause(rows,i),line=text(rows,i,j),m=mistake.exec(line);
   if(!m||/\b(?:if|thought|said|yesterday|last game|imagine|pretend)$/.test(line.slice(0,m.index).trim())||
      /\b(?:yesterday|last game|last round|last week)\b/.test(line))continue;
   if(aside)spans.push(aside);
   slip=j;
   if(rows[j+1]&&gap(rows,j+1)<1.25&&reply.test(rows[j+1].key))slip++;
   // A startled exclamation may trail off into an impact or yell
   // that ASR cannot transcribe. Keep its onset, not the whole gap.
   const next=rows[slip+1];
   const impact=next&&rows[slip+2]&&gap(rows,slip+1)<1.4&&gap(rows,slip+2)>2&&
    reply.test(text(rows,i,slip))&&!end(next)&&/^(?:oh|holy|what|thats|how)\b/.test(next.key);
   if(impact)slip++;
   spans.push([i,slip,impact ? .08 : .75,.32]);
   i=slip;
   continue;
  }
  const a=denialStart(rows,i);
  if(a!==undefined){
   if(insist!==undefined&&!surprise)continue;
   if(surprise)spans.push(surprise);
   insist=i;
   let b=i;
   while(statement(rows[b+1])&&gap(rows,b+1)<1.2&&
     (denial.test(rows[b+1].key)||/^(?:i )?(?:swear|promise|guarantee it)$/.test(rows[b+1].key)))b++;
   spans.push([a,b,.36,.25]);
   const ending=finish(rows,b);
   if(ending){
    spans.at(-1)[1]=ending.last;
    return {spans,...ending};
   }
   if(surprise)return;
   i=b;
  }else if(insist&&reply.test(r.key)&&end(r)&&!surprise){
   const before=gap(rows,i)<.8&&/\b(?:cant|cannot|couldnt|missed|hung)\b/.test(rows[i-1].key)?i-1:i;
   const after=end(rows[i+1])&&gap(rows,i+1)<=3&&reply.test(rows[i+1].key)?i+1:i;
   surprise=[before,after,.32,.4];
  }
 }
}
const keyOf=s=>s.toLowerCase().replace(/['’]/g,'').replace(/[^a-z0-9]+/g,' ').trim();
// The number must already be audible at three seconds. Only the tail of
// the unit itself may extend beyond that point, in the same spoken line.
function timedPrediction(p){
 const row=p.captions?.[0],word=row?.words?.at(-1);
 if(typeof word?.text!=='string'||typeof row?.text!=='string'||!/^seconds?$/.test(keyOf(word.text))||
    !statement({...row,key:keyOf(row.text)}))return false;
 const key=keyOf(row.text),start=p.segments?.[0]?.start??p.start;
 return denial.test(key)&&seconds.test(key)&&word.start<start+3&&word.end<=start+3.3&&
  !word.uncertain&&!word.estimated&&!word.manual&&!word.checkText&&!word.sensitive&&!word.private&&
  (p.speed??1)===1&&!p.sourceAudio?.offset&&require('./opening-read').opensWith(p,key.replace(/ seconds?$/,''));
}

// Keep the full chain as evidence. If the second boast repeats exactly
// the same clock claim, the first clear prediction can cut to the threat.
// Never condense a different clock, a retraction or a fresh round.
function compact(rows,{spans,danger,last}){
 if(danger==null||spans.length<4||danger<=spans.at(-1)[0])return;
 const [a,b]=spans.at(-3),[repeat]=spans.at(-1);
 const r=rows[a],claim=seconds.exec(r.key);
 if(!claim||!denial.test(r.key)||!denial.test(rows[repeat].key)||
    claim[0]!==seconds.exec(rows[repeat].key)?.[0]||
    rows.slice(a,danger).some(v=>retract.test(v.key)||result.test(v.key)))return;
 const hook={captions:[r],start:r.start,end:r.end};
 if(!timedPrediction(hook)&&!require('./opening-read').opensWith(hook,/\bseconds?\b/))return;
 const echo=b>a&&denial.test(rows[a+1].key)&&gap(rows,a+1)<.35&&rows[a+1].end-r.end<2.5;
 return [[a,echo?a+1:a,.18,0],[danger,last,.36,.14]];
}
function* proposals(rows){
 for(let i=0;i<rows.length;i++){
  const start=opener(rows,i);
  if(!start)continue;
  const plan=story(rows,i,start.opening);
  if(!plan)continue;
  const {spans,beat,last}=plan,scene=rows.slice(i,last+1);
  // Never cut immediately before the speaker takes the verdict back.
  if(rows[last+1]&&!rows[last].chapterEnd&&!rows[last+1].chapterStart&&gap(rows,last+1)<2&&retract.test(rows[last+1].key))continue;
  if(rows.slice(beat,last+1).some(r=>retract.test(r.key)))continue;
  if(scene.some((r,n)=>reset.test(r.key)||n&&(r.chapterStart||rows[i+n-1].chapterEnd||gap(rows,i+n)>24)||
     r.private||r.blocked||r.privacyReview||r.unresolved||r.sensitive))continue;
  const kept=spans.flatMap(([a,b])=>rows.slice(a,b+1));
  const opponents=new Set(kept.filter(r=>denial.test(r.key)||result.test(r.key)||seconds.test(r.key))
   .map(r=>r.key.match(/\b(he|she)(?:s)?\b/)?.[1]).filter(Boolean));
  if(opponents.size>1||new Set(kept.map(r=>r.speaker).filter(s=>s!=null)).size>1||
     kept.some(r=>r.uncertain||r.uncertainSpeech||r.loopAdjusted||r.checkText||r.quality<.65||
      r.words!=null&&(!Array.isArray(r.words)||r.words.some(w=>!w||typeof w.text!=='string')||!timedWords(r))))continue;
  const short=compact(rows,plan);
  if(short){
   yield {type:'clockPrediction',parts:short,context:i,beat,name:rows[short[0][0]].text};
   i=last;
   continue;
  }
  const parts=[];
  for(const span of spans){
   const prev=parts.at(-1);
   if(prev&&span[0]<=prev[1]+1&&rows[span[0]].start-rows[prev[1]].end<1.6){
    prev[1]=span[1];prev[2]=span[2];
   }else parts.push(span);
  }
  yield {type:'clockReversal',parts,beat,name:start.name};
  i=last;
 }
}
module.exports={proposals,timedPrediction};
