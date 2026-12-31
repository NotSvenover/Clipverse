'use strict';
// A planning question is interrupted by a dig. The subject of the dig
// has to be the same setback, and the comeback must lead to a contest
// with actual terms and an answer. A boast or a laugh alone is not a clip.
const {timedWords}=require('./short-captions');
const {privacyRisk}=require('./privacy-cues');
const {stop,decoderLoop}=require('./episode');
const discourse=require('./discourse');
const clean=s=>s.toLowerCase().replace(/['’]/g,'').replace(/[^a-z0-9]+/g,' ').trim();
const ended=s=>/[.!?]["'’”]?$/.test(s.trim());
const reset=/\b(?:ad break|sponsor(?:ed)?|promo code|subscribe|moving on|new topic|next (?:call|guest|question|game)|wrong person|different (?:game|person)|just kidding|only joking|never mind)\b/;
const disputed=/\b(?:invited|picked|selected|called|signed|chosen|hired|promoted|drafted|qualified|benched|dropped|missed|lost|cut)\b/;
const negative=/\b(?:not|never|no one|wasnt|werent|havent|didnt|dont|couldnt|benched|dropped|lost|missed)\b/;
const reversal=/\b(?:better|faster|stronger|quicker|worse) than (?:you|me)\b|\b(?:i|id|ill) (?:could |can |will |would )?(?:beat|destroy|smoke|outrun|challenge|race) you\b/;
const contest=/\b(?:1\s*v(?:s)?\s*1|one (?:v|vs|on|versus) one|head to head|rematch|(?:me|you) (?:vs|versus) (?:me|you)|race (?:me|you)|play (?:me|you) (?:at|in)|(?:beat|smoke|dust|destroy) you (?:in|at|with))\b/;
const condition=/\b(?:as soon as|when|once|until|till|after|only if|provided) (?:my|your|i|im|you|youre|we|were|the)\b/;
const agree=/^(?:(?:well|fine|okay|ok|alright|all right|yeah|yes|sure) )*(?:deal|youre on|im in|game on|sounds good|lets do it|well do it|i accept|agreed|sure|im down|(?:yes|yeah) im good|bet)$/;
const reject=/^(?:no|nah|but|actually|except|unless|never|not|i wont|i cant|im not|you wont|you cant)\b/;
const lead=/^(?:(?:so|okay|wait|well|um|hey|alright|i have to ask|let me ask you) )+/;
function opening(s){
 const direct=s.replace(lead,'');
 if(!/^(?:(?:when|where|why|how) )?(?:will|can|could|would|are|were|did|do|have) (?:you|we)\b/.test(direct))return;
 const topic=/\b(?:in|to|at|for|from|join|play|visit|attend|miss|make) (?:(?:the|my|a|an|our|your) )?([a-z]{3,})\b/.exec(direct)?.[1];
 if(!topic||/^(?:me|you|him|her|them|that|there|here|this|then|one|some|any|again|see|come|join|know|have|make|get|the|next)$/.test(topic))return;
 return topic;
}
// Recognition may split a question, a reply or the condition. Match the
// complete sentence while retaining each original cue for the edit.
function turns(rows){
 const out=[];
 for(const [i,r] of rows.entries()){
  const prev=out.at(-1),text=typeof r?.text==='string'?r.text:'';
  if(prev&&!ended(prev.text)&&prev.key&&text&&!r.chapterStart&&!rows[i-1].chapterEnd&&
     r.start-prev.end<=.85&&r.start>=prev.end-.001&&r.end-prev.start<=10){
   prev.last=i;prev.end=r.end;prev.text+=' '+text;prev.key=clean(prev.text);
  }else out.push({text,key:clean(text),start:r?.start,end:r?.end,first:i,last:i});
 }
 return out;
}
function unsafe(r){
 return !r||r.private||r.locked||r.privacyReview||r.sensitive||r.manual||r.protected||r.blocked||r.unresolved||
  r.loopAdjusted||r.repetitionDetected||r.translated||r.language&&!/^en(?:-|$)/i.test(r.language)||
  r.quality===null||r.quality<.5||typeof r.text!=='string'||/[@#_]/.test(r.text);
}
// A date change only becomes a story when an agreed day is replaced
// and the speaker admits which personal occasion they forgot.
const ordinals='first second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth thirteenth fourteenth fifteenth sixteenth seventeenth eighteenth nineteenth twentieth'.split(' ');
function day(text){
 const s=text?.replace(/^the /,'');
 if(!s)return;
 if(/^(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)$/.test(s))return s;
 if(/^(?:(?:1|21|31)st|(?:2|22)nd|(?:3|23)rd|(?:[4-9]|1\d|20|2[4-9]|30)th)$/.test(s))return parseInt(s,10);
 if(s==='thirtieth'||s==='thirty first')return s==='thirtieth'?30:31;
 const n=ordinals.indexOf(s.replace(/^twenty /,''))+1;
 if(n&&(!s.startsWith('twenty ')||n<10))return n+(s.startsWith('twenty ')?20:0);
}
const filler=/^(?:oh |well |so |ok |okay |wait |all right |alright )+/;
function forgottenDate(lines,i,probe){
 const ask=lines[i];
 if(!ask.text.trim().endsWith('?'))return;
 const first=day(/^(?:(?:do )?you (?:want to|wanna)|can we|should we|shall we|could we) (?:do|meet|make it) (?:on )?(.+)$/.exec(ask.key.replace(filler,''))?.[1]);
 if(!first)return;
 let n=i+1;
 const answer=lines[n],agreed=day(/^(?:(?:yes|yep|yeah|sure|okay|ok) )?(?:(?:we|i) can|lets) (?:do|meet|make it) (?:on )?(.+)$/.exec(answer?.key)?.[1]);
 if(agreed===first&&!answer.text.includes('?'))n++;
 // A silent hole in a search copy is worth rechecking on the master.
 // Never infer an agreement or repair a different date in the actual cut.
 else if(!probe||!(answer?.start-ask.end>1)||!/^lets\b/.test(answer.key.replace(filler,'')))return;
 if(/^(?:okay|ok|alright|wait)$/.test(lines[n]?.key))n++;
 const move=lines[n++],reveal=lines[n++],reaction=lines[n];
 // An immediate restart of the same words is normal in a live call.
 // Only collapse the repeated lead for matching. Never discard an actual
 // day, hesitation, negation or any words in the caption or edit.
 const correction=move?.key.replace(filler,'').replace(/^(lets do (?:the )?|lets meet (?:on )?)\1(?=\w)/,'$1');
 const other=day(/^(?:lets|we can|can we|lets actually) (?:do|meet|make it) (?:on )?(.+?)(?: instead)?$/.exec(correction)?.[1]);
 if(!other||other===first||typeof other!==typeof first||move.text.includes('?')||!reaction||reaction.end-ask.start>17)return;
 if(!/^(?:thats|its|that day is|it is) (?:my|our|me and my)\b.*\b(?:birthday|anniversary|wedding)$/.test(reveal.key.replace(filler,''))||
    /\b(?:not|never|almost|maybe|if|fake)\b/.test(reveal.key)||reveal.text.includes('?')||
    !/^i (?:totally |completely |actually )?forgot(?: about (?:that|it))?$/.test(reaction.key.replace(filler,''))||reaction.text.includes('?'))return;
 return {pivot:reveal.first,end:n,mechanism:'forgotten-occasion'};
}
// A refusal followed by an unrelated "yes" is not a reversal. Require
// the personal rebuff, a surprised echo from the other side, a specific
// second invitation and an unambiguous commitment to it.
function secondInvitation(lines,i){
 const ask=lines[i],start=ask.key.replace(filler,'');
 if(!/^(?:i was wondering if you (?:wanted to|would like to)|(?:would|do) you (?:want to|like to)|can we|could we) (?:do a collab(?:oration)?|collaborate|do a stream|work together|film together|meet up|hang out)\b/.test(start)||
    /\b(?:pretend|hypothetically|unless|imagine|instead)\b/.test(start)||
    !ask.text.includes('?')&&!start.startsWith('i was wondering if '))return;
 const next=(at,seconds,test)=>{
  for(let n=at+1;n<lines.length&&lines[n].start-lines[at].end<=seconds;n++)if(test(lines[n]))return n;
 };
 const boast=next(i,12,l=>/\b(?:im|i am)\b.*\btoo good for you(?: right now)?$/.test(l.key)&&!/\b(?:not|never|dont|arent|think|if)\b/.test(l.key));
 if(!boast)return;
 const echo=next(boast,6,l=>/^(?:what (?:does that (?:even )?mean|do you mean) )?(?:youre|you are) (?:way |just |far )*too good for me(?: right now)?$/.test(l.key));
 if(!echo||!lines.slice(boast+1,echo+2).some(l=>l.text.includes('?')&&/\bwhat (?:does that (?:even )?mean|do you mean)\b/.test(l.key)))return;
 const request=next(echo,8,l=>l.text.trim().endsWith('?')&&/^(?:can|could|will|would) (?:we|you) (?:go to|come to|meet in|travel to|join me in) [a-z]{3,}/.test(l.key.replace(filler,''))&&
  !/\b(?:there|that|somewhere|another|hell|instead|maybe|unless|if)\b/.test(l.key));
 if(!request||!lines.slice(i+1,request).some(l=>/\b(?:im good off (?:of )?(?:that|this)|(?:dm|text|ask|call|message) (?:somebody else|someone else|another one))\b/.test(l.key)))return;
 const yes=lines[request+1];
 if(!yes||!/^(?:yes|yeah|yep|absolutely|sure)(?: bro| man| dude)?$/.test(yes.key)||yes.text.includes('?'))return;
 let end=request+2;
 if(/^(?:lets lock|lets do it|okay)$/.test(lines[end]?.key))end++;
 if(!/^(?:were locked in|lets lock it in|lock it in|we have a deal|count me in|im in)(?: bro| man| dude)?$/.test(lines[end]?.key)||lines[end].text.includes('?'))return;
 // Preserve an immediate booking qualification. An agreement is not a
 // reservation and the edit must not suggest otherwise.
 if(/\b(?:havent|have not|hadnt|hasnt) (?:even |actually )?(?:booked|reserved|bought)\b/.test(lines[end+1]?.key))end++;
 if(lines[end].end-ask.start>42)return;
 return {pivot:yes.first,end,mechanism:'second-invitation'};
}
// An unanswered message turns into a challenge to produce evidence.
// The accuser must back down before anything is shown. No gap skipping,
// joining different speakers' accounts or filling in a misheard noun.
const unanswered=/^(?:i (?:text(?:ed)?|message(?:d)?|dm(?:ed)?) you (?:(?:and|but) )?)?you (?:just |always |keep )?(?:(?:leave|left|leaving) me (?:on (?:read|seen|delivered)|unread|undelivered)|(?:ignore|ignored|ignoring|never (?:answer(?:ed)?|reply to|respond to)) my (?:texts?|messages?|dms?))(?: now| again)?$/;
const denial=/^(?:dont (?:even )?(?:start|try it|go there|test me)|stop lying|thats not true|youre lying|i (?:did reply|replied|answered|texted you back))$/;
const offer=/^(?:(?<warning>[a-z ]{3,48}) (?:before i|or ill)|ill|i can|should i|shall i|let me|(?:do you )?want me to) (?<action>pull up|bring up|show you) (?:(?<owner>my|our|the) )?(?<object>[a-z]+)$/;
const veto=/^(dont (?:do that|show (?:that|it|them|those)|pull (?:it|them) up))(?: \1){0,3}$/;
const sensitive=/\b(?:numbers?|address(?:es)?|emails?|passwords?|accounts?|cards?|codes?|pin|phones?|locations?|bank|private|secrets?|profiles?|photos?|pictures?|post(?:ed|ing)?|leak(?:ed|ing)?)\b/;
const stripNo=s=>s.replace(/^(?:(?:no|nah|nope)(?: |$))+/,'');
const retreat=s=>s.replace(/^(?:(?:okay|ok|wait|no|please|fine|alright|stop)(?: |$))+/,'');
function challengedMessage(rows,lines,i,probe){
 const ask=lines[i],prior=lines[i-1];
 if(!ask.tail||!unanswered.test(ask.key)||!stop(ask))return;
 if(ask.start-prior?.end<1.6&&/\b(?:for example|repeat after me|pretend|imagine|skit|rehearse|script|(?:he|she|they) said|read this)\b/.test(prior.key))return;
 let n=i+1,denied;
 // Emphatic interjections may have their own punctuation.
 for(;n<=i+6&&lines[n];n++){
  const key=stripNo(lines[n].key);
  if(!key)continue;
  if(!denial.test(key)||denied&&denied!==key)break;
  denied=key;
 }
 const threat=lines[n],proof=threat&&offer.exec(stripNo(threat.key))?.groups;
 if(!proof||!threat.tail||sensitive.test(proof.object)||lines.slice(i+1,n).some(l=>l.text.includes('?')))return;
 if(threat.text.includes('?')&&!/^(?:should i|shall i|(?:do you )?want me to)\b/.test(stripNo(threat.key)))return;
 // ASR may put an emphatic restart in a single sentence. Compare it
 // once, but never drop either occurrence from the source captions.
 const {action,owner,object}=proof;
 const warning=proof.warning?.replace(/^(.+) \1$/,'$1');
 if(warning?!denial.test(warning):!denied)return;
 const evidence=/^(?:receipts?|proof|screenshots?|messages?|texts?|dms?)$/.test(object);
 // A noisy search copy can trigger a fresh listen ONLY on a repeated
 // warning and repeated retreat. A final edit needs the actual evidence.
 const echo=probe&&warning&&warning===denied&&action!=='show you'&&owner&&owner!=='the';
 if(!evidence&&!echo)return;
 let end=n+1;
 while(end<n+4&&lines[end]&&!retreat(lines[end].key))end++;
 const response=end,reply=lines[response];
 if(!reply)return;
 const answer=retreat(reply.key),backdown=veto.exec(answer);
 if(!backdown&&!/^i (?:was wrong|take (?:it|that) back|lied)$/.test(answer))return;
 if(backdown)while(end<n+6&&veto.exec(lines[end+1]?.key)?.[1]===backdown[1])end++;
 const final=lines[end];
 if(!evidence&&(!backdown||answer===backdown[1]&&end===response))return;
 if(threat.last>=lines[n+1].first||final.end-ask.start<6||final.end-ask.start>20)return;
 const after=lines.slice(end+1,end+4).filter(l=>l.start-final.end<2).map(l=>l.key).join(' ');
 if(sensitive.test(after)||/\b(?:kidding|show|screenshots?|receipts?|messages?|texts?|go ahead|do it|i did|i will|actually|but)\b/.test(after))return;
 if(lines.slice(n+1,end+1).some(l=>l.text.includes('?'))||after.startsWith('dont '))return;
 const span=rows.slice(ask.first,final.last+1),suspect=[],caller=new Set(),other=new Set();
 for(const [j,r] of span.entries()){
  if(!require('./local-director').verified(r)||!timedWords(r)||r.uncertainSpeech||r.checkText||r.cutSound||
     r.overlap||r.sparse||r.music||r.silence||r.laugh||!Number.isFinite(r.quality)||r.quality<.8||r.quality>1||
     j&&(span[j-1].gapAfter||r.start<span[j-1].end-.001||r.start-span[j-1].end>1.5)||
     r.words.some(w=>w.cutSound||w.overlap||w.breakBefore||w.uncertainSpeech||typeof w.text!=='string'))return;
  const speaker=ask.first+j<=ask.last||ask.first+j>threat.last?caller:other;
  for(const item of [r,...r.words])if(item.speaker!=null)speaker.add(item.speaker);
  for(const w of r.words)if(w.checkText)suspect.push({w,row:ask.first+j});
 }
 if(!evidence||suspect.length){
  const flagged=suspect[0];
  if(!echo||suspect.length!==1||flagged.row<threat.first||flagged.row>threat.last||
     !warning.split(' ').includes(clean(flagged.w.text))||rows[flagged.row].timing!=='duration')return;
 }
 if(other.size>1||caller.size>1||[...other].some(s=>caller.has(s)))return;
 return {pivot:threat.first,end,mechanism:'challenged-message'};
}
function* surprises(rows,probe){
 const lines=turns(rows).flatMap(r=>{
  // Several sentences can share a cue. Read them separately without
  // ever cutting through a source cue or inventing a word time.
  const sentences=r.text.match(/[^.?!]+(?:[.?!]+|$)/g)||[];
  return sentences.map((text,n)=>({...r,text:text.trim(),key:clean(text),head:n===0,tail:n===sentences.length-1}));
 });
 for(const [i,ask] of lines.entries()){
  if(!ask.head)continue;
  const match=forgottenDate(lines,i,probe)||secondInvitation(lines,i)||challengedMessage(rows,lines,i,probe);
  if(!match)continue;
  const {end,pivot,mechanism}=match,final=lines[end],after=lines[end+1];
  if(!final.tail||!stop(final)||pivot<=ask.first||pivot>final.last||
     after?.start-final.end<1.6&&/^(?:no|nah|not|but|actually|except|unless|just kidding|im kidding|kidding|wait no|i lied|only joking|i cant|we cant|im not|we wont)\b/.test(after.key))continue;
  let head=i;
  if(mechanism==='forgotten-occasion'&&i>=2&&lines[i-2].head&&lines[i-2].tail&&lines[i-1].tail&&
     /\b(?:tell|text|send|message) (?:me|us) (?:what|which) (?:days?|dates?)\b/.test(lines[i-2].key)&&
     /\b(?:from|between) (?:the )?(?:\d+[a-z]{2}|monday|tuesday|wednesday|thursday|friday|saturday|sunday) (?:to|and|through)\b/.test(lines[i-1].key)&&
     ask.start-lines[i-2].start<=10)head=i-2;
  const span=rows.slice(lines[head].first,final.last+1);
  const content=lines.slice(head,end+1).map(l=>l.key).join(' ');
  if(/\b(?:self harm|suicid(?:e|al)|kill (?:myself|yourself)|fasting|dehydration|medical advice|medication|another caller|next caller|hang up|call you back|on the other line)\b/.test(content))continue;
  if(span.some((r,n)=>unsafe(r)||reset.test(clean(r.text))||
     r.words!=null&&(!Array.isArray(r.words)||r.words.some(unsafe))||
     !probe&&(!require('./local-director').verified(r)||r.uncertainSpeech||r.checkText)||
     n&&(r.chapterStart||span[n-1].chapterEnd||r.start-span[n-1].end>3)))continue;
  if(decoderLoop(span)||discourse.boundaries(span).length||privacyRisk(span))continue;
  if(mechanism==='challenged-message'){
   // Even a search hint needs the entire complaint within three seconds,
   // counting the same lead-in used by reveal-stories.make().
   const start=Math.max(0,ask.start-.14,rows[ask.first-1]?.end??0);
   if(!require('./opening-read').opensWith({start,end:final.end,captions:span},ask.key))continue;
  }else if(!probe){
   // The viewer must hear the actual date or invitation in the opening.
   const early=clean(span.flatMap(r=>r.words).filter(w=>w.end<=span[0].start+3).map(w=>w.text).join(' '));
   const subject=head<i?/\b(?:days?|dates?)\b/.test(early):early.split(' ').includes(ask.key.split(' ').at(-1));
   if(mechanism==='forgotten-occasion'?!subject:
      !/\b(?:collab(?:oration|orate)?|stream|work together|film together|meet up|hang out)\b/.test(early))continue;
  }
  yield {first:lines[head].first,last:final.last,pivot,mechanism,type:'dialogueStory'};
 }
}
function* candidates(rows,probe){
 const lines=turns(rows);
 for(const [j,taunt] of lines.entries()){
  const event=disputed.exec(taunt.key)?.[0];
  if(!event||!/\bwhy you\b/.test(taunt.key)||!negative.test(taunt.key))continue;
  const before=lines.slice(Math.max(0,j-24),j);
  const loss=before.findLast(l=>taunt.start-l.start<=18&&l.key.split(' ').includes(event)&&negative.test(l.key)&&/\bi\b/.test(l.key));
  if(!loss)continue;
  const ask=before.findLast(l=>l.end<=loss.start&&loss.start-l.start<=12&&l.text.trim().endsWith('?')&&opening(l.key));
  if(!ask)continue;
  const jab=lines[j+1]?.key==='why'?j+2:j+1;
  if(!/^(?:because|cause|cuz) (?:you|youre|your) .+/.test(lines[jab]?.key)||!stop(lines[jab]))continue;
  const following=lines.slice(jab+1,jab+25).filter(l=>l.start-lines[jab].end<=22);
  const boast=following.find(l=>l.start-lines[jab].end<=5&&reversal.test(l.key)&&!reject.test(l.key));
  const game=boast&&following.find(l=>l.start>=boast.start&&l.start-boast.end<=6&&contest.test(l.key)&&!reject.test(l.key));
  if(!game)continue;
  const terms=following.filter(l=>l.start>=boast.start);
  const limit=terms.findLast(l=>condition.test(l.key));
  if(!limit)continue;
  const replies=terms.filter(l=>l.start>=Math.max(game.end,limit.end)&&agree.test(l.key)&&stop(l));
  const resolution=replies[0],again=replies[1];
  const end=again&&again.first===resolution.last+1&&again.start-resolution.end<1?again:resolution;
  // A damaged recognition window may contain an earlier yes followed
  // by a new condition. It needs fresh speech, never a guessed ending.
  if(!end&&!(probe&&terms.some(l=>l.start>=game.end&&l.end<=limit.start&&agree.test(l.key)&&stop(l))))continue;
  const tail=end||limit,after=rows[tail.last+1];
  if(end&&after?.start-end.end<1&&(reject.test(clean(after.text||''))||reset.test(clean(after.text||''))))continue;
  if(terms.some(l=>l.start>=game.end&&l.start<tail.start&&(reject.test(l.key)||
     l.text.trim().endsWith('?')&&!/^(?:are you |you |really|deal|first to |best of )/.test(l.key))))continue;
  const span=rows.slice(ask.first,tail.last+1);
  if(span.some((r,i)=>unsafe(r)||!Number.isFinite(r.start)||!Number.isFinite(r.end)||!(r.end>r.start)||
      reset.test(clean(r.text))||r.words!=null&&(!Array.isArray(r.words)||r.words.some(unsafe))||
      i&&(r.chapterStart||span[i-1].chapterEnd||r.start<span[i-1].end-.001||r.start-span[i-1].end>(probe?6:3))))continue;
  if(!probe&&span.some(r=>!timedWords(r)))continue;
  if(decoderLoop(span)||discourse.boundaries(span).length||privacyRisk(span))continue;
  yield {type:'callChallenge',parts:[[ask.first,tail.last,.14]],beat:lines[jab].first,name:ask.text};
 }
}
function* proposals(rows){yield* candidates(rows,false)}
function windows(rows){
 const result=[];
 for(const plan of candidates(rows,true)){
  const [a,b]=plan.parts[0];
  result.push({start:rows[a].start,end:rows[b].end,peak:rows[plan.beat].start,kind:'call-challenge'});
 }
 return result;
}
// Drop a spoken preamble only at a measured gap. The question and
// every word after it stay on their original clock.
function directQuestion(p){
 const first=p.captions[0],words=first.words;
 const n=clean(first.text).match(lead)?.[0].trim().split(' ').length;
 if(!n||!words[n]||first.timing!=='aligned'||first.quality<.75||words[n].start-words[n-1].end<.3||
    words.some(w=>w.checkText||w.cutSound||w.estimated||w.manual))return p;
 const kept=words.slice(n),text=kept.map(w=>w.text).join(' ');
 if(clean(text)!==clean(first.text).replace(lead,''))return p;
 const start=words[n].start-.14,cue={...first,start:words[n].start,text,words:kept};
 const hook=text+p.hook.slice(first.text.length);
 return {...p,start,captions:[cue,...p.captions.slice(1)],segments:[{start,end:p.end}],hook,fastTitle:hook,
  viewerEvidence:{...p.viewerEvidence,context:hook,curiosity:hook}};
}
function missingSetup(p){
 const subject=opening(clean(p.hook));
 return !subject||!p.captions.some(r=>r.words.some(w=>clean(w.text)===subject&&w.end<=p.start+3&&
  !w.estimated&&!w.checkText&&!w.cutSound));
}
module.exports={proposals,windows,directQuestion,missingSetup,surprises};
