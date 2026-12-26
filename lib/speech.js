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
  const second=samples.subarray(i,i+16000);
  if(second.reduce((sum,value)=>sum+value*value,0)>second.length*threshold**2){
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
  const frame=samples.subarray(i,i+frameSize);
  frames.push(Math.sqrt(frame.reduce((sum,value)=>sum+value*value,0)/frameSize));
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
  const frame=samples.subarray(i,Math.min(last,i+320));
  if(frame.reduce((sum,value)=>sum+value*value,0)>=frame.length*.0015**2){
   activeFrames++;
   if(activeFrames>=minFrames)return true;
  }
 }
 return false;
}

function steadyTone(samples){
 const frameSize=1600,measurements=[];
 for(let offset=0;offset+frameSize<=samples.length;offset+=frameSize){
  let energy=0,crossings=0;
  for(let i=offset;i<offset+frameSize;i++){
   energy+=samples[i]**2;
   if(i>offset&&(samples[i]<0)!==(samples[i-1]<0))crossings++;
  }
  if(energy/frameSize>.0015**2)measurements.push({energy,crossings});
 }
 if(measurements.length<10||measurements.length*frameSize<samples.length*.95)return false;
 const first=measurements[0];
 return first.crossings>=8&&measurements.every(frame=>
  Math.abs(frame.crossings-first.crossings)<=1&&Math.abs(frame.energy-first.energy)<first.energy*.02);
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

async function decodeSpeech(samples,language,{detect,decode,onReview=()=>{},onWindow=()=>{},retryLowConfidence=true,signal}){
 const rate=16000;
 const found=[];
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
   for(const cue of best.segments){
    const shift=item=>({...item,start:item.start+offset/rate,end:item.end+offset/rate});
    found.push({...shift(cue),words:cue.words?.map(shift),language:detected,quality:best.confidence});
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

module.exports={audible,speechPass,detectLanguage,estimateWords,assessTranscript,decodeSpeech};
