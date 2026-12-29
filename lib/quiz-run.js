'use strict';
// Match a recurring answer or tactic across *different* prompts. A row of
// questions with a high score isn't evidence of an interesting callback.
const {timedWords}=require('./short-captions');
const clean=s=>s.toLowerCase().replace(/['’]/g,'').replace(/[^a-z0-9]+/g,' ').trim();
const ended=r=>/[^.…][.!?]["'’”]?$/.test(r.text.trim());
const prompt=/^(?:name|mame|give me|tell me|list) (?:an? |one )?(.+)$/;
const reset=/\b(?:ad break|sponsored by|welcome back|moving on|game over|start(?:ing)? (?:over|from scratch)|restart(?:ing)?|play again|try again from|switching games|(?:first|new|another|next|different|last) (?:game|quiz|run|session|topic|challenge)|round (?:one|1)|question (?:one|1)|(?:final|total|overall) score)\b/;
const regret=/\b(?:would|could|should)(?: have|ve)? (?:got|had|gotten|scored|hit|made|reached) (?:over |at least )?\d+\b/;
const repeated=/\b(?:back to back|two in a row|twice in a row|same (?:answer|method|trick|strat(?:egy)?|move|guess) (?:twice|again|for both)|(?:used|put|said|typed|gave) (?:\w+ ){1,5}(?:twice|again|for both))\b/;
const tactic=/\b(?:method|trick|strategy|strat|technique|move)\b/;
const speculative=/\b(?:never|not|no|cant|cannot|didnt|would|could|should|might|maybe|if|try|trying|hope|going to|gonna|almost|kidding|joking|wrong|instead)\b/;
const reaction=/^(?:(?:oh|yo|bro|wow|wait|dude|chat) )*(?:are you (?:serious|kidding)|no way|what the|what|come on|lets go|yes|oh my|my god|holy|thats (?:crazy|insane|wild|it)|i (?:cant believe|did it)|we did it|wow|really|ha ha)\b/;
const score=/^(?:(?:(?:my|our|the) )?(?:(?:final|total|overall) )?score(?: is| was| of)? |(?:i|we) (?:got|scored|finished with) )?\d{1,5}(?: (?:points?|out of \d+))?$/;
const closed=/\b(?:final|total|overall) score\b/;
const filler=/^(?:ok(?:ay)?|oh|um|uh|yes|yep|yeah|nah|what|wow|no|wait|really|chat|bro|hey|lets go|come on|i dont know|no idea|i know|easy|pass|next)$/;
function usable(r){
 return r?.key&&typeof r.text==='string'&&clean(r.text)===r.key&&Number.isFinite(r.start)&&r.start>=0&&
  Number.isFinite(r.end)&&r.end>r.start&&!r.blocked&&!r.private&&!r.sensitive&&!r.privacyReview&&!r.unresolved&&
  !r.manual&&!r.repetitionDetected&&!r.translated&&!/[@#_]/.test(r.text)&&
  (r.words==null||Array.isArray(r.words)&&r.words.every(w=>typeof w?.text==='string'&&!/[@#_]/.test(w.text))&&timedWords(r));
}
function question(r,i){
 // Some recognizers put the first guess after a comma in the same
 // caption. Keep the whole recording, but don't put the guess in the hook.
 if(!prompt.test(r.key))return;
 const name=r.text.split(',',1)[0].trim();
 const body=prompt.exec(clean(name))?.[1];
 if(!body||/^(?:a|an|me|it|that|this|him|her|them|your|my|the)$/.test(body))return;
 return {i,name,body,replies:new Set()};
}
function matched(rounds,key){
 if(!repeated.test(key)||speculative.test(key))return false;
 const last=rounds.at(-1);
 for(const prior of rounds.slice(0,-1)){
  if(prior.body===last.body)continue;
  const first=prior.body.split(' '),second=last.body.split(' ');
  const related=first.length>2&&second.length>2&&first[0]===second[0]&&first[1]===second[1];
  for(const reply of last.replies){
   if(!prior.replies.has(reply))continue;
   // A recurring boast can link two questions of the same form only
   // when the player explicitly identifies a repeated tactic. Don't
   // guess at homophones or claim that a typed answer was accepted.
   if(related&&tactic.test(key)&&reply.split(' ').length>=3)return true;
   if(!/^(?:i|we|you|its|thats|this|that|oh|hey|chat|bro)\b/.test(reply)&&
      (/\bsame (?:answer|guess)\b/.test(key)||(' '+key+' ').includes(' '+reply+' ')))return true;
  }
 }
 return false;
}
function ending(rows,i){
 // An isolated numeral can be another guess. Require an immediate
 // reaction unless the player actually calls it the final score.
 let last=i;
 while(last+1<rows.length){
  const r=rows[last+1];
  if(!r||r.start-rows[last].end>1.5||r.chapterStart||rows[last].chapterEnd||prompt.test(r.key)||reset.test(r.key))break;
  if(!usable(r)||/^(?:but|actually|just kidding|i meant|no wait|wait no|scratch that)\b|\b(?:misread|wrong score)\b/.test(r.key))return;
  if(!reaction.test(r.key)&&!(last>i&&/\b(?:up|go|baby|bro|dude)$/.test(r.key)))break;
  last++;
 }
 if((last>i||closed.test(rows[i].key))&&ended(rows[last]))return last;
}
function cut(rows,a,b){
 // Leave the start and end of long waits for typing and the verdict.
 // Don't cut through a spoken phrase, or skip a single transcript row.
 const parts=[];
 let lead=.14;
 for(let i=a+1;i<=b;i++){
  if(rows[i].start-rows[i-1].end<=5)continue;
  if(!ended(rows[i-1])&&!prompt.test(rows[i].key))return;
  parts.push([a,i-1,1.5,lead]);
  lead=1.5;
  a=i;
 }
 parts.push([a,b,.32,lead]);
 return parts;
}
function* proposals(rows){
 let run;
 for(let i=0;i<rows.length;i++){
  const r=rows[i],prev=rows[i-1];
  // Limit how far the *evidence* can carry across silence or unrelated
  // talk. The run itself has no target length or fixed number of rounds.
  if(run&&(r?.chapterStart||prev?.chapterEnd||prev&&r&&r.start-prev.end>20||
     r&&r.start-rows[run.rounds.at(-1).i].end>45))run=undefined;
  if(!run&&!prompt.test(r?.key))continue;
  // An unsafe line doesn't authorize a new opener halfway through a
  // game. Wait for a real boundary before considering another run.
  if(!usable(r)||prev&&r.start<prev.end-.001){
   if(run)run.blocked=true;
   continue;
  }
  const result=score.test(r.key);
  if(result&&run?.beat!=null&&r.start-rows[run.beat].end<=10&&ended(r)){
   const last=!run.blocked?ending(rows,i):undefined,first=run.rounds[0];
   const parts=last!=null&&cut(rows,first.i,last);
   if(parts)yield {type:'quizRun',parts,beat:run.beat,name:first.name};
   run=undefined;
   continue;
  }
  if(reset.test(r.key)||regret.test(r.key)||result&&/\b(?:score|finished with)\b/.test(r.key)){
   run=undefined;
   continue;
  }
  const q=question(r,i);
  if(q){
   if(!run&&/^mame /.test(r.key))continue;
   run??={rounds:[]};
   run.beat=undefined;
   if(run.rounds.at(-1)?.i===i-1&&!prev.text.includes(','))run.blocked=true;
   run.rounds.push(q);
   continue;
  }
  if(!run||run.blocked)continue;
  if(run.beat!=null&&speculative.test(r.key)&&!reaction.test(r.key))run.beat=undefined;
  if(run.rounds.length>1&&ended(r)&&matched(run.rounds,r.key))run.beat=i;
  else if(!filler.test(r.key)&&!reaction.test(r.key)&&!result)run.rounds.at(-1).replies.add(r.key);
 }
}
module.exports={proposals};
