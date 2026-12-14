// Compare signed edges across samples. A static shot alone gives no evidence.
function findMarks(frames,w,h,duration){
 const hits=[],n=frames.length;
 if(n<5)return hits;
 for(const right of [false,true])for(const bottom of [false,true]){
  const x0=right?Math.floor(.64*w):1,y0=bottom?Math.floor(.76*h):1;
  const x1=right?w-1:Math.floor(.36*w),y1=bottom?h-1:Math.floor(.24*h);
  const edges=frames.map(f=>{
   const set=new Map();
   for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){
    const i=y*w+x,dx=f[i+1]-f[i-1],dy=f[i+w]-f[i-w];
    if(Math.max(Math.abs(dx),Math.abs(dy))>=52)set.set(i,Math.abs(dx)>Math.abs(dy)?Math.sign(dx):2*Math.sign(dy));
   }
   return set;
  });
  let best;
  for(const sample of edges){
   const fixed=[];
   for(const [i,d] of sample)if(edges.filter(e=>e.get(i)===d).length>=Math.ceil(n*.4))fixed.push(i);
   if(fixed.length<22||fixed.length<=(best?.length||0))continue;
   best=fixed;
  }
  if(!best)continue;
  const xs=best.map(i=>i%w).sort((a,b)=>a-b),ys=best.map(i=>Math.floor(i/w)).sort((a,b)=>a-b);
  const pad=Math.floor(best.length*.025);
  const l=Math.max(0,xs[pad]-4),r=Math.min(w,xs.at(-pad-1)+5);
  const t=Math.max(0,ys[pad]-4),b=Math.min(h,ys.at(-pad-1)+5);
  if(r-l>w*.34||b-t>h*.21||r-l<12||b-t<10)continue;
  const present=edges.map(e=>best.filter(i=>e.has(i)).length>=.62*best.length);
  for(let i=0;i<n;i++){
   if(!present[i])continue;
   let j=i;
   while(present[j+1])j++;
   let changes=0;
   for(let k=0;k<w*h;k+=13)if(Math.abs(frames[i][k]-frames[j][k])>16)changes++;
   if(j-i>=2&&changes>w*h/260){
    const start=+(i*duration/n).toFixed(3);
    hits.push({corner:(right?'Rechts':'Links')+(bottom?'onder':'boven'),samples:j-i+1,
     patch:{operation:'restore',start,end:j===n-1?duration:+((j+1)*duration/n).toFixed(3),
      width:(r-l)/w,height:(b-t)/h,frames:[{time:start,x:l/(w-r+l),y:t/(h-b+t)}]}});
   }
   i=j;
  }
 }
 return hits;
}
if(typeof module!=='undefined')module.exports=findMarks;

async function sampleMarks(src,duration,valid,offset=0){
 const video=document.createElement('video'),canvas=document.createElement('canvas');
 const ctx=canvas.getContext('2d',{willReadFrequently:true});
 const wait=(event,work)=>new Promise((resolve,reject)=>{
  const finish=ok=>{clearTimeout(timer);video.onerror=video['on'+event]=null;
   if(ok)resolve();else reject(Error('Geen leesbaar videobeeld. Controleer het bronvoorbeeld.'))};
  const timer=setTimeout(()=>finish(false),10000);
  video.onerror=()=>finish(false);video['on'+event]=()=>finish(true);work();
 });
 try{
  await wait('loadedmetadata',()=>{video.src=src});
  const ratio=video.videoWidth/video.videoHeight;
  const w=canvas.width=Math.round(360*Math.min(1,ratio)),h=canvas.height=Math.round(360/Math.max(1,ratio));
  const frames=[];
  for(let k=0;k<12;k++){
   if(!valid())return [];
   await wait('seeked',()=>{video.currentTime=offset+(k+.5)*Math.min(video.duration-offset,duration)/12});
   ctx.drawImage(video,0,0,w,h);
   const rgba=ctx.getImageData(0,0,w,h).data;
   frames.push(Uint8Array.from({length:w*h},(_,i)=>(rgba[4*i]+2*rgba[4*i+1]+rgba[4*i+2])/4));
  }
  const hits=findMarks(frames,w,h,duration);
  for(const {patch} of hits){
   patch.start+=offset;patch.end=Math.min(offset+duration,patch.end+offset);patch.frames[0].time=patch.start;
  }
  return hits;
 }finally{video.removeAttribute('src');video.load()}
}
