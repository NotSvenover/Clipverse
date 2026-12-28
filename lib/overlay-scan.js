'use strict';
const {setImmediate:nextTurn}=require('node:timers/promises');

// The same scoring code serves the offline analyser and the interactive
// studio. Yield between small pieces of CPU work, including on noisy inputs.
function finish(steps){
 let result=steps.next();
 while(!result.done)result=steps.next();
 return result.value;
}
async function review(data,step,signal){
 const steps=warningSteps(data,step);
 let deadline=performance.now()+6;
 for(;;){
  signal?.throwIfAborted();
  const result=steps.next();
  if(result.done)return result.value;
  if(performance.now()>=deadline){
   await nextTurn();
   deadline=performance.now()+6;
  }
 }
}
function warnings(data,step){return finish(warningSteps(data,step))}
function detect(data,step){return finish(detectionSteps(data,step))}
function sideSwap(data,step){return finish(swapSteps(data,step))}

// A translucent logo leaves the same local edges even as the scene changes.
// Count edges that persist across changes in brightness, in overlapping tiles.
const W=270,H=480,S=W*H;
function* scan(data,step=1,size=14){
 const n=Math.floor(data.length/S);
 if(n<5)return [];
 const hits=[];
 const window=Math.min(size,n);
 for(let start=0;;start=Math.min(start+Math.floor(window/2),n-window)){
  const edges=new Uint8Array(S);
  for(let i=3*W+3;i<S-3*W-3;i++){
   if(i%(W*60)===3)yield;
   if(i%W<3||i%W>=W-3)continue;
   let changes=0,lo=256,hi=0,pos=0,neg=0,sum=0;
   for(let j=start;j<start+window;j++){
    const p=j*S+i,v=data[p],bg=(data[p-3]+data[p+3]+data[p-3*W]+data[p+3*W])/4;
    if(j>start&&Math.abs(v-data[p-S])>20)changes++;
    lo=Math.min(lo,v);hi=Math.max(hi,v);
    const d=v-bg;
    pos+=d>7;neg+=d< -7;sum+=Math.abs(d);
   }
   if(changes>=Math.ceil(window*.28)&&hi-lo>=44&&Math.max(pos,neg)>=window*.78&&sum<window*51)edges[i]=1;
  }
  yield;
  let best={score:0};
  for(let y=0;y<=H-32;y+=8)for(let x=0;x<=W-32;x+=8){
   let count=0,rows=0;
   for(let j=y;j<y+32;j++){
    let row=0;
    for(let i=j*W+x;i<j*W+x+32;i++)row+=edges[i];
    if(row>=3)rows++;
    count+=row;
   }
   if(count>best.score&&rows>=16)best={score:count,x:x+16,y:y+16,at:Math.round((start+window/2)*step)};
  }
  hits.push(best);
  if(start+window===n)break;
 }
 return hits.sort((a,b)=>b.score-a.score);
}
function* detectionSteps(data,step=1){
 const full=yield* scan(data,step);
 const short=yield* scan(data,step,8);
 const candidates=[...full,...short.filter(h=>h.score>=440)];
 const hits=[];
 for(const h of candidates.sort((a,b)=>b.score-a.score)){
  if(h.score<340||hits.some(p=>Math.hypot(p.x-h.x,p.y-h.y)<40))continue;
  hits.push(h);
  if(hits.length===3)break;
 }
 return hits;
}
function* warningSteps(data,step=1){
 if(data.length<5*S)return ['Watermerkcontrole heeft te weinig beelden. Controleer handmatig.'];
 const swap=yield* swapSteps(data,step);
 const candidates=yield* detectionSteps(data,step);
 const result=candidates.map(h=>{
  const x=h.x<90?'links':h.x>=180?'rechts':'midden';
  const y=h.y<160?'boven':h.y>=320?'onder':'halverwege';
  return 'Mogelijk watermerk rond '+h.at+' s ('+x+', '+y+'). Controleer ook transparante logo’s.';
 });
 if(swap)result.push('Mogelijk wisselend watermerk. Controleer links rond '+swap[0]+' s en rechts rond '+swap[1]+' s.');
 return result;
}
function overlaySamples(duration){
 const fps=Math.min(2,150/duration);
 return {step:1/fps,limit:S*152,
  args:['-vf','fps='+fps+',scale=270:480,format=gray','-an','-frames:v','151','-f','rawvideo','pipe:1']};
}
async function inspect(file,duration,signal,onAudio){
 const {args,step,limit}=overlaySamples(duration);
 const audio=require('./export-audio');
 try{
  const {data,log}=await require('./media').run([
   '-v','info','-nostats','-xerror','-i',file,...(onAudio?audio.output(duration):[]),'-map','0:V:0',...args
  ],undefined,limit,undefined,signal);
  signal?.throwIfAborted();
  if(onAudio)onAudio(audio.measure(log,duration));
  if(!data.length||data.length%S)return ['Watermerkcontrole mislukt. Controleer handmatig.'];
  return await review(data,step,signal);
 }catch(e){
  signal?.throwIfAborted();
  if(e.code==='CLIPVERSE_STORAGE')throw e;
  // Preserve the picture check even with a damaged audio track or a minimal FFmpeg build.
  if(onAudio){
   onAudio(null);
   return inspect(file,duration,signal);
  }
  return ['Watermerkcontrole mislukt. Controleer handmatig.'];
 }
}
// Match a recurring wordmark after it switches sides. Compare local
// contrast instead of absolute luminance so backgrounds can change.
function* swapSteps(data,step=1){
 const n=Math.floor(data.length/S),span=Math.max(2,Math.round(2/step));
 const peaks=[[],[]],frames=[[],[]];
 for(let t=0;t+span<=n;t+=span){
  for(const side of [0,1]){
   const x=side?W-80:0,mask=new Uint8Array(H*80),rows=new Int16Array(H);
   for(let y=5;y<H-5;y++)for(let j=0;j<80;j++){
    let bright=true,edges=0,flipped=false,lo=255,hi=0;
    for(let k=t;k<t+span;k++){
     const p=k*S+y*W+x+j,v=data[p];
     if(v<160||2*v-data[p-4*W]-data[p+4*W]<47)bright=false;
     if(span>=4&&j>=3&&j<77){
      const contrast=2*v-data[p-3]-data[p+3];
      if(contrast>24)edges++;
      if(contrast< -24)flipped=true;
     }
     if(v<lo)lo=v;
     if(v>hi)hi=v;
    }
    const translucent=!flipped&&edges>=3&&edges*4>=span*3&&hi-lo>=15;
    if(bright||translucent){mask[y*80+j]=1;rows[y]++}
   }
   yield;
   frames[side][t]=mask;
   const bands=[];
   for(let y=6;y<H-14;y+=2){
    let score=0;
    for(let i=y;i<y+12;i++)score+=rows[i];
    if(score>=70&&score<460)bands.push({score,y});
   }
   let count=0;
   for(const b of bands.sort((a,b)=>b.score-a.score)){
    if(peaks[side].some(p=>p.t===t&&Math.abs(p.y-b.y)<25))continue;
    const points=[];
    for(let i=b.y*80;i<(b.y+12)*80;i++)if(mask[i])points.push(i);
    const runs=points.filter(i=>i%80===0||!mask[i-1]).length;
    if(runs<42||points.length>runs*5)continue;
    peaks[side].push({points,t,y:b.y});
    if(++count===3)break;
   }
  }
 }
 // Vote for the same translation within a 45 by 9 neighbourhood.
 // Points are in scanline order. Only compare rows within four pixels.
 const counts=new Uint16Array(9*45);
 function matches(a,b){
  const shorter=Math.min(a.points.length,b.points.length);
  const strong=Math.max(65,Math.floor(.325*(a.points.length+b.points.length))+1);
  const partial=Math.max(85,Math.ceil(shorter*2/3));
  if(shorter<Math.min(strong,partial))return 0;
  let tentative=false;
  counts.fill(0);
  let lo=0,hi=0;
  for(const p of a.points){
   const x=p%80,ref=p-x+80*(b.y-a.y),left=ref-4*80,right=ref+5*80;
   while(lo<b.points.length&&b.points[lo]<left)lo++;
   while(hi<b.points.length&&b.points[hi]<right)hi++;
   for(let j=lo;j<hi;j++){
    const q=b.points[j],dx=q%80-x;
    if(dx< -22||dx>22)continue;
    const dy=(q-q%80-ref)/80;
    const n=++counts[(dy+4)*45+dx+22];
    if(n>=strong)return 2;
    if(n>=partial)tentative=true;
   }
  }
  return tentative?1:0;
 }
 function stays(side,p,t){
  const other=frames[side][t];
  let visible=0;
  for(const i of p.points)if(other[i])visible++;
  return 2*visible>=p.points.length;
 }
 // An identical mark visible on both sides at once did not move.
 // Partial matches on a bright background need a second observation.
 const weak=[];
 for(const a of peaks[0])for(const b of peaks[1]){
  if(a.t===b.t||Math.abs(a.y-b.y)<36||stays(0,a,b.t)||stays(1,b,a.t))continue;
  yield;
  const level=matches(a,b);
  if(!level)continue;
  if(level===2||weak.some(([l,r])=>(l.t!==a.t||r.t!==b.t)&&Math.abs(l.y-a.y)<=4&&Math.abs(r.y-b.y)<=4)){
   return [a,b].map(p=>Math.round((p.t+span/2)*step));
  }
  weak.push([a,b]);
 }
 return null;
}
module.exports={detect,warnings,review,inspect,sideSwap,overlaySamples};
