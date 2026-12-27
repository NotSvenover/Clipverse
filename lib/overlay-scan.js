'use strict';
// A translucent logo leaves the same local edges even as the scene changes.
// Count edges that persist across changes in brightness, in overlapping tiles.
const W=270,H=480,S=W*H;
function scan(data,step=1,size=14){
 const n=Math.floor(data.length/S);
 if(n<5)return [];
 const hits=[];
 const window=Math.min(size,n);
 for(let start=0;;start=Math.min(start+Math.floor(window/2),n-window)){
  const edges=new Uint8Array(S);
  for(let i=3*W+3;i<S-3*W-3;i++){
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
function detect(data,step=1){
 const candidates=[...scan(data,step),...scan(data,step,8).filter(h=>h.score>=440)];
 const hits=[];
 for(const h of candidates.sort((a,b)=>b.score-a.score)){
  if(h.score<340||hits.some(p=>Math.hypot(p.x-h.x,p.y-h.y)<40))continue;
  hits.push(h);
  if(hits.length===3)break;
 }
 return hits;
}
function warnings(data,step){
 if(data.length<5*S)return ['Watermerkcontrole heeft te weinig beelden. Controleer handmatig.'];
 const swap=sideSwap(data,step);
 const result=detect(data,step).map(h=>{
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
  return warnings(data,step);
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
// Match a recurring bright wordmark after it switches sides. Compare local
// contrast instead of absolute luminance so backgrounds can change.
function sideSwap(data,step){
 const n=Math.floor(data.length/S),span=Math.max(2,Math.round(2/step));
 const peaks=[[],[]];
 for(let t=0;t+span<=n;t+=span){
  for(const side of [0,1]){
   const x=side?W-80:0,mask=new Uint8Array(H*80),rows=new Int16Array(H);
   for(let y=5;y<H-5;y++)for(let j=0;j<80;j++){
    let ok=true;
    for(let k=t;k<t+span;k++){
     const p=k*S+y*W+x+j;
     if(data[p]<160||2*data[p]-data[p-4*W]-data[p+4*W]<47){ok=false;break}
    }
    if(ok){mask[y*80+j]=1;rows[y]++}
   }
   const bands=[];
   for(let y=6;y<H-14;y+=2){
    let score=0;
    for(let i=y;i<y+12;i++)score+=rows[i];
    if(score>=70&&score<460)bands.push({score,y});
   }
   for(const b of bands.sort((a,b)=>b.score-a.score)){
    if(peaks[side].some(p=>p.t===t&&Math.abs(p.y-b.y)<25))continue;
    const points=[];
    for(let i=b.y*80;i<(b.y+12)*80;i++)if(mask[i])points.push(i);
    const runs=points.filter(i=>i%80===0||!mask[i-1]).length;
    if(runs<42||points.length>runs*5)continue;
    peaks[side].push({mask,points,t,y:b.y});
    if(peaks[side].filter(p=>p.t===t).length===3)break;
   }
  }
 }
 for(const a of peaks[0])for(const b of peaks[1]){
  if(a.t===b.t||Math.abs(a.y-b.y)<36)continue;
  for(let dy=-4;dy<=4;dy++)for(let dx=-22;dx<=22;dx++){
   const shift=80*(b.y-a.y+dy)+dx;
   let matches=0;
   for(const i of a.points)if(i%80+dx>=0&&i%80+dx<80&&i+shift>=b.y*80&&i+shift<(b.y+12)*80&&b.mask[i+shift])matches++;
   if(matches>=65&&2*matches/(a.points.length+b.points.length)>.65)return [a,b].map(p=>Math.round((p.t+span/2)*step));
  }
 }
 return null;
}
module.exports={detect,warnings,inspect,sideSwap,overlaySamples};
