'use strict';
// Imported captions can be fluent but only have a clock per line. A second
// local listen is limited to the selected continuous audio, never the VOD.
// No invented word splits, no unconfirmed transcription over a saved edit.
const native=require('./parakeet');
const {timedWords}=require('./short-captions');
const {decodeSpeech}=require('./speech');
const rate=16000;
const tokens=text=>text.toLowerCase().replace(/['’]/g,'').match(/[a-z0-9]+/g)||[];
const protect=x=>x.manual||x.locked||x.locks?.captions||x.timing==='manual'||x.translated||x.cutSound||
 x.sensitive||x.privacyReview||x.blocked||x.wordsPerGroup||
 x.repetitionDetected||x.spokenRepeat||x.loopAdjusted||x.sourceSpelling||x.speaker!=null||x.breakBefore||x.emphasis!=null;
const uncertain=q=>q.timing==='estimated'||!timedWords(q)||q.words.some(w=>w.estimated);

function needsClock(rows){
 if(!rows.length||rows.length>180||rows.some(r=>protect(r)||r.words?.some(protect)||r.language!=='en'||
   r.chapterStart||r.chapterEnd||r.beforeCut!=null||r.spokenUntil!=null||r.gapAfter||r.timing==='duration'))return false;
 return rows.some(uncertain);
}

// An order-preserving match must span the conversation. A similar phrase
// in another scene must not supply a clock for this one.
function agrees(old,heard){
 const terms=rows=>rows.flatMap(r=>tokens(r.text).map(value=>({value,start:r.start,end:r.end})));
 const a=terms(old),b=terms(heard);
 if(a.length<4||b.length<4||a.length>960||b.length>960||
    Math.abs(a[0].start-b[0].start)>1||Math.abs(a.at(-1).end-b.at(-1).end)>1)return false;
 const matches=new Uint16Array(b.length+1),left=new Set(),right=new Set();
 for(const x of a){
  let previous=0;
  for(let i=1;i<=b.length;i++){
   const y=b[i-1],last=matches[i];
   const same=x.value===y.value&&x.start<y.end+.45&&y.start<x.end+.45;
   matches[i]=Math.max(last,matches[i-1],same?previous+1:0);
   if(same){left.add(x);right.add(y)}
   previous=last;
  }
 }
 if(matches[b.length]<Math.max(a.length,b.length)*.7)return false;
 for(const [list,matched] of [[a,left],[b,right]]){
  // Keep the setup and reply. Guard against dropping the middle of a
  // longer clip to improve the measured fraction.
  if(!list.slice(0,4).some(t=>matched.has(t))||!list.slice(-4).some(t=>matched.has(t)))return false;
  let run=0;
  for(const item of list){
   run=matched.has(item)?0:run+1;
   if(run>=8)return false;
  }
 }
 return true;
}

async function listen(samples,signal){
 // Do not load Whisper a second time on machines without a native clock.
 if(!native.prefer('en'))return;
 const unavailable=()=>{throw Error('Geen lokale woordtijden beschikbaar.')};
 return decodeSpeech(samples,'en',{signal,retryLowConfidence:false,
  decode:(audio,lang,retry)=>native.decode(audio,lang,retry,false,signal,[],unavailable)});
}
async function recover(rows,samples,offset,signal,read=listen){
 signal?.throwIfAborted();
 if(!needsClock(rows)||!Number.isFinite(offset)||!(samples instanceof Float32Array)||
    samples.length<rate||samples.length>180*rate)return rows;
 const limit=offset+samples.length/rate;
 if(rows.some(q=>q.start<offset-.02||q.end>limit+.04))return rows;
 try{
  const fresh=await read(samples,signal);
  signal?.throwIfAborted();
  if(!fresh?.length||fresh.some((q,i)=>q.timing!=='duration'||q.language!=='en'||q.quality<.65||
   !Number.isFinite(q.quality)||!Number.isFinite(q.start)||!Number.isFinite(q.end)||q.start<0||q.end>samples.length/rate+.005||q.end<=q.start||
   q.start<(fresh[i-1]?.end??0)-.001||uncertain(q)))return rows;
  const shift=x=>({...x,start:offset+x.start,end:offset+x.end});
  const timed=fresh.map(r=>({...shift(r),words:r.words.map(shift)}));
  if(!agrees(rows,timed))return rows;
  return timed;
 }catch(error){
  signal?.throwIfAborted();
  if(error.code==='CLIPVERSE_STORAGE')throw error;
  return rows;
 }
}
module.exports={recover,needsClock,agrees};
