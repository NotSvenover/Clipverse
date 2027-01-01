'use strict';
// An earlier action can illustrate a later explanation. Keep the two
// source clocks distinct from the playhead of the edited conversation.
const {unsafe,replay}=require('./source-evidence');
const {timedWords}=require('./short-captions');
const {runs,offset,validated}=require('../public/cut-order');
const shots=require('./context-shots');
const clean=s=>String(s||'').toLowerCase().replace(/['’]/g,'').replace(/[^a-z0-9]+/g,' ').trim();
const bad=r=>unsafe(r)||r.translated||r.music||r.quality===null||r.quality<.65||r.timing==='estimated'||
 r.timing==='manual'||!Number.isFinite(r.start)||!Number.isFinite(r.end)||r.start<0||r.end<=r.start||
 r.words?.some(w=>unsafe(w)||w.estimated);
const risk=/\b(?:never|didnt|dont|couldnt|wouldnt|not|fake|sponsored|ad break|kidding|lied|hypothetical|phone number|address|password|private|chat log|dm|prank|if i|i would|i might|imagine|wish)\b/;
const object=/\b(burger|hamburger|cheeseburger|sandwich|pizza|burrito|hot dog|bottle|ball|shoe|hat|jacket|controller|headset)\b/g;
const unique=lines=>[...new Set(lines.flatMap(q=>clean(q.text).match(object)||[]))];
const overlaps=(a,b)=>a.start<b.end&&a.end>b.start;

function find(c,source,rows,blocked=()=>false){
 if(!Array.isArray(rows)||!Number.isFinite(source.media?.duration))return;
 const parts=runs(c.segments?.length?c.segments:[c]);
 const denied=p=>blocked(p)||source.breaks?.some(b=>b.confirmed&&overlaps(p,b))||
  source.radar?.muted?.some(b=>overlaps(b,{start:p.start+source.radar.origin,end:p.end+source.radar.origin}));
 for(const [i,p] of parts.entries())for(const q of c.captions){
  if(q.start<p.start||q.end>p.end||bad(q))continue;
  const text=clean(q.text);
  if(risk.test(text)||!/\bi (threw|tossed|chucked|dropped|brew)\b/.test(text))continue;
  const words=timedWords(q),verb=words?.find(w=>/^(threw|tossed|chucked|dropped|brew)$/.test(clean(w.text)));
  if(!verb||verb.confidence<.55||denied(q))continue;
  // Resolve "the one outside" only inside a single uninterrupted
  // explanation, bracketed by the same noun on both sides.
  let names=unique([q]);
  if(names.length){
   if(!new RegExp('^i (?:threw|tossed|chucked|dropped) (?:(?:a|the|this|that|my) )?'+names[0]+'\\b').test(text))continue;
  }else if(/^the one (outside|inside|upstairs|downstairs|earlier) i (threw|tossed|chucked|dropped|brew)(?: (?:to|at|in|out|on|off|away|over|down|up)\b|$)/.test(text)){
   const near=c.captions.filter(r=>!bad(r)&&r.start>=p.start&&r.end<=p.end&&r.start>q.start-8&&r.start<q.end+2&&!denied(r));
   const before=unique(near.filter(r=>r.end<=q.start)),after=unique(near.filter(r=>r.start>=q.end));
   if(before.length===1&&after.length===1&&before[0]===after[0])names=before;
  }
  if(names.length!==1)continue;
  const noun=names[0],local=c.captions.filter(r=>r.start>=p.start&&r.end<=p.end&&Math.abs(q.start-r.start)<9);
  if(noun==='burger'&&(!local.some(r=>/\b(?:eat|ate|whole|full|food|meal)\b/.test(clean(r.text)))||
     local.some(r=>/\b(?:cat|pet|kitten|meow|feed|vet)\b/.test(clean(r.text)))))continue;
  const earlier=rows.filter(r=>r.start<q.start-3&&r.start>=q.start-600);
  const anchors=earlier.filter(r=>{
   const line=clean(r.text);
   return line.endsWith(' '+noun)&&/^(?:(?:im )?(?:throwing|tossing|dropping|chucking)|watch me (?:throw|toss|drop)|there goes|bye|goodbye|fuck) (?:this |my |the |that )?$/.test(line.slice(0,-noun.length));
  });
  if(anchors.length!==1)continue;
  const a=anchors[0],line=clean(a.text),atWords=timedWords(a);
  if(bad(a)||denied(a)||!atWords||risk.test(line)||atWords.some(w=>w.checkText&&!/^(this|my|the|that)$/.test(clean(w.text)))||a.end-a.start>3)continue;
  const target=text.match(/\bto (?:the )?([a-z]{4,}?)s?$/)?.[1];
  const corroborated=target&&earlier.some(r=>r.start>=a.end&&r.start<a.end+50&&!bad(r)&&!risk.test(clean(r.text))&&
   timedWords(r)?.some(w=>!w.checkText&&[target,target+'s'].includes(clean(w.text)))&&!denied(r));
  // A dubious verb and a dismissal alone do not prove a throw.
  const correction=clean(verb.text)==='brew';
  if(correction&&(!verb.checkText||!/\bi brew to the [a-z]+$/.test(text)))continue;
  if((verb.checkText||clean(verb.text)==='brew'||/^(fuck|bye|goodbye) /.test(line))&&!corroborated)continue;
  if((clean(verb.text)==='dropped')!==/\bdropping\b|\bdrop\b/.test(line))continue;
  const duration=2.02,from=Math.max(p.start,verb.start-1.28);
  if(from+duration>p.end||verb.start-from<.5||denied({start:from,end:from+duration}))continue;
  const start=Math.max(0,atWords.at(-1).start-1.4),end=start+duration+.03;
  const loc={start,end};
  if(end>source.media.duration||source.radar&&end+source.radar.origin>source.radar.mediaEnd||
     denied(loc)||parts.some(part=>overlaps(part,loc))||
     rows.some(r=>overlaps(r,loc)&&(bad(r)||risk.test(clean(r.text)))))continue;
  return {loc,from,at:offset(parts,i)+from-p.start,duration,noun,correction:correction?verb.start:undefined};
 }
}

// Require a measured, isolated speaker. Keep each crop still within a
// sentence. Follow a change of position at the next spoken cue.
function portrait(c,sections){
 const shots=[];
 for(const [i,p] of c.segments.entries()){
  const frames=sections[i];
  if(!frames?.length||frames.some(f=>f.inset||f.faces.length>1))return;
  const lines=c.captions.filter(q=>q.start>=p.start&&q.end<=p.end);
  if(!lines.length)return;
  for(const [j,q] of lines.entries()){
   const start=j?q.start:p.start,end=lines[j+1]?.start??p.end;
   const sample=frames.filter((_,idx)=>p.start+idx/4>=start&&p.start+idx/4<end);
   const faces=sample.flatMap(f=>f.faces).filter(v=>v.score>=.76&&v.h>.16&&v.h<.55);
   if(faces.length<Math.max(2,sample.length*.65))return;
   const x=faces.map(v=>v.x).sort((a,b)=>a-b)[faces.length>>1];
   if(Math.abs(x-.5)>.18||faces.some(v=>Math.abs(v.x-x)>.125||v.y-v.h*.6<.27))return;
   const zoom=j&&faces.every(v=>v.h<.35)?1.09:1,sw=81/256/zoom;
   const gameplay=require('../public/framing').layer({x:0,y:0,w:1080,h:1920,sx:x-sw/2,sw,sy:.48*(1-1/zoom),sh:1/zoom,fit:false});
   shots.push({start,end,gameplay});
  }
 }
 const frameLayers=require('./frame-layers').validatedLayers({...c.frameLayers,shots:shots.sort((a,b)=>a.start-b.start)});
 if(frameLayers)return {...c,frameLayers,captionBottom:1460,storyEdit:{...c.storyEdit,visual:'scene',recallPortrait:true}};
}

// The detector locates the performer, not the identity of the prop.
// Validate visible movement independently of the transcript.
async function locate(source,loc,signal){
 const images=await shots.frames(source,loc,signal,10);
 if(images.length<19)return;
 const points=[];
 for(const img of images){
  const people=(await require('./context-objects').detect(img,416,234,[0],signal))
   .filter(v=>v.score>.4&&v.h>.37&&v.w>.115&&Math.abs(v.x-.5)<.22);
  if(people.length>1)return;
  if(people.length)points.push(people[0]);
 }
 if(points.length<Math.ceil(images.length/3)||!points.some(v=>v.score>.6))return;
 const xs=points.map(v=>v.x).sort((a,b)=>a-b);
 if(xs.at(-1)-xs[0]>.24)return;
 const {width:w,height:h}=source.media,side=2*Math.floor(.42*h);
 const left=2*Math.floor(Math.max(.26*w,Math.min(.74*w-side,xs[xs.length>>1]*w-side/2))/2);
 const rect={left,top:2*Math.floor((h-side)/4),width:side,height:side};
 if(shots.moving(images,rect,source.media))return rect;
}

async function room(s,cue,signal){
 const frames=await require('./faces').track(s.file,s.media,cue.from,cue.from+cue.duration,signal,true,4);
 if(!frames||frames.length<7||frames.some(f=>f.inset||f.faces.length!==1))return;
 const faces=frames.map(f=>f.faces[0]);
 if(faces.some(v=>v.score<.76||v.h<.16||Math.abs(v.x-.5)>.13))return;
 const top=Math.min(...faces.map(v=>v.y-v.h*.63));
 return top>.36?.64:top>.32?.53:undefined;
}

async function add(c,s,settings,storage,io={locate,room,store:require('./context-video').store}){
 const {context,signal,blocked}=settings;
 if(!s||!c.id||!context?.spoken?.length||!c.captions?.length||settings.private||settings.skipChat||
    settings.reducedMotion||c.reducedMotion||c.preset!=='viral-streamer'||c.hideCaptions||c.checkedSpeech||
    c.layers?.length||c.hostCamera||c.keepScreen||c.preserveScreen||c.narrative?.preserveScreen||c.dialoguePlan||
    c.editorial||c.stageTrack||c.manualCrop||c.groupScene||c.groupShot||c.storyEdit?.manual||c.frameLayers&&!c.storyEdit?.recallPortrait||
    !['viral','blur','speaker','auto','track'].includes(c.layout)||(c.outputRatio??'9:16')!=='9:16'||
    !validated(c.segments,c.start,c.end,c)||!s.media||Math.abs(s.media.width/s.media.height-16/9)>.015||(s.media.sar??1)!==1)return 0;
 if(context.source&&context.source.id!==s.id||s.radar&&!require('./reveal-stories').ownedWindow(s))return 0;
 const archived=s.radar&&!s.liveStatus;
 if(!replay(c,archived?{...s,liveStatus:'replay'}:s))return 0;
 const cue=find(c,s,context.spoken,blocked);
 if(!cue)return 0;
 const captions=c.captions.map(q=>{
  if(!overlaps(q,{start:cue.from,end:cue.from+cue.duration}))return q;
  const copy={...q,position:'bottom'};
  // Only alter the displayed copy after corroboration. Keep the ASR
  // uncertainty marker and original transcript for review.
  if(cue.correction!=null&&q.words?.some(w=>w.start===cue.correction&&w.checkText)){
   copy.text=q.text.replace(/\bbrew\b/i,'threw');
   copy.words=q.words.map(w=>w.start===cue.correction?{...w,text:'threw'}:w);
  }
  return copy;
 });
 const details=require('./automatic-details');
 if(details.collision(details.visibleCaptions({...c,captions}),cue))return 0;
 signal?.throwIfAborted();
 const size=await io.room(s,cue,signal);
 if(!size)return 0;
 const rect=await io.locate(s,cue.loc,signal);
 if(!rect)return 0;
 signal?.throwIfAborted();
 const assetId=await io.store(s,cue.loc,rect,'plain',c.id,storage,signal);
 signal?.throwIfAborted();
 if(!assetId)return 0;
 const layers=[{kind:'detail',id:'action-recall',assetId,at:cue.at,duration:cue.duration,hit:.38,
  editorial_reason:'spoken_subject',badge:'plain',size,motion:'smooth',mute:true,x:.5,y:.083}];
 const fx=!settings.bedId&&!c.sourceAudio&&require('./challenge-rewind').sounds(storage).whoosh;
 if(fx&&fx.duration>.2)layers.push({...fx,kind:'sound',id:'recall-in',at:cue.at,duration:Math.min(.5,fx.duration),
  volume:.09,cleared:true,duck:false,fadeOut:.055});
 c.layers=require('./layers').options({layers}).layers;
 c.captions=captions;
 return 1;
}
module.exports={add,find,locate,room,portrait};
