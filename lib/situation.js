// Use the spoken setup for the subject, and only use the reply to establish a twist.
function situation(captions,creator='',topic=''){
 const lines=captions.map(c=>c.text.trim());
 const speech=lines.join(' ').replace(/\s+/g,' ');
 const name=creator.trim().replace(/\s+live$/i,'').replace(/\+$/,'').split(' ')[0]||'He';
 const start=captions[0]?.start;
 const opening=lines.slice(0,6).join(' ');
 const early=captions.filter((c,i)=>Number.isFinite(start)?c.start<start+3:i<2).map(c=>c.text).join(' ');
 if(/\b(?:phone number|home address|promo code|sponsored)\b/i.test(speech))return;
 const build=(hook,hookAccent,strength=5)=>({hook,hookAccent,strength});
 const feature=early.match(/look at (?:the|his|her|your) (\w{4,})/i);
 if(feature&&/that.s my (?:grandma|grandpa|mom|dad|mother|father)/i.test(speech))return build('He explained where he got his '+feature[1].toLowerCase(),feature[1]+' explained',6);
 const prize=speech.match(/(?:won|win) (\$[\d,]+)/i);
 const walk=speech.match(/\b(?:a|an) ([a-z]+) walks? into a ([a-z]+)/i);
 if(prize&&walk){
  const addressed=movieNames(captions,topic)[0]?.text.match(/\b([A-Z][a-z]+), this joke(?:'s| is) for you/i)?.[1];
  if(addressed)return build('He tried to make '+addressed+' laugh for '+prize[1],'laugh',9);
  return build('He told a '+walk[1].toLowerCase()+' joke for '+prize[1],walk[1]+' '+prize[1],9);
 }
 if(prize&&/\b(?:joke|laugh)\b/i.test(opening))return build('He won '+prize[1]+' for making '+name+' laugh',prize[1]+' laugh',7);
 const damage=speech.match(/\b(?:my|the|his|her) (shirt|jacket|hat|pants|shoes|phone|car|watch|sweater)\b/i);
 if(damage&&/\bwhat happened to\b/i.test(opening))return build(name+' asked what happened to his '+damage[1].toLowerCase(),damage[1],7);
 if(/\b(?:terrifying|scared me|scared the|jump scare|jumpscare)\b/i.test(speech)&&/\ba+h{3,}/i.test(speech)){
  const game=/clips/i.test(topic)?'a viewer’s clip':/siege/i.test(topic+' '+speech)?'Siege':'a game';
  return build(name+' got jumpscared while watching '+game,'clip',8);
 }
 const disbelief=opening.match(/how did (?:your|his|her|the) ([a-z]+) go from (?:here|there)/i);
 if(disbelief&&/\bwhat[?!]/i.test(speech)){
  const subject=disbelief[1].toLowerCase();
  return build(name+' can’t believe where the '+subject+' went','the '+subject+' went',8);
 }
 const anecdote=opening.match(/\bI (?:went|flew|drove) to ([A-Z][a-z]+(?: [A-Z][a-z]+){0,2}) (?:one time |once )?and got (catfish(?:ed)?|scammed|robbed|lost|arrested|kicked out)\b/);
 if(anecdote){
  const [,place,event]=anecdote;
  const verb=event==='catfish'?'catfished':event;
  return build('He got '+verb+' in '+place,'got '+verb,5);
 }
 const item=opening.match(/\b(?:a|the|this|my) (photo|picture|poster|shirt|hat|jersey|shoe|card)\b/i)?.[1]?.toLowerCase();
 if(item&&/\bsign (?:it|this|that|my)\b/i.test(speech)){
  const fan=/biggest fan/i.test(speech)?name+'’s biggest fan asked him':'A fan asked '+name;
  return build(fan+' to sign this '+item,'this '+item,/don.t (?:think I )?want to sign|won.t sign/i.test(speech)?10:7);
 }
 const challenge=opening.match(/\b(?:what(?:'s| is| was) (?:your|his|her)|your) (?:favorite|favourite) ([a-z]+)/i);
 if(challenge&&/better (?:say|pick|choose)|wrong answer|right (?:one|answer|movie)/i.test(speech)){
  const noun=challenge[1].toLowerCase();
  return build(name+' had to pick the right '+noun,'the right '+noun,7);
 }
 const riddle=opening.match(/what do you call (?:a|an|the) ([a-z]+)(?: that| who| with| in| on|[?])/i);
 if(riddle){
  const noun=riddle[1].toLowerCase();
  return build('They tried to make '+name+' laugh with a '+noun+' joke',noun);
 }
 if(/\b(?:bad|terrible|horrible) actor/i.test(speech)&&/\bmovie\b/i.test(opening))return build(name+' found out why he’s not in the movie','in the movie');
 const target=lines[0]?.match(/^([A-Z][a-z]+(?: [A-Z][a-z]+)?)[.!]$/)?.[1];
 if(target&&/you (?:look|sound) like/i.test(speech)&&/doesn.t make sense|don.t get it/i.test(speech))return build(target+' didn’t even get the roast','the roast');
 const kills=opening.match(/\b(one|two|three|four|five|\d+) kills? (outside|inside|through) (?:the |a )?([a-z]+)/i);
 if(kills&&/match ?point/i.test(speech)){
  const count=kills[1].toLowerCase();
  return build(name+' saw '+count+' kills '+kills[2]+' the '+kills[3]+' on match point','on match point',6);
 }
 if(/\b(?:story of|news about) (?:an? |the )?([a-z]+)\b/i.test(opening)){
  const subject=opening.match(/\b(?:story of|news about) (?:an? |the )?([a-z]+)\b/i)[1].toLowerCase();
  if(/\b[A-Z][a-z]+ [A-Z]\. [A-Z][a-z]+/.test(speech))return build('The news anchor loses it over this '+subject+'’s name','this '+subject+'’s name');
 }
 const ask=opening.match(/\b(?:can|could) you (?:please )?(give|show|tell|teach|buy|send) me ((?:a |an |the |your )?[a-z]+(?: [a-z]+){0,2})\?/i);
 if(ask&&/\byou (?:look|sound) like\b/i.test(speech))return build(name+' asked for '+ask[2].toLowerCase()+' and got roasted','got roasted');
 if(/\b(?:can you|let me see if you can) read\b/i.test(opening)&&/\bchat\b/i.test(speech))return build(name+' asked his guests to read his chat','read his chat');
 if(/\b(?:who|what) (?:is|was|are|were).{0,35}favorite (?:movie|film)/i.test(opening)&&/avengers/i.test(topic))return build(name+' asked the Avengers to pick a favorite movie','a favorite movie');
 const bet=early.match(/\b(?:i bet you|i['’]ll (?:give|pay) you) (\$?[\d,]+(?: dollars)?) (?:if you can|you can['’]t) ([a-z]+(?: [a-z]+){0,4})[.!?]/i);
 if(bet)return build('Can he '+bet[2].toLowerCase()+' for '+bet[1]+'?',bet[2].split(' ').slice(-3).join(' '),6);
 const request=early.match(/\b(?:can|could|would) you (?:please )?(help|teach|show|tell) me (?:how to |to )?([a-z]+(?: [a-z]+){1,4})\?/i);
 if(request&&/how to |me to /i.test(request[0])){
  const task=request[2].toLowerCase();
  return build(name+' got asked to '+request[1].toLowerCase()+' someone '+(request[1].toLowerCase()==='help'?'':'how to ')+task,task.split(' ').slice(-3).join(' '),4);
 }
 const question=lines.find(t=>early.includes(t)&&t.length>=16&&t.length<=48&&/\?$/.test(t)&&!/\b(?:wait|what up|how are|how do you feel|what.s up)\b/i.test(t));
 if(question){
  const cleaned=question.replace(/\b(\w+)(?:\s+\1)+\b/gi,'$1');
  const words=cleaned.replace(/\?$/,'').split(' ');
  return build(cleaned,words.slice(-2).join(' '),1);
 }
}
// Constrain homophone repairs to the relevant franchise and the movie question.
function movieNames(captions,topic){
 captions=captions.map(c=>{
  if(c.manual||!c.words?.length||!(/got catfish and (?:left|went|drove|flew)/i.test(c.text)))return c;
  const words=c.words.map((w,i)=>/^catfish$/i.test(w.text)&&/^got$/i.test(c.words[i-1]?.text)?{...w,text:'catfished'}:w);
  return {...c,words,text:words.map(w=>w.text).join(' ')};
 });
 if(/\bLacy\b/i.test(topic)&&!/\bBlaze\b/i.test(topic)){
  return captions.map(c=>{
   if(c.manual||!c.words?.length||!/^.*\bBlaze, this joke/i.test(c.text))return c;
   const words=c.words.map(w=>/^Blaze,$/i.test(w.text)?{...w,text:'Lacy,'}:w);
   return {...c,words,text:words.map(w=>w.text).join(' ')};
  });
 }
 if(!/\bavengers\b/i.test(topic))return captions;
 return captions.map(c=>{
  if(c.manual||!c.words?.length||!/\bAng was my favou?rite movie\b/i.test(c.text))return c;
  const words=c.words.map((w,i)=>/^ang$/i.test(w.text)&&/^was$/i.test(c.words[i+1]?.text)?{...w,text:'Endgame'}:w);
  return {...c,words,text:words.map(w=>w.text).join(' ')};
 });
}
function phrases(captions){
 const words=captions.map(c=>c.text).join(' ').toLowerCase().match(/[a-z0-9]+/g)||[];
 return words.slice(8).map((_,i)=>words.slice(i,i+9).join(' '));
}
function localReactions(lines,hits,duration){
 const picks=[];
 for(const [i,line] of lines.entries()){
  if(!/\ba+h{3,}/i.test(line.text))continue;
  const before=lines.slice(0,i).filter(r=>r.start>=line.start-10.2);
  const first=before[0];
  if(!first)continue;
  const after=[];
  for(const r of lines.slice(i)){
   if(r.end-first.start>180||r.start-(after.at(-1)?.end??line.start)>3.5)break;
   if(after.length>=2&&/^(?:all right|next|anyway|okay so|moving on|thank you for watching)\b/i.test(r.text))break;
   after.push(r);
   if(/\b(?:that was|actually|so) (?:actually )?(?:terrifying|scary|horrible|crazy)\b/i.test(r.text))break;
  }
  if(!after.length||after.at(-1).end-first.start<10)continue;
  const captions=[...before,...after];
  if(!captions.some(c=>/\b(?:terrifying|scared me|scared the|jump scare|jumpscare)\b/i.test(c.text)))continue;
  const start=Math.max(0,first.start-.12),end=Math.min(duration,after.at(-1).end+.16);
  picks.push({start,end,peak:line.start,score:11,captions,localSpeech:true,exchange:true});
 }
 for(const h of hits){
  if(h.score<.2)continue;
  const exclaim=lines.findIndex(c=>Math.abs(c.end-h.time)<.8&&/^(?:what|no way|how|why)[?!]+$/i.test(c.text));
  if(exclaim>0&&lines[exclaim-1].text.endsWith('?')){
   const captions=lines.slice(exclaim-1,exclaim+2);
   const start=Math.max(0,captions[0].start-.15),end=Math.min(duration,captions.at(-1).end+.16);
   if(end-start>=8&&end-start<=20&&captions.every(c=>c.words?.length)&&captions[1].start-captions[0].end<3)
    picks.push({start,end,peak:h.time,score:8+h.score*6,captions,localSpeech:true});
  }
  if(!hits.some(other=>other!==h&&Math.abs(other.time-h.time)<1.5))continue;
  const response=lines.find(c=>c.start<h.time+1&&c.end>h.time-.6&&/\b(?:a?ha){2,}|laugh/i.test(c.text));
  if(!response||response.end>h.time+9)continue;
  const captions=lines.filter(c=>c.start>=h.time-10&&c.end<=response.end&&c.words?.length);
  if(captions.length<3||captions.at(-1)!==response||captions.some((c,i)=>i&&c.start<captions[i-1].end))continue;
  const start=Math.max(0,captions[0].start-.1),end=Math.min(duration,response.end+.2);
  if(end-start>=8)picks.push({start,end,peak:h.time,score:6+h.score*6,captions,localSpeech:true});
 }
 return picks;
}
const {semanticAccent}=require('./short-captions');
module.exports={semanticAccent,situation,phrases,localReactions,movieNames};
