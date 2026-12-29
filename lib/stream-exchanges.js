'use strict';
// Use a repeated subject as the bridge. A puzzle prompt, swear or a
// surprised face alone cannot tell us whether the exchange is complete.
const ended=r=>/[^.…][.?!]["’”']?$/.test(r?.text?.trim()||'');
const next=(rows,i,sec,re)=>{
 for(let j=i+1;j<rows.length&&rows[j].start-rows[i].end<=sec;j++){
  if(rows[j].chapterStart||rows[j-1].chapterEnd)return;
  if(re.test(rows[j].key))return j;
 }
};
const advice=/^(?:what (?:the (?:hell|fuck) )?does )?(incognito|private browsing|private mode|reader mode|full screen|low latency mode|dark mode) mean$/;
const obstacle=/^(?:whoa |wait |bro )?(?:what (?:the (?:hell|fuck) )?are (?:these|all these)|why (?:do i have|are there) (?:all )?these) (?:fucking |stupid |annoying )?(ads|pop ups|popups|warnings|notifications|errors)$/;
const back=/^(?:ban|time out|mute|where is|wheres) (?:the |that )?(?:guy|person|viewer|dude|one) (?:in chat )?(?:that|who) (?:said|suggested|recommended) (?:try |use )?(.+)$/;
function adviceGoneWrong(rows,i){
 const tag=advice.exec(rows[i].key)?.[1];
 if(!tag||!ended(rows[i]))return;
 const first=rows[i-1]?.key===tag&&ended(rows[i-1])&&rows[i].start-rows[i-1].end<.7?i-1:i;
 const effect=next(rows,i,45,obstacle);
 if(effect===undefined||!ended(rows[effect]))return;
 const reason=obstacle.exec(rows[effect].key)[1];
 const last=next(rows,effect,105,back);
 if(last===undefined||!ended(rows[last])||back.exec(rows[last].key)[1]!==tag)return;
 const complaint=new RegExp('^i (?:cant|can not|cannot) (?:play|read|do (?:it|this)) with (?:all )?(?:these|the) '+reason+'$');
 const failed=last-1>effect&&complaint.test(rows[last-1].key)?last-1:last-2;
 if(failed<=effect||!complaint.test(rows[failed].key)||!ended(rows[failed])||rows[last].start-rows[failed].end>4||
    last-failed===2&&!/^(?:oh my (?:god|gosh) )?i (?:cant|cannot) (?:do (?:it|this)|play)$/.test(rows[failed+1].key))return;
 const end=effect+1<failed&&/^what (?:the (?:hell|fuck) )?is this$/.test(rows[effect+1].key)&&ended(rows[effect+1])&&
  rows[effect+1].start-rows[effect].end<.8?effect+1:effect;
 if(rows.slice(first,last+1).some(r=>/[@#_]|\b(?:username|password|address|sponsor|next game|new game|different game|ad break)\b/i.test(r.text)))return;
 return {type:'advice',parts:[[first,i,.22],[effect,end,.24],[failed,last,.28]],beat:failed,
  name:rows[i].text,title:'Chat suggested '+tag};
}
function puzzle(rows,i){
 const q=rows[i],answer=rows[i+1];
 if(!ended(q)||!answer||answer.start-q.end>2||q.chapterEnd||answer.chapterStart)return;
 // A proposed answer followed by an explicit admission of where it came
 // from. Preserve a little of the thinking pause, not six seconds of typing.
 if(/^name (?:a|an|one) (?:part|component|type|kind|member|element|character) (?:of|from|in) (?:the |a )?[a-z ]{3,42}$/.test(q.key)&&
    ended(answer)&&/^[a-z]{5,}(?: [a-z]+){0,4}$/.test(answer.key)){
  const end=rows[i+2];
  if(ended(end)&&end.start-answer.end<=10&&/^(?:(?:chat|chad|guys|bro) )?(?:(?:im gonna be honest|honestly|to be honest) )?i (?:stole|got|copied|learned) (?:that|this|it) from (?:a|the|some) (?:movie|film|book|video|show)$/.test(end.key)){
   const gap=end.start-answer.end;
   return {type:'admission',parts:gap>2.5?[[i,i+1,.78],[i+2,i+2,.16,.22]]:[[i,i+2,.16]],beat:i+2,name:q.text};
  }
 }
 // Start on the boast if an uncertain prompt is still visible. The same
 // object must be named again in a complete final question.
 const what=/^what (?:the (?:hell|fuck) )?is (?:an? )?([a-z]+(?: [a-z]+){0,2})$/;
 if(!/^(?:name|mame) (?:an? )?[a-z ]{3,32}$/.test(q.key)||!/^(?:oh |bro )?(?:this is|thats|this ones) (?:so |too )?easy$/.test(answer.key)||!ended(answer))return;
 const end=next(rows,i+1,36,what);
 if(end===undefined||end<i+4||end>i+8||!ended(rows[end]))return;
 const item=what.exec(rows[end].key)[1],follow=rows[end+1];
 if(item!==q.key.replace(/^(?:mame|name) (?:an? )?/,'')||!ended(follow)||follow.start-rows[end].end>1.3||
    !/^(?:do you|are you|does it|is that|why (?:is|would)) /.test(follow.key)||
    !/\b(it|them|that|one|those|this)\b/.test(follow.key)&&!item.split(' ').some(k=>follow.key.split(' ').includes(k)))return;
 const guesses=rows.slice(i+2,end);
 if(guesses.some(r=>r.key.split(' ').length>4||/^(?:next|name|mame|new|round|chat|skip|never|no idea)\b/.test(r.key))||
    !ended(guesses.at(-1))||!guesses.some(r=>r.text.endsWith('?'))||rows[end].start-guesses.at(-1).end<1)return;
 return {type:'confidence',context:i,parts:[[i+1,end-1,.37],[end,end+1,.09]],beat:end,name:rows[end].text};
}
function* proposals(rows){
 for(let i=0;i<rows.length;i++){
  const plan=adviceGoneWrong(rows,i)||puzzle(rows,i);
  if(plan&&!rows.slice(plan.context??plan.parts[0][0],plan.parts.at(-1)[1]+1)
   .some(r=>/[@#_]/.test(r.text)||r.words!=null&&
    (!Array.isArray(r.words)||r.words.some(w=>!w||/[@#_]/.test(w.text)))))yield plan;
 }
}
module.exports={proposals};
