'use strict';
// A contradiction can be a whole story even without a laugh or loud audio.
// First pass is deliberately permissive about the *clock*. A search hint is
// never a render plan. Re-read the surrounding exchange on the actual master.
const {privacyRisk,privacyRisks}=require('./privacy-cues');
const {decoderLoop}=require('./episode');
const {timedWords}=require('./short-captions');
const clean=text=>String(text||'').toLowerCase().replace(/['’]/g,'').replace(/[^a-z0-9]+/g,' ').trim();
const ends=r=>/[.?!]["’”']?$/.test(r?.text?.trim()||'')&&!/(?:\.{2,}|…|\b(?:so|and|because|but|the|of|to|if|a|an))[.! ]*$/i.test(r.text.trim());
const unsafe=r=>!r||r.sensitive||r.private||r.locked||r.manual||r.blocked||r.privacyReview||r.loopAdjusted||
 r.repetitionDetected||r.translated||r.unresolved||r.language&&!/^en(?:-|$)/i.test(r.language)||r.quality===null||r.quality<.5;
const intro=/^(?:oh |ok |okay |yo |so |listen |hey |bro |dude |wait )*(?:what is up|whats up|how are you|how you doing|you there|can you hear me|can i show|yo|yes|no|nah|yeah|uh|wow|huh|okay)\b/;
const pivotOnly=/^(?:and then |so |and |but )?(?:that one|thats why|thats what|thats it|i did|i know|i dont know|he said|she said|they said|its (?:that|this)|because|i told you|for real|no way|what do you mean by that)\b/;
const change=/\b(?:next (?:caller|person|question|game|round|topic)|new topic|moving on|sponsored by|leak(?:ed|ing)? (?:my|your|his|her|their) (?:number|address)|my address is)\b/;
const prices=/\b(?:how much (?:are |we |you |would |do |is |does |money)|whats (?:it cost|your rate|the price)|name your price|how much)\b/;
const refuses=/\b(?:i|we) (?:usually |normally |just |really )?(?:dont|never|wont|refuse to|wouldnt) (?:normally |usually |ever )?(?:pay|spend|buy|give .* money)\b/;
const pressure=/\b(?:want(?:s|ed)? (?:paid|to get paid|money|a bag)|charg(?:e|ing|es)|my bag|his fee|her fee|asked (?:me )?for|pay (?:me|him|her))\b/;
const personal=/\b(?:my (?:favou?rite|idol|hero)|my dream|dream come true|hurt my (?:soul|feelings)|ever since i was|grew up (?:watching|listening)|looked up to)\b/;
const subject=/\b(?:replied|responded|answered|asked me|texted me|messaged me|sent me|my (?:idol|favou?rite|hero)|dream (?:guest|car|house|job))\b/;
const promise=/\b(?:family friendly|kid friendly|keep it clean|no (?:swearing|cussing|cursing)|(?:not|wont|dont|never|cant) (?:gonna |going to )?(?:swear|curse|cuss))\b/;
const breaks=/\b(?:fucking|shit|bitch|motherfucker|bullshit|fuck)\b/;
// Alignment often splits a sentence in the middle of the question or its
// answer. Build a disposable reading view. Only indices travel back to the
// edit, so every caption, timing check and privacy check uses the originals.
const acknowledgement=/^(?:oh |ah |well )(?:hell )?(?:yes|yeah|yep|right|ok|okay|wow|cool)$/;
const resolution=/\b(?:(he|she|it)['’]s|(we|they|you)['’]re) (?=(?:spared|forgiven|fine|good|cool|okay|ok|sorted|resolved|off the hook)\b)/gi;
function phrases(rows){
 const result=[];
 let changed=false;
 for(const r of rows){
  const prev=result.at(-1),text=String(r.text||'').replace(/(\d(?:\s*(?:k|grand|thousand|bucks?|dollars?|euros?|pounds?))?)\s*[-‐‑–]ish\b/gi,'$1 ish');
  const key=clean(text.replace(resolution,'$1$2 ')).replace(/^(yes|yeah|yep|correct|exactly|right)(?: \1){2,}$/,'$1');
  const bridge=prev&&acknowledgement.test(prev.key)&&!prev.text.includes('?')&&!text.includes('?');
  if(prev&&!prev.chapterEnd&&!r.chapterStart&&(!prev.speaker||!r.speaker||prev.speaker===r.speaker)&&
     r.start>=prev.end-.001&&r.start-prev.end<=.5&&r.end-prev.start<=10&&
     (prev.words==null||Array.isArray(prev.words))&&(r.words==null||Array.isArray(r.words))&&
     (bridge||!/[.?!…]["’”']?$/.test(prev.text.trim())&&!subject.test(key)&&!refuses.test(key)&&!prices.test(key))){
   prev.key+=' '+key;prev.text+=' '+text;prev.end=r.end;prev.to=r.to;prev.chapterEnd=r.chapterEnd;
   prev.words=(prev.words||[]).concat(r.words||[]);
   // A good opening must not hide a poorly timed continuation from the
   // unit-price review rule in stream-exchanges.
   prev.quality=Math.min(prev.quality,r.quality);
   if(!['aligned','source'].includes(r.timing))prev.timing=r.timing;
   prev.uncertainSpeech||=r.uncertainSpeech;prev.checkText||=r.checkText;
  }else result.push({...r,text,key});
  changed||=text!==r.text||key!==r.key;
 }
 return changed||result.length!==rows.length?result:rows;
}
function* contrasts(lines){
 for(let last=2;last<lines.length;last++){
  const final=lines[last],key=final.key;
  if(!ends(final))continue;
  if(breaks.test(key)&&!promise.test(key)){
   let first=last;
   while(first>0&&final.start-lines[first-1].start<24&&!breaks.test(lines[first-1].key))first--;
   const index=lines.slice(first,last).findIndex(r=>promise.test(r.key));
   if(index>=0){
    first+=index;
    const before=lines.slice(first,last).map(r=>r.key).join(' ');
    if(/\b(?:i|we|lets|im|ill)\b/.test(before)&&
      !/\b(?:he said|she said|dont say|for example|would be|you said|if i|if we)\b/.test(before)&&
      /\b(?:ill|lets|we can|i can|i could|were|i will|im|i promise)\b/.test(before)&&
      /\b(?:lets|let me|we|i|im|you|your|are|is|do|dont)\b/.test(key))
     yield {first,last,pivot:last,mechanism:'broken-promise'};
   }
  }
  if(prices.test(key)&&final.text.includes('?')){
   let first=last;
   while(first>0&&final.start-lines[first-1].start<=55&&!lines[first].chapterStart&&!lines[first-1].chapterEnd){
    first--;
    if(/\bnext up\b/.test(lines[first].key))break;
   }
   const before=lines.slice(first,last).map(r=>r.key);
   const refusal=before.findLastIndex(r=>refuses.test(r));
   if(refusal<1||final.start-lines[first+refusal].end>12)continue;
   const premise=before.findIndex(r=>subject.test(r));
   const setup=before.slice(premise,refusal);
   if(premise<0||premise>=refusal||!setup.some(r=>personal.test(r))||!setup.some(r=>pressure.test(r)))continue;
   yield {first:first+premise,last,pivot:last,mechanism:'exception'};
  }
 }
}
function continuous(rows,first,last,probe=false){
 for(let i=first;i<=last;i++){
  const r=rows[i],prev=rows[i-1];
  if(unsafe(r)||!clean(r.text)||change.test(clean(r.text))||!Number.isFinite(r.start)||!Number.isFinite(r.end)||
     !(r.start>=0&&r.end>r.start)||i>first&&(r.chapterStart||prev.chapterEnd||r.start<prev.end-.001||r.start-prev.end>(probe?9:4)))return false;
  if(!probe&&(!Array.isArray(r.words)||r.words.some(w=>unsafe(w)||w.estimated||w.cutSound||w.checkText)||!timedWords(r)))return false;
 }
 return true;
}
function* exchanges(view){
 for(const p of require('./stream-exchanges').proposals(view,{dialogue:true})){
  if(p.type!=='unitPrice'&&p.type!=='withdrawnPlan')continue;
  const first=view[p.parts[0][0]].from,last=view[p.parts.at(-1)[1]].to;
  const resolution=p.resolution&&{end:view[p.resolution.end].to,
   proof:p.resolution.proof.map(r=>({...r,first:view[r.first].from,last:view[r.last].to}))};
  yield {first,last,pivot:view[p.beat].from,type:p.type,reviewOnly:p.reviewOnly,needsEdit:p.needsEdit,resolution};
 }
}
function* matches(rows,probe){
 yield* require('./call-exchanges').surprises(rows,probe);
 const keyed=rows.map((r,i)=>({...r,key:clean(r.text),from:i,to:i})),joined=phrases(keyed);
 const recovered=joined===keyed?[]:[...exchanges(joined)];
 // reveal-stories already handles ordinary stream plans. Revisit originals
 // only for marked speech or to deduplicate a recovered exchange.
 const marked=keyed.some(r=>Array.isArray(r.words)&&r.words.some(w=>w?.checkText));
 const original=probe||recovered.length||marked?[...exchanges(keyed)]:[];
 for(const p of original)if(probe||p.needsEdit)yield p;
 for(const p of recovered)if(!original.some(q=>q.type===p.type&&q.last===p.last))yield p;
 const seen=new Set();
 for(const view of joined===keyed?[keyed]:[keyed,joined]){
  for(const x of contrasts(view)){
   const first=view[x.first].from,last=view[x.last].to,pivot=view[x.pivot].from;
   if(seen.has(last))continue;
   seen.add(last);
   yield {first,last,pivot,mechanism:x.mechanism,type:'dialogueStory'};
  }
 }
}
// Only skip a short stumble next to an audible repetition. A question,
// unknown fact or disputed term is not a licence to remove evidence.
function stumble(words){
 const token=i=>clean(String(words[i]?.text||'').replace(/['’]s\b/i,''));
 for(let i=0;i<words.length;i++){
  if(!words[i].checkText)continue;
  const first=i;
  while(words[i+1]?.checkText)i++;
  if(i-first>1||!token(i+1)||token(i+1)!==token(i)&&token(i+1)!==token(first-1))return false;
 }
 return true;
}
// Only the confirmed, repeated withdrawal can close this shorter cut.
// Check even the omitted sentences on the original timeline. No estimates,
// edits, private details, interrupted speech or hidden changes of meaning.
function resolvedParts(rows,{first,last,resolution}){
 if(!resolution||!continuous(rows,first,last,true))return;
 const {proof,end}=resolution,all=rows.slice(first,last+1);
 const {verified}=require('./local-director');
 if(all.some(r=>!verified(r)||r.uncertainSpeech||r.checkText||!timedWords(r)||
    r.words.some(w=>unsafe(w)||w.cutSound))||decoderLoop(all)||privacyRisk(rows,{start:rows[first].start,end:rows[last].end}))return;
 // A reported speaker's name can be uncertain, never the explanation
 // itself. End on the preceding complete echo, before the attribution.
 const account=rows.slice(end+1,last+1).flatMap(r=>r.words);
 if(!account[0]?.checkText||account.slice(1).some(w=>w.checkText)||
    !/^[a-z]+ (?:was like|said|told me|told us)\b/.test(clean(account.map(w=>w.text).join(' '))))return;
 const omitted=proof.filter(p=>rows.slice(p.first,p.last+1).some(r=>r.words.some(w=>w.checkText)));
 if(!proof.some(p=>p.mentions&&!omitted.includes(p)))return;
 const parts=[[first,end,0,0]];
 if(omitted.length){
  const a=omitted[0].first,b=omitted.at(-1).last;
  if(omitted.some((p,i)=>i&&p.first!==omitted[i-1].last+1||
       !stumble(rows.slice(p.first,p.last+1).flatMap(r=>r.words)))||
     !ends(rows[a-1])||!ends(rows[b])||rows[a-1].text.includes('?')||
     rows.slice(a,b+1).some(r=>r.text.includes('?'))||rows[b].end-rows[a].start>10)return;
  parts[0][1]=a-1;parts.push([b+1,end,0,0]);
 }
 if(parts.every(([a,b])=>continuous(rows,a,b)&&ends(rows[b])))return parts;
}
function windows(rows,blocked=()=>false){
 const risks=privacyRisks(rows);
 const result=[];
 const hints=require('./call-exchanges').windows(rows);
 for(const {first,last,pivot,type} of matches(rows,true)){
  if(!continuous(rows,first,last,true))continue;
  const kind=type==='unitPrice'?'unit-price':type==='withdrawnPlan'?'withdrawn-plan':'dialogue-story';
  hints.push({start:rows[first].start,end:rows[last].end,peak:rows[pivot].start,kind});
 }
 for(const h of hints)if(!blocked(h)&&!privacyRisk(rows,h,risks))result.push(h);
 return result.sort((a,b)=>a.start-b.start);
}
function* proposals(rows,reviewed=[]){
 const plans=[...matches(rows,false)];
 for(const p of reviewed){
  if(p.kind!=='dialogue-story')continue;
  const first=rows.findIndex(r=>r.start===p.start),pivot=rows.findIndex(r=>r.start===p.peak),last=rows.findIndex(r=>r.end===p.end);
  if(first>=0&&pivot>first&&last>=pivot&&last-first>=2&&
     !plans.some(q=>q.first===first&&q.last===last&&q.type!=='unitPrice'))plans.push({first,pivot,last,type:'dialogueStory'});
 }
 for(const p of plans){
  const {first,pivot,last,mechanism,type,reviewOnly}=p;
  if(p.needsEdit){
   const parts=resolvedParts(rows,p);
   if(parts)yield {type,parts,beat:pivot,name:rows[first].text};
   continue;
  }
  if(!continuous(rows,first,last)||decoderLoop(rows.slice(first,last+1)))continue;
  const plan={type,parts:[[first,last,.16]],beat:pivot,name:rows[first].text};
  if(type!=='dialogueStory'){
   if(type==='unitPrice')plan.reviewOnly=reviewOnly;
   yield plan;continue;
  }
  // Keep the speaker's natural lead-in when a specific question follows it.
  const head=clean(rows[first].text).replace(/^okay (?=(?:do you|did you|you wanna|will you|can we|are we) .{7,})/,''),begin=rows[first].start;
  if(!head||intro.test(head)||pivotOnly.test(head)||!ends(rows[last]))continue;
  const early=rows.slice(first,last+1).flatMap(r=>r.words).filter(w=>w.end-begin<=3).map(w=>clean(w.text)).join(' ');
  if(early.split(' ').length<2||!early.replace(/\b(?:im|i|you|he|she|did|me|this|that|what|what's|why|okay|um|oh|and|is|are|like|it|a|an|not|can|just|so|was|the|they|bro|dude|chat|all|right|really|gonna|guy|guys|here|we|how|yeah|on|to|in|of|with|for)\b/g,'').trim())continue;
  if(!mechanism&&rows[last].text.trim().endsWith('?')&&last===pivot)continue;
  yield plan;
 }
}
module.exports={windows,proposals,continuous};
