'use strict';
// Work on whole cues. A read-back verifies what the streamer said, not the
// identity of the viewer or the truth of a claim about a game account.
const ended=r=>/[.!?]["'’”]?$/.test(r?.text?.trim()||'');
const read=/^(?:(?:this|that|some|a) (?:guy|dude|viewer|person)|someone|somebody|one of you)(?: in (?:the )?chat)? (?:just |literally )*(?:typed|wrote|sent) ([a-z]+(?: [a-z]+){0,2})$/;
const only=/^(?:(?:he|she|they) (?:didnt|did not) (?:type|say|write|send) anything else|that(?:s| was) (?:it|all (?:he|she|they) (?:typed|wrote|said)))$/;
const literal=/^(?:(?:his|her|their|the) (?:whole |entire )?(?:message|comment) (?:is|was) (?:literally|just)|(?:he|she|they) literally (?:typed|wrote|said))(?: (.+))?$/;
const reply=/^(?:(?:yo|bro|man|dude|yeah|okay|look|hey) )*(?:(?:im|i am) (?:already |still )?(?:working on (?:it|that)|trying|fixing it|getting there)|i know|i get it)$/;
const remedy=/^(?:because )?(?:i(?:ve)? (?:already |just )?(?:have|got|bought|ordered|use|changed|fixed|replaced|practice|train|wash|take)|(?:im|i am) (?:using|getting|changing|fixing|replacing|practicing|training|washing|taking)) (?:\w+ ){1,9}\w+$/;
// Require a concrete connection to the last line even if the speaker
// describes a remedy in different words from the quoted problem.
const subjects=[
 /\b(?:acne|skin|skincare|face|pimples?|breakouts?|cleanser)\b/,
 /\b(?:hair|haircut|barber|trim|shampoo)\b/,
 /\b(?:mic|microphone|sound|audio|volume|gain|echo|headset)\b/,
 /\b(?:lighting|light|lights|brightness|lamp)\b/,
 /\b(?:lag|ping|wifi|internet|router|connection)\b/,
 /\b(?:aim|accuracy|aiming|aimlab|aimlabs)\b/
];
function quote(rows,i,message){
 let n=i+1;
 if(only.test(rows[n]?.key))n++;
 const check=literal.exec(rows[n]?.key);
 if(!check)return;
 if(!check[1])n++;
 if((check[1]||rows[n]?.key)!==message||!ended(rows[n]))return;
 const beat=n+1,last=rows[beat+1];
 if(!reply.test(rows[beat]?.key)||!ended(rows[beat])||!ended(last)||
    !remedy.test(last.key)||/\b(?:you|your|him|her|them|their|not|never)\b|\b(?:because|but|and|with|for|to)$/.test(last.key)||
    !subjects.some(re=>re.test(message)&&re.test(last.key)))return;
 return {parts:[[i,beat+1]],beat};
}

const challenge=/^(?:(?:hey|yo) [a-z]+ |(?:someone|a viewer)(?: in chat)? (?:asks|asked|says|said) )?why (?:should|would) (?:we|i|anyone) (?:listen to|trust) (?:a |an )?([a-z]+)(?: players?)? (?:tier ?list|rankings?|advice)$/;
const tiers=['iron','bronze','silver','gold','platinum','emerald','diamond','master','grandmaster','champion','challenger'];
const tier=s=>tiers.indexOf(s==='plat'?'platinum':s);
const answer=/^(?:(?:second|secondly|actually|because|well|and) )*(?:i (?:just |actually )?(?:solo (?:queued|qed) (?:to |the )?|hit |reached |made it to |got to |am |was )|im )([a-z]+)(?: [1-5]| one| two| three| four| five)?(?: (?:today|yesterday|this (?:morning|season|week)|last (?:night|season|week)))?$/;
const streak=/^every season (?:ive|i have) (?:reached|hit) ([a-z]+) for (?:the )?(?:last |past )?(?:\d{1,2}|two|three|four|five|six|seven|eight|nine|ten) (?:years|seasons)$/;
const comeback=/^(?:does that answer your question|thats why (?:you|you guys) should (?:listen to me|trust my (?:tier ?list|rankings))|so theres your answer)$/;
function rank(rows,i,alleged){
 const floor=tier(alleged);
 if(floor<0||!/[?]["'’”]?$/.test(rows[i].text.trim()))return;
 let beat=i+1;
 // Only bridge an identifiable aside to the author. Never hunt ahead
 // through unrelated conversation for a more impressive rank.
 if(/^(?:first (?:off|of all) )?your (?:twitch )?(?:user ?name|handle) is\b/.test(rows[beat]?.key)){
  beat++;
  while(beat<i+5&&/^(?:so (?:i )?)?you(?:re| are) (?:already |literally )*(?:an? )?(?:psycho(?:path)?|troll|clown|idiot)$/.test(rows[beat]?.key))beat++;
 }else if(!/^(?:someone|a viewer)\b/.test(rows[i].key))return;
 const proof=a=>{
  let b=a;
  while(b<a+2&&rows[b]&&!ended(rows[b]))b++;
  if(!ended(rows[b]))return;
  const [first,history,...rest]=rows.slice(a,b+1).map(r=>r.key).join(' ').split(' and ');
  const rank=answer.exec(first)?.[1];
  if(tier(rank)>floor&&!rest.length&&(!history||streak.exec(history)?.[1]===rank))return b;
 };
 let end=proof(beat);
 if(end==null)return;
 const parts=beat===i+1?[[i,end]]:[[i,i],[beat,end]];
 const more=end+1+Number(/^(?:you can )?check my account$/.test(rows[end+1]?.key));
 const record=proof(more);
 if(record!=null){
  // After dropping an aside, "secondly" would answer a first point the
  // viewer never heard. Use the independent, complete personal record
  // instead, without slicing into a word or splicing separate statements.
  if(beat>i+1&&/^second(?:ly)? /.test(rows[beat].key)&&/^i (?:reached|hit) /.test(rows[more].key)){
   parts[1]=[more,record];
   beat=more;
  }else if(more===end+1)parts.at(-1)[1]=record;
  else parts.push([more,record]);
  end=record;
 }
 if(comeback.test(rows[end+1]?.key)&&ended(rows[end+1]))parts.at(-1)[1]++;
 return {parts,beat};
}
function unsafe(r){
 // Check both readings. A corrected caption can hide a spoken handle.
 const speech=Array.isArray(r.words)?r.words.map(w=>w?.text).join(' '):'';
 return /[@_/#]|\w\.\w/.test(r.text+' '+speech)||
  speech&&speech.toLowerCase().replace(/[^a-z0-9]/g,'')!==r.key.replace(/ /g,'')||
  /\b(?:account|username|user name|handle|password|address|banned|ban|psycho(?:path)?|idiot|clown|troll|moving on|next question)\b/.test(r.key);
}
function* proposals(rows){
 for(let i=0;i<rows.length;i++){
  const r=rows[i],message=read.exec(r.key)?.[1],alleged=challenge.exec(r.key)?.[1];
  if(!(message||alleged)||!ended(r))continue;
  const plan=message?quote(rows,i,message):rank(rows,i,alleged);
  if(!plan)continue;
  const last=plan.parts.at(-1)[1];
  if(rows[last].end-r.start>35||rows.slice(i,last+1).some((q,j)=>j&&
     (q.start-rows[i+j-1].end>2||q.chapterStart||rows[i+j-1].chapterEnd)))continue;
  if(plan.parts.some(([a,b])=>rows.slice(a,b+1).some(unsafe)))continue;
  yield {type:'chat',...plan,name:r.text};
 }
}
module.exports={proposals};
