// Require a challenge, progress and an observable response, not length alone.
function arc(peak,lines,duration,levels,motion){
 const setup=/\b(play me|what if|can (?:i|you|he|we)|i bet|guess|find the|challenge|i dare|if (?:you|i|he) (?:win|lose|fall)|wat als|raad eens|ik wed)\b/i;
 const progress=/\b(try|guess|move|next|closer|wait|look|again|how|why|watch|turn|point|hold on|stop|keep|nog een|wacht|kijk|waarom)\b/i;
 const payoff=/\b(caught|cheat(?:ing|ed)?|no way|oh my god|we did it|you did it|got (?:it|you|him)|exact|actually|finally|won|lost|made it|gelukt|betrapt|gewonnen|echt niet)\b/i;
 const ending=lines.findLast(x=>x.end>=peak-1&&x.end<=peak+10&&payoff.test(x.text)&&/[.!]$/.test(x.text.trim()));
 if(!ending)return null;
 const first=lines.findLast(x=>x.start>=ending.end-128&&x.end<=peak-6&&setup.test(x.text));
 if(!first)return null;
 const group=lines.filter(x=>x.start>=first.start&&x.start<ending.end);
 if(group.some(x=>/\b(next (?:clip|round|video)|on to the next|volgende clip|sponsor|discount code|subscribe|doxx?|home address|phone number)\b/i.test(x.text)))return null;
 const middle=group.slice(1,-1).filter(x=>progress.test(x.text));
 const beats=new Set(middle.map(x=>x.text.trim().toLowerCase()));
 if(beats.size<Math.max(1,Math.floor((ending.end-first.start)/27)))return null;
 const prior=lines.findLast(x=>x.end<=first.start);
 const after=lines.find(x=>x.start>=ending.end);
 const start=Math.max(0,first.start-.25,prior?.end||0),end=Math.min(duration,ending.end+.7,after?.start??Infinity);
 if(end-start<8||end<peak||group.some(x=>x.end>end+.01))return null;
 let quiet=0;
 for(let i=Math.floor(start);i<end;i++){
  const speaking=group.some(s=>s.start<i+1&&s.end>i&&s.end-s.start<=10);
  if(speaking||motion[i]>.025&&levels[i]>.004)quiet=0;
  else if(++quiet>4)return null;
 }
 return {start,end,storyArc:true};
}
function response(pick,lines,laughs){
 if(pick.sensitive||pick.unresolved)return null;
 const spoken=lines.filter(x=>x.start>=pick.start-.1&&x.end<=pick.end+.1);
 if(spoken.some(x=>/\b(sponsored|promo code|discount code|subscribe|doxx?|leak|home address|phone number)\b/i.test(x.text)))return null;
 if(pick.storyArc)return 'Uitdaging, voortgang en ontknoping';
 const question=spoken.find(x=>x.start<=pick.start+4&&/\?|\b(guess|what if|bet you|play me|would you|raad eens)\b/i.test(x.text));
 if(!question)return null;
 const reply=spoken.find(x=>x.start>=question.end&&x.start<=pick.peak+3&&x.end>=pick.peak-4&&/[.!]$/.test(x.text.trim()));
 if(!reply)return null;
 const heard=(laughs||[]).some(h=>h.score>=.32&&h.time>=reply.start&&h.time<Math.min(pick.end,reply.end+3));
 if(heard||pick.components?.audioChange>=55&&pick.components?.visualChange>=28)return 'Vraag met hoorbare reactie';
 return null;
}
module.exports={arc,response};
