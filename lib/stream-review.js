'use strict';
function looping(text){
 const words=String(text).toLowerCase().match(/[\p{L}\p{N}]+/gu)||[];
 return words.length>=7&&new Set(words).size<=words.length/4;
}
function cleanCues(captions){
 return captions.filter(c=>!looping(c.text));
}
function streamerTitle(captions,start,end){
 const lines=cleanCues(captions).filter(c=>c.start>=start-.25&&c.end<=end+.25&&c.quality!==null&&!(c.quality<.8))
  .map(c=>c.text.trim().replace(/\s+/g,' '))
  .filter(t=>t.length>=12&&t.length<=48&&/^[^.!?…]+[?!\.]$/u.test(t)&&new Set(t.toLowerCase().split(' ')).size>=3);
 return lines.find(t=>t.endsWith('?'))||lines.find(t=>t.endsWith('!'))||lines[0]||'';
}
module.exports={cleanCues,streamerTitle};

// Motion is sampled at 1 Hz, normalized luma differences in [0,1].
// Require sustained play and room for a reaction rather than a single scene cut.
function gameplayMoments(picks,visuals,threshold=0,offset=0){
 if(!visuals?.length)return picks;
 return picks.flatMap(p=>{
  const before=visuals.slice(Math.max(Math.ceil(p.start),Math.floor(p.peak)-7),Math.floor(p.peak)+1);
  const after=visuals.slice(Math.floor(p.peak)+1,Math.min(Math.floor(p.end),Math.floor(p.peak)+5));
  const motion=before.filter(v=>v>=.035).length;
  const response=p.components?.audioChange>=20||p.components?.sustainedAudio||p.components?.emotion>=50||
   p.evidence?.some(e=>e.role==='Vervolg'&&e.time>=offset+p.peak&&e.time<=offset+p.peak+5);
  if(before.length<3||after.length<2||motion<Math.ceil(before.length*.5))return [];
  const score=Math.round(Math.max(0,Math.min(100,p.score*.75+15*motion/before.length+(response?10:0))));
  if(score<threshold)return [];
  return [{...p,score,components:{...p.components,actionSeconds:motion,responseSignal:!!response},
   explanation:(p.explanation||'')+' '+motion+' s beweging voor of op het hoogtepunt. '+(response?'Reactiesignaal gevonden.':'Controleer de afloop.')}];
 }).sort((a,b)=>b.score-a.score);
}
module.exports.gameplayMoments=gameplayMoments;
