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
// The fast lane normally revisits only the last four seconds. A screen
// verdict can take 18s to finish after 55s of setup. Use closed local
// segments, never a second recording, and only for the mixed story mode.
function screenMode(o){
 return o.preset==='viral-streamer'&&o.storyMix&&o.asr&&!o.humorOnly;
}
function lookback(o){
 return !o.fastLive?0:screenMode(o)?75:39;
}
function screenFrom(o,source,from){
 return o.fastLive&&screenMode(o)&&source.liveWindow?.historySeconds>0?
  Math.max(0,from-16):from;
}
// The cue can precede a verdict by 55 s. Assign peaks near a VOD boundary
// to the read that still contains the cue. Leave 34 s for the 18 s response.
function screenRange({offset,length,stride,margin,last}){
 const lead=Math.max(56,margin);
 return {from:offset?lead:0,until:last?length:stride+lead,openEnd:!last};
}
// A host reacting to a player has a subject and a verdict, but no second
// speaker. Give it its own evidence pass after the conversation filters.
function screenMoments(options,source,job,input){
 if(!screenMode(options)||job.comedyBatch||
    [job,source].some(x=>x.private||x.sensitive||x.privacyReview||x.protected||x.blocked))return [];
 if(source.liveWindow?source.radar:source.temporary||!require('./episode').automatic(options,source))return [];
 const from=screenFrom(options,source,input.from??0);
 return require('./screen-reaction').scan({...input,from})
  .filter(p=>p.peak>=input.from||p.end>(input.from??0)+3);
}
module.exports={contextualize,screenMoments,screenFrom,screenRange,lookback};
