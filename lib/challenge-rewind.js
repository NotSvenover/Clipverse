'use strict';
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const {offset,durationOf}=require('../public/cut-order');
const {validatedLayers}=require('./frame-layers');
const {options}=require('./layers');

// Each shot has a different camera. Hold on the most persistent face.
// A passer-by at the edge should not shrink the entire scene.
function view(frames,final){
 if(!frames?.length||frames.some(f=>f.inset))return;
 const seen=frames.map(f=>f.faces.filter(v=>v.score>=.7&&v.x>.13&&v.x<.87&&v.w>0&&v.w<.32));
 const people=seen.flat();
 if(seen.filter(a=>a.length).length<Math.max(2,frames.length*.33))return;
 const median=people.map(v=>v.x).sort((a,b)=>a-b)[people.length>>1];
 const faces=people.filter(v=>Math.abs(v.x-median)<.115);
 if(!faces.length)return;
 const left=Math.min(...faces.map(v=>v.x-.64*v.w)),right=Math.max(...faces.map(v=>v.x+.64*v.w));
 const zoom=final&&right-left<.23?1.18:1;
 const sw=81/256/zoom;
 const sx=Math.max(0,Math.min(1-sw,(median+(left+right)/2-sw)/2));
 const sh=1/zoom;
 return require('../public/framing').layer({x:0,y:0,w:1080,h:1920,sx,sy:(1-sh)*.36,sw,sh,fit:false});
}

function frame(c,sections){
 const shots=c.segments.map((p,i)=>({...p,gameplay:view(sections[i],i===sections.length-1)}));
 if(!shots[0].gameplay||!shots.at(-1).gameplay)return;
 // A camera can pan from the person speaking back to the person
 // answering within a single sentence. Split only on a sustained move.
 const reaction=shots.length-2,head=sections[reaction].slice(0,3);
 const main=shots[reaction].gameplay;
 if(main&&sections[reaction].length>=10&&head.every(f=>f.faces.length&&
    f.faces.every(v=>v.x<main.sx||v.x>main.sx+main.sw))){
  const first=view(head.map(f=>({...f,faces:[f.faces.reduce((a,b)=>a.w*a.h>=b.w*b.h?a:b)]})),false);
  if(first){
   const shot=shots[reaction],end=shot.start+.75;
   shots.push({start:shot.start,end,gameplay:first});
   shot.start=end;
  }
 }
 const opening=sections[0].slice(0,8).every(f=>f.faces.every(v=>v.y-v.h*.55>.25));
 const detail=opening&&shots[3].gameplay;
 const frameLayers=validatedLayers({...c.frameLayers,
  shots:shots.filter(q=>q.gameplay).sort((a,b)=>a.start-b.start)});
 if(!frameLayers)return;
 return {...c,frameLayers,captionBottom:1485,captionSize:99,wordsPerGroup:4,
  captions:c.captions.map(q=>({...q,position:'bottom'})),
  storyEdit:{...c.storyEdit,visual:'scene',countdownInset:!!detail}};
}

// Explicit local mapping to registered effects. A missing, changed or
// downvoted sound means silence. Never pick a replacement by name.
function sounds({DATA,get}){
 if(!DATA||!get)return {};
 let profile;
 try{profile=JSON.parse(fs.readFileSync(path.join(DATA,'sound-library','story-effects.json'),'utf8'));}
 catch{return {};}
 const ratings=get('claugh-sound-ratings-v2','soundRatings')?.values||{};
 const result={};
 for(const name of ['impact','rewind','whoosh']){
  const ref=profile?.[name];
  if(!ref?.assetId||!ref.credit||ratings[ref.sha]&&ratings[ref.sha]!=='good')continue;
  const track=get(ref.assetId,'music');
  if(!track?.file||track.trashedAt||track.id!==ref.assetId||!(track.duration>.1))continue;
  try{
   const stat=fs.lstatSync(track.file);
   if(!stat.isFile()||stat.size>4000000||crypto.createHash('sha256').update(fs.readFileSync(track.file)).digest('hex')!==ref.sha)continue;
   result[name]={assetId:track.id,credit:ref.credit,duration:track.duration-.01};
  }catch{continue;}
 }
 return result;
}

async function accent(c,settings,storage,store=require('./context-video').store){
 const p=c.segments,s=settings.context?.source;
 if(!s||s.id!==c.sourceId||s.temporary||s.privacyReview||s.sensitive||c.storyEdit.manual||
    c.private||c.privacyReview||c.sensitive||c.uncertainSpeech||c.unresolved||c.layers?.length||
    c.reducedMotion||c.sourceAudio||c.preserveScreen||c.keepScreen||c.narrative?.preserveScreen||
    Object.values(c.locks||{}).some(Boolean)||(c.speed??1)!==1||
    ![6,7].includes(p?.length)||p[1].start<=p[2].start||p.some(part=>settings.blocked?.(part)))return;
 const back=offset(p,2),reveal=offset(p,4),total=durationOf(c);
 const layers=[{kind:'effect',style:'gray',id:'rewind',at:back-.36,duration:.43},
  {kind:'transition',style:'white',id:'reveal',at:reveal-.085,duration:.17}];
 const effects=sounds(storage);
 function hit(name,at,volume,max=1.2){
  const fx=effects[name];
  if(!fx)return;
  const duration=Math.min(max,fx.duration,total-at);
  if(duration<.18)return;
  layers.push({...fx,kind:'sound',cleared:true,id:name+'-'+layers.length,at,duration,volume,
   seek:0,duck:false,fadeIn:name==='rewind'?.05:0,fadeOut:name==='rewind'?.17:.055});
 }
 hit('impact',offset(p,1)+.04,.1,p[1].end-p[1].start-.38);
 hit('rewind',back-.33,.139,.55);
 hit('whoosh',reveal-.13,.14);
 const reaction=c.captions.find(q=>q.start<=c.peak&&q.end>c.peak);
 const word=reaction?.words?.find(w=>/^(actually|really|believe)\b/i.test(w.text));
 if(word&&!word.estimated&&!word.checkText)hit('impact',offset(p,p.length-1)+word.start-p.at(-1).start,.105);
 // Preview only real frames of the matched countdown, with no second audio.
 const shot=c.frameLayers?.shots?.find(q=>q.start===p[3].start);
 if(shot&&c.storyEdit.countdownInset&&p[0].end-p[0].start>1.8){
  const {width,height}=s.media,side=2*Math.floor(height*.42);
  const center=(shot.gameplay.sx+shot.gameplay.sw/2+.5)/2;
  const left=2*Math.floor(Math.max(0,Math.min(width-side,center*width-side/2))/2);
  const start=p[3].start,end=Math.min(start+1.82,p[3].end,p[3].start+p[0].end-p[0].start-.12);
  const rect={left,top:2*Math.floor((height-side)/4),width:side,height:side};
  const assetId=await store(s,{start,end},rect,'plain',c.id,storage,settings.signal);
  settings.signal?.throwIfAborted();
  if(assetId){
   layers.push({kind:'detail',id:'countdown',editorial_reason:'spoken_subject',assetId,at:.048,duration:end-start-.01,
    hit:.38,badge:'plain',x:.5,y:.077,size:.46,motion:'smooth',mute:true});
   hit('whoosh',0,.085);
  }
 }
 c.layers=options({layers}).layers;
 return c.layers.length;
}
module.exports={frame,accent,sounds};
