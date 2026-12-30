'use strict';
const framing=require('../public/framing');

function validatedLayers(input){
 if(!input||!framing.layoutModes.includes(input.layout))return null;
 const shots=input.shots??[];
 if(!Array.isArray(shots)||shots.length>framing.maxShots)return null;
 function clean(value,partial=false){
  if(!value||typeof value!=='object')return null;
  const result={};
  if(!partial||value.background!==undefined){
   if(!['black','blur'].includes(value.background))return null;
   result.background=value.background;
  }
  for(const key of ['gameplay','camera']){
   const p=value[key];
   if(partial&&p===undefined)continue;
   if(!p||!['x','y','w','h','sx','sy','sw','sh'].every(k=>Number.isFinite(p[k]))||
      typeof p.hidden!=='boolean'||typeof p.fit!=='boolean')return null;
   const safe=framing.layer(p);
   if(Object.keys(safe).some(k=>safe[k]!==p[k]))return null;
   result[key]=safe;
  }
  return !Object.keys(result).length||result.camera?.hidden&&result.gameplay?.hidden?null:result;
 }
 const current=clean(input),initial=clean(input.initial??input);
 if(!current||!initial)return null;
 const result={layout:input.layout,...current,initial,shots:[]};
 if(['viral','auto','speaker','track','headline',...framing.layoutModes].includes(input.origin))result.origin=input.origin;
 for(const shot of shots){
  const part=clean(shot,true);
  if(!part)return null;
  const {start,end}=shot;
  if(!Number.isFinite(start)||!Number.isFinite(end)||start<(result.shots.at(-1)?.end??0)||start>=end||
     (part.camera??current.camera).hidden&&(part.gameplay??current.gameplay).hidden)return null;
  if(Number.isFinite(shot.ease)&&shot.ease>=.08&&shot.ease<=.35&&shot.ease*2<end-start&&part.gameplay)
   part.ease=shot.ease;
  result.shots.push({start,end,...part});
 }
 return result;
}

// Stored shot ranges use the source clock. A cut or speed change creates a
// temporary montage with its own clock. Translate only on that temporary copy.
function montageLayers(clip){
 const {frameLayers:frame,segments,speed=1}=clip;
 if(!frame?.shots?.length)return frame;
 const shots=[];
 let elapsed=0;
 for(const part of segments){
  for(const shot of frame.shots){
   const start=Math.max(part.start,shot.start),end=Math.min(part.end,shot.end);
   if(start<end){
    const time=t=>(elapsed+(t-part.start))/speed;
    // Keep the original curve when the user cuts into the middle of a push.
    const motion=shot.ease?{motionFrom:time(shot.start),motionUntil:time(shot.end),ease:shot.ease/speed}:{};
    shots.push({...shot,start:time(start),end:time(end),...motion});
   }
  }
  elapsed+=part.end-part.start;
 }
 return {...frame,shots};
}

function sceneRanges(clip,ratio){
 const {start,end,frameLayers:frame}=clip;
 const boundaries=[start,...new Set(frame.shots.flatMap(s=>[s.start,s.end]).filter(t=>t>start&&t<end)),end];
 const ranges=[];
 for(let i=1;i<boundaries.length;i++){
  const layers=framing.layersAt(frame,boundaries[i-1],false);
  const planes=[layers.gameplay,layers.camera].filter(p=>!p.hidden).map(p=>framing.placed(p,ratio));
  const blur=layers.background==='blur'&&!planes.some(p=>p.w===1080&&p.h===1920);
  const scene={planes,blur};
  if(!clip.reducedMotion){
   const shot=frame.shots.find(s=>s.start<=boundaries[i-1]&&boundaries[i-1]<s.end);
   const motion=framing.focusMotion(frame,shot,ratio);
   if(motion)scene.motion=motion;
  }
  if(!planes.length)throw Error('Toon ten minste één beeldlaag.');
  if(ranges.length&&JSON.stringify(ranges.at(-1).scene)===JSON.stringify(scene))ranges.at(-1).end=boundaries[i]-start;
  else ranges.push({start:boundaries[i-1]-start,end:boundaries[i]-start,scene});
 }
 return ranges;
}

// Split before scaling, trim before composing, and keep the original audio
// stream. This avoids scaling every shot for every frame of the whole clip.
function graph(clip,ratio,normalize,ass){
 const ranges=sceneRanges(clip,ratio);
 const split=labels=>(labels.length===1?'null':'split='+labels.length)+labels.join('');
 const filters=['[0:v]'+normalize+split(ranges.map((_,i)=>'[shot'+i+']'))];
 const number=n=>{
  if(!Number.isFinite(n))throw Error('Ongeldige beeldpositie.');
  return n.toFixed(7);
 };
 for(const [i,{start,end,scene}] of ranges.entries()){
  const {planes,blur}=scene;
  if(scene.motion){
   // The changing picture is clipped by a fixed black canvas. Timed text,
   // inserts and audio are composited later and never zoom along with it.
   const m=scene.motion;
   const phase='clip(min(t-('+number(m.start-clip.start)+'),('+number(m.end-clip.start)+')-t)/'+number(m.ease)+',0,1)';
   const width='2*round(('+number(m.from)+'+'+number((m.to-m.from)/2)+'*(1-cos(PI*'+phase+')))/2)';
   const trim=ranges.length>1?'trim=start='+number(start)+':end='+number(end)+',':'';
   filters.push('[shot'+i+']'+trim+'split[ink'+i+'][push'+i+']',
    '[ink'+i+']crop=2:2,drawbox=color=black:t=fill,pad=1080:1920:0:0:black,setsar=1[stage'+i+']',
    '[push'+i+"]scale=w='"+width+"':h='2*round(ow/(2*"+number(m.ratio)+"))':eval=frame,setsar=1[focus"+i+']',
    '[stage'+i+'][focus'+i+"]overlay=x='2*round((1080-w)*"+number(m.pan)+"/2)':y="+number(m.edge)+
     (m.crop?'-h':'')+':shortest=1,setpts=PTS-STARTPTS[scene'+i+']');
   continue;
  }
  const raw=planes.map((_,j)=>'[plane'+i+'_'+j+']');
  const trim=ranges.length>1?'trim=start='+number(start)+':end='+number(end)+',setpts=PTS-STARTPTS,':'';
  filters.push('[shot'+i+']'+trim+split(blur?[...raw,'[wash'+i+']']:raw));
  let base=null;
  if(blur){
   base='[back'+i+']';
   filters.push('[wash'+i+']scale=270:480:force_original_aspect_ratio=increase:force_divisible_by=2,crop=270:480,gblur=sigma=22,eq=brightness=-0.11,scale=1080:1920,setsar=1'+base);
  }
  for(const [j,p] of planes.entries()){
   const out=j===planes.length-1?'[scene'+i+']':'[under'+i+']';
   const crop="crop=w='max(2,round(iw*"+number(p.sw)+"))':h='max(2,round(ih*"+number(p.sh)+"))':x=iw*"+number(p.sx)+':y=ih*'+number(p.sy)+':exact=1';
   const stream=raw[j]+crop+',scale='+p.w+':'+p.h+',setsar=1';
   if(!base)filters.push(stream+',pad=1080:1920:'+p.x+':'+p.y+':color=black'+out);
   else{
    const top='[over'+i+'_'+j+']';
    filters.push(stream+top,base+top+'overlay='+p.x+':'+p.y+':shortest=1'+out);
   }
   base=out;
  }
 }
 // concat cannot infer the duration of a one-frame shot. Rebuild the input
 // clock for constant-rate streams, retaining timestamps for variable rates.
 const concat=ranges.length===1?'null':'concat=n='+ranges.length+":v=1:a=0,setpts='if(gt(FRAME_RATE,0),N/(FRAME_RATE*TB),PTS)'";
 filters.push(ranges.map((_,i)=>'[scene'+i+']').join('')+concat+',setsar=1,ass='+ass+'[out]');
 return filters.join(';');
}
module.exports={validatedLayers,montageLayers,sceneRanges,graph};
