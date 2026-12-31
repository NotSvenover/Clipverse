// Xenova/wav2vec2-base-960h, quantized English CTC, Apache-2.0.
const precise=require('node:path').resolve(__dirname,'../data/models/wav2vec2-960h-fp32.onnx');
const file=require('node:path').resolve(__dirname,'../data/models/wav2vec2-960h.onnx');
const digest='cd5040c147381580ed73258143dd8e0c28e800a09e74ee42ee2b3e8cb4d760a3';
let session;
async function load(){
 const full=require('node:fs').existsSync(precise);
 const bytes=await require('node:fs/promises').readFile(full?precise:file);
 const expected=full?'e46614273f03ff4b87923a965e417fa72004825522cb007c9c25633b8475490d':digest;
 if(require('node:crypto').createHash('sha256').update(bytes).digest('hex')!==expected)throw Error('Ongeldig woordmodel');
 const {InferenceSession,Tensor}=require('onnxruntime-node');
 const model=await InferenceSession.create(bytes,{intraOpNumThreads:1,interOpNumThreads:1});
 return require('./window-cache').wordEvidence(async audio=>{
  const {logits}=await model.run({input_values:new Tensor('float32',audio,[1,audio.length])});
  return logits.data;
 });
}
const alphabet="....|ETAONIHSRDLUMWCFGYPBVK'XJQZ";
// An English cardinal can share a visual token with its punctuation. Keep
// its exact spelling on screen and require acoustic evidence for the number
// itself. Scores, codes, currency and decimals cannot be assumed to be cardinals.
const small='ZERO ONE TWO THREE FOUR FIVE SIX SEVEN EIGHT NINE TEN ELEVEN TWELVE THIRTEEN FOURTEEN FIFTEEN SIXTEEN SEVENTEEN EIGHTEEN NINETEEN'.split(' ');
const tens=['','','TWENTY','THIRTY','FORTY','FIFTY','SIXTY','SEVENTY','EIGHTY','NINETY'];
function cardinal(t){
 const digits=t.match(/^(0|[1-9]\d?)[.,?!]?$/)?.[1];
 if(digits===undefined)return;
 const n=Number(digits);
 return small[n]||tens[Math.floor(n/10)]+(n%10?small[n%10]:'');
}
// A year is one visual word, but the voice can say e.g. "twenty fourteen"
// or "two thousand and fourteen". Use the unconstrained acoustic path to
// choose the reading, then make sure the forced alignment agrees on location.
function spokenYear(terms,index,logits,from,to){
 const token=terms[index].match(/^((?:19|20)\d{2})[.,?!]?$/)?.[1];
 if(!token||!index||!/^(?:in|since|until|during|from|by|back|year|january|february|march|april|may|june|july|august|september|october|november|december),?$/i.test(terms[index-1]))return;
 const year=Number(token),n=year%100;
 const rest=n?cardinal(String(n)):'';
 const forms=[(year<2000?'NINETEEN':'TWENTY')+(n===0?'HUNDRED':n<10?'OH':'')+rest];
 if(year>=2000){
  forms.push('TWOTHOUSAND'+rest);
  if(rest)forms.push('TWOTHOUSANDAND'+rest);
 }
 let previous=-1,letters='';
 const times=[],boundaries=new Set([0]);
 for(let i=from;i<to;i++){
  const row=logits.subarray(i*32,i*32+32);
  const id=row.indexOf(Math.max(...row)),repeat=id===previous;
  previous=id;
  if(!id||repeat)continue;
  if(id===4){boundaries.add(letters.length);continue}
  letters+=alphabet[id];
  times.push(i);
 }
 const hits=[];
 for(const word of forms)for(const start of boundaries){
  if(!letters.startsWith(word,start))continue;
  const end=start+word.length;
  // A soft trailing TH can be present in CTC near a date.
  if(!(end===letters.length||boundaries.has(end)||letters.startsWith('TH',end)&&boundaries.has(end+2)))continue;
  hits.push({word,onset:times[start],release:times[end-1]});
 }
 return hits.length===1?hits[0]:undefined;
}
// Viterbi over blank / letter states. Repeated letters require a blank between them.
// Allow free space at either edge so a neighbouring phrase cannot pull the first word forward.
function locate(cue,logits,origin,held=false){
 const terms=cue.text.trim().split(/\s+/);
 const tokens=[],owners=[],numbers=[];
 const from=Math.max(0,Math.floor((cue.start-origin-.28)*50));
 const to=Math.min(logits.length/32,Math.ceil((cue.end-origin+.42)*50));
 if(to<=from||to-from>1200)return;
 for(const [i,t] of terms.entries()){
  const numeric=/\d/.test(t);
  const year=numeric&&spokenYear(terms,i,logits,from,to);
  const word=numeric?(year?.word||cardinal(t)):t.toUpperCase().replace(/’/g,"'").replace(/[^A-Z']/g,'');
  if(!word)return;
  if(numeric)numbers.push({start:tokens.length,end:tokens.length+word.length,year,index:i});
  for(const ch of word){tokens.push(alphabet.indexOf(ch));owners.push(i)}
 }
 if(!tokens.length||tokens.length>240)return;
 if(to-from<tokens.length)return;
 const states=tokens.length*2+1;
 const back=new Uint8Array((to-from)*states);
 const maxima=new Float64Array(to-from);
 let prev=new Float32Array(states).fill(-Infinity),next=prev.slice();
 prev[0]=0;
 let best=-Infinity,last;
 for(let t=from;t<to;t++){
  const base=t*32;
  let max=-Infinity;
  for(let j=0;j<32;j++)max=Math.max(max,logits[base+j]);
  maxima[t-from]=max;
  const blank=Math.max(logits[base],logits[base+4])-max;
  next[0]=0;
  for(let i=1;i<states;i++){
   const k=i>>1;
   let p=i;
   if(prev[i-1]>prev[p])p=i-1;
   if(i%2&&i>1&&tokens[k]!==tokens[k-1]&&prev[i-2]>prev[p])p=i-2;
   back[(t-from)*states+i]=i-p;
   next[i]=prev[p]+(i%2?logits[base+tokens[k]]-max:blank);
  }
  if(next[states-2]>best){best=next[states-2];last=t}
  [prev,next]=[next,prev];
 }
 if(!Number.isFinite(best))return;
 const spans=terms.map(text=>({text,start:Infinity,end:0}));
 const matched=new Set();
 for(let i=states-2,t=last;i>0&&t>=from;t--){
  if(i%2){
   const k=i>>1,span=spans[owners[k]];
   span.start=origin+t*.02;
   span.end=Math.max(span.end,span.start+.045);
   if(logits[t*32+tokens[k]]>=maxima[t-from]-1.5)matched.add(k);
  }
  i-=back[(t-from)*states+i];
 }
 if(matched.size<tokens.length*.60||spans.some(w=>!Number.isFinite(w.start)))return;
 if(held||cue.words?.some(w=>w.estimated)){
  const support=terms.map(()=>0),count=terms.map(()=>0);
  owners.forEach((word,k)=>{count[word]++;if(matched.has(k))support[word]++});
  if(held){
   // A quiet trailing consonant is common in interjections. The opening
   // vowel itself must be supported, not just the two following words.
   if(count.some((n,i)=>support[i]<n*(i ? .6 : .5))||
      ![...matched].some(k=>!owners[k]&&/[AEIOUY]/.test(alphabet[tokens[k]])))return;
  }
  // A sentence match alone cannot promote a previously unsupported
  // syllable to a yellow word. The neighbours may supply the whole score.
  for(const [i,w] of spans.entries()){
   if(cue.words?.[i]?.estimated&&support[i]<count[i]*.6)w.estimated=true;
  }
 }
 for(const {start,end,year,index} of numbers){
  if(year&&(Math.abs(spans[index].start-origin-year.onset*.02)>.08||
      Math.abs(spans[index].end-origin-year.release*.02-.045)>.08))return;
  let support=0;
  for(let i=start;i<end;i++)if(matched.has(i))support++;
  if(support/(end-start)<.65)return;
 }
 // A good sentence score is insufficient evidence for moving a cut. The
 // opening word itself needs local support outside the old time boundary.
 if(Number.isFinite(cue.spokenUntil)&&spans.at(-1).end>cue.spokenUntil){
  const first=owners.indexOf(terms.length-1);
  const supported=[...matched].filter(k=>k>=first).length;
  if(supported<Math.ceil((tokens.length-first)*.6))return;
 }
 if(Number.isFinite(cue.beforeCut)&&spans[0].start<cue.beforeCut){
  const count=owners.indexOf(1);
  if(count<3||[...matched].filter(k=>k<count).length<Math.ceil(.65*count))return;
 }
 for(let i=0;i<spans.length;i++){
  const next=spans[i+1]?.start??cue.end;
  const w=spans[i];
  w.start=Math.max(cue.start,w.start);
  w.end=Math.min(next,cue.end,w.end+.18);
  if(w.end<=w.start)return;
 }
 return spans;
}
const locked=row=>row.manual||row.timing==='manual'||row.locked||row.locks?.captions;
const protectedTiming=cues=>cues.some(r=>locked(r)||r.words?.some(locked));
function canAlign(c){
 return c.language==='en'&&!locked(c)&&!c.words?.some(locked)&&!(c.repetitionDetected&&c.words?.some(w=>w.checkText&&w.estimated))&&
  (c.timing==='estimated'||c.timing==='duration'&&!!c.words?.length);
}
// Keep measured words within the native decoder's four-frame jump.
function refineWords(cue,words,scores,origin){
 if(cue.timing!=='duration')return words;
 let heard;
 if(!words||words.length!==cue.words?.length||words.some((w,i)=>{
  const prior=cue.words[i];
  const delta=Math.abs(prior.start-w.start);
  if(prior.text!==w.text||!Number.isFinite(delta))return true;
  if(delta<=.320001)return false;
  // An estimated edge can include lead-in or trailing silence. Only move
  // it farther if the independent, unconstrained path heard the word and
  // its neighbour at these exact positions in the same decoder pass.
  if(!scores||!Number.isFinite(origin)||!prior.estimated||w.estimated||prior.checkText||delta>.520001||words.length<4||
     i!==0&&i!==words.length-1||cue.beforeCut!=null||cue.spokenUntil!=null)return true;
  heard??=require('./repeated-phrase').decoded(scores,origin,alphabet,cue.start,cue.end);
  return heard.length!==words.length||[i,i===0?1:i-1].some(j=>!(heard[j].confidence>=.82)||
   heard[j].key!==words[j].text.toUpperCase().replace(/[^A-Z']/g,'')||Math.abs(heard[j].start-words[j].start)>.041);
 }))return;
 return words.map((w,i)=>{
  const {estimated,...prior}=cue.words[i];
  return {...prior,...w};
 });
}
async function align(captions,samples,offset=0,signal,single=false,inspect){
 const eligible=c=>canAlign(c)&&c.start>=offset-.01&&c.end<=offset+samples.length/16000+.04;
 const pending=captions.filter(eligible);
 if(!pending.length)return captions;
 const measure=await(session??=load().catch(error=>{session=undefined;throw error}));
 const updated=new Map();
 const neighbour=new Map(captions.map((cue,i)=>[cue,captions[i+1]]));
 while(pending.length){
  signal?.throwIfAborted();
  const first=pending.shift();
  if(first.end-first.start>18)continue;
  const group=[first];
  while(!single&&pending.length&&pending[0].end<=first.start+18)group.push(pending.shift());
  const a=Math.max(0,Math.round((first.start-offset-.55)*16000));
  const audio=samples.slice(a,Math.round((group.at(-1).end-offset+.55)*16000));
  if(audio.length<1600)continue;
  const mean=audio.reduce((s,x)=>s+x,0)/audio.length;
  const sd=Math.sqrt(audio.reduce((s,x)=>s+(x-mean)**2,0)/audio.length+1e-7);
  for(let i=0;i<audio.length;i++)audio[i]=(audio[i]-mean)/sd;
  const scores=await measure(audio,signal),origin=offset+a/16000;
  for(const cue of group){
   const spans=locate(cue,scores,origin)??(Number.isFinite(cue.spokenUntil)?
    locate({...cue,end:cue.spokenUntil,spokenUntil:undefined},scores,origin):undefined);
   const words=refineWords(cue,spans,scores,origin);
   if(words){
    const row={...cue,timing:'aligned',words};
    delete row.gapAfter;
    updated.set(cue,row);
    inspect?.(cue,words,scores,origin,alphabet);
   }
  }
  for(let i=1;i<group.length;i++){
   const previous=group[i-1],row=updated.get(previous);
   if(!row||neighbour.get(previous)!==group[i])continue;
   const gap=require('./repeated-phrase').possibleOmission(row,updated.get(group[i]),scores,origin,alphabet);
   if(gap)row.gapAfter=gap;
  }
 }
 // A loud neighbour can reduce precision in a quantized model. Retry short
 // missed phrases in isolation, keeping the confidence threshold unchanged.
 if(!single){
  const misses=captions.filter(c=>eligible(c)&&!updated.has(c)&&c.end-c.start<8).slice(0,6);
  const retry=await align(misses,samples,offset,signal,true);
  retry.forEach((c,i)=>{if(c!==misses[i])updated.set(misses[i],c)});
 }
 return captions.map(c=>updated.get(c)||c);
}
// Coarse ASR timestamps often put the last spoken word in the next row.
// Use the same acoustic pass for flexible internal boundaries. Never adjust
// native word timing, typed text or source cuts in this pass.
async function alignStory(cues,samples,offset=0,signal,single=false,match=align){
 if(single||protectedTiming(cues)||cues.length<2)return match(cues,samples,offset,signal,single);
 const limit=offset+samples.length/16000;
 const eligible=c=>c?.timing==='estimated'&&c.language==='en'&&c.end<=limit+.04&&c.start>=offset-.01&&
  c.text.trim().split(/\s+/).length>=2&&!c.loopAdjusted&&!c.repetitionDetected;
 const extended=cues.map((c,i)=>{
  const next=cues[i+1];
  if(!eligible(c)||c.beforeCut!=null||c.chapterEnd||next?.chapterStart||c.end-c.start>10||
    (next&&(next.start<c.end-.01||next.speaker!==c.speaker)))return c;
  const through=Math.min(limit,c.end+.55,next&&!eligible(next)?next.start:Infinity);
  return through>c.end+.05?{...c,end:through,spokenUntil:c.end}:c;
 });
 const repeats=new Map(),rapid=new Map();
 const found=await match(extended,samples,offset,signal,false,(c,words,scores,origin)=>{
  const i=extended.indexOf(c);
  if(i<0||!eligible(cues[i]))return;
  const run=require('./repeated-phrase').rapid(c,words,scores,origin,alphabet,locate);
  if(run){rapid.set(i,run);return}
  if(!eligible(cues[i+1])||cues[i+1].speaker!==c.speaker)return;
  const extra=require('./repeated-phrase').repeated({...cues[i],words},cues[i+1],scores,origin,alphabet);
  if(extra)repeats.set(i,extra);
 });
 signal?.throwIfAborted();
 const result=cues.slice();
 for(let i=cues.length-1;i>=0;i--){
  const original=cues[i],change=rapid.get(i),next=result[i+1];
  const row=change&&found[i].timing==='aligned'?{...found[i],...change}:found[i];
  if(row.timing!=='aligned'||original.timing!=='estimated'||extended[i]===original){
   result[i]=extended[i]===original?row:original;
   continue;
  }
  const last=row.words?.at(-1);
  if(!last||last.start<original.start||last.end>extended[i].end+.001)continue;
  const joint=next&&eligible(cues[i+1])&&next.timing==='aligned'&&next.words?.[0];
  const boundary=next?(joint?joint.start:next.start):limit;
  const end=Math.min(Math.max(original.end,last.end),boundary);
  if(end<original.end-.001||last.start>=end-.025)continue;
  const words=row.words.map((w,j)=>j===row.words.length-1?{...w,end:Math.min(w.end,end)}:w);
  if(words.some((w,j)=>w.start<(words[j-1]?.end??original.start)||w.end<=w.start))continue;
  result[i]={...original,...change,end,words,timing:'aligned'};
  delete result[i].gapAfter;
  if(row.gapAfter&&!change&&!repeats.has(i))result[i].gapAfter=row.gapAfter;
  if(next&&joint&&end>next.start)result[i+1]={...next,start:end};
 }
 if(!repeats.size)return result;
 return result.flatMap((c,i)=>{
  const r=repeats.get(i);
  return r&&c.timing==='aligned'&&r.start>c.end&&r.end<=result[i+1].start?[c,r]:[c];
 });
}
// Opt in only at automatic creation, never on a saved edit or sync request.
// The ordinary pass owns all model calls, retry rules and onset decisions.
async function alignAutomatic(cues,samples,offset=0,signal,single=false,inspect,match=align){
 if(protectedTiming(cues))return cues;
 const {heldWordWindows,extendHeldWords}=require('./held-word');
 const {respectSilence}=require('./caption-silence');
 const windows=single?[]:heldWordWindows(cues);
 if(!windows.length){
  const rows=await match(cues,samples,offset,signal,single,inspect);
  signal?.throwIfAborted();
  return respectSilence(rows,samples,offset);
 }
 const inspected=new WeakSet(),proof=[];
 const base=await match(cues,samples,offset,signal,single,(cue,words,scores,origin)=>{
  inspect?.(cue,words,scores,origin);
  if(!ArrayBuffer.isView(scores)||inspected.has(scores)||!Number.isFinite(origin))return;
  inspected.add(scores);
  for(const window of windows){
   // Never join evidence across separate audio batches or retries.
   if(window.start<origin||window.end>origin+scores.length/(50*32)+.03)continue;
   const located=locate(window,scores,origin,true);
   if(located)proof.push({...window,timing:'aligned',words:located});
  }
 });
 signal?.throwIfAborted();
 return respectSilence(extendHeldWords(cues,samples,offset,proof,base),samples,offset);
}
async function alignAutomaticStory(cues,samples,offset=0,signal,single=false){
 if(protectedTiming(cues))return cues;
 return alignStory(cues,samples,offset,signal,single,alignAutomatic);
}
async function repeatBursts(token,samples,signal){
 if(!/^[a-z]{2,10}$/.test(token)||samples.length>4.5*16000)return;
 const end=samples.length/16000;
 const probe={text:token+' '+token,language:'en',start:0,end,timing:'estimated'};
 let result;
 await align([probe],samples,0,signal,true,(_,words,scores,origin)=>{
  result=require('./repeated-phrase').bursts(token,scores,origin,alphabet,end);
 });
 return result;
}
// Only used for a single uninterrupted part of a newly discovered story.
// Consume scores during the existing alignment pass, then check again
// against the final word times in case a retry moved an adjacent cue.
async function alignReactions(cues,samples,offset,signal,match=align){
 const seen=new WeakSet(),found=new Map();
 const aligned=await match(cues,samples,offset,signal,false,(_,__,scores,origin,alphabet)=>{
  if(seen.has(scores))return;
  seen.add(scores);
  for(let i=1;i<cues.length;i++){
   const r=require('./repeated-phrase').reaction(cues[i-1],cues[i],scores,origin,alphabet);
   if(r)found.set(i,r);
  }
 });
 if(!found.size||aligned.length!==cues.length)return aligned;
 return aligned.flatMap((q,i)=>{
  const r=found.get(i),prev=aligned[i-1];
  return r&&!prev.gapAfter&&r.start>=prev.end&&r.end<=q.start&&
   prev.words?.at(-1)?.end<=r.start&&q.words?.[0]?.start>=r.end?[r,q]:[q];
 });
}
module.exports={file,digest,canAlign,refineWords,align,locate,alignStory,alignAutomatic,alignAutomaticStory,alignReactions,repeatBursts};
