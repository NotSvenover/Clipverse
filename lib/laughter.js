const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const file=path.resolve(__dirname,'../data/models/yamnet.onnx');
const digest='844ee869ca5426d12c6aa1876280c40099487bda74827da1ccbeeaffbe7143dd';
let session;
async function open(){
 const bytes=await fs.promises.readFile(file);
 if(crypto.createHash('sha256').update(bytes).digest('hex')!==digest)throw Error('YAMNet checksum');
 return require('onnxruntime-node').InferenceSession.create(bytes,{intraOpNumThreads:1,interOpNumThreads:1});
}
// Indices from TensorFlow's research/audioset/yamnet/yamnet_class_map.csv.
// Each class is a sound cue, never evidence of contact or who made a sound.
function acousticFrame(time,data,base){
 const row={
  hands:data[base+56],clapping:data[base+58],smack:data[base+461],
  shout:data[base+6],yell:data[base+9],scream:data[base+11],gasp:data[base+39],
  music:data[base+132],gunshot:data[base+421],noise:data[base+507],static:data[base+509]
 };
 for(const name of Object.keys(row)){
  const score=row[name];
  if(!Number.isFinite(score)||score<0||score>1)return null;
  row[name]=Math.round(score*1000)/1000;
 }
 row.time=time;
 return row;
}
async function scan(samples,signal,speechWindows,acousticWindows=null){
 if(!fs.existsSync(file))return null;
 const ort=require('onnxruntime-node'),model=await(session??=open());
 const events=[];
 // Only expose a complete optional pass. A failed batch must not leave
 // apparently usable partial evidence or change speech / laughter handling.
 let acoustic=Array.isArray(acousticWindows)&&acousticWindows!==speechWindows?[]:null;
 // YAMNet windows every 480 ms, with 975 ms of waveform per complete frame.
 const hop=7680,step=hop*32;
 for(let a=0;a<samples.length;a+=step){
  signal?.throwIfAborted();
  const part=samples.subarray(a,a+step+15600-hop);
  const {output_0:{data,dims}}=await model.run({waveform:new ort.Tensor('float32',part,[part.length])});
  if(dims[1]!==521)throw Error('Onverwacht formaat van de geluidsanalyse.');
  for(let i=0;i<Math.min(32,dims[0]);i++){
   const time=(a+i*hop)/16000+.48;
   const score=Math.max(...data.subarray(i*521+13,i*521+19));
   // Use the scores already computed by the same YAMNet pass. Speech,
   // conversation and narration are cues to listen again, never words.
   if(speechWindows&&time<samples.length/16000){
    const base=i*521;
    const speech=Math.max(data[base],data[base+2],data[base+3]);
    if(Number.isFinite(speech))speechWindows.push({time,score:+speech.toFixed(3)});
   }
   if(acoustic&&a+(i+1)*hop<samples.length){
    const row=acousticFrame(time,data,i*521);
    if(row)acoustic.push(row);
    else acoustic=null;
   }
   if(score>=.1&&time<samples.length/16000)events.push({time,score:+score.toFixed(3)});
  }
 }
 if(acoustic&&!signal?.aborted)for(const row of acoustic)acousticWindows.push(row);
 return events;
}
// Require a cluster following speech. A single loud sound is insufficient.
function onsetCut(line,samples){
 if(!samples||line.timing!=='estimated')return line.start;
 let quiet=0;
 for(let i=0;i<36;i++){
  const a=Math.round(line.start*16000)+i*320;
  if(a+320>samples.length)break;
  let power=0;
  for(let j=a;j<a+320;j++)power+=samples[j]**2;
  if(power/320<.00032)quiet++;
  else{
   if(quiet>=4&&i-quiet>=4)return line.start+(i-2)*.02;
   quiet=0;
  }
 }
 return line.start;
}
function align(cue,start){
 if(cue.timing!=='estimated'||cue.start>=start||cue.end<=start||start-cue.start>.75)return cue;
 const shift=t=>start+(t-cue.start)*(cue.end-start)/(cue.end-cue.start);
 return {...cue,start,words:cue.words?.map(w=>({...w,start:shift(w.start),end:shift(w.end)}))};
}
function moments(events,segments,duration,samples){
 const groups=[];
 for(const hit of events||[]){
  if(hit.score<.1)continue;
  if(!groups.length||hit.time-groups.at(-1).at(-1).time>1.55)groups.push([]);
  groups.at(-1).push(hit);
 }
 const out=[];
 for(const group of groups){
  const best=group.reduce((a,b)=>a.score>b.score?a:b);
  if(best.score<.26||group.length<2||group.at(-1).time-group[0].time>10)continue;
  const onset=group[0].time;
  const before=segments.filter(s=>s.start<onset-.35&&s.end>=onset-4&&s.start>=onset-13&&s.text.trim().split(/\s+/).length>=3);
  const line=before.at(-1);
  if(!line||line.end>onset+3)continue;
  // Start with the line that triggered the reaction, skipping earlier introductions.
  const start=onsetCut(line,samples);
  if(onset-start>4)continue;
  const next=segments.find(s=>s.start>group.at(-1).time+.5);
  const end=Math.min(duration,next?.start??duration,Math.max(line.end+.4,group.at(-1).time+1.65,best.time+2.2));
  if(end-start<8||best.time-start<2||end-best.time<1.6||segments.some(s=>s.start<end-.1&&s.end>end+.1))continue;
  const captions=segments.filter(s=>s.end>start&&s.start<end);
  if(captions.some(s=>s!==line&&s.start<start-.2)||captions.some(s=>/\b(?:subscribe|sponsored|promo code|discount code)\b/i.test(s.text)))continue;
  const score=Math.round(72+Math.min(16,best.score*26)+Math.min(8,group.length));
  out.push({start,end,laughCut:true,peak:best.time,score,captions:captions.map(c=>align(c,start)),categories:['Funny','Reaction'],
   components:{laughter:best.score,responseSignal:true},quoteKey:captions.map(s=>s.text).join(' ').toLowerCase(),
   explanation:'Spraak gevolgd door mogelijk gelach ('+group.length+' meetpunten). Controleer de grap en de afloop.'});
 }
 return out.sort((a,b)=>b.score-a.score);
}
function decorate(title,clip){
 const score=clip.components?.laughter||0;
 if(!title||score<.5)return title;
 if(title.length<=30&&/\b(?:seriously|what just happened|no way|are you kidding)\b/i.test(title)&&!/\p{Extended_Pictographic}/u.test(title))return title+' 😂';
 return title;
}
function reward(pick,reactions){
 const match=reactions.find(r=>pick.start<=r.start+.15&&pick.end>=r.end-.15&&Math.abs(pick.peak-r.peak)<6);
 if(!match)return pick;
 return {...pick,score:Math.min(100,pick.score+Math.round(match.components.laughter*12)),
  components:{...pick.components,laughter:match.components.laughter,responseSignal:true},
  missing:pick.missing?.filter(x=>x!=='akoestische lachdetectie'),
  explanation:pick.explanation+' Mogelijk gelach na de uitspraak.'};
}
module.exports={scan,digest,moments,decorate,align,reward};
