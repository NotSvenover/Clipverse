'use strict';
// A merged ASR token can hide the boundary between two spoken names.
// Metadata may supply spelling, never a new participant. Keep the original
// cue unless the corrected word sequence also aligns to local audio.
const key=s=>s.toLowerCase().replace(/ /g,'').replace(/c(?=[eiy])/g,'s').replace(/([a-z])\1+/g,'$1');
function split(cues,title){
 const names=[...new Set(Array.from(String(title||'').slice(0,320)
  .matchAll(/\b([A-Z][a-z]{2,} [A-Z][a-z]{2,})(?=['’]s\b)/g),m=>m[1]))];
 if(!names.length)return cues;
 return cues.map(cue=>{
  if(cue.language!=='en'||cue.manual||cue.timing!=='estimated'||cue.repetitionDetected||cue.loopAdjusted)return cue;
  const text=cue.text.replace(/\b[A-Z][a-z]{6,}\b/g,term=>{
   const hits=names.filter(name=>key(name)===key(term));
   return hits.length===1?hits[0]:term;
  });
  return text===cue.text?cue:{...cue,text,words:undefined,sourceSpelling:cue.text};
 });
}
async function match(cues,title,audio,offset,signal,align){
 const proposal=split(cues,title);
 const rows=await align(proposal,audio,offset,signal);
 // The aligner may have split a genuine repeated phrase. Only roll back
 // the speculative name on failure, leaving other grounded cues intact.
 const original=new Map(cues.map(c=>[c.start,c]));
 return rows.map(row=>{
  if(!row.sourceSpelling||row.timing==='aligned')return row;
  const before=original.get(row.start);
  if(before?.text===row.sourceSpelling&&before.end===row.end)return before;
  const {sourceSpelling,...rest}=row;
  return {...rest,text:sourceSpelling,words:undefined};
 });
}
module.exports={split,match};
