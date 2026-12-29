'use strict';
const {cutAt,valley}=require('./discourse');
const {timedWords,sparseSegment}=require('./short-captions');

// Keep reported speech in its original position. In these stories the
// speaker reacts to the setup and the final turn belongs to a later event
// or a personal recollection. There is no implied answer after that turn.
const end=/[?!.…]["'”’)]?$/;
const abbreviated=/(?:\b[A-Z]\.){2,}$|\b(?:Mr|Mrs|Ms|Dr|Prof|St)\.$/;
const dangling=/(?:\.\.|…|\b(?:that|because|unless|but|and|so that|about to|going to|waiting for|as soon as|the reason is))[.!]?$/i;
const reset=/\b(?:changing (?:the )?subject|different (?:topic|story|subject)|moving on|next up|coming up|stay tuned|thanks for watching|welcome back|find out (?:soon|later|next)|only joking|i lied|didn['’]t happen)\b/i;
const correction=/\b(?:only joking|just kidding|made (?:it|that) up|i lied|didn['’]t happen|(?:is|was|were) (?:not true|false)|(?:was|were|is) (?:all |just )?a joke|correction)\b/i;
const hypothetical=/\b(?:if|supposedly|perhaps|probably|maybe|might|imagine|could have|would have|would happen|for example)\b/i;
const retract=/^(?:but|because|except|unless|actually|or|i mean|that['’]s not|just kidding|correction|to be clear|in fact|which|until|even though)\b/i;
const firstPerson=/\b(?:i|me|my|we|us|our)\b/i;
const reaction=/\b(?:oh my|no way|what the|wow|holy|unbelievable|this is (?:crazy|insane|amazing)|i (?:knew|thought|never expected|can['’]t believe|couldn['’]t believe)|we (?:thought|never expected|couldn['’]t believe))\b/i;
// A disbelieved proposition can be *quoted* for review only if its scope
// ends with the speaker describing a first-hand check in the same sentence.
const reconsidered=/^(?:i|we) (?:thought|believed) (?:it|this|that) was ([a-z]+) until (?:i|we) (?:saw|met|visited|went to|heard|checked|read|tried) \w+/i;
const capability=/\b(?:can|could|was (?:designed|built|made|supposed|meant) to|is (?:designed|built|made|supposed|meant) to)\b/i;
const purpose=/\b(?:because|so (?:that|it|they|he|she)|to (?:avoid|prevent|stop|protect|keep)|in order to|in case)\b/i;
const later=/\b(?:(?:second|minute|hour|day|week|month|year)s? (?:later|after)|the (?:next|following) (?:day|week|month|year)|later that|eventually|in the end|instead|despite|nevertheless|yet|but|however)\b/i;
const setback=/\b(?:failed|collapsed|broke|crashed|lost|fell|leaked|stopped|malfunctioned|couldn['’]t|wouldn['’]t|(?:got|was|were|became|ended up) (?:lost|stuck|blocked|stranded|destroyed|trapped|damaged|flooded|rejected|cancelled|canceled|locked out|shut down))\b/i;
const opportunity=/\b(?:let(?:s|ting)?|allow(?:s|ed|ing)?|gave|invited|permitted|asked|offered|hired|chosen|picked|selected|earned|won|got the chance|was able|would (?:now |finally )?(?:get to|be able to))\b/i;
const announcement=/\b(?:announced|revealed|shared|confirmed|news|announcement|surprise|broke the news|told (?:his|her|their))\b/i;
const dependent=/^(?:and|but|so|they|then|he|she|his|her|their|it|that|this)\b/i;
const current=/\b(?:now (?:i|we)|i['’](?:m|ll)|we['’](?:re|ll)|(?:i|we) (?:can|will|get to|finally|now|am|are|have))\b/i;
const recollection=/\b(?:when (?:i was|we were)|(?:i|we) used to|back (?:then|when)|growing up|as (?:a (?:child|kid|teenager)|kids|children)|years ago|i remember (?:when|being|having))\b/i;
const refers=/^(?:(?:and|so) )?(?:(?:he|she|they) (?:called|named|described|explained) (?:it|this|that|them)|it (?:was|is|took|meant)|that (?:was|is|meant))\b/i;
const concrete=w=>!/^(?:there|their|these|which|again|able|month|week|hour|daily|live|announcement|new|news|officially|nobody|else|young|younger|child|adult|about|ever|going|will|would|could|cannot|always|year|before|ago|said|until|tell|went|thought|really|story|told|next|last|remember|same|have|chance|thing|follow|surprise)$/.test(w);
const exclamation=/^(?:yo|wow|oh|whoa|yes|no|hey|man|dude|bro|holy)\b[^.!?]*!$/i;
const selfDescription=/^(?:i['’]m|i am|we['’]re|we are) (?:\w+ly |now )?(?:an?|the)\b/i;
const reactionLink=/\b(?:this|that|it|those|these|them|that['’]s|it['’]s)\b/i;
const mentions=(s,w)=>s.terms.includes(w);
const speakerOf=units=>new Set(units.flatMap(u=>u.rows.map(r=>r.speaker)).filter(s=>s!=null));

// Punctuation, twelve-word display limits and decoder pauses split sentences
// differently. An invalid fragment must invalidate the entire sentence.
function sentences(rows,{eligible,disputed,closeSpeech,phrase,topics}){
 const units=[];
 for(let i=0;i<rows.length;){
  const first=i;
  let tail;
  do {tail=rows[i++].text?.trim()||''} while(i<rows.length&&(!end.test(tail)||abbreviated.test(tail)));
  const part=rows.slice(first,i),text=part.map(r=>r.text?.trim()).join(' ');
  const doubt=reconsidered.exec(text);
  const disputedQuote=disputed.test(text)&&doubt&&disputed.test(doubt[1])&&!disputed.test(text.slice(doubt[0].length));
  const ok=part.length<=4&&eligible({...part[0],text})&&part.every((r,j)=>eligible(r)&&(!j||closeSpeech(part[j-1],r)))&&
   /[.!]["'”’)]?$/.test(tail)&&!abbreviated.test(tail)&&!text.includes('?')&&!reset.test(text)&&!correction.test(text)&&
   (!disputed.test(text)||disputedQuote)&&new Set(part.map(r=>r.speaker).filter(s=>s!=null)).size<=1;
  units.push({index:units.length,first,last:i-1,start:part[0].start,end:part.at(-1).end,rows:part,text,
   key:phrase(text),terms:topics(text).filter(concrete),ok,disputed:!!disputedQuote});
 }
 return units;
}

// A changed capability needs the same grammatical subject in the outcome.
// A name that differs by one uncertain vowel needs repeated observations on
// both sides, a separate reaction and independent scene evidence.
function subject(line,verb){
 const match=verb.exec(line.text);
 return match&&line.text.slice(0,match.index).trim().match(/\b([a-z]{4,})$/i)?.[1];
}
function responds(quote,setup){
 return quote.some(q=>reaction.test(q.text)&&(reactionLink.test(q.text)||q.terms.some(w=>mentions(setup,w))));
}
function nearName(a,b){
 return /^[A-Z][a-z]{4,}$/.test(a)&&a.length===b.length&&
  [...a].filter((c,i)=>c!==b[i]).length===1&&a.replace(/[aeiou]/g,'_')===b.replace(/[aeiou]/g,'_');
}
function reversal(units,i,signals){
 const turn=units[i],reason=units[i-1];
 if(!later.test(turn.text)||!purpose.test(reason.text)||hypothetical.test(turn.text))return;
 const noun=subject(reason,capability);
 if(!noun||noun!==subject(turn,setback)||!mentions(reason,noun.toLowerCase().replace(/(?<!s)s$/,'')))return;
 const quote=[];
 let j=i-2;
 while(j>=0&&quote.length<3&&(firstPerson.test(units[j].text)||reaction.test(units[j].text)))quote.unshift(units[j--]);
 if(j<0||!quote.some(q=>reaction.test(q.text))||!quote.some(q=>firstPerson.test(q.text)))return;
 const detail=units[j];
 if(!responds(quote,detail)||!quote.every((q,n)=>reaction.test(q.text)||q.terms.some(w=>mentions(detail,w))||
    !n&&exclamation.test(q.text)||n>0&&selfDescription.test(q.text)))return;
 const names=detail.text.match(/\b[A-Za-z]{4,}\b/g)||[];
 let name=names.find(w=>w.toLowerCase()===noun.toLowerCase());
 const uncertain=!name;
 if(uncertain){
  name=names.find(w=>nearName(w,noun));
  if(!name||!reason.rows.concat(turn.rows,detail.rows).some(r=>r.words?.some(w=>w.checkText&&
     [noun,name].includes(w.text)))||!signals.shift(quote[0])||!signals.cut(turn))return;
 }
 const intro=units[j-1];
 const reveal=intro&&intro.ok&&/\b(?:unveiled|revealed|arrived|appeared|came out|came in|launched|showed|presented|introduced|rolled out)\b/i.test(intro.text)&&
  intro.text.match(/\b[A-Za-z]{4,}\b/g)?.includes(name)&&
  !firstPerson.test(intro.text)&&!dependent.test(intro.text.replace(/^then,?\s+/i,''));
 if(uncertain&&!reveal)return;
 const setup=reveal?[intro,detail]:[detail];
 if(firstPerson.test(detail.text)||dependent.test(setup[0].text.replace(/^then,?\s+/i,'')))return;
 return {type:'setback',uncertain,roles:[['setup',setup],['response',quote],['stakes',[reason]],['turn',[turn]]],
  share:'Eerst de verwachting, daarna de tegenslag',
  explanation:'De verteller legt het doel uit. Daarna volgt de tegenslag met hetzelfde onderwerp. De eerste reactie hoort bij de onthulling.'};
}

// The same object must recur in the reported opportunity, the speaker's
// present plans and the personal memory. A reaction or a date alone does
// not connect other intervening topics to those three statements.
function memory(units,i){
 const turn=units[i];
 if(!recollection.test(turn.text)||!firstPerson.test(turn.text)||!turn.terms.length)return;
 let j=i-1;
 while(j>0&&!current.test(units[j].text)&&i-j<3)j--;
 const plan=units[j];
 if(!current.test(plan.text)||!firstPerson.test(plan.text))return;
 const shared=turn.terms.filter(w=>mentions(plan,w));
 if(!shared.length)return;
 const emphasis=units.slice(j+1,i);
 const echoed=s=>s.terms.concat(s.text.toLowerCase().match(/\b(?!was|his|has|its|yes)[a-z]{2}s\b/g)||[]);
 const words=new Set(echoed(plan));
 if(!emphasis.every(e=>/\b(?:none|no|never|not|nobody|nothing|every|all|everyone|each|only)\b/i.test(e.text)&&
    echoed(e).some(w=>words.has(w))))return;
 let k=j-1;
 while(k>0&&!reaction.test(units[k].text)&&j-k<4)k--;
 if(k<1)return;
 const quote=units[k],offer=units[k-1],details=units.slice(k+1,j);
 if(!firstPerson.test(quote.text)||!responds([quote],offer)||!opportunity.test(offer.text)||hypothetical.test(offer.text)||
    firstPerson.test(offer.text)||!shared.some(w=>mentions(offer,w)))return;
 if(!details.every((d,n)=>shared.some(w=>mentions(d,w))||refers.test(d.text)&&
    shared.some(w=>mentions(details[n+1]||plan,w))))return;
 // A restored name at an ASR window edge can be the grantor, while
 // the person receiving the opportunity is still only a pronoun.
 const intro=units[k-2],setup=[offer],verb=opportunity.exec(offer.text);
 const recipient=offer.text.slice(verb.index+verb[0].length).trim();
 if(dependent.test(offer.text)||/^(?:him|her|them)\b/i.test(recipient)){
  if(!intro?.ok||dependent.test(intro.text)||!announcement.test(intro.text)||firstPerson.test(intro.text)||
     !/\b[A-Z][a-z]{2,} (?:[a-z]+ed|went|told|made|broke|came|gave|got|said|was|had|has|is)\b/.test(intro.text))return;
  setup.unshift(intro);
 }
 const following=units[i+1];
 const closing=following&&/^(?:and |even |so )?(?:i|we)\b/i.test(following.text)&&
  (reaction.test(following.text)||/\b(?:still|never|remember|means? (?:a lot|everything|the world))\b/i.test(following.text))&&
  shared.some(w=>mentions(following,w));
 return {type:'memory',roles:[['setup',setup],['response',[quote]],...(details.length?[['callback',details]]:[]),
  ['stakes',[plan,...emphasis]],['turn',[turn]],...(closing?[['closing',[following]]]:[])],
  share:'Van de aankondiging naar een persoonlijke herinnering',
  explanation:'De spreker reageert op de aankondiging en vertelt hoe datzelfde onderwerp vroeger in het eigen leven terugkwam.'};
}

function candidate(arc,{rows,units,signals,options,checks}){
 const {offset=0,openEnd=false}=options,{joins,storyScore}=checks;
 const {roles,share,explanation}=arc;
 const all=roles.flatMap(([,group])=>group);
 const groupFor=role=>roles.find(([r])=>r===role)[1];
 const turn=groupFor('turn')[0],following=units[all.at(-1).index+1];
 const first=all[0],last=all.at(-1),next=rows[last.last+1],previous=rows[first.first-1];
 const {start}=first,{end}=last;
 if(!all.every(s=>s.ok)||end-start<7||!options.episodes&&end-start>90||dangling.test(last.text)||!next&&openEnd||
    previous&&previous.end>start||next&&next.start<end||new Set(all.map(s=>s.key)).size!==all.length)return;
 if(following&&joins(rows[last.last],next)&&(retract.test(following.text)||correction.test(following.text)||
    following.key===last.key||/^and (?:i|we)\b/i.test(following.text)))return;
 const cues=rows.slice(first.first,last.last+1);
 if(cues.some(r=>r.words?.length?!timedWords(r)||r.words.some(w=>w.manual):sparseSegment(r)))return;
 const narrators=[],voices=[],beats=[],gaps=[];
 for(const [role,group] of roles){
  const voice=role==='response'||arc.type==='memory'&&(role==='turn'||role==='stakes'||role==='closing');
  if(role!=='response'&&group.some(g=>g.disputed))return;
  (voice?voices:narrators).push(...group);
  beats.push({role,start:group[0].start+offset,end:group.at(-1).end+offset,...(speakerOf(group).size?{actor:voice?2:1}:{})});
 }
 const narrator=speakerOf(narrators),speaker=speakerOf(voices);
 if(narrator.size>1||speaker.size>1||speaker.size&&narrator.has([...speaker][0]))return;
 for(let i=1;i<all.length;i++){
  const a=rows[all[i-1].last],b=rows[all[i].first];
  if(!joins(a,b))return;
  const from=a.words?.at(-1)?.end??a.end,to=b.words?.[0]?.start??b.start;
  if(to<from-.01)return;
  // Display margins in duration-transcript can cover .20 + .12 seconds.
  // Never interpret that interval as silence or add words to it.
  if(to-from>=.9){
   if(to-from>=.9+.20+.12||!signals.cut(all[i]))return;
   gaps.push({start:offset+from,end:offset+to,kind:'unknown'});
  }
 }
 const warnings=['Controleer de bron van de bewering en de volgorde van de reactie.'];
 if(arc.uncertain)warnings.push('De schrijfwijze wisselt. Controleer of het over hetzelfde onderwerp gaat.');
 if(gaps.length)warnings.push('Er zit een korte onderbreking in de woordherkenning. Luister of er woorden ontbreken.');
 if(all.some(s=>s.disputed))warnings.push('De spreker beschrijft eerdere twijfel. Controleer de hele uitspraak.');
 if(cues.some(r=>r.words?.some(w=>w.checkText||w.estimated)))warnings.push('Beluister de gemarkeerde woorden bij Ondertiteling.');
 const text=role=>groupFor(role).map(s=>s.text).join(' ');
 return {start,end,peak:turn.start,kind:share,shareReason:share,score:storyScore,storyArc:true,checkBeforeUse:true,
  turnEvidence:turn.text,replyEvidence:text('response'),components:{responseSignal:true,laughter:false},
  viewerEvidence:{context:text('setup'),curiosity:text('stakes'),payoff:turn.text,story:true,share},
  narrative:{narrated:arc.type,beats,gaps,warnings,leadLimit:0,preserveScreen:true},explanation};
}
module.exports=function narrated(rows,options,checks){
 const {motion=[],semantics=[]}=options;
 const units=sentences(rows,checks);
 const similarity=new Map(semantics.map(s=>[s.start,s.priorSimilarity]));
 const values=rows.map(r=>similarity.get(r.start));
 const signals={cut:s=>cutAt(motion,s.start),shift:s=>valley(values,s.first)};
 const picks=[];
 for(let i=3;i<units.length;i++){
  if(!units[i].ok)continue;
  const arc=reversal(units,i,signals)||memory(units,i);
  if(!arc)continue;
  const found=candidate(arc,{rows,units,signals,options,checks});
  if(found)picks.push(found);
 }
 return picks;
};
