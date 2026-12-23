'use strict';
// A laugh can close a scene or set up another joke. Extend only through
// related dialogue with a new response. Never pad to hit a target runtime.
const stop=/\b(?:next (?:person|clip|round|question)|moving on|anyway|sponsor|subscribe|promo code)\b/i;
const tokens=t=>String(t||'').toLowerCase().match(/[a-z]{4,}/g)||[];
const filler=/^(?:what|this|that|just|with|like|have|they|from|your|really|about|there|would|know|going|yeah|okay|then|right|here|actually|because|think|when|were|been|does|into|well|laugh|laughing)$/;
function followUp(c,rows,hits=[],duration=Infinity){
 if(!c.captions?.length||c.segments?.length||c.recutOf||c.captions.some(x=>x.manual)||c.cutaway||c.replyEvidence==='reference')return c;
 const words=new Set(c.captions.flatMap(x=>tokens(x.text)).filter(w=>!filler.test(w)));
 let end=c.end,extra=[],best=c,related=false,prev=end;
 for(const r of rows){
  if(r.start<end-.01)continue;
  if(r.manual||r.end>duration||r.start<prev-.01||r.start-prev>2||r.end-end>12||r.end-c.start>90||stop.test(r.text))break;
  prev=r.end;
  if(!r.laugh){
   if(!r.text?.trim())break;
   extra.push(r);
   related||=tokens(r.text).some(w=>words.has(w))||/\b(?:no jokes needed|free money|you just said|you literally said)\b/i.test(r.text);
  }
  if(!related||!extra.length||!(r.laugh||hits.some(h=>h.score>=.4&&h.time>=r.start&&h.time<=r.end)))continue;
  if(!/[.!?]$/.test(extra.at(-1).text.trim()))continue;
  best={...c,end:r.end,captions:[...c.captions,...extra],laughEnd:r.end,lengthReason:'Tweede reactie op dezelfde grap'};
 }
 return best;
}
function arcs(rows,duration){
 const out=[];
 for(const [i,a] of rows.entries()){
  if(a.laugh||!/(?:first person|stop fighting|you (?:fat|look like|remind me of))/i.test(a.text))continue;
  const near=[];
  for(const r of rows.slice(i+1,i+55)){
   if(stop.test(r.text)||r.end-a.start>65||r.start-(near.at(-1)||a).end>9)break;
   near.push(r);
  }
  const speech=near.filter(x=>!x.laugh);
  function add(turn,finish,subject,hook,accent,kind){
   if(!turn||!finish||finish.start<=turn.start||!near.some(r=>r.laugh&&r.start<=finish.start&&r.start>=turn.start-3))return;
   const body=[a,...near.slice(0,near.indexOf(finish)+1)],captions=body.filter(x=>!x.laugh);
   if(captions.some(x=>x.manual)||finish.end-a.start<6)return;
   const start=Math.max(0,a.start-.1),end=Math.min(duration,finish.end+.35,rows[i+body.length]?.start??duration);
   if(end<finish.end-.01)return;
   const segments=[];let cursor=start;
   for(let j=1;j<captions.length;j++){
    const prev=captions[j-1],next=captions[j];
    if(next.start-prev.end>4&&!body.some(x=>x.laugh&&x.start>=prev.end&&x.end<=next.start&&x.start-prev.end<3)){
     segments.push({start:cursor,end:prev.end+.6});cursor=next.start-.35;
    }
   }
   segments.push({start:cursor,end});
   if(segments.length>3||segments.some(x=>x.end-x.start<1))return;
   out.push({start,end,segments,captions,peak:turn.start,turnEvidence:turn.text,replyEvidence:'exchange',subject,kind,hook,hookAccent:accent,
    strength:22,shareReason:'Opbouw, onverwachte wending en reactie',lengthReason:kind+' · tot de laatste reactie',laughEnd:finish.laugh?finish.end:undefined});
  }
  if(/first person.*(?:hit|lose)/i.test(a.text)){
   const turn=speech.find(r=>/human shield|cheating|not allowed/i.test(r.text));
   const protest=speech.find(r=>r.start>=turn?.start&&/reset|rematch|do.over/i.test(r.text));
   add(turn,near.find(r=>r.laugh&&r.start>=protest?.end-.1&&r.start-protest.end<2),'person','He found a loophole in the rules 😭','loophole,rules','Spelregel');
  }
  if(/stop fighting/i.test(a.text)){
   const turn=speech.find(r=>/step outside|leave the room/i.test(r.text));
   const reason=speech.find(r=>r.start>turn?.start&&r.start-turn.start<9&&/we don.t (?:scream|yell|shout)/i.test(r.text));
   const question=speech.find(r=>r.start>reason?.start&&r.start-reason.start<14&&/where am i going/i.test(r.text));
   const reply=speech.find(r=>r.start>question?.start&&r.start-question.start<2&&/outside/i.test(r.text));
   add(turn,reply||reason,'fighting','He tried to stop the fight 💀','stop,fight','Omgekeerde straf');
  }
  if(/\byou (?:fat|look like|remind me of)\b/i.test(a.text)){
   const turn=speech.find(r=>/he.s laughing|she.s laughing/i.test(r.text));
   const award=speech.find(r=>r.start>turn?.start&&/well done|won it|you win/i.test(r.text));
   const cheer=near.find(r=>r.laugh&&r.start>award?.start&&r.start-award.start<8);
   const callback=speech.find(r=>r.start>cheer?.start&&r.start-cheer.start<9&&/what you said|what he said/i.test(r.text));
   add(turn,callback||cheer,'you','He won with someone else’s roast 😭','won,roast','Roast met uitslag');
  }
 }
 return out;
}
module.exports={arcs,followUp};