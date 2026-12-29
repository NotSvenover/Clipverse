// Require a challenge, progress and an observable response, not length alone.
function arc(peak,lines,duration,levels=[],motion=[],{fullSearch=false}={}){
 const setup=/\b(play me|what if|can (?:i|you|he|we)|i bet|guess|find the|challenge|i dare|if (?:you|i|he) (?:win|lose|fall)|wat als|raad eens|ik wed)\b/i;
 const progress=/\b(try|guess|move|next|closer|wait|look|again|how|why|watch|turn|point|hold on|stop|keep|nog een|wacht|kijk|waarom)\b/i;
 const payoff=/\b(caught|cheat(?:ing|ed)?|no way|oh my god|we did it|you did it|got (?:it|you|him)|exact|actually|finally|won|lost|made it|gelukt|betrapt|gewonnen|echt niet)\b/i;
 const ending=lines.findLast(x=>x.end>=peak-1&&(fullSearch?x.start<=peak+10:x.end<=peak+10)&&payoff.test(x.text)&&/[.!]$/.test(x.text.trim()));
 if(!ending)return null;
 // Later guesses are progress, not the original invitation to play.
 const incidental=/\b(?:(?:i|we) guess|(?:my|our|your) (?:next |last )?guess|can you hear me)\b/i;
 const first=lines.findLast(x=>x.end<=peak-6&&setup.test(x.text)&&
  (fullSearch?!incidental.test(x.text):x.start>=ending.end-128));
 if(!first)return null;
 let last=ending;
 if(fullSearch){
  // Keep the immediate spoken response, even if a single cue runs past
  // the peak neighbourhood. Do not join the next round to this one.
  for(let i=lines.indexOf(ending)+1;i<lines.length;i++){
   const next=lines[i];
   if(next.start-last.end>2.8||last.chapterEnd||next.chapterStart||next.manual||
      !/^(?:wow|no way|oh my|i can.t believe|are you serious|that.s (?:crazy|insane)|hoe dan|dat meen je niet)\b/i.test(next.text.trim())||
      !/[.!]$/.test(next.text.trim()))break;
   last=next;
  }
 }
 const group=lines.filter(x=>x.start>=first.start&&x.start<last.end);
 if(fullSearch&&group.some((x,i)=>x.manual||x.repetitionDetected||x.loopAdjusted||i&&(x.chapterStart||group[i-1].chapterEnd)||
    /\b(?:next (?:question|challenge|game)|moving on|sponsored|promo code|password|credit card)\b/i.test(x.text)))return null;
 if(group.some(x=>/\b(next (?:clip|round|video)|on to the next|volgende clip|sponsor|discount code|subscribe|doxx?|home address|phone number)\b/i.test(x.text)))return null;
 const middle=group.slice(1,fullSearch?group.indexOf(ending):-1).filter(x=>progress.test(x.text));
 const beats=new Set(middle.map(x=>x.text.trim().toLowerCase()));
 if(beats.size<Math.max(1,Math.floor((ending.end-first.start)/27)))return null;
 const prior=lines.findLast(x=>x.end<=first.start);
 const after=lines.find(x=>x.start>=last.end);
 const start=Math.max(0,first.start-.25,prior?.end||0),end=Math.min(duration,last.end+.7,after?.start??Infinity);
 if(end-start<8||end<peak||group.some(x=>x.end>end+.01))return null;
 let quiet=0,cursor=0;
 for(let i=Math.floor(start);i<end;i++){
  while(cursor<group.length&&(group[cursor].end<=i||group[cursor].end-group[cursor].start>10))cursor++;
  const speaking=cursor<group.length&&group[cursor].start<i+1;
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
