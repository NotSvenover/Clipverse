'use strict';
// A cut needs two pieces of audible evidence. Never fabricate a quote,
// a speaker identity or a reaction. All boundaries stay on the source clock.
const {validated}=require('../public/cut-order');
const {options}=require('./layers');
const norm=r=>String(r.text||'').toLowerCase().replace(/[’']/g,'').replace(/[^a-z0-9]+/g,' ').trim();
const complete=r=>/[.?!]["’”']?$/.test(r.text.trim());
const inside=(r,a,b)=>!!r&&r.start>=a&&r.end<=b&&r.end>r.start&&!!norm(r);
const has=(rows,re)=>rows.find(r=>re.test(norm(r)));
const speech=rows=>rows.map(norm).join(' ');
const timed=r=>r.words?.length&&r.words.every(w=>w.start>=r.start-.06&&w.end<=r.end+.06&&w.end>w.start);
const clean=rows=>rows.every(r=>!r.repetitionDetected&&!r.loopAdjusted&&!r.sensitive&&!r.privacyReview);
// Match a specific stake to a later resolution, in either direction. A
// long pause alone, a laugh or a shared generic word must never suffice.
const arcs=[
 {name:'bet',setup:/\b(i bet|i guarantee|theres no way|will never|i promise)\b/,
  payoff:/\b(i was wrong|i take it back|i stand corrected|i lost the bet)\b/,
  claim:'The prediction',answer:'The change of heart',reason:'Vergelijk de voorspelling met de latere correctie in dezelfde opname.'},
 {name:'challenge',setup:/\b(if you (win|beat|make|can)|i dare you|you cant beat)\b/,
  payoff:/\b(you (actually |really )?(did it|beat me|won)|i owe you|pay up)\b/,
  claim:'The challenge',answer:'Time to settle up',reason:'Zet de uitdaging en de reactie op de uitslag naast elkaar.'},
 {name:'missing',setup:/\b(i (lost|cannot find|cant find|misplaced)|where did i put)\b/,
  payoff:/\b(i found (my|the|it)|there it is|i got it back)\b/,
  claim:'What went missing',answer:'Where it turned up',reason:'Koppel het zoeken aan de vondst van hetzelfde voorwerp.'},
 {name:'reveal',setup:/\b(can you guess|what do you think|how much (was|did|is))\b/,
  payoff:/\b(the answer (was|is)|it actually cost|i paid|it turns out)\b/,
  claim:'The question',answer:'The answer',reason:'Zet de oorspronkelijke vraag naast de uiteindelijke onthulling.'},
 {name:'belofte',setup:/\b(ik wed|ik beloof|dat lukt je nooit|ik garandeer)\b/,
  payoff:/\b(ik zat fout|ik had ongelijk|ik neem het terug|ik heb de weddenschap verloren)\b/,
  claim:'De voorspelling',answer:'De ommekeer',reason:'Vergelijk de voorspelling met de latere correctie.'}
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
function build(c,lines,{duration,blocked=()=>false}={}){
 if(!c||!Array.isArray(c.captions)||!Number.isFinite(duration)||duration<c.end||c.start<0||
  c.end-c.start<8||c.end-c.start>90||c.speed&&c.speed!==1||c.segments?.length||c.frameLayers||
  c.sensitive||c.privacyReview||c.unresolved||c.uncertainSpeech||c.cutaway||c.hostCamera||
  c.locked||c.manual||c.protected||c.titleManualPosition||c.titleMode==='off'||c.editorial||
  c.layers?.length||Object.values(c.locks||{}).some(Boolean)||c.liveWindow||c.monitorId||
  c.outputRatio&&c.outputRatio!=='9:16'||!['viral','blur'].includes(c.layout))return null;
 const rows=c.captions.filter(r=>inside(r,c.start,c.end)).sort((a,b)=>a.start-b.start);
 if(rows.length<3||!clean(rows))return null;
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
 const first=re=>has(rows,re);
 const last=re=>has(rows.slice().reverse(),re);
 const parts=[{start:c.start,end:c.end}];
 let prefix=[],suffix=[],reason,chapter,claim,answer,turn,opening;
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
 if(/\b(jersey|shirt)\b/.test(text)&&/\b(4xl|quadruple xl)\b/.test(text)&&
    /\bim a large\b/.test(text)&&/\bhang it up\b/.test(text)){
  chapter='fit';opening='Who needs a '+(/\bjersey\b/.test(text)?'jersey':'shirt')+' this big?';
  claim='He wears a large';answer='The wall wears a 4XL';
  turn=first(/\bhang it up\b/);
  skip(first(/\ba what\b/),first(/\b(i thought it would fit|im a large)\b/));
  // Keep the clean final response. A generic acknowledgement can be
  // the first syllable of the next conversation on a mixed stream.
  reason='Dezelfde maat krijgt een andere betekenis zodra duidelijk wordt waar het shirt komt te hangen.';
 }else if(/\bgreen ones?\b/.test(text)&&/\bbought both\b/.test(text)&&/\bchristmas is ruin/.test(text)){
  chapter='duplicate';opening='Which color is he missing?';
  claim='He picked the right color';answer='So did the guy getting the gift';
  turn=first(/\bi bought both\b/);
  const clue=has(before.slice(-4),/\bnot in this color\b/);
  if(clue&&c.start-clue.end<.4&&complete(clue)){
   const prev=before[before.indexOf(clue)-1];
   if(prev&&/have a pair of these$/.test(norm(prev))&&timed(prev)){
    // A turn boundary may be inside one ASR line. Leave the unrelated
    // preceding voice out when a pause separates it from the statement.
    const idx=prev.words.findIndex((w,i)=>/^(i|you)$/i.test(w.text)&&
     (!i||w.start-prev.words[i-1].end>.25)&&/^((i|you) )?(do )?have a pair/.test(norm({text:prev.words.slice(i).map(x=>x.text).join(' ')})));
    if(idx>=0){
     const words=prev.words.slice(idx);
     prefix=[{...prev,start:Math.max(prev.start,words[0].start-.1),text:words.map(w=>w.text).join(' '),words},clue];
    }
   }
  }
  skip(first(/\byou idiot\b/),first(/\bthere was a size\b/));
  reason='Zet de aanname over de kleur tegenover wat de ontvanger al gekocht had.';
 }else if(/\bfirst video\b/.test(text)&&/\b(i was gonna|i wanted to) buy this\b/.test(text)&&
           /\bwhat character\b/.test(text)&&/\b(no idea|dont know)\b/.test(text)){
  chapter='memory';opening='A little detail from their first video';
  claim='He nearly bought it himself';answer='Loved it. No idea who it is.';
  turn=first(/\b(no idea|dont know)\b/);
  const clue=before.findLast(r=>/always look at what people/.test(norm(r)));
  if(clue&&c.start-clue.start<10){
   const nearby=before.slice(before.indexOf(clue));
   const last=nearby.findIndex(r=>/hopefully you like/.test(norm(r)));
   if(last>0)prefix=nearby.slice(0,last);
  }
  const reveal=last(/\bwhat is that\b/);
  const reaction=rows[rows.indexOf(reveal)+1];
  if(reveal&&reaction&&/oh my god/.test(norm(reaction)))skip(first(/\bwhite box\b/),reaction);
  reason='Verbind de uitleg over het kiezen met de eerdere winkeltrip en de vraag naar het personage.';
 }else if(/\blost\b/.test(text)&&/\bglasses\b/.test(text)&&/\bonly (clear )?pair\b/.test(text)){
  chapter='replacement';opening='What makes a replacement personal?';
  claim='He remembered the loss';answer='It was the only clear pair';
  turn=last(/\bonly clear pair\b/);
  if(!turn)return null;
  reason='Het verschil tussen zomaar een nieuwe bril en een vervanging blijkt pas bij het laatste antwoord.';
 }else if(/\bi know all colognes\b/.test(text)&&/\balready got (like )?three\b/.test(text)){
  chapter='collector';opening='The problem with buying for a collector';
  claim='He knows every scent';answer='Try finding one he hasn’t bought';
  turn=first(/\balready got (like )?three\b/);
  reason='Laat de kennis van een verzamelaar botsen met het risico op een dubbel cadeau.';
 }else if(/\bwants this for himself\b/.test(text)&&/\bi did say i wanted\b/.test(text)){
  chapter='theory';opening='Who was this gift really for?';
  claim='The theory: a gift for himself';answer='One store visit clears it up';
  turn=first(/\bi did say i wanted\b/);
  if(!/in the store/.test(text))return null;
  reason='Zet de verdenking naast de herinnering van de ontvanger in de winkel.';
 }else{
  const match=callback(rows,before,after,usable);
  if(!match)return null;
  ({prefix,suffix,turn}=match);
  const {arc}=match;
  chapter='callback';
  const dutch=arc.name==='belofte';
  const elapsed=Math.round(turn.start-(prefix[0]?.start??first(arc.setup).start));
  opening=prefix.length?(dutch?'Eerder in de video':'Earlier in the same video'):arc.claim;
  claim=elapsed+(dutch?' seconden later':' seconds later');
  answer=arc.answer;
  reason=arc.reason;
 }
 if(!usable(prefix))prefix=[];
 if(!usable(suffix))suffix=[];
 if(chapter==='callback'&&!prefix.length&&!suffix.length)return null;
 if(prefix.length)parts.unshift({start:prefix[0].start,end:prefix.at(-1).end});
 if(suffix.length)parts.push({start:suffix[0].start,end:suffix.at(-1).end});
 const start=parts[0].start,end=parts.at(-1).end;
 const length=parts.reduce((s,p)=>s+p.end-p.start,0);
 if(!turn||!validated(parts,start,end)||length>90||blocked({start,end}))return null;
 let change=0;
 for(const p of parts)change+=Math.max(0,Math.min(turn.start,p.end)-p.start);
 if(change<3.6||length-change<1.65)return null;
 const layers=[];
 function card(at,limit,label,text){
  const duration=Math.min(limit,Math.max(2.4,(label.length+text.length)/15+.45));
  if(duration<1.6||at<0||layers.some(r=>at<r.at+r.duration+.12))return;
  layers.push({id:'story-'+chapter+'-'+layers.length,kind:'text',at,duration,label,text,
   motion:c.reducedMotion?'none':'smooth',y:.298,size:.61,keepClear:true,tint:'FF805F'});
 }
 card(0,change-.2,'',opening);
 if(chapter==='fit'){
  const size=first(/\bim a large\b/);
  if(size&&turn.start-size.start>=2.6)card(change-(turn.start-size.start),turn.start-size.start-.25,'',claim);
 }else if(chapter==='memory'){
  const buy=first(/\b(i was gonna|i wanted to) buy this\b/);
  if(buy&&turn.start-buy.start>=2.6)card(change-(turn.start-buy.start),turn.start-buy.start-.25,'',claim);
 }
 card(change,length-change,chapter==='fit'||chapter==='memory'?'':claim,answer);
 if(layers.length<2||layers.at(-1).text!==answer)return null;
 const more=prefix.length+suffix.length;
 return {...c,start,end,segments:parts,captions:[...prefix,...c.captions,...suffix],
  hookEnabled:false,hook:'',hookAccent:'',layers:options({layers}).layers,
  storyEdit:{version:1,chapter,reason,extra:!!more,cuts:parts.filter((p,i)=>i&&p.start!==parts[i-1].end).length}};
}
// Support a single-click copy without copying a publication, approval,
// old output receipt, analysis ownership or private review transcript.
function copyOf(edit,original,id){
 const copy={...edit,id,created:new Date().toISOString(),title:(original.title||'Clip').slice(0,100)+' · Verhaal',
  revision:1,review:'pending',favorite:false,recutOf:original.id,parentRevision:original.revision};
 for(const key of ['export','preview','analysisJobId','analysisStages','analysisPending','autoGenerated',
  'exportMissing','protected','publishedAt','downloadedAt','editorialFeedback','platformEdit','directDraft'])delete copy[key];
 return copy;
}
module.exports={build,copyOf};
