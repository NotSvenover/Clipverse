'use strict';

// Offline automatic selection has no quota. Keep the explicit top-N
// control and independent live resource policy. Recompute Infinity after
// loading a job because JSON serializes it as null.
function limit(o,source){
 if(o.selection!=='auto')return o.limits[o.selection]??Infinity;
 if(!source.liveWindow&&!o.fastLive)return Infinity;
 return o.preset==='viral-streamer'?10:o.limits.auto;
}
function automatic(o,source){
 return o.preset==='viral-streamer'&&o.selection==='auto'&&o.range==='story'&&o.storyMix&&o.asr&&
  !o.humorOnly&&!source.liveWindow&&!o.fastLive&&(!source.radar||!!source.radar.scan);
}
const {progress}=require('./exchange');
const pause=/\b(?:ad break|sponsor(?:ed)?|subscribe|discount code|code at checkout|address|phone number|password|credit card|new topic|moving on|next (?:one|round|up|game|player|question|gift)|my turn now|another video|anyway guys|by the way|on another note)\b/i;
const pending=/(?:\.{2,}|…|\b(?:and|but|the|until|because|so|if|then|for|to|a|an|you.ll see|wait for it|let me|about to|hold on|watch this|wait|show me|open it|one more thing|going to|gonna|here we go)[.!, ]*)$/i;
const stop=r=>r&&/[.!]["'’”]?$/.test(r.text)&&!pending.test(r.text);
const block=r=>!r?.text?.trim()||r.blocked||r.manual||r.loopAdjusted||r.repetitionDetected||r.language==='nl'||r.quality===null||
 Number.isFinite(r.quality)&&r.quality<.5||pause.test(r.text);
const joined=(a,b)=>a&&b&&!a.chapterEnd&&!b.chapterStart&&!block(a)&&!block(b)&&b.start-a.end<=4;
const surprise=/\b(?:oh my (?:god|gosh)|no way|are you (?:serious|kidding)|i can.t believe|holy (?:cow|shit)|that.s (?:crazy|insane|wild)|this is (?:crazy|insane)|oh wow|you.re kidding|what the hell)\b/i;
const suspense=/\b(?:what(?:.s| is) (?:in (?:there|here|the)|inside|it|this|that)|is (?:that|this) (?:a|an|the)|which (?:one|of)|guess (?:who|what)|how (?:did|do|much)|i (?:bet|hope) you|if (?:you|i|we|it.s)|you (?:said|told|promised)|i thought (?:you|we|he|she|they)|you (?:would|were) never|(?:you|i) (?:lost|broke|forgot) (?:this|that|my|your|those|the)|open (?:this|that|it|the))\b/i;
const personal=/\b(?:i (?:was (?:gonna|going to|about to) (?:get|buy|order)|(?:did say i |really |always |actually )?wanted (?:this|that|it|one|these|to get)|never thought|can.t believe you|was wrong about|thought you (?:lost|forgot|sold|broke))|i.ve (?:always wanted|been looking for)|you (?:actually |really )?(?:remembered|found it|got (?:it|them|him|her) (?:right )?back|bought me|got me (?:one|the)|kept your promise)|(?:this is|that.s) (?:actually |literally )?(?:exactly (?:what|the)|perfect for|my favorite|the best))\b/i;
const affirm=/\b(?:thank you|thanks (?:man|bro|so)|love (?:it|this|that|you)|that.s (?:literally |actually )?(?:love|perfect|amazing|thoughtful|so|too)|this is (?:literally |actually )?(?:so|perfect|amazing)|i.m glad|(?:you )?got (?:it|him|her|them) (?:right )?back|i appreciate|that.s (?:real )?attention|i was wrong)\b/i;
const emotion=r=>r&&(surprise.test(r.text)||affirm.test(r.text)||personal.test(r.text));
const echoed=(a,b)=>[...a.words].some(w=>w.length>4&&!/^(?:would|these|those|might|crazy|literally|could|thank|right|never|remember|something|always|thought|brother|other|about|amazing|little|please|perfect|there|thing|already|again|gonna|before|everyone|because|wanted|everything)$/.test(w)&&b.words.has(w));
const follow=/^(?:(?:and|but|because|so|that.s why|the fact|of course|i mean)\b|(?:oh|wow|ooh|damn|yeah|nah|no|bro|nice|class|what)[ ,.!]*$)/i;
const lead=/^(?:oh |wait[, ]+|yo[, ]+|bro[, ]+|so[, ]+)*(?:this (?:one )?is for |i (?:got|bought) you |(?:now )?let.s (?:start|move)|next |we.re back|here.s (?:the next|another)|(?:now|alright),? (?:this is|next))/i;

// Older transcripts can contain repeated decoder sentences without the
// modern repetition flag. A short chant or two speakers echoing each other
// is not sufficient. Compare only long phrases inside the proposed cut.
function decoderLoop(lines){
 const tally=new Map();
 let previous='',adjacent=0;
 for(const r of lines){
  const words=(r.text||'').toLowerCase().match(/[a-z0-9]+/g)||[];
  const line=words.join(' ');
  adjacent=line===previous?adjacent+1:1;
  previous=line;
  if(words.length<7)continue;
  if(adjacent>=3)return true;
  const seen=new Set();
  for(let i=0;i+7<=words.length;i++){
   const gram=words.slice(i,i+7).join(' ');
   if(seen.has(gram))continue;
   seen.add(gram);
   const times=(tally.get(gram)||0)+1;
   if(times>=4)return true;
   tally.set(gram,times);
  }
 }
 return false;
}

function develop(lines,duration,{offset=0,openEnd=false,gapKind,motion}={}){
 const out=[];
 // Start at a meaningful response and look backward for its cause. Require
 // either a callback to a concrete subject or an independent reaction.
 for(let i=1;i<lines.length-1;i++){
  const pivot=lines[i];
  if(block(pivot)||!personal.test(pivot.text))continue;
  let last=-1,first=-1,excited=false;
  for(let k=i+1;k<lines.length&&lines[k].end-pivot.start<=12&&joined(lines[k-1],lines[k]);k++){
   const r=lines[k];
   if(lead.test(r.text))break;
   if(stop(r)&&emotion(r)&&r.start>=pivot.end&&r.text.toLowerCase()!==pivot.text.toLowerCase()){last=k;break}
  }
  if(last<0)continue;
  const earlier=progress(pivot,30,true);
  for(let k=i-1;k>=0&&joined(lines[k],lines[k+1])&&earlier(lines[k]);k--){
   const r=lines[k];
   if(surprise.test(r.text))excited=true;
   if(suspense.test(r.text)&&r.end<=pivot.start&&pivot.start-r.start>=3&&
      (echoed(r,pivot)||excited||surprise.test(lines[last].text))){
    first=k;
    if(echoed(r,pivot)||!/\bwhat (?:is|was) (?:that|this|it)\b/i.test(r.text))break;
   }
   if(lead.test(r.text))break;
  }
  if(first<0)continue;
  const cue=lines[first];
  if(!/[.?!]$/.test(cue.text)||/^(?:and|because|but then|which is)\b/i.test(cue.text))continue;
  if(lines[first-1]?.end>cue.start)continue;
  // Include a related answer or the sentence completing the reaction.
  for(let k=last+1;k<lines.length&&joined(lines[k-1],lines[k]);k++){
   const next=lines[k];
   if(lead.test(next.text)||next.start-lines[k-1].end>2.2)break;
   if(stop(lines[k-1])&&!emotion(next)&&!follow.test(next.text)&&!echoed(next,pivot))break;
   if(stop(next))last=k;
  }
  const extra=lines[last+1];
  const q=joined(lines[last],extra)&&stop(extra)&&/!$/.test(extra.text)&&extra.end-lines[last].end<=2?last+2:last+1;
  const identity=lines[q];
  if(joined(lines[q-1],identity)&&/\b(?:what|which|who)\b[^?]{0,42}\?$/i.test(identity.text)&&identity.start-lines[last].end<2){
   for(let k=q+1;k<=q+2&&joined(lines[k-1],lines[k])&&lines[k].end-identity.start<=6;k++){
    if(stop(lines[k])&&/^(?:it.s|that.s|he.s|she.s|it is|that is) [a-z0-9]/i.test(lines[k].text)&&lines[k].words.size){
     last=k;break;
    }
   }
  }
  const proposal=finish(lines,duration,{offset,openEnd,gapKind},first,i,last,'callback','Persoonlijke reactie met aanleiding');
  if(proposal)out.push(proposal);
 }
 const opts={offset,openEnd,gapKind,motion};
 return out.concat(reveals(lines,duration,opts),corrections(lines,duration,opts),exchanges(lines,duration,opts),
  demonstrations(lines,duration,opts),failedTasks(lines,duration,opts),shotDrills(lines,duration,opts),
  require('./exchange').exchanges(lines,duration,opts,{joined,stop,finish}),
  require('./story-threads').find(lines,duration,opts,{block,joined,stop,finish}));
}
function finish(lines,duration,{offset=0,openEnd=false,gapKind},first,i,last,episode,share){
  const cue=lines[first],pivot=lines[i],reply=lines[last],next=lines[last+1];
  if(lines[first-1]?.end>cue.start||cue.end>pivot.start||pivot.end>reply.start||next?.start<reply.end||reply.end-cue.start<9||openEnd&&duration-reply.end<2)return;
  const range=lines.slice(first,last+1);
  if(decoderLoop(range)||range.some(x=>x.end>reply.end)||new Set(range.flatMap(r=>[...r.words])).size<5)return;
  const start=Math.max(0,cue.start-.15,lines[first-1]?.end||0),end=Math.min(duration,next?.start??duration,reply.end+.45);
  const beats=[cue,pivot,reply].map((r,n)=>({role:['setup','turn','response'][n],start:offset+r.start,end:offset+r.end}));
  const gaps=[];
  let through=cue.end;
  for(const r of range.slice(1)){
   if(r.start-through>=2)gaps.push({start:offset+through,end:offset+r.start,kind:gapKind?.(through,r.start)??'unknown'});
   through=Math.max(through,r.end);
  }
  const advice={
   misfit:'Controleer de maat, de vergissing en de oplossing.',
   replacement:'Controleer of de spreker hetzelfde voorwerp terugkrijgt.',
   recall:'Controleer de eerdere uitspraak, de twijfel en het antwoord.',
   correction:'Controleer of de kijker de vergissing in beeld kan zien.',
   demonstration:'Controleer de namen en de antwoorden bij de proef.',
   'lost-contact':'Beluister de stilte en de laatste poging om contact te krijgen.',
   'check-in':'Controleer of de reactie tijdens de stilte zichtbaar blijft.',
   rebuttal:'Controleer of de uitspraak en het tegenargument bij elkaar horen.',
   challenge:'Controleer of de aanleiding voor de reactie zichtbaar is.',
   'shot-drill':'Controleer of de worp, de basket en de reactie in beeld blijven.'
  };
  const warnings=[advice[episode]||'Controleer of de reactie bij de aanleiding hoort.'];
  if(gaps.some(g=>g.kind==='audio'))warnings.push('Geluid zonder ondertiteling. Controleer de ontbrekende woorden.');
  return {start,end,peak:pivot.start,score:84,kind:share,shareReason:share,storyArc:true,checkBeforeUse:true,
   turnEvidence:pivot.text,replyEvidence:reply.text,components:{responseSignal:true},
   viewerEvidence:{context:cue.text,curiosity:cue.text,payoff:pivot.text,story:true,share},
   narrative:{episode,beats,gaps,...(['demonstration','correction','shot-drill'].includes(episode)?{preserveScreen:true}:{}),leadLimit:0,chat:false,laughter:false,audienceTimes:[],warnings},
   explanation:share+'. Vergelijk de aanleiding met de reactie.'};
}

// During a drill the action happens between lines of commentary. Preserve
// the rule and the coach's later instruction without inferring who scored.
function shotDrills(lines,duration,opts){
 const result=[];
 if(!opts.motion?.length)return result;
 const rule=/\bif (?:you|we|anyone|somebody) miss(?:es)? (?:this |the |a |your )?(?:free throw|shot)\b/i;
 const running=/\b(?:run|running|jog|sprints?|suicides?|laps?)\b/i;
 const attempt=/\b(?:can.t shoot|can.t miss|shoot it|make this|take (?:the|your) shot|at the line|let.s see (?:you|him|her) shoot)\b/i;
 const consequence=/^(?:[a-z]+[,!] )?(?:light jog|(?:go |now |start )?(?:run|jog|sprint)(?: it)? (?:back|a lap|to the line|down|half)|(?:half court|down) and back)\b/i;
 for(const [first,cue] of lines.entries()){
  if(block(cue)||!rule.test(cue.text))continue;
  const second=lines[first+1];
  const setup=!stop(cue)&&joined(cue,second)?cue.text+' '+second.text:cue.text;
  if(!running.test(setup))continue;
  let turn;
  for(let k=first+1;k<lines.length;k++){
   const line=lines[k],prev=lines[k-1];
   if(line.end-cue.start>60||block(line)||line.chapterStart||prev.chapterEnd||rule.test(line.text))break;
   if(line.start-prev.end>4){
    const gap=opts.motion.slice(Math.ceil(prev.end),Math.floor(line.start));
    if(line.start-prev.end>14||opts.gapKind?.(prev.end,line.start)!=='audio'||gap.filter(v=>v>.055).length<2)break;
   }
   if(attempt.test(line.text)){turn=k;continue;}
   if(turn===undefined||!consequence.test(line.text)||!stop(line))continue;
   const play=lines[turn];
   if(line.start-play.end<.5||line.start-play.end>8)break;
   const activity=opts.motion.slice(Math.floor(play.end),Math.ceil(line.end));
   if(activity.filter(v=>v>.055).length<2)break;
   const p=finish(lines,duration,opts,first,turn,k,'shot-drill','Vrije worp met een voorwaarde');
   if(p){
    p.viewerEvidence.context=p.viewerEvidence.curiosity=setup;
    p.viewerEvidence.payoff=line.text;
    result.push(p);
   }
   break;
  }
 }
 return result;
}

// A spoken misreading has a different shape from a generic excited answer.
// Keep the original line, the question, the corrected reading and the
// speaker's own verdict. Never infer the word from a title or from chat.
const confusion=/\b(?:what (?:is|does|do|are|kind of|letter|number|symbol)|how (?:do|did|am)|how.s (?:that|this)|which (?:one|of)|is (?:that|this))\b[^.!]{0,80}\?/i;
const realization=/^(?:oh(?:h+)?|ah+|ooh|wait|no|actually|hold on)[,!. ]+(?:(?:that.s|it.s|that is|it is|they.re|i mean|i meant) )?[a-z0-9]/i;
const selfReview=/\b(?:i.m (?:(?:so|really|actually|fucking|an?|such) )*(?:stupid|dumb|blind|idiot|moron|dumbass)|i (?:misread|read (?:that|it) wrong|got (?:that|it) wrong|was wrong|can.t read)|my (?:bad|mistake)|how did i (?:miss|not (?:see|know)))\b/i;
function corrections(lines,duration,opts){
 const out=[];
 for(let i=2;i<lines.length-1;i++){
  const turn=lines[i],reply=lines[i+1];
  if(!realization.test(turn.text)||!turn.words.size||!stop(turn)||!joined(turn,reply)||
    !stop(reply)||!selfReview.test(reply.text)||reply.end-turn.end>5||
    turn.speaker!=null&&reply.speaker!=null&&turn.speaker!==reply.speaker)continue;
  let question=-1,first=-1;
  const earlier=progress(lines[i-1],22,true);
  for(let k=i-1;k>=0&&joined(lines[k],lines[k+1])&&earlier(lines[k]);k--){
   const r=lines[k];
   if(lead.test(r.text)||selfReview.test(r.text))break;
   if(confusion.test(r.text))question=k;
   if(question>k&&stop(r)&&echoed(r,lines[i-1])){first=k;break}
  }
  if(first<0||lines[question].start-lines[first].end>3)continue;
  const p=finish(lines,duration,opts,first,i,i+1,'correction','Vergissing en eigen reactie');
  if(p)out.push(p);
 }
 return out;
}


// Conversational reversals need the original claim. An isolated insult,
// laughter, or a gap by itself cannot establish a relationship or an event.
const defense=/\b(?:the only reason|i (?:just |only )?(?:help(?:ed)?|did it for|tried to help|was trying to|didn.t (?:do|mean))|all i did|i (?:just )?got (?:caught|banned|fired|kicked|suspended))\b/i;
const counter=/\b(?:if you (?:never|didn.t|hadn.t|weren.t)|you wouldn.t have|you (?:still|literally|actually) (?:did|were|said)|you could.ve just)\b/i;
const returnToClaim=/\b(?:exactly|that.s (?:what|why)|that.s (?:my|the) point|how many (?:other )?people|you just proved|so you agree)\b/i;
const closeClaim=/\b(?:you.re welcome|thanks for|thank you for|i rest my case|that.s my point|i proved my point|that.s what i.ve been saying)\b/i;
const newPremise=/^(?:today we|new game|all in all|anyway|moving on|let.s (?:start|move)|next |here.s another|back to )\b/i;
const signature=/\b(?:let me see you|you try (?:it|that)|i.d like to see you|you do it|let.s see you)\b/i;
const directAddress=/^(?:excuse me|hey (?:sir|guys|miss)|sorry to bother|can i ask you|quick question)\b/i;
const silenceCheck=/^(?:yo,? |hey,? |bro,? )?(?:are )?you (?:good|ok|okay|all right|alright)\b.*\?$/i;
const reassurance=/^(?:(?:yeah|yes|yep|nah)[,!. ]+)?i.m (?:good|fine|ok|okay|all right|alright)\b/i;

function exchanges(lines,duration,opts){
 const {motion=[]}=opts,out=[];
 const active=(a,b)=>motion.slice(Math.ceil(a.end),Math.floor(b.start)).filter(v=>v>.055).length>=2;
 for(let f=0;f<lines.length-2;f++){
  const first=lines[f];
  if(block(first)||newPremise.test(first.text))continue;
  if(defense.test(first.text)){
   let pivot=-1,returned=false,last=-1,reason=false;
   const active=progress(first,25);
   for(let k=f+1;k<lines.length&&joined(lines[k-1],lines[k]);k++){
    const r=lines[k];
    if(newPremise.test(r.text)||!active(r,pivot<0&&counter.test(r.text)||pivot>=0&&!returned&&returnToClaim.test(r.text)))break;
    if(pivot<0&&counter.test(r.text)&&r.start-first.start>3)pivot=k;
    if(pivot<0)continue;
    if(returnToClaim.test(r.text))returned=true;
    if(returned&&k>pivot&&(defense.test(r.text)||echoed(r,first)))reason=true;
    if(reason&&stop(r)&&closeClaim.test(r.text)){
     last=k;
     if(!closeClaim.test(lines[k+1]?.text||''))break;
    }
   }
   if(last>pivot&&pivot>f){
    const p=finish(lines,duration,opts,f,pivot,last,'rebuttal','Verweer en tegenargument');
    if(p)out.push(p);
   }
  }
  if(!directAddress.test(first.text)&&!/\b(?:every time|you always|looks? like|you.re getting|you look|nice try|you really think|you think you.re)\b/i.test(first.text))continue;
  let gap=false,question=false,pivot=-1;
  const activeTopic=progress(first,30);
  for(let k=f+1;k<lines.length;k++){
   const prev=lines[k-1],r=lines[k];
   if(block(r)||newPremise.test(r.text)||prev.chapterEnd||r.chapterStart||!activeTopic(r))break;
   if(r.start-prev.end>4){
    if(gap||r.start-prev.end>14||!active(prev,r))break;
    gap=true;
   }
   if(k<=f+2&&r.start-first.start<5&&/\?/.test(r.text))question=true;
   if(!gap)continue;
   if(silenceCheck.test(r.text)){
    const answer=lines[k+1];
    if(joined(r,answer)&&reassurance.test(answer.text)&&answer.start-r.end<2&&
       r.end<=answer.start&&r.start-first.end>5&&first.words.size>=2&&(stop(answer)||(!opts.openEnd&&!lines[k+2]&&/^(?:yeah[, ]+)?i.m (?:good|fine|okay|ok)(?: (?:bro|man|dude))?$/i.test(answer.text)))){
     const p=finish(lines,duration,opts,f,k,k+1,'check-in','Plagerij, stilte en antwoord');
     if(p)out.push(p);
    }
    break;
   }
   if(!question)continue;
   if(pivot<0&&/\bwhy (?:the \w+ )?(?:are|were) you (?:laughing|smiling|giggling)\b/i.test(r.text))pivot=k;
   if(pivot>f&&k>pivot&&signature.test(lines.slice(pivot+1,k+1).map(l=>l.text).join(' '))&&(/[?!]$/.test(r.text)||!opts.openEnd&&!lines[k+1]&&stop(r))){
    if(joined(r,lines[k+1])&&/^(?:let |give me|gimme|i.ll|go ahead)/i.test(lines[k+1].text))continue;
    const p=finish(lines,duration,opts,f,pivot,k,'challenge','De reactie draait de rollen om');
    if(p)out.push(p);
    break;
   }
  }
 }
 return out;
}

// A claimed skill, a challenge, several distinct attempts and a dispute
// over the result. Do not equate giving an answer with getting it right.
const capability=/\b(?:do you (?:actually |really )?(?:know|remember)|can you (?:really )?(?:name|remember|guess|list|tell))\b.*\?/i;
const demonstration=/\b(?:prove it|prove that|show us|let.s (?:see|test)|i don.t believe you|put (?:me|you) to the test)\b/i;
const demand=/\b(?:tell me|name (?:them|all|every)|list (?:them|all|every)|give (?:us|me)|show me|start with)\b/i;
const reactionToProof=/\b(?:edit (?:out|him|her|that|me|this)|cut (?:him|her|that|this|it) out|he (?:actually |really )?(?:knew|got)|she (?:actually |really )?(?:knew|got)|you (?:actually |really )?(?:knew|got them|did it))\b/i;
const verdict=/\b(?:keep (?:that|this|it) in|leave (?:that|this|it) in|i told you|i knew it|i stand corrected|i take it back|i owe you|i.m impressed)\b/i;
function demonstrations(lines,duration,opts){
 const out=[];
 for(let f=0;f<lines.length-4;f++){
  const first=lines[f];
  if(block(first)||!capability.test(first.text)||first.words.size<2)continue;
  let challenge=false,task=false,pivot=-1;
  const answers=new Set();
  const active=progress(first,20);
  for(let k=f+1;k<lines.length&&joined(lines[k-1],lines[k]);k++){
   const r=lines[k];
   if(newPremise.test(r.text)||capability.test(r.text))break;
   const answer=/\d|[?!]$/.test(r.text)&&r.text.length>6;
   if(!active(r,!challenge?demonstration.test(r.text):!task?demand.test(r.text):pivot<0&&answer))break;
   if(!challenge){challenge=demonstration.test(r.text);continue}
   if(!task){task=demand.test(r.text);continue}
   if(pivot<0){
    if(reactionToProof.test(r.text)){
     if(answers.size<2)break;
     pivot=k;
    }else if(answer)answers.add(r.text.toLowerCase());
    continue;
   }
   if(r.start-lines[pivot].end>6)break;
   if(!verdict.test(r.text)||!stop(r))continue;
   const next=lines[k+1];
   const last=joined(r,next)&&verdict.test(next.text)&&stop(next)&&next.end-r.end<1.6?k+1:k;
   const p=finish(lines,duration,opts,f,pivot,last,'demonstration','Bewijs en weerwoord');
   if(p)out.push(p);
   break;
  }
 }
 return out;
}

// An instruction can fail because the other participant disappears. The
// empty call and the second attempt to reach them are part of the punchline.
const invitation=/\b(?:welcome to|(?:got|have|show you) (?:a |this )?(?:\w+ )?(?:trick|challenge|game|riddle|magic)|let.s (?:start|play|try))\b/i;
const command=/\b(?:take|choose|pick|name|select|think of|draw|give me) (?:any|a|an|one|your|the) \w{3,}/i;
const obstacle=/\b(?:i (?:do not|don.t|can.t|cannot)|there.s no|it.s (?:broken|gone)|you (?:broke|lost)|not working|camera.s (?:off|broken))\b/i;
const disconnected=/^(?:hello|you there|are you there|where did (?:he|she|they|you) go|can you hear me|did (?:he|she|they) leave)[?.! ]*$/i;
function failedTasks(lines,duration,opts){
 const out=[];
 for(let i=0;i<lines.length-3;i++){
  const prompt=lines[i];
  if(block(prompt)||!command.test(prompt.text)||!stop(prompt))continue;
  let first=i,problem=-1;
  for(let f=i-1;f>=0&&prompt.start-lines[f].start<=11&&joined(lines[f],lines[f+1]);f--){
   if(newPremise.test(lines[f].text)||disconnected.test(lines[f].text))break;
   if(invitation.test(lines[f].text)&&stop(lines[f]))first=f;
  }
  const active=progress(prompt,20);
  for(let k=i+1;k<lines.length&&joined(lines[k-1],lines[k]);k++){
   const r=lines[k];
   if(newPremise.test(r.text)||!active(r,problem<0&&obstacle.test(r.text)))break;
   if(problem<0&&obstacle.test(r.text)){problem=k;continue}
   if(problem<0||!disconnected.test(r.text)||r.start-lines[k-1].end<1)continue;
   const next=lines[k+1];
   const again=next&&disconnected.test(next.text)&&next.start-r.end>1&&next.start-r.end<6&&
    !block(next)&&!r.chapterEnd&&!next.chapterStart;
   if(!again&&(!next&&opts.openEnd||next&&next.start-r.end<1))break;
   const p=finish(lines,duration,opts,first,problem,again?k+1:k,'lost-contact','Opdracht zonder antwoord');
   if(p)out.push(p);
   break;
  }
 }
 return out;
}

const preparation=/\b(?:unbox|open(?:ing)? (?:this|the|that|it)|pack(?:age)?|unwrap)\b/i;
const hold=/\b(?:(?:wait[,\s]+){2}wait|(?:need|get|find|grab|bring)(?: me)? (?:a |the |some )?(?:\w+ )?(?:knife|scissors|opener)|don.t show|not yet|hold on)\b/i;
const handoff=/\b(?:this (?:one )?is for \w+|(?:difficult|hard|easy) (?:person )?to (?:buy|shop|get|give)|i (?:got|bought|made) you |i hope you like)\b/i;
const evaluation=/\b(?:nice (?!one|try|to|of)\w{3,}|(?:he.s|she.s|it.s|that.s) (?:a |an )?(?:monster|beast|legend|beauty|classic|rare|incredible|perfect)|i love (?:this|it|that)|thank you (?:for|so much))\b/i;

// Resolve a delayed reveal only when we hear both an intervening reaction
// and a specific appraisal. Never jump over a chapter to complete a setup.
function reveals(lines,duration,opts){
 const out=[];
 for(let first=0;first<lines.length-2;first++){
  const cue=lines[first];
  const opening=preparation.test(cue.text)&&/^(?:wait,? |so |now )?(?:is|do|how|what|which|can|open|unbox)/i.test(cue.text);
  if((!opening&&!handoff.test(cue.text))||block(cue)||/^(and|but|because)\b/i.test(cue.text))continue;
  if(!/[.?!]$/.test(cue.text)&&!(opening&&joined(cue,lines[first+1])&&/\?$/.test(lines[first+1].text)))continue;
  let ready=false,pivot=-1;
  const active=progress(cue,30);
  for(let k=first+1;k<lines.length&&joined(lines[k-1],lines[k]);k++){
   const r=lines[k];
   if(/^((?:alright|ok(?:ay)?),? )?(?:number two|second one|this (?:one )?is for |another one|time for )\b/i.test(r.text))break;
   const show=opening?/\b(?:first (?:one|card|item)|number one|turn it over|flip it|show us|here it is)\b/i.test(r.text):handoff.test(r.text);
   if(!active(r,show||ready&&pivot<0&&surprise.test(r.text)))break;
   if(hold.test(r.text)){ready=false;pivot=-1;continue}
   if(show){
    ready=true;continue;
   }
   if(!ready)continue;
   if(pivot<0&&surprise.test(r.text)&&r.start-cue.start>=2){pivot=k;continue}
   if(pivot<0||!stop(r)||!evaluation.test(r.text)||r.end-lines[pivot].end>18)continue;
   if(!lines.slice(pivot+1,k+1).some(l=>l.words.size&&!surprise.test(l.text)))continue;
   let last=k;
   while(last+1<lines.length&&lines[last+1].end-r.end<=3&&joined(lines[last],lines[last+1])&&
     stop(lines[last+1])&&/^(class|wow|nice|perfect|amazing|thank you)[.!]$/i.test(lines[last+1].text))last++;
   const p=finish(lines,duration,opts,first,pivot,last,'reveal','Onthulling met oordeel');
   if(p)out.push(p);
   break;
  }
 }
 return out;
}

// Preserve existing complex edits. On a continuous shot we can safely
// retain a closing thank-you when it explicitly mentions the same object.
function resolve(p,lines,duration,{offset=0,openEnd=false}={}){
 const n=p.narrative;
 if(!n||n.dependencies||n.sequence||n.narrated||n.tight||p.segments?.length||p.manual||n.episode)return p;
 // Rows are ordered by source time. A cross-window pass can contain the
 // whole VOD, so avoid rescanning it for each candidate.
 const lowerBound=time=>{
  let lo=0,hi=lines.length;
  while(lo<hi){
   const mid=Math.floor((lo+hi)/2);
   if(lines[mid].start<time)lo=mid+1;else hi=mid;
  }
  return lo;
 };
 const at=lowerBound(p.peak);
 if(lines[at]?.start!==p.peak)return p;
 const scene=lines.slice(lowerBound(p.start),lowerBound(p.end));
 if(scene.some(r=>preparation.test(r.text))){
  const unfinished=scene.findLastIndex(r=>r.start>=p.end-6&&hold.test(r.text));
  if(unfinished>=0&&!scene.slice(unfinished+1).some(r=>emotion(r)||evaluation.test(r.text)))return;
 }
 const pivot=lines[at];
 if(!/^(?:that.s|it.s|this is|that is) (?:a|an|the) /i.test(pivot.text)||!pivot.words.size)return p;
 let appreciation=false;
 for(let k=at+1;k<lines.length&&lines[k].end-p.end<=10&&joined(lines[k-1],lines[k]);k++){
  const r=lines[k],next=lines[k+1];
  if(lead.test(r.text)||r.start-lines[k-1].end>2)break;
  if(r.start<p.end)continue;
  if(affirm.test(r.text)||/\bperfect (?:addition|fit|match)\b/i.test(r.text))appreciation=true;
  if(!appreciation||!stop(r)||!/\b(?:thanks|thank you|appreciate)\b/i.test(r.text)||
     ![...pivot.words].some(w=>r.words.has(w))||next?.start<r.end||openEnd&&duration-r.end<2)continue;
  const end=Math.min(duration,next?.start??duration,r.end+.35);
  return {...p,end,narrative:{...n,beats:[...n.beats.filter(b=>b.role!=='closing'),{role:'closing',start:offset+r.start,end:offset+r.end}]}};
 }
 return p;
}

module.exports={limit,automatic,develop,resolve,decoderLoop,stop};
