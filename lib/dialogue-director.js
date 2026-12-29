'use strict';
const layout=require('../public/dialogue-layout');
const controls=require('../public/dialogue-controls');
const archive=require('./dialogue-archive');
const {montageCaptions}=require('./short-captions');
const {durationOf}=require('../public/cut-order');

const dial=/\b(?:call(?:ing)? (?:him|her|them|my|your|the)|face ?time|ring (?:him|her|them)|have (?:his|her|their) number|let me call)\b/i;
const hello=/\b(?:what['’]?s up|hello|hey|what['’]?s good|yo bro|who is this|hi there)\b/i;
const bye=/\b(?:bye|take care|see you|talk to you later|gotta go|hung up)\b/i;
const question=/\?$|^(?:so |wait |but )?(?:what|when|who|how|where|why|is|did|does|do|will|can|are)\b/i;
const ms=x=>Math.round(x*1000)/1000;
const clamp=(v,l,h)=>Math.max(l,Math.min(v,h));
const median=a=>a.length?a.slice().sort((x,y)=>x-y)[Math.floor(a.length/2)]:undefined;

function timeline(c){
 return montageCaptions({...c,segments:c.segments??[{start:c.start,end:c.end}]});
}
function call(rows){
 const index=rows.findIndex(r=>dial.test(r.text));
 if(index<0)return;
 const greeting=rows.findIndex((r,i)=>i>index&&r.start-rows[index].end<=11&&hello.test(r.text));
 if(greeting<0)return;
 const first=rows.findIndex((r,i)=>i>greeting&&question.test(r.text));
 let reply=rows[first];
 const repeated=rows[first+1];
 // Preserve the audible false start, but hold the same view until the
 // complete question has landed instead of switching on its first words.
 if(reply&&repeated&&repeated.start-reply.end<.35&&!/[.!?]$/.test(reply.text)&&
   repeated.text.toLowerCase().startsWith(reply.text.toLowerCase().trim()+' '))
  reply={...reply,end:repeated.end};
 const goodbye=rows.find((r,i)=>reply&&i>greeting&&r.start>reply.end&&bye.test(r.text));
 if(!reply||!goodbye)return;
 const pickup=rows[greeting],last=rows[greeting-1];
 const at=Math.max(pickup.start-3,last.end);
 // Direct naming in the dial line or an explicit immediate recap only.
 const person=rows.slice(index,greeting).map(r=>r.text.match(/\b(?:let me call|calling|facetime) ([A-Z][\p{L}\d-]{1,16})\b/u)?.[1]).find(Boolean)
  ||rows.filter(r=>r.start>=goodbye.end).map(r=>r.text.match(/\bDid ([A-Z][\p{L}\d-]{1,16}) just (?:leak|say|confirm|hang up)\b/u)?.[1]).find(Boolean);
 const name=person&&!/^(?:him|her|them|he|she|you|my|the|us|that|this|it|they|bro|me)$/i.test(person)?person:'';
 const badge=pickup.start-at>=.5?{at:ms(at),connectedAt:ms(pickup.start),duration:ms(pickup.end-at),name}:undefined;
 return {dial:rows[index].start,answer:pickup,question:reply,goodbye,badge};
}
function eligible(c,source){
 if(c.preset!=='viral-streamer'||!['blur','viral','auto','speaker'].includes(c.layout)||c.monitorId||c.liveWindow||
    c.outputRatio&&c.outputRatio!=='9:16'||(c.speed??1)!==1||c.frameLayers||c.cutaway||c.hostCamera||
    c.sensitive||c.privacyReview||c.unresolved||c.manual||c.locked||c.protected||c.uncertainSpeech||c.titleManualPosition||
    c.eraseSubtitles||c.editorial||c.layers?.some(l=>l.kind!=='sound')||Object.values(c.locks||{}).some(Boolean)||
    source.temporary||source.privacyReview||source.liveWindow||!Array.isArray(c.captions)||!source.media?.audio||
    !(source.media.width/source.media.height>=1.35&&source.media.width/source.media.height<=2.1)||
    durationOf(c)<8||durationOf(c)>90||c.end-c.start>120)return false;
 return !!call(timeline(c));
}
function groups(points){
 const out=[];
 for(const point of points){
  if(!(point.confidence>=.7&&point.x>0&&point.x<1&&point.y>0&&point.y<1&&point.w>.025&&point.w<.4&&point.h>.09&&point.h<=1))continue;
  const prev=out.at(-1)?.at(-1);
  // Brief screen glare can hide a phone. Bridge it only when the bezel
  // reappears nearby at the same scale. Never pan across a hard cut.
  const bridge=prev&&point.at-prev.at<=.81&&Math.abs(prev.x-point.x)<.09&&
    Math.abs(prev.y-point.y)<.13&&Math.abs(prev.w-point.w)<.035;
  if(!prev||!bridge&&(point.at-prev.at>.61||Math.abs(prev.x-point.x)>.17||Math.abs(prev.y-point.y)>.25))out.push([]);
  out.at(-1).push(point);
 }
 return out.filter(a=>a.length>=4&&a.at(-1).at-a[0].at>=.76);
}
function keyframes(points,start){
 const keys=[];
 for(const p of points){
  const k=[ms(Math.max(0,p.at-start)),ms(p.x),ms(p.y)];
  if(keys.length&&k[0]<=keys.at(-1)[0])continue;
  if(keys.length>1&&Math.abs(k[1]-keys.at(-1)[1])<.018&&Math.abs(k[2]-keys.at(-1)[2])<.032&&k[0]-keys.at(-2)[0]<.69)keys.pop();
  keys.push(k);
 }
 return keys.length<=32?keys:keys.filter((k,i)=>i===keys.length-1||i%Math.ceil(keys.length/31)===0);
}
function build(c,points,assets){
 const duration=ms(durationOf(c)),rows=timeline(c),events=call(rows);
 if(!events)return;
 const {dial,answer,question:ask,goodbye,badge}=events;
 const tracks=groups(points.filter(p=>p.at>=answer.start-.25&&p.at<goodbye.end));
 if(!tracks.length)return;
 const shots=[];
 // Partition the output timeline. Resolve overlaps once, before creating
 // crop paths. No layer can move, duplicate or truncate the dialogue.
 const place=(start,end,kind,details={})=>{
  const at=ms(start),duration=ms(end-at);
  if(duration<.45||shots.some(s=>s.at<end-.001&&s.at+s.duration>at+.001))return;
  shots.push({kind,at,duration,...details});
 };
 for(const a of assets.slice(0,2)){
  if(a.at<0||a.at+a.duration>duration||a.at<dial&&a.at+a.duration>dial+.15)continue;
  if(a.at>=dial&&a.at<ask.start)continue;
  place(a.at,a.at+a.duration,'archive',{id:a.id,label:a.label});
 }
 const answerDetail=rows.find((r,i)=>r.start>=ask.end&&r.end<=goodbye.start&&
  /\b(?:tomorrow|tonight|next (?:week|month|year)|(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten) (?:days?|weeks?|months?|years?|dollars?|million|thousand))\b/i.test(r.text)&&
  rows.slice(0,i).some(q=>question.test(q.text)&&r.start-q.end<6));
 let didSplit=false;
 for(const track of tracks){
  const a=Math.max(0,track[0].at-.1),b=Math.min(duration,track.at(-1).at+.15);
  const during=track.filter(p=>p.at>=ask.start-.2&&p.at<=ask.end+.15);
  const split=!didSplit&&a<=ask.start+.6&&b>=ask.start+.9&&during.length>=4&&median(during.map(p=>p.w))<.145&&
   Math.abs(median(during.map(p=>p.x))-.5)>.102;
  const moments=[a,b,...shots.flatMap(s=>[s.at,s.at+s.duration]),
   ...(split?[ask.start,ask.end+.08]:[]),...(answerDetail?[answerDetail.start,answerDetail.end]:[])];
  const edges=[...new Set(moments.filter(v=>v>=a&&v<=b).map(ms))].sort((x,y)=>x-y);
  for(let i=1;i<edges.length;i++){
   const start=edges[i-1],end=edges[i];
   if(end-start<.72)continue;
   const pts=track.filter(p=>p.at>=start-.06&&p.at<end+.06);
   if(pts.length<3)continue;
   const w=median(pts.map(p=>p.w)),x=median(pts.map(p=>p.x));
   const two=split&&start>=ask.start-.01&&start<ask.end&&end-start>=1.2;
   const emphasis=!!answerDetail&&start>=answerDetail.start-.01&&start<answerDetail.end;
   const kind=two?'split':w<.12?'wide':'focus';
   if(two)didSplit=true;
   const keys=keyframes(pts,start);
   if(kind==='wide')for(const k of keys)k[1]=ms(.5+(k[1]-.5)*.43);
   place(start,end,kind,{keys,side:x>.5?'right':'left',size:ms(w),...(emphasis?{emphasis:true}:{})});
  }
 }
 if(!shots.some(s=>s.keys))return;
 const tail=rows.find(r=>r.start>=goodbye.end&&/\b(?:did .+ just|i can.?t believe|he just|she just)\b/i.test(r.text));
 if(tail)place(tail.start,duration,'reaction');
 for(const s of shots.filter(s=>s.kind==='archive')){
  const phone=points.filter(p=>p.at>=s.at&&p.at<s.at+s.duration);
  if(phone.length>=4&&phone.at(-1).at-phone[0].at>=s.duration*.65)s.keys=keyframes(phone,s.at);
 }
 shots.sort((a,b)=>a.at-b.at);
 const filled=[];
 let cursor=0;
 for(const s of shots){
  const gap=ms(s.at-cursor);
  // A single missed 5 Hz observation must not flash the whole frame.
  // Leave the sound and the next verified shot's start untouched.
  const prev=filled.at(-1);
  if(gap>.001&&gap<=.24&&prev?.keys&&['wide','focus'].includes(prev.kind))
   prev.duration=ms(prev.duration+gap);
  else if(gap>.001)filled.push({kind:'wide',at:cursor,duration:gap,host:cursor<answer.end});
  filled.push(s);cursor=ms(s.at+s.duration);
 }
 const tailLength=ms(duration-cursor),prev=filled.at(-1);
 if(tailLength>.001&&tailLength<=.24&&prev?.keys&&['wide','focus'].includes(prev.kind))prev.duration=ms(prev.duration+tailLength);
 else if(tailLength>.001)filled.push({kind:'wide',at:cursor,duration:tailLength});
 if(filled.length>24)return;
 return {version:1,duration,layout:c.layout,signature:layout.signature(c),shots:filled,...(badge?{badge}:{})};
}

async function prepare(original,cut,source,data,signal){
 const rows=timeline(original),events=call(rows);
 if(!events||layout.reason({...original,dialoguePlan:{version:1,layout:original.layout,signature:layout.signature(original)}}))return;
 const start=cut.start,stop=Math.min(cut.end,start+events.goodbye.end);
 const phone=await require('./phone-track').track({file:source.file,start:start+events.answer.start,end:stop,signal});
 if(!phone.length)return;
 const assets=await archive.match({data,captions:rows,duration:durationOf(original),signal});
 const plan=build(original,phone.map(p=>({...p,at:p.at-start})),assets);
 if(!plan)return;
 // Only sample host shots where the phone is absent. Never try to identify a face.
 const faces=require('./faces');
 if(faces.available())for(const shot of plan.shots){
  if(shot.keys||!shot.host&&shot.kind!=='reaction'&&shot.kind!=='archive'||shot.duration<.6||shot.duration>12)continue;
  const from=start+shot.at;
  try{
   const frames=await faces.track(source.file,source.media,from,from+shot.duration,signal,true,2);
   const speakers=frames.flatMap((f,i)=>f.faces.length===1?[{at:shot.at+i/2,x:f.faces[0].x,y:f.faces[0].y}]:[]);
   if(speakers.length>=frames.length*.45)shot.keys=keyframes(speakers,shot.at);
  }catch(e){if(signal?.aborted||e.code==='CLIPVERSE_STORAGE')throw e;}
 }
 return plan;
}
async function resolve(c,data,signal){
 const plan=c.dialoguePlan;
 if(!plan||layout.reason(c))return;
 const options=controls.options(plan,c.dialogueOptions);
 if(!options?.enabled)return;
 const shots=[],warnings=[];
 const approved=options.archive&&plan.shots.some(s=>s.kind==='archive')?
  await archive.match({data,captions:timeline(c),duration:durationOf(c),signal}):[];
 for(const [i,s] of plan.shots.entries()){
  const disabled=options.disabledShots.includes(i)||!options.phone&&['focus','split'].includes(s.kind);
  if(!disabled&&s.kind==='archive'&&options.archive){
   const asset=approved.find(a=>a.id===s.id&&Math.abs(a.at-s.at)<.04&&Math.abs(a.duration-s.duration)<.01);
   if(asset){shots.push({...s,asset});continue;}
   warnings.push('Archiefbeeld niet bevestigd. Het oorspronkelijke beeld is behouden.');
  }
  if(disabled||s.kind==='archive')shots.push({kind:'wide',at:s.at,duration:s.duration,original:true});
  else shots.push(s);
 }
 const badge=plan.badge&&options.badge?{...plan.badge,name:c.dialogueOptions?.name===undefined?plan.badge.name:options.name}:undefined;
 if(!badge&&shots.every(s=>s.original))return;
 return {shots,badge,warnings,manualCaptions:!!(c.captionBottom||c.captionX||c.locks?.captions||c.captionStyle!=='claugh')};
}
module.exports={call,eligible,groups,build,prepare,resolve,timeline};
