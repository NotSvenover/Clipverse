'use strict';
// Keep two independent promises, the next attempt's stated goal and the
// player's own verdict. The verdict does not establish a final score.
const again=/^(?:(?:just|i|okay|ok|alright|chat|bro) )?(one more|one last|(?:this is (?:my|the) )?last)(?: (game|match|round|run|try|attempt|one))?(?: (.+))?$/;
const denial=/^(?:i (?:swear|promise) )?(?:im|i am) not addicted(?: i (?:swear|promise))?$/;
const pledge=/^(?:i (?:swear|promise)(?: (?:this is|its) (?:my|the) last one)?|(?:and )?then (?:im|i am) done|(?:this is|its) (?:my|the) last one)$/;
const target=/^i (?:have to|need to|gotta|want to) (?:(?:finish|end)(?: it)? (?:on|with)|hit|get|score|reach|break) (?:at least )?(?:a )?(?:[1-9]\d{1,5}|(?:one|two|three|four|five|six|seven|eight|nine) hundred)(?: plus)?(?: points| kills| wins)?(?: im sorry)?$/;
const lost=/^(?:(?:it was|that was|i had) (?:such )?a (?:really )?(?:good|great|perfect|solid) (?:run|game|round|match) (?:(?:and|but) )?(?:then )?i (?:messed it up|blew it|choked|threw it away|ruined it|lost)|i (?:just )?(?:messed up|blew|threw|choked|ruined) (?:that|my|the) (?:run|game|round|match))$/;
const reset=/\b(?:ad break|sponsored by|moving on|switching games|(?:new|next|different) (?:game|challenge|topic)|(?:i|we) (?:finally )?(?:won|beat it|hit (?:my|the) goal|(?:hit|reached|scored) (?:a )?\d+))\b/;
const valid=r=>r&&typeof r.text==='string'&&Number.isFinite(r.start)&&Number.isFinite(r.end)&&r.start>=0&&r.end>r.start&&
 !r.blocked&&!r.private&&!r.sensitive&&!r.privacyReview&&!r.unresolved&&!r.repetitionDetected;
const plain=text=>text.toLowerCase().replace(/[^a-z0-9]/g,'');
function disputed(r){
 const speech=Array.isArray(r.words)?r.words.map(w=>w?.text).join(' '):'';
 return /[@_/#?]/.test(r.text+' '+speech)||plain(r.text)!==plain(r.key)||
  r.words!=null&&plain(speech)!==plain(r.text);
}
function classify(key){
 if(lost.test(key))return {kind:'loss'};
 const m=again.exec(key);
 if(!m)return;
 const [,intro,unit,rest]=m;
 if(!unit&&intro!=='one more')return;
 const game=unit==='one'?undefined:unit;
 if(target.test(rest))return {kind:'goal',game};
 if(denial.test(rest))return {kind:'denial',game};
 if(pledge.test(rest)||!rest&&game)return {kind:'promise',game};
}

// ASR can split a single line at "one more" or the final apology.
// Prefer the longest complete reading without trimming individual words.
function delivery(rows,a){
 let key='',found;
 for(let b=a;b<rows.length&&b<a+4;b++){
  const r=rows[b];
  if(!valid(r)||!r.key||r.end-rows[a].start>9||b>a&&
    (r.start-rows[b-1].end>1.2||r.start<rows[b-1].end-.001||r.chapterStart||rows[b-1].chapterEnd))break;
  key+=(key?' ':'')+r.key;
  if(!/[.!]["'’”]?$/.test(r.text.trim())||/\.{2,}$/.test(r.text.trim()))continue;
  const match=classify(key);
  if(match)found={...match,a,b};
 }
 return found;
}

function* proposals(rows){
 let chain=[];
 for(let i=0;i<rows.length;i++){
  const r=rows[i];
  if(!valid(r)||reset.test(r.key)){chain=[];continue;}
  const last=chain.at(-1);
  if(r.chapterStart||rows[i-1]?.chapterEnd||last&&r.start-rows[last.b].end>240)chain=[];
  if(!again.test(r.key)&&!(chain.length===3&&/^(?:it was|that was|i)\b/.test(r.key)))continue;
  const line=delivery(rows,i);
  if(!line){
   if(again.test(r.key))chain=[];
   continue;
  }
  i=line.b;
  // An immediate echo could be part of the same utterance or an ASR copy.
  if(chain.length&&r.start-rows[last.b].end<8)chain=[];
  if(line.kind==='promise'||line.kind==='denial'){
   if(chain.length===3||chain[0]?.kind!==line.kind)chain=[];
   chain=[...chain.slice(-1),line];
  }else if(line.kind==='goal'){
   chain=chain.length===2?[...chain,line]:[];
  }else{
   const parts=[...chain,line];
   chain=[];
   if(parts.length!==4||new Set(parts.map(p=>p.game).filter(Boolean)).size>1)continue;
   const kept=parts.flatMap(({a,b})=>rows.slice(a,b+1));
   const next=rows[i+1];
   if(new Set(kept.map(q=>q.speaker).filter(s=>s!=null)).size>1||kept.some(disputed)||
      next&&next.start-rows[i].end<1.5&&/^(?:but|actually|just kidding|wait i won)\b/.test(next.key))continue;
   const first=parts[0];
   yield {type:'lastTry',parts:parts.map(({a,b,kind})=>kind==='loss'?[a,b,.5,.9]:[a,b,.18,.12]),
    beat:line.a,name:rows.slice(first.a,first.b+1).map(q=>q.text).join(' '),title:'Just one more'};
  }
 }
}
module.exports={proposals};
