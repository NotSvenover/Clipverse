'use strict';
const {privacyRisk,privacyRisks}=require('./privacy-cues');
const {sparseSegment}=require('./short-captions');
const {overlap}=require('./interruptions');

// Use the original one-second grid. An explicit choice can end in silence.
// For a spoken reaction, preserve the reply and any closely linked closing.
// Neither path identifies the result, an emotion, or the person in the frame.
const width=64,height=36,area=width*height;
const prompt=/\b(?:guess (?:the|which|who|how|what)|name (?:a|an|one)|what(?:'s| is) (?:in|behind|under|your guess)|which (?:one|box|door|card)|pick (?:a|one)|choose (?:a|one)|last (?:try|attempt|chance)|raad (?:de|het|eens|welke|wie|wat)|noem een|wat zit (?:er|in|achter)|welke (?:deur|doos|kaart|kies)|kies (?:een|er)|laatste (?:kans|poging))\b/i;
const choice=/\b(?:i(?:['’]m| am) going (?:with|to say)|i(?:['’]ll| will) (?:go with|pick|take|choose|say)|i (?:pick|choose|think)|my (?:final )?(?:answer|guess) is|lock (?:it|that) in|here we go|open (?:it|the|that)|ik (?:kies|denk|neem|ga voor)|mijn antwoord is|maak (?:hem|het|de) open|daar gaan we)\b/i;
const request=/\b(?:show (?:me|us) (?:the|your|what)|look (?:behind you|under the)|watch (?:this|what happens)|turn (?:it|the .+) over|kijk (?:eens )?(?:achter je|onder de|wat er gebeurt)|laat (?:me|ons) .+ zien|draai (?:het|hem|de .+) om)\b/i;
const challenge=/\b(?:did you (?:really|actually|just)|why (?:did|would) you|are you (?:serious|kidding)|heb je (?:echt|net)|waarom (?:doe|deed|zou) je|meen je (?:dat|dit))\b/i;
const reaction=/\b(?:no way|what (?:the|just|did)|how did|holy|oh my|wow|wait,? what|i knew it|that['’]s (?:crazy|impossible|insane)|dat meen je niet|hoe dan|wat gebeurt|hoe (?:deed|kan|heb)|ongelooflijk|echt niet|wauw)\b/i;
const continuation=/^(?:because|but|that['’]s|i thought|i can['’]t|want|maar|ik dacht|dat is|omdat)\b/i;
const reset=/\b(?:next (?:round|question|player|video|clip|one)|new round|moving on|volgende (?:ronde|vraag|speler|video))\b/i;
const stop=/\b(?:sponsor(?:ed)?|gesponsord|brought to you by|promo ?code|discount code|kortingscode|reclame\w*|commercial break|ad break|subscribe|abonneer|phone number|telefoonnummer|address|adres|wachtwoord|password|credit card|social security|pincode|doxx?|log ?in|sign in|inloggen)\b|@|\d{6}/i;
const complete=s=>!!s&&/[.!?]["'’”)]?$/.test(s)&&!/(?:\.\.|\b(?:and|but|because|so|if|en|maar|omdat|dus|als|my answer is|i think|ik denk|mijn antwoord is))[.!?]+$/i.test(s);
const valid=x=>Number.isFinite(x)&&x>=0&&x<=1;
const blocked=c=>c.manual||c.private||c.sensitive||c.privacyReview||c.blocked||c.chapterEnd||c.laugh||
 c.repetitionDetected||c.loopAdjusted||c.quality===null||c.quality<.5||!c.text?.trim()||sparseSegment(c)||stop.test(c.text)||reset.test(c.text);

function enabled(source,job,options){
 return options.asr&&options.selection==='auto'&&!options.fastLive&&!options.humorOnly&&
  !source.liveWindow&&!source.temporary&&(!source.radar||!!source.radar.scan)&&
  ![source,job].some(x=>x.private||x.privacyReview||x.sensitive);
}

// Subtract each frame's mean and compare the spatial distribution as well
// as its strength. A brightness/contrast change preserves that distribution.
function changed(frames,a,b){
 let x=0,y=0,xx=0,yy=0,xy=0;
 for(let i=0;i<area;i++){
  const u=frames[a*area+i],v=frames[b*area+i];
  x+=u;y+=v;xx+=u*u;yy+=v*v;xy+=u*v;
 }
 xx-=x*x/area;yy-=y*y/area;xy-=x*y/area;
 return Math.min(xx,yy)>area*12**2&&xx+yy-2*xy>area*22**2&&xy<.94*Math.sqrt(xx*yy);
}
function reveal({frames,motion},t){
 return motion[t]>=.08&&motion[t-2]<.04&&motion[t-1]<.04&&motion[t+1]<.04&&motion[t+2]<.04&&
  changed(frames,t-1,t)&&changed(frames,t-1,t+2);
}

// The older dialogue detector can also propose a story solely because a
// motion peak preceded an exclamation. Check the image on both sides of
// that gap, including two samples after the change. A flash has two edges.
// Stories with independent speech or physical evidence keep their own checks.
function supported(p,{frames,motion,offset=0}){
 const gap=p.narrative?.beats?.find(b=>b.role==='visual-change');
 if(!gap||p.narrative.sequence||p.narrative.beats.some(b=>b.role==='turn'))return true;
 if(!(frames instanceof Uint8Array)||frames.length!==motion.length*area)return false;
 const start=Math.max(1,Math.ceil(gap.start-offset)),until=Math.floor(gap.end-offset);
 for(let t=start;t<until&&t+3<=p.end;t++){
  if(!(motion[t]>.055)||t+2>=motion.length)continue;
  if(changed(frames,t-1,t)&&changed(frames,t-1,t+1)&&changed(frames,t-1,t+2)&&
     changed(frames,start-1,t+2))return true;
 }
 return false;
}

// A quiet head movement must be visible in the pixels as well as in the
// detector centres. Require a still start, two steps, then a held position.
function movement({frames,motion,samples},t){
 if(motion.slice(t-1,t+3).some(x=>x>.04))return false;
 const faces=k=>(samples[k]?.faces||[]).filter(f=>[f.x,f.y,f.w,f.h,f.score].every(valid)&&f.score>=.78&&f.w>=.065&&f.h>=.1);
 for(const a of faces(t-1)){
  const dist=(b,c)=>Math.hypot((b.x-c.x)/a.w,(b.y-c.y)/a.h);
  const match=k=>{
   const hits=faces(k).filter(b=>dist(a,b)<1.2&&Math.abs(b.h-a.h)<a.h*.25&&Math.abs(b.w-a.w)<a.w*.25);
   if(hits.length===1)return hits[0];
  };
  const prior=match(t-2),b=match(t),c=match(t+1),d=match(t+2);
  if(!prior||!b||!c||!d||dist(prior,a)>.10||dist(a,b)<.15||dist(b,c)<.12||
     dist(c,d)>.13||dist(a,d)<.35||dist(a,d)<dist(a,b))continue;
  const left=Math.max(0,Math.floor((Math.min(a.x,b.x,c.x)-a.w*.65)*width));
  const right=Math.min(width,Math.ceil((Math.max(a.x,b.x,c.x)+a.w*.65)*width));
  const top=Math.max(0,Math.floor((Math.min(a.y,b.y,c.y)-a.h*.65)*height));
  const bottom=Math.min(height,Math.ceil((Math.max(a.y,b.y,c.y)+a.h*.65)*height));
  function local(i,j){
   let sum=0;
   for(let y=top;y<bottom;y++)for(let x=left;x<right;x++){
    const p=y*width+x;
    sum+=Math.abs(frames[i*area+p]-frames[j*area+p]);
   }
   return sum/(255*(right-left)*(bottom-top));
  }
  const rest=Math.max(local(t-2,t-1),local(t+1,t+2));
  if(local(t-1,t)>Math.max(.05,motion[t]*3,rest*2)&&local(t,t+1)>Math.max(.05,motion[t+1]*3,rest*2)&&
     local(t-1,t+2)>.08)return true;
 }
 return false;
}

function candidate(rows,i,t,paired,physical,f){
 const first=i-Number(paired),prev=rows[first-1],intro=rows[first],last=rows[i];
 const start=Math.max(0,prev?.end??0,intro.start-(intro.chapterStart||prev?.chapterEnd?0:.15));
 if(start>intro.start||last.end-intro.start>16)return;
 let j=i;
 const reply=rows[i+1];
 if(reply&&reply.start<t+4&&(reply.private||reply.privacyReview||reply.sensitive||stop.test(reply.text)))return;
 if(reply&&reply.start<t+4&&!reply.chapterStart&&!reset.test(reply.text)){
  if(reply.start<t||!reaction.test(reply.text))return;
  j++;
  while(rows[j+1]&&rows[j+1].start-rows[j].end<=1.5&&!rows[j+1].chapterStart&&!rows[j].chapterEnd&&
        (reaction.test(rows[j+1].text)||continuation.test(rows[j+1].text)||!complete(rows[j].text))){
   if(rows[++j].end-t>14)return;
  }
  if(!complete(rows[j].text))return;
 }
 const spoken=j>i,after=rows[j+1],tail=rows[j];
 if(!spoken&&!physical&&!paired)return;
 const end=Math.min(f.duration,after?.start??Infinity,Math.max(t+3,tail.end+.55));
 if(end<t+3||end<tail.end||end-start<5||f.openEnd&&end>f.duration-.55||
    after&&after.start<end+.5&&!after.chapterStart&&!reset.test(after.text)&&
    (reaction.test(after.text)||continuation.test(after.text)))return;
 const captions=rows.slice(first,j+1);
 if(captions.some((r,k)=>blocked(r)||k&&(r.chapterStart||r.start<captions[k-1].end)||
    !f.levels.slice(Math.floor(r.start),Math.ceil(r.end)).some(x=>x>.006))||
    rows.some((r,k)=>(k<first||k>j)&&r.start<end&&r.end>start))return;
 const a=Math.floor(start),b=Math.ceil(end);
 if(b>f.levels.length)return;
 for(let k=a;k<b;k++)if(!Number.isFinite(f.levels[k])||f.levels[k]<0)return;
 for(let k=Math.ceil(last.end);k<Math.floor(spoken?reply.start:end);k++)if(f.levels[k]>=.006)return;
 if(privacyRisk(rows,{start,end},f.risks)||f.breaks.some(r=>
    (r.confirmed!==false||/sponsor|reclame|advert/i.test(r.reason))&&overlap(r,{start:start+f.offset,end:end+f.offset})))return;
 const share=physical?'Beweging na een uitspraak':spoken?'Beeldwisseling en reactie':'Stille beeldwisseling na een keuze';
 const evidence=physical?'Plaatselijke beweging bij een gezicht':'Blijvende beeldwisseling';
 const note='Controleer de verandering en eventuele privégegevens in beeld. De uitkomst is niet uit het beeld afgelezen.';
 const at=(role,c)=>({role,start:c.start+f.offset,end:c.end+f.offset});
 const beats=[at('setup',intro)];
 if(paired)beats.push(at('choice',last));
 beats.push(at('visual-change',{start:t,end:t+3}));
 if(spoken)beats.push(at('response',reply));
 if(j>i+1)beats.push(at('closing',tail));
 return {start,end,peak:t,score:spoken?72:66,captions,kind:share,shareReason:share,storyArc:true,checkBeforeUse:true,
  turnEvidence:evidence,...(spoken?{replyEvidence:reply.text}:{}),components:{responseSignal:spoken||physical},
  viewerEvidence:{context:intro.text,curiosity:intro.text,payoff:evidence,share,story:true},
  narrative:{beats,warnings:[note],gaps:[],leadLimit:0,preserveScreen:true},explanation:share+'. '+note};
}

function scan(rows,duration,{frames,motion=[],levels=[],samples=[],offset=0,breaks=[],openEnd=false}={}){
 if(!rows.length||!Number.isFinite(duration)||duration<5||!Number.isFinite(offset)||offset<0||
    !(frames instanceof Uint8Array)||frames.length!==motion.length*area||motion.length<Math.floor(duration)||
    rows.some((r,i)=>!Number.isFinite(r?.start)||!Number.isFinite(r.end)||r.start<0||r.end<=r.start||
     r.end>duration||i&&r.start<rows[i-1].start))return [];
 const f={frames,motion,levels,samples,offset,breaks,openEnd,duration},picks=[];
 for(const [i,row] of rows.entries()){
  if(blocked(row)||!complete(row.text))continue;
  const prev=rows[i-1];
  const paired=!!prev&&prompt.test(prev.text)&&choice.test(row.text);
  if(paired&&(blocked(prev)||row.chapterStart||row.start-prev.end>4))continue;
  const direct=request.test(row.text);
  if(!paired&&!direct&&!(challenge.test(row.text)&&row.text.endsWith('?')))continue;
  for(let t=Math.max(3,Math.ceil(row.end));t<=row.end+4&&t+3<=duration;t++){
   if(rows[i+1]?.start<t||![motion[t-2],motion[t-1],motion[t],motion[t+1],motion[t+2]].every(valid))break;
   const screen=(paired||direct)&&reveal(f,t);
   if(!screen&&!movement(f,t))continue;
   f.risks??=privacyRisks(rows);
   const p=candidate(rows,i,t,paired,!screen,f);
   if(p)picks.push(p);
   break;
  }
 }
 return picks;
}
module.exports={enabled,scan,supported};
