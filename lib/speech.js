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

module.exports={detectLanguage,estimateWords};
