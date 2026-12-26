'use strict';
// A switch in subject can happen without any silence. Use the same context
// vectors as the theme pass and keep only a timestamp and a reason. A low
// cosine, a camera cut or a change of speaker alone never justifies a cut.
const call=/\b(?:didn.t pick up|missed (?:my|your) call|when i called|first time i called|just called you|can you hear me on|answer(?:ed)? (?:my|your|the) (?:call|phone)|je nam niet op)\b/i;
const otherEnd=/\b(?:r[aiu]ng|hidden|caller|voicemail|do not disturb|call(?:ed|ing)? (?:you|to|me|back)|mijn telefoon)\b/i;
const request=/\b(?:can you|could you|would you|please|i (?:need|want) you to|wil je|kun je)\b/i;
const scene=/^(?:(?:yo|okay|all right|so|alright|well|right|hey)[\s,.:!-]+)*(?:everyone|guys|chat|folks|boys|team|ladies|y.all|[a-z]{3,15}, (?:(?:as |i |can |please |could |would |listen ))|now we|welcome|back to)\b/i;
const fresh=/\b(?:on (?:a|another) (?:different )?note|changing (?:the )?subject|completely different (?:question|topic)|new subject|different topic|iets heel anders)\b/i;
// A programme often restarts after its cold open. A greeting to a
// returning guest on its own is still part of the current conversation.
const channelGreeting=/^(?:(?:okay|alright|so|hey|yo|guys)[,! .]+)*(?:welcome (?:back|to)|we.re back (?:again|with)|welkom (?:terug|bij))\b/i;
const episode=/\b(?:(?:another|today.s|this|a new) (?:\w+ ){0,3}(?:video|episode|challenge|show)|(?:today|vandaag) (?:we(?:.re| are)|i(?:.m| am)|gaan we)|(?:in|bij) (?:deze|een nieuwe) (?:video|aflevering))\b/i;
const response=/^(?:because|so that|but|that.s why|then|and then|well (?:you|i)|no,? (?:you|i)|that.s (?:right|wrong)|it was|so i|he said)\b/i;
const stop=new Set('what when where them your they there know have will with about those that were this just like from want take more over would could should really right okay wait guys these yeah dude thats because dont cant before said after think actually gonna youre been into something'.split(' '));
function terms(text){
 return new Set((text.toLowerCase().match(/[\p{L}\d]{4,}/gu)||[]).filter(w=>!stop.has(w)));
}
function valley(values,i){
 const v=values[i];
 if(!Number.isFinite(v))return false;
 const a=values.slice(Math.max(0,i-4),i).filter(Number.isFinite),b=values.slice(i+1,i+5).filter(Number.isFinite);
 if(a.length<2||b.length<2||a.at(-1)<v||b[0]<v)return false;
 const l=Math.max(...a),r=Math.max(...b);
 const samples=[...a,...b].sort((a,b)=>a-b);
 const baseline=samples[Math.floor(samples.length/2)];
 return l>v&&r>v&&v<baseline&&l+r-2*v>=Math.max(.10,samples.at(-1)-samples[0]);
}
function cutAt(motion,time){
 const t=Math.floor(time);
 const before=motion.slice(Math.max(0,t-6),t).filter(Number.isFinite);
 const after=motion.slice(t+2,t+8).filter(Number.isFinite);
 if(before.length+after.length<4)return false;
 const values=[...before,...after].sort((a,b)=>a-b);
 const peak=Math.max(...motion.slice(t,t+2));
 return peak>.08&&peak>1.65*values[Math.floor(values.length/2)];
}
function boundaries(rows,{semantics=[],motion=[]}={}){
 const lines=rows.filter(c=>c.text?.trim()&&!c.laugh&&Number.isFinite(c.start)&&c.end>c.start);
 const scores=new Map(semantics.map(s=>[s.start,s.priorSimilarity]));
 const values=lines.map(r=>scores.get(r.start));
 const marks=[];
 for(let i=1;i<lines.length;i++){
  const prev=lines[i-1],next=lines[i];
  const mark=reason=>marks.push({left:prev.end,right:next.start,reason});
  if(prev.chapterEnd||next.chapterStart){mark('gap_interruption');continue;}
  if(prev.end>next.start+.01||next.manual||prev.manual)continue;
  if(channelGreeting.test(next.text)){
   const opening=lines.slice(i,i+3).filter(l=>l.start<next.start+6&&!l.manual).map(l=>l.text).join(' ');
   if(episode.test(opening)){mark('topic_change');continue;}
  }
  if(fresh.test(next.text)){mark('topic_change');continue;}
  const phone=call.test(next.text);
  const local=valley(values,i);
  if(!phone&&!local)continue;
  const before=lines.slice(Math.max(0,i-4),i).filter(l=>l.end>=next.start-12).map(l=>l.text).join(' ');
  const after=lines.slice(i+1,i+5).filter(l=>l.start<next.end+9).map(l=>l.text).join(' ');
  if(phone&&otherEnd.test(after)&&!/\b(?:phone|ring|call|rang|rung|voicemail|pick up|bellen)\b/i.test(before)){
   mark('topic_change');continue;
  }
  if(!local||response.test(next.text)||!/[.!?]["'’”]?$/.test(prev.text)||prev.text.endsWith('?'))continue;
  const right=next.text+' '+after;
  const newTurn=scene.test(next.text)&&request.test(right);
  if(!newTurn||!(cutAt(motion,next.start)||next.start-prev.end>1))continue;
  const prior=terms(before),current=terms(right);
  if(prior.size<2||current.size<2||[...prior].some(t=>current.has(t)))continue;
  mark('topic_change');
 }
 return marks;
}
function crossing(p,marks){
 if(!marks.length)return;
 // Ignore the short handles around the first and last spoken words.
 return marks.find(m=>p.start<m.left-.25&&p.end>m.right+.6)?.reason;
}
function guard(picks,marks,trace){
 if(!marks.length)return picks;
 return picks.filter(p=>{
  const reason=crossing(p,marks);
  if(!reason)return true;
  trace?.mark(p,'deferred',reason,'context');
  return false;
 });
}
module.exports={boundaries,guard,crossing,valley,cutAt,terms};
