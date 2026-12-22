// Work in source seconds. Keep the setup, the answer and useful follow-up,
// cutting a recap only when the reaction before it is identifiable.
function relevantCut(clip){
 const rows=clip.captions||[];
 if(!Number.isFinite(clip.peak)||rows.length<3||rows.some(r=>r.manual)||clip.segments?.length>1||clip.recutOf)return clip;
 const peak=clip.peak;
 let first=0,last=rows.length-1,head,pad=.23;
 const before=r=>Number.isFinite(peak)&&r.start<=peak;
 const scream=rows.findIndex(r=>/\ba+h{3,}/i.test(r.text));
 const setup=rows.findIndex(r=>before(r)&&/\b(?:walks? into a|what do you call|knock knock|why did the)\b/i.test(r.text));
 const prompt=rows.findIndex(r=>before(r)&&/\b(?:what happened to|why did you|how did you|where did you|who did you|what did you|can you explain)\b/i.test(r.text));
 if(scream>0){
  first=scream-1;
  // A repeated aside is a useful lead-in, the preceding chat discussion isn't.
  if(rows[first].timing==='estimated'&&/^(\w+)\s+\1\b/i.test(rows[first].text)){
   head=rows[first].start+Math.min(.48,(rows[first].end-rows[first].start)*.24);
  }
  const recap=rows.findIndex((r,i)=>i>scream+2&&/^(?:wow[, ]+)?that was (?:actually |so |really )?(?:terrifying|scary|crazy|insane|hilarious|funny)\b/i.test(r.text));
  if(recap>scream+2&&rows[recap-1].text.split(/\s+/).length>=4){
   last=recap-1;
   pad=.32;
  }
 }else if(setup>=0){
  first=setup;
  const award=rows.findIndex((r,i)=>i>setup&&/\b(?:congratulations|you (?:just )?won|you win)\b/i.test(r.text));
  if(award>setup){
   const cheer=rows.findIndex((r,i)=>i>setup&&i<award&&r.start>peak&&/^(?:yes|let.s go|oh my god|wow|no way)[!. ]*$/i.test(r.text));
   if(cheer>setup&&rows[cheer].start-peak>1.2)last=cheer;
   else if(award>setup+1&&rows[award-1].end>peak)last=award-1;
  }
 }else if(prompt>=0){
  first=prompt;
  const r=rows[first],words=r.words||[];
  const q=words.findIndex(w=>/^(?:what|why|how|where|who|can)$/i.test(w.text));
  if(q>0&&/\b(?:ask you|first of all|my question is)\b/i.test(r.text))head=words[q].start;
  // End on the explanation, not a trailing echo or filler.
  while(last>first+2&&rows[last].start>peak&&/^(?:oh(?: my)? (?:gosh|god)|oh wow|okay|all right|yeah|thank you|um|oh my like(?:\s+\w+){0,6}|that was (?:funny|crazy))[.!?, ]*$/i.test(rows[last].text))last--;
 }
 if(first===0&&last===rows.length-1&&head===undefined)return clip;
 const captions=rows.slice(first,last+1);
 if(!captions.length)return clip;
 if(head!==undefined){
  const cue=captions[0];
  const words=cue.words?.filter(w=>w.start>=head);
  if(cue.timing==='estimated'){
   const shift=t=>head+(t-cue.start)*(cue.end-head)/(cue.end-cue.start);
   captions[0]={...cue,start:head,words:cue.words?.map(w=>({...w,start:shift(w.start),end:shift(w.end)}))};
  }else if(words?.length)captions[0]={...cue,start:head,words,text:words.map(w=>w.text).join(' ')};
 }
 const start=Math.max(clip.start,(head??captions[0].start)-.13);
 const next=rows[last+1];
 const nextSpeech=next?.timing==='aligned'?next.words?.[0]?.start:next?.start;
 const end=Math.min(clip.end,captions.at(-1).end+pad,nextSpeech??Infinity);
 if(end-start<5||start>peak||end<peak+.7||clip.end-end+start-clip.start<.35)return clip;
 const cut={...clip,start,end,captions};
 if(clip.tracking?.interval){
  const {points,cuts=[],interval}=clip.tracking;
  const skip=Math.round((start-clip.start)/interval);
  cut.tracking={...clip.tracking,points:points.slice(skip,skip+Math.ceil((end-start)/interval)),cuts:cuts.filter(i=>i>skip).map(i=>i-skip)};
 }
 return cut;
}
// Optional alternative for a previous edit. Keep its opening, end on the first reaction.
function reactionEnding(clip){
 const rows=clip.captions||[];
 if(!clip.recutOf||clip.shortEnding||clip.segments?.length>1||rows.some(r=>r.manual))return clip;
 const last=rows.at(-1),prev=rows.at(-2);
 if(!prev)return clip;
 let end;
 const scream=rows.findIndex(r=>/\ba+h{3,}/i.test(r.text));
 if(scream>=0&&/^okay\b/i.test(rows[scream+1]?.text))end=rows[scream].end+(rows[scream].timing==='estimated' ? .65 :.12);
 else if(/^(?:yes|let.s go)[!. ]*$/i.test(last.text)&&last.start-prev.end>5&&/^(?:um|uh)[., ]*$/i.test(prev.text)){
  // Long pause then laughter and applause before a delayed celebration.
  end=prev.end+(last.start-prev.end)*.58;
 }else if(/^oh[ ,]+wow[!. ]*$/i.test(prev.text)&&/^no[ ,]+it was\b/i.test(last.text))end=prev.start-.05;
 if(!Number.isFinite(end)||end-clip.start<3.5||end<clip.peak+.5||clip.end-end<1)return clip;
 const captions=rows.filter(r=>r.end<=end);
 if(!captions.length)return clip;
 const tracking=clip.tracking;
 const count=tracking?.interval?Math.ceil((end-clip.start)/tracking.interval):0;
 return {...clip,shortEnding:true,end,captions,tracking:count?{...tracking,points:tracking.points.slice(0,count),cuts:tracking.cuts?.filter(i=>i<count)}:tracking};
}
module.exports={relevantCut,reactionEnding};
