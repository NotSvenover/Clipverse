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
 return require('onnxruntime-node').InferenceSession.create(bytes,{intraOpNumThreads:1,interOpNumThreads:1});
}
const alphabet="....|ETAONIHSRDLUMWCFGYPBVK'XJQZ";
// Viterbi over blank / letter states. Repeated letters require a blank between them.
// Allow free space at either edge so a neighbouring phrase cannot pull the first word forward.
function locate(cue,logits,origin){
 const terms=cue.text.trim().split(/\s+/);
 const tokens=[],owners=[];
 for(const [i,t] of terms.entries()){
  if(/\d/.test(t))return;
  const word=t.toUpperCase().replace(/’/g,"'").replace(/[^A-Z']/g,'');
  if(!word)return;
  for(const ch of word){tokens.push(alphabet.indexOf(ch));owners.push(i)}
 }
 if(!tokens.length||tokens.length>240)return;
 const from=Math.max(0,Math.floor((cue.start-origin-.28)*50));
 const to=Math.min(logits.length/32,Math.ceil((cue.end-origin+.42)*50));
 if(to-from<tokens.length||to-from>1200)return;
 const states=tokens.length*2+1;
 const back=new Uint8Array((to-from)*states);
 let prev=new Float32Array(states).fill(-Infinity),next=prev.slice();
 prev[0]=0;
 let best=-Infinity,last;
 for(let t=from;t<to;t++){
  const base=t*32;
  let max=-Infinity;
  for(let j=0;j<32;j++)max=Math.max(max,logits[base+j]);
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
   const frame=logits.subarray(t*32,t*32+32);
   if(frame[tokens[k]]>=Math.max(...frame)-1.5)matched.add(k);
  }
  i-=back[(t-from)*states+i];
 }
 if(matched.size<tokens.length*.60||spans.some(w=>!Number.isFinite(w.start)))return;
 // A good sentence score is insufficient evidence for moving a cut. The
 // opening word itself needs local support outside the old time boundary.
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
async function align(captions,samples,offset=0,signal,single=false){
 const eligible=c=>c.language==='en'&&!c.manual&&c.timing==='estimated'&&c.start>=offset-.01&&c.end<=offset+samples.length/16000+.04;
 const pending=captions.filter(eligible);
 if(!pending.length)return captions;
 const model=await(session??=load().catch(error=>{session=undefined;throw error}));
 const updated=new Map();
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
  const Tensor=require('onnxruntime-node').Tensor;
  const {logits}=await model.run({input_values:new Tensor('float32',audio,[1,audio.length])});
  for(const cue of group){
   const words=locate(cue,logits.data,offset+a/16000);
   if(words)updated.set(cue,{...cue,timing:'aligned',words});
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
module.exports={file,digest,align,locate};
