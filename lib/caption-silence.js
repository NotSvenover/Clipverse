'use strict';

// Use the original PCM, before the CTC pass normalizes a quiet window.
// The decoder's 80 ms clock can put a reply in the preceding silence.
// A level change can veto a highlight, never confirm the spelling or
// distinguish the speakers. Only inspect the two edges of a new cue.
const {timedWords}=require('./short-captions');
const rate=16000,step=160;
const skip=w=>w.manual||w.locked||w.locks?.captions||w.timing==='manual'||w.sensitive||
 w.privacyReview||w.blocked||w.translated||w.music||w.overlap||w.gapAfter||w.cutSound||
 w.chapterStart||w.chapterEnd||w.beforeCut!=null||w.loopAdjusted||w.repetitionDetected;

function quietEdge(samples,at,dir){
 const first=Math.round(at*rate);
 // At least 100 ms of near-digital silence, followed by a sustained
 // transition, not an isolated click. Limit the search to 400 ms.
 let strong=0,quiet=0;
 for(let i=0;i<45;i++){
  const start=first+(dir>0?i:-1-i)*step;
  if(start<0||start+step>samples.length)return;
  let power=0;
  for(let j=start;j<start+step;j++)power+=samples[j]**2;
  if(!Number.isFinite(power))return;
  if(i===quiet&&power<step*.0015**2){
   if(++quiet>40)return;
   continue;
  }
  if(quiet<10)return;
  if(power>step*.008**2&&++strong===3)return (first+dir*quiet*step)/rate;
  if(i>=quiet+4)return;
 }
}

function respectSilence(rows,samples,offset){
 if(!(samples instanceof Float32Array)||!Number.isFinite(offset)||offset<0)return rows;
 let result=rows;
 for(const [i,row] of rows.entries()){
  if(!['duration','aligned'].includes(row.timing)||row.language!=='en'||!(row.quality>=.65)||
     skip(row)||row.start<offset||row.end>offset+samples.length/rate+.001||
     rows[i-1]?.end>row.start||rows[i+1]?.start<row.end||!timedWords(row)||row.words.some(skip))continue;
  const first=row.words[0],last=row.words.at(-1);
  let words=row.words;
  const attack=(first.estimated||first.end-first.start>=.18)?quietEdge(samples,first.start-offset,1):undefined;
  if(attack!=null&&!first.estimated&&offset+attack<=first.end-.08){
   words=words.slice();
   words[0]={...first,start:offset+attack};
  }else if(attack!=null&&first.estimated&&row.timing==='duration'){
   const onset=offset+attack;
   // Keep the following measured onset fixed. Several decoder ticks may
   // precede the sound, so none of those words can be individually trusted.
   const count=words.findIndex(w=>w.start>=onset+.06);
   if(count>0&&count<=3&&!words[count].estimated&&words[count].start-onset>=.05*count&&
      words[count].start-onset<=.24*count&&!words.slice(1,count+1).some(w=>w.breakBefore||w.speaker!==first.speaker)){
    const gap=(words[count].start-onset)/count;
    words=words.map((w,j)=>j>=count?w:{...w,start:onset+j*gap,
     end:j===count-1?words[count].start:onset+(j+1)*gap,estimated:true});
   }
  }
  // Forced alignment pads the last phoneme. A sustained silent tail
  // must not stay yellow, even if the group remains readable in white.
  if(!last.estimated&&last.end-last.start>=.18){
   const release=quietEdge(samples,last.end-offset,-1);
   if(release!=null&&offset+release>=words.at(-1).start+.08&&offset+release<last.end){
    if(words===row.words)words=words.slice();
    words[words.length-1]={...words.at(-1),end:offset+release};
   }
  }
  if(words!==row.words){
   if(result===rows)result=rows.slice();
   result[i]={...row,words};
  }
 }
 return result;
}
module.exports={respectSilence};
