'use strict';
// The source already cuts between viewpoints. Preserve the spoken exchange
// without inferring which face, costume or speaker belongs to a name.
const game=/\b(?:hide (?:and |n )?seek|hiding spots?)\b/;
const named=/^(?:hey |yo )?([a-z]{2,20}) i (?:can see|see|found|caught|spotted) you$/;
const reversed=/^i (?:can see|see|found|caught|spotted) you ([a-z]{2,20})$/;
const answer=/^(?:(?:no |nah )?(?:its|it is|im|i am)|yes|yeah) ([a-z]{2,20})$/;
const label=s=>s&&!/^(?:me|you|he|she|it|us|we|them|this|that|there|here|now|bro|dude|buddy|man|guys|chat|right|wrong|true|false|okay|fine|good|bad|sorry|done|over|coming|hiding|ready|not|really|actually)$/.test(s);
const echo=/^i (?:can see|see|found|caught|spotted) you$/;
const location=/^(?:im|i am) (?:right )?(?:here|there)$/;
const out=/^(?:(?:oh|fuck|shit|okay|ok|alright|fine|please) ){0,3}(?:come (?:on )?out|(?:ill|i will|im gonna|im going to) come out|(?:im|i am) coming out)(?: (?:now|buddy|bro|dude|of there))?$/;
const aside=/^(?:im coming(?: im coming)?|you (?:suck|are bad) at (?:this|hiding)|(?:oh |holy )?(?:fuck|shit|damn)(?: (?:bro|man|dude))?|okay|all right|you got me)$/;
const preface=/^(?:(?:theres |there is )?(?:something|one thing) i (?:have|need|want|got) to tell you|i (?:have|need|want) to tell you something|i have a confession|can i tell you a secret)$/;
const ask=/^(?:what|what is it|what is that|whats that|what do you mean|yeah|sure|go ahead)$/;
const denial=/^(?:im|i am) (?:actually |really )?not (?:actually |really )?(?:the|a|an) ([a-z]+(?: [a-z]+){0,3})$/;
const reveal=/^(?:its|it is|im|i am|my name is) (?:actually |really )?([a-z]{2,20})$/;
const reaction=/^(?:(?:oh (?:my )?(?:god|gosh|no)|wow|wait|bro) )?(?:(?:thats|that is|youre) (?:even |so much )?(?:worse|better)|no way|what the (?:hell|fuck|heck)|are you serious|youre kidding|you got me|i knew it|oh my (?:god|gosh)|wait what)$/;
const ended=r=>/[^.…][.!?]["'’”]?$/.test(r?.text?.trim()||'');
const sameVoice=(a,b)=>a.speaker!=null&&a.speaker===b.speaker;
function disputed(r){
 const speech=Array.isArray(r.words)?r.words.map(w=>w?.text).join(' '):'';
 return /[@#_/]/.test(r.text+' '+speech)||
  r.words!=null&&speech.toLowerCase().replace(/[^a-z0-9]/g,'')!==r.key.replace(/ /g,'');
}

function exchange(rows,i,call){
 const at=n=>rows[n]?.key||'';
 const reply=answer.exec(at(i+1))?.[1];
 if(!label(call)||!label(reply)||call===reply||sameVoice(rows[i],rows[i+1]))return;
 // A bare "yes, <name>" is ambiguous. Only retain it with a second
 // matching call and answer. Never replace those words with "it's".
 let move=i+2;
 if((echo.test(at(move))||at(move)===at(i))&&at(move+1)===at(i+1))move+=2;
 else if(/^(?:yes|yeah) /.test(at(i+1)))return;
 if(location.test(at(move)))move+=at(move)===at(move+1)?2:1;
 if(!out.test(at(move)))return;
 let n=move+1;
 while(n<=move+4&&(out.test(at(n))||aside.test(at(n))))n++;
 if(preface.test(at(n))){
  n++;
  if(ask.test(at(n)))n++;
 }
 const role=denial.exec(at(n))?.[1],beat=n+1;
 const identity=reveal.exec(at(beat))?.[1];
 if(!role||!label(identity)||role.split(' ').includes(identity)||!reaction.test(at(beat+1))||
    sameVoice(rows[beat],rows[beat+1]))return;
 let last=beat+1;
 if(/^(?:sorry|im sorry|my bad)$/.test(at(last+1))&&ended(rows[last+1])&&rows[last+1].start-rows[last].end<1)last++;
 if(rows[last].end-rows[i].start>36)return;
 for(let j=i;j<=last;j++){
  const r=rows[j],prev=rows[j-1];
  if(!ended(r)||disputed(r)||!Number.isFinite(r.start)||!Number.isFinite(r.end)||r.start<0||r.end<=r.start||
     j>i&&(r.chapterStart||prev.chapterEnd||r.start<prev.end-.001||r.start-prev.end>2))return;
 }
 const parts=move===i+2?[[i,last,.35]]:[[i,i+1],[move,last,.35]];
 return {type:'hidden-identity',parts,beat,name:rows[i].text};
}

function* proposals(rows,source){
 const title=String(source?.title||source?.name||'').toLowerCase().replace(/[^a-z0-9]+/g,' ');
 if(!game.test(title))return;
 for(let i=0;i<rows.length;i++){
  const call=(named.exec(rows[i].key)||reversed.exec(rows[i].key))?.[1];
  if(!call)continue;
  const plan=exchange(rows,i,call);
  if(plan){
   yield plan;
   i=plan.parts.at(-1)[1];
  }
 }
}
module.exports={proposals};
