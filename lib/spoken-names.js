'use strict';
const {timedWords}=require('./short-captions');
const {glossaryWord}=require('./name-review');

const candidate=/\b(?:lazy|lacey|Marlin|Arlon|Jinxie|Chad|I one more|Jason Dewey|Jason the weed|Stable Red Naldo|hi(?:gh)? vi[cs]e|[0-9]+ low in chess|d rank \d+ elo)\b/i;
const contact=/\b(?:tell Laze I|call Said|Said (?:feeds|fed|walks|walked|has|already))\b/;
const charityMatch=/(?:^| )[(“"]?sideman charity match[.!?,…:;"”)]*(?: |$)/i;
const relevant=text=>candidate.test(text)||contact.test(text)||charityMatch.test(text);
const protectedText=x=>!x||x.private||x.protected||x.manual||x.locked||x.locks?.captions||x.timing==='manual'||x.translated||
 x.sensitive||x.privacyReview||x.blocked||x.cutSound||x.repetitionDetected||x.loopAdjusted||x.sourceSpelling;
const usable=(row,source)=>!protectedText(row)&&(!row.sourceId||row.sourceId===source.id)&&
 (!row.language||/^en(?:-|$)/i.test(row.language))&&typeof row.text==='string'&&row.text.length<=2000;

// A channel or explicit source name can establish a spelling. On a group
// channel also require independent mentions in this recording. Never learn
// a global alias from a frequent transcription error.
function evidence(rows,source){
 const creator=String(source.creator||'').trim().replace(/^@/,'');
 const topic=[creator,source.title,source.name].filter(t=>typeof t==='string'&&t.length<=512).join(' ');
 const core=/^core$/i.test(creator);
 let lacy=false,marlon=false,jason=false;
 const lacey=new Set(),mentions=new Set(),ron=new Set();
 let nickname=false;
 const solo=/^jynxzi$/i.test(creator)&&source.platform==='Twitch'&&!/\bchad\b/i.test(topic);
 const direct=solo?new Set(rows.filter(r=>usable(r,source)).map(r=>r.text)):new Set();
 // Keep a person's name whenever a second mention leaves any ambiguity.
 const addresses=[...direct].filter(t=>/^(?:(?:hey|yo),? )?chat\b/i.test(t));
 const audience=addresses.length>=2&&[...direct].filter(t=>/\bchad\b/i.test(t)).length===1;
 if(core)for(const r of rows){
  if(!usable(r,source)||Array.isArray(r.words)&&r.words.some(protectedText))continue;
  const t=r.text;
  if(/\bRon\b/i.test(t))ron.add(t);
  if(/\bLacy\b/.test(t))lacy=true;
  if(/\bMarlon\b/.test(t))marlon=true;
  if(/\bJason ?the ?ween\b/i.test(t))jason=true;
  if(/\b(?:find|found|saw|where['’]s|where is) Lacey\b/i.test(t))lacey.add(t);
  if(/\bJason the weed\b/i.test(t))nickname=true;
  else if(/\bJason\b(?! Dewey)/.test(t))mentions.add(t);
 }
 return {
  core,ron:core&&ron.size>=2,audience,
  sidemen:!/\bsideman\b/i.test(topic),
  jynxzi:/^jynxzi$/i.test(creator)&&!/\bJinxie\b/i.test(topic),
  lacy:!/\b(?:Lacey|Lazy)\b/i.test(topic)&&(/\bLacy(?:Himself)?\b/i.test(topic)||lacy||lacey.size>=2),
  marlon:!/\b(?:Marlin|Arlon|fishing|Nemo)\b/i.test(topic)&&(/\bMarlon\b/i.test(topic)||marlon),
  jason:!/\bJason Dewey\b/i.test(topic)&&(/\bJason ?the ?ween(?:ie)?\b/i.test(topic)||jason||nickname&&mentions.size>=2)
 };
}

// A sideman is also a musician. Only the complete event name in one
// continuous, aligned English utterance supplies the missing spelling.
function namedEvent(cue,words,i){
 if(cue.timing!=='aligned'||!/^en(?:-|$)/i.test(cue.language)||
    cue.quality!==undefined&&!(Number.isFinite(cue.quality)&&cue.quality>=.8))return false;
 const part=words.slice(i,i+3);
 return part.length===3&&charityMatch.test(part.map(w=>w.text).join(' '))&&
  part.every((w,j)=>!w.estimated&&!w.checkText&&!/\s/.test(w.text)&&w.speaker===part[0].speaker&&
   (!j||!w.breakBefore&&w.start-part[j-1].end<=.25));
}

function person(words,i,name){
 const before=words[i-1]?.text||'',after=words[i+1]?.text||'';
 const current=words[i].text,ends=!after||/[.!?…]/.test(current);
 // "lazy" is normally an adjective, even on Lacy's channel.
 if(ends&&/^(?:find|found|where['’]s)$/i.test(before))return true;
 if(ends&&/^is$/i.test(before)&&/^where$/i.test(words[i-2]?.text))return true;
 if(/^(?:hey|yo),?$/i.test(before)&&(ends||current.endsWith(',')))return true;
 if(i===0&&current.endsWith(',')&&/^(?:you|can|did|do|come|stop|look|what|where|why|wait)\b/i.test(after))return true;
 if(/^lazy$/i.test(name))return false;
 return !before&&(ends||current.endsWith(','))||/['’]s\b/.test(current)||ends&&(/,$/.test(before)||
  /^(?:is|it['’]s|saw|see|hear|heard|have|with|fuck|call|ask|tell)$/i.test(before))||
  /^(?:said|asked|told|texted|called|arguing|checking|you|was|is)\b/i.test(after);
}

function repair(cue,names){
 const words=cue.words.slice();
 // The clipped interjection sounds like "I". Only clean the repeated
 // restart on this channel, never a first-person phrase in normal speech.
 if(names.restart&&/^I one more, (?:I['’]m|I swear|I promise|I have|then I|and then)\b/i.test(cue.text)&&
    words[0].end-words[0].start<=.3&&words[1].start-words[0].end>=.08){
  words[0]={...words[0],text:'Aight,'};
  return {...cue,words,text:words.map(w=>w.text).join(' ')};
 }
 if(names.audience&&/^Chad, (?:I['’]m (?:gonna|going to) be honest|let['’]s be honest|what do we think)\b/.test(cue.text)){
  words[0]={...words[0],text:'Chat,'};
  return {...cue,words,text:words.map(w=>w.text).join(' ')};
 }
 // Only standalone introductions on a corroborated group recording.
 // Keep every original word interval, including the pause in a shouted
 // name. A normal sentence about a weed or a colour is not a name.
 if(names.core&&words.length===3&&words.every(w=>w.speaker===words[0].speaker&&w.emphasis==null&&!w.breakBefore)){
  if(names.jason&&/^Jason the weed[.?!]$/i.test(cue.text)){
   words[1]={...words[1],text:'The'};
   words[2]={...words[2],text:'Ween'+cue.text.at(-1)};
   return {...cue,words,text:words.map(w=>w.text).join(' ')};
  }
  if(names.ron&&/^Stable Red Naldo[.?!]$/i.test(cue.text)&&words[2].start-words[1].end<=.15){
   words.splice(1,2,{...words[1],end:words[2].end,text:'Ronaldo'+cue.text.at(-1),
    ...(words[2].checkText?{checkText:true}:{})});
   return {...cue,words,text:words.map(w=>w.text).join(' ')};
  }
 }
 let changed=false;
 for(let i=0;i<words.length;i++){
  const first=words[i],next=words[i+1],name=glossaryWord(first.text);
  let replacement;
  if(names.sidemen&&/^sideman$/i.test(name)&&namedEvent(cue,words,i))replacement='Sidemen';
  if(names.jynxzi&&!first.estimated&&i===1&&/^Jinxie$/i.test(name)&&/^(?:hey|yo),?$/i.test(words[0].text)&&
     person(words,i,name)&&/\?$/.test(cue.text))replacement='Jynxzi';
  if(names.lacy&&/^(?:lazy|Lazy|Lacey)$/.test(name)&&person(words,i,name))replacement='Lacy';
  if(names.marlon&&name==='Marlin'&&person(words,i,name)&&
     !/\b(?:fish|fishing|caught|catch|reel|blue|Nemo)\b/i.test(cue.text))replacement='Marlon';
  if(replacement){
   words[i]={...first,text:first.text.replace(name,replacement)};
  }else{
   // Combine only an uninterrupted name. Keep the entire spoken interval
   // and the review marker, without interpolating any neighbouring words.
   if(!next||next.breakBefore||next.start-first.end>.25||next.end-first.start>1.3||
      first.emphasis!=null||next.emphasis!=null||first.speaker!==next.speaker)continue;
   const tail=glossaryWord(next.text);
   if(names.jason&&first.text==='Jason'&&tail==='Dewey'&&next.text.startsWith(tail))replacement='JasonTheWeen';
   if(names.marlon&&first.text==='him'&&tail==='Arlon'&&next.text.startsWith(tail)&&next.checkText&&
      first.end-first.start<=.12&&/^(?:hear|heard|see|saw)$/i.test(words[i-1]?.text)&&i+2===words.length)replacement='Marlon';
   if(!replacement)continue;
   const joined={...first,text:next.text.replace(tail,replacement),end:next.end};
   if(next.checkText)joined.checkText=true;
   words.splice(i,2,joined);
  }
  changed=true;
 }
 if(!changed)return cue;
 const result={...cue,words,text:words.map(w=>w.text).join(' ')};
 return result.text.length<=2000&&timedWords(result)?result:cue;
}

function streamTerms(cue,{moderator,chess}){
 const words=cue.words.slice();
 let changed=false;
 for(let i=0;i<words.length;i++){
  const w=words[i],next=words[i+1];
  if(chess&&/^low$/i.test(w.text)&&/^\d+$/.test(words[i-1]?.text)&&
    /^in$/i.test(next?.text)&&/^chess\b/i.test(words[i+2]?.text)){
   words[i]={...w,text:'Elo'};changed=true;continue;
  }
  if(!next||next.breakBefore||next.start-w.end>.25||next.end-w.start>1.3||
     w.emphasis!=null||next.emphasis!=null||w.speaker!==next.speaker)continue;
  const pair=w.text+' '+next.text;
  let text;
  if(moderator&&/^hi(?:gh)? vi[cs]e[.,?!]$/i.test(pair)&&
    (i===0||/^(thanks,|title,|hey,|yo,)$/i.test(words[i-1].text)))text='HiVise'+next.text.at(-1);
  if(chess&&/^d rank$/i.test(pair)&&/^\d+$/.test(words[i+2]?.text)&&/^elo\b/i.test(words[i+3]?.text))text='derank';
  if(text){
   words.splice(i,2,{...w,text,end:next.end,...(next.checkText?{checkText:true}:{}),...(next.estimated?{estimated:true}:{})});
   changed=true;
  }
 }
 if(!changed)return cue;
 const result={...cue,words,text:words.map(w=>w.text).join(' ')};
 return timedWords(result)?result:cue;
}
// A name in one of the removed shots may disambiguate a word on either
// side of a call. Never replace the reporting verb ("Ron said ...").
function contactNames(captions,context,source){
 if(source.platform!=='Twitch'||!/^@?lacy$/i.test(source.creator)||!captions.some(c=>contact.test(c?.text)))return {};
 const calls=context.filter(r=>usable(r,source)&&r.quality>=.8&&/\b(?:Laze|FaceTime)\b/.test(r.text)&&
  Array.isArray(r.words)&&!r.words.some(protectedText)&&timedWords(r));
 const laz=new Set(calls.filter(r=>/[, ]Laze[.!?]$/.test(r.text)).map(r=>r.start)).size>=2;
 const when=calls.find(r=>/^FaceTime Saeed[.!]$/.test(r.text)&&r.words?.some(w=>/^Saeed\b/.test(w.text)&&!w.estimated)&&
  captions.some(c=>usable(c,source)&&/\bcall Said\b/.test(c.text)&&c.end<=r.start&&r.start-c.end<12)&&
  calls.some(s=>s.start>=r.end&&s.start-r.end<4&&/^Ready to call Said using FaceTime\?$/i.test(s.text)))?.start;
 return {laz,when};
}
function correct(captions,contextRows,source){
 if(!Array.isArray(captions))return [];
 if(protectedText(source)||!captions.some(c=>relevant(c?.text)))return captions;
 const context=Array.isArray(contextRows)?contextRows:[];
 const {laz,when}=contactNames(captions,context,source);
 const names=evidence(context,source);
 const local=captions.filter(r=>usable(r,source)).map(r=>r.text);
 names.sidemen=names.sidemen&&local.some(t=>charityMatch.test(t));
 names.restart=names.jynxzi&&source.platform==='Twitch'&&local.filter(t=>/^One more[.!]$/i.test(t)).length>=2;
 const chess=local.some(t=>/\bchess\b/i.test(t))&&local.some(t=>/\b\d+ elo\b/i.test(t));
 // HiVise is a moderator on this channel. Require repeated direct address
 // in a chat/title exchange, never change general "high vis" clothing.
 const moderator=/^@?jynxzi$/i.test(source.creator||'')&&local.some(t=>/\b(?:title|chat|mod)\b/i.test(t))&&
  local.filter(t=>/(?:^|, )hi(?:gh)? vi[cs]e[.,?!]/i.test(t)).length>=2;
 if(!names.sidemen&&!names.lacy&&!names.marlon&&!names.jason&&!names.ron&&!names.jynxzi&&!moderator&&!chess&&!laz&&when==null)return captions;
 return captions.map(c=>{
  if(!usable(c,source)||!relevant(c.text)||c.timing==='estimated'||!Number.isFinite(c.start)||
     !Number.isFinite(c.end)||c.start<0||c.end<=c.start||!Array.isArray(c.words)||c.words.length>100||
     c.words.some(w=>protectedText(w)||typeof w.text!=='string'||w.text.length>200)||
     c.words.map(w=>w.text).join(' ')!==c.text||!timedWords(c))return c;
  if(contact.test(c.text)&&(laz||Math.abs(c.start-when)<22)){
   const words=c.words.map((w,i,a)=>{
    if(w.estimated||w.checkText)return w;
    if(laz&&w.text==='Laze'&&a[i-1]?.text==='tell'&&a[i+1]?.text==='I')return {...w,text:'Laz'};
    if(w.text==='Said'&&Math.abs(c.start-when)<22&&
       (a[i-1]?.text==='call'||/^(?:feeds|fed|walks|walked|has|already)$/.test(a[i+1]?.text)))return {...w,text:'Saeed'};
    return w;
   });
   if(words.some((w,i)=>w!==c.words[i]))c={...c,words,text:words.map(w=>w.text).join(' ')};
  }
  const estimated=c.words.some(w=>w.estimated);
  // An estimated "hey" should not veto the separately timed name. Never
  // change or interpolate the uncertain token, or any of its neighbours.
  if(estimated&&names.jynxzi&&c.timing==='duration'&&c.quality>=.8&&
     c.words.slice(1).every(w=>!w.estimated)&&c.words[0]?.estimated)
   return repair(c,{jynxzi:true});
  if(estimated&&!moderator&&!chess)return c;
  return streamTerms(estimated?c:repair(c,names),{moderator,chess});
 });
}
module.exports={correct};
