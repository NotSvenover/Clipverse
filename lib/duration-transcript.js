'use strict';
// A decoder step is eight 10-ms subframes. SentencePiece's space may
// arrive in a token of its own. It is not necessarily part of the word.
const STEP=80;
const lexical=/[\p{L}\p{N}]/u;
const attached=/^[.,!?:;…%)}\]”]+$/u;
const cents=/\p{Sc}/u;
function splitWords(tokens,seconds){
 const words=[];
 let boundary=true,prefix='',last=-1;
 for(const {sub,step,length,p} of tokens){
  if(typeof sub!=='string'||!Number.isInteger(step)||step<0||step<last||step*STEP>=seconds*1000+STEP||
     !Number.isInteger(length)||length<0||length>4||!Number.isFinite(p)||p<0||p>1)throw Error('Onverwachte tijdcode in spraakmodel.');
  last=step;
  if(/^<.*>$/.test(sub))continue;
  if(/^▁/.test(sub))boundary=true;
  const piece=sub.replace(/^▁+/,'');
  if(!piece)continue;
  const prev=words.at(-1);
  // Punctuation can follow after several silent frames. It changes the
  // spelling only, never the active colour or the word confidence.
  if(!lexical.test(piece)){
   if(cents.test(piece)||((boundary||!prev)&&!attached.test(piece)))prefix+=piece;
   else if(prev)prev.text+=piece;
   continue;
  }
  const start=step*STEP/1000,end=(step+Math.max(1,length))*STEP/1000;
  if(start>=seconds)break;
  if(!prev||boundary||prefix){
   words.push({text:prefix+piece,start,end,p});
  }else{
   prev.text+=piece;
   prev.end=Math.max(prev.end,end);
   prev.p=Math.min(prev.p,p);
  }
  prefix='';
  boundary=false;
 }
 // If two words occupy one decoder frame, retain the text but never
 // present an invented subdivision as a measured word onset.
 for(let i=0;i<words.length;){
  const first=words[i];
  let j=i+1;
  while(j<words.length&&words[j].start===first.start)j++;
  const until=Math.min(words[j]?.start??seconds,words[j-1].end,seconds);
  const from=first.start;
  for(let k=i;k<j;k++){
   const w=words[k];
   if(j-i>1){
    w.start=from+(until-from)*(k-i)/(j-i);
    w.estimated=true;
   }
   w.end=k===j-1?until:from+(until-from)*(k-i+1)/(j-i);
   if(w.p<.5)w.checkText=true;
   delete w.p;
  }
  i=j;
 }
 // "94 out of 99" may be a serial number. Do not silently rewrite
 // currency, but ask the editor to verify this particular combination.
 for(let i=0;i+3<words.length;i++){
  const [a,out,of,b]=words.slice(i,i+4);
  if(cents.test(a.text+b.text)&&/\d/.test(a.text)&&/\d/.test(b.text)&&/^out$/i.test(out.text)&&/^of$/i.test(of.text)){
   a.checkText=true;b.checkText=true;
  }
 }
 return words;
}
function segment(words,seconds){
 const rows=[];
 for(const w of words){
  const prev=rows.at(-1);
  if(!prev||prev.end+.58<w.start||prev.words.length>=12||/[?!.…]["”)]?$/.test(prev.text)){
   rows.push({text:w.text,start:w.start,end:w.end,words:[w],language:'en',timing:'duration'});
  }else{
   prev.text+=' '+w.text;
   prev.end=w.end;
   prev.words.push(w);
  }
 }
 // Leave CTC room to refine timing at either side of each sentence
 // without extending any active word or overlapping two display cues.
 const boundaries=rows.map((r,i)=>{
  const prior=rows[i-1];
  if(!prior)return 0;
  const gap=r.start-prior.end;
  return prior.end+gap*.625;
 });
 return rows.map((r,i)=>({...r,start:Math.max(r.start-.12,boundaries[i]),end:Math.min(r.end+.20,boundaries[i+1]??seconds)}));
}
function transcript(tokens,samples){
 const {audible}=require('./speech');
 const seconds=samples.length/16000;
 const words=splitWords(tokens,seconds);
 let faults=0,unreliableTiming=false;
 const seen=new Map();
 const segments=segment(words,seconds).filter(c=>{
  const key=c.text.toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
  const count=(seen.get(key)||0)+1;
  seen.set(key,count);
  if(!audible(samples,c.start,c.end,Math.min(3,Math.max(1,Math.floor((c.end-c.start)/.04))))||
     (count>=3&&c.words.length>=3)){
   faults+=c.words.length;
   unreliableTiming=true;
   return false;
  }
  for(const w of c.words){
   if(!audible(samples,w.start,w.end))w.estimated=true;
   if(w.estimated)unreliableTiming=true;
   if(w.checkText||w.estimated)faults++;
  }
  return true;
 });
 // This is a review fraction for selecting a retry. The decoder's best
 // token score is not a calibrated probability of correct spelling.
 const confidence=words.length?1-faults/words.length:0;
 // A minority of uncertain spellings with usable word timing belongs
 // in the inspector. Decoding the entire window again would load a
 // second model and can replace acoustic times with estimated ones.
 return {segments,confidence,needsRetry:unreliableTiming||confidence<=.5};
}
module.exports={splitWords,segment,transcript};
