const path=require('node:path');
let extractor,anchors,reviewProbe;
const themes=[
 ['surprise','An unexpected revelation changes everything. I cannot believe what just happened.'],
 ['humor','A funny story builds up to a joke and everyone laughs at the punchline.'],
 ['emotion','An emotional personal story about a meaningful success or a painful failure.'],
 ['conflict','An intense disagreement with an unexpected response.'],
 ['gaming','A player wins a difficult game against the final boss.'],
 ['failure','I made a terrible mistake and lost the game.'],
 ['kindness','A kind gesture makes everyone feel loved and grateful.'],
 ['story','Let me tell you the story of what happened when I was young.'],
 ['shock','Everyone is shocked by the disturbing news.'],
 ['reaction','Wow, did you see what just happened?'],
 ['insight','A surprising and useful explanation that teaches something interesting.']
];
const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0);
// The vectors for neighbouring lines overlap, sometimes almost completely.
// Compare the three turns strictly *before* a boundary with the three after it.
// Carry only the previous three vectors across inference batches.
function continuity(){
 const recent=[];
 return (vector,results)=>{
  const index=results.length-1,previous=recent.length===3&&recent.shift();
  if(previous&&index>=4){
   const value=dot(previous,vector);
   if(Number.isFinite(value))results[index-1].priorSimilarity=Math.max(-1,Math.min(1,value));
  }
  recent.push(vector);
 };
}
let accelerated, configuration;
async function analyzeSpeech(segments,onStatus,settings={}){
 const gpu=settings.gpu&&process.platform==='win32'&&process.env.CLIPVERSE_CPU_ONLY!=='1';
 const key=String(gpu)+':'+settings.cpuThreads;
 if(key!==configuration){
  await extractor?.dispose();
  extractor=anchors=reviewProbe=undefined;
  accelerated=gpu;configuration=key;
 }
 const run=()=>analyzeWith(segments,onStatus,settings.cpuThreads,settings.storyReview===true);
 if(!accelerated)return run()
 try{return await run()}
 catch(err){
  if(err.name==='AbortError')throw err
  accelerated=false
  try{await extractor?.dispose()}catch{}
  extractor=anchors=reviewProbe=undefined
  onStatus('GPU-analyse mislukt. Opnieuw proberen op de CPU.')
  return run()
 }
}
async function analyzeWith(segments,onStatus,threads,review){
 if(!segments.length)return [];
 if(!extractor){
  onStatus('Meertalig MiniLM-model laden/downloaden voor semantische transcriptvergelijking.');
  const {pipeline,env}=await import('@huggingface/transformers');env.cacheDir=path.join(__dirname,'..','data','models');
  extractor=await pipeline('feature-extraction','Xenova/paraphrase-multilingual-MiniLM-L12-v2',{dtype:'q8',device:'cpu',session_options:{executionProviders:[accelerated?'dml':'cpu'],intraOpNumThreads:threads}});
  onStatus(accelerated?'Tekstanalyse via DirectML':'Tekstanalyse via CPU');
  anchors=(await extractor(themes.map(t=>t[1]),{pooling:'mean',normalize:true})).tolist();
 }
 onStatus('Transcriptcontext vergelijken met redactionele thema’s; gelijkenis is geen bewezen gebeurtenis.');
 if(review&&!reviewProbe){
  try{
   reviewProbe=await require('./dialogue-signals').initialize(
    async batch=>(await extractor(batch,{pooling:'mean',normalize:true})).tolist(),dot);
  }catch(error){
   if(error.name==='AbortError')throw error;
   onStatus('Gespreksrollen niet beschikbaar. De gewone beoordeling gaat door.');
  }
 }
 const results=[],link=continuity();
 for(let first=0;first<segments.length;first+=16){
  const batch=segments.slice(first,first+16);
  const contexts=batch.map((_,index)=>segments.slice(Math.max(0,first+index-1),first+index+2).map(segment=>segment.text).join(' '));
  const vectors=(await extractor(contexts,{pooling:'mean',normalize:true})).tolist();
  batch.forEach((segment,index)=>{
   const similarities=anchors.map(anchor=>dot(vectors[index],anchor));
   const best=Math.max(...similarities),theme=themes[similarities.indexOf(best)][0];
   results.push({start:segment.start,end:segment.end,score:Math.max(0,Math.min(100,(best-.1)*200)),theme,similarity:best,evidence:contexts[index]});
   // Do not change the stored semantic record, the ranking or old project files.
   const support=review&&reviewProbe?.(vectors[index]);
   if(support)Object.defineProperty(results.at(-1),'support',{value:support});
   link(vectors[index],results);
  });
 }
 // The last vector sees a truncated context to its right.
 if(results.length>=2)delete results.at(-2).priorSimilarity;
 return results;
}
// Separate comparison pass. Do not mix the editorial classes into topic ranking.
async function compareContexts(lines,examples,settings={},signal){
 if(!lines.length)return [];
 if(!extractor)await analyzeSpeech([{text:lines[0]}],()=>{},settings);
 const encode=async texts=>(await extractor(texts,{pooling:'mean',normalize:true})).tolist();
 const refs=await encode(examples),out=[];
 for(let i=0;i<lines.length;i+=8){
  signal?.throwIfAborted();
  const vectors=await encode(lines.slice(i,i+8));
  for(const vector of vectors)out.push(refs.map(ref=>dot(vector,ref)));
 }
 return out;
}
module.exports={analyzeSpeech,dot,compareContexts,continuity};
