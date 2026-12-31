'use strict';
// Use a repeated subject as the bridge. A puzzle prompt, swear or a
// surprised face alone cannot tell us whether the exchange is complete.
const ended=r=>/[^.…][.?!]["’”']?$/.test(r?.text?.trim()||'');
const next=(rows,i,sec,re)=>{
 for(let j=i+1;j<rows.length&&rows[j].start-rows[i].end<=sec;j++){
  if(rows[j].chapterStart||rows[j-1].chapterEnd)return;
  if(re.test(rows[j].key))return j;
 }
};
const advice=/^(?:what (?:the (?:hell|fuck) )?does )?(incognito|private browsing|private mode|reader mode|full screen|low latency mode|dark mode) mean$/;
const obstacle=/^(?:whoa |wait |bro )?(?:what (?:the (?:hell|fuck) )?are (?:these|all these)|why (?:do i have|are there) (?:all )?these) (?:fucking |stupid |annoying )?(ads|pop ups|popups|warnings|notifications|errors)$/;
const back=/^(?:ban|time out|mute|where is|wheres) (?:the |that )?(?:guy|person|viewer|dude|one) (?:in chat )?(?:that|who) (?:said|suggested|recommended) (?:try |use )?(.+)$/;
function adviceGoneWrong(rows,i){
 const tag=advice.exec(rows[i].key)?.[1];
 if(!tag||!ended(rows[i]))return;
 const first=rows[i-1]?.key===tag&&ended(rows[i-1])&&rows[i].start-rows[i-1].end<.7?i-1:i;
 const effect=next(rows,i,45,obstacle);
 if(effect===undefined||!ended(rows[effect]))return;
 const reason=obstacle.exec(rows[effect].key)[1];
 const last=next(rows,effect,105,back);
 if(last===undefined||!ended(rows[last])||back.exec(rows[last].key)[1]!==tag)return;
 const complaint=new RegExp('^i (?:cant|can not|cannot) (?:play|read|do (?:it|this)) with (?:all )?(?:these|the) '+reason+'$');
 const failed=last-1>effect&&complaint.test(rows[last-1].key)?last-1:last-2;
 if(failed<=effect||!complaint.test(rows[failed].key)||!ended(rows[failed])||rows[last].start-rows[failed].end>4||
    last-failed===2&&!/^(?:oh my (?:god|gosh) )?i (?:cant|cannot) (?:do (?:it|this)|play)$/.test(rows[failed+1].key))return;
 const end=effect+1<failed&&/^what (?:the (?:hell|fuck) )?is this$/.test(rows[effect+1].key)&&ended(rows[effect+1])&&
  rows[effect+1].start-rows[effect].end<.8?effect+1:effect;
 if(rows.slice(first,last+1).some(r=>/[@#_]|\b(?:username|password|address|sponsor|next game|new game|different game|ad break)\b/i.test(r.text)))return;
 return {type:'advice',parts:[[first,i,.22],[effect,end,.24],[failed,last,.28]],beat:failed,
  name:rows[i].text,title:'Chat suggested '+tag};
}
function puzzle(rows,i){
 const q=rows[i],answer=rows[i+1];
 if(!ended(q)||!answer||answer.start-q.end>2||q.chapterEnd||answer.chapterStart)return;
 // A proposed answer followed by an explicit admission of where it came
 // from. Preserve a little of the thinking pause, not six seconds of typing.
 if(/^name (?:a|an|one) (?:part|component|type|kind|member|element|character) (?:of|from|in) (?:the |a )?[a-z ]{3,42}$/.test(q.key)&&
    ended(answer)&&/^[a-z]{5,}(?: [a-z]+){0,4}$/.test(answer.key)){
  const end=rows[i+2];
  if(ended(end)&&end.start-answer.end<=10&&/^(?:(?:chat|chad|guys|bro) )?(?:(?:im gonna be honest|honestly|to be honest) )?i (?:stole|got|copied|learned) (?:that|this|it) from (?:a|the|some) (?:movie|film|book|video|show)$/.test(end.key)){
   const gap=end.start-answer.end;
   return {type:'admission',parts:gap>2.5?[[i,i+1,.78],[i+2,i+2,.16,.22]]:[[i,i+2,.16]],beat:i+2,name:q.text};
  }
 }
 // Keep the actual prompt. A boast or the mere presence of text on
 // screen cannot establish what the player was asked to do.
 const what=/^what (?:the (?:hell|fuck) )?is (?:an? )?([a-z]+(?: [a-z]+){0,2})$/;
 if(!/^(?:name|mame) (?:an? )?[a-z ]{3,32}$/.test(q.key)||!/^(?:oh |bro )?(?:this is|thats|this ones) (?:so |too )?easy$/.test(answer.key)||!ended(answer))return;
 const end=next(rows,i+1,36,what);
 if(end===undefined||end<i+4||end>i+8||!ended(rows[end]))return;
 const item=what.exec(rows[end].key)[1],follow=rows[end+1];
 if(item!==q.key.replace(/^(?:mame|name) (?:an? )?/,'')||!ended(follow)||follow.start-rows[end].end>1.3||
    !/^(?:do you|are you|does it|is that|why (?:is|would)) /.test(follow.key)||
    !/\b(it|them|that|one|those|this)\b/.test(follow.key)&&!item.split(' ').some(k=>follow.key.split(' ').includes(k)))return;
 const guesses=rows.slice(i+2,end);
 if(guesses.some(r=>r.key.split(' ').length>4||/^(?:next|name|mame|new|round|chat|skip|never|no idea)\b/.test(r.key))||
    !ended(guesses.at(-1))||!guesses.some(r=>r.text.endsWith('?'))||rows[end].start-guesses.at(-1).end<1)return;
 return {type:'confidence',parts:[[i,end-1,.37],[end,end+1,.09]],beat:end,name:rows[end].text};
}
// A denial is only interesting when the same mistake is verified later
// and the speaker admits it. Never use a generic "oh my god" as proof.
const missed=/^(?:(?:bro|brother|dude|chat) )?you(?:ve)? missed (?:(?:a|the|one|two|three|four|a few|several|multiple|an open|a free|an easy) )?(?:check ?mates?|mates?|free throws?|penalt(?:y kicks?|y|ies)|headshots?|shots?|goals?)(?: in (?:one|two|three|1|2|3)| (?:twice|(?:two|three|four|five|\d+) times|again|lately|there))?(?: (?:this (?:game|round|match)|on that play|in this (?:game|round|match)))?$/;
const denial=/^(?:(?:bro|nah|no) )?(?:cap|thats cap|no i didnt|i didnt|no i did not|i did not|youre lying|thats a lie)$/;
const admits=/^(?:(?:oh my (?:god|gosh)|oh|wait|wow|damn|youre right) )?i (?:actually |really )?did miss (?:it|that|one|them)$/;
function mistake(key){
 if(!missed.test(key))return;
 if(/\bmates?\b|\bcheckmates?\b/.test(key))return 'mate';
 return key.match(/\b(free throw|penalt|headshot|shot|goal)/)?.[0];
}
const anchor={
 mate:/\b(?:chess (?:game|match)|(?:won|lost|win|lose) (?:at |in )?chess|check ?mates?)\b/,
 'free throw':/\b(?:free throws?|basketball game)\b/,
 penalt:/\b(?:penalty (?:shootout|kick)|shootout|spot kick)\b/,
 goal:/\b(?:open (?:goal|net)|soccer game|football match)\b/,
 headshot:/\b(?:last kill|headshot|one shot to win)\b/,
 shot:/\b(?:open shot|game winner|shot to win|buzzer beater)\b/
};
const sameGame=/\b(?:this (?:game|round|match)|on that play)$/;
// Adjacency alone is weak evidence. Only rescue an unanchored claim
// with a completed play that the speaker places here or just now.
const result=/^(?:(?:bro|dude|chat) )?(?:i|we|you|he|she|they) (?:(?:have|has) )?(just )?(won|lost|got|scored|hit|saved) (.+)$/;
function setup(row,subject){
 if(!/[^.…][.!]["’”']?$/.test(row.text?.trim()||''))return false;
 const play=result.exec(row.key);
 if(!play||!anchor[subject].test(row.key))return false;
 const [,recent,verb,object]=play;
 if(!recent&&!/^this /.test(object))return false;
 const item=object.replace(/^(?:this|that|a|the|at|in) /,'');
 // Match the whole object. Trailing qualifiers like "last week" or
 // "in another game" change the meaning of an otherwise valid opener.
 if(subject==='mate')return /^(?:won|lost)$/.test(verb)?/^chess(?: game| match)?$/.test(item):verb==='got'&&/^check ?mate$/.test(item);
 return item.match(anchor[subject])?.[0]===item;
}
// Counts are part of the accusation. "Mate in three" means a sequence
// of moves, not three separate misses. Never use general advice as proof.
function count(key){
 const n=key.match(/\b(two|three|four|five|\d+) times\b|\bmissed (two|three|four)\b/);
 const value=n?.[1]||n?.[2];
 if(value)return ({two:2,three:3,four:4,five:5})[value]??Number(value);
 return /\btwice\b/.test(key)?2:/\b(?:few|several|multiple|mates|checkmates|penalties|shots|goals|throws|headshots)\b/.test(key)?null:1;
}
function sameMistake(a,b){
 if(/\b(?:lately|again)\b/.test(a+' '+b)||!sameGame.test(b))return false;
 const n=count(a),moves=/\bin (?:one|two|three|1|2|3)\b/;
 return n>0&&n===count(b)&&a.match(moves)?.[0]===b.match(moves)?.[0];
}
// Recheck only stories that depend on a spoken premise, against the
// first three seconds of *played* audio, including any leading pause.
function missingSetup(p){
 const kind=p.discovery.kind;
 if(kind==='call-challenge')return require('./call-exchanges').missingSetup(p);
 const {opensWith}=require('./opening-read');
 if(kind==='withdrawn-plan'){
  // A complete short cue is sufficient even with estimated word times.
  // Never claim the question fits by extrapolating part of a longer cue.
  const first=p.captions[0];
  return first.end-p.start>3||!(first.quality>=.65&&first.quality<=1)||first.uncertainSpeech||first.checkText||
   !require('./short-captions').timedWords(first)||first.words.some(w=>w.checkText||w.cutSound||w.uncertain);
 }
 if(kind==='object-explanation'){
  const prompt=p.captions[0].text.toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
  return !opensWith(p,{test:words=>words===prompt||words.startsWith(prompt+' ')});
 }
 if(kind==='quiz-run')return !opensWith(p,/^(?:name|give me|tell me|list) (?!(?:an?|one|the|your|my|his|her|this|that|some)$)\w+/);
 if(kind==='clock-reversal')return !opensWith(p,/\b(?:time|clock|seconds?)\b/)&&!require('./clock-reversal').timedPrediction(p);
 if(kind==='last-try')return !opensWith(p,/\b(?:game|round|match|run|try|attempt)\b/);
 if(!['quiz-reversal','quiz-admission','missed-mate','denied-mistake'].includes(kind))return false;
 const first=p.captions[0].text.toLowerCase().replace(/['’]/g,'').replace(/[^a-z0-9]+/g,' ').trim();
 if(kind.startsWith('quiz-')&&!first.startsWith('name '))return true;
 if(!kind.startsWith('quiz-')&&missed.test(first)){
  const subject=mistake(first);
  if(!sameGame.test(first)||!anchor[subject].test(first))return true;
 }
 return !opensWith(p,first);
}
function deniesMistake(rows,i){
 const claim=rows[i],subject=mistake(claim.key);
 if(!subject||!ended(claim)||!denial.test(rows[i+1]?.key)||rows[i+1].start-claim.end>1.5)return;
 let push=i+1;
 while(push<i+3&&denial.test(rows[push+1]?.key)&&rows[push+1].start-rows[push].end<.8)push++;
 if(!ended(rows[push])||rows[push+1]?.start-rows[push].end<.4)return;
 const evidence=next(rows,push,75,missed);
 if(evidence===undefined)return;
 // Someone in chat may repeat the accusation before the independent
 // confirmation. Keep one clean exchange, without duplicating a beat.
 let proof=evidence;
 if(mistake(rows[proof].key)===subject&&denial.test(rows[proof+1]?.key)){
  proof=next(rows,proof,65,missed);
 }else if(i>1&&denial.test(rows[i-1].key)&&rows[i].start-rows[i-1].end<1.5)return;
 if(proof===undefined||!ended(rows[proof])||mistake(rows[proof].key)!==subject||
    rows[proof].start-rows[push].end<2||rows[proof].start-claim.start>80)return;
 if(!sameMistake(claim.key,rows[proof].key))return;
 const prior=rows[i-1];
 const needsLead=!sameGame.test(claim.key)||!anchor[subject].test(claim.key);
 const start=needsLead&&prior&&!prior.chapterEnd&&!claim.chapterStart&&prior.end<=claim.start&&
  claim.start-prior.end<=1&&setup(prior,subject)?i-1:i;
 const turn=next(rows,proof,8,admits);
 if(turn===undefined||!ended(rows[turn]))return;
 const last=admits.test(rows[turn+1]?.key)&&ended(rows[turn+1])&&rows[turn+1].start-rows[turn].end<=1?turn+1:turn;
 for(let j=i+1;j<=last;j++){
  if(!(rows[j].start>=rows[j-1].end-.001&&rows[j].end>rows[j].start))return;
 }
 for(let j=push+1;j<turn;j++){
  if(j===proof||j===evidence)continue;
  if(/\b(?:missed|miss it|kidding|joking|just a joke|different (?:game|round)|new round|earlier game|last game|but i didnt)\b/.test(rows[j].key))return;
  if(j>proof&&denial.test(rows[j].key))return;
 }
 if(rows[last+1]?.start-rows[last].end<1&&/^(?:not|but|actually no|just kidding|im kidding|kidding|i was joking)\b/.test(rows[last+1].key))return;
 const parts=[[start,push,.2]];
 if(rows[turn].start-rows[proof].end<1)parts.push([proof,last,.1]);
 else parts.push([proof,proof,.16],[turn,last,.1]);
 return {type:subject==='mate'?'missedMate':'deniedMistake',parts,beat:proof,name:claim.text};
}
// A gesture ("this?") can do the work of a noun. Only resolve it when
// the same conversation identifies one unambiguous object. Keep the
// follow-up, listening pause and explanation in the original order.
function objectExplanation(rows,i){
 const ask=/^what happened to your(?: (\w+))?$/.exec(rows[i].key);
 if(!ask)return;
 const item=/\bmy (shirt|jacket|hoodie|sweater|shoes|glasses|hat|phone|monitor|controller|headset|keyboard|bike|car|watch|chair|desk|bag|laptop|camera|mic)\b/g;
 const at=j=>rows[j]?.key||'';
 const point=/^(?:(?:um|uh|oh) )?(?:this|this one|you mean this)$/.test(at(i+1));
 if(!point&&!ask[1]||point&&!/^(?:yes|yeah|yep|that one|right)$/.test(at(i+2)))return;
 const answer=i+(point?3:1),follow=answer+1;
 if(!/^(?:i (?:got|was|had|broke|lost|dropped|left)|it (?:got|was|fell|broke)|someone)\b/.test(at(answer))||
    !/^(?:by |from |with )?(?:who|what|how|where|why)\b/.test(at(follow))||
    !/\?$/.test(rows[follow].text.trim())||!ended(rows[follow+1]))return;
 const objects=new Set();
 for(let j=i+1;j<rows.length&&rows[j].start-rows[i].start<35;j++){
  const r=rows[j];
  if(/\b(?:new topic|next question|actually no|just kidding|subscribe|sponsored|you mean the|never mind)\b/.test(r.key))return;
  for(const match of r.key.matchAll(item))objects.add(match[1]);
  if(j<=follow||!ended(r)||!r.key.match(item)||r.key.split(' ').length<6)continue;
  // With the noun missing, a casual mention of a possession isn't
  // enough. Require an action on that object in the explanation.
  if(!ask[1]&&!/\b(?:(?:tore|ripped|broke|ate|bit|stole|grabbed|took|dropped|lost|smashed|ruined|damaged|cut|chewed|destroyed)|(?:eating|biting|chewing|ate|bit|cut)(?: away)? (?:at|through|into)) my \w+$/.test(r.key))return;
  const [noun]=objects;
  if(objects.size!==1||ask[1]&&noun!==ask[1]||rows[j+1]?.start-r.end<1&&
     /^(?:but |except |no |actually |just kidding|im kidding|wait )/.test(at(j+1)))return;
  const name='What happened to the '+noun+'?';
  return {type:'objectExplanation',name,title:ask[1]?null:name,beat:follow+1,parts:[[i,j,.22,.14]]};
 }
}
// A proposed excuse is not the event. Keep the goal, the hypothetical,
// the actual conversation, and the reaction to learning it cannot work.
// Only link a later call if both the task AND its subject are repeated.
function foiledPlan(rows,i){
 const goal=/^(?:so |wait )?how (?:do|can) i get ([a-z0-9]{2,18}) to (repost|share|like) (?:this|it|my (?:post|video|tik ?tok))$/.exec(rows[i].key);
 if(!goal||!ended(rows[i])||/^(?:me|you|someone|them|anyone|everybody|him|her|us|people)$/.test(goal[1]))return;
 const plan=next(rows,i,70,/^what if i (?:tell|say to) \w+ i (?:have|need|got) to (?:feed|walk|brush) \w+\b/);
 if(plan==null)return;
 const [,verb,name]=/\bto (feed|walk|brush) (\w+)\b/.exec(rows[plan].key);
 if(name.length<3||/^(?:the|them|that|some|our|your|him|her|this)$/.test(name))return;
 const sentence=from=>{
  for(let j=from;j<=from+2&&rows[j]&&rows[j].end-rows[from].start<10;j++)if(ended(rows[j]))return j;
 };
 const finish=sentence(plan);
 if(finish==null||!rows.slice(plan,finish+1).some(r=>r.key.includes(goal[2]+' it')))return;
 const task=verb+' '+name;
 const talked=next(rows,finish,360,new RegExp('^'+goal[1]+' (?:said|told me) i (?:had|have|need|needed) to '+task+'\\b'));
 if(talked==null)return;
 const repeat=next(rows,talked,12,new RegExp('^(?:you|do you|did you).{0,30}\\b'+task+'$'));
 if(repeat==null||!rows[repeat].text.trim().endsWith('?'))return;
 const done={feed:'fed',walk:'walked',brush:'brushed'}[verb];
 const turn=next(rows,repeat,12,new RegExp('^(?:i|we|he|she|they|\\w+) (?:have |had )?already '+done+' (?:him|her|it|'+name+')$'));
 if(turn==null)return;
 const reply=rows[turn+1];
 if(!reply||reply.start-rows[turn].end>1.5||!ended(reply)||!/^(?:oh |wait |okay |ok |wow )/.test(reply.key))return;
 const callback=next(rows,turn+1,36,new RegExp('^(?:wait |so |but |then )*if (?:\\w+ )?(?:already )?'+done+' (?:him|her|it|'+name+')\\b'));
 if(callback==null)return;
 const last=sentence(callback);
 if(last==null||!rows[last].text.trim().endsWith('?')||
    !/\b(?:what (?:would|could|will) be the (?:reason|excuse)|whats (?:my|the) (?:reason|excuse)|why (?:do|would|should) i)\b/.test(rows.slice(callback,last+1).map(r=>r.key).join(' ')))return;
 const parts=[[i,i,.04,.05],[plan,finish,.06,.09],[talked,turn+1,.04,.13],[callback,last,.21,.15]];
 if(parts.some(([a,b])=>rows.slice(a,b+1).some(r=>/\b(?:password|phone number|my address|pin code|access code|dm me)\b|\d{4,}|[@#_]/i.test(r.text))))return;
 return {type:'foiledPlan',linked:true,name:rows[i].text,beat:turn,parts};
}
const past={got:'get',received:'receive',sent:'send',paid:'pay',saw:'see',found:'find',
 returned:'return',delivered:'deliver',bought:'buy',brought:'bring'};
// Match complete utterances even if the recogniser splits a long sentence.
// The final edit always points to the original, untouched cues.
function utterances(input,start){
 const result=[];
 for(let i=start;i<input.length&&input[i].start-input[start].start<40;i++){
  const r=input[i],prev=result.at(-1);
  if(prev?.chapterEnd||i>start&&r.chapterStart)break;
  if(prev&&!ended(prev)&&r.start-prev.end<=.5&&r.end-prev.start<=10){
   Object.assign(prev,{end:r.end,last:i,key:prev.key+' '+r.key,text:prev.text+' '+r.text,chapterEnd:r.chapterEnd});
  }else result.push({...r,first:i,last:i});
 }
 return result;
}
// A concrete intention is withdrawn after a misunderstanding. The
// object in the explanation must reappear in the proof, and the final
// account must negate the same event that the other speaker confirmed.
function withdrawnPlan(input,start){
 const q=input[start];
 const ask=/^(?:why |wait |so )?(?:do |are )?you (?:want to|wanna|going to|gonna|trying to) (fight|confront|sue|report|fire|block|ban|kick|blame|challenge) ([a-z]{3,24})$/.exec(q.key);
 if(!ask||!q.text.trim().endsWith('?')||/^(?:him|her|them|someone|anyone|everybody|that|this|the|yourself)$/.test(ask[2]))return;
 const rows=utterances(input,start),cause=rows[1],answer=rows[2];
 if(!ended(cause)||!ended(answer)||!/^(?:(?:yeah|yes|well|right|yep) )?(?:because|cause|cuz|since) (?:i|we|he|she|they|you)\b/.test(cause.key))return;
 const object=cause.key.match(/\b(?:an?|the|my|your|our|his|her|their) ([a-z]{3,})\b/)?.[1];
 if(!object||/^(?:thing|stuff|lot|few|couple|little|bit|long|friend|other)$/.test(object))return;
 const correction=/^(?:no|nah|but|actually|wait) (?:i|we|she|he|they|you) (?:already |actually )?([a-z]+) (.+)$/.exec(answer.key);
 const refers=word=>/^(?:it|them|that|those)$/.test(word)||word==='the '+object;
 if(!correction||!Object.hasOwn(past,correction[1])||!refers(correction[2]))return;
 const fact=correction[1];
 const repeat=new RegExp('^(?:but |so |well )?(?:if |do |are )?you (?:still )?(?:want to|wanna|going to|gonna|trying to) '+ask[1]+' '+ask[2]+'\\b');
 const again=next(rows,2,20,repeat);
 if(again==null||!ended(rows[again])||!ended(rows[again+1])||!ended(rows[again+2]))return;
 const proof=rows.slice(3,again),mentions=r=>r.key.split(' ').includes(object);
 if(!proof.some(mentions)||proof.some(r=>!ended(r)||/\b(?:never|not|didnt|dont|cant)\b/.test(r.key)||
    !mentions(r)&&!/\b(?:[a-z]{3,}ing|has|have|got|had) (?:it|them|those|that)\b/.test(r.key)))return;
 const reply=rows[again+1],echo=rows[again+2];
 const repeated=echo.key.split(' ').length<=3&&echo.key.split(' ').at(-1)===reply.key.split(' ').at(-1);
 const last=again+(repeated?3:2),explain=rows[last];
 if(!ended(explain))return;
 const reversal=/^(?:no|nah|not anymore) (.+)$/.exec(reply.key+(repeated?' '+echo.key:''))?.[1];
 const account=/\b(?:never|hadnt|havent|didnt|did not) (\w+) ((?:the )?\w+)\b.*\b(?:but|so|now) (.+)$/.exec(explain.key);
 if(!reversal||!account||![fact,past[fact]].includes(account[1])||!refers(account[2])||
    !(' '+reversal).endsWith(' '+account[3])||
    !/\b(?:spared|forgiven|fine|good|cool|okay|ok|sorted|resolved|off the hook|never mind|forget it)$/.test(account[3])||
    /\b(?:not|still|isnt|arent|wont|cant|dont)\b/.test(reversal))return;
 const verify=(r,n)=>proof.includes(r)&&/\b[a-z]{3,}ing (?:it|them)$/.test(r.key)&&
  rows[n].key.includes(r.key.split(' ').at(-2));
 if(rows.slice(1,last+1).some((r,n)=>r.start-rows[n].end>1.5||r!==rows[again]&&r.text.includes('?')&&!verify(r,n)||
    /\b(?:just kidding|just joking|new subject|anyway|moving on|sponsored|subscribe)\b/.test(r.key)))return;
 if(rows[last+1]?.start-explain.end<1&&/^(?:but |except |actually |just kidding|im kidding|kidding)/.test(rows[last+1].key))return;
 const plan={type:'withdrawnPlan',name:q.text,parts:[[start,explain.last,.16]],beat:reply.first};
 // A flagged transcript can identify the exchange, never approve its
 // playback. Keep complete sentence boundaries for the separate edit check.
 if(input.slice(start,explain.last+1).some(r=>r.checkText||Array.isArray(r.words)&&r.words.some(w=>w?.checkText))){
  plan.needsEdit=true;
  if(repeated&&echo.key===account[3]&&reply.key.replace(/^(?:no|nah|not anymore) /,'')===echo.key){
   plan.resolution={end:echo.last,proof:proof.map(r=>({first:r.first,last:r.last,mentions:mentions(r)}))};
  }
 }
 return plan;
}
// Start from the surprised unit check and its separate confirmation.
// Keep the original words. A currency, a seat number or a corrected quote
// may never be inferred from similar-looking numbers in the reaction.
const money=/(?:[$£€]\s*\d+(?:[.,]\d+)*(?:\s*k\b)?|\b\d+(?:[.,]\d+)*\s*(?:k|grand|thousand|bucks?|dollars?|euros?|pounds?)\b)/gi;
const pricing=/\b(?:how much|how expensive|prices?|costs?)\b/;
const pitch=/\b(?:ad break|sponsor(?:ed)?|discount|coupon|promo|use (?:my |the )?code|checkout|link in|buy now|subscribe|limited time|giveaway|next item|moving on|new topic)\b/;
const choice=/\b(?:(?:id|wed|i would|we would) rather|im down to|im not paying|i wont pay|i cant afford|(?:ill|well|lets)\b.*\binstead)\b/;
const mentions=(r,word)=>r.key.split(' ').some(w=>w.replace(/s$/,'')===word);
function unitPrice(rows,i){
 if(i<3||!/^(yes|yeah|yep|correct|exactly|right)(?: \1)?$/.test(rows[i].key)||!ended(rows[i])||rows[i].text.includes('?'))return;
 let beat=i-1;
 if(!/\bone\b/.test(rows[beat].key)&&/\bone$/.test(rows[beat-1].key)&&!ended(rows[beat-1]))beat--;
 const challenge=rows.slice(beat,i).map(r=>r.key).join(' ');
 const unit=/^(?:wait |what |really )?(?:for |just |only |for just )one ([a-z]{3,})$/.exec(challenge)?.[1];
 if(!unit||/^(?:thing|more|other|there|time|personally)$/.test(unit))return;
 let begin=beat;
 while(begin>0&&rows[beat].start-rows[begin-1].start<=32&&rows[begin].start-rows[begin-1].end<=2.5&&
       !rows[begin].chapterStart&&!rows[begin-1].chapterEnd)begin--;
 const before=rows.slice(begin,beat);
 const quoted=before.findIndex(r=>r.text?.match(money));
 if(quoted<1)return;
 // The topic and the question can be separate cues. Demand a named
 // subject that is repeated at the quote or in the challenge itself.
 const {terms}=require('./discourse');
 const priceCheck=require('./price-check');
 const asks=before.slice(0,quoted);
 const at=asks.findIndex((r,n)=>{
  const prompt=pricing.test(r.key)||priceCheck.question.test(r.text);
  if(!prompt&&!(mentions(r,unit)&&pricing.test(asks[n+1]?.key)))return false;
  const topic=[...terms(r.key)].map(w=>w.replace(/s$/,'')).filter(w=>!pricing.test(w)&&
   !/^(?:much|expensive|checked|dollar|just|really|about|gonna|like|look|looking|would|could|already)$/.test(w));
  return mentions(r,unit)||topic.some(word=>before.slice(n+1).some(line=>mentions(line,word)));
 });
 if(at<0)return;
 const lead=asks[at-1];
 const start=begin+at-Number(!!lead&&pricing.test(lead.key)&&lead.text.trim().endsWith('?')&&
  asks[at].start-lead.start<3&&!asks[at].text.trim().endsWith('?'));
 const setup=rows.slice(start,beat),text=setup.map(r=>r.text).join(' ');
 if(!/\bhow (?:much|expensive)\b|\?/i.test(text)||
    /\b(?:if|unless|imagine|might|maybe|chat|viewers|guess|guessed|instead|total|altogether)\b/i.test(text))return;
 const amounts=[...text.matchAll(money)];
 if(new Set(amounts.map(m=>m[0].toLowerCase().replace(/\s/g,''))).size!==1)return;
 // “Each day ... $500” is not a unit quote. Keep the scale and currency
 // as recognised, and reject a different denominator such as “per month”.
 const unitQuote=new RegExp('^\\s*(?:ish\\s+)?(?:each|apiece|per '+unit+')\\b','i');
 if(!amounts.some(m=>unitQuote.test(text.slice(m.index+m[0].length))))return;
 const relevant=rows.slice(begin,i+1);
 const existing=priceCheck.scan(relevant,rows[i].end,()=>true);
 if([...existing.stories,...existing.pending].some(p=>p.end>rows[start].start))return;
 // A yes, laugh or generic exclamation is not the payoff. Finish a
 // concrete change of plan, including a sentence split across ASR cues.
 const decision=utterances(rows,i+1).find(r=>r.end-rows[i].end<=8&&choice.test(r.key));
 if(!decision||!require('./episode').stop(decision)||decision.key.split(' ').length<5||
    /\b(?:in|of|with|or|on|at|from|than|unless|instead of|okay|yeah)$/.test(decision.key))return;
 const last=decision.last;
 const span=rows.slice(start,last+1),tail=rows.slice(i+1,last+1),following=rows[last+1];
 if(span.some((r,n)=>n&&r.start-span[n-1].end>(r.start<rows[beat].start?2.5:2)||pitch.test(r.key))||
    rows[start].start-rows[start-1]?.end<2&&pitch.test(rows[start-1].key)||
    following?.start-rows[last].end<1&&/^(?:but|except|actually|unless|just kidding|im kidding)\b/.test(following.key))return;
 const linked=setup.some(r=>mentions(r,unit))&&mentions(decision,unit);
 if(!linked&&(amounts.length<2||!tail.some(r=>/\b(?:rather|instead|im not|i wont)\b/.test(r.key))))return;
 const reviewOnly=!linked||!rows[i-1].text.trim().endsWith('?')||!rows[start].text.trim().endsWith('?')||
  !pricing.test(rows[start].key)||!mentions(rows[start],unit)||tail.some(r=>r.text.match(money))||
  span.some(r=>!(r.quality>=.75&&r.quality<=1)||!['aligned','source'].includes(r.timing)||r.uncertainSpeech||r.checkText);
 return {type:'unitPrice',name:rows[start].text,parts:[[start,last,.16]],beat,reviewOnly};
}
function* proposals(rows,{dialogue=false}={}){
 yield* require('./call-exchanges').proposals(rows);
 for(let i=0;i<rows.length;i++){
  const callback=foiledPlan(rows,i);
  if(callback)yield callback;
  const plan=unitPrice(rows,i)||withdrawnPlan(rows,i)||objectExplanation(rows,i)||adviceGoneWrong(rows,i)||puzzle(rows,i)||deniesMistake(rows,i);
  if(plan&&(!plan.needsEdit||dialogue)&&!rows.slice(plan.context??plan.parts[0][0],plan.parts.at(-1)[1]+1)
   .some(r=>/[@#_]/.test(r.text)||r.words!=null&&
    (!Array.isArray(r.words)||r.words.some(w=>!w||/[@#_]/.test(w.text)))))yield plan;
 }
}
const gameKind=kind=>kind==='quiz-run'||kind==='clock-reversal';
// An earlier block can propose just the punchline. Compete only with
// provisional takes whose spoken evidence is contained in the actual
// playback. A different exchange inside a cut-away gap is independent.
function gameExcerpt(story,short){
 if(!gameKind(story.discovery?.kind)||story.kind!==story.discovery.kind||!story.segments?.length||
    short.id||short.manual||short.locked||short.protected||short.export||short.storyEdit||short.revision!=null||
    short.autoGenerated||Object.values(short.locks||{}).some(Boolean)||!Array.isArray(story.captions)||
    short.discovery&&gameKind(short.discovery.kind)||!short.captions?.length||
    !(short.start>=story.start&&short.end<=story.end&&short.end-short.start<story.end-story.start))return false;
 return short.captions.every(r=>story.captions.some(q=>q.start===r.start&&q.end===r.end&&q.text===r.text));
}
module.exports={proposals,missingSetup,gameKind,gameExcerpt};
