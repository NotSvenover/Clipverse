'use strict';
const {validated}=require('../public/cut-order');
// Keep captions on the original clock even when the editor changes playback
// order. Never feed an excluded interval to the recognizer or the aligner.
function ranges(clip){
 const parts=validated(clip.segments,clip.start,clip.end);
 if(!parts)return;
 const list=[];
 for(const p of parts){
  if(list.at(-1)?.end===p.start)list.at(-1).end=p.end;
  else list.push({...p});
 }
 return list;
}
async function synchronize(captions,parts,sync,warnings,signal){
 const adjusted=captions.slice();
 const seen=new Set();
 for(const part of parts){
  signal?.throwIfAborted();
  const indices=[];
  for(const [i,row] of captions.entries()){
   if(row.manual||row.start<part.start-.000001||row.end>part.end+.000001)continue;
   seen.add(i);
   if(row.language==='en'&&row.timing==='estimated')indices.push(i);
  }
  if(!indices.length)continue;
  const rows=await sync(indices.map(i=>captions[i]),part);
  signal?.throwIfAborted();
  if(rows.length!==indices.length)throw Error('Het aantal ondertitels veranderde tijdens het gelijkzetten.');
  for(let j=0;j<rows.length;j++){
   const row=rows[j],index=indices[j],original=captions[index];
   if(row.text===original.text&&row.start===original.start&&row.end===original.end)adjusted[index]=row;
  }
 }
 if(captions.some((r,i)=>!seen.has(i)&&!r.manual&&r.timing==='estimated'&&parts.some(p=>r.start<p.end&&r.end>p.start)))
  warnings.push('Een ondertitel loopt over een knip. De oorspronkelijke tijden zijn behouden.');
 return adjusted;
}
async function transcribe(parts,read,decode,measure,signal){
 const result=[];
 for(const {start,end} of parts){
  signal?.throwIfAborted();
  const samples=await read(start,end);
  signal?.throwIfAborted();
  const rows=await decode(samples);
  signal?.throwIfAborted();
  const timed=measure?await measure(rows,samples):rows;
  signal?.throwIfAborted();
  const shift=cue=>({...cue,start:Math.max(start,cue.start+start),end:Math.min(end,cue.end+start)});
  for(const row of timed){
   const next=shift(row);
   if(next.end<=next.start)continue;
   if(row.words?.length){
    const words=row.words.map(shift);
    if(words.every(w=>w.end>w.start&&w.start>=next.start-.001&&w.end<=next.end+.001))next.words=words;
    else {delete next.words;next.timing='estimated'}
   }
   result.push(next);
  }
 }
 return result.sort((a,b)=>a.start-b.start);
}
module.exports={ranges,synchronize,transcribe};
