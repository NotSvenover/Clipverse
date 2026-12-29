'use strict';
// A long, open question is especially easy to attach to an unrelated exclamation.
// Short exchanges can be resolved without repeating the subject. Long ones
// need an observable bridge from the opening to the turn and the reply.
const {terms}=require('./discourse');
const {progress}=require('./exchange');
const notice=/\b(?:(?:notice|spot|see) (?:any(?:thing)?|something) (?:different|new|changed)|notice anything|what(?:'s| is| did i) (?:different|new|change)|what (?:has )?changed|what (?:do you think|did you say) i changed|wat (?:valt (?:je|jullie) op|is (?:er )?anders)|zie(?:n)? (?:je|jullie) (?:iets|wat)(?: anders)?)\b/i;
const filler=new Set('themselves someone somebody everyone something things nothing anything really never every people today going missing gonna mean speech other myself first right already only doing there little please good that give look here gotta sure great friend fine thank jullie iets vandaag heel daar hier echt hebben voor maar mijn niet zijn gewoon'.split(' '));
function subjects(text){
 return new Set([...terms(text)].filter(x=>!filler.has(x)));
}
function shares(text,topic){
 return [...subjects(text)].some(x=>topic.has(x));
}
function connected(cues,twist){
 const first=cues[0],last=cues.at(-1);
 const opening=subjects([first.text,cues[1].text].join(' '));
 // A new invitation to guess something visual starts its own thread,
 // unless that was already the subject of the exchange.
 if(!notice.test(first.text)&&cues.slice(1).some(l=>notice.test(l.text)))return false;
 if(last.start-first.end<=16)return true;
 const argument=cues.indexOf(twist);
 const tail=cues.slice(Math.max(2,argument-1)).filter(c=>c.start>=last.start-16);
 if(!tail.some(l=>shares(l.text,opening)))return false;
 // A callback can legitimately take longer. Require the actual question
 // to recur, with a specific word, rather than a single common noun.
 const phrase=t=>t.toLowerCase().match(/[\p{L}\d]+/gu)??[];
 const setup=phrase(first.text);
 if(setup.length>=5){
  const endings=tail.map(line=>' '+phrase(line.text).join(' ')+' ');
  for(let i=0;i+5<=setup.length;i++){
   const fragment=setup.slice(i,i+5).join(' ');
   if(subjects(fragment).size&&endings.some(s=>s.includes(' '+fragment+' ')))return true;
  }
 }
 // No unlimited bridging over intervening conversations on a repeated word.
 let previous=cues[1].end;
 for(const line of cues.slice(2)){
  if(line.start-previous>16)return false;
  if(shares(line.text,opening))previous=line.end;
 }
 return true;
}

const denial=/\b(?:nope|nah|no|wrong|not (?:my|that|the|those)|nee|niet (?:mijn|dat|die))\b/i;
const guess=/[?]|^(?:the |is it |you got |your |you.ve |did you |it.s |je |jouw |is het |zijn het )/i;
const reveal=/\b(?:i (?:just |actually )?(?:got|bought|changed|dyed|painted|put on|made|switched|added|replaced|cut|shaved|pierced|took off)|i.ve (?:got|bought|changed)|ik (?:heb|draag|kocht|deed))\s+([^?!.,]{3,88})/i;
const check=/\b(?:let me (?:actually )?see|let.s see|can i see|show (?:me|us)|does (?:it|that) (?:actually )?work|that actually works|are you (?:serious|dead ?ass)|laat (?:me |mij )?(?:eens )?zien|echt waar|werkt (?:dat|het))\b/i;
const trial=/\b(?:(?:let me|let.s|i (?:gotta|have to|want to|wanna|need to|should)|can i|you (?:gotta|should)) (?:try|test|put (?:them|it) on)|(?:mag ik|ik (?:wil|moet)|laat (?:mij|me)) .{0,14}(?:passen|proberen|uitproberen))\b/i;
const judgement=/\b(?:(?:it|that|these|they|you) (?:actually |really |even |barely )?(?:work(?:s|ed)?|help(?:s|ed)?|made a difference|look(?:s|ed)? (?:better|worse|the same|different)|(?:do(?:es)?n.t|didn.t|don.t|does not|do not) (?:even )?(?:work|help|notice|change|fit))|(?:didn.t|couldn.t) (?:even )?(?:notice|tell)|no difference|(?:werk(?:t|en)|help(?:t|en)) (?:echt|niet|wel)|geen verschil)\b/i;
const returned=/\b(?:give (?:it|them|me|us|my).{0,55} back|can i (?:get|have) .{1,40} back|take (?:it|them|your .+) back|geef .{1,40}terug)\b/i;
const close=/\b(?:no way|you.re kidding|i love (?:those|that|it|them)|i hate (?:that|it)|i (?:can.t|can) tell|looks? (?:so |really )?(?:good|nice|bad|awful|great)|dat meen je niet|staat je goed)\b/i;
const newScene=/\b(?:we.re (?:gonna|going to) (?:go|head)|we.ve arrived|we just got to|let.s (?:go to|head to)|we gaan nu)\b/i;

// An observation game is resolved by a reveal AND independent evidence of
// the response. A stated intention to try something opens another loop. Do
// not end on an emphatic sound, a meme or the bare intention to try it.
function observation(lines,duration,allowed,trace,fullSearch=false){
 const picks=[];
 for(const [i,prompt] of lines.entries()){
  if(!notice.test(prompt.text)||!allowed(prompt)||prompt.start<0||prompt.end-prompt.start>6)continue;
  let guesses=0,misses=0,guessing=false,item,inspection,trialLine,verdict,ending;
  let active=fullSearch&&progress(prompt,24);
  for(let j=i+1;j<lines.length;j++){
   const line=lines[j],prev=lines[j-1],s=line.text;
   if(!allowed(line)||prev.chapterEnd||line.chapterStart||line.start-prev.end>3.5||
    !fullSearch&&line.end-prompt.start>90||newScene.test(s)||notice.test(s))break;
   if(!item){
    const attempt=guess.test(s)&&!denial.test(s)&&subjects(s).size;
    if(active?!active(line,attempt):line.start-prompt.end>24)break;
    const statement=s.match(reveal);
    if(statement&&misses&&guesses>=2&&!s.trim().endsWith('?')){
     const subject=subjects(statement[1]);
     if(!subject.size)break;
     item={line,subject};
     if(fullSearch)active=progress(line,30);
     continue;
    }
    if(guessing&&denial.test(s)){misses++;guessing=false}
    else if(attempt){guesses++;guessing=true}
    continue;
   }
   if(!inspection&&line.start-item.line.end>9||ending!=null&&line.start-lines[ending].end>16)break;
   if(active&&!active(line,!inspection&&check.test(s)||!trialLine&&trial.test(s)))break;
   if(check.test(s)||trial.test(s))inspection??=line;
   if(inspection&&trial.test(s)&&!trialLine){
    trialLine=line;verdict=null;ending=null;
   }
   if(inspection&&line!==trialLine&&judgement.test(s)&&!s.trim().endsWith('?')){
    verdict=line;ending=j;
   }else if(!trialLine&&inspection&&line!==inspection&&close.test(s))ending=j;
   if(trialLine&&verdict&&returned.test(s)&&shares(s,item.subject)){ending=j;break}
  }
  if(!item||!inspection)continue;
  if(ending==null||trialLine&&!verdict){
   if(trialLine)trace?.mark({start:prompt.start,peak:item.line.start,end:trialLine.end,interest:true},'deferred','awaiting_tail','context');
   continue;
  }
  const last=lines[ending],next=lines[ending+1];
  if(/[,:;-]\s*$|\b(?:but|or|and|because|if|so|want|maar|omdat|dus)\s*$/i.test(last.text))continue;
  const start=Math.max(0,prompt.start-.12,lines[i-1]?.end??0);
  const end=Math.min(duration,next?.start??duration,last.end+.4);
  if(end<last.end-.01||start>prompt.start+.01)continue;
  const reason=trialLine?'De verkeerde gokjes leiden tot een onthulling. Daarna zie je of het werkt.':
   'Een zichtbare verandering wordt eerst verkeerd geraden en daarna beoordeeld.';
  picks.push({start,end,peak:item.line.start,captions:lines.slice(i,ending+1),
   kind:'Raad de verandering',interest:true,storyArc:true,turnEvidence:item.line.text,
   replyEvidence:(verdict??last).text,shareReason:reason,explanation:reason,
   hook:'',hookAccent:'',checkBeforeUse:true,score:72,components:{responseSignal:true},categories:['Story','Reaction']});
 }
 return picks;
}
module.exports={connected,observation,notice};
