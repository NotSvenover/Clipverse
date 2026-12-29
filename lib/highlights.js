const weights={hook:20,entertainment:20,emotion:15,story:15,independence:10,clarity:10,sharing:10};
const avg=a=>a.reduce((s,n)=>s+n,0)/Math.max(1,a.length);
const median=values=>{
 const sorted=values.slice().sort((a,b)=>a-b);
 return sorted[Math.floor(sorted.length/2)]??0;
};
const cap=x=>Math.round(Math.max(0,Math.min(100,x)));
const norm=s=>s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const interruptions=require('./interruptions');
function estimate(parts){
 let total=0,sum=0;
 for(const [key,w] of Object.entries(weights))if(Number.isFinite(parts[key])){
  total+=w;sum+=parts[key]*w;
 }
 return {score:total?cap(sum/total):null,weightUsed:total};
}

const cues={
 Funny:/\b(laughs?|laughter|haha+|hahaha|lacht|gelach|grappig|hilarious|funny)\b/i,
 Shocking:/\b(shocking|shocked|geschokt|schokkend)\b/i,
 Unexpected:/\b(unexpected|suddenly|plot twist|onverwacht|ineens|no way|ongelooflijk)\b/i,
 Emotional:/\b(crying|tears|emotional|huilen|tranen|ontroerd|verdrietig)\b/i,
 Argument:/\b(disagree|you.re wrong|oneens|ongelijk|ruzie|not true|niet waar)\b/i,
 Reaction:/\b(wow|oh my god|holy cow|wauw|oh mijn god)\b/i,
 Gaming:/\b(gameplay|boss fight|respawn|headshot|ranked|level up|game over|gg)\b/i,
 Storytime:/\b(once upon|when i was|let me tell|toen ik|vroeger|er was eens)\b/i,
 Fail:/\b(failed|fail|lost the game|mislukt|verloren|fout gegaan)\b/i,
 Wholesome:/\b(so proud|proud of|trots op|heartwarming|hartverwarmend|thank you so much|dank je wel)\b/i
};
function categories(text,sem){
 const labels=Object.keys(cues).filter(k=>cues[k].test(text));
 const theme={humor:'Funny',surprise:'Unexpected',emotion:'Emotional',conflict:'Argument',gaming:'Gaming',failure:'Fail',kindness:'Wholesome',story:'Storytime',shock:'Shocking',reaction:'Reaction'}[sem?.theme];
 if(theme&&sem.similarity>=.42&&!labels.includes(theme))labels.push(theme);
 return labels;
}

function frameStats(raw){
 const frames=[];
 for(let i=0;i+2304<=raw.length;i+=2304){
  const pixels=raw.subarray(i,i+2304),mean=avg(pixels);
  const contrast=Math.sqrt(avgSquare(pixels,mean));
  let hash='';
  for(let j=0;j<2304;j+=37)hash+=pixels[j]>mean?'1':'0';
  frames.push({clarity:cap(Math.min(contrast*3,mean*4,(255-mean)*4)),hash});
 }
 return frames;
}
function avgSquare(pixels,mean){
 let sum=0;for(const x of pixels)sum+=(x-mean)**2;
 return sum/pixels.length;
}
function similarQuote(left,right){
 const x=new Set(left.split(' ')),y=new Set(right.split(' '));
 return Math.min(x.size,y.size)>=6&&[...x].filter(w=>y.has(w)).length/Math.max(x.size,y.size)>.84;
}
// Story detectors do not all supply a quote key. Compare the actual
// dialogue too before treating two overlapping proposals as independent.
function repeatedDialogue(a,b){
 const key=p=>norm(p.captions.map(c=>c.text).join(' '));
 const left=key(a),right=key(b);
 return left===right||similarQuote(left,right);
}
function duplicate(a,b){
 if(interruptions.overlap(a,b))return true;
 if(a.quoteKey&&b.quoteKey&&similarQuote(a.quoteKey,b.quoteKey))return true;
 return !!a.signature&&a.signature===b.signature&&(!a.quoteKey||!b.quoteKey||a.quoteKey===b.quoteKey);
}
const sentenceEnd=s=>/[.!?…]["'”’]?$/.test(s.text.trim());
const resolvedEnding=s=>/[.!]["'”’]?$/.test(s.text.trim())&&!/(?:\.{2,}|…)["'”’]?$/.test(s.text.trim());
function bounds(t,speech,duration,target,levels,visuals){
 let start=Math.max(0,t-target*.4),end=Math.min(duration,start+target);
 const near=speech.filter(s=>s.end>=t-3&&s.start<=t+3);
 if(near.length){
  let i=speech.indexOf(near[0]),j=speech.indexOf(near.at(-1));
  while(i>0&&speech[i].start-speech[i-1].end<4&&
   (t-speech[i-1].start<=target*.45||!sentenceEnd(speech[i-1])))i--;
  while(j+1<speech.length&&speech[j+1].start-speech[j].end<4&&
   (speech[j].end<t+3||!resolvedEnding(speech[j])||speech[j].end-speech[i].start<target*.7))j++;
  if(!resolvedEnding(speech[j]))return null;
  start=Math.max(0,Math.min(t-1,speech[i].start-.2),speech[i-1]?.end??0);
  end=Math.min(duration,Math.max(t+2,speech[j].end+.5),speech[j+1]?.start??Infinity);
 }else{
  while(start<t-2&&levels[Math.floor(start)]<.004&&visuals[Math.floor(start)]<.015)start++;
  while(end>t+4&&levels[Math.ceil(end)-1]<.004&&visuals[Math.ceil(end)-1]<.015)end--;
 }
 for(const s of speech){
  if(s.start<start&&s.end>start)start=s.start;
  if(s.start<end&&s.end>end)end=s.end;
 }
 return end-start>=5&&end-start<=Math.max(90,target)&&start<t&&end>=t+1.5?{start,end}:null;
}

// Optional, source-relative measurements. Counts are per second after spam filtering.
function signals(input={}){
 const {speakers=[],chat=[],emotes=[]}=input;
 if(![chat,emotes].every(a=>Array.isArray(a)&&a.length<=7201&&a.every(n=>Number.isSafeInteger(n)&&n>=0&&n<=1e7))||
  !Array.isArray(speakers)||speakers.length>2000||!speakers.every(s=>s&&Number.isFinite(s.start)&&Number.isFinite(s.end)&&s.start>=0&&s.end>s.start&&typeof s.id==='string'&&s.id.length<=48))throw Error('Ongeldige spreker- of publieksgegevens.');
 const audience=[];
 for(const counts of [chat,emotes])for(let time=15;time<counts.length;time++){
  const baseline=counts.slice(Math.max(0,time-60),time),mean=avg(baseline);
  const z=(counts[time]-mean)/Math.max(1,Math.sqrt(avgSquare(baseline,mean)));
  if(z>=2&&counts[time]>=3)audience.push({time,z});
 }
 return {speakers:speakers.map(({id,start,end})=>({id,start,end})),audience,hasChat:!!(chat.length||emotes.length)};
}
// Rhythmic bursts can also be speech or percussion. Do not label them as laughter.
function bursts(samples){
 const envelope=[];
 for(let i=0;i<samples.length;i+=800){
  let sum=0;
  for(let j=i;j<Math.min(i+800,samples.length);j++)sum+=samples[j]**2;
  envelope.push(Math.sqrt(sum/800));
 }
 return Array.from({length:Math.ceil(envelope.length/20)},(_,second)=>{
  const region=envelope.slice(second*20,second*20+30),floor=Math.max(.006,avg(region));
  const peaks=[];
  region.forEach((v,i)=>{
   if(v>floor*1.35&&v>=region[i-1]&&v>region[i+1]&&
      (!peaks.length||i-peaks.at(-1)>=3&&region.slice(peaks.at(-1),i).some(n=>n<floor*.7)))peaks.push(i);
  });
  return peaks.length>=3&&peaks.slice(1).every((n,i)=>n-peaks[i]<=8);
 });
}
function paceAt(t,segments,levels,visuals,start,end){
 const first=Math.ceil(start),last=Math.floor(end);
 let quiet=0,samples=0;
 for(let i=first;i<last;i++){
  if(!Number.isFinite(levels[i])||!Number.isFinite(visuals[i]))continue;
  samples++;
  if(levels[i]<.004&&visuals[i]<.015)quiet++;
 }
 let before=null,after=null;
 if(t-4>=start&&t+4<=end){
  const words=segments.filter(s=>s.timing!=='estimated'&&s.end>t-4&&s.start<t+4).flatMap(s=>require('./short-captions').timedWords(s)||[]);
  const count=from=>words.filter(w=>w.start>=from&&w.start<from+4&&norm(w.text)).length;
  const a=count(t-4),b=count(t);
  if(a>=4&&b>=4){before=a;after=b}
 }
 const quietShare=samples>=5?Math.round(100*quiet/samples):null;
 const delta=(before!==null&&after>=before*1.5?6:0)-(quietShare>25?Math.min(18,Math.round((quietShare-25)*.4)):0);
 return {before,after,quietShare,delta};
}
// Check continuity for longer edits. These signals do not measure actual viewer retention.
function sustainedStory(c,speech,levels,visuals){
 let idle=0,active=0;
 for(let i=Math.floor(c.start);i<Math.ceil(c.end);i++){
  const spoken=speech.some(s=>s.start<i+1&&s.end>i&&s.end-s.start<=12);
  if(spoken||(visuals[i]>.025&&levels[i]>.005)){active++;idle=0}
  else if(++idle>=4)return false;
 }
 return active>=.7*(c.end-c.start);
}
function chooseBounds(t,speech,duration,target,levels,visuals,range,margin=0,reference,framesBySecond){
 if(!range)return bounds(t,speech,duration,target,levels,visuals);
 const story=range==='story',compact=range==='compact'||story,auto=range==='auto';
 const [min,max]=story?[Math.min(12,Math.max(8,duration-.5)),60]:compact?[8,45]:auto?[5,60]:range.split('-').map(Number);
 // Keep context for a question and its response. Short isolated reactions need less lead-in.
 const around=speech.filter(x=>x.end>=t-6&&x.start<=t+8);
 const question=around.some(x=>x.start<=t&&x.text.trim().endsWith('?'));
 // Preserve an early challenge through later guesses if the topic keeps developing.
 const challenge=story&&speech.findLast(s=>s.end<=t&&t-s.start<=55&&
  /\b(?:if (?:you|he|she|they|i) (?:win|lose|guess|fail)|bet you|challenge|million dollars?|has to choose|moet kiezen|als je wint|ik wed)\b/i.test(s.text)&&
  !speech.some(x=>x.start>s.start&&x.start<t&&/^(?:next (?:clip|round|up)|on to the next|volgende clip)\b/i.test(x.text.trim())));
 const opener=challenge||story&&speech.findLast(s=>s.end<=t&&t-s.start<=30&&/\?["’”]?\s*$/.test(s.text));
 const closing=story&&speech.find(s=>s.start>=t&&s.start<=t+6&&resolvedEnding(s));
 const extended=opener&&closing&&closing.end-opener.start<=max&&sustainedStory({start:opener.start,end:closing.end},speech,levels,visuals);
 const exchange=story?speech.filter(s=>s.start>=t-12&&s.start<=t+7&&s.end>=t-12):[];
 const beats=new Set(exchange.map(s=>norm(s.text)).filter(Boolean)).size;
 const natural=story?Math.min(30,Math.max(min,15+2*Math.min(6,beats),closing?closing.end-t+8:0)):13;
 const suggested=story?require('./reference-timing').suggest(reference,beats,challenge,question,natural):natural;
 const ideal=extended?Math.max(min,Math.min(max,closing.end-opener.start+1)):compact?suggested:auto?(question?30:around.length?20:12):(min+max)/2;
 const valid=c=>c&&c.end-c.start>=min&&c.end-c.start<=max;
 let best=null,loss=Infinity;
 const setup=extended?opener:around.findLast(s=>s.end<=t&&t-s.end<=5&&/\?\s*$/.test(s.text));
 // Penalize missing a nearby response more than an extra few seconds.
 const nextTopic=compact&&speech.find(s=>s.start>=t+2&&s.start<=t+12&&
  /^(?:let['’]s (?:play|move on|watch|check out|go to)|next (?:up|clip|one|round)|on to the next|now for the next)\b/i.test(s.text.trim()));
 const reply=extended?closing:compact&&speech.find(s=>s.start>t&&s.start<=t+4&&(!nextTopic||s.start<nextTopic.start));
 function consider(c){
  if(!valid(c))return;
  const last=speech.findLast(s=>s.start<c.end);
  if(last&&last.end>=t&&last.end<=c.end&&resolvedEnding(last)){
   const end=Math.min(c.end,Math.max(c.start+min,last.end+.5));
   const firstQuiet=Math.ceil(end),lastQuiet=Math.floor(c.end);
   if(firstQuiet<lastQuiet&&levels.length>=lastQuiet&&visuals.length>=lastQuiet&&levels.slice(firstQuiet,lastQuiet).every(value=>value<.004)&&
    visuals.slice(firstQuiet,lastQuiet).every(value=>value<.015))c={...c,end};
  }
  if(margin&&(t-c.start<margin||c.end-t<margin))return;
  if(framesBySecond?.length&&require('./inset-video').brokenScene(framesBySecond.slice(Math.ceil(c.start),Math.ceil(c.end))))return;
  if(story&&c.end-c.start>20&&!sustainedStory(c,speech,levels,visuals))return;
  const first=story&&speech.find(s=>s.end>c.start&&s.start<c.end);
  const lead=first?Math.max(0,first.start-c.start-1)*5+(/^(?:um+|uh+|anyway|so yeah|dus ja|eh+)\b/i.test(first.text.trim())?6:0):0;
  const late=story&&!extended&&!setup?Math.max(0,t-c.start-6)*1.8:0;
  const cost=late+lead+Math.abs(c.end-c.start-ideal)+.6*Math.abs(extended?c.start-opener.start:t-c.start-ideal*.4)+
   (nextTopic&&c.end>nextTopic.start?max:0)+
   (compact&&reply&&c.end<reply.end?max:0)+
   (story&&speech.some(s=>s.start<c.end-.1&&s.end>c.end+.1)?max:0)+
   (setup&&c.start>setup.start?max:0);
  if(cost<loss){best=reference&&story?{...c,timingBasis:{count:reference.count,ideal,complete:!!extended}}:c;loss=cost}
 }
 for(const size of (compact?[ideal,min,18,24,30,max]:[ideal,min,max]))consider(bounds(t,speech,duration,size,levels,visuals));
 if(!around.length&&!best){
  const n=Math.min(ideal,duration),start=Math.max(0,Math.min(t-n*.4,duration-n));
  consider({start,end:start+n});
 }else if(around.length){
  for(let i=0;i<speech.length;i++){
   const first=speech[i],prev=speech[i-1];
   if(first.start>t||first.start<t-max||prev&&!sentenceEnd(prev)&&first.start-prev.end<1)continue;
   const start=Math.max(0,prev?.end??0,first.start-.2);
   if(start>=t)continue;
   for(let j=i;j<speech.length;j++){
    const last=speech[j];
    if(last.end-start>max||j>i&&last.start-speech[j-1].end>5)break;
    if(last.end<t||!resolvedEnding(last))continue;
    const end=Math.min(duration,last.end+.5,speech[j+1]?.start??Infinity,start+max);
    if(end>=last.end)consider({start,end});
   }
  }
 }
 return best;
}
function inspect({storyMix=false,fullSearch=false,audit,reference,guardInsets=false,margin=0,excluded=[],range,levels,visuals,frames,segments,semantics,duration,target,threshold,offset,startLimit,endLimit,faces=[],pulses=[],audience=[],hasChat=false}){
 const proposals=[];
 const automatic=fullSearch&&(range==='story'||range==='auto');
 const counts=new Map();
 for(const s of segments)counts.set(norm(s.text),(counts.get(norm(s.text))||0)+1);
 const clean=segments.filter(s=>counts.get(norm(s.text))<3);
 const adverts=interruptions.detect({segments:clean,duration})
  .filter(item=>item.confirmed&&item.reason==='Sponsorboodschap of verkoopcode');
 for(let t=Math.max(1,Math.ceil(startLimit));t<=endLimit&&t<duration-1;t++){
  if(audit)audit.seconds++;
  const span=Math.max(90,target*1.3),from=Math.max(0,Math.min(t-span*.5,duration-span)),to=Math.min(duration,from+span);
  const local=levels.slice(Math.max(0,t-45),Math.max(0,t-3));
  const baseline=local.length>=8?local:levels.slice(Math.floor(from),Math.ceil(to));
  const base=median(baseline),variation=median(baseline.map(value=>Math.abs(value-base)));
  const energy=levels[t];
  const recent=median(levels.slice(Math.max(0,t-4),t));
  const relative=(energy-base)/Math.max(.004,base*.5,3*variation);
  const onset=(energy-recent)/Math.max(.004,recent,variation);
  const audio=Number.isFinite(energy)?cap(30*Math.max(0,relative,onset)):null;
  const motion=visuals.slice(Math.floor(from),Math.ceil(to));
  const visual=cap(650*Math.max(0,(visuals[t]||0)-median(motion)));
  const line=clean.find(s=>s.start<=t&&s.end>t);
  const sem=line&&semantics.find(s=>s.start===line.start&&!segments.some(r=>counts.get(norm(r.text))>=3&&s.evidence?.includes(r.text)));
  const tags=categories(line?.text||'',sem);
  const lips=faces[t]?.faces?.some(f=>f.lipMotion>12);
  const expression=faces.slice(t,t+3).some(frame=>frame.faces.some(f=>f.mouthChange>.16&&f.lipMotion>8));
  const rhythmic=pulses.slice(t,t+3).some(Boolean);
  const crowd=audience.find(a=>a.time>=t-1&&a.time<=t+4&&a.z>=2);
  const meaning=Math.max(sem?.score||0,tags.length?55:0);
  const eventAudio=levels.slice(Math.max(0,t-3),t+7);
  const elevated=Math.max(.012,base*1.6,base+variation*3);
  const sustained=eventAudio.length>=7&&eventAudio.filter(value=>value>=elevated).length>=eventAudio.length*.8;
  const speechReaction=line&&!sustained&&audio>=36&&(rhythmic||expression||visual>=16||crowd);
  if(sustained&&!meaning&&!crowd)continue;
  if(meaning<45&&!speechReaction&&!(expression&&rhythmic&&line)&&!(visual>=28&&(audio>=25||lips||crowd))&&!(crowd&&audio>=40))continue;
  const mixed=storyMix&&range==='story';
  const context=clean.filter(s=>s.start<to&&s.end>(mixed?Math.max(0,t-130):from));
  if(audit)audit.signals++;
  // Only a verified setup, progression and payoff can override the ordinary
  // local timing estimate. Keep signal baselines and manual ranges local.
  const arc=(mixed||automatic)&&require('./story-arc').arc(t,automatic?clean:context,duration,levels,visuals,{fullSearch:automatic});
  const complete=arc&&t-arc.start>=margin&&arc.end-t>=margin&&
   (!guardInsets||!require('./inset-video').brokenScene(faces.slice(Math.ceil(arc.start),Math.ceil(arc.end))));
  const cut=complete?arc:chooseBounds(t,context,duration,target,levels,visuals,range,margin,reference,guardInsets?faces:null);
  if(!cut)continue;
  if(audit)audit.cuts++;
  const {start,end}=cut;
  if(adverts.some(item=>interruptions.overlap(item,cut)))continue;
  if(excluded.some(x=>x.start<offset+end&&x.end>offset+start))continue;
  const speech=(automatic&&complete?clean:context).filter(s=>s.end>start&&s.start<end);
  const text=speech.map(s=>s.text).join(' ');
  if(/\bloading[,!. ]+please wait\b/i.test(text))continue;

  const sample=frames.slice(Math.floor(start),Math.ceil(end));
  const clarity=sample.length?cap(avg(sample.map(f=>f.clarity))):null;
  if(clarity!==null&&clarity<12)continue;
  if(audit)audit.clear++;
  const post=levels.slice(t+1,Math.min(t+6,Math.ceil(end)));
  const tail=visuals.slice(t+1,Math.min(t+6,Math.ceil(end)));
  const response=post.filter(v=>v>Math.max(.004,base*.65)).length;
  const follow=tail.filter(v=>v>.015).length;
  const setup=speech.find(s=>s.end<=t);
  const reply=speech.find(s=>s.start>t);
  const last=speech.at(-1);
  const turns=speech.some((s,i)=>i&&s.speaker&&speech[i-1].speaker&&s.speaker!==speech[i-1].speaker);
  const labels=categories(text,sem);
  if(expression&&rhythmic&&!labels.includes('Reaction'))labels.push('Reaction');
  const ongoing=levels.slice(Math.ceil(end),Math.ceil(end)+2);
  if(!last&&end<duration-2&&levels[Math.floor(end)-1]>.008&&ongoing.every(n=>n>.008)&&!crowd)continue;
  if(!meaning&&!crowd&&!speechReaction&&!(expression&&rhythmic&&line)&&(!response||!follow))continue;
  if(!speech.length&&!crowd&&end-start>20){
   const active=visuals.slice(Math.floor(start),Math.ceil(end)).filter((v,i)=>v>.015||levels[Math.floor(start)+i]>.006);
   if(active.length<(end-start)*.35)continue;
  }
  if(speech.length&&(!resolvedEnding(last)||(!setup&&!reply&&norm(text).split(' ').length<7))&&!crowd)continue;
  if(!speech.length&&(!follow||response<2||visual<35)&&!crowd)continue;
  if(motion.filter(v=>v>=visuals[t]*.8).length>motion.length*.22&&!meaning&&!crowd)continue;
  if(!speech.length&&sample.length&&new Set(sample.map(f=>f.hash)).size<4)continue;
  const intro=speech[0],opening=visuals.slice(Math.floor(start),Math.floor(start)+3);
  const pace=paceAt(t,speech,levels,visuals,start,end);
  const parts={
   hook:intro?cap(100-15*(intro.start-start)-(/^(and|but|dus|en|maar)\b/i.test(intro.text)?35:0)):cap(Math.max(...opening,0)*600),
   entertainment:cap(Math.max(meaning,visual,sustained?0:(audio??0)*.65)*(0.5+Math.min(.5,(response+follow)*.1))+(crowd?15:0)+(expression?5:0)+(rhythmic&&!sustained?5:0)+pace.delta),
   emotion:meaning&&labels.some(k=>['Emotional','Shocking','Funny','Reaction','Argument','Wholesome'].includes(k))?cap((audio??meaning)*.4+meaning*.6):null,
   story:speech.length?cap((setup?30:0)+(reply||turns?30:0)+(resolvedEnding(last)?40:0)):null,
   independence:intro?cap((resolvedEnding(last)?50:0)+(/^(and|but|it|this|that|dus|en|maar|dit|dat)\b/i.test(intro.text)?0:50)):null,
   clarity,
   sharing:crowd?cap(crowd.z*25):null
  };
  const rating=estimate(parts);
  if(audit)audit.stories++;
  if(rating.score<Math.max(35,threshold))continue;
  const peak=offset+t;
  const evidence=[['Aanleiding',setup],['Moment',line],['Vervolg',reply],['Slot',last]]
   .filter(([,s],i,a)=>s&&a.findIndex(x=>x[1]===s)===i)
   .map(([role,s])=>({role,time:offset+s.start,text:s.text}));
  const measurements=[];
  if(cut.storyArc)measurements.push({role:'Opbouw',time:offset+start,text:'Uitdaging en ontknoping bij elkaar gehouden.'});
  if(cut.timingBasis)measurements.push({role:'Clipduur',time:peak,text:cut.timingBasis.complete?'Vraag en afloop bij elkaar gehouden.':'Richtduur '+Math.round(cut.timingBasis.ideal)+' s op basis van het gesprek en '+reference.count+' TikToks en Shorts. De knip volgt het fragment.'});
  if(pace.before!==null)measurements.push({role:'Spreektempo',time:peak,text:pace.before+' woorden in de vier seconden ervoor en '+pace.after+' erna.'});
  if(pace.quietShare!==null)measurements.push({role:'Rust',time:offset+start,text:pace.quietShare+'% van de gemeten seconden met weinig geluid én beweging.'});
  if(pace.delta)measurements.push({role:'Correctie entertainment',time:peak,text:(pace.delta>0?'+':'')+pace.delta+' punten vóór begrenzing voor tempo en rust.'});
  const quote=(line||intro)?.text.trim();
  const opener=intro?.text.trim(),ending=last?.text.trim();
  const stamp=peak+' s';
  const titles=quote?['“'+quote+'”',opener!==quote?'“'+opener+'” · '+stamp:'Uit de opname op '+stamp+' · '+quote,ending!==quote?'Slot · “'+ending+'”':'Fragment vanaf '+Math.floor(start+offset)+' s · '+quote]:
   [(visual>=28?'Beeldwisseling op ':'Moment op ')+stamp,'Vóór en na '+stamp,'Het fragment van '+Math.floor(start+offset)+' tot '+Math.ceil(end+offset)+' s'];
  const missing=['emotieherkenning','akoestische lachdetectie','interpretatie van mimiek'];
  if(!hasChat)missing.push('publieksreacties');
  if(!speech.length||!speech.every(s=>s.speaker))missing.push('sprekerlabels');
  if(!speech.length)missing.push('bruikbare spraak');
  if(!sem)missing.push('semantische gelijkenis');
  if(audio===null)missing.push('audio');
  if(!faces[t]?.faces.length)missing.push('gezicht bij piek');
  proposals.push({...cut,...rating,peak:t,components:{...parts,audioChange:audio,audioBaseline:base,sustainedAudio:sustained,visualChange:visual,semanticSimilarity:sem?cap(sem.score):null},
   categories:labels,titles,missing,evidence,measurements,context:automatic&&complete?[offset+Math.min(from,start),offset+Math.max(to,end)]:[offset+from,offset+to],weights,
   confidence:sem&&setup&&reply&&resolvedEnding(last)?'gemiddeld':'laag',
   semantic:sem||null,captions:speech,quoteKey:norm(text),
   signature:frames.slice(t-1,t+3).map(f=>f.hash).join(''),
   explanation:'Rond '+peak+' s '+(sem?'lijkt het gesprek op het thema ‘'+sem.theme+'’':line?'valt een uitspraak op':'verandert het beeld')+'. '+response+' audiosamples boven de lokale drempel en '+follow+' beeldveranderingen in de volgende '+tail.length+' s.'+(expression?' Mondbreedte ten opzichte van oogafstand verandert.':lips?' Mondbeweging gemeten.':'')+(rhythmic?' Ritmische audiopulsen.':'')+(turns?' Sprekerwissel.':'')+(crowd?' Publiekspiek op '+(offset+crowd.time)+' s.':'')+' Controleer betekenis en afloop.'});
 }
 return proposals;
}
module.exports={sustainedStory,paceAt,chooseBounds,bursts,signals,inspect,frameStats,estimate,duplicate,repeatedDialogue,categories};
