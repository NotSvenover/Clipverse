'use strict';
// A cut needs two pieces of audible evidence. Never fabricate a quote,
// a speaker identity or a reaction. All boundaries stay on the source clock.
const {validated}=require('../public/cut-order');
const {options}=require('./layers');
const norm=r=>String(r.text||'').toLowerCase().replace(/[’']/g,'').replace(/[^a-z0-9]+/g,' ').trim();
const complete=r=>/[.?!]["’”']?$/.test(r.text.trim());
const inside=(r,a,b)=>!!r&&typeof r.text==='string'&&r.start>=a&&r.end<=b&&r.end>r.start&&!!norm(r);
const has=(rows,re)=>rows.find(r=>re.test(norm(r)));
const speech=rows=>rows.map(norm).join(' ');
const timed=r=>Array.isArray(r.words)&&r.words.length&&r.words.every(w=>w&&w.start>=r.start-.06&&w.end<=r.end+.06&&w.end>w.start);
const protectedCue=r=>!r||r.manual||r.private||r.locked||r.blocked||r.sensitive||r.privacyReview;
const clean=rows=>rows.every(r=>!protectedCue(r)&&!r.repetitionDetected&&!r.loopAdjusted&&
 (r.words==null||Array.isArray(r.words)&&!r.words.some(protectedCue)));
// Match a specific stake to a later resolution, in either direction. A
// long pause alone, a laugh or a shared generic word must never suffice.
const arcs=[
 {name:'bet',setup:/\b(i bet|i guarantee|theres no way|will never|i promise)\b/,
  payoff:/\b(i was wrong|i take it back|i stand corrected|i lost the bet)\b/,
  reason:'Vergelijk de voorspelling met de latere correctie in dezelfde opname.'},
 {name:'challenge',setup:/\b(if you (win|beat|make|can)|i dare you|you cant beat)\b/,
  payoff:/\b(you (actually |really )?(did it|beat me|won)|i owe you|pay up)\b/,
  reason:'Zet de uitdaging en de reactie op de uitslag naast elkaar.'},
 {name:'missing',setup:/\b(i (lost|cannot find|cant find|misplaced)|where did i put)\b/,
  payoff:/\b(i found (my|the|it)|there it is|i got it back)\b/,
  reason:'Koppel het zoeken aan de vondst van hetzelfde voorwerp.'},
 {name:'reveal',setup:/\b(can you guess|what do you think|how much (was|did|is))\b/,
  payoff:/\b(the answer (was|is)|it actually cost|i paid|it turns out)\b/,
  reason:'Zet de oorspronkelijke vraag naast de uiteindelijke onthulling.'},
 {name:'belofte',setup:/\b(ik wed|ik beloof|dat lukt je nooit|ik garandeer)\b/,
  payoff:/\b(ik zat fout|ik had ongelijk|ik neem het terug|ik heb de weddenschap verloren)\b/,
  reason:'Vergelijk de voorspelling met de latere correctie.'}
];
const common=new Set(('people theres should guarantee promise something really anyone everyone because always happen believe before about after think actually cannot would never right gonna wanna wrong again later first other stuff thing things still could going myself someone found there doing money these those answer video stream remember always already already somebody challenge guess please didnt going getting where watching weet iedereen mensen nooit terug eigenlijk altijd gewoon wedstrijd weddenschap garandeer beloof').split(' '));
function callback(rows,before,after,usable){
 const words=rows=>new Set(speech(rows).split(' ').filter(w=>w.length>=5&&!common.has(w)));
 const options=[];
 const topic=words(rows);
 function anchored(r){
  const anchors=[...words([r])].filter(w=>topic.has(w));
  return anchors.length>=2||anchors.some(w=>w.length>=7);
 }
 for(const arc of arcs){
  const correction=has(rows,arc.payoff),prediction=has(rows,arc.setup);
  if(correction&&prediction)continue;
  if(correction&&complete(correction)&&correction.start-rows[0].start>=3){
   for(const r of before)if(arc.setup.test(norm(r))&&anchored(r)&&r.end-r.start>=1.2&&usable([r]))
    options.push({arc,prefix:[r],suffix:[],turn:correction});
  }else if(prediction&&complete(prediction)){
   for(const r of after)if(arc.payoff.test(norm(r))&&anchored(r)&&r.end-r.start>=2&&usable([r]))
    options.push({arc,prefix:[],suffix:[r],turn:r});
  }
 }
 return options.length===1?options[0]:null;
}
// ASR may put a whole question in one row or split it across several.
// Require a complete, adjacent affirmative. Do not select only the "yes"
// in "yes, but..." or silently skip blocked or overlapping speech.
function soundContext(c,before,rows,test,usable,blocked){
 const reliable=r=>!r.manual&&!r.uncertain&&!r.music&&!r.laugh&&!r.blocked&&r.timing!=='estimated'&&
  require('./short-captions').timedWords(r)?.every(w=>!w.estimated&&!w.checkText&&!w.uncertain&&!w.cutSound);
 const nearby=before.filter(r=>c.start-r.start<=18);
 const requests=[];
 for(let i=0;i<nearby.length;i++){
  if(i&&nearby[i].start-nearby[i-1].end<.25&&!complete(nearby[i-1]))continue;
  const ask=[];
  for(const row of nearby.slice(i,i+5)){
   ask.push(row);
   if(complete(row))break;
  }
  if(/\?$/.test(ask.at(-1).text.trim())&&
   /^(?:wait )?(?:(?:can|could|may) i (?:step|go|come|get) (?:in|inside)(?: the room)?(?: by any chance)?|mag ik (?:even )?naar binnen)$/.test(speech(ask)))
   requests.push({i,ask});
 }
 let extra=[];
 if(requests.length===1){
  const {i,ask}=requests[0],reply=[];
  for(const row of nearby.slice(i+ask.length,i+ask.length+3)){
   reply.push(row);
   if(complete(row))break;
  }
  const offer=[...ask,...reply],first=offer[0],last=offer.at(-1);
  if(/^(?:(?:yes|yeah|sure)(?: (?:go ahead|come in|of course|(?:i mean )?its my room))?|of course|go ahead|ja|tuurlijk|ga je gang)$/.test(speech(reply))&&
     offer.every(reliable)&&usable(offer)&&offer.every((r,j)=>!j||r.start>=offer[j-1].end&&r.start-offer[j-1].end<=.85)&&
     !before.some(r=>!offer.includes(r)&&r.start<last.end&&r.end>first.start)&&
     !blocked({start:first.start,end:c.end})&&(c.vodEditDuration||c.end-c.start+last.end-first.start<=90))
   extra=offer;
 }
 // Only drop a new topic after a clear verbal resolution and a pause.
 // Leave the laugh, any natural continuation and uncertain endings intact.
 let end=c.end;
 const closed=rows.find((r,i)=>{
  if(r.start<test.turn.end||r.end-test.turn.start>=5||!complete(r)||!reliable(r))return false;
  const ending=[r];
  for(let j=i-1;j>=0&&j>=i-2;j--){
   const prev=rows[j];
   if(complete(prev)||prev.start<test.turn.end||!reliable(prev)||ending[0].start-prev.end>.4)break;
   ending.unshift(prev);
  }
  return /^(?:that explains (?:it|a ton|a lot|everything)|now it makes sense|dat verklaart (?:het|alles|veel))$/.test(speech(ending));
 });
 if(closed&&closed.end-c.start>=8){
  const tail=rows.slice(rows.indexOf(closed)+1);
  const next=tail[0];
  if(next&&tail.length<=3&&next.start-closed.end>=.65&&c.end-next.start<8&&tail.every(reliable)&&
     /\?/.test(next.text)&&/^(?:(?:anyway|moving on|trouwens|ander onderwerp) |how .*\b(?:sane|insane|sleep|eat|shower)\b|hoe .*\b(?:slapen|eten|douchen)\b)/.test(norm(next))&&
     !/\b(sound|soundproof|hear|heard|roof|ceiling|room|door|test|voice|loud|quiet|geluid|horen|dak|kamer|deur|stem)\b/.test(speech(tail))&&
     !c.captions.some(r=>r.start<closed.end+.36&&r.end>closed.end))
   end=closed.end+.36;
 }
 return {extra,end};
}
function build(c,lines,{duration,blocked=()=>false}={}){
 if(!c||c.keepOriginalEdit||!Array.isArray(c.captions)||![c.start,c.end,duration].every(Number.isFinite)||duration<c.end||c.start<0||
  c.end<=c.start||!c.vodEditDuration&&c.end-c.start>90||c.speed&&c.speed!==1||c.segments?.length||c.frameLayers||
  c.sensitive||c.private||c.privacyReview||c.unresolved||c.uncertainSpeech||c.cutaway||
  c.locked||c.manual||c.protected||c.titleManualPosition||c.storyEdit||c.titleMode==='on'||c.titleMode==='off'||c.editorial||
  c.layers?.length||Object.values(c.locks||{}).some(Boolean)||c.liveWindow||c.monitorId||
  c.outputRatio&&c.outputRatio!=='9:16'||!['viral','blur','camera'].includes(c.layout)||
  !clean(c.captions)||c.captions.some(r=>typeof r.text!=='string'))return null;
 if(!c.hostCamera&&c.layout!=='camera'){
  const continuous=c.captions.filter(r=>inside(r,c.start-1e-6,c.end+1e-6)).sort((a,b)=>a.start-b.start);
  const exchange=require('./story-exchange').plan(c,continuous,lines,{duration,blocked});
  if(exchange)return finish(c,exchange.changes,exchange.plan);
 }
 if(c.end-c.start<8)return null;
 const rows=c.captions.filter(r=>inside(r,c.start,c.end)).sort((a,b)=>a.start-b.start);
 if(rows.length<3)return null;
 const text=speech(rows);
 const before=[],after=[];
 for(const r of Array.isArray(lines)?lines:[]){
  if(inside(r,Math.max(0,c.start-150),c.start))before.push(r);
  if(inside(r,c.end,Math.min(duration,c.end+150)))after.push(r);
 }
 for(const list of [before,after])list.sort((a,b)=>a.start-b.start);
 // Only import fully timed context. Never cross an unresolved interruption.
 function usable(list){
  if(!list.length||!clean(list)||!list.every(timed)||!complete(list.at(-1)))return false;
  const span={start:list[0].start,end:list.at(-1).end};
  return span.end-span.start<=9&&!blocked(span)&&!list.some((r,i)=>i&&r.start-list[i-1].end>1.5);
 }
 // A recorded call can already contain the complete answer yet bury it
 // under a long debate. Preserve the subject, dial, question and *entire*
 // reply, including denials. Cross-check the original word clock when
 // a corrected caption separates a false start from its final answer.
 if(c.narrative?.episode==='call-answer'){
  const spoken=Array.isArray(lines)?lines.filter(r=>r&&r.end>c.start&&r.start<c.end):[];
  const cut=require('./call-edit').plan(c,rows,after,{timed,complete,usable,blocked,spoken});
  if(cut)return finish(c,cut.changes,cut.plan);
 }
 if(c.hostCamera||c.layout==='camera')return setupOnly(c,rows,before,usable,blocked);
 const test=require('./answer-framing').soundTest(c);
 if(test&&!blocked(c)){
  const {extra,end}=soundContext(c,before,rows,test,usable,blocked);
  const lead=extra.length?extra.at(-1).end-extra[0].start:0;
  const segments=[...(lead?[{start:extra[0].start,end:extra.at(-1).end}]:[]),{start:c.start,end}];
  const start=segments[0].start;
  if(!validated(segments,start,end,c))return null;
  const reason='Laat de kijker eerst de geluidstest begrijpen. De verklaring komt pas na de reactie.';
  const edit=finish(c,{start,end,segments,captions:[...extra,...c.captions.filter(r=>end===c.end||r.start<end)]},
   {chapter:'sound-test',reason,extra:!!lead,cuts:lead&&segments[0].end<c.start-.001?1:0,
    turnAt:lead+test.turn.start-c.start,turnDuration:test.turn.end-test.turn.start});
  const {hook,hookAccent}=test;
  return {...edit,hook,hookAccent,hookEnabled:true,...require('../public/title-controls').cleanStyle,titleTint:'claugh',
   titleStart:0,titleEnd:Math.min(3.2,Math.max(1.8,lead+.5),edit.storyEdit.turnAt),titleY:330,
   titleDecision:{enabled:true,skip:false,code:'sound-test',reason,hook,hookAccent}};
 }
 const first=re=>has(rows,re);
 const last=re=>has(rows.slice().reverse(),re);
 const parts=[{start:c.start,end:c.end}];
 let prefix=[],suffix=[],reason,chapter,turn;
 // Remove only complete turns between two timed utterances. Protect the
 // selected peak and avoid cutting through overlapping speech or a word.
 function skip(left,right){
  if(!left||!right||!timed(left)||!timed(right)||!complete(left)||right.start-left.end<1.4||
     left.end-left.words.at(-1).end<.09||
     left.end-c.start<1.5||c.end-right.start<2||c.peak>left.end&&c.peak<right.start)return;
  if(c.captions.some(r=>[left.end,right.start].some(t=>r.start<t-.001&&r.end>t+.001||
    r.words?.some(w=>w.start<t-.001&&w.end>t+.001))))return;
  parts[0].end=left.end;
  parts.push({start:right.start,end:c.end});
 }
 // Cuts follow audible turns. A question, a colour or a named prop
 // alone says nothing about the order of the setup and its resolution.
 const confusion=first(/^(?:a|an|wait) what$/)||last(/^what$/);
 const explanation=first(/\b(?:i thought (?:it|that|they) would|im (?:only )?a |i wear a )/);
 const alternative=first(/\b(?:hang (?:it|that|them) up|put (?:it|that) on (?:the|my) wall|frame (?:it|that)|use (?:it|that) instead)\b/);
 const ownership=rows.find(r=>complete(r)&&/\b(?:i|we) (?:already )?(?:bought|got|own|have|ordered) (?:them |those |the )?(?:both|all|two)\b/.test(norm(r)));
 const disappointed=last(/\b(?:ruin\w*|spoiled|wasted|return it|take it back|already have)\b/);
 const lookup=last(/\b(?:what|which|who) (?:character|person|player|artist|is this|is that|made|designed)\b/);
 const unknown=last(/\b(?:no idea|dont know|not sure|cant remember)\b/);
 const history=first(/\b(?:when we|last time|first time|first (?:trip|video|visit)|remember when)\b/);
 if(confusion&&explanation&&alternative&&confusion.end<=explanation.start&&explanation.end<=alternative.start&&
    /\b(?:size|fit|wear|fits|too (?:big|small|large))\b/.test(text)){
  chapter='repurpose';turn=alternative;
  if(explanation.start-confusion.end<=4)skip(confusion,explanation);
  reason='Bewaar de verwarring en de uitleg over het andere gebruik.';
 }else if(ownership&&disappointed&&ownership.end<=disappointed.start){
  chapter='duplicate';turn=ownership;
  const clue=before.at(-1),prev=before.at(-2);
  if(clue&&prev&&c.start-clue.end<.4&&complete(clue)&&timed(prev)&&
     /^(?:but )?not in (?:this|that|the same) (?:color|colour|size|version|style)$/.test(norm(clue))){
   // A previous speaker may be in the same transcript row. Require
   // a real pause before accepting just the intact new clause.
   const idx=prev.words.findIndex((w,i)=>/^(i|you|we)$/i.test(w.text)&&
    (!i||w.start-prev.words[i-1].end>.25)&&/^(i|you|we) (?:do |already )?(?:have|own|got) (?:a |one |these|that|this|the )/.test(norm({text:prev.words.slice(i).map(x=>x.text).join(' ')})));
   if(idx>=0){
    const words=prev.words.slice(idx);
    prefix=[{...prev,start:Math.max(prev.start,words[0].start-.1),text:words.map(w=>w.text).join(' '),words},clue];
   }
  }
  const retry=rows.find(r=>r.start>turn.end&&/^(?:wait |but |hold on )?(?:there was|wasnt there|what about|you didnt get|you dont have)\b/.test(norm(r)));
  const response=rows.findLast(r=>r.start>=turn.end&&r.end<=retry?.start&&/^(?:you \w+|no way|are you serious|oh no|come on)!$/i.test(r.text.trim()));
  if(response&&retry&&retry.start-response.end<9&&rows.some(r=>r.start>=retry.end&&/\b(?:both|all|already)\b/.test(norm(r))))skip(response,retry);
  reason='Bewaar de aanname, het antwoord en de laatste poging om het cadeau te redden.';
 }else if(history&&lookup&&unknown&&history.end<=lookup.start&&lookup.end<=unknown.start&&
          /\b(?:wanted|gonna|going to|wanted to|about to) (?:buy|get|order|pick up)\b/.test(text)){
  chapter='memory';turn=unknown;
  const clue=before.findLast(r=>/\b(?:always|try to) (?:look at|watch|remember|notice|pay attention to) what\b/.test(norm(r)));
  if(clue&&c.start-clue.start<10){
   const nearby=before.slice(before.indexOf(clue));
   const stop=nearby.findIndex(complete);
   if(stop>=0&&/\b(?:like|want|love|need)\b/.test(speech(nearby.slice(0,stop+1))))prefix=nearby.slice(0,stop+1);
  }
  // Skip repeated guessing only if the question repeats after a
  // concrete packaging cue and the actual reaction remains intact.
  const packageCue=first(/\b(?:box|bag|package|wrapping|envelope)\b$/);
  const guesses=rows.filter(r=>r.start>=packageCue?.end&&r.end<=history.start&&/\bwhat (?:is|was) (?:this|that|it)\b/.test(norm(r)));
  const reaction=rows[rows.indexOf(guesses.at(-1))+1];
  if(guesses.length>=2&&reaction&&/^(?:oh my (?:god|gosh)|no way|wow|holy)\b/.test(norm(reaction))&&
     reaction.start-packageCue.end<13)skip(packageCue,reaction);
  reason='Laat de keuze van het cadeau en de echte reactie het verhaal vertellen.';
 }else{
  const match=callback(rows,before,after,usable);
  if(!match)return setupOnly(c,rows,before,usable,blocked);
  ({prefix,suffix,turn}=match);
  chapter='callback';reason=match.arc.reason;
 }
 if(!usable(prefix))prefix=[];
 if(!usable(suffix))suffix=[];
 if(chapter==='callback'&&!prefix.length&&!suffix.length)return null;
 if(prefix.length)parts.unshift({start:prefix[0].start,end:prefix.at(-1).end});
 if(suffix.length)parts.push({start:suffix[0].start,end:suffix.at(-1).end});
 const start=parts[0].start,end=parts.at(-1).end;
 const length=parts.reduce((s,p)=>s+p.end-p.start,0);
 if(!turn||!validated(parts,start,end,c)||!c.vodEditDuration&&length>90||blocked({start,end}))return null;
 let change=0;
 for(const p of parts)change+=Math.max(0,Math.min(turn.start,p.end)-p.start);
 if(change<3.6||length-change<1.65)return null;
 const more=prefix.length+suffix.length;
 const cuts=parts.filter((p,i)=>i&&Math.abs(p.start-parts[i-1].end)>.001).length;
 // The opening already includes the setup. The payoff belongs to the footage.
 return finish(c,{start,end,segments:parts,captions:[...prefix,...c.captions,...suffix]},
  {chapter,reason,extra:!!more,cuts,turnAt:change,turnDuration:Math.min(length-change,turn.end-turn.start)});
}
function finish(c,changes,plan,layer){
 const layers=options({layers:layer?[layer]:[]}).layers;
 return {...c,...changes,hookEnabled:false,hook:'',hookAccent:'',layers,
  titleDecision:{enabled:false,skip:true,code:layer?'setup-layer':'dialogue',reason:plan.reason,hook:'',hookAccent:''},
  storyEdit:{version:2,...plan}};
}
// An optional premise must come from a unique timed source sentence.
// Match a subject that reappears after the opening, never the result.
// No guessing from file names, metadata or the final answer.
function setupOnly(c,rows,before,usable,blocked){
 if(c.hookEnabled||c.narrative?.warnings?.length||c.titleDecision?.code==='duplicate'||blocked({start:c.start,end:c.end}))return null;
 const split=c.layout==='camera'||c.hostCamera;
 const intro=speech(rows.filter(r=>r.start<c.start+3));
 if(!intro)return null;
 const filler=new Set('ok okay wait ready what here we go lets watch look go next again one two three yeah wow oh my god bro now this that is it a the more no way round first second third'.split(' '));
 if(intro.split(' ').some(w=>!filler.has(w)&&!/^\d+$/.test(w)))return null;
 const candidates=[];
 for(const r of before){
  const text=r.text.trim().replace(/\.$/,'');
  if(text.length>32||text.length<6||!usable([r])||r.uncertain||r.words.some(w=>w.uncertain||w.checkText)||
     !/^[a-z0-9][a-z0-9 ’'-]+$/i.test(text)||blocked({start:r.start,end:c.end}))continue;
  const topic=norm(r);
  const rounds=/^(?:every round|each round|first to|best of|one point for)\b/.test(topic);
  const reaction=/^(?:reacting to|watching|listening to)\b/.test(topic);
  if(!rounds&&!reaction&&!/^(?:our first|their first|my first|his first|her first|we have to|you have to|we need to|the rule is)\b/.test(topic))continue;
  if(/\b(?:won|lost|winner|loser|did it|already|answer|surprise|revealed|finally|actually|secret|fail(?:s|ed|ure)?|wins?|got it|spoiler|ruined|wrong)\b/.test(topic))continue;
  const subjects=topic.split(' ').filter(w=>w.length>=4&&!filler.has(w)&&!common.has(w)&&
   !/^(?:their|have|need|rule|every|each|best|reacting|watching|listening|point|last|from|with|only|time)$/.test(w));
  if(!subjects.length||speech(rows).includes(topic))continue;
  const related=rows.filter(q=>norm(q).split(' ').some(w=>subjects.includes(w)));
  const anchor=related[0];
  if(!anchor||anchor.start<c.start+3||anchor.start>c.start+15)continue;
  const markers=rows.filter(q=>/\b(?:round|attempt|turn) (?:\d+|one|two|three|four|five)\b/.test(norm(q)));
  const recurring=rounds&&new Set(markers.map(q=>norm(q).match(/\b(?:round|attempt|turn) (\w+)\b/)[1])).size>=3&&
   markers.every((q,i)=>related.some(line=>line.start>=q.start&&line.start<(markers[i+1]?.start??c.end)));
  const reveal=rows.find(q=>/\b(?:i won|you won|i lost|you lost|there it is|no way|the answer|turns out|did it|oh my god)\b/.test(norm(q)));
  const ceiling=Math.min(c.end,Number.isFinite(c.peak)&&c.peak>=c.start?c.peak:Infinity,reveal?.start??Infinity);
  const limit=recurring?c.end:Math.min(ceiling-.2,anchor.start,c.start+(reaction?12:5));
  const duration=Math.floor((limit-c.start)*100)/100;
  if(duration<Math.max(1.6,text.length/13+.45))continue;
  const editorial_reason=recurring?'recurring_rule':reaction?'reaction_subject':'missing_source_context';
  const layer={id:'story-setup',kind:'text',at:0,duration,text,headline:true,claughAccent:true,editorial_reason,
   ...(!split?{alignImageEdge:true}:{}),
   motion:c.reducedMotion?'none':'smooth',x:.5,y:split?.26:.298,size:.68,keepClear:true,tint:'FE7C6A'};
  const plan={chapter:'setup',reason:recurring?'Eén spelregel voor de terugkerende rondes.':'De eerdere uitleg verdwijnt zodra het onderwerp duidelijk is.',
   extra:false,cuts:0,editorial_reason};
  candidates.push({layer,plan});
 }
 if(candidates.length!==1)return null;
 const {plan,layer}=candidates[0];
 const edit=finish(c,{},plan,layer);
 const {captionsFor,contextBox}=require('./short-captions');
 if(contextBox(layer,edit).size<48||captionsFor(edit).warnings.some(w=>/overlap|bedekt|bots|buiten/i.test(w)))return null;
 return edit;
}
// Support a single-click copy without copying a publication, approval,
// old output receipt, analysis ownership or private review transcript.
function copyOf(edit,original,id){
 const setup=edit.storyEdit?.chapter==='sequence'&&edit.layers?.find(l=>l.headline)?.text;
 const copy={...edit,id,created:new Date().toISOString(),title:(setup||original.title||'Clip').slice(0,100)+' · Verhaal',
  revision:1,review:'pending',favorite:false,recutOf:original.id,parentRevision:original.revision};
 for(const key of ['export','preview','analysisJobId','analysisStages','analysisPending','autoGenerated',
  'exportMissing','protected','publishedAt','downloadedAt','editorialFeedback','platformEdit','directDraft'])delete copy[key];
 return copy;
}
module.exports={build,copyOf};
