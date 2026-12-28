(function(){
'use strict';
// Only source-scoped evidence may supply a spelling. A repeated ASR guess
// can locate an inconsistency, never establish the spelling by itself.
const captionTools=typeof module==='object'?require('./short-captions'):globalThis.clipverseCaptions;
const letters=s=>s.normalize('NFD').toLowerCase().replace(/\p{M}|[- ’']/gu,'');
const sound=s=>letters(s).replace(/c(?=[eiy])/g,'s').replace(/([b-df-hj-np-tv-z])\1+/g,'$1');
const vowels=s=>s.replace(/[aeiou]/g,'_');
const same=(a,b)=>a.toLowerCase()===b.toLowerCase();
const validRange=x=>Number.isFinite(x?.start)&&x.start>=0&&Number.isFinite(x.end)&&x.end>x.start;
const privateRow=x=>x?.sensitive||x?.privacyReview;
function reviewable(cue,allowManual=false){
 return validRange(cue)&&!privateRow(cue)&&(allowManual||!cue.manual)&&!cue.blocked&&!cue.repetitionDetected&&!cue.loopAdjusted&&
  typeof cue.text==='string'&&cue.text.length<=2000&&Array.isArray(cue.words)&&cue.words.length<=100&&
  cue.words.every(w=>validRange(w)&&!privateRow(w)&&!w.manual&&typeof w.text==='string'&&w.text.length<=200)&&
  cue.words.map(w=>w.text).join(' ')===cue.text&&!!captionTools.timedWords(cue);
}
const retained=(parts,range)=>parts.findIndex(p=>range.start>=p.start&&range.start<p.end);
const origins={title:'Brontitel',creator:'Maker van de bron',glossary:'Eigen woordenlijst'};
const glossaryLimit=128;
function phrase(value){
 if(typeof value!=='string'||value.length>64||/[\r\n]/.test(value))return;
 const normalized=value.trim().replace(/ +/g,' ').normalize('NFC');
 const words=normalized.split(' ');
 if(words.length<=3&&words.every(w=>/^[\p{L}\p{N}][\p{L}\p{N}\p{M}’'-]{0,29}$/u.test(w)&&
    /\p{L}/u.test(w)&&!/[’'-]$/u.test(w)))return normalized;
}
// Only the spelling and an optional exact reading belong in the list.
// Never persist an ASR cue, caption index, time, or a proposed correction.
function glossaryEntries(rows,sourceId){
 if(!Array.isArray(rows)||typeof sourceId!=='string'||!sourceId.trim())throw Error('Geen geldige bron voor de woordenlijst.');
 if(rows.length>glossaryLimit)throw Error('De woordenlijst bevat maximaal 128 namen per bron.');
 const seen=new Set();
 return rows.map(row=>{
  if(privateRow(row)||row?.sourceId!=null&&row.sourceId!==sourceId)throw Error('Controleer de bron van deze naam.');
  const name=phrase(row?.name);
  if(!name)throw Error('Vul een naam van één tot drie woorden in. Gebruik letters, eventueel met cijfers, een koppelteken of een apostrof.');
  const heard=row.heard==null||row.heard===''?'':phrase(row.heard);
  if(heard===undefined)throw Error('Vul bij ‘Herkend als’ één tot drie woorden zonder leestekens in.');
  const key=name.toLowerCase(),alt=heard.toLowerCase();
  if(seen.has(key)||alt&&seen.has(alt))throw Error('Deze naam of spelling staat al in de lijst. Wijzig de bestaande naam.');
  seen.add(key);
  if(alt)seen.add(alt);
  return {name,...(heard&&heard!==name?{heard}:{}),sourceId,userProvided:true};
 });
}
function glossaryWord(text){
 const parsed=typeof text==='string'&&text.length<=200&&token(text);
 return parsed&&phrase(parsed.name)||'';
}
function vocabulary(source,glossary,sourceId){
 const terms=new Map(),index=new Map(),exact=new Map(),starts=new Set();
 function include(raw,basis){
  if(typeof raw!=='string'||raw.length>64)return;
  const name=raw.trim().normalize('NFC');
  const words=name.split(' ');
  if(words.length>3||!words.every(w=>/^\p{L}[\p{L}\p{M}’'-]{0,28}[\p{L}\p{M}]$/u.test(w)&&/\p{Lu}/u.test(w)))return;
  const key=sound(name);
  if(key.length<5)return;
  if(!terms.has(name))terms.set(name,{name,words,key,basis});
 }
 if(Array.isArray(glossary)){
  if(glossary.length>glossaryLimit)return {index,exact};
  const own=glossary.filter(entry=>!privateRow(entry)&&(entry?.verified===true||entry?.userProvided===true)&&
   (entry.sourceId==null||entry.sourceId===sourceId));
  let valid;
  try{valid=glossaryEntries(own,sourceId)}
  catch{return {index,exact}}
  for(const {name,heard} of valid){
   if(heard){
    exact.set(heard,{name,words:name.split(' '),basis:'glossary',exact:true});
    starts.add(heard.split(' ')[0]);
   }
   else include(name,'glossary');
  }
 }
 include(source?.creator,'creator');
 // Only explicit quotations and a two-part possessive are strong enough
 // to extract from a heading. Do not treat Title Case as a list of people.
 const title=source?.title;
 if(typeof title==='string'&&title.length<=512&&!/[<>\\{}\r\n]|:\/\//.test(title)){
  for(const m of title.matchAll(/(?:^|[^\p{L}\p{N}])([\p{Lu}][\p{L}’-]{1,29} \p{Lu}[\p{L}’-]{1,29})['’]s\b/gu))include(m[1],'title');
  for(const m of title.matchAll(/["“]([^"“”]{2,64})["”]/gu))include(m[1],'title');
 }
 for(const t of terms.values()){
  const key=vowels(t.key);
  if(!index.has(key))index.set(key,[]);
  index.get(key).push(t);
 }
 return {index,exact,starts};
}
function token(text){
 const m=/^([“"‘(]*)([\p{L}\p{N}][\p{L}\p{N}\p{M}’'-]*?)(['’]s)?([”"’),.!?:;…]*)$/u.exec(text);
 return m&&{prefix:m[1],name:m[2],suffix:(m[3]||'')+m[4]};
}
function oneVowel(a,b){
 if(a.length!==b.length||a[0]!==b[0]||a.at(-1)!==b.at(-1))return false;
 let changed=0;
 for(let i=0;i<a.length;i++)if(a[i]!==b[i])changed++;
 return changed===1;
}
function proposals(words,{index,exact,starts}){
 const hits=[];
 const parsed=words.map(w=>token(w.text));
 for(let j=0;j<words.length;j++){
  if(!parsed[j])continue;
  const possible=exact.size&&starts.has(parsed[j].name.normalize('NFC'));
  if(!possible&&!/^\p{Lu}/u.test(parsed[j].name))continue;
  let capitalized=true;
  for(let last=j;last<words.length&&last<j+3;last++){
   const end=parsed[last];
   if(!end||last>j&&(end.prefix||parsed[last-1].suffix||words[last].breakBefore||
     words[last].start-words[last-1].end>.22))break;
   capitalized=capitalized&&/^\p{Lu}/u.test(end.name);
   if(!capitalized&&!possible)break;
   const span=words.slice(j,last+1),tokens=parsed.slice(j,last+1).map(w=>w.name);
   const raw=tokens.join(' '),key=sound(raw);
   const direct=possible&&exact.get(raw.normalize('NFC'));
   if(!direct&&(!capitalized||key.length<5))continue;
   const flagged=span.some(w=>w.checkText===true);
   const bucket=capitalized&&key.length>=5?index.get(vowels(key)):undefined;
   const matches=bucket?.filter(t=>t.key===key||flagged&&oneVowel(t.key,key))??[];
   // Explicit pairs are literal, case-sensitive, and never broaden phonetic
   // matching. An independent conflicting spelling still blocks the offer.
   if(direct&&!matches.some(t=>t.name!==direct.name))matches.splice(0,matches.length,direct);
   else if(direct)matches.push(direct);
   if(!matches.length)continue;
   // A correct or ambiguous longer phrase also blocks changing its parts.
   const hit={j,last};
   hits.push(hit);
   if(matches.length!==1)continue;
   const t=matches[0];
   if(!t.exact&&(same(t.name,raw)||!flagged&&(t.key!==key||key.length<7)))continue;
   if(!t.exact&&(t.key!==key||key.length<7)&&span.length===t.words.length&&
      !tokens.some((w,k)=>span[k].checkText===true&&!same(w,t.words[k])))continue;
   if(span.length!==t.words.length&&span.some(w=>w.emphasis!=null))continue;
   const retime=span.length!==t.words.length||tokens.slice(0,-1).some((word,i)=>letters(word).length!==letters(t.words[i]).length);
   const start=span[0].start,stop=span.at(-1).end;
   if(stop-start<t.words.length*.04||words.length-span.length+t.words.length>100)continue;
   const from=span.map(w=>w.text).join(' '),to=parsed[j].prefix+t.name+end.suffix;
   if(to.split(' ').some(w=>w.length>200))continue;
   hit.item={j,count:span.length,start,end:stop,from,to,retime,basis:t.basis,term:t.name,
    evidence:origins[t.basis]+' · '+t.name,
    reason:t.exact?'Zelf opgegeven spelling':t.key===key?'Vergelijkbare uitspraak of woordgrens':'Onzeker woord met één afwijkende klinker'};
  }
 }
 return hits.filter(h=>h.item&&!hits.some(x=>x!==h&&x.j<=h.last&&h.j<=x.last)).map(h=>h.item);
}
// A rare boundary error can produce both initials at the end of one cue
// and a second reading of the same word at the start of the next. Only
// investigate a title-cased neighbour and separately attested model name.
const brandWord=w=>typeof w==='string'&&/^\p{Lu}\p{Ll}{4,28}$/u.test(w);
const modelWord=w=>typeof w==='string'&&/^[A-Z][a-z]{3,15}$/.test(w);
const initials=w=>typeof w==='string'&&/^[A-Z]\.[A-Z]\.$/.test(w);
const sameVoice=(a,b)=>a.speaker===b.speaker&&a.language===b.language;
const modelCue=(c,allowManual=false)=>reviewable(c,allowManual)&&c.timing!=='estimated'&&!c.spokenRepeat;
function needsEvidence(doc){
 if(privateRow(doc)||doc?.locks?.captions||!Array.isArray(doc?.captions)||doc.captions.length>500)return false;
 return doc.captions.some((c,i)=>{
  if(!Array.isArray(c?.words)||c.words.length>100||privateRow(c)||c.words.some(privateRow))return false;
  const last=c.words.at(-1),next=doc.captions[i+1];
  const joined=c.manual&&next?.manual&&c.end===next.start&&
   (last?.estimated||c.timing==='aligned'&&next.timing==='aligned');
  return brandWord(c.words.at(-2)?.text)&&
   (last?.checkText===true&&initials(last.text)||joined&&modelWord(last?.text));
 });
}
function boundary(left,right){
 if(!modelCue(left)||!modelCue(right)||!sameVoice(left,right)||right.words.length<2||
    left.gapAfter||right.gapAfter||right.start<left.end||right.start-left.end>.22)return;
 const brand=left.words.at(-2),tail=left.words.at(-1),head=right.words[0];
 if(!brandWord(brand?.text)||brand.checkText||brand.estimated||tail.checkText!==true||!initials(tail.text)||
    !modelWord(head.text)||tail.start-brand.end>.22||head.start<tail.end||head.start-tail.end>.22||
    head.end>right.words[1].start||head.end<=left.end||head.end-tail.start>1.2||
    [tail,head].some(w=>w.breakBefore||w.estimated||w.emphasis!=null))return;
 return {brand:brand.text,initials:tail.text,first:head.text};
}
// Allow an extra opening vowel in a proper noun, then at most one
// internal vowel difference. A weaker variant needs a close witness too.
function variation(name,word){
 if(!modelWord(word)||name===word)return 0;
 const key=name.toLowerCase(),other=word.toLowerCase();
 const alt=other.length===key.length+1&&/^[aeiou]{2}/.test(other)?other.slice(1):other;
 if(alt===key)return 1;
 if(vowels(alt)!==vowels(key)||!oneVowel(alt,key))return 0;
 return alt===other?1:2;
}
function supported(group,mentions){
 const counts=new Map([[group.first,1]]);
 for(const m of mentions)counts.set(m.word,(counts.get(m.word)||0)+1);
 const repeated=mentions.filter(m=>counts.get(m.word)>1);
 if(counts.get(group.first)>1&&repeated.some(m=>variation(group.name,m.word)===1))return repeated;
}
function discover(cues,parts,terms){
 const groups=[];
 for(const [i,left] of cues.entries()){
  if(!Array.isArray(left?.words)||!initials(left.words.at(-1)?.text))continue;
  const right=cues[i+1],mark=boundary(left,right);
  if(!mark)continue;
  const part=retained(parts,left);
  if(part<0||right.end>parts[part].end)continue;
  const matches=terms.filter(t=>t.brand===mark.brand);
  if(matches.length!==1)continue;
  const t=matches[0];
  if(mark.initials!==t.name[0]+'.'+t.name.at(-1).toUpperCase()+'.'||!variation(t.name,mark.first))continue;
  const mentions=[];
  for(let k=i+2;k<cues.length;k++){
   const cue=cues[k];
   if(cue?.start-left.start>30||cue?.start>=parts[part].end)break;
   if(!modelCue(cue)||cue.start<right.end||!sameVoice(left,cue)||cue.end>parts[part].end)continue;
   for(const [j,w] of cue.words.entries()){
    const word=token(w.text)?.name;
    if(!variation(t.name,word)||w.estimated)continue;
    mentions.push({at:cue.start,j,word});
   }
  }
  // An isolated approximate match is never eligible for replacement.
  const group={...t,...mark,at:left.start,next:right.start};
  const repeated=supported(group,mentions);
  if(repeated&&repeated.length<=100)groups.push({...group,mentions:repeated});
 }
 return groups;
}

// Server only. Use one validated transcript from this analysis. Return
// matching names and locations, never the source lines or neighbouring text.
function sourceEvidence(clip,source,localLines){
 const jobId=clip?.analysisJobId;
 if(!needsEvidence(clip)||!jobId||!clip.id||!source?.id||clip.sourceId!==source.id||
    privateRow(source)||clip.trashedAt||source.temporary||source.trashedAt)return;
 const parts=clip.segments??[clip];
 if(!Array.isArray(parts)||parts.length>24||!parts.every(validRange))return;
 const embedded=source.transcriptJobId===jobId&&Array.isArray(source.transcript);
 const rows=embedded?source.transcript:localLines?.(source);
 if(!Array.isArray(rows)||!rows.length||rows.length>25000||
    rows.some(c=>!validRange(c)||c.sourceId!=null&&c.sourceId!==source.id||
       (!embedded||c.transcriptOrigin)&&c.transcriptOrigin?.jobId!==jobId))return;
 const privacy=require('./privacy-cues');
 if(privacy.privacyRisk(clip.captions,clip))return;
 const risks=privacy.privacyRisks(rows);
 if(privacy.privacyRisk(rows,clip,risks))return;
 const brands=new Set(clip.captions.map(c=>Array.isArray(c?.words)?c.words.at(-2)?.text:null).filter(brandWord));
 const terms=new Map(),local=[];
 for(const cue of rows){
  if(retained(parts,cue)>=0){local.push(cue);continue}
  if(!Array.isArray(cue.words)||!cue.words.some(w=>brands.has(w?.text))||!modelCue(cue)||
     privacy.privacyRisk(rows,cue,risks)||parts.some(p=>cue.end>p.start&&cue.start<p.end))continue;
  for(let j=1;j<cue.words.length;j++){
   const prev=cue.words[j-1],w=cue.words[j],name=token(w.text)?.name;
   if(!brands.has(prev.text)||!modelWord(name)||w.breakBefore||w.start-prev.end>.22||
      w.estimated||prev.estimated||w.checkText||prev.checkText)continue;
   terms.set(prev.text+' '+name,{brand:prev.text,name,start:prev.start,end:w.end,basis:'transcript'});
  }
 }
 if(!terms.size||local.length>500)return;
 const models=discover(local,parts,[...terms.values()]);
 if(models.length&&models.length<=16)return {sourceId:source.id,clipId:clip.id,analysisJobId:jobId,models};
}

// Reconcile the original occurrences against the mounted timeline. Recognition
// and the editor can use different word clocks. Match cue, position and exact
// spelling, then use the current word times. A confirmed spelling can keep its
// place in the original group, but a manual cue can never be edited here.
function mountedMentions(captions,parts,part,i,group){
 const left=captions[i],right=captions[i+1],matches=[];
 for(const m of group.mentions){
  if(!Number.isInteger(m?.j)||m.j<0||!variation(group.name,m.word)||!Number.isFinite(m.at)||
     m.at<right.end||m.at-group.at>30)continue;
  const k=captions.findIndex(c=>c?.start===m.at),cue=captions[k];
  if(k<=i+1||!modelCue(cue,true)||!sameVoice(left,cue)||cue.end>parts[part].end||retained(parts,cue)!==part)continue;
  const w=cue.words[m.j],text=w&&token(w.text);
  if(!text||w.estimated||text.name!==(cue.manual?group.name:m.word))continue;
  matches.push({...m,k,w,text,done:cue.manual});
 }
 return supported(group,matches);
}
// Match a bounded local speech measurement to the exact saved pair. Never
// import source text or let a stale clock move an edited cue or a cut.
function measuredPair(doc,context,i,part,group){
 const saved=context.savedClip??doc,e=context.modelEvidence,clock=e?.clock;
 const {times}=clock??{};
 if(!clock||group.basis!=='transcript'||clock.i!==i||clock.at!==group.at||
    clock.revision!==saved?.revision||!Number.isSafeInteger(clock.revision)||
    doc.revision!=null&&clock.revision!==doc.revision||
    saved.id!==context.clipId||saved.sourceId!==context.sourceId||
    saved.analysisJobId!==context.analysisJobId||privateRow(saved)||saved.locks?.captions||
    saved.trashedAt||!Array.isArray(saved.captions)||!Array.isArray(times)||times.length>32)return;
 const left=doc.captions[i],right=doc.captions[i+1],p=(saved.segments??[saved])[part];
 const kept=(doc.segments??[doc])[part];
 if(!p||kept.start!==p.start||kept.end!==p.end||
    JSON.stringify([left,right])!==JSON.stringify(saved.captions?.slice(i,i+2))||
    left.language!=='en'||left.translated||right.translated||right.end-left.start>8)return;
 const prior=left.words.concat(right.words.slice(1)),j=left.words.length-1;
 if(!Array.isArray(times[j])||!Array.isArray(times[j+1])||times[j+1][0]-times[j][1]>.22||
    times.length!==prior.length||prior.some((w,k)=>{
  const pair=times[k];
  if(!Array.isArray(pair)||pair.length!==2||!pair.every(Number.isFinite))return true;
  const [a,b]=pair;
  if(a<left.start||b>right.end||b<=a||k>0&&a<times[k-1][1])return true;
  if(k===j)return a<w.start-.16||a>right.words[0].end||
   Math.abs(b-right.words[0].end)>.3||b-a>1.2;
  return w.estimated||w.checkText||Math.abs(a-w.start)>.42||Math.abs(b-w.end)>.48;
 }))return;
 return times;
}
function modelOffers(doc,context,parts,terms){
 const {sourceId,clipId,analysisJobId,modelEvidence:e}=context;
 const {captions}=doc;
 const named=[...terms.values()].flat().filter(t=>t.words.length===2&&brandWord(t.words[0])&&modelWord(t.words[1]))
  .map(t=>({brand:t.words[0],name:t.words[1],basis:t.basis}));
 const known=analysisJobId&&clipId&&e?.sourceId===sourceId&&e.clipId===clipId&&e.analysisJobId===analysisJobId&&
  (!doc.analysisJobId||doc.analysisJobId===analysisJobId)&&Array.isArray(e.models)&&e.models.length<=16?e.models:[];
 const groups=known.filter(t=>t?.basis==='transcript');
 for(const group of named.length?discover(captions,parts,named):[]){
  if(!known.some(t=>t?.brand===group.brand))groups.push(group);
 }
 const offers=[];
 for(const g of groups){
  if(!brandWord(g?.brand)||!modelWord(g.name)||!initials(g.initials)||!variation(g.name,g.first)||
     !Array.isArray(g.mentions)||g.mentions.length>100||!g.mentions.length||privateRow(g)||
     named.some(t=>t.brand===g.brand&&t.name!==g.name)||
     g.basis==='transcript'&&(!validRange(g)||parts.some(p=>g.start<p.end&&g.end>p.start)))continue;
  const i=captions.findIndex(c=>c?.start===g.at),left=captions[i],right=captions[i+1];
  if(!modelCue(left,true)||!modelCue(right,true))continue;
  const part=retained(parts,left),p=parts[part];
  if(!p||right.end>p.end||!sameVoice(left,right))continue;
  const mark=boundary(left,right);
  const merged=left.manual&&right.manual&&left.words.at(-2)?.text===g.brand&&left.words.at(-1)?.text===g.name&&
   (left.words.at(-1).estimated||left.timing==='aligned'&&right.timing==='aligned')&&left.end===right.start;
  if(!merged&&(!mark||mark.brand!==g.brand||mark.initials!==g.initials||mark.first!==g.first||right.start!==g.next))continue;
  const mentions=mountedMentions(captions,parts,part,i,g);
  if(!mentions)continue;
  const explicit=named.find(t=>t.brand===g.brand&&t.name===g.name);
  const basis=explicit?.basis??g.basis;
  const evidence=(origins[basis]||'Spraakherkenning op '+g.start.toFixed(2).replace('.',',')+' s')+' · '+g.brand+' '+g.name;
  function offer(item,index){
   const cue=captions[index];
   if(cue.text.length-item.from.length+item.to.length>2000||item.end>p.end||item.start<p.start)return;
   const record={...item,i:index,part,sourceId,basis,evidence,term:g.brand+' '+g.name};
   const stamp=JSON.stringify([sourceId,clipId,analysisJobId,doc.revision,p.start,p.end,g,record,left,right,cue]);
   offers.push({...record,stamp});
  }
  if(!merged&&left.text.length-g.initials.length+g.name.length<=2000){
   const j=left.words.length-1,times=measuredPair(doc,context,i,part,g);
   const [start,end]=times?.[j]??[left.words[j].start,right.words[0].end];
   offer({j,count:2,start,end,...(times?{clock:JSON.stringify(times)}:{}),
    from:g.initials+' '+g.first,to:g.name,retime:!times,join:true,reason:'Eén naam op de grens van twee regels?'},i);
  }
  for(const {j,k,w,text,done} of mentions){
   if(done)continue;
   offer({j,count:1,start:w.start,end:w.end,from:w.text,to:text.prefix+g.name+text.suffix,
    retime:false,reason:'Dezelfde naam met een andere spelling?'},k);
  }
 }
 return offers;
}
function suggestions(doc,context){
 const {sourceId,source,clipId,glossary}=context||{};
 if(typeof captionTools?.timedWords!=='function'||typeof sourceId!=='string'||!sourceId.trim()||
    source&&source.id!==sourceId||doc?.sourceId!=null&&doc.sourceId!==sourceId||
    doc?.id!=null&&clipId!=null&&doc.id!==clipId||
    privateRow(doc)||privateRow(source)||doc?.locks?.captions||!Array.isArray(doc?.captions)||doc.captions.length>500)return [];
 const parts=doc.segments??[doc];
 if(!Array.isArray(parts)||parts.length>24||!parts.every(validRange))return [];
 const terms=vocabulary(source,glossary,sourceId);
 const items=needsEvidence(doc)?modelOffers(doc,context,parts,terms.index):[];
 const hasModels=items.length>0;
 if(terms.index.size||terms.exact.size)for(const [i,cue] of doc.captions.entries()){
  if(!reviewable(cue))continue;
  for(const item of proposals(cue.words,terms)){
   // Match the exact segment chosen by short-captions.auditionWindow.
   const part=parts.findIndex(p=>item.start>=p.start&&item.start<p.end);
   if(part<0||item.end>parts[part].end||cue.text.length-item.from.length+item.to.length>2000)continue;
   const stamp=JSON.stringify([sourceId,clipId,doc.revision,i,part,parts[part].start,parts[part].end,
    cue.start,cue.end,cue.text,cue.words.slice(item.j,item.j+item.count),item]);
   items.push({...item,i,part,sourceId,stamp});
  }
 }
 items.sort((a,b)=>a.part-b.part||a.start-b.start);
 if(!hasModels)return items;
 // Do not choose between conflicting evidence for an overlapping word.
 const conflicts=new Set();
 let furthest;
 for(const item of items){
  if(furthest?.part===item.part&&item.start<furthest.end){
   conflicts.add(furthest);conflicts.add(item);
   if(item.end<=furthest.end)continue;
  }
  furthest=item;
 }
 return items.filter(item=>!conflicts.has(item));
}
// Only call from an explicit confirmation. Derive the replacement anew;
// never trust text, indexes or timecodes sent back by a button.
function apply(doc,context,proposal){
 if(!proposal||typeof proposal.stamp!=='string')return null;
 const item=suggestions(doc,context).find(x=>x.stamp===proposal.stamp&&Object.keys(x).every(k=>x[k]===proposal[k]));
 if(!item)return null;
 const cue=doc.captions[item.i],words=cue.words.slice(),span=words.slice(item.j,item.j+item.count);
 if(item.join){
  const after=doc.captions[item.i+1],remaining=after.words.slice(1);
  words[item.j]={text:item.to,start:item.start,end:item.end,estimated:true};
  const left={...cue,end:item.end,manual:true,words,text:words.map(w=>w.text).join(' ')};
  const right={...after,start:item.end,manual:true,words:remaining,text:remaining.map(w=>w.text).join(' ')};
  if(item.clock){
   const times=JSON.parse(item.clock);
   const retimed=(w,k)=>({...w,start:times[k][0],end:times[k][1]});
   left.words=words.map(retimed);
   delete left.words[item.j].estimated;
   right.words=remaining.map((w,k)=>retimed(w,left.words.length+k));
   left.end=right.start=right.words[0].start;
   left.timing=right.timing='aligned';
  }
  if(!captionTools.timedWords(left)||!captionTools.timedWords(right))return null;
  const captions=doc.captions.slice();
  captions.splice(item.i,2,left,right);
  return captions;
 }
 const tokens=item.to.split(' '),sameCount=tokens.length===span.length;
 const step=(item.end-item.start)/tokens.length;
 const changed=tokens.map((text,k)=>{
  const word=sameCount?{...span[k],text}:{text,start:item.start+k*step,end:k===tokens.length-1?item.end:item.start+(k+1)*step};
  if(!k&&span[0].breakBefore)word.breakBefore=true;
  if(item.retime)word.estimated=true;
  if(!sameCount||text!==span[k].text)delete word.checkText;
  return word;
 });
 words.splice(item.j,item.count,...changed);
 const next={...cue,manual:true,words,text:words.map(w=>w.text).join(' ')};
 if(!captionTools.timedWords(next))return null;
 const captions=doc.captions.slice();
 captions[item.i]=next;
 return captions;
}
const api={suggestions,apply,needsEvidence,glossaryEntries,glossaryWord};
if(typeof module==='object')module.exports={...api,sourceEvidence};
else globalThis.clipverseNameReview=api;
})();
