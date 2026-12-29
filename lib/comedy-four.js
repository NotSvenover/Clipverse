// English dialogue. Only promote an arc if the setup and the payoff can be
// traced to different cues. These checks are editorial heuristics, not probabilities.
const {phrases}=require('./situation');
const {semanticAccent}=require('./short-captions');
const clean=s=>String(s||'').replace(/\s+/g,' ').trim();
const terms=s=>clean(s).toLowerCase().match(/[a-z0-9]+/g)||[];
const noise=/\b(?:sponsored|merch|giveaway|subscribe|promo code|discount|home address|phone number|next clip|follow me|like and share)\b/i;
const confused=/\b(?:what do you mean|you just said|you said|that.s not|are you serious|no way|you.re lying|i never|why would|hold on|that.s a lie|literally|doesn.t make sense)\b/i;
const denial=/\b(?:he.s lying|she.s lying|not true|that.s a lie|you.re lying|never happened|you just said|you literally|i never said|that.s not true|didn.t you)\b/i;
const human=/\b(?:my (?:mother|mom|dad|brother|sister|friend|girlfriend|boyfriend|wife|husband|ex)|rent|salary|paycheck|wedding|marry|married|dating|relationship|birthday|job|haircut|driving|car|school|teacher|eating|restaurant|food|dinner|lunch|money|dollars|liar|cheating|cheated|banned|lied|stole|forgot)\b/i;
const awkward=/\b(?:um+|uh+|okay|yeah|like|bro|wait|really|what|no|so|yes|well|right|oh|hey|all right)\b/gi;
const clipped=/\b(?:and|because|but|like|a|the|of|that|if|to|when|your|my|it was)[,.\s]*$/i;
function assess(c,hits=[],history=[],source={}){
 const channel=terms(source.creator||c.creator).filter(w=>w.length>2&&!['the','live','clips','official'].includes(w));
 const titleWords=terms(c.hook);
 const introEnd=c.start+(c.visualLead||0)+3;
 const lines=c.captions||[],first=lines.filter(x=>x.start<introEnd&&x.end>c.start);
 const open=first.map(x=>x.words?.length?x.words.filter(w=>w.start<introEnd).map(w=>w.text).join(' '):x.text).join(' ');
 const text=lines.map(x=>x.text).join(' ');
 const last=lines.at(-1),start=lines[0]?.start;
 const early=terms(open.replace(awkward,'')).length>=2&&(start-c.start<1.1||c.visualLead>0&&start-c.start<=2.66);
 const context=!!(human.test(open)||c.subject&&open.toLowerCase().includes(c.subject.toLowerCase()));
 const twist=Number.isFinite(c.peak)&&c.peak>start+(c.cutaway ? .5:1)&&c.peak<c.end&&
  (c.turnEvidence||lines.some(r=>r.start>=c.peak-.3&&denial.test(r.text)));
 const reaction=hits.some(h=>h.time>=c.peak&&h.time<c.end&&h.score>=.32)||c.replyEvidence;
 const shared=!!c.shareReason&&!!reaction;
 const end=last&&last.end<=c.end+.05&&!clipped.test(last.text)&&c.end-c.peak>=.65&&c.end-Math.max(last.end,c.laughEnd||0)<3.6;
 const checks={early,context,twist:!!twist,shared,end:!!end};
 // A late excuse without an earlier comic beat usually plays like an explanation.
 const delayed=c.kind==='Smoes'&&c.peak-c.start>12&&!hits.some(h=>h.time>c.start&&h.time<=c.start+12&&h.score>=.32)&&!c.earlyLaugh;
 const ungrounded=channel.some(w=>titleWords.includes(w)&&!terms(open).includes(w));
 const blocked=ungrounded||delayed||noise.test(text)||!c.hook||c.hook.length>76||lines.length<(c.kind==='Woordspeling'&&c.laughEnd?2:3)||
  lines.some((x,i)=>i&&!c.segments?.some(p=>p.start>lines[i-1].end&&p.start<=x.start)&&x.start-lines[i-1].end>(c.kind==='Referentiegrap'&&x.start===c.peak?5:3.5))||
  // Only legacy title exclusions were global. A player vote is local to
  // the source moment and suppresses wording, never the underlying scene.
  new Set(terms(text)).size<10||history.some(h=>h.editorialFeedback?.titleVerdict==='rejected'&&!h.editorialFeedback.titleReview&&h.hook===c.hook);
 return {checks,pass:!blocked&&Object.values(checks).every(Boolean)};
}
function tidy(rows){
 const holiday=rows.some(x=>/\bChristmas\b/i.test(x.text));
 return rows.map(row=>{
  if(row.manual||!row.words?.length)return row;
  const words=[];
  for(const w of row.words){
   const text=holiday?w.text.replace(/^christm(?:y|asy)\b/i,'Christmassy'):w.text;
   const last=words.at(-1);
   if(last&&/^(i|a|the|that.s|it|is|like)$/i.test(text)&&last.text.toLowerCase()===text.toLowerCase()&&w.start-last.end<.15){
    last.end=w.end;
   }else words.push({...w,text});
  }
  return {...row,words,text:words.map(x=>x.text).join(' ')};
 });
}
function discover(raw,duration){
 const rows=raw.filter(x=>x.laugh||clean(x.text)).map(x=>({...x,text:clean(x.text)}));
 const found=[...require("./comedy-length").arcs(rows,duration),...require('./reaction-beats').discover(rows,duration),...require('./cutaways').comparisons(rows,duration)];
 for(const [i,a] of rows.entries()){
  if(a.laugh||noise.test(a.text))continue;
  const near=rows.slice(i+1,i+55).filter(r=>r.end-a.start<=90);
  const speech=near.filter(x=>!x.laugh);
  function emit(turn,stop,subject,hook,why,kind,strength,reply,begin=i){
   if(!turn||!stop||stop.start<turn.start)return;
   const j=rows.indexOf(stop,i),next=rows[j+1];
   const start=Math.max(0,rows[begin].start-.12),end=Math.min(duration,next?.start??duration,
    stop.end+(stop.laugh?1.05:reply==='question'?2.9:1.55));
   if(end-start<5||end-start>90)return;
   const captions=tidy(rows.slice(begin,j+1).filter(x=>!x.laugh));
   const accents={'Fysieke misser':'stand,up','Te vroeg gelachen':'started,laughing','Woordspeling':subject+',joke','Te eerlijk':'yes,fast','Excuus doorgeprikt':subject,'Referentiegrap':'line,familiar'};
   const accent=accents[kind]||semanticAccent(hook,'',subject).split(',').filter(w=>!/^(as|need|really|just|back|did|counts)$/i.test(w)).join(',');
   found.push({start,end,peak:turn.start,laughEnd:stop.laugh?Math.min(stop.end,end):undefined,captions,kind,subject,hook,hookAccent:accent,
    earlyLaugh:near.some(x=>x.laugh&&x.start<turn.start&&x.start-a.start<=12),turnEvidence:turn.text,replyEvidence:reply,shareReason:why,strength});
  }
  // A reaction marker alone is not a joke. Require a recognisable
  // reversal in the dialogue, then keep the answer and its immediate tag.
  function reacted(turn,tag){
   if(!turn||turn.start-a.start>16)return;
   const laugh=near.find(x=>x.laugh&&x.start>=turn.start&&x.start-turn.end<2.8);
   if(!laugh)return;
   let stop=laugh;
   for(const r of near.slice(near.indexOf(laugh)+1)){
    if(r.laugh||r.start-stop.end>1.3||r.end-laugh.start>5||!tag.test(r.text))break;
    stop=r;
   }
   return stop;
  }
  // A short answer can reverse the entire setup. Require a separate laugh
  // immediately afterwards and keep the speaker's first comeback.
  const [answer]=speech;
  if(/\bwhy (?:are|were) you laughing\?/i.test(a.text)){
   const confession=speech.slice(0,2).find(r=>/\b(?:don.t|didn.t|can.t|couldn.t) (?:even )?(?:understand|hear|follow|know what)\b/i.test(r.text));
   const stop=reacted(confession,/^(what|huh|excuse me)[?!]*$/i);
   emit(confession,stop,'laughing','They got caught laughing along 💀','De reden voor het meelachen komt pas na de vraag.','Bekentenis',21,'confession');
  }
  if(/\bcan you (?:stand|get) up\b/i.test(a.text)&&/^i can.t[.!]*$/i.test(answer?.text)){
   const offset=Math.max(0,i-24);
   const countdown=rows.slice(offset,i).findLastIndex(r=>a.start-r.start<10&&/^three\b/i.test(r.text));
   const count=offset+countdown;
   if(countdown>=0&&/\btwo\b.*\bone\b/i.test(rows.slice(count,i).map(r=>r.text).join(' '))){
    const begin=count>0&&rows[count].start-rows[count-1].start<2.5&&!rows[count-1].laugh?count-1:count;
    emit(answer,reacted(answer,/^never mind/i),'three',
     'He still had to stand up 😭','De opdracht lijkt klaar tot hij moet opstaan.','Fysieke misser',24,'challenge',begin);
   }
  }
  // A contestant can win before saying anything. Only retain the silent
  // lead-in when the confession follows an actual gap and a second laugh.
  const early=a.text.match(/\b(?:didn.t|haven.t) even (begin|start|say)\b/i);
  if(early&&i&&a.start-rows[i-1].end>3&&a.start-rows[i-1].end<12){
   const turn=speech.find(r=>r.start-a.start<10&&/\byou (?:just |already )?laughed at me\b/i.test(r.text));
   const stop=reacted(turn,/^no jokes needed/i);
   const before=found.length;
   emit(turn,stop,early[1],'They started laughing before his joke 💀','Hij wint zonder zijn grap te vertellen.','Te vroeg gelachen',25,'laugh');
   if(found.length>before){
    const pick=found.at(-1);
    pick.visualLead=Math.min(2.65,a.start-rows[i-1].end);
    pick.start=a.start-pick.visualLead;
   }
  }
  // A quoted line returns after a silent cutaway and a denial. Keep the
  // cutaway in source time; never invent captions to bridge the interval.
  const callout=a.text.match(/\b(?:learn how to|you need to|why don.t you|you can.t even|you should)\s+([a-z]+)/i);
  if(callout){
   const denialLine=speech.find(r=>r.start-a.start<15&&/\b(?:I (?:wasn.t|was not|didn.t|did not|don.t|never)|it wasn.t me)\b/i.test(r.text));
   const stem=callout[1].toLowerCase().replace(/e$/,'');
   const setupLines=[a,...speech.filter(r=>r.end<=denialLine?.start)];
   const before=setupLines.at(-1),gap=denialLine?.start-before.end;
   if(stem.length>=3&&gap>=.6&&gap<=5&&terms(denialLine.text).some(w=>w.startsWith(stem))){
    const phrase=terms(setupLines.map(r=>r.text).join(' ')).slice(-3);
    const echo=speech.find(r=>r.start>=denialLine.end&&r.start-denialLine.end<3&&terms(r.text).join(' ').includes(phrase.join(' ')));
    if(echo&&phrase.length===3&&phrase.some(w=>w.length>=4)){
     emit(denialLine,echo,callout[1],'That line sounded familiar \u{1F480}',
      'Na de ontkenning komt dezelfde uitspraak terug. Het tussenbeeld blijft staan.','Referentiegrap',28,'callback');
    }
   }
  }
  // A second explanation repeating the setup and punchline is evidence
  // of wordplay. End on the first laugh, before the explanation spoils it.
  const setup=a.text.match(/\b(?:reading|watching|writing|bought|found)\b.{0,30}\b(book|film|movie|article|story|show)\b/i);
  if(setup&&speech[0]&&speech[0].start-a.end<2.2){
   const punch=speech[0],laugh=reacted(punch,/^$/);
   const repeat=speech.find(r=>r.start>=laugh?.end&&r.start-laugh.end<6&&/\b(?:get it|because|you see|the joke is)\b/i.test(r.text));
   const echoed=terms(repeat?.text);
   const lead=rows[i-1];
   if(laugh&&repeat&&terms(a.text).some(w=>w.length>=5&&echoed.includes(w))&&
      terms(punch.text).length>=4&&echoed.join(' ').includes(terms(punch.text).slice(-3).join(' '))){
    const noun=setup[1].toLowerCase();
    emit(punch,laugh,noun,'That '+noun+' joke had no right to work \u{1F62D}',
     'De dubbele betekenis valt vlak voor de lach. De uitleg blijft buiten beeld.','Woordspeling',26,'laugh',
     lead&&!lead.laugh&&/^excuse me[.!?]?$/i.test(lead.text)&&a.start-lead.start<1?i-1:i);
   }
  }
  const preference=a.text.match(/\b(?:prefer(?:red)?|rather have|want instead|like better)\b/i);
  if(preference&&a.text.endsWith('?')&&a.text.length<85){
   const answer=speech[0];
   if(answer&&answer.start-a.end<1&&/^(?:yeah|yes|yep|definitely|absolutely|of course)[.!]*$/i.test(answer.text)){
    const stop=reacted(answer,/^(?:all right|alright|fine|yeah|whatever|okay|fair enough)\b/i);
    const prev=rows[i-1];
    const lead=prev&&!prev.laugh&&a.start-prev.start<=3&&/\b(?:asked|asking|wants?|wanted)\b/i.test(prev.text)&&terms(a.text).some(w=>w.length>=4&&terms(prev.text).includes(w));
    if(stop&&!stop.laugh&&/\b(?:whatever|fine|fair enough|damn|okay)\b/i.test(stop.text))
     emit(answer,stop,lead?prev.text.match(/\b(?:asked|asking|wants?|wanted)\b/i)[0]:preference[0],'That yes came way too fast \u{1F480}','Een direct antwoord gevolgd door hoorbare teleurstelling.','Te eerlijk',26,'reply',lead?i-1:i);
   }
  }
  const object=a.text.match(/\b(carpet|floor|bedroom|bathroom|kitchen|apartment|room|desk|fridge|sink|car|shoes)\b/i);
  if(object&&a.text.endsWith('?')&&a.text.length<85){
   const challenge=speech.find(r=>/\b(?:what does that|how does that|that.s no excuse|why is it|how is it)\b/i.test(r.text));
   const order=speech.find(r=>r.start>=challenge?.end&&/^(?:just )?(?:clean|wash|fix|throw|tidy|pick|take) (?:it|that|them|this)\b/i.test(r.text));
   if(order&&speech.some(r=>r.start<challenge.start&&/\b(?:I|my|but)\b/i.test(r.text))){
    const finish=/[,\-]$/.test(order.text)?speech[speech.indexOf(order)+1]:order;
    const stop=reacted(finish,/^(?:he.s|she.s|you.re) (?:dirty|filthy|nasty|a mess)\b/i);
    if(stop)emit(order,stop,object[0],(object[1].toLowerCase()==='shoes'?'Those ':'His ')+object[0].toLowerCase()+' gave him away','Een simpele oplossing maakt alle excuses overbodig.','Excuus doorgeprikt',25,'reply');
   }
  }
  const item=a.text.match(/\b(?:idea of|buy|give|get|gift|want) (?:a |an |the )?([a-z]+)[.!]$/i);
  if(item&&item[1].length>=4){
   const noun=item[1].toLowerCase();
   const odd=speech.find(r=>terms(r.text).includes(noun)&&/\b(?:smells?|tastes?|looks?|sounds?|feels?) like (?:a |an )?\w+/i.test(r.text));
   const echo=speech.find(r=>r.start>=odd?.end&&terms(r.text).includes(noun)&&r.start-odd.end<1.6);
   const stop=reacted(echo,/^(?:just like|yeah,? (?:lovely|perfect|great)|imagine)\b/i);
   if(stop)emit(odd,stop,noun,'Who let them pick the '+noun+'?','Het bizarre voorstel wordt herhaald en verder uitgewerkt.','Absurd voorstel',24,'echo');
  }
  // An answer is challenged using the speaker's own definition.
  const definition=a.text.match(/(?:definition of|what makes|what counts as) (?:a |an )?([A-Za-z][\w -]{2,30})[.?!]$/i);
  if(definition){
   const topic=definition[1],subject=topic.split(' ')[0];
   const counter=speech.find(x=>x.start-a.start<20&&/\b(?:so if|what if|then|by that logic|does that mean)\b/i.test(x.text)&&/\b[A-Z][a-z]{2,}\b/.test(x.text.replace(/^\w+/,' '))&&x.text.toLowerCase().includes(subject.toLowerCase()));
   const laugh=near.find(x=>x.laugh&&x.start>counter?.start&&x.start-counter.end<9);
   if(laugh)emit(counter,laugh,subject,'What actually counts as a '+topic+'?',
    'De kijker kan zelf testen of het tegenvoorbeeld klopt.','Tegenvoorbeeld',17,'laugh');
  }
  // A language switch prompts someone to point out a contradiction.
  const language=a.text.match(/\b(?:speak|switch to) (Spanish|English|French|German|Italian|Portuguese|Dutch|Korean|Japanese)\b/i);
  if(language&&a.text.includes('?')){
   const turn=speech.find(x=>x.start-a.start<26&&/\bwhy\b.*\b(?:switch|translate|language|speak)\w*/i.test(x.text));
   const echo=speech.filter(x=>x.start<turn?.start&&/\b([a-z]{3,})[ ,]+\1\b/i.test(x.text));
   if(echo.length&&speech.some(x=>x.start<turn.start&&/^(?:yes|yeah|no)\b/i.test(x.text)))
    emit(turn,turn,language[1],echo.length===2?'They switched to '+language[1]+' for two words':'Switching to '+language[1]+' didn’t help',
     'Twee woorden blijken in beide talen hetzelfde.','Taalverwarring',20,'question');
  }
  // A disputed claim, an absurd defence, then a response. Preserve the rebuttal.
  const issue=a.text.match(human);
  if(issue&&a.text.length<112){
   const dispute=speech.find(x=>x.start-a.start<8&&denial.test(x.text));
   const defense=speech.find(x=>x.start>dispute?.start&&x.start-a.start<45&&/\b(?:in my defense|world record|excuse|prove it|technically|look it up)\b/i.test(x.text));
   const laugh=near.find(x=>x.laugh&&x.start>=defense?.start&&x.start-defense.end<4);
   const rebuttal=speech.find(x=>x.start>laugh?.start&&x.start-laugh.start<12&&denial.test(x.text));
   if(laugh){
    const tag=speech.find(x=>x.start>=rebuttal?.end&&x.start-rebuttal.end<1&&/^(?:so|because|that.s why)\b/i.test(x.text));
    const food=/eating|lunch|food|dinner/.test(issue[0].toLowerCase());
    emit(defense,tag||rebuttal||laugh,issue[0],food?'That quick bite needed an alibi':'His own friends called him out',
     'Twee versies van hetzelfde verhaal. Wie geloof je?','Smoes',rebuttal?22:16,'dispute');
   }
  }
  // Keep a connected back-and-forth only through its last answered challenge.
  const roast=a.text.match(/\b(?:worst|ugliest|cheapest|overpriced|terrible|wasted)\b.{0,30}?\b(car|shoes|phone|outfit|haircut|house|setup|watch)\b/i);
  if(roast){
   const topic=roast[1].toLowerCase();
   const retort=/\b(?:you (?:spent|bought|paid|wasted|drive|wear)|you.ll spend|why (?:do|did|would) you|what about your|at least (?:my|i))\b/i;
   const answer=/\b(?:because|actually|i don.t|i didn.t|it was|i have|that.s why|no,? it|no,? i)\b/i;
   let pivot,last,pending,count=0,previous=a;
   for(const line of near){
    if(line.start-previous.end>2.5||noise.test(line.text)||/\b(?:anyway|moving on|next question)\b/i.test(line.text))break;
    previous=line;
    if(retort.test(line.text)){pivot??=line;pending=line}
    else if(pending&&line.start-pending.end<7&&answer.test(line.text)){
     count++;last=line;pending=null;
    }
   }
   if(count>=2)emit(pivot,last,topic,'They took the '+topic+' roast personally',
    'Elke verdediging lokt een nieuw verwijt uit. Wie heeft gelijk?','Roast',21,'rebuttal');
  }
  // A concrete personal question gets turned back on the person asking it.
  if(issue&&a.text.includes('?')&&a.text.length<100){
   const turn=speech.find(x=>x.start-a.start<14&&/\b(?:says the|at least i|that.s your|you.re the one|your own|so did you|so do you|look who.s talking|what about your)\b/i.test(x.text));
   const response=near.find(x=>x.start>=turn?.end&&x.start-turn.end<3&&(x.laugh||confused.test(x.text)));
   if(response)emit(turn,response,issue[0],'That question came right back at him',
    'Iemand krijgt zijn eigen verwijt terug.','Teruggekaatst',18,'reply');
  }
 }
 return found;
}
function select(source,rows,hits,history,model=()=>0){
 const {quality}=require('./editorial-preferences');
 const used=new Set(history.flatMap(c=>phrases(c.captions||[])));
 const picks=[];
 for(const original of discover(rows,source.media.duration)){
  const extended=require("./comedy-length").followUp(original,rows,hits,source.media.duration);
  const c=extended!==original&&!phrases(extended.captions).some(k=>used.has(k))&&assess(extended,hits,history,source).pass&&!history.some(h=>h.sourceId===source.id&&h.start<extended.end&&h.end>original.end)?extended:original;
  if(history.some(h=>h.sourceId===source.id&&h.start<c.end&&h.end>c.start)||phrases(c.captions).some(k=>used.has(k)))continue;
  const verdict=assess(c,hits,history,source);
  if(!verdict.pass)continue;
  const laughter=hits.some(h=>h.time>=c.peak&&h.time<c.end&&h.score>=.32);
  const similar=history.filter(h=>h.kind===c.kind&&(!c.subject||!h.subject||c.subject===h.subject));
  const preference=Math.max(-4,Math.min(3,similar.reduce((n,h)=>{
   const vote=quality(h);
   return n+(vote==='keep'?2:vote==='reject'?-3:0);
  },0)));
  const adjustment=model(require('./editor').durationOf(c),laughter,c.captions,c.start);
  picks.push({...c,cutaway:require('./cutaways').illustration(c),reviewVersion:4,checks:verdict.checks,score:Math.min(96,60+c.strength+preference+adjustment+(laughter?3:0)),
   sourceComedy:true,preference,dialogueContrast:c.kind!=='Absurd voorstel',learningAdjustment:adjustment,components:{laughter,responseSignal:true},
   categories:['Funny','Reaction'],explanation:'Clipverse 5.0 · '+c.kind+' · '+c.shareReason,
   quoteKey:c.captions.map(x=>x.text).join(' ').toLowerCase()});
 }
 const unique=[];
 for(const p of picks.sort((a,b)=>b.score-a.score)){
  if(!unique.some(q=>q.start<p.end&&q.end>p.start))unique.push(p);
 }
 return unique;
}
module.exports={assess,discover,select};
