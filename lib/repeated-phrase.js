'use strict';
// Check for an untranscribed second delivery of a short sentence. Decode
// without a target first, then compare. A forced match on its own cannot
// establish that somebody repeated themselves.
function decoded(scores,origin,alphabet,from,until){
 const words=[];
 let last=-1,word,cut=false;
 const lo=Math.max(0,Math.floor((from-origin)*50));
 const hi=Math.min(scores.length/32,Math.ceil((until-origin)*50));
 if(hi-lo>260)return [];
 for(let i=lo;i<hi;i++){
  const row=scores.subarray(i*32,i*32+32);
  const peak=Math.max(...row),id=row.indexOf(peak),previous=last;
  last=id;
  if(id===0||id===previous)continue;
  if(id===4){
   if(word)words.push(word);
   word=undefined;
   cut=true;
   continue;
  }
  if(id<5)return [];
  const time=origin+i*.02;
  word??={start:time,key:'',confidence:1,cut};
  word.key+=alphabet[id];
  word.end=time+.045;
  const posterior=1/row.reduce((sum,value)=>sum+Math.exp(value-peak),0);
  word.confidence=Math.min(word.confidence,posterior);
 }
 // The last lexical token needs an audible word boundary in the path too.
 return words;
}
function repeated(cue,next,scores,origin,alphabet){
 if(!next||!cue.words||cue.language!=='en'||next.language!=='en'||cue.manual||next.manual||
    cue.chapterEnd||next.chapterStart||cue.loopAdjusted||next.loopAdjusted||cue.recovered||next.recovered||
    cue.repetitionDetected||next.repetitionDetected||next.start-cue.end<.32||next.start-cue.end>1.8)return;
 const sentence=cue.text.trim().split(/[.?!]+\s+/).at(-1).split(/\s+/);
 const plain=s=>s.toUpperCase().replace(/[^A-Z']/g,'');
 const terms=sentence.map(plain);
 if(terms.length<2||terms.length>4||terms.join('').length<5||terms.some(t=>t.length<2)||
    !sentence.every(t=>/^[a-z']+[.,?!]?$/i.test(t))||new Set(terms).size<2)return;
 const after=next.text.trim().split(/\s+/);
 if(terms.every((t,i)=>t===plain(after[i]||'')))return;
 const prev=cue.words.slice(-terms.length);
 if(prev.length!==terms.length||prev.some((w,i)=>w.estimated||plain(w.text)!==terms[i]))return;
 const seq=decoded(scores,origin,alphabet,prev[0].start-.22,next.start+.08);
 const n=terms.length;
 const index=seq.findIndex(w=>w.key===terms[0]&&Math.abs(w.start-prev[0].start)<=.075);
 const run=seq.slice(index,index+2*n);
 if(index<0||run.length!==2*n||run.some((w,i)=>w.key!==terms[i%n]||w.confidence<.8||
  (i<n&&Math.abs(prev[i].start-w.start)>.1)))return;
 const copy=run.slice(n);
 if(copy[0].start<cue.end+.01||copy[0].start>cue.end+.8||copy.at(-1).end>next.start-.02||
    copy.at(-1).end-copy[0].start<.18||seq[index+2*n]?.start<next.start-.06)return;
 const words=copy.map((w,i)=>({text:sentence[i],start:w.start,end:Math.min(w.end+.12,copy[i+1]?.start??next.start)}));
 return {start:words[0].start,end:words.at(-1).end,text:sentence.join(' '),language:'en',words,
  recovered:true,timing:'aligned',checkBeforeUse:true,spokenRepeat:true};
}
module.exports={repeated};
