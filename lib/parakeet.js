'use strict';
const os=require('node:os');
const {verified,present,directory,revision}=require('./parakeet-model');
const {transcript}=require('./duration-transcript');
const profile='parakeet-v3-'+revision.slice(0,8)+'-words3';
const fallbackNote='Lokale woordherkenning niet beschikbaar. Whisper neemt het over.';

function vocabulary(source){
 const vocab=source.trimEnd().split(/\r?\n/).map((line,i)=>{
  const at=line.lastIndexOf(' ');
  if(at<1||line.slice(at+1)!==String(i))throw Error('Onverwachte woordenlijst.');
  return line.slice(0,at);
 });
 if(vocab.length!==8193||vocab.at(-1)!=='<blk>')throw Error('Onvolledige woordenlijst.');
 return vocab;
}
// Greedy joint token / duration prediction. Blank steps consume audio
// without updating either predictor state. Never share them across windows.
async function tokensFor(samples,model,signal){
 signal?.throwIfAborted();
 if(!(samples instanceof Float32Array)||!samples.length||samples.length>24*16000)throw Error('Ongeldig spraakvenster.');
 const infer=()=>predict(samples,model,signal);
 return model.cache?model.cache(samples,infer,signal):infer();
}
async function predict(samples,{Tensor,mel,decoder,encoder,vocab},signal){
 const blank=vocab.length-1;
 const feat=await mel.run({waveforms:new Tensor('float32',samples,[1,samples.length]),
  waveforms_lens:new Tensor('int64',BigInt64Array.of(BigInt(samples.length)),[1])});
 signal?.throwIfAborted();
 const encoded=await encoder.run({audio_signal:feat.features,length:feat.features_lens});
 signal?.throwIfAborted();
 const hidden=encoded.outputs,F=hidden.dims[2],valid=Number(encoded.encoded_lengths.data[0]);
 if(hidden.dims.length!==3||hidden.dims[0]!==1||!Number.isInteger(F)||
    !Number.isInteger(valid)||valid>F||F>302||valid<=0||hidden.dims[1]!==1024||
    hidden.data.length!==F*1024)throw Error('Onverwacht spraakvenster.');
 let frame=0,emitted=0;
 const blankState=()=>new Tensor('float32',new Float32Array(2*640),[2,1,640]);
 const input={encoder_outputs:new Tensor('float32',new Float32Array(1024),[1,1024,1]),
  targets:new Tensor('int32',Int32Array.of(blank),[1,1]),target_length:new Tensor('int32',Int32Array.of(1),[1]),
  input_states_1:blankState(),input_states_2:blankState()};
 const tokens=[],features=hidden.data,vector=input.encoder_outputs.data;
 while(frame<valid){
  signal?.throwIfAborted();
  // Zero-duration emissions keep the same acoustic frame.
  if(!emitted)for(let j=0;j<1024;j++)vector[j]=features[j*F+frame];
  const r=await decoder.run(input);
  signal?.throwIfAborted();
  const v=r.outputs.data;
  if(v.length!==blank+6)throw Error('Onverwachte duurklassen.');
  let id=0,best=blank+1;
  for(let k=1;k<=blank;k++)if(v[k]>v[id])id=k;
  for(let k=best+1;k<v.length;k++)if(v[k]>v[best])best=k;
  if(!Number.isFinite(v[id])||!Number.isFinite(v[best]))throw Error('Ongeldige spraakscore.');
  const jump=best-blank-1;
  if(id!==blank){
   let denominator=0;
   for(let i=0;i<=blank;i++)denominator+=Math.exp(v[i]-v[id]);
   if(!Number.isFinite(denominator))throw Error('Ongeldige spraakscore.');
   tokens.push({sub:vocab[id],step:frame,length:jump,p:1/denominator});
   input.input_states_1=r.output_states_1;
   input.input_states_2=r.output_states_2;
   input.targets.data[0]=id;
   emitted++;
  }
  if(jump>0||id===blank||emitted>=10){frame+=jump||1;emitted=0}
 }
 return tokens;
}
function encoderThreads(settings,live=false,logical=os.availableParallelism()){
 if(!settings||live||settings.gamingMode||settings.mode==='eco'||!Number.isInteger(logical)||
    !Number.isInteger(settings.cpuThreads))return 1;
 // Leave headroom for the UI, downloads, the OS and hyperthreaded siblings.
 return Math.max(1,Math.min(3,settings.cpuThreads,Math.floor(logical/3)));
}
async function load(signal,threads=1){
 const {Tensor,InferenceSession}=require('onnxruntime-node');
 const sessions=[];
 const close=()=>Promise.allSettled(sessions.splice(0).map(async s=>s.release()));
 async function model(name){
  const bytes=await verified(directory,name,signal);
  const session=await InferenceSession.create(bytes,{intraOpNumThreads:name==='encoder-model.int8.onnx'?threads:1,interOpNumThreads:1,
   executionProviders:['cpu'],executionMode:'sequential',graphOptimizationLevel:'all',enableCpuMemArena:false});
  sessions.push(session);
  signal?.throwIfAborted();
  return session;
 }
 try{
  await verified(directory,'config.json',signal);
  const vocab=vocabulary((await verified(directory,'vocab.txt',signal)).toString('utf8'));
  const mel=await model('nemo128.onnx');
  const decoder=await model('decoder_joint-model.int8.onnx');
  const encoder=await model('encoder-model.int8.onnx');
  const cache=require('./window-cache').inferenceCache(2*1024*1024);
  const state={Tensor,mel,decoder,encoder,vocab,cache};
  return {run:async(audio,stop)=>transcript(await tokensFor(audio,state,stop),audio),close};
 }catch(e){await close();throw e}
}
// Serialise model changes as well as work. A mode switch takes effect
// between speech windows, without closing an encoder during inference.
function pool({open=load,free=os.freemem,idle=90000,now=Date.now,threads=()=>1}={}){
 let engine,timer,tail=Promise.resolve(),backoffUntil=0,current;
 const serial=fn=>{
  const result=tail.then(fn);
  tail=result.then(()=>{},()=>{});
  return result;
 };
 const release=async()=>{
  clearTimeout(timer);
  const old=engine;engine=undefined;
  await old?.close();
 };
 const close=()=>serial(release);
 const decode=(audio,signal)=>serial(async()=>{
  signal?.throwIfAborted();
  const desired=threads();
  if(engine&&current!==desired){
   await release();
   signal?.throwIfAborted();
  }
  if(now()<backoffUntil||free()<(engine?1:3)*1024**3)return;
  clearTimeout(timer);
  try{
   engine??=await open(signal,desired);
   current=desired;
   signal?.throwIfAborted();
   const result=await engine.run(audio,signal);
   signal?.throwIfAborted();
   return result;
  }catch(e){
   if(signal?.aborted)throw e;
   await release();
   backoffUntil=now()+60000;
   return;
  }finally{
   if(engine)timer=setTimeout(()=>void close(),idle).unref();
  }
 });
 return {decode,close};
}
function enabled(env=process.env,installed=present){
 if(env.CLIPVERSE_PARAKEET==='0'||env.CLIPVERSE_TEST_RUN&&env.CLIPVERSE_PARAKEET!=='1')return false;
 return installed();
}
let limits=()=>1;
function configure(settings,live){
 limits=()=>encoderThreads(settings(),live());
}
const engine=pool({threads:()=>limits()});
const available=enabled();
function prefer(language,translate=false){
 return available&&!translate&&(language==='en'||language==='auto');
}
function timing(language,base){
 return prefer(language)?profile+':'+limits()+':'+base:base;
}
async function decode(audio,language,retry,translate,signal,warnings,fallback,onNative){
 if(!retry&&language==='en'&&prefer(language,translate)){
  const result=await engine.decode(audio,signal);
  signal?.throwIfAborted();
  if(result){onNative?.();return result}
  if(!warnings.includes(fallbackNote))warnings.push(fallbackNote);
 }
 return fallback();
}
module.exports={configure,encoderThreads,tokensFor,enabled,pool,prefer,decode,timing,fallbackNote,close:engine.close};
