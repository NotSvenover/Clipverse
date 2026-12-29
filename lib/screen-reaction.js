'use strict';
const framing=require('../public/framing');
const insetVideo=require('./inset-video');
const {privacyRisk,privacyRisks}=require('./privacy-cues');
const {sparseSegment}=require('./short-captions');

// A question about a specific item can precede a long stretch of listening.
// Prefer explicit playback language. A short "new <subject>?" needs a later
// media-specific verdict or an independent mention of the same subject.
const media=/\b(?:song|track|album|music|snippet|trailer|clip|video|replay|highlight|teaser|footage|nummer|liedje|muziek|filmpje|fragment|herhaling)\b/i;
const prompt=/\b(?:watch|listen|hear|look at|play|show|check out|react to|reacting to|just dropped|released|new|nieuw[e]?|luister|kijk|bekijk|speel|laat zien|net uit)\b/i;
const verdict=/\b(?:(?:song|track|album|clip|video|play|moment|goal) of (?:the |da )?year|(?:nummer|clip|video|doelpunt) van (?:het |t )?jaar|(?:this|that|it|he|she|they|bro)(?: is| was| s| went| sounds?)(?: \w+){0,3} (?:insane|wild|crazy|fire|unreal|incredible|amazing|awful|terrible|nuts|ridiculous|beautiful|hard|trash|back)|(?:best|worst) (?:song|track|video|clip|trailer|play|thing)|(?:dat|dit|hij|zij) (?:is|was|klinkt)(?: \w+){0,3} (?:ziek|gek|bizar|absurd|geweldig|ongelooflijk|gestoord|slecht|hard)|(?:beste|slechtste) (?:nummer|clip|video|trailer)|(?:is|s) (?:finally |helemaal )?(?:back|terug))\b/;
const surprise=/\b(?:no way|what the (?:hell|fuck)|how (?:did|the)|i can t believe|oh my (?:god|gosh)|are you kidding|did (?:you|he|she|they) (?:just|actually)|dat meen je niet|hoe (?:dan|kan|de)|ik geloof (?:dit|het) niet|wat de (?:hel|fuck))\b/;
const continuation=/^(?:because|but|want|maar|omdat|(?:he|she|they|you) needs? to (?:drop|release|post) (?:this|that|it)|play (?:that|this|it) again|speel (?:dit|dat|het) opnieuw)\b/;
const stop=/\b(?:sponsor\w*|gesponsord|brought to you by|promo ?code|use my code|discount|kortingscode|reclame\w*|commercial break|ad break|subscribe|abonneer|phone number|telefoonnummer|address|adres|wachtwoord|password|credit card|social security|pincode|doxx?|log ?in|sign in|inloggen|next (?:round|question|clip|video)|moving on|volgende (?:ronde|vraag|clip|video)|mic check|thanks? for watching)\b|@|\d{6}/i;
const norm=s=>s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const restricted=r=>!!(r?.private||r?.blocked||r?.sensitive||r?.privacyReview||r?.sponsored);
const hidden=r=>restricted(r)||Array.isArray(r.words)&&r.words.some(restricted);
const bad=r=>hidden(r)||r.manual||stop.test(r.text);
const usable=r=>!r.laugh&&!r.loopAdjusted&&!r.repetitionDetected&&r.quality!==null&&!(r.quality<.5)&&!sparseSegment(r);
const median=values=>[...values].sort((a,b)=>a-b)[Math.floor(values.length/2)];
const overlaps=(a,b)=>a.start<b.end&&a.end>b.start;

function setup(rows,i,reply){
 for(let k=i-1;k>=0;k--){
  const row=rows[k],delay=rows[i].start-row.start;
  if(delay>55||row.chapterEnd||rows[k+1].chapterStart||bad(row))break;
  if(delay<2||row.end>rows[i].start||row.end-row.start>7||!usable(row))continue;
  const text=norm(row.text);
  if(media.test(text)&&(prompt.test(text)||row.text.includes('?')))return k;
  if(/\b(?:listen to this|watch this|look at this|kijk (?:eens )?naar dit|luister (?:eens )?naar dit)\b/.test(text)&&media.test(reply))return k;
  const subject=text.match(/^(?:(?:wait|yo|chat|is (?:that|this)|a|een) )?(?:new|nieuwe?) ([\p{L}\d]{3,})\b/u)?.[1];
  if(subject&&!/^(?:game|round|one|thing|car|house|match|job|question|ronde|auto|huis|vraag)$/.test(subject)){
   const named=rows.slice(k+1,i+5).some(r=>r.start<rows[i].start+6&&norm(r.text).split(' ').includes(subject));
   if(media.test(reply)&&(named||row.text.includes('?'))||reply.split(' ').includes(subject))return k;
  }
 }
}

// Face coordinates are normalized, motion is measured in 16 vertical bands.
// A face on a poster can stay perfectly still, so require a separate moving
// corner camera, and screen evidence away from the camera itself.
function picture(samples,visuals,start,peak,end){
 const lo=Math.ceil(start),hi=Math.ceil(end),p=Math.floor(peak);
 const frames=samples.slice(lo,hi);
 if(frames.length<hi-lo-1||frames.some(f=>!Array.isArray(f?.faces))||visuals.length<=p)return;
 const camera=framing.host(frames,16/9);
 if(!camera||camera.h>.43)return;
 const near=frames.slice(Math.max(0,p-lo-2),p-lo+4);
 const matches=near.map(f=>f.faces.find(t=>t.score>=.72&&Math.abs(t.x-camera.cx)<.08&&Math.abs(t.y-camera.cy)<.12)).filter(Boolean);
 if(!matches.length)return;
 const left=camera.cx<.5;
 const side=near.map(f=>f.motion?.slice(left?0:12,left?4:16).reduce((a,b)=>a+b,0)/4||0);
 const moved=matches.some(t=>t.lipMotion>7||t.mouthChange>.08)||
  matches.some(t=>Math.hypot(t.x-matches[0].x,t.y-matches[0].y)>.022)||Math.max(...side)>.012;
 if(!moved)return;
 const inset=insetVideo.detect(frames);
 const screen=frames.slice(0,p-lo+1);
 const other=screen.slice(-6).filter(f=>f.faces.some(t=>t.score>=.78&&t.h>.16&&t.x>.32&&t.x<.68));
 const change=screen.some((f,k)=>visuals[lo+k]>.055&&f.motion?.slice(5,11).some(v=>v>.08));
 if(!inset&&other.length<3&&!change)return;
 return {camera,inset,screen:inset?'inset':other.length>=3?'portrait':'change'};
}

function scan({segments=[],samples=[],visuals=[],levels=[],duration,from=0,until=duration,openEnd=false,breaks=[],proposals=[]}={}){
 if(!(Number.isFinite(duration)&&duration>0&&samples.length&&visuals.length&&levels.length))return [];
 const rows=segments.filter(r=>Number.isFinite(r?.start)&&r.start>=0&&Number.isFinite(r.end)&&r.end>r.start&&typeof r.text==='string'&&r.text.trim()).sort((a,b)=>a.start-b.start);
 const risks=privacyRisks(segments),found=[];
 for(let i=1;i<rows.length;i++){
  const line=rows[i],peak=line.start;
  if(peak<from||peak>=until||peak>=duration||!usable(line)||bad(line))continue;
  let j=i,reply=norm(line.text);
  if(!verdict.test(reply)&&!surprise.test(reply)){
   const next=rows[i+1];
   if(!next||next.start-line.end>.7||!usable(next)||next.chapterStart||line.chapterEnd||/[.!?]$/.test(line.text))continue;
   const second=norm(next.text);
   if(verdict.test(second)||surprise.test(second))continue;
   reply+=' '+second;
   if(!verdict.test(reply)&&!surprise.test(reply))continue;
   j++;
  }
  const first=setup(rows,i,reply);
  if(first===undefined)continue;
  const anchor=rows[first];
  if(anchor.speaker&&line.speaker&&anchor.speaker!==line.speaker)continue;
  const start=Math.max(0,anchor.start-.15,rows[first-1]?.end||0);
  if(start>anchor.start||peak-anchor.end<1)continue;
  // Keep the entire linked outburst including repeated verdicts. Do not
  // claim a finished reaction at the trailing edge of an active live window.
  while(rows[j+1]&&rows[j+1].start-rows[j].end<=1.6&&!rows[j+1].chapterStart&&!rows[j].chapterEnd){
   const text=norm(rows[j+1].text);
   if(!verdict.test(text)&&!surprise.test(text)&&!/^((?:oh|yo|wow|bro|nee|ja) ){0,2}(?:oh|yo|wow|bro|nee|ja)$/.test(text)&&
      /[.!?]$/.test(rows[j].text)&&!continuation.test(text))break;
   if(rows[j+1].end-peak>18)break;
   j++;
  }
  const tail=rows[j],end=Math.min(duration,tail.end+.55,rows[j+1]?.start??Infinity);
  if(end<tail.end||end-start<5||openEnd&&end>duration-1||end-peak<1.1||
     /(?:\.\.|…|\b(?:and|but|because|so|if|en|maar|omdat|dus|als))[.!? ]*$/i.test(tail.text))continue;
  const range={start,end},captions=rows.slice(first,j+1);
  if(captions.some(bad)||segments.some(r=>r&&overlaps(r,range)&&hidden(r))||
    rows.slice(i,j+1).some(r=>!usable(r)||line.speaker&&r.speaker&&line.speaker!==r.speaker)||privacyRisk(segments,range,risks)||
    breaks.some(b=>overlaps(b,range)&&(b.confirmed!==false||/sponsor|reclame|advert|sensitive|priv/i.test(b.reason))))continue;
  const before=levels.slice(Math.ceil(anchor.end),Math.floor(peak));
  const after=levels.slice(Math.floor(peak),Math.ceil(Math.min(end,peak+4)));
  if(!before.length||!after.length||!levels.slice(Math.floor(anchor.start),Math.ceil(anchor.end)).some(v=>v>.005)||
     !before.every(Number.isFinite)||!after.every(Number.isFinite)||
     before.filter(v=>v>.005).length<before.length*.58||Math.max(...after)<.012)continue;
  const rise=Math.max(...after)>Math.max(.012,median(before)*1.32);
  const support=proposals.some(p=>Math.abs(p.peak-peak)<=3&&(p.components?.audioChange>=40||p.components?.emotion>=55));
  if(!rise&&!support)continue;
  const pictureEvidence=picture(samples,visuals,start,peak,end);
  if(!pictureEvidence)continue;
  const payoff=rows.slice(i,j+1).map(r=>r.text.trim()).join(' ');
  if(!verdict.test(reply)&&new Set(norm(payoff).split(' ').filter(t=>!/^(?:bro|yo|wow|uh|uhm|um|eh)$/.test(t))).size<4)continue;
  const kind='Reactie op schermbeeld',share='De streamer reageert op wat er in beeld staat.';
  const explanation='Gesproken aanleiding, apart schermbeeld en beweging bij de webcam rond de reactie. Controleer het beeld en de spreker.';
  const score=70+Number(verdict.test(reply))*7+Number(rise)*5+Number(support)*3;
  found.push({start,end,peak,score,captions,kind,explanation,checkBeforeUse:true,components:{responseSignal:true},
   viewerEvidence:{context:anchor.text,curiosity:anchor.text,payoff,share},
   screenReaction:{anchor:anchor.start,response:peak,...pictureEvidence,rise,support,explanation}});
 }
 const picks=[];
 for(const p of found.sort((a,b)=>b.score-a.score||a.peak-b.peak)){
  if(!picks.some(q=>Math.abs(p.peak-q.peak)<5||Math.min(p.end,q.end)-Math.max(p.start,q.start)>.6*Math.min(p.end-p.start,q.end-q.start)))picks.push(p);
 }
 return picks;
}
module.exports={scan};
