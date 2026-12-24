'use strict';
// Observable transcript cues, not estimates of audience retention.
const words=s=>(s.toLowerCase().match(/[a-z0-9]+/g)||[]).filter(w=>w.length>3&&!/^(this|that|what|just|from|when|your|have|they|know|them|here|there|would|some|then|going|really|about|like|where|with|does|been|think|please|ever|want|should|could|their|because|right|guys|okay|yeah|chat|thing|which|something|will|back|said|else|mean|everyone|give|come|only|doing|were|more|much|very|make|tell|time|wait|talking|brother|look|even|first|same|how|into|take|most|also|being|both|never|actually)$/.test(w));
const ask=/^(?:(?:so|yo|okay|wait|hey|well|um|bro|dude|oh|and)[,!. ]+)*(?:who|what|why|where|how|when|which|in which|would|can|could|do|does|did|have|has|is|are|you got|you ever|guess|name|i bet|if you|show me|prove|try to|last chance|one last|wat|wie|hoe|waarom)\b/i;
const turn=/\b(?:instead|except|turns out|you.re|you just|you literally|you look|you got|you said|i thought|i didn.t|i was|i.m not|never mind|actually|that.s not|wrong|lied|lost|won|failed|broke|not even|you can.t|there.s no|but i|but you|only one|at least|your own|you [a-z]+ed|no,? (?:this|that|it|you|i)|correct|it was)\b/i;
const response=/\b(?:no way|what the|oh my|oh god|are you serious|no shot|i knew|wait|chill|no,? no|my bad|insane|crazy|i can.t|what\?|that.s (?:wild|awful|crazy)|why (?:would|did)|stop|how did|bro!|come on|i.m sorry|i.m done|i was over|thank you|no,? my bad)\b/i;
const avoid=/\b(?:porn|disabled|subscribe|sponsor|audio right now|mic check|next (?:person|video|round)|phone number|social security|credit card|password|home address)\b/i;
const clean=(s='')=>s.replace(/\b(\w+(?: \w+){0,3})[ ,]+(?:\1[ ,]+)+/gi,'$1 ').replace(/[\u200b-\u200f]/g,'').replace(/\s+/g,' ').trim();
function check(rows){
 const speech=rows.filter(r=>!r.laugh);
 if(speech.length<3||rows.some(r=>r.repetitionDetected||r.loopAdjusted||avoid.test(r.text)))return;
 if(speech.slice(1).some(l=>/^(?:which |who |in which |what (?:is|was) (?:the |a ))/i.test(l.text)&&l.text.length>28&&l.text.includes('?')))return;
 const first=speech[0],opening=clean(first.text),topic=words(opening);
 if(!ask.test(opening)||opening.length>88||!topic.length||!/[?!]|^(guess|name|i bet|if you|show me|prove|try to|last chance|one last)/i.test(opening))return;
 if(first.end-first.start>3||/(?:\b(\w+)\b[ ,.!]+)(?:\1[ ,.!]+){2}/i.test(opening))return;
 const payoff=rows.at(-2),reaction=rows.at(-1);
 if(!payoff.text||!reaction.laugh&&!reaction.text)return;
 if(payoff.laugh||payoff.start-first.start<1.6||reaction.start-payoff.end>2.6||(!reaction.laugh&&!response.test(reaction.text)))return;
 const reply=clean(payoff.text),newWords=words(reply).filter(w=>!topic.includes(w));
 const echo=topic.some(t=>newWords.some(w=>t.length>=5&&w.slice(-5)===t.slice(-5)&&w!==t)||reply.toLowerCase().includes(t));
 const challenge=/\b(?:guess|name|bet|who would|rather|how many|how much|which|choose|what do you call|win|lose|most likely)\b/i.test(opening);
 const surprise=turn.test(reply)||/\b(?:instead|but|actually|no way|you just|wrong|you.re)\b/i.test(reaction.text);
 if(!newWords.length||(!surprise&&!echo&&!challenge)||reply.endsWith('?')||reply.length>110)return;
 if(!echo&&!challenge&&(!surprise||newWords.length<2))return;
 if(new Set(speech.map(c=>clean(c.text).toLowerCase())).size<speech.length*.78)return;
 const comeback=/\byou said\b/i.test(reply)&&reaction.laugh===true||/^(?:no,? |but |bro,? |oh,? |that.s why )?(?:you.re|you just|you [a-z]+ed|you look|you said|that.s why|look who|at least|your own)\b/i.test(reply);
 if(/^which\b/i.test(opening)&&!echo&&!/\b(?:answer|correct|wrong|right|guessed)\b/i.test(reply))return;
 const twist=challenge&&surprise||comeback||echo&&surprise;
 if(!twist||reply.length>72||/^(if |i think |i guess |maybe )/i.test(reply)||/\b(?:the|but|and|to|is|it|a|an|we|you|they|of|that|told|like|do|get)$/i.test(reply)||/^(what type|how many|what the flip|what.s your name|how are you doing|how.s it going)\b/i.test(opening))return;
 if(!challenge&&!comeback&&(!reaction.laugh||!echo))return;
 if(!reaction.laugh&&/^wait\b/i.test(reaction.text)&&!comeback)return;

 if(!topic.filter(t=>!['looking','cook','doing','watching','talking','today','feeling'].includes(t)).length){
  const concrete=words(speech[1].text).filter(w=>w.length>=6);
  if(!concrete.length||speech[1].end-first.start>3)return;
  topic.push(...concrete);
 }
 const share=echo?'Antwoord grijpt terug op de vraag':challenge?'Kijker kan zelf meespelen':'Onverwachte reactie op een herkenbare vraag';
 return {context:topic.join(' '),curiosity:opening,payoff:reply,share,score:70+Number(comeback)*10+Number(echo)*6+Number(challenge)*4+Number(surprise)*6+Number(!!reaction.laugh)*3};
}
// Remove repeated setup only if a later visual reveal explicitly reintroduces the subject.
function revealCuts(p){
 const rows=p.captions;
 if(p.end-p.start<22)return;
 const setup=rows.find(c=>c.start>=p.start+4&&c.start<p.start+8&&/[.!]$/.test(c.text));
 const reveal=rows.find(c=>c.start>setup?.end+6&&c.start<p.peak-2&&/^(?:oh[.! ]+)?(?:look|watch|here it is|check this out)[.! ]*$/i.test(clean(c.text)));
 if(!setup||!reveal)return;
 const topic=words(rows.slice(0,3).map(x=>x.text).join(' '));
 if(!rows.some(c=>c.start>setup.end&&c.end<=reveal.start&&words(c.text).some(w=>topic.includes(w))))return;
 const answer=rows[1],complete=/^it.s [a-z ]+[.!]$/i.test(answer.text)&&rows[2].start-answer.end>.45;
 const cut=complete?Math.min(answer.end+.6,rows[2].start-.1):setup.end;
 return [{start:p.start,end:cut},{start:reveal.start,end:p.end}];
}
function scan(rows,duration){
 const picks=[];
 for(let i=0;i<rows.length;i++){
  const first=rows[i];if(first.laugh||!first.text||!ask.test(clean(first.text)))continue;
  for(let j=i+1;j<rows.length&&j<=i+18;j++){
   const r=rows[j];
   if(r.start-rows[j-1].end>3.2||r.end-first.start>45||r.end>duration||!r.text&&!r.laugh)break;
   if(j-i<2||r.end-first.start<5||!r.laugh&&!response.test(r.text))continue;
   const cues=rows.slice(i,j+1),evidence=check(cues);
   if(!evidence)continue;
   const start=Math.max(0,first.start-.12),previous=rows[j-1];
   // A courtesy sign-off can run straight into the next exchange.
   const end=/^thank you[.!]?$/i.test(r.text)&&r.start-previous.end>.5?
    Math.min(previous.end+.45,r.start-.15):Math.min(duration,r.end+.45,Math.max(r.end,rows[j+1]?.start??duration));
   let hook=evidence.curiosity.replace(/^(?:(?:so|okay|um|well|bro|oh|hey|wait|yo)[,!. ]+)+/i,'').replace(/^./,s=>s.toUpperCase());
   if(/^(?:what are we looking at|what is that|what.s that)\?/i.test(hook)){
    const label=clean(cues[1].text).match(/^it.s ([a-z ]{3,22})[.!]?$/i)?.[1];
    if(!label)continue;
    hook='Those are supposed to be '+label.toLowerCase()+'? 😭';
   }
   if(hook.length>64||evidence.score<84)continue;
   picks.push({start,end,hook,peak:rows[j-1].start,captions:cues.filter(c=>!c.laugh&&c.start<end),evidence,score:evidence.score,kind:evidence.share});
   break;
  }
 }
 return picks.sort((a,b)=>b.score-a.score);
}
// Existing visual stories need an independent reaction plus a concrete outcome.
function qualify(p){
 if(p.viewerEvidence)return p;
 const lines=(p.captions||[]).filter(l=>l.start>=p.start-.3&&l.end<=p.end+.3);
 const match=scan(lines,p.end+.3).find(x=>x.start-p.start<.9&&p.end-x.end<2);
 if(match)return {...p,viewerEvidence:match.evidence};
 if(!p.storyArc||!p.shareReason||!p.turnEvidence||!p.replyEvidence||p.turnEvidence===p.replyEvidence)return;
 const intro=lines.filter(l=>l.start<p.start+3).map(l=>l.text).join(' ');
 if(!words(intro).length||!ask.test(intro)||!lines.length||p.end-lines.at(-1).end>2)return;
 return {...p,viewerEvidence:{context:words(intro).join(' '),curiosity:intro,payoff:p.turnEvidence,share:p.shareReason}};
}
module.exports={scan,check,revealCuts,qualify};
