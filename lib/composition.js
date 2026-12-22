'use strict';
// Eight low-resolution samples. A webcam edge must persist across scene changes.
function analyse(raw,cam,ratio,focus=.5,zoom=1,title=''){
 const W=384,H=216,N=Math.floor(raw.length/(W*H));
 if(N<4||ratio<1.2)return {camera:cam,busy:false};
 const median=a=>a.sort((a,b)=>a-b)[Math.floor(a.length/2)];
 const gameWidth=Math.min(1,1080/1152/ratio)/zoom;
 const inset=Math.max(.07,.5-Math.min(1,title.length*0.038||1)*.5);
 const left=Math.round(((1-gameWidth)*focus+gameWidth*inset)*W);
 const right=Math.floor(((1-gameWidth)*focus+gameWidth*(1-inset))*W);
 const top=Math.round((1-1/zoom)*H/2);
 // Prefer the reference position. Move only for persistent high-contrast detail.
 const positions=[330,200,455].map(yPos=>{
  const mid=top+Math.round(yPos*H/1152/zoom);
  const half=Math.ceil((title.length>35?75:42)*H/1152/zoom);
  let crowded=0;
  for(let n=0;n<N;n++){
   let edges=0,total=0;
   for(let y=mid-half;y<mid+half;y++)for(let x=left;x<right;x++){
    const i=(n*H+y)*W+x;
    if(Math.abs(raw[i]-raw[i-1])+Math.abs(raw[i]-raw[i-W])>52)edges++;
    total++;
   }
   if(edges>total*.25)crowded++;
  }
  return {yPos,crowded};
 });
 const choice=positions[0].crowded<N/2?positions[0]:positions.sort((a,b)=>a.crowded-b.crowded)[0];
 const busy=choice.crowded>=N*.875,titleY=choice.yPos;
 if(!cam)return {camera:cam,busy,titleY};
 const x=(cam.cx??cam.x+cam.w/2)*W,y=(cam.cy??cam.y+cam.h/2)*H;
 const size=cam.h*H;
 function edge(vertical,dir){
  const center=vertical?x:y,along=vertical?y:x,limit=vertical?W:H;
  const half=Math.round(size*(vertical?.18:.36));
  const a=Math.max(0,Math.round(along)-half),b=Math.min(vertical?H:W,Math.round(along)+half);
  let best=25,result=dir<0?0:limit;
  for(let d=Math.round(size*(vertical?.32:.19));d<size*(vertical?1.05:.88);d++){
   const k=Math.round(center)+d*dir;
   if(k<=0||k>=limit)break;
   const scores=[];
   for(let n=0;n<N;n++){
    let sum=0;
    for(let j=a;j<b;j++){
     const i=n*W*H+(vertical?j*W+k:k*W+j);
     sum+=Math.min(80,Math.abs(raw[i]-raw[i-(vertical?1:W)]));
    }
    scores.push(sum/(b-a));
   }
   const score=median(scores);
   if(score>best){best=score;result=k}
  }
  return result;
 }
 const l=edge(true,-1),r=edge(true,1),topEdge=edge(false,-1),b=edge(false,1);
 // A line crossing the forehead is often a HUD element, not a camera border.
 const t=y-topEdge<size*.36?0:topEdge;
 const aspect=1080/768/ratio*W/H;
 const h=Math.min(size,b-t,(r-l)/aspect,2.18*Math.min(x,W-x)/aspect,
  Math.max(size*.72,(b-y)*2.65));
 if(h<size*.58)return {camera:cam,busy,uncertain:true};
 const w=h*aspect;
 const camera={...cam,w:w/W,h:h/H,x:Math.max(l,Math.min(r-w,x-w/2))/W,y:Math.max(t,Math.min(b-h,y-h*.5))/H};
 return {camera,busy,titleY,uncertain:Math.abs((x/W-camera.x)/camera.w-.5)>.12||Math.abs((y/H-camera.y)/camera.h-.5)>.2};
}
module.exports={analyse};
