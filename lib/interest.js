'use strict';
// Seek an invitation, a change and an observable outcome. These are editorial
// signals from the transcript, not a prediction of viewer retention.
const stop=/\b(?:next (?:video|clip|round|question)|moving on|sponsored|promo code|subscribe|commercial break|thanks for watching|phone number|home address|password|social security|credit card|doxx?)\b/i;
const reaction=/\b(?:oh,? what|i knew it|no way|how (?:did|is|do)|what (?:the|just|are you)|oh my god|holy|wait[,. ]+what|are you serious|i can.t believe|why (?:did|are|is)|that.s (?:crazy|insane)|dat meen je niet|hoe dan|wat gebeurt)\b/i;
const formats=[
 {kind:'Meespelen',ask:/\b(?:name (?:a|an|something|one|three)|guess (?:the|which|who|how)|what.s (?:the|your) (?:answer|guess)|can you (?:name|guess|solve)|raad (?:de|het|eens)|noem een)\b/i,
  action:/\b(?:answers?|guess|write it|going (?:with|to say)|i.ll (?:go|say|pick)|i think|lock (?:it|in)|final|ik (?:denk|kies))\b/i,
  result:/\b(?:correct|incorrect|that.s (?:right|wrong)|the answer (?:is|was)|got it (?:right|wrong)|(?:that|the) (?:film|movie|word|song) was|[0-9]+ points|one in a (?:million|krillion)|het antwoord is|goed geraden)\b/i,
  hook:'What’s your guess?',accent:'guess'},
 {kind:'Onverwachte uitkomst',ask:/\b(?:ai|jarvis|chat ?gpt|copilot|skydive ai|voice assistant|full ?screen|screen ?share|share my screen|volledig scherm)\b/i,
  action:/\b(?:please|can you|i (?:asked|told|said)|open|find|guess|pinpoint|show|draw|click|make|go|switch|change|start|teken|toon|maak)\b/i,
  result:/\b(?:sign (?:me )?in|log (?:me )?in|not what|why (?:did it|is it|are you)|wrong (?:window|screen)|instead|disappeared|it.s (?:opening|drawing|asking)|exact street|same street|spot on|inloggen|verdwenen)\b/i,
  hook:'What would you expect it to do?',accent:'expect'},
 {kind:'Inzet en afloop',ask:/\b(?:i bet you|if (?:i|you|we|he|she) (?:win|lose|miss|make|beat)|last (?:try|attempt|chance)|one (?:last|more) (?:try|chance|attempt)|laatste (?:kans|poging))\b/i,
  action:/\b(?:ready|here we go|try|attempt|go|closer|hold on|come on|almost|watch|three|two|start|kom op|bijna)\b/i,
  result:/\b(?:(?:i|he|she|we|you) (?:just )?(?:won|lost|made it|did it|missed|failed)|game over|time.s up|gewonnen|verloren|gelukt)\b/i,
  hook:'How does this end?',accent:'end'}
];
function detect(rows,duration,{motion=[],audience=[],trace,fullSearch=false}={}){
 const lines=rows.filter(l=>!l.laugh&&l.text?.trim()&&l.end>l.start);
 const stories=require('./audience-story');
 const turns=stories.recognition(lines,duration,stop,fullSearch);
 const observations=stories.observations(lines,duration,stop,trace,fullSearch);
 const estimates=stories.estimates(lines,duration,stop,trace);
 const pricing=[...estimates.stories,...estimates.pending];
 const conversations=stories.exchanges(lines,duration,stop,trace,fullSearch).filter(p=>
  !pricing.some(t=>t.start<=p.peak&&p.start<=t.peak&&p.end<=t.end+.55)&&
  !observations.some(t=>t.start<p.end&&p.start<t.end)&&
  !turns.some(t=>t.start>=p.start&&Math.abs(t.peak-p.peak)<1.5));
 const found=[...turns,...observations,...estimates.stories,...conversations,...stories.rounds(lines,duration,stop,fullSearch)];
 for(const [i,first] of lines.entries()){
  const format=formats.find(f=>f.ask.test(first.text));
  if(!format||first.manual||stop.test(first.text)||first.text.length>190)continue;
  if(format===formats[0]&&/\b(?:i guess the|i guess which)\b/i.test(first.text))continue;
  const cues=[first];
  const advances=new Set();
  let progress=format===formats[1]&&format.action.test(first.text);
  for(let j=i+1;j<lines.length;j++){
   const line=lines[j],prev=cues.at(-1);
   const newPrompt=format.ask.test(line.text)&&line.start-first.start>6&&
    !(fullSearch&&format===formats[0]&&/\b(?:i|we) guess (?:the|which|who|how)\b/i.test(line.text));
   if(line.manual||stop.test(line.text)||line.end>duration||(!fullSearch&&line.end-first.start>120)||newPrompt)break;
   if(fullSearch&&(line.chapterStart||prev.chapterEnd||line.repetitionDetected||line.loopAdjusted))break;
   // A screen can change while the speaker watches in silence.
   const gap=line.start-prev.end;
   if(gap>14||gap>5&&!motion.slice(Math.floor(prev.end),Math.ceil(line.start)+1).some(v=>v>.055))break;
   cues.push(line);
   if(format.result.test(line.text)&&j>i+1){
    const result=line,next=lines[j+1];
    const response=next&&next.end<=duration&&!next.manual&&!stop.test(next.text)&&next.start-result.end<2.8&&
     (fullSearch?!result.chapterEnd&&!next.chapterStart:next.end-result.end<=7)&&reaction.test(next.text);
    const audiencePeak=audience.some(a=>a.time>=result.start&&a.time<result.end+7);
    if(!progress||!response&&!reaction.test(result.text)&&!audiencePeak)break;
    if(response)cues.push(next);
    // A quiz ruling can change which answer counts. Keep its explanation.
    let cursor=j+(response?2:1);
    if(format===formats[0]){
     const ruling=lines[cursor],limit=fullSearch?lines.length:Math.min(lines.length,cursor+3);
     if(ruling&&/\b(?:give .{1,20} (?:the |a )?point|doesn.t count|does count|no points)\b/i.test(ruling.text)){
      while(cursor<limit){
       const row=lines[cursor];
       if(row.start-cues.at(-1).end>1.5||row.manual||stop.test(row.text)||row.end>duration)break;
       if(fullSearch?row.chapterStart||cues.at(-1).chapterEnd:row.end-result.end>9)break;
       if(row!==ruling&&!/^(?:yeah|yes|no|because|but|that.s why)\b/i.test(row.text))break;
       cues.push(row);cursor++;
      }
     }
    }
    const last=cues.at(-1),after=lines[cursor];
    // When a concrete title already explains the game, start on the clue.
    const topic=first.text.match(/\bguess (?:the|this) (film|movie|song|country|player|game|price)\b/i)?.[1];
    const clue=topic&&format===formats[0]?cues.findIndex(l=>l.start<result.start-5&&
     /\b(?:here(?:.s| is| are) (?:your|the|our) (?:screenshot|picture|image|clue|frame|hint)|look at (?:this|the) (?:picture|image|frame))\b/i.test(l.text)):-1;
    if(clue>0)cues.splice(0,clue);
    const start=Math.max(0,cues[0].start-.15),end=Math.min(duration,last.end+.55,after?.start??duration);
    // A long wait followed by an unrelated exclamation is not a continuous
    // game. Require distinct intermediate moves just as in story-arc.
    if(fullSearch&&result.end-first.start>120&&advances.size<Math.floor((result.end-first.start)/27))break;
    if(end-start<6||end<last.end-.01||end-result.start<.65||cues.length<Math.ceil((end-start)/9))break;
    if(cues.some(l=>l.repetitionDetected||l.loopAdjusted)||new Set(cues.flatMap(l=>l.text.toLowerCase().match(/[a-z]+/g)||[])).size<10)break;
    const prompt=first.text.trim().match(/^(?:name |can you |guess |what.s |noem |raad )[^\n.!?]{4,48}[.?]?$/i)?.[0];
    const task=format===formats[1]&&stories.aiTitle(first.text);
    const hook=task?task:topic?'Can you guess the '+topic.toLowerCase()+'?':prompt&&format===formats[0]?prompt:format.hook;
    const shareReason=format===formats[0]?'Kijker kan zelf antwoorden vóór de uitslag':format===formats[1]?'Opdracht, afwijkend resultaat en reactie':'Inzet, poging en uitkomst';
    found.push({start,end,peak:result.start,captions:cues,kind:format.kind,interest:true,storyArc:true,
     turnEvidence:result.text,replyEvidence:response?next.text:audiencePeak?'Chatreactie':result.text,
     shareReason,explanation:shareReason,hook,fastTitle:hook,hookAccent:hook===format.hook?format.accent:'',
     score:66+(response?3:0)+(audiencePeak?2:0),components:{responseSignal:true},categories:['Story','Reaction']});
    break;
   }
   if(format.action.test(line.text)){
    progress=true;
    if(fullSearch)advances.add(line.text.trim().toLowerCase());
   }else if(format===formats[0]&&line.text.trim().split(/\s+/).length<=5)progress=true;
  }
 }
 return found.filter(p=>!require('./audience-story').assess(p).advice);
}
// An abrupt screen change followed by a reaction is worth reviewing. This
// doesn't read the screen, identify the game or prove a particular outcome.
// Sample even the quiet seconds on the existing one-Hz 64x36 grid. A silent
// screen change is only a private review lead after a question and a choice.
// Removing the mean luminance difference rejects exposure shifts and fades.
// Never request another download, decoder, speech pass or automatic export.
function quietReveal(frames,motion,levels,lines,t,setup){
 if(!setup||setup.manual||t-setup.start>14||!Buffer.isBuffer(frames))return false;
 const format=formats.find(f=>f.ask.test(setup.text));
 const context=lines.filter(l=>l.start>=setup.start&&l.start<t+3);
 if(!format||context.some(l=>l.manual||l.end>t||format.result.test(l.text))||
    !context.some(l=>l.start>setup.start&&l.end>=t-5&&format.action.test(l.text)))return false;
 const area=64*36;
 // Returning to the original screen after a one-frame flash is not a reveal.
 if(frames.length<(t+3)*area||!Number.isFinite(motion[t])||
    !(motion[t-1]<.04&&motion[t-2]<.04))return false;
 for(let k=t;k<t+3;k++){
  if(!(levels[k]>=0&&levels[k]<.006)||k>t&&!(motion[k]>=0&&motion[k]<.04))return false;
 }
 const previous=(t-1)*area,after=(t+2)*area;
 let a=0,b=0;
 for(let i=0;i<area;i++){
  a+=frames[previous+i];b+=frames[after+i];
 }
 a/=area;b/=area;
 let change=0,detail=0;
 for(let i=0;i<area;i++){
  const pixel=frames[after+i]-b;
  change+=Math.abs(pixel-(frames[previous+i]-a));
  detail+=Math.abs(pixel);
 }
 return detail/(area*255)>=.04&&change/(area*255)>=.08;
}
function visualTurns(motion,levels,lines,audience=[],frames){
 const out=[];
 for(let t=5;t<motion.length-2;t++){
  if(motion[t]<.08||motion.slice(t-5,t).filter(v=>v<.04).length<4)continue;
  const baseline=levels.slice(t-5,t).sort((a,b)=>a-b)[2]||0;
  const burst=levels.slice(t,t+4).some(v=>v>Math.max(.05,baseline*2.6));
  const chat=audience.some(a=>a.time>=t&&a.time<t+8);
  const reply=lines.some(l=>l.start>=t-1&&l.start<t+5&&reaction.test(l.text));
  const setup=lines.findLast(l=>l.start<t&&l.start>=t-45&&formats.some(f=>f.ask.test(l.text)));
  if(!chat&&!reply&&!burst){
   if(quietReveal(frames,motion,levels,lines,t,setup)&&!lines.some(l=>l.start>=setup.start&&l.start<t+6&&stop.test(l.text))){
    out.push({peak:t,rank:0,fromCue:setup.start,reason:'Stil beeld na een keuze'});
   }
   continue;
  }
  if(!setup&&!chat&&!reply)continue;
  if(lines.some(l=>l.start>=(setup?.start??t-12)&&l.start<t+6&&stop.test(l.text)))continue;
  out.push({peak:t,rank:chat?90:78,fromCue:setup?.start,reason:'Beeldwissel met reactie'});
 }
 return out;
}
function indexed(lines,source,existing,model,hits=[]){
 const {phrases}=require('./situation');
 const seen=new Set(existing.flatMap(c=>phrases(c.captions||[])));
 // Match the source-index route to the live story route. Only pass whole
 // phrases to the independent source transcript check, never a partial cue.
 const duration=source.media.duration;
 const stories=require('./narrative').scan(lines,duration,{laughs:hits}).map(p=>({...p,interest:true,
  categories:['Story','Reaction'],captions:lines.filter(c=>c.text?.trim()&&!c.laugh&&c.start>=p.start&&c.end<=p.end)
 })).filter(p=>p.captions.length>=3&&!require('./audience-story').assess(p).advice);
 return [...stories,...detect(lines,duration)].filter(p=>
  !existing.some(c=>c.sourceId===source.id&&c.start<p.end&&c.end>p.start)&&
  !phrases(p.captions).some(key=>seen.has(key))
 ).map(p=>({...p,sourceComedy:true,quoteKey:p.captions.map(c=>c.text).join(' ').toLowerCase(),reviewVersion:4,dialogueContrast:true,
  score:p.score+(model?.(p.end-p.start,false,p.captions,p.start)||0)}));
}
function historyLimit(history,start,analyzedTo){
 // Revisit skipped windows and the last four seconds reserved for a response.
 return Math.min(history,Math.max(0,analyzedTo-start-4));
}
module.exports={detect,visualTurns,indexed,historyLimit};
