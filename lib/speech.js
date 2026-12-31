// The live lane favours tiny and the archive queue favours small. Share
// the local-only loader, never the active decoder or its thread settings.
async function loadWhisper(size,threads){
 const {pipeline,env}=await import('@huggingface/transformers');
 env.cacheDir=require('node:path').resolve(__dirname,'../data/models');
 return pipeline('automatic-speech-recognition','onnx-community/whisper-'+size,{
  device:'cpu',dtype:'q8',local_files_only:true,session_options:{intraOpNumThreads:threads}
 });
}
function estimateCues(segments,samples){
 let estimated=false;
 for(const cue of segments){
  const words=estimateWords(cue,samples);
  if(words){Object.assign(cue,{words,timing:'estimated'});estimated=true;}
 }
 return estimated;
}

// Scan directly in the PCM view, without allocating a subarray per frame.
function energy(samples,start,end){
 let sum=0;
 for(let i=start;i<end;i++)sum+=samples[i]*samples[i];
 return sum;
}

// Whisper predicts a language token immediately after the start token.
async function detectLanguage({model,processor},samples){
 const {Tensor}=await import('@huggingface/transformers');
 const config=model.generation_config;
 const tokens=new Map(Object.entries(config.lang_to_id).map(([name,id])=>[id,name.slice(2,-2)]));
 const suppressed=Array.from({length:model.config.vocab_size},(_,id)=>id).filter(id=>!tokens.has(id));
 // Skip leading silence and use up to 30 seconds from the first speech-sized signal.
 const threshold=.004;
 let offset=0;
 for(let i=0;i<samples.length;i+=16000){
  const end=Math.min(i+16000,samples.length);
  if(energy(samples,i,end)>(end-i)*threshold**2){
   offset=Math.max(0,i-16000);
   break;
  }
 }
 const {input_features}=await processor(samples.subarray(offset,offset+30*16000));
 const start=config.decoder_start_token_id;
 const result=await model.generate({
  input_features,decoder_input_ids:new Tensor('int64',BigInt64Array.of(BigInt(start)),[1,1]),
  max_new_tokens:1,suppress_tokens:suppressed,begin_suppress_tokens:[],
  return_timestamps:false,return_token_timestamps:false,return_dict_in_generate:false
 });
 const language=tokens.get(Number(result.data.at(-1)));
 if(!language)throw Error('Whisper gaf geen geldige spraaktaal terug.');
 return language;
}

function estimateWords(segment,samples){
 const terms=segment.text.trim().split(/\s+/u);
 if(segment.end-segment.start>Math.max(5,terms.length*.85+1.5))return null;
 const frameSize=320;
 const start=Math.round(segment.start*16000),end=Math.min(samples.length,Math.round(segment.end*16000));
 const frames=[];
 for(let i=start;i+frameSize<=end;i+=frameSize){
  frames.push(Math.sqrt(energy(samples,i,i+frameSize)/frameSize));
 }
 const sorted=frames.slice().sort((a,b)=>a-b);
 const threshold=Math.max(.001, (sorted[Math.floor(sorted.length*.8)]??0)*.18);
 const voiced=frames.flatMap((level,i)=>level>=threshold?[i]:[]);
 if(voiced.length<terms.length*3)return null;
 const lengths=terms.map(text=>Math.max(1,text.replace(/[^\p{L}\p{N}]/gu,'').length)**.6);
 const weight=lengths.reduce((sum,length)=>sum+length,0);
 const seconds=frame=>(start+frame*frameSize)/16000;
 const pauses=voiced.flatMap((frame,i)=>i&&frame-voiced[i-1]>=8?[i]:[]);
 const tolerance=Math.max(2,voiced.length/terms.length*.18);
 let consumed=0,first=0;
 const words=terms.map((text,i)=>{
  consumed+=lengths[i];
  const remaining=terms.length-1-i;
  const ideal=remaining?Math.min(voiced.length-remaining,Math.max(first+1,Math.floor(consumed/weight*voiced.length))):voiced.length;
  let boundary=ideal,distance=tolerance;
  if(remaining)for(const pause of pauses){
   if(pause<=first||pause>voiced.length-remaining)continue;
   const diff=Math.abs(pause-ideal);
   if(diff<distance){boundary=pause;distance=diff;}
  }
  const word={text,start:seconds(voiced[first]),end:seconds(voiced[boundary-1]+1)};
  first=boundary;
  return word;
 });
 return words.every((word,i)=>word.end>word.start&&(!i||word.start>=words[i-1].end))?words:null;
}

// An acoustic gate detects near-silence. It cannot reliably distinguish music from speech.
function audible(samples,start=0,end=samples.length/16000,minFrames=1){
 const first=Math.max(0,Math.floor(start*16000)),last=Math.min(samples.length,Math.ceil(end*16000));
 let activeFrames=0;
 for(let i=first;i<last;i+=320){
  const stop=Math.min(last,i+320);
  if(energy(samples,i,stop)>=(stop-i)*.0015**2){
   activeFrames++;
   if(activeFrames>=minFrames)return true;
  }
 }
 return false;
}

function steadyTone(samples){
 const frameSize=1600;
 let count=0,firstEnergy,firstCrossings;
 for(let offset=0;offset+frameSize<=samples.length;offset+=frameSize){
  let energy=0,crossings=0;
  for(let i=offset;i<offset+frameSize;i++){
   energy+=samples[i]**2;
   if(i>offset&&(samples[i]<0)!==(samples[i-1]<0))crossings++;
  }
  if(!(energy/frameSize>.0015**2))continue;
  if(count++===0){firstEnergy=energy;firstCrossings=crossings}
  if(firstCrossings<8||Math.abs(crossings-firstCrossings)>1||
     !(Math.abs(energy-firstEnergy)<firstEnergy*.02))return false;
 }
 return count>=10&&count*frameSize>=samples.length*.95;
}

function assessTranscript(chunks,samples,wordTiming){
 const {timestampedSegments}=require('./short-captions');
 const {segments,omitted}=timestampedSegments(chunks,samples.length/16000);
 const accepted=[],seen=new Map();
 let faults=omitted;
 for(const cue of segments){
  const terms=cue.text.toLowerCase().match(/[\p{L}\p{N}]+/gu)||[];
  const key=terms.join(' ');
  const count=(seen.get(key)||0)+1;
  seen.set(key,count);
  const duration=cue.end-cue.start;
  const previous=accepted.at(-1);
  // Longer cues need signal in multiple 20 ms frames, so one click cannot carry a sentence.
  const minFrames=Math.max(1,Math.min(3,Math.floor(duration/.04)));
  if(!audible(samples,cue.start,cue.end,minFrames)||cue.start<(previous?.end??0)-.025||
   (terms.length>=3&&count>=3)||(!wordTiming&&duration>Math.max(2.5,terms.length*.85+1))){
   faults++;
   continue;
  }
  if(terms.length>=3&&terms.length/duration>8)faults++;
  if(previous&&cue.start<previous.end)cue.start=previous.end;
  if(cue.end>cue.start)accepted.push(cue);
 }
 const observations=accepted.length+faults+(wordTiming?0:1);
 return {segments:accepted,confidence:accepted.length/Math.max(1,observations)};
}

// A duration decoder can confidently finish a clipped syllable as a different
// word. Only inspect an isolated tail or an uncovered, still audible gap.
// Never reconcile whole sentences across a cut or delete either speaker's turn.
function boundaryCandidate(rows,index,cut,samples){
 const left=rows[index-1],right=rows[index];
 const native=c=>c?.timing==='duration'&&c.language==='en'&&c.quality>=.8&&c.words?.length&&!c.manual&&c.speaker==null;
 if(!native(left)||!native(right)||left.chapterEnd||right.chapterStart||right.words.length<2)return;
 const tail=left.words.at(-1),head=right.words[0],gap=head.start-tail.end;
 if(cut-tail.end>1.2||head.start-cut>.4||/\d/u.test(tail.text+head.text)||
   !audible(samples,cut-.05,cut,2)||!audible(samples,cut,cut+.05,2))return;
 const letters=/^\p{L}{4,}$/u;
 const prior=rows[index-2];
 const replace=left.words.length===1&&letters.test(tail.text)&&native(prior)&&!prior.chapterEnd&&!left.chapterStart&&
  /[.!?]$/.test(prior.text)&&!tail.estimated&&!tail.checkText&&cut-tail.start<=1;
 if(!replace&&(gap<.54||gap<.70&&!letters.test(tail.text)))return;
 const before=(replace?prior:left).words.slice(-2),after=right.words.slice(0,2);
 if(before.length!==2||[...before,...after].some(w=>w.checkText||w.estimated))return;
 if(!audible(samples,before[1].end,head.start,6))return;
 return {left,right,before,after,replace};
}

// The probes use one model. Agreement alone is insufficient to change
// polarity or a stated quantity. Digits and contractions are already excluded.
const negation=/^(?:no|not|never|neither|nor|none|cannot|nobody|nothing|nowhere|without)$/i;
const cardinal=/^(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|(?:thir|four|fif|six|seven|eigh|nine)teen|(?:twen|thir|for|fif|six|seven|eigh|nine)ty|hundred|thousand|million|billion|trillion)$/i;
const sensitive=w=>negation.test(w.text)||cardinal.test(w.text);

// Require the same two timed words on each side. Never replace two existing
// words with a single prediction, even when both contexts agree on it.
function boundaryWords(pass,origin,cut,{left,before,after,replace},samples){
 if(!(pass?.confidence>=.8)||!pass.segments?.every(c=>c.timing==='duration'&&c.words?.length&&
   c.speaker==null&&!c.manual&&!c.chapterStart&&!c.chapterEnd))return;
 const words=pass.segments.flatMap(c=>c.words.map(w=>({...w,start:w.start+origin,end:w.end+origin})));
 const key=w=>w.text.toLowerCase().replace(/^[^\p{L}\p{N}+−-]+|[^\p{L}\p{N}%]+$/gu,'');
 const currency=w=>w.text.match(/\p{Sc}/u)?.[0];
 const matches=(a,b)=>!b.estimated&&!b.checkText&&key(a)&&key(a)===key(b)&&
  currency(a)===currency(b)&&
  Math.abs(a.start-b.start)<=.325&&Math.abs(a.end-b.end)<=.325;
 const anchor=(pair,i)=>pair.every((w,j)=>matches(w,words[i+j]));
 for(let i=2;i+2<words.length;i++){
  if(!anchor(before,i-2))continue;
  for(let n=1;n<=(replace?1:2)&&i+n+1<words.length;n++){
   if(!anchor(after,i+n))continue;
   const extra=words.slice(i,i+n),first=extra[0],last=extra.at(-1);
   if(first.start<words[i-1].end||last.end>words[i+n].start)continue;
   if(first.start<before[1].end||last.end>after[0].start||first.start>cut+.08||last.end<cut-.16)continue;
   if(extra.some((w,j)=>sensitive(w)||(/^\p{Lu}/u.test(w.text)&&(j||!/[.!?]$/.test(before[1].text)))))continue;
   if(extra.some((w,j)=>w.estimated||w.checkText||!/^\p{L}+$/u.test(w.text)||w.end-w.start<.12||
     w.end-w.start>1||(j&&w.start<extra[j-1].end)||!audible(samples,w.start,w.end,4)))continue;
   if(new Set([before[1],...extra,after[0]].map(key)).size!==n+2)continue;
   if(replace){
    const old=left.words[0],a=key(old),b=key(first);
    if(sensitive(old)||a===b||b.length<4||!(a.startsWith(b)||b.startsWith(a))||
     Math.min(a.length,b.length)<Math.max(a.length,b.length)/2||
     Math.min(old.end,first.end)-Math.max(old.start,first.start)<.12)continue;
   }
   return extra;
  }
 }
}

async function repairBoundary(rows,index,offset,samples,decode,signal,edge){
 const rate=16000,cut=offset/rate;
 let words,quality=Math.min(edge.left.quality,edge.right.quality);
 // Confirm with a different context before committing any change. Never
 // substitute an estimated Whisper result if the native model is unavailable.
 for(const back of [3,4]){
  signal?.throwIfAborted();
  const start=offset-back*rate;
  let pass;
  try{pass=await decode(samples.subarray(start,start+6*rate),'en',false)}
  catch(error){
   signal?.throwIfAborted();
   if(error?.code==='CLIPVERSE_STORAGE'||error?.name==='AbortError')throw error;
   return;
  }
  signal?.throwIfAborted();
  const heard=boundaryWords(pass,start/rate,cut,edge,samples);
  if(!heard)return;
  if(words&&(words.length!==heard.length||words.some((w,i)=>w.text!==heard[i].text||
    Math.abs(w.start-heard[i].start)>.13||Math.abs(w.end-heard[i].end)>.13)))return;
  words??=heard;
  quality=Math.min(quality,pass.confidence);
 }
 const {left,right,replace}=edge;
 const start=Math.max((replace?rows[index-2]:left).end,words[0].start-.12);
 const end=Math.min(right.words[0].start,words.at(-1).end+.2,Math.max(cut,words.at(-1).end));
 const cue={text:words.map(w=>w.text).join(' '),words,start,end,language:'en',timing:'duration',quality};
 if(start>words[0].start||end<words.at(-1).end)return;
 if(replace)rows[index-1]=cue;
 else rows.splice(index,0,cue);
 right.start=Math.max(right.start,end);
}

async function decodeSpeech(samples,language,{detect,decode,onReview=()=>{},onWindow=()=>{},retryLowConfidence=true,signal}){
 const rate=16000;
 const found=[];
 // At most two six-second probes per 144 s of material (one pair on short clips).
 let checks=retryLowConfidence?Math.ceil(samples.length/(144*rate)):0;
 for(let offset=0;offset<samples.length;){
  signal?.throwIfAborted();
  let end=Math.min(samples.length,offset+24*rate);
  // Prefer a quiet cut in the last two seconds of the window.
  if(end<samples.length){
   for(let cut=end;cut>=end-2*rate;cut-=1600){
    if(!audible(samples,(cut-800)/rate,(cut+800)/rate)){end=cut;break;}
   }
  }
  onWindow(offset,samples.length);
  const audio=samples.subarray(offset,end);
  if(steadyTone(audio)){
   onReview('Een constant geluid is overgeslagen bij de transcriptie.');
  }else if(audible(audio)){
   const detected=language==='auto'?await detect(audio):language;
   signal?.throwIfAborted();
   const primary=await decode(audio,detected,false);
   signal?.throwIfAborted();
   let best=primary;
   if(retryLowConfidence&&primary.confidence<.8&&primary.needsRetry!==false){
    try{
     const retry=await decode(audio,detected,true);
     if(retry.confidence>primary.confidence)best=retry;
    }catch{onReview('Lokale tweede decodeerpoging was niet beschikbaar.');}
    signal?.throwIfAborted();
   }
   if(retryLowConfidence&&best.confidence<.8)onReview('Onzekere transcriptie. Controleer tekst, taal en tijdcodes.');
   const index=found.length;
   for(const cue of best.segments){
    const shift=item=>({...item,start:item.start+offset/rate,end:item.end+offset/rate});
    found.push({...shift(cue),words:cue.words?.map(shift),language:detected,quality:best.confidence});
   }
   if(checks&&offset>=4*rate&&end-offset>=3*rate&&detected==='en'){
    const edge=boundaryCandidate(found,index,offset/rate,samples);
    if(edge){
     checks--;
     await repairBoundary(found,index,offset,samples,decode,signal,edge);
    }
   }
  }
  offset=end;
 }
 return found;
}

// decodeSpeech already cuts audio into <=24 s windows. A bounded pass avoids
// Whisper's additional seek loop. It mutates its processor list per call.
async function speechPass(model,samples,config,signal){
 signal?.throwIfAborted();
 const {LogitsProcessorList}=await import('@huggingface/transformers');
 const processors=new LogitsProcessorList();
 processors.push((ids,logits)=>{signal?.throwIfAborted();return logits});
 signal?.throwIfAborted();
 const result=await model(samples,{max_new_tokens:400,...config,logits_processor:processors});
 signal?.throwIfAborted();
 return result;
}

module.exports={audible,loadWhisper,speechPass,detectLanguage,estimateWords,estimateCues,assessTranscript,decodeSpeech};
