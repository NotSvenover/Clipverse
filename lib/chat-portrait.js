'use strict';
const {isDeepStrictEqual}=require('node:util');
const framing=require('../public/framing');
const {untouched}=require('./analysis-recovery');
const {validatedLayers}=require('./frame-layers');
const {safeZone}=require('./short-captions');
const {discovered}=require('./story-sequence');

const guarded=r=>!r||r.private||r.sensitive||r.privacyReview||r.blocked||r.unresolved||r.uncertainSpeech||
 r.manual||r.protected||r.locked||r.trashedAt||r.liveWindow||r.interruption||Object.values(r.locks||{}).some(Boolean);
function eligible(c,s){
 if(c?.storyEdit?.kind!=='chat-response'||c.storyEdit.chapter!=='sequence'||c.storyEdit.visual||
    guarded(c)||guarded(s)||!untouched(c)||s.platform!=='Twitch'||!s.id||s.id!==c.sourceId||!s.file||
    !s.media?.audio||s.retained||s.temporary||['live','upcoming','processing'].includes(s.liveStatus)||
    c.captureId||c.liveStart!=null||c.groupScene||c.uncertainCamera||c.gameTop||c.soloCaptionY||
    c.editorialFeedback||c.platformEdit||c.reference||c.layers?.length||c.hideCaptions||c.hookEnabled!==false||
    c.hook||c.captionBottom!==540||c.layout!=='blur'||c.frameLayers?.origin!=='blur'||
    !Array.isArray(c.segments)||!c.segments.length||c.end-c.start>36||
    c.segments.some((p,i)=>guarded(p)||p.end-p.start<1||i&&p.start<c.segments[i-1].end)||
    !Array.isArray(c.captions)||c.captions.some(q=>guarded(q)||q.timing==='manual'||
     q.words!=null&&(!Array.isArray(q.words)||q.words.some(guarded))))return false;
 const {width,height,sar=1,duration}=s.media;
 if(![width,height,sar,duration].every(n=>Number.isFinite(n)&&n>0)||Math.abs(width*sar/height-16/9)>.015||
    s.breaks?.some(b=>b.confirmed&&c.segments.some(p=>p.start<b.end&&p.end>b.start)))return false;
 // Regenerate the automatic edit on a copy. A changed crop, moved shot or
 // different turn is an edit even when the revision has not yet advanced.
 const original=discovered({...c,storyEdit:undefined,frameLayers:undefined},s,c.storyEdit);
 return !!original&&isDeepStrictEqual(original.frameLayers,c.frameLayers)&&isDeepStrictEqual(original.storyEdit,c.storyEdit);
}

// Require a single speaking subject on every retained section. The 16
// motion columns also cover the parts of the source we would discard.
function speaker(samples,part){
 if(!Array.isArray(samples)||samples.length!==Math.round((part.end-part.start)*4))return;
 let prior,speaking=0,outside=0;
 const faces=[];
 for(const [i,s] of samples.entries()){
  const m=s?.motion;
  if(s?.inset||!Array.isArray(s?.faces)||s.faces.length!==1||!Array.isArray(m)||m.length!==16||
     !m.every(n=>Number.isFinite(n)&&n>=0)||Math.max(...m)>.2)return;
  const left=(m[0]+m[1]+m[2]+m[3])/4,right=(m[12]+m[13]+m[14]+m[15])/4;
  if(Math.max(left,right)>.1||(left+right)/2>.06||m.reduce((a,b)=>a+b,0)/16>.1)return;
  outside+=Math.max(left,right);
  const f=s.faces[0];
  if(!f||![f.x,f.y,f.h,f.w,f.score].every(Number.isFinite)||f.score<.84||f.score>1||
     Math.abs(f.x-.5)>.12||f.w<.085||f.h<.2||f.h>.44||f.y<.3||f.y>.51||
     f.y-.85*f.h<.06||prior&&(Math.abs(f.x-prior.x)>.06||Math.abs(f.y-prior.y)>.08||
      Math.abs(f.h-prior.h)>.075))return;
  if(i&&Math.max(...m.slice(4,12))>.003&&(f.lipMotion>=6||f.mouthChange>=.045))speaking++;
  faces.push({x:f.x,y:f.y,w:f.w,h:f.h,at:part.start+i/4});
  prior=f;
 }
 if(speaking&&outside/samples.length<.025)return faces;
}

function compose(c,ratio,faces){
 const shot=c.frameLayers.shots[0],width=9/16/ratio;
 // Motion does not span excised intervals. Check the scale and height of
 // the subject across the entire edit as well as within each section.
 const span=k=>Math.max(...faces.map(f=>f[k]))-Math.min(...faces.map(f=>f[k]));
 if(span('y')>.12||span('h')>.13||span('w')>.07)return;
 // The detector measures the face, not the headphones. Reserve additional
 // space on both sides, then constrain one centre for the entire sequence.
 const left=Math.min(...faces.map(f=>f.x-.78*f.w));
 const right=Math.max(...faces.map(f=>f.x+.78*f.w));
 if(right-left>width-.002)return;
 const median=faces.map(f=>f.x).sort((a,b)=>a-b)[faces.length>>1];
 const center=Math.max(right-width/2+.001,Math.min(median,left+width/2-.001));
 if(faces.some(f=>Math.abs(f.x-center)>.18*width))return;
 const margin=(c.captionSize??100)+(c.captionOutline??8)+4;
 const limit=1920-safeZone(c).bottom-margin;
 function view(samples,scale){
  const sw=width*scale,sy=(1-scale)*.6;
  const gameplay=framing.layer({x:0,y:0,w:1080,h:1920,sx:center-sw/2,sw,sy,sh:scale});
  const p=framing.placed(gameplay,ratio);
  if(samples.some(f=>f.x-.78*f.w<p.sx||f.x+.78*f.w>p.sx+p.sw||f.y-.85*f.h<p.sy+.06*p.sh))return;
  const chin=Math.max(...samples.map(f=>1920*(f.y+f.h/2-p.sy)/p.sh));
  const y=Math.max(1300,Math.ceil(chin+margin+44));
  if(y<=limit)return {gameplay,y};
 }
 const base=view(faces,1);
 if(!base)return;
 // Keep the original reply timing. Include a neighbouring sample on both
 // sides of the cut and drop the punch-in if it costs any clearance.
 const reply=faces.filter(f=>f.at>=shot.start-.25&&f.at<shot.end+.25);
 const punch=reply.length>=3&&view(reply,.94);
 const shots=punch?[{start:shot.start,end:shot.end,gameplay:punch.gameplay}]:[];
 const frameLayers=validatedLayers({...c.frameLayers,gameplay:base.gameplay,shots});
 if(!frameLayers)return;
 return {...c,frameLayers,captionBottom:1920-Math.max(base.y,punch?.y??0),
  storyEdit:{...c.storyEdit,visual:'portrait',reason:c.storyEdit.reason+' De spreker blijft groot in beeld.'}};
}

async function propose(c,s,signal,track=require('./faces').track){
 signal?.throwIfAborted();
 if(!eligible(c,s))return;
 const faces=[];
 for(const part of c.segments){
  let samples;
  try{
   samples=await track(s.file,s.media,part.start,part.end,signal,true,4);
  }catch(error){
   signal?.throwIfAborted();
   if(error.name==='AbortError'||error.code==='CLIPVERSE_STORAGE')throw error;
   return;
  }
  signal?.throwIfAborted();
  const section=speaker(samples,part);
  if(!section)return;
  faces.push(...section);
 }
 return compose(c,s.media.width*(s.media.sar??1)/s.media.height,faces);
}
module.exports={propose};
