const media=require('./media');
const faces=require('./faces');
const cornerCamera=require('./corner-camera');
const {safeZone,timedWords,titleBands}=require('./short-captions');

const blur={layout:'blur',captionBottom:0};
const limit=(n,min,max)=>Math.min(max,Math.max(min,n));

function speakingFace(sample){
  if(!sample.speech || sample.faces.length<2 || sample.faces.some(face=>!Number.isFinite(face.lipMotion)))return null;
  const [first,second]=[...sample.faces].sort((a,b)=>b.lipMotion-a.lipMotion);
  return first.lipMotion>=10 && first.lipMotion>2.5*second.lipMotion?first:null;
}

function chooseFraming(samples,ratio,captionBottom,hookBottom=0,interval=.5){
  const speakers=samples.map(speakingFace);
  const preferred=speakers.map((speaker,i)=>{
    const nearby=speakers.slice(Math.max(0,i-3),i+4).filter(face=>face&&speaker&&Math.abs(face.x-speaker.x)<.035);
    return nearby.length>=5?speaker:null;
  });
  const cropWidth=Math.min(1,9/16/ratio);
  const detected=samples.filter(sample=>sample.faces.length);
  const coverage=Math.round(detected.length/Math.max(1,samples.length)*100);
  const fallback={...blur,coverage};
  if(!samples.length)return fallback;
  if(ratio<9/16-.012)return fallback;
  const minCenter=cropWidth/2,maxCenter=1-minCenter;
  const constraints=[];
  let misses=0;
  const sceneChanges=samples.filter(sample=>sample.motion.reduce((sum,n)=>sum+n,0)/16>.18).length;
  for(const sample of samples){
    const total=sample.motion.reduce((sum,n)=>sum+n,0);
    const cut=total/16>.18;
    if(cut && !sample.faces.length && cropWidth<.985)return {...fallback,sceneChanges};
    if(sample.faces.some(face=>face.y+face.h*.85>1-(captionBottom+190)/1920 || face.y-face.h*.85<0 ||
      (constraints.length*interval<2.6 && face.y-face.h*.85<hookBottom/1920)))return {...fallback,sceneChanges};
    if(cropWidth<.985 && !sample.faces.length && ++misses>=Math.ceil(1.25/interval))return {...fallback,sceneChanges};
    if(!sample.faces.length && !cut){constraints.push(null);continue;}
    misses=0;
    const left=Math.min(...sample.faces.map(face=>face.x-face.w*.95));
    const right=Math.max(...sample.faces.map(face=>face.x+face.w*.95));
    if(cropWidth<.985 && (right-left>cropWidth*.9 || (sample.faces.length===1 && sample.faces[0].h<.13)))return {...fallback,sceneChanges};
    const min=limit(right-minCenter,minCenter,maxCenter),max=limit(left+minCenter,minCenter,maxCenter);
    constraints.push(sample.faces.length?{min,max,wanted:limit((left+right)/2,min,max),cut}:null);
  }
  if(cropWidth>=.985)return {layout:'track',tracking:{points:[.5],interval},coverage,sceneChanges};
  if(coverage<90||!constraints[0]||!constraints.at(-1))return {...fallback,sceneChanges};

  const stationaryMin=Math.max(...constraints.filter(Boolean).map(p=>p.min));
  const stationaryMax=Math.min(...constraints.filter(Boolean).map(p=>p.max));
  const sharedCenter=(stationaryMin+stationaryMax)/2;
  const points=[];
  for(const [index,point] of constraints.entries()){
    const last=points.at(-1);
    const speech=preferred[index];
    const wanted=speech&&point?limit(speech.x,point.min,point.max):stationaryMin<=stationaryMax?sharedCenter:point?.wanted;
    const center=!point?last:last===undefined||point.cut?wanted:
      limit(last*.9+wanted*.1,point.min,point.max);
    if(last!==undefined&&Math.abs(center-last)>interval*.09)return {...fallback,sceneChanges};
    const motion=samples[index].motion;
    const total=motion.reduce((sum,n)=>sum+n,0);
    const outside=motion.reduce((sum,n,i)=>sum+(Math.abs((i+.5)/16-center)>minCenter+.025?n:0),0);
    if(!point?.cut&&outside/16>.014&&outside>total*.35)return {...fallback,sceneChanges};
    points.push(center);
  }
  return {layout:'track',tracking:{points,interval},coverage,sceneChanges,speakerSamples:preferred.filter(Boolean).length};
}

// Only isolate a speaker in a stable two-person shot. Ambiguous shots
// retain both faces and pass through the same action and text checks.
function speakerFraming(samples,ratio,bottom,hook,interval=.25){
 const wide=()=>chooseFraming(samples,ratio,bottom,hook,interval);
 if(!samples.some(s=>s.faces.length>1))return wide();
 if(samples.some(s=>s.faces.length!==2))return wide();
 const ordered=samples.map(s=>[...s.faces].sort((a,b)=>a.x-b.x));
 const votes=samples.map((s,i)=>ordered[i].indexOf(speakingFace(s)));
 const shots=[],cuts=[];
 let last=-1,changed=-Infinity,missing=0;
 for(let i=0;i<samples.length;i++){
  const pair=ordered[i];
  if(pair[1].x-pair[0].x<.18||pair.some((face,k)=>face.h<.13||face.score<.8||
    i&&Math.abs(face.x-ordered[i-1][k].x)>.06))return wide();
  const window=votes.slice(Math.max(0,i-2),i+5);
  const next=[0,1].find(k=>window.filter(v=>v===k).length>=4);
  if(next===undefined){
   if(last<0||++missing*interval>1.25)return wide();
  }else{
   missing=0;
   if(last!==next){
    if((i-changed)*interval<1.5)return wide();
    if(last>=0)cuts.push(i);
    last=next;changed=i;
   }
  }
  shots.push({...samples[i],faces:[pair[last]]});
 }
 const bounds=[0,...cuts,shots.length],points=[];
 for(let j=1;j<bounds.length;j++){
  const part=chooseFraming(shots.slice(bounds[j-1],bounds[j]),ratio,bottom,
   bounds[j-1]*interval<2.6?hook:0,interval);
  if(!part.tracking||part.tracking.points.length!==bounds[j]-bounds[j-1])return wide();
  points.push(...part.tracking.points);
 }
 return {layout:'track',coverage:100,tracking:{points,cuts,interval},speakerSamples:votes.filter(v=>v>=0).length,
  sceneChanges:samples.filter(s=>s.motion.reduce((a,b)=>a+b,0)/16>.18).length};
}

// A narrow portrait discards most columns. Subtract the median change so a
// light flicker or a camera pan alone cannot veto a stable portrait.
function losesAction(motion,x,w){
 if(!motion?.length)return false;
 const floor=[...motion].sort((a,b)=>a-b)[Math.floor(motion.length/2)];
 let extra=0,dropped=0;
 for(const [i,n] of motion.entries()){
  const center=(i+.5)/motion.length,change=Math.max(0,n-floor);
  extra+=change;
  if(center<x||center>x+w)dropped+=change;
 }
 return dropped/motion.length>.014&&dropped>extra*.35;
}
// A large solo presenter can fill a vertical frame without a second camera.
function portraitTrack(samples,ratio,interval=.25,clip){
 if(!samples||samples.length<8||ratio<1.2||samples.some(s=>s.faces.length>1))return null;
 const half=9/32/ratio;
 const visible=samples.flatMap(s=>s.faces);
 const detailY=require('./solo-clearance').detailCaptionY(clip,samples);
 if(visible.length<samples.length*.92||visible.some(f=>f.w*.7>half||f.h<.2||f.y+f.h*.54>(detailY?1:.92)||f.y-f.h*.54<.04))return null;
 if(visible.filter(f=>f.score>=.8&&f.h>=.24&&Math.abs(f.x-.5)<.24).length<samples.length*.75)return null;
 // A talking head can move inside the frame. Intersect the safe crop
 // centres across this shot before following any single detection.
 let low=half,high=1-half;
 for(const {x,w} of visible){
  const room=Math.min(half-w*.68,half*.30);
  low=Math.max(low,x-room);
  high=Math.min(high,x+room);
 }
 const locked=low<=high;
 const points=[];
 let last=locked?(low+high)/2:visible[0].x;
 for(const frame of samples){
  const face=frame.faces[0];
  if(face&&!locked){
   const room=half-face.w*.68;
   const offset=face.x-last;
   const hold=Math.min(room,half*.075);
   const next=limit(last+.35*(offset-limit(offset,-hold,hold)),face.x-room,face.x+room);
   if(Math.abs(next-last)>.08)return null;
   last=next;
  }
  const center=limit(last,half,1-half);
  if(losesAction(frame.motion,center-half,2*half))return null;
  points.push(center);
 }
 const soloCaptionY=detailY||require('./solo-clearance').soloCaptionY(clip,samples,interval);
 return {layout:'track',tracking:{points,interval},coverage:Math.round(visible.length/samples.length*100),warnings:[],
  ...(soloCaptionY?{soloCaptionY}:{})};
}
// Trim only unused sides when everyone fits. Keep margins for moving heads.
// When the change on a screen is the point of the clip, the whole source
// is evidence. Use an ordinary editable layout, never a renderer override.
function screenLayout(clip,info){
 if(!clip?.narrative?.preserveScreen||!info||clip.locks?.layout||clip.frameLayers)return;
 const ratio=info.width*(info.sar||1)/info.height;
 if(!Number.isFinite(ratio)||ratio<1.3)return;
 const bottom=Math.max(405,Math.round(960-540/ratio-116));
 return {layout:'blur',hostCamera:null,trimFooter:0,shared:{x:0,w:1},inputMedia:info,
  titlePlacement:'overlay',captionBottom:clip.captionBottom||bottom,checkBeforeUse:true};
}
function sharedBox(samples,ratio){
 if(!samples?.length||ratio<1.3)return;
 const visible=samples.filter(s=>s.faces.some(f=>f.score>=.78&&f.h>.10));
 if(visible.length<samples.length*.8)return;
 const faces=samples.flatMap(s=>s.faces.filter(f=>f.score>=.7));
 const left=Math.min(...faces.map(f=>f.x-f.w-.045)),right=Math.max(...faces.map(f=>f.x+f.w+.045));
 const w=Math.max(.56,right-left);
 if(w>.92||left<0||right>1)return;
 const x=limit((left+right-w)/2,0,1-w);
 // Do not trim a shared shot around the faces when this drops an action
 // at either edge. Ignore uniform movement across the entire picture.
 for(const {motion} of samples){
  if(!motion?.length)continue;
  const total=motion.reduce((sum,n)=>sum+n,0);
  const outside=motion.reduce((sum,n,i)=>{
   const center=(i+.5)/motion.length;
   return sum+(center<x||center>x+w?n:0);
  },0);
  if((outside/motion.length>.014&&outside>total*.55)||losesAction(motion,x,w))return;
 }
 return {x,w};
}
// Analyse the visible crop, including narrower title bands. A face center
// alone is not evidence that the whole face survived a change of scene.
function cameraCoverage(samples,box,sourceTop=-Infinity,sustainedOnly=false){
 const minHeight=box.detail?0:Math.min(.09,box.h*.2);
 let present=0,clipped=0,unsafe=0,previous=[],firstUnsafe=null;
 for(const [i,sample] of samples.entries()){
  const reliable=sample.faces.filter(f=>f.score>=(box.detail?.72:.78)&&f.h>=minHeight);
  const inside=reliable.filter(f=>f.x>=box.x&&f.x<=box.x+box.w&&f.y>=box.y&&f.y<=box.y+box.h);
  const fits=f=>f.x-f.w/2>=box.x&&f.x+f.w/2<=box.x+box.w&&
   Math.max(f.y-f.h/2,sourceTop)>=box.y&&f.y+f.h/2<=box.y+box.h;
  // A second subject can straddle the border even when their centre has
  // already left the inset. Ignore tiny game portraits and distant faces.
  const overlaps=f=>f.x+f.w*.35>box.x&&f.x-f.w*.35<box.x+box.w&&
   f.y+f.h*.35>box.y&&f.y-f.h*.35<box.y+box.h;
  const significant=f=>f.score>=.8&&f.h>=.09;
  const lost=inside.length?reliable.filter(f=>significant(f)&&overlaps(f)&&!fits(f)):reliable.filter(significant);
  const cut=inside.length>0&&(!inside.some(fits)||lost.length>0);
  if(inside.length)present++;
  if(cut)clipped++;
  unsafe=cut||lost.length?unsafe+1:0;
  // At four samples per second, a short switch needs the same substantial
  // subject twice, with at least one confident observation. Unrelated faces
  // in different parts of the game cannot establish a camera switch.
  const repeated=!sustainedOnly&&lost.some(f=>previous.some(p=>
   Math.max(f.score,p.score)>=.9&&Math.min(f.h,p.h)>=.12&&
   Math.abs(f.x-p.x)<Math.max(f.w,p.w)&&Math.abs(f.y-p.y)<Math.max(f.h,p.h)));
  if(firstUnsafe===null&&(unsafe>=4||repeated))firstUnsafe=unsafe>=4?i-3:i-1;
  previous=lost;
 }
 return {present,clipped,firstUnsafe};
}
async function framingFor(source,info,clip,signal){
  try{
    signal?.throwIfAborted();
    const ratio=info.width*(info.sar||1)/info.height;
    const streamer=clip.layout==='viral'&&['viral-streamer','gaming','context'].includes(clip.preset);
    if((clip.layout==='auto'||streamer)&&Math.abs(ratio-9/16)<.016)return {layout:'fit',warnings:[]};
    let panel;
    const inspect=cornerCamera.canMeasure(clip,ratio)&&!titleBands(clip)?(frames,data,w,h)=>{
      // A momentary lean in an established split can use the measured
      // border even on a static game map. Still check short losses below
      // against the final crop after applying that correction.
      const old=cameraCoverage(frames,require('../public/framing').fitBox(clip.hostCamera,ratio,false),undefined,true);
      if(old.clipped)panel=cornerCamera.measure(clip.hostCamera,ratio,frames,data,w,h,old.firstUnsafe!==null);
    }:undefined;
    const samples=await faces.track(source,info,clip.start,clip.end,signal,true,4,!!clip.hostCamera?.detail,undefined,inspect);
    const interval=.25;
    if(streamer){
      const wide=decision=>{
       if(decision.layout!=='blur'||!samples?.length)return decision;
       const answerFrame=require('./answer-framing').answerShot(clip,samples,ratio,decision.shared,losesAction);
       return answerFrame?{...decision,answerFrame}:decision;
      };
      // In an IRL conversation, preserve all speakers. Never infer a gaming inset from a moving head.
      if(clip.review4&&!clip.hostCamera&&ratio>1.2){
       const visible=(samples||[]).filter(s=>s.faces.some(f=>f.score>=.75));
       const multiple=visible.filter(s=>s.faces.filter(f=>f.score>=.75).length>=2);
       if(visible.length&&multiple.length>=visible.length*.22){
        return wide({...blur,shared:sharedBox(samples,ratio),warnings:[],coverage:Math.round(visible.length*100/samples.length)});
       }
       const single=portraitTrack(samples||[],ratio,interval,clip);
       if(single)return single;
       return wide({...blur,shared:sharedBox(samples,ratio),warnings:visible.length?[]:['Controleer de kadrering.']});
      }
      // The phone's small self-view can put two similar faces side by side.
      // Use the independently measured panels before inferring an IRL group.
      const call=require('./inset-video').callFraming(clip,samples,ratio,titleBands(clip));
      if(call)return {layout:'camera',camera:call.camera,inset:call.inset,
       warnings:call.sourceClipped?['De gast lijkt deels buiten het oorspronkelijke telefoonbeeld te vallen.']:[]};
      if(call===null)return {...blur,warnings:['Kader van het videogesprek onzeker. Volledig beeld behouden.']};
      if(clip.groupScene||!clip.hostCamera&&require('../public/framing').groupScene(samples)){
       const together=chooseFraming(samples,ratio,safeZone(clip).bottom,clip.hook?390:0,interval);
       return wide({...together,shared:together.layout==='blur'?sharedBox(samples,ratio):undefined,warnings:together.layout==='track'?[]:['Groepsbeeld behouden om deelnemers in beeld te houden.']});
      }
      const camera=panel?.camera??(Object.hasOwn(clip,'hostCamera')?clip.hostCamera:require('../public/framing').detect(samples||[],ratio));
      const coverage=camera&&cameraCoverage(samples||[],{...require('../public/framing').fitBox(camera,ratio,titleBands(clip)),detail:camera.detail},
       panel?.sourceClipped?camera.y:undefined);
      const present=coverage?.present??0;
      if(coverage&&coverage.firstUnsafe!==null)return {...blur,warnings:['Wisselende of afgesneden facecam rond '+(coverage.firstUnsafe*interval).toFixed(2)+' s. Volledig beeld behouden.']};
      const cameraWarnings=camera&&samples?.length&&(present<samples.length*.7||coverage.clipped)?
       ['Controleer de cameraranden. Het gezicht was niet steeds volledig zichtbaar.']:[];
      if(panel?.sourceClipped)cameraWarnings.push('De bovenkant van het gezicht valt soms al buiten de broncamera.');
      if(!camera&&clip.preset==='viral-streamer'){
       const portrait=portraitTrack(samples,ratio,interval,clip);
       if(portrait)return portrait;
      }
      if(!camera&&clip.radar&&samples?.length&&samples.filter(s=>s.faces.length===1&&s.faces[0].h>.23&&Math.abs(s.faces[0].x-.5)<.2).length>=samples.length*.75){
       const single=speakerFraming(samples,ratio,safeZone(clip).bottom,clip.hook?safeZone(clip).top+190:0,interval);
       if(single.layout==='track')return {...single,warnings:[]};
      }
      if(Object.hasOwn(clip,'hostCamera')&&(!camera||!present||present<samples.length*.35))return wide({...blur,shared:!camera?sharedBox(samples,ratio):undefined,warnings:['Hoofdcamera onzeker. Controleer de volledige opname.']});
      if(camera&&samples?.length&&clip.preset==='viral-streamer'&&clip.fitInset!==false){
       const inset=require('./inset-video').detect(samples);
       if(inset){
        const warnings=[...cameraWarnings];
        if(!clip.hideCaptions)warnings.push('Mogelijke dubbele tekst. Controleer de ondertitels van de verticale bron.');
        if(samples.some(s=>s.inset?.footer&&s.inset.footer<inset.y+inset.h-.01))
         warnings.push('Wisselende platformtekst onderaan. Controleer hashtags en de uitsnede.');
        return {layout:'camera',camera,inset,warnings};
       }
      }
      return camera?{layout:'camera',camera,warnings:cameraWarnings,...cornerCamera.gameplay(clip,ratio,panel,samples)}:wide({...blur,warnings:[]});
    }
    const words=clip.captions.flatMap(segment=>timedWords(segment)||[]);
    // Transcript activity gates the lip-motion heuristic. Keep every detected face in the shared crop.
    for(const [index,sample] of (samples||[]).entries()){
      const at=clip.start+index*interval;
      sample.speech=words.length?words.some(word=>word.start<=at&&word.end>=at):
        clip.captions.some(c=>c.start<=at&&c.end>=at&&c.end-c.start<=6);
    }
    const zone=safeZone(clip);
    const decision=(clip.layout==='speaker'?speakerFraming:chooseFraming)(samples||[],info.width*(info.sar||1)/info.height,zone.bottom,clip.hook?zone.top+190:0,interval);
    return {...decision,warnings:samples?.length?[]:['Gezichtskadrering niet beschikbaar. Volledig bronbeeld gebruikt.']};
  }catch(error){
    signal?.throwIfAborted();
    return {...blur,warnings:['Gezichtsanalyse mislukt. Volledig bronbeeld gebruikt.']};
  }
}

function intervals(log,label){
  return [...log.matchAll(new RegExp(label+'_duration[:=]\\s*([\\d.]+)','g'))].map(match=>Number(match[1]));
}

async function checkRender(file,clip,sourceInfo,signal,posterFile){
  const info=await media.probe(file,signal);
  const duration=clip.end-clip.start;
  if(!require('./finishing').matches(info,clip,sourceInfo)||Math.abs(info.duration-duration)>.3||info.audio!==sourceInfo.audio){
    throw Error('Uitvoercontrole mislukt. Resolutie, duur of audiostream wijkt af.');
  }
  const poster=posterFile&&{file:posterFile,at:Math.max(0,Math.min(info.duration-.1,(clip.peak??clip.start)-clip.start))};
  const {log,overlay,step,darkPanels}=await require('./render-scan').readSamples(file,info,duration,clip.preset==='viral-streamer',signal,poster);
  const warnings=await require('./overlay-scan').review(overlay,step,signal);
  if(/max_volume:\s*-?0(?:\.0+)?\s*dB/.test(log))warnings.push('Audiopiek bereikt 0 dBFS. Controleer op vervorming.');
  for(const top of darkPanels)warnings.push('Zwart vlak '+(top===12?'boven':'onder')+' in beeld. Controleer de indeling.');
  const black=intervals(log,'black'),frozen=intervals(log,'freeze'),silent=intervals(log,'silence');
  if(black.length||log.includes('black_start:'))warnings.push('Zwarte beelden gedetecteerd. Controleer het fragment.');
  if(frozen.length||log.includes('freeze_start:'))warnings.push('Stilstaand beeld gedetecteerd. Controleer de bron.');
  if(silent.some(n=>n>=2.5))warnings.push('Meer dan 2,5 seconden aaneengesloten stilte.');
  const picture=[...log.matchAll(/Parsed_showinfo_.*?pts_time:([\d.]+)/g)].map(match=>Number(match[1]));
  const sound=[...log.matchAll(/Parsed_ashowinfo_.*?pts_time:([\d.]+)/g)].map(match=>Number(match[1]));
  if(info.audio && (!picture.length||!sound.length||Math.abs(picture[0]-sound[0])>.15||Math.abs(picture.at(-1)-sound.at(-1))>.15)){
    warnings.push('Audio- en videoklok wijken af. Controleer de synchronisatie.');
  }
  const boundary=clip.captions.filter(s=>s.start<clip.end-.05&&s.end>clip.start+.05).sort((a,b)=>a.end-b.end);
  if(boundary.some(s=>(s.start<clip.start-.12&&s.end>clip.start+.12)||(s.start<clip.end-.12&&s.end>clip.end+.12))){
    warnings.push('Een clipgrens valt midden in een transcriptsegment.');
  }
  if(!boundary.length || !/[.!?…]["'”’)]*$/u.test(boundary.at(-1).text.trim())){
    warnings.push('Een natuurlijk spraakeinde kon niet worden bevestigd.');
  }
  const measurements=require('./export-inspection').measure({info,log,overlay,step,darkPanels});
  return {info,warnings,measurements};
}

module.exports={cameraCoverage,screenLayout,sharedBox,portraitTrack,speakerFraming,chooseFraming,framingFor,checkRender};
