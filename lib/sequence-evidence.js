'use strict';

// Extra routes into the existing story review. They use events which must occur
// in order, not a sum of unrelated loud words, motion and laughter.
const {timedWords}=require('./short-captions');
const revealStory=require('./reveal-story');
const sentence=/[.!?]["'”’)]?$/u;
const question=/\?["'”’)]?$/u;
const alert=/[!]["'”’)]?$/u;
const surprised=/^(?:(?:oh+|o+h)[ ,!]+(?:my|wow|man|no|god)|what the|holy |no way|are you (?:serious|kidding)|wow\b|i can['’]?t believe|wait[!,])/i;
const uncertain=/\b(?:no (?:idea|clue)|don['’]?t know|not sure|might be|could be|think it['’]?s|guess(?:ing)?)\b/i;
const inviting=/\b(?:your (?:final )?(?:answer|guess|pick)|lock (?:that|it|in)|final answer|what(?:(?:['’]s| is) your| do you (?:say|think)))\b/i;
const confirmation=/^(?:well done|you (?:got it|were right|are right|nailed it)|that(?:['’]s| is) (?:right|correct|it)|exactly|correct|nailed it|bingo|good (?:job|guess))\b/i;
const stop=/\b(?:next up|time (?:for|to move)|moving on|we(?:['’]re| are) back|another (?:round|one)|(?:last|final|next) (?:one|round|challenge|question)|commercial break|brought to you by|link in (?:the |my )?bio|before we start)\b/i;
const askObject=/\b(?:what(?:['’]s| is| are| was) (?:it|that|this|those|these|in there|inside|in (?:it|this|that|the))|what (?:did you (?:bring|get)|do we have))\b/i;
const handoff=/\b(?:open (?:this|that|it|the|up)|unwrap|unbox|unveil|i(?:['’]ve| have) (?:a |one |something)|i (?:brought|got|made) (?:you|him|her|them)|come (?:look|see)|show (?:you|us|me)|(?:take|get|hold|bring) (?:the|that|this|your)|(?:goes|comes) (?:along )?with (?:it|that|this))\b/i;
const definition=/^(?:oh[,! ]+)?(?:it|this|that|there)(?:['’]s| is) (?:an?|the) [a-z0-9]/i;
const demo=/\b(?:like (?:this|that)|this is how|(?:you|it) (?:pull|lift|push|open|turn|fold|press|twist|plug|slide|works?|has)|(?:look|see) (?:at |how|what)|watch (?:what|how))\b/i;
const count=/\b(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|hundred|thousand|million)\s+[a-z]{3,}\b/i;
const quotation=/\b(?:(?:he|she|they|i|you|we) (?:was|were|went|goes|said)(?: (?:just|all))? like|(?:he|she|they|i) (?:always )?(?:says?|said|goes)[:,]|(?:do|doing|give (?:us|me)) (?:an? |your )?(?:impression|imitation|voice))\b/i;
const memory=/\b(?:remember|reminds? (?:me|you)|heard (?:him|her|them)|used to|imagine|impression|imitate|impersonat\w*)\b/i;
const near=/\b(?:almost|nearly|barely|so close to|just missed|just about|came (?:that|this) close|could (?:have|['’]ve))\b/i;
const action=/\b(?:went|flew|ran|jumped|landed|rolled|fell|slid|crashed|saved|hit|killed|hurt|died|made|caught|missed|broke|got|lost|won|bounced|scored|blocked|knocked|dropped|tripped|flipped|falling|going|hitting)\b/i;
const tokenize=text=>text.toLowerCase().match(/[a-z0-9]+/g)||[];
const filler=/^(?:and|the|that|this|for|your|are|there|from|yeah|what|just|man|bro|right|really|actually|have|don|know|how|like|can|all|gonna|okay|you|was|were|going|why|then|one|think|about|but|guy|here|his|her|get|not|let|got|when|where|with|they|out|now|good|want|well|yes)$/;
const norm=tokens=>tokens.filter(s=>s.length>=3&&!filler.test(s));
const shares=(a,b)=>a.terms.some(t=>b.terms.includes(t));
const compact=l=>l.tokens.length<=5&&l.end-l.start<=3;
const closed=l=>sentence.test(l.text)&&!question.test(l.text);
const signal=(track,a,b)=>track.slice(Math.max(0,Math.floor(a)),Math.ceil(b));
const valid=a=>a.length&&a.every(v=>Number.isFinite(v)&&v>=0);
const loud=(activity,a,b)=>signal(activity,a,b).some(v=>v>.004);
const visible=(activity,a,b)=>signal(activity,a,b).some(v=>v>.055);
const between=(array,a,b)=>array.filter(c=>c.time>=a&&c.time<b);
function median(track){
 const sorted=[...track].sort((a,b)=>a-b);
 return sorted[Math.floor(sorted.length/2)];
}
function patch(list,first,last,item){
 const span=list.slice(first,last+1);
 // A single weak article or pronoun inside an exchange can remain for
 // review. Never use one to locate a boundary, a turn or an answer.
 const internal=(l,j)=>item.dialogue&&l.lightEstimate&&j>0&&first+j<last&&
  first+j!==item.turn&&first+j!==item.reply;
 if(!span.length||span.some((l,j)=>l.excluded&&!internal(l,j)||j&&(l.chapterStart||span[j-1].chapterEnd||
   l.start<span[j-1].end-.05||l.start-span[j-1].end>4)))return;
 return span;
}
// A repeated guess still needs a distinct verdict. Agreement on an unrelated
// topic, a sung refrain or the prompt without an answer is not a resolution.
function answer(lines,i){
 const verdict=lines[i];
 if(!confirmation.test(verdict.text)||!closed(verdict))return;
 let echo=lines[i-1];
 if(!echo||!echo.terms.length||!compact(echo)||!closed(echo))return;
 let j=i-1;
 while(j>0&&i-j<=4&&compact(lines[j-1])&&closed(lines[j-1])&&
   !inviting.test(lines[j-1].text)&&shares(lines[j-1],echo))j--;
 if(j>i-2||j<2||!inviting.test(lines[j-1].text)||verdict.start-lines[j].start>9)return;
 const repeated=lines.slice(j,i);
 // Demand a repeated two-word answer or a specific single-word answer.
 if(!echo.terms.some(w=>w.length>=6)||repeated.every(l=>l.terms.length<2)){
  const phrase=l=>l.tokens.slice(1).map((w,k)=>[l.tokens[k],w])
    .filter(pair=>pair.some(word=>echo.terms.includes(word))).map(pair=>pair.join(' '));
  const tail=new Set(phrase(echo));
  if(!repeated.slice(0,-1).some(l=>phrase(l).some(pair=>tail.has(pair))))return;
 }
 let at=-1,connected=false;
 for(let k=j-2;k>=0&&verdict.end-lines[k].start<=32;k--){
  const l=lines[k];
  if(l.excluded||stop.test(l.text)||inviting.test(l.text)||confirmation.test(l.text))break;
  if(question.test(l.text)&&l.terms.length){
   // A side comment may be a question too. Prefer a question whose
   // subject is actually discussed in the following turns.
   const repeatedTopic=lines.slice(k+1,j-1).some(later=>shares(l,later));
   if(connected&&!shares(l,lines[at]))break;
   if(at<0||repeatedTopic){at=k;connected=repeatedTopic}
  }
 }
 if(at<0||!lines.slice(at+1,j-1).some(l=>uncertain.test(l.text)))return;
 return {first:at,turn:j,reply:i,last:i,kind:'answer',share:'Twijfel, antwoord en bevestiging'};
}

// A handoff and a name alone are not enough. Keep a demonstration that
// resolves the initial curiosity, including an independently repeated detail.
function reveal(lines,i){
 if(!definition.test(lines[i].text)||!closed(lines[i])||!lines[i].terms.length)return;
 let questionAt=-1,first=-1;
 for(let k=i-1;k>=0&&lines[i].start-lines[k].start<=22;k--){
  const l=lines[k];
  if(l.excluded||stop.test(l.text)||surprised.test(l.text)||definition.test(l.text))break;
  if(questionAt<0){if(question.test(l.text)&&askObject.test(l.text))questionAt=k;continue}
  if(handoff.test(l.text))first=k;
 }
 if(first<0)return;
 // Keep the start of a split introduction, but never reach across a sentence.
 while(first>0&&lines[first].start-lines[first-1].end<.45&&!sentence.test(lines[first-1].text)&&
  lines[i].start-lines[first-1].start<24&&!lines[first-1].excluded)first--;
 if(!sentence.test(lines[first-1]?.text||'.'))return;
 const reply=i+1;
 if(!lines[reply]||!surprised.test(lines[reply].text)||lines[reply].start-lines[i].end>2)return;
 let show=-1,detail=-1,echo=-1;
 for(let k=reply+1;k<lines.length&&lines[k].end-lines[reply].start<=18;k++){
  const l=lines[k];
  if(question.test(l.text)||stop.test(l.text)||l.excluded)break;
  if(demo.test(l.text))show=k;
  if(detail>=0&&shares(lines[detail],l)&&closed(l)){
   const n=lines[detail].text.match(count)?.[0];
   if(n&&l.text.toLowerCase().includes(n.toLowerCase())){echo=k;break}
  }
  if(show>=0&&count.test(l.text))detail=k;
 }
 if(show<0||echo<0)return;
 let last=echo;
 // Include an immediate short clarification, not the next task.
 if(lines[echo+1]&&/^of\b/i.test(lines[echo+1].text)&&compact(lines[echo+1])&&
  closed(lines[echo+1])&&lines[echo+1].start-lines[echo].end<=.3)last++;
 return {first,turn:i,reply,last,show,kind:'demonstration',share:'Onthulling en demonstratie',wide:true};
}

// An imitation is often transcribed as repeated nonsense. Require an invitation,
// a quote, a repeated utterance, then separate laugh evidence. Flag the actual
// words for the owner. Never generate a quote or a claim about a person's identity.
function impression(lines,i,{laughs}){
 if(!quotation.test(lines[i].text))return;
 let first=-1;
 for(let j=i-1;j>=0&&lines[i].start-lines[j].start<12;j--){
  if(memory.test(lines[j].text)){first=j;break}
 }
 const call=lines[i+1];
 if(first<0||!call||!compact(call)||!call.terms.length||call.start-lines[i].end>.7)return;
 let last=i+1,copies=1;
 for(let k=i+2;k<lines.length&&lines[k].end-call.start<=10;k++){
  const l=lines[k];
  if(!compact(l)||question.test(l.text)||l.start-lines[k-1].end>1.3)break;
  if(shares(call,l))copies++;
  else if(sentence.test(lines[k-1].text)||l.tokens.length>2)break;
  last=k;
 }
 if(copies<2||!closed(lines[last]))return;
 const reactions=between(laughs,call.start,lines[last].end+.3).filter(h=>h.score>=.32);
 if(reactions.length<2||reactions.at(-1).time-reactions[0].time<.45)return;
 return {first,turn:i+1,reply:last,last,kind:'impression',share:'Imitatie en gelach',laughter:true};
}

// Require a change of state between the cue and response. Moving pixels without
// a local rise in energy (or loud conversation without sustained movement) do
// not establish an action. Scores are relative to the same short scene.
function impact(features,from,to){
 const {motion,levels}=features;
 const first=Math.ceil(from),last=Math.floor(to);
 const room=levels.slice(Math.max(0,first-3),Math.ceil(to)+2);
 const active=motion.slice(first,last),sound=levels.slice(first,last);
 if(!valid(room)||!valid(sound)||!valid(active)||sound.length!==last-first||active.length!==sound.length||
    active.length<2||active.filter(v=>v>.055).length<Math.ceil(.65*active.length))return;
 const high=Math.max(...sound);
 // Never let the candidate impulse set its own local baseline.
 room.splice(first-Math.max(0,first-3)+sound.indexOf(high),1);
 const base=median(room);
 if(high<Math.max(.015,base*1.6))return;
 const at=sound.indexOf(high);
 if(active[at]<=.055)return;
 return first+at;
}
function tumble(lines,i,f){
 const launch=lines[i],next=lines[i+1];
 if(!alert.test(launch.text)||!compact(launch))return;
 const until=next?.start??f.duration;
 if(launch.chapterEnd||next?.chapterStart||next?.manual||next?.sensitive||next?.blocked)return;
 if(until-launch.end<4||until-launch.end>14)return;
 let first=i;
 const prev=lines[i-1];
 if(prev&&alert.test(prev.text)&&compact(prev)&&launch.start-prev.end<=1.5)first--;
 if(first===i&&launch.tokens.length<2)return;
 const at=impact(f,launch.end,until);
 if(at===undefined)return;
 const laughs=between(f.laughs,at+.45,until-.2);
 if(laughs.length<3||laughs[0].time-at>3||laughs.at(-1).time-laughs[0].time<1.2||
  laughs.some((l,j)=>j&&l.time-laughs[j-1].time>1.5)||
  !laughs.some(l=>l.score>=.32)&&laughs.length<5)return;
 const end=Math.min(until,laughs.at(-1).time+1.05);
 if(until-end<.3||!visible(f.motion,laughs[0].time,end))return;
 return {first,last:i,kind:'motion-laugh',share:'Actie met aanhoudend gelach',wide:true,
  peak:at,end,laughter:true,reaction:{start:laughs[0].time,end},gap:[launch.end,end]};
}
function closeCall(lines,i,f){
 const reply=lines[i],reaction=lines[i-1],prev=lines[i-2];
 if(!reaction||!surprised.test(reaction.text)||reply.start-reaction.end>1||
    !near.test(reply.text)||!action.test(reply.text)||!closed(reply)||!shares(reaction,reply))return;
 const from=prev?.end??0,until=reaction.start;
 if(until-from<2.8||until-from>10||prev&&(!sentence.test(prev.text)||prev.excluded))return;
 const peak=impact(f,from,until);
 if(peak===undefined)return;
 const start=Math.min(peak-.5,from+.12);
 const next=lines[i+1]?.start??f.duration;
 if(next-reply.end<.4)return;
 return {first:i-1,last:i,kind:'close-call',share:'Actie en uitleg achteraf',wide:true,
   start,peak,reply:i,reaction, end:Math.min(next-.08,reply.end+.85),gap:[start,until]};
}

const notices={
 answer:'Controleer het antwoord en wie het bevestigt.',
 demonstration:'Controleer het voorwerp, de uitleg en eventuele namen of getallen.',
 impression:'Een imitatie kan verkeerd zijn verstaan. Controleer de woorden en het einde van het gelach.',
 'motion-laugh':'Controleer wat er in beeld gebeurt vóór het gelach en of alle uitroepen kloppen.',
 'close-call':'Controleer de actie vóór de uitroep en luister of de uitleg compleet is.'
};
function collect(lines,item,f){
 const {motion,levels,duration,offset,openEnd,audience}=f;
 const {first,turn,reply,last,show,kind,share,wide,laughter=false,gap}=item;
 const span=patch(lines,first,last,item);
 if(!span)return;
 const intro=span[0],final=span.at(-1),prev=lines[first-1],next=lines[last+1];
 const start=item.start??Math.max(0,prev?.end??0,intro.start-.12);
 const end=item.end??Math.min(duration,final.end+(next&&next.start-final.end<.32?0:.24));
 const peak=item.peak??lines[turn].start;
 if(start<0||end>duration||start>=peak||peak>=end||end-start<5||end-start>60||
    start>intro.start||end<final.end||prev&&prev.end>start||next&&next.start<end||
    openEnd&&end>duration-.45||item.start!=null&&(intro.chapterStart||prev?.chapterEnd)||
    item.end!=null&&item.end>final.end+.3&&final.chapterEnd)return;
 const picture=signal(motion,start,end),audio=signal(levels,start,end);
 if(picture.length<Math.floor(end)-Math.floor(start)||audio.length<Math.floor(end)-Math.floor(start)||
   !valid(picture)||!valid(audio)||!loud(levels,start,end))return;
 const before=visible(motion,start,peak+1),after=visible(motion,peak-1,end);
 if(!before||!after){
  if(!item.dialogue||!before&&!after||!f.grid||f.grid.length!==motion.length)return;
  const {localActivity}=require('./exchanges');
  if(!before&&!localActivity(f.grid,start,peak+1)||!after&&!localActivity(f.grid,peak-1,end))return;
 }
 const notice=item.note||notices[kind];
 const beats=[],gaps=[],warnings=[notice];
 for(let j=1;j<span.length;j++){
  const a=span[j-1].end,b=span[j].start;
  if(b-a>2&&!item.dialogue||b-a>3)return;
  if(!item.dialogue||b-a<1.25)continue;
  const speech=new Set((f.voices||[]).filter(s=>Number.isFinite(s?.time)&&s.time>a+.12&&s.time<b-.12&&
   Number.isFinite(s.score)&&s.score>=.6&&s.score<=1).map(s=>s.time));
  if(b-a>2&&speech.size<2)return;
  if(speech.size>=2&&loud(levels,a,b))gaps.push({kind:'audio',start:offset+a,end:offset+b});
 }
 if(gaps.length)warnings.push('Mogelijke spraak tussen twee zinnen. Controleer het geluid en vul ontbrekende woorden aan.');
 if(item.dialogue&&span.some(l=>l.lightEstimate))warnings.push('Eén woord in de aanloop heeft een geschatte tijd. Controleer de timing.');
 const beat=(role,b)=>beats.push({role,start:b.start+offset,end:b.end+offset});
 if(item.peak!==undefined){
  if(gap[0]<start||gap[1]>end||!loud(levels,...gap))return;
  gaps.push({kind:'audio',start:gap[0]+offset,end:gap[1]+offset});
  if(start<intro.start-.3)beat('setup',{start,end:peak});
  else beat('setup',intro);
  beat('visual-change',{start:peak,end:Math.min(item.reaction.start,peak+1)});
  beat(laughter?'laughter':'response',item.reaction);
  if(!laughter)beat('closing',final);
  warnings.push('Geluid zonder ondertiteling. Controleer de ontbrekende woorden.');
 }else{
  beat('setup',intro);
  if(item.attempt!==undefined)beat('attempt',lines[item.attempt]);
  if(item.stakes!==undefined)beat('stakes',lines[item.stakes]);
  beat('turn',lines[turn]);beat('response',lines[reply]);
  if(show!==undefined)beat('visual-change',lines[show]);
  if(last!==reply)beat('closing',final);
 }
 if(span.some(l=>l.words?.some(w=>w.checkText)))warnings.push('Controleer de gemarkeerde woorden tegen het geluid.');
 const evidence=lines[turn]?.text||'Beweging en geluid';
 const response=laughter?'Aanhoudend gelach':lines[reply].text;
 const chat=between(audience,peak,end).slice(0,8).map(x=>x.time+offset);
 return {start,end,peak,kind:share,shareReason:share,storyArc:true,checkBeforeUse:true,
  score:item.peak!==undefined?72:89,turnEvidence:evidence,replyEvidence:response,
  viewerEvidence:{context:item.context??intro.text,curiosity:item.curiosity??intro.text,payoff:evidence,share,story:true},
  components:{laughter,responseSignal:true},
  narrative:{sequence:kind,beats,warnings,gaps,laughter,chat:!!chat.length,audienceTimes:chat,
   leadLimit:0,...(next&&next.start-end<.32&&item.peak===undefined?{nextTurn:next.start+offset}:{}),
   ...(wide?{preserveScreen:true}:{})},explanation:share+'. '+notice};
}
function detect(rows,duration,{motion=[],levels=[],audience=[],laughs=[],offset=0,openEnd=false,blocked=()=>false,reactions}={}){
 if(!Number.isFinite(duration)||duration<5||!Number.isFinite(offset)||offset<0||
  !motion?.length||!levels?.length||!Array.isArray(rows)||!rows.length||
  !Array.isArray(laughs)||!Array.isArray(audience))return [];
 if(rows.some(l=>!l||!Number.isFinite(l.start)||!Number.isFinite(l.end)||l.start<0||l.end<=l.start||l.end>duration+.001))return [];
 const lines=rows.map(l=>{
  const text=typeof l.text==='string'?l.text.trim():'',tokens=tokenize(text);
  const excluded=!tokens.length||tokens.length>50||l.language!=='en'||l.manual||l.sensitive||l.blocked||
   l.uncertainSpeech||l.privacyReview||l.loopAdjusted||l.repetitionDetected||l.sparse||l.laugh||
   !timedWords(l)||l.words.some(w=>w.manual||w.sensitive||w.blocked)||
   !['duration','aligned'].includes(l.timing)||!Number.isFinite(l.quality)||l.quality<.75||l.quality>1||
   stop.test(text)||blocked(l);
  // Existing routes still require reliable timing. The two narrow
  // exceptions below are checked separately at the point of use.
  const estimated=!excluded&&l.words.some(w=>w.estimated);
  const pickupOnly=estimated&&l.words.length>=5&&/^(?:hey|hi|yo|uh|um)[!,]?$/i.test(l.words[0].text)&&
   l.words[0].estimated&&!l.words.slice(1).some(w=>w.estimated);
  const lightEstimate=estimated&&l.words.length>=5&&/^(?:a|an|the|you|we|i|it|he|she|they)$/i.test(l.words[0].text)&&
   l.words[0].estimated&&l.words[0].end-l.words[0].start<=.35&&!l.words.slice(1).some(w=>w.estimated);
  return {...l,text,tokens,terms:norm(tokens),excluded:excluded||estimated,pickupOnly,lightEstimate};
 }).sort((a,b)=>a.start-b.start);
 const seen=new Set(),distinct=[];
 for(const h of laughs){
  if(!h||!Number.isFinite(h.time)||h.time<0||h.time>=duration||!Number.isFinite(h.score)||h.score<.1||h.score>1||seen.has(h.time))continue;
  seen.add(h.time);distinct.push(h);
 }
 const f={motion,levels,offset,openEnd,duration,audience,laughs:distinct.sort((a,b)=>a.time-b.time)};
 const out=[];
 for(const [i,l] of lines.entries()){
  if(l.excluded)continue;
  const item=answer(lines,i)||reveal(lines,i)||impression(lines,i,f)||tumble(lines,i,f)||closeCall(lines,i,f)||
   revealStory.propose(lines,i);
  if(!item)continue;
  const candidate=collect(lines,item,f);
  if(candidate)out.push(candidate);
 }
 if(reactions){
  const physical=require('./physical-response');
  f.grid=physical.localMotion(reactions.frames);
  out.push(...physical.detect(lines,f,reactions));
 }
 if(Array.isArray(reactions?.semantics)){
  const context={...f,voices:Array.isArray(reactions.voices)?reactions.voices:[]};
  for(const item of require('./exchanges').propose(lines,reactions.semantics,context)){
   const candidate=collect(lines,item,context);
   if(candidate&&!out.some(p=>candidate.start<p.peak&&p.peak<candidate.end&&p.start<candidate.peak&&candidate.peak<p.end))out.push(candidate);
  }
 }
 return out;
}
// A word-timed recognizer leaves a small release after the last word. On a
// rapid turn the opening of the next voice can land inside that pad. Remove
// only its supported attack, never audio inside a word or a visual hold.
function release(candidate,last,samples){
 const {start,end,narrative}=candidate,next=narrative?.nextTurn;
 if(!narrative?.sequence||!Number.isFinite(next)||next<end-.001||next-end>.32||
    candidate.manual||candidate.locks?.captions||candidate.segments?.length||!samples||
    Math.abs(samples.length/16000-(end-start))>.025||!last||last.manual||last.chapterEnd||
    !['aligned','duration'].includes(last.timing)||Math.abs(last.end-end)>.001||
    !timedWords(last)||last.words.some(w=>w.estimated||w.manual))return;
 const term=last.words.at(-1),tail=end-term.end;
 if(tail<.08||tail>.31)return;
 const power=from=>{
  const sample=Math.round((from-start)*16000);
  let sum=0;
  for(let k=sample;k<sample+160;k++)sum+=samples[k]**2;
  return Math.sqrt(sum/160);
 };
 let floor=.009,best;
 for(let back=3;back<=Math.min(18,Math.floor(tail*100)-3);back++){
  const t=end-back*.01;
  const before=Math.max(power(t-.06),power(t-.09),power(t-.12));
  const dip=Math.max(power(t-.01),power(t));
  const after=Math.max(power(t+.01),power(t+.02));
  if(before>.02&&after>.02&&dip<floor&&Math.min(before,after)>dip*3){
   floor=dip;best=t;
  }
 }
 return best;
}
module.exports={detect,release};
