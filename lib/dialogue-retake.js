'use strict';
// A decoding pass is an observation of the SAME master clock. Only the
// existing story editor can approve an edit. No audio or text is generated.
const {verified}=require('./local-director');
const {continuous,windows}=require('./dialogue-stories');
const {privacyRisk}=require('./privacy-cues');
const {timedWords}=require('./short-captions');
const {terms}=require('./discourse');

const key=w=>w.text.toLowerCase().replace(/’/g,"'").replace(/[.!?,:;]+$/,'').replace(/-ish$/,'');
const polarity=/^(?:no|nope|not|never|neither|nor|nothing|nobody|cannot|without|unless|except|(?:do|does|did|ca|wo|have|has|is|was|were|could|should|would)n'?t)$/;
const number=/^(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|\w+teen|(?:twen|thir|for|fif|six|seven|eigh|nine)ty|hundred|thousand|million|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth)$/;
const fact=w=>/[\d$£€%]|n't$/.test(key(w))||polarity.test(key(w))||number.test(key(w));
const significant=w=>fact(w)||terms(key(w).replace(/^wanna$/,'want')).size>0;
const contact=/@|https?:\/\/|\b(?:(?:my|your|his|her|their) (?:phone number|address|password|passcode|email)|(?:call|text|email) me at)\b/i;
const fixed=r=>r.sensitive||r.private||r.locked||r.manual||r.protected||r.privacyReview||r.blocked||r.unresolved||
 r.trashedAt||r.translated||r.loopAdjusted||r.repetitionDetected||r.beforeCut!=null||r.timing==='manual'||Object.values(r.locks||{}).some(Boolean);
const valid=r=>r&&Number.isFinite(r.start)&&r.start>=0&&Number.isFinite(r.end)&&r.end>r.start&&typeof r.text==='string'&&!!r.text.trim();
const clean=r=>verified(r)&&!r.uncertainSpeech&&!r.checkText&&!r.cutSound&&r.quality>=.65&&r.quality<=1&&
 !r.words.some(w=>w.checkText||w.cutSound)&&!!timedWords(r);
const words=rows=>rows.flatMap(r=>r.words);
const close=(x,y)=>Math.abs(x.start-y.start)<=.4&&Math.abs(x.end-y.end)<=.4;
const near=(x,y)=>close(x,y)&&key(x)===key(y);
const overlaps=(r,w)=>r.end>w.start&&r.start<w.end;
const end=r=>/[.?!]["’”']?$/.test(r.text.trim());
const covered=(rows,a,b)=>rows.filter(r=>r.end>a+.06&&r.start<b-.06);

// Require matching words on this clock, in order. Never delete a bad
// token or change a number, polarity or speaker to make a bridge fit.
function supports(a,b){
 if(!b.length||!b.every(clean)||end(a.at(-1))!==end(b.at(-1))||
    Math.abs(a[0].start-b[0].start)>.4||Math.abs(a.at(-1).end-b.at(-1).end)>.4||
    new Set([...a,...b].map(r=>r.speaker).filter(s=>s!=null)).size>1)return false;
 const before=words(a),after=words(b);
 const subject=ws=>[...terms(ws.map(key).join(' '))].sort().join(' ');
 if(before.filter(fact).map(key).join(' ')!==after.filter(fact).map(key).join(' ')||
    before.some(w=>w.estimated&&!after.some(q=>near(q,w)))||
    subject(before)!==subject(after))return false;
 let i=0,hits=0;
 for(const x of before){
  const n=after.findIndex((y,j)=>j>=i&&near(x,y));
  if(n>=0){hits++;i=n+1}
 }
 return hits>=3&&hits>=.65*Math.max(before.length,after.length);
}
function restore(base,takes){
 const rows=[];
 for(let i=0;i<base.length;i++){
  const cue=base[i];
  if(clean(cue)){
   // A decode may swallow a short reply into a speaker's question. Use
   // the separately punctuated reading only if all spoken tokens agree.
   const split=cue.text.endsWith('?')&&takes.map(t=>covered(t,cue.start,cue.end)).find(pair=>
    pair.length===2&&pair[1].words.length<=3&&pair.every(end)&&pair.at(-1).text.endsWith('?')&&
    !(pair[0].start<rows.at(-1)?.end||pair.at(-1).end>base[i+1]?.start)&&
    words(pair).map(key).join(' ')===cue.words.map(key).join(' ')&&supports([cue],pair));
   rows.push(...(split||[cue]));continue;
  }
  let found=false;
  for(let j=i;j<Math.min(i+4,base.length)&&!found;j++)for(const take of takes){
   const part=covered(take,base[i].start,base[j].end);
   if(!supports(base.slice(i,j+1),part)||part[0].start<rows.at(-1)?.end||part.at(-1).end>base[j+1]?.start)continue;
   rows.push(...part);found=true;i=j;break;
  }
  if(!found)return;
 }
 return rows;
}

function corroborated(rows,takes,shot){
 const kept=words(rows),views=takes.map(t=>words(t).filter(w=>overlaps(w,shot)));
 const explicit=new Set(words(takes.flat().filter(end)).filter(w=>polarity.test(key(w))));
 const votes=w=>views.filter(v=>v.some(q=>near(q,w))).length;
 // A complete alternative must not bypass the safeguards on a join.
 // Require agreement in both directions. A single conflicting digit is
 // enough to stop. Never cover a missing turn by a gap between captions.
 if(views.some(view=>!view.length||view.filter(w=>kept.some(q=>near(q,w))).length<.5*view.length))return false;
 // Even a short estimated acknowledgement needs a measured counterpart.
 // Compare equivalent affirmations without changing a caption's spelling.
 const affirm=w=>/^(?:yes|yeah|yep)$/.test(key(w));
 if(views.some(v=>v.some(w=>w.estimated&&!kept.some(q=>near(q,w)||close(q,w)&&affirm(q)&&affirm(w)))))return false;
 if(views.length>1&&kept.some(w=>significant(w)&&votes(w)<2))return false;
 if(views.some(view=>view.some(w=>significant(w)&&!kept.some(q=>near(q,w))&&
    (views.length<3||explicit.has(w)||/[\d$£€%]/.test(w.text)||votes(w)>1))))return false;
 return !rows.some((r,i)=>i&&r.start-rows[i-1].end>.45&&views.some(v=>v.some(w=>w.start>rows[i-1].end+.08&&w.end<r.start-.08)));
}

// Prefer a concrete scheduling question to an otherwise ambiguous day.
function schedule(take,first){
 if(!/\b(?:on|do|meet|make it) (?:on )?(?:the )?\w+\?$/i.test(take[first].text))return first;
 for(let i=first-1;i>=0&&take[first].start-take[i].start<=10;i--){
  if(!/\b(?:what|which) days?\b|\bwhen (?:are|will|can)\b/i.test(take[i].text))continue;
  const intro=take.slice(i,first);
  if(intro.every(clean)&&end(intro.at(-1))&&/\b(?:free|available|availability|schedule)\b/i.test(intro[0].text))return i;
 }
 return first;
}
function price(take,w){
 // First prove the whole price exchange, including the unit and decision.
 const hint=windows(take).find(p=>p.kind==='unit-price'&&Math.abs(p.peak-w.peak)<1.2&&overlaps(p,w));
 if(!hint)return;
 const rows=covered(take,hint.start,hint.end);
 const pivot=rows.findIndex(r=>r.start===hint.peak);
 const turn=rows.findIndex((r,i)=>i>=pivot&&r.text.trim().endsWith('?'));
 if(pivot<1||turn<pivot||turn-pivot>2||!rows[turn+1])return;
 // An ambiguous verb before a seat/code is not evidence for the joke.
 // Keep the full question and independent confirmation for review.
 const tail=rows.slice(turn+2).map(r=>r.text).join(' ');
 if(/\bsay \d+\s?[a-z]\b/i.test(tail)){
  if(!/^(?:yes|yeah|yep|correct|exactly|right)(?:[ ,!]+(?:yes|yeah|yep|correct|exactly|right))*[.!]$/i.test(rows[turn+1].text)||
    /[$€£]|\b(?:no|but|actually|unless|except|just kidding|correction|i meant|i lied|only if|not really)\b/i.test(tail))return;
  rows.length=turn+2;
 }
 // Start a new sentence about the price. Never remove an interior pause,
 // qualifier, amount or unknown word to salvage the first question.
 if(rows[0].text.endsWith('?')&&/\bhow (?:much|expensive)\b/i.test(rows[0].text)&&
    !rows[0].words.some(fact)&&/\b(?:prices?|costs?|fares?)\b/i.test(rows[1].text)){
  rows.shift();
  const r=rows[0],[f,...rest]=r.words;
  if(/^(?:uh|um)$/i.test(key(f))&&!f.estimated&&!f.cutSound&&rest.length>=4&&rest[0].start-f.end>=.1&&timedWords(r))
   rows[0]={...r,start:rest[0].start,words:rest,text:rest.map(w=>w.text).join(' ')};
 }
 return rows;
}

// A change of plan is not the only payoff. Sometimes the reveal is that
// the apparently total price was charged to EACH person. Only flag it
// after price() verified the full exchange on the master, including the
// later decision. Require the actual breakdown, question and reply.
function perPerson(rows,peak){
 const turn=rows.at(-2),reply=rows.at(-1);
 if(!turn||Math.abs(turn.start-peak)>1.2||reply.start-turn.end>1.5||
    !/^(?:wait|what|really)[, ]+(?:for |just |only |for just )one [a-z]{3,}\?$/i.test(turn.text)||
    !/^(yes|yeah|yep|correct|exactly)(?:[ ,!]+\1)*[.!]$/i.test(reply.text)||
    !/\b(?:prices?|costs?|fares?)\b/i.test(rows[0].text))return;
 const body=rows.slice(0,-2).map(r=>r.text).join(' ').toLowerCase();
 const amount=/[$£€]\s*\d+(?:[.,]\d+)*(?:\s*k\b)?|\b\d+(?:[.,]\d+)*\s*(?:k|grand|thousand|bucks?|dollars?|euros?|pounds?)\b/g;
 const list=body.match(amount);
 if(!list||list.length<3||new Set(list.map(s=>s.replace(/\s+/g,''))).size!==1||
    !/\bhow (?:much|expensive)\b/.test(body)||/\b(?:total|combined|unless|instead|kidding|discount|guess|sponsor|imagine|altogether|skip|joking)\b/.test(body))return;
 const after=body.slice(body.indexOf(list[0])+list[0].length);
 if(!/^(?:[\s-]+ish)?\s+(?:each|apiece)\b/.test(after)||!/\b(?:me|you|him|her|them|us)\b/.test(after))return;
 return turn.start;
}
function choose(variants,window){
 if(!Array.isArray(variants)||!window||!['dialogue-story','unit-price'].includes(window.kind)||fixed(window)||
    ![window.start,window.peak,window.end].every(Number.isFinite)||!(window.start>=0&&window.start<window.peak&&window.peak<window.end))return [];
 const takes=[...new Set(variants.filter(v=>Array.isArray(v)&&v.length))];
 if(!takes.length||takes.length>3||takes.some(rows=>rows.some((r,i)=>!valid(r)||i&&r.start<rows[i-1].end-.001||
    !Array.isArray(r.words)||!r.words.every(valid)||!timedWords(r))))return [];
 const blocked=w=>takes.some(take=>privacyRisk(take,{start:w.start,end:w.end})||take.some(r=>overlaps(r,w)&&
  (fixed(r)||contact.test(r.text)||r.words.some(fixed)||r.chapterStart&&r.start>w.start+.05||r.chapterEnd&&r.end<w.end-.05)));
 if(blocked(window))return [];
 const alternatives=[];
 for(const take of takes){
  const first=take.findIndex(r=>r.end>window.start+.08);
  if(first<0||Math.abs(take[first].start-window.start)>1.5)continue;
  const base=window.kind==='unit-price'?price(take,window):take.slice(schedule(take,first)).filter(r=>r.start<window.end-.08);
  if(!base||base.length<3||!end(base.at(-1))||window.kind!=='unit-price'&&Math.abs(base.at(-1).end-window.end)>1.5)continue;
  const rows=restore(base,takes);
  if(!rows||!continuous(rows,0,rows.length-1)||privacyRisk(rows))continue;
  const start=rows[0].start,endTime=rows.at(-1).end;
  const shot={...window,start,end:endTime};
  if(start>=window.peak||endTime<=window.peak||blocked(shot)||endTime-start<4)continue;
  if(!corroborated(rows,takes,shot))continue;
  if(shot.kind==='unit-price'&&takes.length>=2){
   const turn=perPerson(rows,shot.peak);
   if(Number.isFinite(turn))shot.unitReaction=turn;
  }
  if(!alternatives.some(a=>a.rows.map(r=>r.text).join(' ')===rows.map(r=>r.text).join(' ')))alternatives.push({rows,window:shot});
 }
 const extended=alternatives.filter(a=>a.window.start<window.start-1.5);
 return extended.length?extended:alternatives;
}
module.exports={choose};
