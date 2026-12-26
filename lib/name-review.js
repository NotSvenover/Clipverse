(function(){
'use strict';
// Review is derived from the current edit. This file must never add names
// from another clip, an ASR repetition, a previous suggestion or a URL.
const captionTools=typeof module==='object'?require('./short-captions'):globalThis.clipverseCaptions;
const letters=s=>s.normalize('NFD').toLowerCase().replace(/\p{M}|[- ’']/gu,'');
const sound=s=>letters(s).replace(/c(?=[eiy])/g,'s').replace(/([b-df-hj-np-tv-z])\1+/g,'$1');
const vowels=s=>s.replace(/[aeiou]/g,'_');
const same=(a,b)=>a.toLowerCase()===b.toLowerCase();
const validRange=x=>Number.isFinite(x?.start)&&x.start>=0&&Number.isFinite(x.end)&&x.end>x.start;
const origins={title:'Brontitel',creator:'Maker van de bron',glossary:'Eigen woordenlijst'};
function vocabulary(source,glossary,sourceId){
 const terms=new Map();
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
  if(glossary.length>128)return new Map();
  for(const entry of glossary){
   if(entry?.verified!==true&&entry?.userProvided!==true)continue;
   if(entry.sourceId!=null&&entry.sourceId!==sourceId)continue;
   include(entry.name,'glossary');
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
 const index=new Map();
 for(const t of terms.values()){
  const key=vowels(t.key);
  if(!index.has(key))index.set(key,[]);
  index.get(key).push(t);
 }
 return index;
}
function token(text){
 const m=/^([“"‘(]*)(\p{L}[\p{L}\p{M}’'-]*?)(['’]s)?([”"’),.!?:;…]*)$/u.exec(text);
 return m&&{prefix:m[1],name:m[2],suffix:(m[3]||'')+m[4]};
}
function oneVowel(a,b){
 if(a.length!==b.length||a[0]!==b[0]||a.at(-1)!==b.at(-1))return false;
 let changed=0;
 for(let i=0;i<a.length;i++)if(a[i]!==b[i])changed++;
 return changed===1;
}
function proposals(words,terms){
 const hits=[];
 const parsed=words.map(w=>token(w.text));
 for(let j=0;j<words.length;j++){
  if(!parsed[j]||!/^\p{Lu}/u.test(parsed[j].name))continue;
  for(let last=j;last<words.length&&last<j+3;last++){
   const end=parsed[last];
   if(!end||last>j&&(end.prefix||parsed[last-1].suffix||words[last].breakBefore||
     words[last].start-words[last-1].end>.22||!/^\p{Lu}/u.test(end.name)))break;
   const span=words.slice(j,last+1),tokens=parsed.slice(j,last+1).map(w=>w.name);
   const raw=tokens.join(' '),key=sound(raw);
   if(key.length<5)continue;
   const flagged=span.some(w=>w.checkText===true);
   const bucket=terms.get(vowels(key));
   if(!bucket)continue;
   const matches=bucket.filter(t=>t.key===key||flagged&&oneVowel(t.key,key));
   if(!matches.length)continue;
   // A correct or ambiguous longer phrase also blocks changing its parts.
   const hit={j,last};
   hits.push(hit);
   if(matches.length!==1)continue;
   const t=matches[0];
   if(same(t.name,raw)||!flagged&&(t.key!==key||key.length<7))continue;
   if((t.key!==key||key.length<7)&&span.length===t.words.length&&
      !tokens.some((w,k)=>span[k].checkText===true&&!same(w,t.words[k])))continue;
   if(span.length!==t.words.length&&span.some(w=>w.emphasis!=null))continue;
   const retime=span.length!==t.words.length||tokens.slice(0,-1).some((word,i)=>letters(word).length!==letters(t.words[i]).length);
   const start=span[0].start,stop=span.at(-1).end;
   if(stop-start<t.words.length*.04||words.length-span.length+t.words.length>100)continue;
   const from=span.map(w=>w.text).join(' '),to=parsed[j].prefix+t.name+end.suffix;
   if(to.split(' ').some(w=>w.length>200))continue;
   hit.item={j,count:span.length,start,end:stop,from,to,retime,basis:t.basis,
    evidence:origins[t.basis]+' · '+t.name,
    reason:t.key===key?'Vergelijkbare uitspraak of woordgrens':'Onzeker woord met één afwijkende klinker'};
  }
 }
 return hits.filter(h=>h.item&&!hits.some(x=>x!==h&&x.j<=h.last&&h.j<=x.last)).map(h=>h.item);
}
function suggestions(doc,context){
 const {sourceId,source,clipId,glossary}=context||{};
 if(typeof captionTools?.timedWords!=='function'||typeof sourceId!=='string'||!sourceId.trim()||
    source&&source.id!==sourceId||doc?.sourceId!=null&&doc.sourceId!==sourceId||
    doc?.id!=null&&clipId!=null&&doc.id!==clipId||
    doc?.locks?.captions||!Array.isArray(doc?.captions)||doc.captions.length>500)return [];
 const parts=doc.segments??[doc];
 if(!Array.isArray(parts)||parts.length>24||!parts.every(validRange))return [];
 const terms=vocabulary(source,glossary,sourceId);
 if(!terms.size)return [];
 const items=[];
 for(const [i,cue] of doc.captions.entries()){
  if(!validRange(cue)||cue.manual||cue.blocked||cue.repetitionDetected||cue.loopAdjusted||
     typeof cue.text!=='string'||cue.text.length>2000||!Array.isArray(cue.words)||cue.words.length>100||
     !cue.words.every(w=>validRange(w)&&!w.manual&&typeof w.text==='string'&&w.text.length<=200)||
     cue.words.map(w=>w.text).join(' ')!==cue.text||!captionTools.timedWords(cue))continue;
  for(const item of proposals(cue.words,terms)){
   // Match the exact segment chosen by short-captions.auditionWindow.
   const part=parts.findIndex(p=>item.start>=p.start&&item.start<p.end);
   if(part<0||item.end>parts[part].end||cue.text.length-item.from.length+item.to.length>2000)continue;
   const stamp=JSON.stringify([sourceId,clipId,doc.revision,i,part,parts[part].start,parts[part].end,
    cue.start,cue.end,cue.text,cue.words.slice(item.j,item.j+item.count),item]);
   items.push({...item,i,part,sourceId,stamp});
  }
 }
 return items.sort((a,b)=>a.part-b.part||a.start-b.start);
}
// Only call from an explicit confirmation. Derive the replacement anew;
// never trust text, indexes or timecodes sent back by a button.
function apply(doc,context,proposal){
 if(!proposal||typeof proposal.stamp!=='string')return null;
 const item=suggestions(doc,context).find(x=>x.stamp===proposal.stamp&&Object.keys(x).every(k=>x[k]===proposal[k]));
 if(!item)return null;
 const cue=doc.captions[item.i],words=cue.words.slice(),span=words.slice(item.j,item.j+item.count);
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
const api={suggestions,apply};
if(typeof module==='object')module.exports=api;
else globalThis.clipverseNameReview=api;
})();
