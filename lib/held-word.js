'use strict';

const {timedWords}=require('./short-captions');
const {audible}=require('./speech');
const rate=16000;
const opening=/^(?:o+h+|a+h+|u+h+|wow|woah|whoa|he+y+|ye+a+h+|no+|yo+|ya+y+)$/i;
const blocked=r=>!r||r.manual||r.timing==='manual'||r.locked||r.locks?.captions||r.beforeCut!=null||
 r.sensitive||r.privacyReview||r.checkText||r.estimated||
 r.blocked||r.uncertainSpeech||r.overlap||r.music||r.chat||r.laugh||r.gapAfter||r.loopAdjusted||
 r.repetitionDetected||r.sparse||r.translated||r.chapterEnd||r.chapterStart;
function trusted(row,timing){
 return !blocked(row)&&row.language==='en'&&row.timing===timing&&
  Number.isFinite(row.start)&&row.start>=0&&Number.isFinite(row.end)&&row.end>row.start&&
  typeof row.text==='string'&&Array.isArray(row.words)&&row.words.length&&
  [...row.words].every(w=>!blocked(w)&&typeof w.text==='string'&&w.start>=row.start&&w.end<=row.end)&&
  timedWords(row);
}

// Two isolated words must belong to one unfinished reaction. A third
// independently located word anchors the end. Single vowels are too easy
// to confuse with a tone or a different speaker entering after a pause.
function candidates(cues){
 const out=[];
 if(!Array.isArray(cues))return out;
 for(let i=0;i+2<cues.length;i++){
  const first=cues[i];
  if(typeof first?.text!=='string'||!opening.test(first.text))continue;
  const group=[first,cues[i+1],cues[i+2]];
  if(group.some((r,j)=>!trusted(r,'duration')||!Number.isFinite(r.quality)||r.quality<.9||r.quality>1||
    r.speaker!==first.speaker||(j&&group[j-1].end>r.start)))continue;
  const [,second,last]=group;
  if(first.words.length!==1||second.words.length!==1||!/^[a-z]{1,4}$/i.test(second.text)||
     cues[i-1]?.end>first.start||cues[i+3]?.start<last.end)continue;
  const words=group.map(r=>r.words[0]);
  if(!/^[a-z]{2,}[!?,.]?$/i.test(words[2].text))continue;
  if(words.slice(0,2).some((w,j)=>w.end-w.start<.07||w.end-w.start>.45||
   words[j+1].start-w.end<.42||words[j+1].start-w.end>2.25))continue;
  const end=Math.min(last.end,words[2].end+.16);
  if(end-first.start>5)continue;
  out.push({i,words,window:{start:first.start,end,text:words.map(w=>w.text).join(' '),language:'en',timing:'estimated'}});
 }
 // Competing windows must never overwrite the same word.
 return out.filter((p,j)=>!(out[j-1]?.i>=p.i-1||out[j+1]?.i<=p.i+1));
}

// Locate these copies on the existing CTC scores. Do not send the original
// measured or manual captions through a second pass.
function heldWordWindows(cues){return candidates(cues).map(x=>x.window)}

function level(audio,from,length){
 let power=0;
 for(let i=from;i<from+length;i++)power+=audio[i]**2;
 return 10*Math.log10(power/length+1e-12);
}

// 40 ms frames, 20 ms hop. Follow a local maximum of normalized
// autocorrelation in the voice range. Never jump to a new pitch track.
function periodicity(audio,from,prior){
 const stop=from+640;
 let score=0,period=0,priorValue=0,older=0;
 for(let lag=38;lag<=228;lag++){
  let num=0,den=0;
  for(let i=from+lag;i<stop;i++){
   const a=audio[i],b=audio[i-lag];
   num+=a*b;
   den+=a*a+b*b;
  }
  const value=2*num/(den+1e-12);
  if(priorValue>=value&&priorValue>older&&priorValue>.48&&(!prior||Math.abs((lag-1)/prior-1)<.15)&&
    (!period||priorValue>score+.09)){
   score=priorValue;
   period=lag-1;
  }
  older=priorValue;
  priorValue=value;
 }
 return {score,period};
}

function quantile(values,fraction){
 return values.slice().sort((a,b)=>a-b)[Math.floor(values.length*fraction)];
}
const spread=values=>quantile(values,.9)-quantile(values,.1);
function release(samples,offset,word,reference,next){
 const a=Math.round((word.start-offset)*rate);
 const until=Math.round((next.start-offset-.04)*rate);
 if(a<3200||until>samples.length||until-a<8000)return;
 // Require an observable onset. Reject an already running voice or bed.
 for(let i=a-2880;i<=a-2240;i+=320)if(!(level(samples,i,640)< -41))return;
 const levels=[],scores=[],periods=[],slopes=[];
 let peak=-100;
 for(let from=a;from+640<=until;from+=320){
  const db=level(samples,from,640);
  if(!Number.isFinite(db))return;
  peak=Math.max(peak,db);
  if(db<Math.max(-41,peak-16))break;
  const {score,period}=periodicity(samples,from,periods.at(-1));
  if(score<.58)break;
  let diff=0;
  for(let i=from+1;i<from+640;i++)diff+=(samples[i]-samples[i-1])**2;
  levels.push(db);
  slopes.push(10*Math.log10(diff/640+1e-12)-db);
  periods.push(period);
  scores.push(score);
 }
 const end=word.start+scores.length*.02;
 // A letter peak may precede the end of a vowel. Accept only the overlap,
 // and only if it covers at least two thirds of the continuous voice.
 if(scores.length<25||peak< -31||reference.end>end+.14||
    reference.end-word.start<(end-word.start)*2/3||end-word.start>2.25)return;
 // Mixed voices lose periodicity. Steady carriers are too periodic or
 // lack changes in pitch, intensity and spectral balance over the vowel.
 const low=quantile(scores,.1);
 if(quantile(scores,.5)<.95||low<.88||low>.97||spread(levels)<5||spread(slopes)<2.5||
    quantile(periods,.9)/quantile(periods,.1)<1.045)return;
 const stop=a+scores.length*320;
 if(stop+1920>until)return;
 for(let i=stop+640;i<=stop+1280;i+=320)if(!(level(samples,i,640)<Math.min(-32,peak-15)))return;
 // A 40 ms analysis frame can conceal a short dropout.
 for(let i=a;i+160<=stop;i+=80)if(!(level(samples,i,160)>peak-40))return;
 return Math.round(Math.min(end,reference.end)*1000)/1000;
}

// Pure opt-in refinement. No independent CTC alignment means no change.
// Use one continuous source segment per call. Times are in source seconds.
function extendHeldWords(cues,samples,offset=0,aligned=[],base=cues){
 if(!(samples instanceof Float32Array)||!Number.isFinite(offset)||offset<0||
    !Array.isArray(aligned)||!aligned.length||!Array.isArray(base)||base.length!==cues?.length)return base;
 let result=base;
 for(const {i,words,window} of candidates(cues)){
  if(window.start<offset||window.end>offset+samples.length/rate)continue;
  const hits=aligned.filter(c=>Math.abs(c?.start-window.start)<1e-6&&
   Math.abs(c.end-window.end)<1e-6&&c.text===window.text);
  const match=hits[0];
  if(hits.length!==1||!trusted(match,'aligned')||match.words.length!==3||
     match.words.some((w,j)=>w.text!==words[j].text))continue;
  const anchor=match.words[2];
  if(Math.abs(anchor.start-words[2].start)>.18||!audible(samples,anchor.start-offset,anchor.end-offset,3))continue;
  // The ordinary aligner can refine an onset or flag an omission. Preserve
  // all its decisions, and abandon the pair on any conflict or ambiguity.
  if(words.some((w,j)=>{
   const row=base[i+j],prior=cues[i+j];
   return !(row===prior||trusted(row,'aligned'))||row.text!==prior.text||
    row.start!==prior.start||row.end!==prior.end||row.words[0].text!==w.text||
    Math.abs(row.words[0].start-w.start)>.18;
  }))continue;
  const replacements=[];
  for(let j=0;j<2;j++){
   const w=words[j],ref=match.words[j],cue=base[i+j],prior=cue.words[0];
   if(ref.start<w.start-.08||ref.start>w.start+.55||ref.end-ref.start<.34)break;
   const end=release(samples,offset,w,ref,words[j+1]);
   if(!end||end<w.end+.18||end<prior.end+.04||end>base[i+j+1].start-.04+1e-6)break;
   replacements.push({...cue,end:Math.max(cue.end,end),words:[{...prior,end}]});
  }
  if(replacements.length!==2)continue;
  if(result===base)result=base.slice();
  result[i]=replacements[0];
  result[i+1]=replacements[1];
 }
 return result;
}
module.exports={heldWordWindows,extendHeldWords};
