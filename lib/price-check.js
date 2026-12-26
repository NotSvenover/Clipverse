'use strict';
// A viewer's guess and a seller's estimate are different events. Never
// generate claims about sale prices, identify a person, or assign a grade.
const question=/\b(?:how much(?: money| dollars?| euros?| (?:is|are|was|do|does|would|did|for)|\s*\?)|what(?:'s| is| was) .{0,30}(?:worth|price)|what.+cost|hoeveel (?:geld|kost|is)|wat is .{1,35}waard)\b/i;
const claim=/\b(?:(?:the )?chat(?:'s| is| are| was)? (?:say(?:ing|s)?|think(?:s)?|said|guess(?:es|ed)?)|(?:they|people|viewers)(?:'re| are| were)? (?:say(?:ing)?|said|think|guess(?:ed)?)|de chat (?:zegt|denkt)|ze zeggen)\b/i;
const checking=/\b(?:look(?:ing)? it up|go(?:ing)? to check|i(?:'m| am) checking|let me (?:check|look|see)|give me (?:a )?(?:sec(?:ond)?|minute)|hold on|let.s check|checking|opzoeken|even kijken)\b/i;
const amount=/(?:[$€£]\s*\d|\b\d[\d., ]*\s*(?:dollars?|euros?|pounds?|grand|thousand|bucks?|k)\b|\b\d{1,3}(?:[.,]\d{3})+\b|\b(?:one|two|three|four|five|six|seven|eight|nine|ten|twelve|fifteen|twenty|fifty) (?:hundred|thousand|grand)\b)/i;
const evidence=/\b(?:worth|it(?:'s| is)|that(?:'s| is)|costs?|sold|price|asking|at least|ungraded|raw|quoted|go(?:es|ing) for|actually (?:is|worth)|kost|waard|minstens)\b/i;
const conditional=/\b(?:if (?:this|it|that|you|we)|(?:psa|bgs|cgc) ?(?:[0-9]|ten)|graded|perfect (?:condition|grade)|als (?:ik|je|het|dit))\b/i;
const switchItem=/\b(?:next (?:one|box|item|card|pack)|what about (?:this|that|the next)|another (?:one|item|card)|andere kaart|volgende (?:doos|kaart))\b/i;
const reaction=/\b(?:oh my|no way|say on|dead ?ass|seriously|what the|wow|i can.t believe|that.s (?:crazy|insane)|dat meen je niet)\b/i;
const incomplete=/(?:[,;:-]|\b(?:but|when|because|so|if|need to|have to|going to|say on|at least|the|and|or|we|they|if it|maar|want|dus|omdat|en))\s*$/i;

function scan(lines,duration,allowed,trace){
 const stories=[],pending=[];
 for(const [i,guess] of lines.entries()){
  if(!claim.test(guess.text)||!allowed(guess)||switchItem.test(guess.text))continue;
  const connected=(prev,row)=>row&&allowed(row)&&!prev.chapterEnd&&!row.chapterStart&&
   row.start-prev.end<=3.5&&!switchItem.test(row.text);
  let ask,check=false;
  for(let n=i-1;n>=0&&n>=i-16;n--){
   const l=lines[n];
   if(guess.start-l.start>26||!allowed(l)||!connected(l,lines[n+1])||switchItem.test(l.text))break;
   if(question.test(l.text))ask=n;
   if(checking.test(l.text))check=true;
  }
  if(ask==null)continue;
  const next=lines[i+1];
  const claimEnd=amount.test(guess.text)?i:
   connected(guess,next)&&next.start-guess.end<.8&&amount.test(next.text)?i+1:null;
  if(claimEnd==null)continue;
  let answer,condition,final;
  for(let j=claimEnd+1;j<lines.length;j++){
   const row=lines[j],line=row.text;
   if(!connected(lines[j-1],row)||row.end-guess.end>32||row.end-lines[ask].start>65)break;
   if(checking.test(line))check=true;
   if(answer==null){
    if(claim.test(line))break;
    // A repeated amount with an explicit confirmation is evidence even
    // when the words "I'm checking" were lost in overlapping speech.
    const repeated=/([$€£]\s*\d[\d,.]*)\b.{0,30}\b(?:it.s|that.s|yes|yeah|correct|klopt|ja)\s+\1\b/i.test(line);
    if((check||repeated)&&evidence.test(line)&&amount.test(line)&&!line.trim().endsWith('?')){
     answer=j;
     if(reaction.test(line))final=j;
    }
    continue;
   }
   if(row.start-lines[answer].end>8||claim.test(line))break;
   if(conditional.test(line))condition=j;
   if(condition!=null&&amount.test(line))condition=null;
   if(condition==null&&(reaction.test(line)||amount.test(line)))final=j;
   else if(final!=null&&condition==null)break;
  }
  const first=lines[ask],start=Math.max(0,first.start-.42,lines[ask-1]?.end??0);
  const last=lines[final];
  if(!last||condition!=null||incomplete.test(last.text)||start>first.start+.01){
   const fragment={start,peak:guess.start,end:(lines[condition]??last??lines[claimEnd]).end,interest:true};
   pending.push(fragment);
   trace?.mark(fragment,'deferred','awaiting_tail','context');
   continue;
  }
  const end=Math.min(duration,last.end+.34,lines[final+1]?.start??duration);
  if(end<last.end||last.end-first.start<7)continue;
  const reason='Eerst hoor je wat anderen denken. Daarna wordt de prijs gecontroleerd. Vergelijk ook de voorwaarden.';
  stories.push({start,end,peak:lines[answer].start,kind:'Prijscheck',captions:lines.slice(ask,final+1),
   interest:true,storyArc:true,turnEvidence:lines.slice(i,claimEnd+1).map(l=>l.text).join(' '),
   replyEvidence:lines.slice(answer,final+1).map(l=>l.text).join(' '),
   shareReason:reason,explanation:reason,hook:'',hookAccent:'',checkBeforeUse:true,
   components:{responseSignal:true},categories:['Story','Reaction'],score:70});
 }
 return {stories,pending};
}
module.exports={scan,question};
