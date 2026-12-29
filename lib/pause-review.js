'use strict';
const {validated}=require('../public/cut-order');
const {timedWords}=require('./short-captions');
const media=require('./media');

const rate=16000,block=rate/100,limit=8;
const unsafe='Deze montage heeft extra lagen of volgpunten. Kort de pauze handmatig in.';
const uncertain='Geen duidelijke, stille pauze tussen twee zinnen gevonden. De montage blijft gelijk.';
const continuation=/^(?:because|so that|actually|except|unless|but|and|or|which|until|that means|then|in fact|i mean|to be clear|my (?:god|gosh)|omdat|zodat|maar|en|of|want|dus|tenzij|totdat|dat betekent|dan|mijn god)\b/i;
const fragment=/\b(?:because|but|and|or|unless|if|to|waiting for|omdat|maar|en|of|als|want|tenzij|dus)[.!]$/i;
const question=/^(?:what|when|who|why|where|how|waarom|hoe|wie|wat|waar|wanneer|(?:did|do|can|will|could|would|have) (?:you|i|he|she|they|we)|(?:kun|kan|wil|heb|ben|ga) (?:jij|je|ik))\b/i;
const held=/^(?:oh+|o+h?|my|gosh|wow|uh+|um+|eh+|ah+|no+|nee+|ja+|yes+|what|wait|wacht|oh my|oh mijn)[.!\s]+$/i;
function reliable(row){
 const words=row.words,aligned=row.timing==='aligned';
 const scored=Number.isFinite(row.quality)&&row.quality>=.8&&row.quality<=1;
 // Older English CTC alignments have no row score. They must pass tighter
 // word checks here and a longer local voice check in each boundary word.
 const unscored=aligned&&!Object.hasOwn(row,'quality')&&row.language==='en';
 return (row.timing==='duration'||aligned)&&(scored||unscored)&&
  (!row.language||['en','nl'].includes(row.language))&&
  (row.confidence===undefined||Number.isFinite(row.confidence)&&row.confidence>=.8&&row.confidence<=1)&&
  !row.manual&&!row.estimated&&!row.blocked&&!row.sensitive&&!row.privacyReview&&!row.uncertainSpeech&&
  !row.laugh&&!row.gapAfter&&!row.checkText&&!row.sparse&&!row.loopAdjusted&&!row.spokenRepeat&&!row.translated&&
  !row.repetitionDetected&&Array.isArray(words)&&words.length<=(unscored?24:100)&&
  words.every(w=>w&&typeof w.text==='string'&&w.text.trim()&&!w.manual&&!w.blocked&&!w.checkText&&
    !w.estimated&&!w.sensitive&&!w.laugh&&
    (w.confidence===undefined||Number.isFinite(w.confidence)&&w.confidence>=.8&&w.confidence<=1))&&!!timedWords(row)&&
  (!unscored||words.length>=2&&words.at(-1).end-words[0].start>=.4)&&
  words[0].start>=row.start&&words.at(-1).end<=row.end&&words[0].start-row.start<=.3&&row.end-words.at(-1).end<=.3&&
  words.every((w,i)=>w.end-w.start>=.04-1e-8&&w.end-w.start<=(unscored?1.5:2)&&
   (!i||w.start>=words[i-1].end&&w.start-words[i-1].end<=(unscored ? .45 : .9)));
}
// Only adjacent, measured turns in the same source part are candidates.
// A gap in a transcript is never evidence of silence.
function candidates(clip,source){
 const parts=validated(clip.segments,clip.start,clip.end,clip),rows=clip.captions;
 if(!parts||parts.length>=24)return {message:'Voor een nieuwe knip is ruimte nodig op de tijdlijn.'};
 if(!source?.file||!source.media?.audio||!Number.isFinite(source.media.duration)||
    source.media.duration<clip.end||source.media.streams?.audioCount>1)
  return {message:'Geen eenduidig brongeluid beschikbaar voor de controle.'};
 if(Object.values(clip.locks??{}).some(Boolean))return {message:'De montage is beschermd bij Versies.'};
 if(clip.layers?.length||clip.sourceAudio||clip.tracking||clip.stageTrack||clip.cutaway||clip.editorial||
    clip.hookEnabled!==false&&clip.hook&&(clip.titleStart>0||clip.titleEnd!=null)||
    (clip.speed??1)!==1||clip.frameLayers?.shots&&!Array.isArray(clip.frameLayers.shots))return {message:unsafe};
 if(clip.sensitive||clip.privacyReview||clip.unresolved||clip.uncertainSpeech||!Array.isArray(rows)||rows.length<2||rows.length>500||
    rows.some(r=>!r||typeof r.text!=='string'||!Number.isFinite(r.start)||!Number.isFinite(r.end)||r.start<0||r.end<=r.start))
  return {message:'Voor pauzes zijn betrouwbare woordtijden nodig.'};
 const captions=rows.slice().sort((a,b)=>a.start-b.start);
 const gaps=[];
 for(const [part,p] of parts.entries()){
  const marks=captions.filter(r=>r.start<p.end&&r.end>p.start);
  if(marks.some((r,i)=>i&&r.start<marks[i-1].end-.001))continue;
  for(let i=1;i<marks.length;i++){
   const left=marks[i-1],right=marks[i],a=left.end,b=right.start;
   if(left.start<p.start||right.end>p.end||b-a<1.5||b-a>8||!reliable(left)||!reliable(right))continue;
   const text=left.text.trim();
   if(!/[.!]$/.test(text)||/[?…]|\.\./u.test(text)||question.test(text)||fragment.test(text)||
      held.test(text)||continuation.test(right.text.trim())||
      !/^[\p{L}\p{N}]/u.test(right.text.trim())||
      left.speaker!=null&&left.speaker===right.speaker||clip.peak>=a&&clip.peak<=b)continue;
   if(clip.frameLayers?.shots?.some(s=>!s||!Number.isFinite(s.start)||!Number.isFinite(s.end)||
      s.start>=a&&s.start<=b||s.end>=a&&s.end<=b))continue;
   const from=Math.ceil(Math.max(left.start,a-.9)*100),to=Math.floor(Math.min(right.end,b+.9)*100);
   if(a-from/100<.10||to/100-b<.10)continue;
   gaps.push({part,a,b,from,to,left,right});
  }
 }
 return {gaps};
}

// Native mono or stereo only. Do not mix channels or fill timestamp holes with
// synthetic silence. Check the decoded frame clock against the returned PCM.
async function decode(file,gap,signal){
 const ticks=gap.to-gap.from,duration=String(ticks/100);
 const {data,log}=await media.run(['-xerror','-ss',String(gap.from/100),'-i',file,'-t',duration,
  '-map','0:a:0','-vn','-af','aresample=16000,atrim=duration='+duration+',ashowinfo',
  '-ar',String(rate),'-f','f32le','pipe:1'],undefined,ticks*block*8,undefined,signal);
 let samples=0,channels;
 for(const frame of log.matchAll(/Parsed_ashowinfo_\d+ [^\r\n]*?\bpts:(-?\d+)\b.*?\bchannels:(\d+) .*?\brate:16000 nb_samples:(\d+)/g)){
  channels??=Number(frame[2]);
  if(channels>2||channels<1||+frame[2]!==channels||Math.abs(+frame[1]-samples)>2)return;
  samples+=Number(frame[3]);
 }
 if(samples!==ticks*block||data.length!==samples*channels*4)return;
 return energies(data,channels);
}
function energies(data,channels){
 const values=[];
 for(let i=0;i<data.length;){
  let left=0,right=0;
  for(let j=0;j<block;j++){
   left+=data.readFloatLE(i)**2;i+=4;
   if(channels===2){right+=data.readFloatLE(i)**2;i+=4}
  }
  values.push(Math.max(left,right)/block);
 }
 return values;
}
function anchored(row,word,from,values){
 const begin=Math.max(0,Math.ceil(word.start*100)-from),stop=Math.min(values.length,Math.floor(word.end*100)-from);
 const voice=10**(-36/10),required=row.quality===undefined?6:3;
 let run=0;
 for(let i=begin;i<stop;i++){
  run=values[i]>voice?run+1:0;
  if(run>=required)return true;
 }
 return false;
}
function proposal(gap,values){
 const {part,a,b,from,to}=gap;
 if(values?.length!==to-from||values.some(v=>!Number.isFinite(v)||v<0))return;
 const quiet=10**(-43/10);
 // Require audible anchors on both sides. A silent track, a mid-pause
 // interruption on either channel or sustained low speech gets no proposal.
 const first=Math.ceil(a*100)-from,last=Math.floor(b*100)-from;
 if(!anchored(gap.left,gap.left.words.at(-1),from,values)||!anchored(gap.right,gap.right.words[0],from,values))return;
 let left=first+30,right=last-30;
 if(values.slice(left,right).some(v=>v>=quiet))return;
 while(left>0&&values[left-1]<quiet)left--;
 while(right<values.length&&values[right]<quiet)right++;
 if(Math.min(last,right)-Math.max(first,left)<150)return;
 const start=Math.max(left+from+30,Math.ceil(a*100)+18),end=Math.min(right+from-30,Math.floor(b*100)-18);
 if(end-start<=85)return;
 const center=values.slice(start-from,end-from);
 if(center.reduce((sum,v)=>sum+v,0)/center.length>1e-5)return;
 return {part,start:start/100,end:end/100};
}
async function review(clip,source,signal,read=decode){
 const {gaps,message}=candidates(clip,source);
 if(message)return {proposals:[],message};
 const proposals=[];
 for(const gap of gaps.slice(0,limit)){
  signal?.throwIfAborted();
  const values=await read(source.file,gap,signal);
  signal?.throwIfAborted();
  const suggestion=proposal(gap,values);
  if(suggestion)proposals.push(suggestion);
 }
 return {proposals,message:proposals.length?'':uncertain,limited:gaps.length>limit};
}

function register(app,{get,enqueue}){
 app.post('/api/clips/:id/pause-review',async(req,res)=>{
  res.set('Cache-Control','no-store');
  const clip=get(req.params.id,'clip');
  if(!clip||clip.trashedAt)return res.sendStatus(404);
  const {id,revision,sourceId}=clip,source=get(sourceId,'source');
  const stale=()=>res.status(409).json({error:'De clip is gewijzigd. Vraag een nieuw voorstel aan.'});
  if(!Number.isSafeInteger(revision)||revision!==req.body?.revision||!source||source.trashedAt)return stale();
  const controller=new AbortController();
  res.on('close',()=>controller.abort());
  try{
   const result=await enqueue(()=>review(clip,source,controller.signal));
   if(controller.signal.aborted)return;
   const current=get(id,'clip'),latest=get(sourceId,'source');
   if(current?.revision!==revision||current.trashedAt||current.sourceId!==sourceId||
      !latest||latest.trashedAt||latest.file!==source.file)return stale();
   res.json({id,revision,...result});
  }catch{
   if(!controller.signal.aborted)res.status(422).json({error:'Het brongeluid kon niet worden gecontroleerd. De montage blijft gelijk.'});
  }
 });
}
module.exports={register,review,energies};
