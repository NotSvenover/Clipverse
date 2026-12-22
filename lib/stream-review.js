'use strict';
function looping(text){
 const words=String(text).toLowerCase().match(/[\p{L}\p{N}]+/gu)||[];
 return words.length>=7&&new Set(words).size<=words.length/4;
}
// Check for regularly spaced syllable peaks before shortening a suspected ASR loop.
function rhythmicSpeech(samples,start,end){
 if(!samples)return false;
 const levels=[];
 for(let i=Math.max(0,Math.floor(start*16000));i+320<=Math.min(samples.length,end*16000);i+=320){
  let power=0;
  for(let j=i;j<i+320;j++)power+=samples[j]**2;
  levels.push(Math.sqrt(power/320));
 }
 const high=[...levels].sort((a,b)=>a-b)[Math.floor(levels.length*.8)];
 if(!high||high<.003)return false;
 let prior=-1,run=0,gap=0,quiet=true;
 for(let i=0;i<levels.length;i++){
  if(levels[i]<high*.45)quiet=true;
  if(!quiet||levels[i]<high*.85)continue;
  quiet=false;
  const delta=i-prior;
  if(prior>=0&&delta<5)continue;
  run=prior>=0&&delta<=23&&Math.abs(delta-gap)<=3?run+1:1;
  if(run>=5)return true;
  gap=delta;prior=i;
 }
 return false;
}
function repairRepetition(c,samples,creator=''){
  if(c.manual||c.repetitionDetected)return c;
  if(/^jynxzi$/i.test(creator)&&/^jinxie[,!?]/i.test(c.text)){
   c={...c,text:c.text.replace(/^jinxie/i,'Jynxzi'),words:c.words?.map((w,i)=>i?w:{...w,text:w.text.replace(/^jinxie/i,'Jynxzi')})};
  }
  if(c.timing!=='estimated')return c;
  const text=c.text.replace(/\b([a-z]+)(?:\s+\1\b){5,}/gi,'$1');
  if(c.text===text)return c;
  if(rhythmicSpeech(samples,c.start,c.end))return {...c,repetitionDetected:true};
  const fixed={...c,text,words:undefined,loopAdjusted:true};
  if(samples)fixed.words=require('./speech').estimateWords(fixed,samples)??undefined;
  return fixed;
}
function cleanCues(captions,samples,creator){
 return captions.map(c=>repairRepetition(c,samples,creator)).filter((c,i)=>c.manual||c.repetitionDetected||!looping(captions[i].text));
}
function suspectOutro(captions,duration){
 if(duration<8||!captions.length||captions.some(c=>c.manual||c.timing!=='estimated'))return false;
 return captions.every(c=>/^(?:thanks? (?:you )?for watching|thank you for watching|please subscribe|thanks for listening|subtitles by .+)[.!… ]*$/i.test(c.text.trim()));
}
function streamerTitle(captions,start,end){
 const lines=cleanCues(captions).filter(c=>c.start>=start-.25&&c.end<=end+.25&&c.quality!==null&&!(c.quality<.8))
  .map(c=>c.text.trim().replace(/\s+/g,' '))
  .filter(t=>t.length>=12&&t.length<=48&&/^[^.!?…]+[?!\.]$/u.test(t)&&new Set(t.toLowerCase().split(' ')).size>=3);
 return lines.find(t=>t.endsWith('?'))||lines.find(t=>t.endsWith('!'))||lines[0]||'';
}
module.exports={suspectOutro,repairRepetition,cleanCues,streamerTitle};

// Motion is sampled at 1 Hz, normalized luma differences in [0,1].
// Require sustained play and room for a reaction rather than a single scene cut.
function gameplayMoments(picks,visuals,threshold=0,offset=0){
 if(!visuals?.length)return picks;
 return picks.flatMap(p=>{
  const before=visuals.slice(Math.max(Math.ceil(p.start),Math.floor(p.peak)-7),Math.floor(p.peak)+1);
  const after=visuals.slice(Math.floor(p.peak)+1,Math.min(Math.floor(p.end),Math.floor(p.peak)+5));
  const motion=before.filter(v=>v>=.035).length;
  const response=p.components?.audioChange>=20||p.components?.sustainedAudio||p.components?.emotion>=50||
   p.evidence?.some(e=>e.role==='Vervolg'&&e.time>=offset+p.peak&&e.time<=offset+p.peak+5);
  if(before.length<3||after.length<2||motion<Math.ceil(before.length*.5))return [];
  const score=Math.round(Math.max(0,Math.min(100,p.score*.75+15*motion/before.length+(response?10:0))));
  if(score<threshold)return [];
  return [{...p,score,components:{...p.components,actionSeconds:motion,responseSignal:!!response},
   explanation:(p.explanation||'')+' '+motion+' s beweging voor of op het hoogtepunt. '+(response?'Reactiesignaal gevonden.':'Controleer de afloop.')}];
 }).sort((a,b)=>b.score-a.score);
}
module.exports.gameplayMoments=gameplayMoments;

// Talk and reaction streams can have a nearly static background. Keep the
// existing ad, cut, clarity and ending checks from highlights.inspect.
function reactions(picks,faces,visuals,threshold=0){
 return picks.flatMap(p=>{
  const peak=Math.floor(p.peak),a=Math.max(0,peak-3),b=peak+4;
  const nearby=faces.slice(a,b);
  const visible=nearby.filter(frame=>frame.faces.some(f=>f.score>=.78&&f.h>=.05));
  const active=visible.some(frame=>frame.faces.some(f=>f.lipMotion>7||f.mouthChange>.08));
  const moved=visuals.slice(a,b).filter(x=>x>.004).length;
  const speech=p.captions||[];
  const emphasis=speech.some(c=>c.start<=peak+2&&c.end>=peak-2&&/[?!]|\b(wait|what|no way|insane|actually|crazy|oh|why|never|how|finally|serious)\b/i.test(c.text));
  if(peak-p.start<2||p.end-peak<2||visible.length<3||moved<3||
    !speech.some(c=>c.end<=peak)||!speech.some(c=>c.start>peak)||
    !(p.components.audioChange>=40||p.components.emotion>=55)||!(active||emphasis))return [];
  const score=Math.round(.8*p.score+(active?10:4)+(emphasis?10:0));
  return score>=threshold?[{...p,score,components:{...p.components,responseSignal:true,dialogue:true},
    explanation:p.explanation+' Stemreactie met aanloop en vervolg bij weinig beeldbeweging.'}]:[];
 });
}
module.exports.reactions=reactions;
