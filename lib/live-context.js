'use strict';
// A matching request before a callback is evidence of setup. A channel name isn't.
const topics=[
 [/\b(?:sign(?:ing|ed)? (?:this|it|my|the)|autograph)\b/i,/\b(?:sign (?:this|it|my|the)|autograph)\b/i],
 [/\b(?:photo|selfie|picture)\b/i,/\b(?:take|get|want|ask|pose|can|could)\b.*\b(?:photo|selfie|picture)\b/i],
 [/\b(?:bet|lost|won|owe|pay up)\b/i,/\b(?:i bet|if (?:you|i|he) (?:win|lose)|wager|deal is)\b/i],
 [/\b(?:card|deck|trick)\b/i,/\b(?:card trick|pick a card|choose a card)\b/i]
];
const reset=/\b(?:next (?:clip|video|round)|moving on|sponsored|promo code|phone number|home address)\b/i;
const vague=/^(?:(?:wait|oh|bro|yo|okay|yeah|nah|um|uh)[,.! ]+)*(?:what(?:'s| is) (?:that|this)|what the (?:hell|fuck)|i don.t know|he did it|that was|why did (?:he|she|they) do that|they taking|no way|are you serious)\b/i;
function contextualize(p,rows,levels=[],motion=[]){
 const near=rows.filter(l=>l.start>=p.peak-90&&l.start<p.end&&l.end>l.start);
 const inside=near.filter(l=>l.end>p.start);
 const open=inside.filter(l=>l.start<p.start+3).map(l=>l.text).join(' ');
 if(!open.trim())return null;
 const story=inside.map(l=>l.text).join(' ');
 const before=near.filter(l=>l.end<=p.start);
 const prior=before.slice(before.findLastIndex(l=>reset.test(l.text))+1);
 const matches=topics.filter(([topic,ask])=>topic.test(story)&&!ask.test(open))
  .map(([,ask])=>prior.findLast(l=>ask.test(l.text))).filter(Boolean);
 const unclear=vague.test(open.trim());
 const callback=/\b(?:asked|ask me|told you|earlier|remember|when i|you said)\b/i.test(story);
 if(!unclear&&!callback||p.review4&&!unclear)return p;
 if(!matches.length)return unclear?null:p;
 const anchor=matches.sort((a,b)=>a.start-b.start)[0];
 const start=Math.max(0,anchor.start-.12,prior.findLast(l=>l.end<=anchor.start)?.end||0);
 const captions=near.filter(l=>l.start>=anchor.start&&l.start<p.end);
 if(captions.some(l=>reset.test(l.text)))return null;
 const parts=[];
 let from=start;
 for(let i=1;i<captions.length&&parts.length<8;i++){
  const a=captions[i-1].end,b=captions[i].start;
  if(b>p.peak-1||b-a<3||a-from<.5)continue;
  const left=Math.ceil(a),right=Math.floor(b);
  let quiet=true;
  for(let t=left;t<right;t++)if(!(levels[t]<.006&&motion[t]<.025))quiet=false;
  if(quiet&&right-left>=2){parts.push({start:from,end:a+.35});from=b-.35}
 }
 if(parts.length)parts.push({start:from,end:p.end});
 return {...p,start,captions,contextAdded:Math.round((p.start-start)*10)/10,
  ...(parts.length?{segments:parts}:{}),explanation:[p.explanation,'Aanleiding teruggevonden vóór de reactie'].filter(Boolean).join(' · ')};
}
module.exports={contextualize};
