'use strict';
// A long recording is also searchable from its ending. Walk back from a
// response to the proposition that it reverses. A keyword alone never
// qualifies. All emitted ranges use the source clock, even across blocks.
const discourse=require('./discourse');
const {automatic,decoderLoop}=require('./episode');
const {validated}=require('../public/cut-order');
const {duplicate}=require('./highlights');
const {separate}=require('./adjacent-stories');
const {privacyRisk,privacyRisks}=require('./privacy-cues');
const {sparseSegment}=require('./short-captions');
const archive=require('./archive');
const clean=s=>String(s||'').toLowerCase().replace(/['’]/g,'').replace(/[^a-z0-9]+/g,' ').trim();
const unsafe=r=>!r||r.blocked||r.privacyReview||r.private||r.locked||r.sensitive||r.manual||r.loopAdjusted||
 r.repetitionDetected||r.translated||r.unresolved||r.language&&!/^en(?:-|$)/i.test(r.language)||r.quality===null||r.quality<.5;
const split=/\b(?:ad break|sponsored by|next (?:round|game|challenge|question)|new (?:topic|game)|moving on|welcome back to|round (?:two|three|four|five|\d+))\b/;
const ended=r=>/[.!?]["'’”]?$/.test(r?.text?.trim()||'')&&!/(?:\.{2,}|…|\b(?:and|because|so|if|then|for|to|a|an|youll see|wait for it|about to|the))[.! ]*$/i.test(r.text);
function ownedWindow(source,range){
 const r=source.radar;
 if(!r)return true;
 return source.platform==='Twitch'&&r.version===archive.version&&archive.idPattern.test(r.vod)&&
  archive.valid(r.scan)&&Number.isFinite(r.origin)&&r.origin>=0&&r.start>=0&&
  r.start===r.scan.start-r.origin&&r.end===r.scan.end-r.origin&&r.mediaEnd>=r.scan.end&&
  Number.isFinite(r.mediaEnd)&&r.mediaEnd<=r.origin+source.media.duration+.001&&
  (r.muted==null||Array.isArray(r.muted)&&r.muted.every(archive.valid))&&
  (!range||range.peak>=r.start&&range.peak<r.end&&range.end<=r.mediaEnd-r.origin+.001&&
   !r.muted?.some(m=>range.start+r.origin<m.end&&range.end+r.origin>m.start));
}
function enabled(source,opts,range){
 const m=source?.media;
 // At either end of a long VOD a 60 s core has only one 150 s handle.
 return !!(opts&&m?.audio&&Number.isFinite(m.duration)&&m.duration>0&&(m.duration>240||source.radar)&&
  Number.isFinite(m.width)&&m.height>0&&m.width/m.height>1.45&&
  !unsafe(source.language==='auto'?{...source,language:null}:source)&&ownedWindow(source,range)&&
  !source.protected&&!source.temporary&&!source.retained&&!source.trashedAt&&
  automatic(opts,source)&&opts.language!=='nl');
}
const types={
 countCorrection:{kind:'count-correction',reason:'De vraag en het eerste antwoord krijgen een andere betekenis zodra de spreker uitlegt wat meetelt. De correctie en reactie sluiten af.'},
 challengeRewind:{kind:'challenge-rewind',reason:'De tijdvraag en het echte antwoord openen de clip. Terug naar de aftelling, de deur en het moment waarop het doordringt.'},
 challengeEnd:{kind:'milestone-reaction',reason:'De viering en de eerste twijfel leiden naar de bevestiging en de duur van de prestatie.'},
 audienceReveal:{kind:'audience-reveal',reason:'De duur van de uitdaging, de kijkersvraag en de bevestigde reactie blijven bij elkaar. Controleer het genoemde aantal.'},
 newGuest:{kind:'surprise-switch',reason:'Het plan verandert. Je hoort de vraag om een andere gast, de terugroepactie en de verraste reactie.'},
 retractedPost:{kind:'retracted-post',reason:'De vermeende verwijdering, de vergissing en de onthulling van de grap blijven samen.'},
 attempt:{kind:'physical-attempt',reason:'Het plan, de uitvoering in beeld en de reactie zijn bewaard. Controleer of de handeling bij de uitspraak hoort.'},
 viewers:{kind:'audience-reflection',reason:'De vraag naar kijkers, de twijfel en het eigen antwoord blijven bij elkaar.'},
 dialogueStory:{kind:'dialogue-story',reason:'De aanleiding en de wending blijven in één gesprek. Controleer of de reactie ook zonder de rest van de video duidelijk is.'},
 callChallenge:{kind:'call-challenge',reason:'De vraag en de gemiste kans geven de aanleiding voor de plaagstoot. De uitdaging, de voorwaarde en het antwoord blijven bij elkaar.'},
 unitPrice:{kind:'unit-price',reason:'De vraag en de prijs per stuk blijven bij elkaar. Na de bevestiging hoor je wat de spreker besluit.'},
 withdrawnPlan:{kind:'withdrawn-plan',reason:'De vraag en de uitleg blijven bij elkaar. Na de correctie komt hetzelfde plan terug en hoor je waarom het van tafel is.'},
 foiledPlan:{kind:'foiled-plan',reason:'Eerst het doel en het plan, dan het gesprek waarin de ander de smoes onderuit haalt. De laatste vraag maakt de reactie af.'},
 chatClaim:{kind:'chat-claim',reason:'Na een gemiste oproep vraagt de streamer om hulp. De reactie op het chatbericht blijft samen met zijn latere twijfel.'},
 targetReturn:{kind:'target-return',reason:'De voorspelling komt terug na een meetbaar tussenresultaat. Controleer het getal en de reactie in beeld.'},
 favorPrice:{kind:'favor-price',reason:'Eerst de voorwaarde, dan de prijs en de reactie op het voorstel.'},
 doubtedGoal:{kind:'doubted-goal',reason:'Het doel en de vraag maken de afwijzing en de vergelijking begrijpelijk.'},
 objectExplanation:{kind:'object-explanation',reason:'De vraag en de wedervraag blijven bij elkaar. De laatste zin legt uit wat er met het voorwerp gebeurde.'},
 quizRun:{kind:'quiz-run',reason:'Je kunt vanaf de eerste vraag meespelen. Een eerder antwoord of dezelfde aanpak komt terug bij een andere vraag, gevolgd door de score.'},
 clockReversal:{kind:'clock-reversal',reason:'Eerst lacht de speler om de klok van zijn tegenstander. Na een eigen fout blijft hij op tijdwinst rekenen tot de laatste zet en de reactie.'},
 clockPrediction:{kind:'clock-reversal',reason:'De speler voorspelt dat zijn tegenstander te weinig tijd heeft. Direct daarna zie je de matdreiging, de laatste zet en de reactie.'},
 'hidden-identity':{kind:'hidden-identity',reason:'De zoeker herkent iemand. Na het tegenargument valt de vermomming weg en hoor je de reactie.'},
 deniedMistake:{kind:'denied-mistake',reason:'De streamer ontkent een gemiste kans, krijgt dezelfde fout terug en geeft het alsnog toe.'},
 missedMate:{kind:'missed-mate',reason:'Na de ontkenning volgt de melding over gemist mat en de reactie van de speler.'},
 lastTry:{kind:'last-try',reason:'Hij belooft twee keer dat dit de laatste poging is. Het doel en de echte afloop blijven in beeld.'},
 advice:{kind:'chat-advice',reason:'Een tip uit de chat veroorzaakt een probleem. De streamer komt op dezelfde tip terug.'},
 admission:{kind:'quiz-admission',reason:'Na een onverwacht antwoord verklapt de streamer waar hij het vandaan heeft.'},
 confidence:{kind:'quiz-reversal',reason:'De makkelijke vraag blijkt na meerdere pogingen toch lastig.'},
 chat:{kind:'chat-response',reason:'Een concrete vraag of opmerking uit de chat krijgt een persoonlijk antwoord.'},
 milestone:{kind:'lost-milestone',reason:'Hoe lang het doel kostte, de laatste poging om het te houden en hoe kort het duurde.'},
 team:{kind:'solo-vs-team',reason:'Dezelfde keuze krijgt twee beoordelingen. Het verschil tussen solo en met vrienden verklaart waarom.'},
 rating:{kind:'reluctant-rating',reason:'Eerst legt de streamer uit waarom hij iets haat. Zijn uiteindelijke beoordeling draait dat om.'},
 changed:{kind:'changed-label',reason:'De chat wijst op een aanpassing. Het oorspronkelijke getal en de reactie verklaren het verschil.'},
 disclosure:{kind:'disclosure',reason:'Een bekentenis verandert de betekenis van het gesprek. De reactie maakt het af.'},
 expectation:{kind:'broken-expectation',reason:'De reactie verwijst terug naar de eerdere belofte. De onthulling blijft ertussen staan.'},
 repeat:{kind:'second-try',reason:'Dezelfde vraag komt terug. Je ziet beide pogingen en de tweede ontknoping.'},
 prediction:{kind:'prediction',reason:'Een waarschuwing wordt tegengesproken. Twee opeenvolgende onthullingen laten de afloop zien.'},
 correction:{kind:'corrected-score',reason:'Na een vraag verandert het antwoord. De bekentenis sluit de scène af.'},
 bluff:{kind:'called-bluff',reason:'Eerst de bewering, dan de twijfel en ten slotte het echte antwoord met de reactie.'}
};
const location=/\b(outside|inside|upstairs|downstairs|left|right|home|backstage|downtown|underground|abroad|away|outdoors|indoors)\b/;
const question=/\b(?:who|what[ds]?|where|how|any chance|can you|could you|do you|did you)\b/;
const another=/\b(?:another|one more|second|new|next)\b(?: \w+){0,3} (?:clue|hint|tip|riddle|piece of advice)\b/;
const offer=/\b(?:give you|heres|i have|want|need|you get|ask for) (?:a |one |your |the )?(?:hint|clue|tip|riddle|piece of advice)\b/;
const fake=/\b(?:just (?:kidding|joking)|gotcha|kidding you|i lied|fooled you|sike|psych|tricked you|made you look|pranked you)\b/;
const refusal=/\b(?:yourself|no chance|you wish|good luck|not telling|no way|good one|nice try|not a chance)\b/;
const reveal=/\blook (?:who|what) (?:we(?:ve)? (?:have|got|found)|it is|i (?:found|got)|is here)\b/;
const reaction=/\b(?:oh my|no way|what the|are you serious|youre kidding|you got me|how did you|i knew it|i told you|wait what|holy|oh god)\b/;
const count=/\b(?:i (?:had|got|scored|made)|it was|we (?:got|had)) (\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b/;

// The local lookaround is a bound on evidence matching, never an output
// duration or number of clips. Long-distance links require a second,
// independent cue (a repeated instruction or the same hiding challenge).
function* proposals(rows,source,reviewed){
 yield* require('./stream-payoffs').milestones(rows);
 yield* require('./stream-payoffs').counts(rows);
 yield* require('./stream-payoffs').surprises(rows);
 yield* require('./action-story').proposals(rows);
 yield* require('./stream-payoffs').retractions(rows);
 for(const [i,r] of rows.entries()){
  if(!/\b(?:how many|who|is (?:anyone|anybody))\b.*\bwatching\b/.test(r.key)||!ended(r))continue;
  const span=rows.slice(i,i+18).filter(q=>q.end-r.start<=52);
  const doubt=span.findIndex(q=>/\b(?:theres no way|doing nothing|no one|nobody|im just sitting)\b/.test(q.key));
  const change=span.findIndex(q=>/\b(?:now that i think|thinking about it|it just hit me|i just realized)\b/.test(q.key));
  if(doubt<=0||change<=doubt||change+2>=span.length)continue;
  const last=span.findIndex((q,k)=>k>change&&/\b(?:want|wants) (?:to |to just )?see me (?:do it|win|make it|succeed)\b/.test(q.key)&&
   ended(q)&&/\b(?:even if|even when|deep down|doubting|hating)\b/.test(span.slice(change,k+1).map(q=>q.key).join(' ')));
  const setup=span.findLastIndex((q,k)=>k<change&&k>=doubt&&ended(q)&&/\b(?:doing nothing|no one|nobody|im just sitting)\b/.test(q.key));
  if(last<=change||setup<doubt||span[change].start-span[setup].end<2||!span.slice(setup+1,change).some(q=>/\bwatching\b/.test(q.key)))continue;
  yield {type:'viewers',name:r.text,beat:i+change,parts:[[i,i+setup,.22,.15],[i+change,i+last,.45,.18]]};
 }
 if(!source.radar){
  const {callbacks,exchanges,reports}=require('./stream-payoffs');
  yield* reports(rows);
  yield* callbacks(rows);
  yield* exchanges(rows);
 }
 yield* require('./quiz-run').proposals(rows);
 yield* require('./clock-reversal').proposals(rows);
 yield* require('./hiding-exchange').proposals(rows,source);
 yield* require('./repeated-attempt').proposals(rows);
 for(const plan of require('./stream-exchanges').proposals(rows)){
  if(plan.type!=='missedMate'||source.radar?.scan)yield plan;
 }
 yield* require('./chat-exchange').proposals(rows);
 yield* require('./stream-contrasts').proposals(rows);
 yield* require('./dialogue-stories').proposals(rows,reviewed);
 const at=i=>rows[i]?.key||'';
 const between=(i,j)=>rows.slice(i,j+1).map(q=>q.key).join(' ');
 const back=(i,seconds,re,stop=-1)=>{
  for(let n=i-1;n>stop&&rows[i].start-rows[n].end<=seconds;n--)if(re.test(at(n)))return n;
  return -1;
 };
 const next=(i,seconds,re)=>{
  for(let n=i+1;n<rows.length&&rows[n].start-rows[i].end<=seconds;n++)if(re.test(at(n)))return n;
  return -1;
 };
 const sentence=i=>{
  while(i>0&&!ended(rows[i-1])&&rows[i].start-rows[i-1].end<1.6)i--;
  return i;
 };
 const game=/\b(?:hide and seek|hiding spots?|hide n seek)\b/.test(clean(source.title||source.name));
 for(let i=0;i<rows.length;i++){
  const key=at(i);
  if(!ended(rows[i]))continue;
  // A character explicitly refers to a different plan after the reveal.
  const place=location.exec(key)?.[1];
  if(place&&/\bi thought (?:you|he|she|we|they)\b/.test(key)){
   const turn=back(i,22,/\b(?:found|caught|got|tricked|fooled|beat|scared|surprised) (?:you|me|him|her|them)\b/);
   if(turn<0)continue;
   const promise=back(turn,55,new RegExp('\\b'+place+'\\b'));
   if(promise<0||!ended(rows[promise])||!/\b(?:going|go|heading|leaving|headed|went|stay|run|coming|meet)\b/.test(between(sentence(promise),promise)))continue;
   let setup=sentence(promise);
   // If the plan only says "them", keep the line identifying who is
   // being talked about, provided it actually names the destination.
   if(/\b(?:them|him|her|it)\b/.test(between(setup,promise))&&setup>0&&
      rows[setup].start-rows[setup-1].end<1&&at(setup-1).split(' ').includes(place)){
    let lead=sentence(setup-1);
    // ASR can punctuate a subject and its verb as two sentences.
    if(lead>0&&/^(?:are|is|were|was) /.test(at(lead))&&rows[lead].start-rows[lead-1].end<1&&
       /\b(?:and|means|both|think)\b/.test(at(lead-1)))lead--;
    if(rows[setup].start-rows[lead].start<8)setup=lead;
   }
   const detail=back(turn,18,/\b(?:it[sd] (?:a|so|quite)|look at|would be a|what a|check this)\b/,promise);
   const reply=back(i,5,/\b(?:what gave|how did|howd|why did|what happened)\b/,turn);
   const parts=[[setup,promise]];
   if(detail>promise&&reply>turn&&rows[detail].start-rows[promise].end>3&&rows[reply].start-rows[turn].end>.5){
    parts.push([detail,turn],[reply,i]);
   }else parts[0][1]=i;
   yield {type:'expectation',parts,beat:turn,name:rows[i].text};
  }
  // The repeated request has to refer to an earlier one. Require a
  // shared instruction stem, different outcomes and a spoken reversal.
  if(fake.test(key)&&!/\bi lied\b/.test(key)){
   const retry=back(i,27,another);
   if(retry<0)continue;
   const first=back(retry,540,offer);
   if(first<0||rows[retry].start-rows[first].end<8)continue;
   const punch=next(first,16,refusal);
   if(punch<0||punch>=retry||!ended(rows[punch]))continue;
   const shared=between(first,punch).split(' '),repeat=' '+between(retry,i)+' ';
   if(!shared.some((_,k)=>k>=3&&repeat.includes(' '+shared.slice(k-3,k+1).join(' ')+' ')))continue;
   let end=i;
   if(/^(?:just kidding|just joking|psych|sike)$/.test(key)){
    if(!ended(rows[i+1])||rows[i+1].start-rows[i].end>.85||at(i+1).split(' ').length<3)continue;
    end++;
   }
   const ask=back(first,14,question);
   const parts=[];
   if(ask>=0&&/\?$/.test(rows[ask].text)&&/^(?:no|yes|yeah)$/.test(at(ask+1))&&ask+2<first)parts.push([ask,ask+1]);
   parts.push([first,punch,.85],[retry,end,.85]);
   yield {type:'repeat',parts,beat:i,title:/\b(?:hint|clue)\b/.test(at(first))?'One hint wasn’t enough':null,name:rows[first].text};
  }
  if(reaction.test(key)){
   const revealLine=back(i,4,/^(?:its|it was|im|i am|i was|it is|that was|my name is|im actually)\b/);
   if(revealLine>=0&&!/\bnot\b/.test(at(revealLine))){
    const denial=back(revealLine,6,/\b(?:im|i am|i was|it was|its|thats|it is) (?:actually |really )?not (?:actually |really )?(?:the |a |an )?\w+/);
    const setup=denial>=0?back(denial,9,/\b(?:(?:something|one thing) i (?:have|need|want|got) to tell you|i have a confession|i need to be honest|i have to admit|can i tell you a secret)\b/):-1;
    if(setup>=0&&/\?/.test(rows.slice(setup+1,denial).map(r=>r.text).join(' '))){
     const tail=/^(?:sorry|im sorry|my bad|told you|i know|oh no)$/.test(at(i+1))&&rows[i+1].start-rows[i].end<2?i+1:i;
     yield {type:'disclosure',parts:[[setup,tail,.4]],beat:revealLine,name:rows[setup].text};
    }
   }
   // A predicted chain of discoveries. Seeing two people in a random
   // order isn't proof. Insist on both the denial and two separate finds.
   const last=game?back(i,9,reveal):-1;
   let earlier=last>0?back(last,19,reveal):-1;
   if(earlier>=0&&at(earlier).replace(/^and /,'')===at(last).replace(/^and /,''))earlier=back(earlier,19,reveal);
   if(earlier>=0&&next(last,9,reaction)===i&&rows[last].start-rows[earlier].end>3&&at(earlier)!==at(last)){
    const evidence=back(earlier,24,/\b(?:behind|underneath|inside|hiding|under|in one of)\b/);
    const prediction=evidence>0?back(evidence,480,/\b(?:checks?|looks? (?:at|in)|finds?|sees?|spots?) one\b.*\b(?:other|another|next|all|second)\b/):-1;
    if(prediction>=0){
     const disagree=next(prediction,4,/\b(?:no|never|wont|isnt|not|nah|doubt)\b/);
     const follow=next(prediction,7,/\b(?:two|second|both)\b.*\b(?:three|third|another|all)\b/);
     if(disagree>prediction&&follow>disagree&&follow<evidence&&reaction.test(between(earlier+1,last-1))&&
        rows[earlier].start-rows[evidence].end<19){
      const start=/^(?:all of us|both of us|everyone|all together)$/.test(at(prediction-1))?prediction-1:prediction;
      const end=/^(?:you think so|really|are you sure)$/.test(at(follow+1))?follow+1:follow;
      const object=at(evidence).match(/\b(?:behind|under|inside) (?:one of )?(?:these |the |those )?([a-z]{3,18}s)\b/)?.[1];
      yield {type:'prediction',parts:[[start,end],[evidence,i]],beat:earlier,
       title:object&&/^(?:curtains|doors|boxes|beds|cars|trees|cabinets|couches|bushes|lockers)$/.test(object)?
        'Hiding '+at(evidence).match(/\b(behind|under|inside)\b/)[1]+' the '+object:null,name:rows[earlier].text};
     }
    }
   }
   const answer=back(i,3,/\b(?:no|actually|okay|well|nah|alright|ok) (?:i|we|you|he|she)\b/);
   if(answer>=0){
    const doubt=back(answer,9,/\b(?:thats cap|thats a lie|youre lying|no way|liar|i dont believe you|youre kidding)\b/);
    const claim=doubt>0?back(doubt,9,/\b(?:first|only|last|best|worst|never|nobody|everyone|everybody)\b.*\b(?:found|caught|saw|met|beat|picked|called|told|asked|helped|saved|talked|bought|won|lost)\b/):-1;
    const ask=claim>0?back(claim,6,/\b(?:did|am|was|have|do|could|can|will|are|how|who|what|where|why)\b/):-1;
    const verb=at(claim).match(/\b(found|caught|saw|met|beat|picked|called|told|asked|helped|saved|talked|bought|won|lost)\b/)?.[1];
    if(ask>=0&&verb&&at(answer).split(' ').includes(verb)&&/\?$/.test(rows[ask].text)&&
       /\b(?:everyone|everybody|nobody|all|no one|first|last|never|only|except)\b/.test(at(answer))){
     const scene=ask>1&&/^(?:who would|who could|how could|can you believe)/.test(at(ask-1))&&
      ended(rows[ask-2])&&rows[ask].start-rows[ask-2].start<6?ask-2:ask;
     yield {type:'bluff',parts:[[scene,i,.2,.4]],beat:answer,name:rows[ask].text};
    }
   }
  }
  if(/\b(?:i lied|im lying|i was lying|i made that up|i cheated)\b/.test(key)){
   const correction=back(i,5,count);
   const claim=correction>0?back(correction,7,count):-1;
   if(claim<0||count.exec(at(correction))[1]===count.exec(at(claim))[1]||
      !/\b(?:no|actually|sorry|wait)\b/.test(at(correction)))continue;
   const ask=back(claim,5,question);
   if(ask<0||!/\?$/.test(rows[ask].text))continue;
   const setup=back(ask,12,/\b(?:who|what|which|how)\b.*\b(?:score|lead|ahead|winning|won|points|kills|goals|wins)\b/);
   if(setup>=0&&/\?/.test(rows.slice(setup,ask).map(r=>r.text).join(' ')))
    yield {type:'correction',parts:[[setup,i]],beat:correction,name:rows[setup].text+' '+(ended(rows[setup])?'':rows[setup+1].text)};
  }
 }
}
function make(rows,plan,duration,insets){
 if(plan.trim){
  const {index,words,end}=plan.trim;
  const text=words.map(w=>w.text).join(' ');
  rows=rows.with(index,{...rows[index],words,end,text,key:clean(text)});
 }
 const segments=[],captions=[];
 const first=plan.context??plan.parts[0][0],last=plan.parts.at(-1)[1];
 if(!rows[first]||!rows[last]||!ended(rows[last])||!rows[first].key)return;
 // Only independently matched callbacks can bridge separate chapters.
 // Validate each included span without scanning hours of omitted dialogue.
 const spans=plan.linked?plan.parts:[[first,last]];
 for(const [from,to] of spans)for(let i=from;i<=to;i++){
  const r=rows[i];
  if(unsafe(r)||split.test(r.key)||i>from&&r.chapterStart||i<to&&r.chapterEnd)return;
 }
 for(const [a,b,tail=.16,lead=.14] of plan.parts){
  let start=Math.max(rows[a].start-lead,rows[a-1]?.end??0,0);
  if(plan.order&&segments.length)start=Math.max(start,segments.at(-1).end);
  const end=Math.min(rows[b].end+tail,rows[b+1]?.start??duration,duration);
  if(a>b||start>rows[a].start||end<rows[b].end||start<0||end<=start||!plan.order&&segments.length&&start<=segments.at(-1).end)return;
  // A dark quiz with bright text can look like an embedded vertical
  // video. This proposal MUST pass the quiz layout check before export.
  if(plan.type!=='quizRun')for(let t=Math.floor(start);t<end;t++)if(insets.has(t))return;
  for(let i=a;i<=b;i++){
   const {key,transcriptOrigin,...r}=rows[i];
   if(!key||!Number.isFinite(r.start)||!Number.isFinite(r.end)||r.end<=r.start||
      i>a&&(r.start<rows[i-1].end-.001||r.start-rows[i-1].end>5)||sparseSegment(r)||
      !Array.isArray(r.words)||!r.words.length||r.words.some(w=>unsafe(w)||!w.text?.trim()||
       !Number.isFinite(w.start)||!Number.isFinite(w.end)||w.start<start-.001||w.end>end+.001||w.end<=w.start))return;
   captions.push(r);
  }
  segments.push({start,end});
 }
 const start=segments[0].start,end=segments.at(-1).end,turn=rows[plan.beat];
 const detail=types[plan.type];
 const elapsed=segments.reduce((n,r)=>n+r.end-r.start,0);
 if(!turn||!detail||!validated(segments,start,end,{vodEditDuration:elapsed})||decoderLoop(captions)||
    !segments.some(r=>r.start<=turn.start&&turn.end<=r.end)||turn.start<=start||elapsed<4)return;
 if(plan.order){
  const playback=plan.order.map(i=>segments[i]);
  if(!validated(playback,start,end,{vodEditDuration:elapsed}))return;
  segments.splice(0,segments.length,...playback);
 }
 const hook=plan.name.trim();
 // Same quality floor and duration preference as other offline proposals.
 // Rate only after the ordered setup + reversal + resolution are present.
 const confidence=captions.reduce((sum,c)=>sum+(Number.isFinite(c.quality)?c.quality:.5),0)/captions.length;
 const score=Math.round(70+10*Math.min(1,confidence)+(segments.length>1?6:0)+
  (reaction.test(rows[last].key)||fake.test(turn.key)?6:0));
 return {start,end,segments,captions,peak:turn.start,score,kind:detail.kind,interest:true,storyArc:true,
  hook,fastTitle:hook,shareReason:detail.reason,turnEvidence:turn.text,replyEvidence:rows[last].text,
  discovery:{...detail,title:plan.title||null},
  viewerEvidence:{story:true,context:plan.order?hook:captions[0].text,curiosity:hook,payoff:turn.text,share:detail.reason},
  components:{responseSignal:true}};
}
function scan(lines,{source,options,insets=new Set(),used=[],provisional=[],trace,blocked=()=>false,reviewed=[]}){
 if(!enabled(source,options)||!Array.isArray(lines)||!lines.length)return [];
 const rows=lines.map(r=>({...r,key:clean(r?.text)})).sort((a,b)=>a.start-b.start);
 const marks=discourse.boundaries(rows),risks=privacyRisks(rows);
 const result=[];
 for(const original of proposals(rows,source,reviewed)){
  // Keep the existing chronological cut if the larger window fails
  // privacy, ownership, interrupt, duplicate or transcript checks.
  for(const plan of original.alternative&&!options.reducedMotion?[original.alternative,original]:[original]){
   const proposal=make(rows,plan,source.media.duration,insets);
   if(!proposal)continue;
   const raw=plan.type==='callChallenge'?require('./call-exchanges').directQuestion(proposal):proposal;
   // The handles are editable context. Only one window owns a given payoff.
   const r=source.radar;
   if(r&&(raw.peak<r.start||raw.peak>=r.end||raw.end>r.mediaEnd-r.origin+.001||
      r.muted?.some(m=>raw.segments.some(s=>s.start+r.origin<m.end&&s.end+r.origin>m.start))))continue;
   const p=trace?trace.propose(raw,'story'):raw;
   const reason=blocked(p)||source.breaks?.some(r=>r.confirmed&&duplicate(r,p))?'interruption':
    privacyRisk(rows,p,risks)||(plan.linked?p.segments.some(part=>discourse.crossing(part,marks)):discourse.crossing(p,marks))?'viewer_context':
    require('./stream-exchanges').missingSetup(p)?'missing_context':
    // A provisional neighbour will be ranked together with this story.
    // A saved edit is always a hard reservation.
    used.some(other=>duplicate(p,other)&&!(trace&&other.selectionId&&!other.id&&separate(p,other)))||
    provisional.some(other=>duplicate(p,other)&&!require('./stream-exchanges').gameExcerpt(p,other)&&
     !(trace&&other.selectionId&&separate(p,other)))?'already_used':
    p.score<options.threshold?'rank_cutoff':null;
   if(reason){trace?.reject(p,reason);continue;}
   if(plan.type==='unitPrice'&&(plan.reviewOnly||p.captions[0].end-p.start>3||
      p.captions.some(r=>!require('./short-captions').timedWords(r)||r.words.some(w=>w.estimated||w.checkText||w.cutSound)))){
    trace?.mark?.(p,'deferred','uncertain_outro','speech');
    continue;
   }
   if(plan.order)p.replyEvidence=p.turnEvidence;
   result.push(p);
   break;
  }
 }
 return result;
}
module.exports={enabled,scan,ownedWindow};
