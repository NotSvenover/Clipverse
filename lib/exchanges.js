'use strict';
const {privacyRisks,privacyRisk}=require('./privacy-cues');
const terminal=/[.!?]["'”’)]?$/u;
const question=/\?["'”’)]?$/u;
const exclamation=/!["'”’)]?$/u;
const closed=u=>!!u&&terminal.test(u.text)&&!question.test(u.text);
const contains=(u,re)=>!!u&&re.test(u.text);
const signal=(u,key,limit)=>u?.support[key]>=limit;
const prompt=u=>!!u&&u.tokens.length>=5&&question.test(u.text)&&
 /\b(?:what|who|which|when|where|whose|how (?:many|much|long|old))\b/i.test(u.text);
const stall=/\b(?:(?:can['’]t(?: quite)?|cannot|couldn['’]t|don['’]t) (?:remember|recall|think|decide|tell|say|know)|no idea|no clue|i (?:forgot|forget|give up)|what was (?:it|that)|who was (?:it|that)|i['’]m blanking)\b/i;
const confirm=/\b(?:correct|that['’]s (?:it|right)|you got it|you['’]re right|that counts|that['’]ll do|we['’]ll accept (?:it|that))\b/i;
const reported=/\b(?:said|asked|answered|heard|told|looked at|just say|just do|went like|was like|he goes|she goes)\b/i;
const outcome=/\b(?:winner|won|wins|loses|lost|takes (?:it|the win)|has beaten|(?:award|give) (?:it|the point) to)\b/i;
const wonder=/\b(?:i (?:just )?(?:noticed|realized|realised|was thinking)|noticed how|look (?:at|how)|have you (?:ever )?noticed|you (?:guys|both|two) (?:are|have|haven['’]t)|did you see)\b/i;
const suggest=/\b(?:let['’]?s|what if|how about|why don't|can (?:we|you|i)|if you want|you could|we (?:can|could|should)|give it a (?:go|try)|you (?:go|try|do it) first|your turn|watch (?:me|you)|i['’]ll (?:try|do|go)|would you|should we|i dare)\b/i;
const denied=/\b(?:no|nope|nah|never|not (?:gonna|going|letting|allowing|doing)|can['’]t|won['’]t|don['’]t|absolutely not|not a chance)\b/i;
const refuse=/\b(?:(?:not|never) (?:gonna|going to|letting)|won['’]t (?:let|allow)|can['’]t (?:do|let|allow)|not a chance|(?:hell|absolutely|fuck) (?:no|nah|not))\b/i;
const present=/\b(?:(?:present|show|give|bring|offer|introduce) (?:you|to you|our|my)|this is (?:our|my|your)|here(?:['’]s| is) (?:our|my|your)|we (?:brought|made|have) (?:you|our|a))\b/i;
const aside=/^(?:(?:oh+|no+|yeah|wow|yes|ah|let['’]s go|i knew|i told)[,! ]|(?:what|how) (?:the|did))|^[^.!?]{1,28}!$/i;
const info={
 recall:['De vraag, het twijfelen en het antwoord','Controleer de vraag, het gegeven antwoord en de eerste klank van de volgende vraag.'],
 recount:['Het antwoord krijgt later een vervolg','Controleer wie op wie reageert, de namen, het besluit en de laatste uitroep.'],
 reversal:['Een compliment krijgt een onverwacht vervolg','Controleer het compliment en luister naar de omslag en de reactie in de groep.'],
 request:['Een voorstel stuit op verzet','Controleer het voorstel, eventuele ontbrekende woorden en de weigering. Ga na wat er echt is gebeurd.'],
 comparison:['Twee presentaties en een tegenreactie','Controleer beide voorbeelden, de vergelijking en de stemmen die door elkaar praten.']
};

// The ASR can split both a prompt and a response in mid-sentence. A context
// embedding can support a role only if the same three turns are still present
// on the same local clock. Never bridge a removed or re-ordered turn.
function statements(lines,semantics){
 const index=new Map();
 for(const s of semantics){
  if(!s?.support)continue;
  index.set(s.start,index.has(s.start)?null:s);
 }
 const units=[];
 for(let i=0;i<lines.length;i++){
  const l=lines[i],prior=units.at(-1),s=index.get(l.start);
  const local=lines.slice(Math.max(0,i-1),i+2);
  const match=s&&s.end===l.end&&local.every(r=>!r.excluded||r.lightEstimate)&&
   s.evidence===local.map(r=>r.text).join(' ');
  let u=prior;
  if(!prior||terminal.test(prior.text)||l.start-prior.end>1.1||l.chapterStart||lines[i-1]?.chapterEnd||
     prior.last-prior.first>=3||l.end-prior.start>12){
   u={first:i,start:l.start,text:'',tokens:[],terms:[],support:{}};units.push(u);
  }
  u.last=i;u.end=l.end;u.text=(u.text+' '+l.text).trim();u.tokens.push(...l.tokens);u.terms.push(...l.terms);
  if(match)for(const [key,v] of Object.entries(s.support)){
   if(Number.isFinite(v)&&v>0&&v<=1)u.support[key]=Math.max(v,u.support[key]??0);
  }
 }
 return units;
}
function part(kind,a,b,c,d=c){
 if(!a||!b||!c||!d||a.last>=b.first||b.last>=c.first||d.last<c.last||d.end-a.start>48||!closed(d))return;
 return {first:a.first,turn:b.first,reply:c.first,last:d.last,kind,share:info[kind][0],
  note:info[kind][1],wide:true,dialogue:true};
}
function tail(units,i){
 const n=units[i+1];
 return closed(n)&&n.tokens.length<=6&&n.end-units[i].end<=2.4&&aside.test(n.text)?n:units[i];
}
// A quiz has two possible clocks. Hearing a new prompt ends a simple
// question. A confirmed answer may get recounted and judged after the buzzer.
function answer(units,i){
 const a=units[i];
 if(!prompt(a)||stall.test(a.text))return;
 let wait,blocks=0,stalls=0,visibleDoubt=false;
 for(let j=i+1;j<units.length&&units[j].end-a.start<=20;j++){
  const u=units[j];
  if(contains(u,stall)){
   stalls++;
   if(signal(u,'failure',.44))wait??=u;
   if(question.test(u.text)||exclamation.test(u.text))visibleDoubt=true;
   continue;
  }
  if(prompt(u))break;
  if(stalls&&exclamation.test(u.text)&&u.tokens.length<=5){
   visibleDoubt=true;
   if(signal(u,'failure',.5))wait??=u;
   continue;
  }
  if(!wait)continue;
  if(!closed(u)||u.tokens.length>10||++blocks>1)break;
  if(confirm.test(u.text)){
   if(!visibleDoubt)break;
   let story,skipped=0;
   for(let k=j+1;k<units.length&&units[k].end-u.end<24;k++){
    const v=units[k];
    if(prompt(v)&&!reported.test(v.text)&&++skipped>1)break;
    if(!story&&v.start-u.end<9&&reported.test(v.text)&&signal(v,'retell',.5))story=v;
    if(story&&story!==v&&closed(v)&&outcome.test(v.text)&&signal(v,'result',.5))
     return part('recount',a,wait,story,tail(units,k));
   }
   break;
  }
  // An answer-shaped phrase is insufficient on its own. Demand repeated
  // uncertainty, a contrast or outburst and a separate following question.
  if(stalls>=2&&visibleDoubt&&signal(wait,'failure',.5)&&u.tokens.length<=6&&
     u.terms.length&&!/^(?:i|we|you|he|she|they|please|wait|uh|yeah|well|okay|sure)\b/i.test(u.text)&&
     prompt(units[j+1])&&units[j+1].start-u.end<1.6&&!denied.test(u.text))
    return part('recall',a,wait,u);
 }
}
function refusal(units,i){
 const a=units[i];
 if(!suggest.test(a.text))return;
 let offer=false,opposition,first=a;
 for(let j=i+1;j<units.length&&units[j].end-a.start<24;j++){
  const u=units[j];
  if(u.start-a.start<6&&signal(u,'plan',.48))offer=true;
  if(!offer||!denied.test(u.text))continue;
  if(!opposition||u.end-opposition.start>10){opposition=u;continue;}
  if(!closed(u)||!refuse.test(u.text)||!signal(u,'decline',.5))continue;
  // Do not conclude that the proposed activity happened.
  if(u.tokens.length<3&&units[j+1]&&refuse.test(units[j+1].text))continue;
  for(let k=i-1;k>=0&&a.start-units[k].start<=6;k--){
   if(wonder.test(units[k].text)){first=units[k];break;}
  }
  return part('request',first,opposition,u);
 }
}
function reversal(units,i,laughs){
 const a=units[i];
 if(!wonder.test(a.text))return;
 let compliment,thanks;
 for(let j=i+1;j<units.length&&units[j].end-a.start<=28;j++){
  const u=units[j];
  if(!compliment&&signal(u,'praise',.62)&&/\b(?:proud|good|great|impressed|amazing|well done|respect|incredible|brilliant)\b/i.test(u.text))compliment=u;
  if(!compliment)continue;
  if(/\b(?:thanks?|appreciate)\b/i.test(u.text))thanks=u;
  if(!thanks||thanks===u||!/\b(?:normally|usually|always|typically|often|every (?:time|day)|at home|most days)\b/i.test(u.text))continue;
  // A question and its reply can be transcribed in one continuous burst.
  const retort=denied.test(u.text)&&closed(u)&&/\b(?:is|do|are|has|have|would|did)\b/i.test(u.text)?u:units[j+1];
  if(!retort||retort!==u&&(!question.test(u.text)||!denied.test(retort.text)||!closed(retort)))return;
  const r=retort===u?j:j+1;
  if(laughs.filter(s=>s.time>=retort.end-.25&&s.time<retort.end+2.5).length<2)return;
  let end=retort;
  for(let k=r+1;k<units.length&&units[k].end-retort.end<=4.2;k++){
   if(!closed(units[k])||units[k].tokens.length>7||!signal(units[k],'praise',.45))break;
   end=units[k];
  }
  if(end!==retort)return part('reversal',a,compliment,retort,end);
 }
}
function contrast(units,i){
 const a=units[i],b=units[i+1],c=units[i+2];
 if(!present.test(a.text)||!closed(a)||!closed(b)||!signal(b,'demonstrate',.4)||!contains(c,present))return;
 const named=new Set(b.terms.filter(t=>t.length>=4&&!c.terms.includes(t)));
 let challenge;
 for(let j=i+3;j<units.length&&units[j].end-a.start<=39;j++){
  const u=units[j];
  if(!question.test(u.text))continue;
  if(!challenge){challenge=u;continue;}
  if(u.start-challenge.end<1||!u.terms.some(term=>named.has(term))||
     !/\b(?:or|look[s]? like|supposed to be|even|really|kind of)\b/i.test(u.text))continue;
  const answer=units[j+1],echo=units[j+2];
  if(!question.test(answer?.text)||!closed(echo)||echo.tokens.length>6||echo.end-u.end>6)continue;
  if(!answer.terms.some(t=>t.length>=5&&echo.terms.includes(t)))continue;
  return part('comparison',a,challenge,u,echo);
 }
}
function propose(lines,semantics,f){
 if(!Array.isArray(semantics)||!semantics.some(s=>s?.support)||lines.length<3)return [];
 const units=statements(lines,semantics),risks=privacyRisks(lines);
 const out=[];
 for(let i=0;i<units.length;i++){
  if(i&&!terminal.test(units[i-1].text)&&units[i].start-units[i-1].end<.8)continue;
  const item=answer(units,i)||refusal(units,i)||reversal(units,i,f.laughs)||contrast(units,i);
  if(!item||out.some(p=>p.turn===item.turn&&p.reply===item.reply))continue;
  const body=lines.slice(item.first,item.last+1);
  if(privacyRisk(lines,{start:body[0].start,end:body.at(-1).end},risks))continue;
  if(body.some(l=>l.manual||l.locked||l.locks?.captions||l.words?.some(w=>w.locked)))continue;
  out.push(item);
 }
 return out;
}
// A wide interview can remain on one camera throughout a question. In
// addition to at least one clear change in the whole exchange, require
// repeated movement in the same region on its quieter side. A static
// picture, tiny compression changes or one isolated flash are insufficient.
function localActivity(grid,from,to){
 const visible=new Set();
 for(const r of grid.slice(Math.max(0,Math.floor(from)),Math.ceil(to))){
  if(r.changed>24||r.peak<.05||r.next<.015)continue;
  if(visible.has(r.area))return true;
  visible.add(r.area);
 }
 return false;
}
module.exports={propose,localActivity};
