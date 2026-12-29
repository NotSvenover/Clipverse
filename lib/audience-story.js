'use strict';
const {progress}=require('./exchange');
const uncertain=l=>l.blocked||l.quality===null||Number.isFinite(l.quality)&&l.quality<.5;
const interrupted=(prev,line)=>uncertain(line)||prev&&(prev.chapterEnd||line.chapterStart);
// A question is an invitation, not evidence that the conversation paid off.
const advice=/\b(?:how to (?:go viral|grow your|gain followers)|creator search insights|tiktok algorithm|grow (?:on tiktok|your channel)|million views on tiktok|clipping campaign)\b/i;
const turn=/\b(?:no way|wait[!, ]|but you|you said|i thought|actually|instead|you spent|that.s not|what do you mean|i never|you.re (?:the|not)|why would|doesn.t|are you|you can.t|wrong|lied|never|hold on|i swear|you just|that.s a lie|you think|didn.t|supposed to|maar jij|helemaal niet)\b/i;
const reply=/\b(?:oh my|no way|are you serious|what the|that's (?:true|crazy|insane|wild)|holy|you.re right|that.s right|shut up|exactly|that.s why|i knew|i told you|there you go|i hate you|no shot|i love|fair enough|you win|you got me|dat meen je niet|echt waar)\b/i;
function safe(line,stop,duration){
 return line&&line.end<=duration&&!line.manual&&!line.repetitionDetected&&!line.loopAdjusted&&
  !stop.test(line.text)&&!boundary.test(line.text)&&!advice.test(line.text);
}
const boundary=/\b(?:next (?:person|guest)|subscribed|give away|next question|next round|moving on|let.s move on|next up|next clip|anyway|switching topics)\b/i;
// People sometimes go from not knowing someone or something to being a
// lifelong fan as soon as the answer lands. Require the exact same subject
// in the offer and the claimed preference. Do not infer speakers or identity.
const unfamiliar=/\b(?:who (?:is|are) (?:that|this|they|he|she)|who.s (?:that|this)|what (?:is|are) (?:that|this|those)|never (?:even )?heard of|don.t (?:even )?know (?:who|what)|(?:wie|wat) is (?:dit|dat)|nog nooit van gehoord)\b/i;
const claim=/\b(?:i (?:love|adore|know|hate)|i.m (?:a |the )?(?:big|huge|biggest|lifelong) fan of|i.ve always (?:loved|liked)|my favou?rite is|ik ben fan van|ik hou van) (?:the |de )?([\p{L}][\p{L}’-]{2,})/iu;
const generic=/^(?:the|his|her|him|its|but|that|them|these|this|those|everyone|something|everything|when|who|you|your|that.s|they|she|how|what|all|it.s|there|people|dat|dit|jou|hun)$/i;
const requestItem=/\b(?:do (?:we|you|they) have|have you got|can i (?:get|see|buy)|where.s|are there|hebben (?:we|jullie)|heb je)\b/i;
// In a shop, what the speaker does after the sudden change of heart can
// reverse the claim again. Require an immediate, completed choice about
// the offered item, not just another sentence beginning with "I".
const decision=/^(?:(?:well|okay|but|actually|so|yeah|nou|maar)[, !]+)?(?:(?:i.m (?:going to|gonna)|i.ll|i won.t|i can.t|i will|let me|we.ll|we.re (?:going to|gonna)) (?:take|leave|buy|keep|pass(?: on)?|skip|pick|return|get) (?:it|that|this|those|these)(?! (?:to |from |over to ))|(?:ik (?:neem|koop|wil|hou|laat)|we (?:nemen|kopen)) (?:het|dat|dit|deze|die))\b/i;
function purchaseEnd(lines,i,stop,duration){
 const current=lines[i],next=lines[i+1];
 if(!safe(next,stop,duration)||next.chapterStart||current.chapterEnd||next.start-current.end>.9||
    next.end-current.end>6||!decision.test(next.text)||/[?]|(?:[,–-]|\b(?:so|but|because|if|want|omdat|maar))\s*$/i.test(next.text))return i;
 const last=lines[i+2];
 if(!safe(last,stop,duration)||last.chapterStart||next.chapterEnd||last.start-next.end>.75||
    last.end-current.end>7||last.end-last.start>2.5)return i+1;
 return /^(?:(?:oh|okay)[, !]+)?(?:i (?:see|understand)|fair enough|makes sense|no problem|of course|snap ik|begrijp ik|geen probleem)[.! ]*$/i.test(last.text)?i+2:i+1;
}
function recognition(lines,duration,stop,fullSearch=false){
 const found=[];
 for(const [i,endLine] of lines.entries()){
  const subject=endLine.text.match(claim)?.[1]?.toLowerCase();
  if(!subject||generic.test(subject)||!safe(endLine,stop,duration)||/\b(?:but|or|and|because|if)\s*$/i.test(endLine.text)||
     /\b(?:if|would|didn.t|don.t|i thought|you said|she said|he said|i said|imagine|you.re saying)\b/i.test(endLine.text.split(claim)[0]))continue;
  const says=l=>l.text.toLowerCase().match(/[\p{L}’-]+/gu)?.includes(subject);
  let ask,offered,follow;
  const active=fullSearch&&progress(endLine,30,true);
  for(let j=i-1;j>=0&&(fullSearch||j>=i-16);j--){
   const row=lines[j];
   if(!safe(row,stop,duration)||row.chapterEnd||lines[j+1].chapterStart||lines[j+1].start-row.end>3.5||
      (active?!active(row):endLine.end-row.start>30)||says(row)&&claim.test(row.text))break;
   if(ask!=null&&lines[ask].start-row.end>6)break;
   if(ask==null&&unfamiliar.test(row.text))ask=j;
   if(ask!=null&&says(row)&&lines[ask].start-row.end<=6){
    offered=j;
    if(j!==ask||!unfamiliar.test(row.text))break;
   }
  }
  if(offered==null||i-ask<2)continue;
  // A direct request that led to a substitute is useful context. Stop at
  // the nearest request, leaving any earlier unrelated product behind.
  let startAt=offered;
  for(let j=offered-1;j>=0&&j>=offered-4;j--){
   const row=lines[j];
   if(!safe(row,stop,duration)||lines[offered].start-row.start>8||lines[j+1].start-row.end>1.3||
     row.chapterEnd||lines[j+1].chapterStart)break;
   if(requestItem.test(row.text)&&row.text.includes('?')){startAt=j;break;}
  }
  const next=lines[i+1];
  if(safe(next,stop,duration)&&!next.chapterStart&&!endLine.chapterEnd&&next.start-endLine.end<.7&&
     next.end-endLine.end<2.8&&/^(?:of course|obviously|yeah|sure|always|no way|you.re kidding|natuurlijk)\b/i.test(next.text))follow=next;
  const claimEnd=follow?i+1:i;
  const through=startAt<offered?purchaseEnd(lines,claimEnd,stop,duration):claimEnd;
  const last=lines[through],after=lines[through+1];
  const cues=lines.slice(startAt,through+1);
  if(fullSearch&&cues.some(uncertain))continue;
  const start=Math.max(0,lines[startAt].start-.13),end=Math.min(last.end+.45,after?.start??duration,duration);
  if(end<last.end-.01||end-start<5||end-endLine.start<.55||/(?:\b(?:but|or|and|because|if)|[,-])\s*$/i.test(last.text))continue;
  const reason='Eerst onbekend, daarna een uitgesproken mening over hetzelfde onderwerp.'+
   (through>claimEnd?' De keuze erna maakt het verhaal af.':'');
  found.push({start,end,peak:endLine.start,captions:cues,kind:'Plotselinge herkenning',interest:true,storyArc:true,
   turnEvidence:lines[ask].text,replyEvidence:endLine.text,shareReason:reason,explanation:reason,
   ...(through>claimEnd?{decisionEvidence:lines[claimEnd+1].text}:{}),
   hook:'',hookAccent:'',checkBeforeUse:true,score:76,components:{responseSignal:true},categories:['Story','Reaction']});
 }
 return found;
}
function observations(lines,duration,stop,trace,fullSearch=false){
 return require('./dialogue-continuity').observation(lines,duration,l=>safe(l,stop,duration)&&(!fullSearch||!uncertain(l)),trace,fullSearch);
}
function estimates(lines,duration,stop,trace){
 return require('./price-check').scan(lines,duration,l=>safe(l,stop,duration),trace);
}
function exchanges(lines,duration,stop,trace,fullSearch=false){
 const picks=[];
 for(const [i,a] of lines.entries()){
  const prompt=a.text.trim().replace(/^(?:(?:yo|so|okay|bro|wait|chat|hey)[, ]+)+/i,'');
  if(require('./dialogue-continuity').notice.test(prompt))continue;
  if(/^(?:who the|what the|what do you what|what is going on|what are we doing here|what are you talking about|what do i do here|how was that|what do we do)\b/i.test(prompt))continue;
  if(!/^(?:who|which|would you|could you|do you|did you|why|how|what|is it|are you|can you|wie|wat|waarom|zou je)\b.{9,65}\?$/i.test(prompt)||
   /^(?:what (?:the|do you mean)|how are you|what.s up|who are you|do you understand|what did i do|how do you feel|what is this|are you ready|do you know what i mean)\b/i.test(prompt)||
   prompt.split(/\s+/).length<4||a.manual||a.repetitionDetected||a.loopAdjusted||a.start<0||stop.test(prompt)||advice.test(prompt))continue;
  const cues=[a];let twist;
  const active=fullSearch&&progress(a,45);
  if(fullSearch&&uncertain(a))continue;
  for(let j=i+1;j<lines.length;j++){
   const l=lines[j],gap=l.start-cues.at(-1).end;
   if(gap>3.5||!safe(l,stop,duration))break;
   if(active){
    if(interrupted(cues.at(-1),l)||!active(l,j===i+1))break;
   }else if(l.end-a.start>90)break;
   cues.push(l);
   if(j>i+1&&twist&&l.start-twist.end>16)twist=null;
   if(!twist&&j>i+1&&turn.test(l.text))twist=l;
   if(!twist||l===twist||!reply.test(l.text)||l.start-twist.end>16||l.end-a.start<9)continue;
   if(!require('./dialogue-continuity').connected(cues,twist)){
    trace?.mark({start:a.start,end:l.end,peak:l.start,interest:true},'deferred','topic_change','context');
    break;
   }
   const after=lines[j+1];
   if(safe(after,stop,duration)&&after.start-l.end<.8&&after.end-l.end<=4&&/^(?:because|so that|that's why|exactly|that's true|oh my|no way|i told you)/i.test(after.text))cues.push(after);
   const echo=lines[i+cues.length];
   if(safe(echo,stop,duration)&&echo.start-cues.at(-1).end<1&&echo.end-l.end<4&&/\b(?:i.m scared|you.re scared|i.m afraid|i admit|you.re right)\b/i.test(echo.text)){
    cues.push(echo);
    const confirmation=lines[i+cues.length];
    if(safe(confirmation,stop,duration)&&confirmation.start-echo.end<.7&&confirmation.end-echo.end<2&&/^i.m (?:scared|afraid)/i.test(confirmation.text))cues.push(confirmation);
   }
   if(fullSearch&&cues.some((l,n)=>interrupted(cues[n-1],l)))break;
   const last=cues.at(-1),start=Math.max(0,a.start-.12),end=Math.min(duration,last.end+.55,lines[i+cues.length]?.start??duration);
   if(end<last.end||end-l.start<.65||/\b(?:and|but|the|of|to|because|so|that|my|a)[, ]*$/i.test(last.text))break;
   const text=cues.map(c=>c.text).join(' ');
   if(new Set(text.toLowerCase().match(/[a-z]+/g)||[]).size<16)break;
   const act=cues.slice(1,3).map(c=>c.text).join(' ').match(/\b(?:going to|gonna|can) (hypnotize|impress|prank|fool|scare|beat) ([A-Z][a-z]+)\b/);
   const hook=act?'Can you '+act[1]+' '+act[2]+'?':prompt===prompt.toUpperCase()?prompt[0]+prompt.slice(1).toLowerCase():prompt[0].toUpperCase()+prompt.slice(1);
   const shareReason='Een concrete vraag krijgt een tegenwerping en een reactie';
   picks.push({start,end,peak:l.start,kind:'Discussie',hook,fastTitle:hook,hookAccent:'',interest:true,storyArc:true,captions:cues,shareReason,explanation:shareReason,
    turnEvidence:twist.text,replyEvidence:l.text,score:act?69:62,components:{responseSignal:true},categories:['Story','Reaction']});
   break;
  }
 }
 return picks;
}
function assess(p){
 const lines=(p.captions||[]).filter(l=>l.start<p.end&&l.end>p.start);
 const text=lines.map(l=>l.text).join(' '),open=lines.filter(l=>l.start<p.start+3).map(l=>l.text).join(' ');
 const play=/\b(?:guess|name (?:a|one)|would you|choose|who|pick|raad|wie|noem)\b/i.test(open);
 const debate=turn.test(text)&&/\?/.test(open);
 const resolved=!!(p.turnEvidence&&p.replyEvidence&&p.shareReason);
 const seconds=p.end-p.start;
 const first=lines.filter(l=>l.start<p.start+2).map(l=>l.text).join(' ');
 const visual=/\b(screenshot|photo|watch|wearing|shirt|shoe|card|car|pen|gift|present|controller|screen)\b/i.test(first);
 const choice=/\b(guess|who is the most|would you rather|which|pick one|name a|choose)\b/i.test(first);
 const filler=/^(?:yo[ ,]+|okay[ ,]+|what )*(?:what.s (?:up|going on)|how (?:are|was) |is it not this|hey guys)/i.test(first);
 const direct=!!first&&!filler;
 const opening=direct?(visual?3:0)+(choice?3:0):-5;
 return {advice:advice.test(text),play,debate,resolved,visual,choice,direct,bonus:opening+(resolved?(play?2:0)+(p.kind==='Raad de clou'?2:0)+(debate?1:0)+(seconds>=25&&seconds<=45?2:0):0)};
}

// Keep the reveal with its response, including a quiet thinking pause if the
// presenter repeats the topic. Never infer an answer from volume alone.
function rounds(rows,duration,stop,fullSearch=false){
 const found=[];
 for(const [i,first] of rows.entries()){
  const prompt=first.text.replace(/^(?:(?:uh|um|okay|so)[, ]+)+/i,'').trim();
  const joke=/^what do you call (?:a|an|the) .{3,42}\?$/i.test(prompt);
  const quiz=/^(?:in |on |at )?(?:which|what|how many|who|where|when) .{10,66}\?$/i.test(prompt);
  if(!joke&&!quiz)continue;
  const topic=prompt.toLowerCase().match(/[a-z]{5,}/g)?.filter(x=>!['which','where','would','there','their','about','right','going','think'].includes(x))||[];
  const cues=[];let waiting=false,answer=false;
  const active=fullSearch&&progress(first,45);
  for(let j=i;j<rows.length;j++){
   const l=rows[j],prev=cues.at(-1),elapsed=l.end-first.start;
   if(!safe(l,stop,duration))break;
   if(active){
    if(interrupted(prev,l)||!active(l))break;
   }else if(elapsed>90)break;
   const gap=prev?l.start-prev.end:0;
   if(gap>5&&!(waiting&&gap<=6&&/can't tell you/i.test(l.text))){
    if(joke||gap>12||waiting||!topic.some(x=>l.text.toLowerCase().includes(x)))break;
    waiting=true;
   }
   if(j>i&&!joke&&/^(?:(?:uh|um|okay),? )?(?:(?:in|on) )?(?:which|what is|how many|who is) .+\?$/i.test(l.text))break;
   cues.push(l);
   if(j>i&&/^(?:i don.t know|no idea|i give up|what\?|.*?, what\?)$/i.test(l.text.replace(/\.$/,'')))answer=true;
   const verdict=/^(?:correct|incorrect|that.s right|you got it|you.re right|that.s the answer)[.! ]*$/i.test(l.text);
   const comeback=/^(?:you.re |that was |this is |that.s |i hate |i can.t |stop )/i.test(l.text);
   if(elapsed<8||cues.length<4||!(joke?answer&&comeback:verdict))continue;
   if(!joke&&!cues.slice(1,-1).some(l=>topic.some(x=>l.text.toLowerCase().includes(x))))break;
   if(joke&&cues.slice(1,-1).some(l=>/^what do you call /i.test(l.text))&&elapsed<18)break;
   const next=rows[j+1];
   if(joke&&safe(next,stop,duration)&&/^(?:no,? my bad|oh my|sorry|i.m sorry)/i.test(next.text)&&next.start>=l.end-.05&&next.start-l.end<1&&next.end-l.end<=2)cues.push(next);
   const echo=rows[i+cues.length];
   if(joke&&safe(echo,stop,duration)&&echo.end-l.end<=2&&echo.start-cues.at(-1).end<.3&&/^(?:my bad|sorry|no way)[.!]?$/i.test(echo.text))cues.push(echo);
   if(fullSearch&&cues.some((l,n)=>interrupted(cues[n-1],l)))break;
   const word=first.words?.find(w=>!/^(uh|um|so|okay)[, ]*$/i.test(w.text));
   if(word&&word.start>first.start&&word.start<first.end)cues[0]={...first,text:prompt,start:word.start,words:first.words.slice(first.words.indexOf(word))};
   const last=cues.at(-1),start=Math.max(0,cues[0].start-.12),end=Math.min(duration,last.end+.55,rows[i+cues.length]?.start??duration);
   if(end-last.end<-.01||end-l.start<.55)break;
   const concise=prompt.match(/^(?:in |on |at )?which (\w+) (?:is|was|did|has) .+\?$/i);
   const season=prompt.match(/\bis ([\w' -]{3,23}) celebrated (?:during|in) (?:the )?(summer|winter|spring|fall)\?$/i);
   const hook=season?season[1]+' in '+season[2]+'?':prompt.length>52&&concise?'Which '+concise[1]+'?':prompt[0].toUpperCase()+prompt.slice(1),shareReason=joke?'Raad de clou vóór de tegenreactie':'Speel mee tot het antwoord is bevestigd';
   found.push({start,end,peak:l.start,captions:cues,kind:joke?'Raad de clou':'Meespelen',interest:true,storyArc:true,turnEvidence:prev.text,replyEvidence:l.text,shareReason,explanation:shareReason,hook,fastTitle:hook,hookAccent:'',score:68,components:{responseSignal:true},categories:['Story','Reaction']});
   break;
  }
 }
 return found;
}
function aiTitle(text){
 const task=text.trim().match(/^(?:I (?:asked|told) (?:the )?(?:AI|Jarvis|ChatGPT) to |(?:AI|Jarvis|ChatGPT),? (?:can you |please )?)((?:open|find|guess|play|draw|pick|choose|name|locate|build) [^.!?,]{2,36})[.!?]?$/i);
 if(!task||/\b(?:and then|because|but|instead|answer is)\b/i.test(task[1]))return '';
 return 'Can AI '+task[1].replace(/^(.)/,c=>c.toLowerCase())+'?';
}
module.exports={aiTitle,rounds,estimates,exchanges,observations,recognition,assess,advice};
