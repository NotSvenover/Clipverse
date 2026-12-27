'use strict';
const {timedWords}=require('./short-captions');
const rate=16000,step=160;
const protectedRow=c=>!c||c.manual||c.locked||c.sensitive||c.privacyReview||c.blocked||c.locks?.captions;

// Find sudden losses of level inside speech, not a dip in a quiet room.
// Peak per 10 ms bin, then evidence of sound on both sides. A level change
// by itself says nothing about a particular word, speaker or intent.
function drops(samples,origin){
 const n=Math.floor(samples.length/step);
 const peaks=new Float32Array(n);
 for(let i=0;i<n;i++){
  let peak=0;
  for(let j=i*step;j<(i+1)*step;j++)peak=Math.max(peak,Math.abs(samples[j]));
  if(!Number.isFinite(peak))return [];
  peaks[i]=peak;
 }
 const events=[];
 for(let i=0;i<n;i++){
  if(peaks[i]>.001)continue;
  const from=i;
  while(i<n&&peaks[i]<=.001)i++;
  if(from<10||i+10>n||i-from<18||i-from>80)continue;
  if(![peaks.subarray(from-10,from),peaks.subarray(i,i+10)].every(s=>s.filter(x=>x>.02).length>=3))continue;
  events.push({start:origin+from/100,end:origin+i/100});
 }
 return events;
}
function fragment(words,i){
 const token=words[i].text,prior=words[i-1]?.text||'',next=words[i+1]?.text||'';
 if(/^(?:f|fck|fkn)[-.*…]*$/i.test(token)&&
    /^(?:a|the|this|that|my|your|his|her|some)$/i.test(prior)&&/^[a-z]{2}/i.test(next)&&
    !/^(?:sharp|major|minor|key|grade|word|letter|button|number|series|class|type|test|code|stop|one|zero)$/i.test(next.replace(/[.,!?]+$/,'')))return true;
 return /^(?:sh|sht)[!*?.…-]*$/i.test(token)&&/^(?:holy|oh)$/i.test(prior)&&!next;
}
// Only mark a pair of likely interrupted fragments at separate edges. Never
// reconstruct missing speech or mutate the source text or its timestamps.
function mark(rows,samples,origin){
 if(!Array.isArray(rows)||!Number.isFinite(origin)||origin<0||!(samples instanceof Float32Array)||
    samples.length<rate||samples.length>181*rate||rows.some(c=>protectedRow(c)||c.words?.some(protectedRow)))return rows;
 const hits=[];
 for(const [i,c] of rows.entries()){
  if(c.language!=='en'||c.estimated||c.translated||c.loopAdjusted||c.repetitionDetected||!['aligned','duration'].includes(c.timing)||
     !timedWords(c)||c.words.some(w=>w.estimated||w.cutSound))continue;
  for(const [j,w] of c.words.entries()){
   if(w.end-w.start>.45||!fragment(c.words,j))continue;
   hits.push({i,j,w});
  }
 }
 if(hits.length<2)return rows;
 const gaps=drops(samples,origin);
 const matches=hits.map(h=>({...h,gate:gaps.find(g=>g.start>=h.w.start-.03&&g.start<=h.w.end+.03&&
  g.end>=h.w.end-.05)})).filter(h=>h.gate);
 const seen=new Map();
 for(const h of matches)seen.set(h.gate,1+(seen.get(h.gate)||0));
 const unique=matches.filter(h=>seen.get(h.gate)===1);
 if(unique.length<2)return rows;
 const out=rows.slice();
 for(const {i,j,w} of unique){
  const words=out[i].words.slice();
  words[j]={...w,cutSound:true,checkText:true};
  out[i]={...out[i],words};
 }
 return out;
}
module.exports={mark};
