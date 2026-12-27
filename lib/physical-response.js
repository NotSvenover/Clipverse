'use strict';
const nextVoice='De volgende stem begint direct. Luister of de reactie helemaal afloopt.';

// Physical reactions may occupy a tiny camera or just one tile of a call.
// Compare adjacent 64 x 36 luma samples already decoded once per second.
// Check for two changing blocks in a stable area. A zoom, title flash or a
// full-screen cut by itself does not satisfy this test. Never infer identity.
const {privacyRisks,privacyRisk}=require('./privacy-cues');
const valid=v=>Number.isFinite(v)&&v>=0&&v<=1;
const windowOf=(track,a,b)=>track.slice(Math.max(0,Math.floor(a)),Math.ceil(b));
const cues=(rows,a,b)=>rows.filter(r=>r.time>=a&&r.time<b);
function localMotion(data){
 if(!(data instanceof Uint8Array)||data.length%2304)return [];
 const result=[];
 for(let base=0;base<data.length;base+=2304){
  const blocks=new Float32Array(48);
  if(base)for(let y=0;y<36;y++)for(let x=0;x<64;x++){
   const j=base+y*64+x;
   blocks[Math.floor(y/6)*8+(x>>3)]+=Math.abs(data[j]-data[j-2304])/(255*48);
  }
  let peak=0,next=0,area=-1,changed=0;
  blocks.forEach((v,i)=>{
   if(v>.05)changed++;
   if(v>peak){next=peak;peak=v;area=i;}
   else if(v>next)next=v;
  });
  result.push({peak,next,area,changed});
 }
 return result;
}
const local=r=>r.changed<=24&&r.next>.06&&r.peak>.12;
const near=(a,b)=>Math.abs(a.area%8-b.area%8)<=1&&Math.abs((a.area>>3)-(b.area>>3))<=1;
function sustained(grid,a,b){
 const changes=windowOf(grid,a,b).filter(local);
 return changes.some((row,i)=>changes.slice(i+1).some(later=>near(row,later)));
}
const impulse=r=>Math.max(r.hands,r.clapping,r.smack);
const vocal=r=>Math.max(r.shout,r.scream,r.gasp,r.yell);
const usable=r=>r.music<.5&&r.noise<.5&&r.static<.5;
const finished=l=>/[.!?]["'”’)]?$/.test(l.text);
const ask=l=>/\?["'”’)]?$/.test(l.text);
const affirm=l=>finished(l)&&!ask(l);
const reason={
 inspect:['Twijfel, beeldcontrole en geruststelling','Kijk of je de verandering in het juiste deel van het scherm ziet.'],
 impact:['Actie in beeld en een verbaasde vraag','Controleer de actie, de vraag en de reactie erna. Er zit geluid tussen de zinnen.'],
 comeback:['Kritiek, weerwoord en een gebaar','Controleer de eerste woorden en het gebaar bij de laatste uitroep.'],
 surprise:['Actie, stilte en een late uitroep','Bekijk de aanleiding en beluister de uitroep. Een deel van de spraak kan ontbreken.']
};

// A suspicion, a request to change the view, a distinct identification,
// then acceptance. The outcome must introduce a new word.
function inspection(lines,i,f){
 const [first,move,show,last]=lines.slice(i,i+4);
 if(!last||!ask(first)||!/\b(?:is|are|was|were) (?:that|this|those|these|there|you|he|she)\b/i.test(first.text)||
  !/\b(?:show (?:me|us)|look (?:over|up|down|at|around|behind|under)|(?:move|point|turn|lift|tilt|rotate|lower|raise|scroll|pan|zoom) (?:that|this|it|your|the|left|right|in|out|up|down))\b/i.test(move.text)||
  !affirm(show)||!/\b(?:that|it|those|they|this)(?:['’](?:s|re)| (?:is|are|was|were))\b/i.test(show.text)||
  !show.terms.some(w=>w.length>=4&&!first.tokens.includes(w))||
  !affirm(last)||!/\b(?:fine|my (?:bad|mistake)|never ?mind|forget it|all good|no problem|sorry|fair enough|makes sense)\b/i.test(last.text)||
  last.end-first.start>16||!sustained(f.grid,move.start,show.end))return;
 return {first:i,last:i+3,turn:show,reply:last,show:move,kind:'inspect',wide:true};
}

// Only a challenge followed by a concrete reversal and a distinct emphasis
// near its end can use a single percussive burst as supporting evidence.
function comeback(lines,i,f){
 const [first,retort,last]=lines.slice(i,i+3);
 if(!last||!ask(first)||!/\b(?:why (?:can['’]?t|don['’]?t|didn['’]?t|would|did|are) you|aren['’]?t you|shouldn['’]?t you|you (?:supposed|meant) to|how (?:can|could|did) you)\b/i.test(first.text)||
  !affirm(retort)||!/\b(?:i|we|you|they|he|she|my|our|your|it)\b/i.test(retort.text)||
  !/\b(?:won|lost|losing|scored|ahead|winning|first place|beat|better|more than|points?|goals?)\b/i.test(retort.text)||
  !/\b(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|zero|twice|hundred|thousand)\b/i.test(retort.text)||
  !/!["'”’)]?$/.test(last.text)||last.tokens.length<2||last.end-first.start>16)return;
 const peaks=cues(f.sound,Math.max(last.start,last.end-1.6),last.end+.05);
 if(!peaks.some(r=>usable(r)&&impulse(r)>=.5)||!sustained(f.grid,retort.start,last.end))return;
 return {first:i,last:i+2,turn:retort,reply:last,kind:'comeback'};
}

// Two independent groups of sharp sounds, local action through the gap,
// an immediate question about what just happened and a short reaction tail.
// Hands, claps and smacks are correlated. Never count them as separate events.
function impact(lines,i,f){
 const prev=lines[i-1],reply=lines[i];
 if(!prev||!ask(reply)||reply.tokens.length<5||
  !/\b(?:(?:did|have) (?:you|they|he|she) (?:really |seriously |actually )?just|what (?:just happened|happened to)|why did (?:you|they|he|she))\b/i.test(reply.text))return;
 const a=prev.end,b=reply.start;
 if(b-a<3||b-a>12||!finished(prev)||!sustained(f.grid,a,b))return;
 const hits=cues(f.sound,a,b+.2).filter(r=>usable(r)&&impulse(r)>=.2);
 const second=hits.at(-1),first=hits.find(r=>impulse(r)>=.35);
 if(!first||!second||second.time-first.time<1.6||b-second.time>1.5||
    windowOf(f.grid,a,b).some(r=>r.changed>=40)||!windowOf(f.grid,second.time-1,second.time+.6).some(local))return;
 let index=i-1;
 const lead=lines[i-2];
 if(lead&&prev.tokens.length<3&&lead.end<=prev.start&&prev.start-lead.end<.7&&a-lead.start<5&&
   affirm(lead)&&/\b(?:i|my|we|our|this|mine|that)\b/i.test(lead.text))index--;
 return {first:index,last:i,turn:{start:second.time-.55,end:Math.min(b,second.time+.35)},reply,
  gap:{start:a,end:b},show:{start:first.time,end:Math.min(first.time+.5,second.time-.55)},kind:'impact',wide:true};
}

// Repeated game-like bursts and full-frame movement, then a lull. The new
// voice must coincide with movement in one area while the rest stays still.
// Keep the question, its answer and a subsequent first-person reaction.
// No single sound is enough to identify an action or to date a cut.
function surprise(lines,i,f){
 const [first,answer,reply]=lines.slice(i,i+3);
 if(!reply||!ask(first)||first.tokens.length>7||!affirm(answer)||!first.terms.some(w=>answer.terms.includes(w))||
  !affirm(reply)||!/\b(?:i|me|my|we|us|our)\b/i.test(reply.text)||
  !/\b(?:no|nah|hell|impossible|believe|never|insane|unreal|crazy|serious|why|wrong|ridiculous)\b/i.test(reply.text))return;
 const prev=lines[i-1],from=Math.max(prev?.end??0,first.start-24);
 if(first.start-from<6||prev?.chapterEnd||first.chapterStart)return;
 const quiet=cues(f.sound,from,first.start);
 const voice=quiet.findLast(r=>usable(r)&&vocal(r)>=.1&&first.start-r.time>=1.2&&first.start-r.time<11);
 if(!voice||!sustained(f.grid,voice.time,voice.time+4))return;
 const bursts=quiet.filter(r=>usable(r)&&r.gunshot>.55&&r.time<voice.time-2&&voice.time-r.time<14);
 if(bursts.length<3||bursts.at(-1).time-bursts[0].time<1.6)return;
 const action=bursts[0].time,last=bursts.at(-1).time;
 const start=action-.48;
 if(start<from||quiet.some(r=>r.time>=start&&!usable(r)))return;
 const motion=windowOf(f.motion,action,last+.5),still=windowOf(f.motion,voice.time,voice.time+3);
 if(motion.filter(v=>v>.08).length<2||still.length<3||Math.max(...still)>.06||
    !windowOf(f.levels,voice.time,voice.time+2).some(v=>v>.025)||
    !windowOf(f.levels,last+.5,voice.time-1).some(v=>v<.018))return;
 let at=i+2;
 while(at+1<lines.length&&lines[at+1].start-lines[at].end<.7&&
       lines[at+1].end-reply.end<5&&/^(?:(?:no+|nah+|na+|oh+|wow|bro|what|way|man|really)\b[!.?, ]*)+$/i.test(lines[at+1].text))at++;
 const end=Math.min(first.start,voice.time+6);
 return {first:i,last:at,start,setup:{start,end:last},turn:{start:voice.time-.48,end:voice.time+.48},reply,
  gap:{start:voice.time-1.6,end},show:{start:first.start,end:answer.end},kind:'surprise'};
}

function tail(last,next,f){
 const until=Math.min(f.duration,next?Math.max(last.end,next.start-.05):Infinity,last.end+1.25);
 if(last.chapterEnd)return last.end;
 // Do not keep a slate or a new soundtrack just to add breathing room.
 const track=cues(f.sound,last.end,until+.48);
 const jump=track.find(r=>r.music>.65&&f.grid[Math.floor(r.time)]?.changed>36);
 if(jump)return Math.max(last.end,Math.min(until,Math.floor(jump.time)-.05));
 return windowOf(f.levels,last.end,until).some(n=>n>.01)&&
  windowOf(f.grid,last.end,until).some(local)?until:Math.min(until,last.end+.25);
}
function assemble(lines,item,f){
 const {first,last,turn,reply,show,kind,gap,wide}=item;
 const span=lines.slice(first,last+1),intro=span[0],final=span.at(-1);
 const prev=lines[first-1],next=lines[last+1];
 if(span.some((l,j)=>l.excluded&&!(l.pickupOnly&&!j&&kind==='comeback')||j&&
    (span[j-1].chapterEnd||l.chapterStart||l.start<span[j-1].end-.001||
     l.start-span[j-1].end>1.8&&!(gap&&l.start===gap.end&&span[j-1].end===gap.start))))return;
 const start=item.start??(intro.chapterStart||prev?.chapterEnd?intro.start:Math.max(0,prev?.end??0,intro.start-.2));
 const end=next?.chapterStart?final.end:tail(final,next,f);
 const setup=item.setup||intro,peak=turn.start;
 if(start<0||start>intro.start||prev&&start<prev.end||end>f.duration||end<final.end||next&&end>next.start||
    end-start<5||end-start>50||f.openEnd&&end>f.duration-.45||start>=peak||turn.end<=peak||
    turn.end>reply.start||lines.some((l,j)=>(j<first||j>last)&&l.start<end&&l.end>start)||
    privacyRisk(lines,{start,end},f.risks))return;
 const audio=windowOf(f.levels,start,end);
 if(audio.length<Math.floor(end)-Math.floor(start)||audio.some(v=>!Number.isFinite(v)||v<0)||
    !audio.some(v=>v>.008)||!windowOf(f.levels,reply.start,reply.end).some(v=>v>.005)||
    !cues(f.sound,turn.start,turn.end+.5).some(usable))return;
 const [share,note]=reason[kind],warnings=[note],beats=[],gaps=[];
 const at=({start,end})=>({start:start+f.offset,end:end+f.offset});
 const beat=(role,b)=>beats.push({role,...at(b)});
 beat('setup',setup);
 if(show)beat('visual-change',show);
 beat('turn',turn);beat('response',reply);
 if(reply!==final)beat('closing',final);
 if(gap)gaps.push({kind:kind==='surprise'?'audio':'action',...at(gap)});
 if(end-final.end>.45)beat('hold',{start:final.end,end});
 if(next&&next.start-end<.25)warnings.push(nextVoice);
 if(span.some(l=>l.words.some(w=>w.checkText||w.estimated)))warnings.push('Controleer de gemarkeerde woorden tegen het geluid.');
 const chat=cues(f.audience,peak,end).slice(0,8).map(x=>x.time+f.offset);
 // Keep explanations factual. Never promote a sound class to a title,
 // participant, result or an invented subtitle.
 const evidence=turn.text||(kind==='impact'?'Beweging en kort geluid':'Beweging en stemverandering');
 const context=setup.text||'Actie vóór de uitroep';
 return {start,end,peak,kind:share,shareReason:share,storyArc:true,checkBeforeUse:true,
  score:gap?71:82,turnEvidence:evidence,replyEvidence:reply.text,
  viewerEvidence:{context,curiosity:context,payoff:evidence,share,story:true},
  components:{laughter:false,responseSignal:true},
  narrative:{sequence:kind,beats:beats.sort((a,b)=>a.start-b.start),warnings,gaps,laughter:false,
   chat:!!chat.length,audienceTimes:chat,leadLimit:0,...(wide?{preserveScreen:true}:{})},explanation:share+'. '+note};
}

function detect(lines,f,signals){
 if(!signals||!lines.length)return [];
 const {sound,frames}=signals;
 if(!Array.isArray(sound)||!sound.length||sound.some((r,i)=>!r||!Number.isFinite(r.time)||
  r.time<=0||r.time>=f.duration+.05||Math.abs(r.time-(i+1)*.48)>.01||
  ![r.hands,r.clapping,r.smack,r.shout,r.scream,r.gasp,r.yell,r.noise,r.static,r.music,r.gunshot].every(valid))||
  f.duration-sound.at(-1).time>.6)return [];
 const grid=f.grid??localMotion(frames);
 if(grid.length<Math.floor(f.duration)||grid.length!==f.motion.length||!f.motion.every(valid))return [];
 const data={...f,sound,grid,risks:privacyRisks(lines)},out=[];
 for(const [i,l] of lines.entries()){
  if(l.excluded&&!l.pickupOnly||!ask(l))continue;
  const item=inspection(lines,i,data)||impact(lines,i,data)||comeback(lines,i,data)||surprise(lines,i,data);
  if(!item)continue;
  const p=assemble(lines,item,data);
  if(p)out.push(p);
 }
 return out;
}
module.exports={detect,localMotion,nextVoice};
