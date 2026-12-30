'use strict';
const {validated}=require('../public/cut-order');
const W=384,H=216,seam=910;
const screenAspect=(1920-seam)/1080;
const median=values=>values.sort((a,b)=>a-b)[Math.floor(values.length/2)];
const rect=(x,y,w,h)=>({x:x/W,y:y/H,w:w/W,h:h/H});

function strongest(start,end,score){
 let best=0,index;
 for(let i=start;i<=end;i++){
  const value=score(i);
  if(value>best){best=value;index=i}
 }
 return index;
}

// A 16:9 camera can also be halfway down the side of a game or browser.
// Measure three independent edges around the detected face. The edge must
// survive the screen change and each retained cut, including the opening.
function sideCamera(frames,anchor){
 const cx=(anchor.cx??anchor.x+anchor.w/2)*W,cy=(anchor.cy??anchor.y+anchor.h/2)*H;
 if(cx<25||cx>85||cy<64||cy>H-64)return;
 const vertical=(f,x)=>{
  let total=0;
  for(let i=(Math.round(cy)-16)*W+x,n=0;n<32;n++,i+=W)total+=Math.abs(f[i-1]-f[i+1]);
  return total/32;
 };
 const w=strongest(Math.max(66,Math.ceil(cx/.72)),Math.min(135,Math.floor(cx/.28)),
   x=>median(frames.map(f=>vertical(f,x))));
 if(!w)return;
 const h=Math.round(w*9/16);
 const horizontal=(f,y)=>{
  let total=0;
  for(let i=y*W+3,n=3;n<w-3;n++,i++)total+=Math.abs(f[i-W]-f[i+W]);
  return total/(w-6);
 };
 const y=strongest(Math.ceil(cy-.75*h),Math.floor(cy-.25*h),
   row=>median(frames.map(f=>Math.min(horizontal(f,row),horizontal(f,row+h)))));
 if(!y||frames.some(f=>vertical(f,w)<19||horizontal(f,y)<19||horizontal(f,y+h)<19))return;
 // Leave the antialiased boundary outside the crop. Keep the full height
 // and enough width for the original face anchor to move in either direction.
 const height=h-2,width=Math.min(w-2,height*1080/seam);
 const x=Math.max(0,Math.min(w-2-width,cx-width/2));
 if(x>anchor.x*W||(anchor.x+anchor.w)*W>x+width||anchor.y*H<y+1||(anchor.y+anchor.h)*H>y+h-1)return;
 return {camera:rect(x,y+1,width,height),edge:w};
}

// Repeated bright row starts with changing text to their right. A static
// scoreboard, a single notification or a spoken mention alone do not count.
function chat(frames){
 if(frames.length<4)return;
 for(let x=252;x<309;x++){
  let votes=0,changes=0;
  for(const f of frames){
   let rows=0,run=0;
   for(let y=1;y<42;y++){
    const i=y*W+x;
    if(f[i]>105&&f[i]-f[i-2]>35)run++;
    else{
     if(run>=2&&run<=4)rows++;
     run=0;
    }
    for(let k=i+6;k<i+54;k+=3)if(Math.abs(f[k]-frames[0][k])>35)changes++;
   }
   if(rows>=3)votes++;
  }
  if(votes>=frames.length*.8&&changes>frames.length*18){
   const width=W-x+3;
   return rect(x-3,0,width,width*screenAspect);
  }
 }
}

// Only zoom into a bright, bounded player with a single compact, persistent
// contrast centre. Exclude its top overlays and bottom transport controls.
// Busy or changing views retain the complete desktop.
function player(frames,edge){
 if(frames.length<5)return;
 const centres=[];
 for(const f of frames){
  const step=(x,top,end,direction)=>{
   let sum=0;
   for(let i=top*W+x;i<end*W;i+=W)sum+=direction*(f[i+1]-f[i-1]);
   return sum/(end-top);
  };
  const left=strongest(24,72,x=>step(x,40,70,1));
  const right=strongest(268,348,x=>step(x,56,152,-1));
  if(!left||!right||step(left,40,70,1)<80||step(right,56,152,-1)<80)return;
  const height=Math.round((right-left)*9/16);
  const row=y=>{
   let sum=0;
   for(let x=edge+10;x<right-60;x++)sum+=f[y*W+x];
   return sum/(right-60-edge-10);
  };
  // Verify the horizontal boundaries too. Some players fade their controls
  // over the picture, with a bright progress bar above the bottom edge.
  const top=strongest(7,H-height-6,y=>row(y+1)-row(y-1));
  if(!top||row(top-2)>80||row(top+9)<150||row(top+height+3)>80)return;
  const bottom=top+height;
  const first=Math.round(bottom-height*.82);
  let sx=0,sy=0,count=0,bright=0,total=0;
  for(let y=first;y<bottom-15;y++){
   for(let x=edge+2;x<right-8;x++){
    const v=f[y*W+x];
    total++;
    if(v>160)bright++;
    if(v<55){sx+=x;sy+=y;count++}
   }
  }
  if(bright<total*.78||count<total*.002||count>total*.06)return;
  const cx=sx/count,cy=sy/count;
  let near=0;
  for(let y=Math.max(first,Math.round(cy)-12);y<=Math.min(bottom-16,Math.round(cy)+12);y++)
   for(let x=Math.max(edge+2,Math.round(cx)-14);x<=Math.min(right-9,Math.round(cx)+14);x++)if(f[y*W+x]<55)near++;
  if(near<count*.75)return;
  centres.push({cx,cy,left,right,bottom:bottom-Math.ceil(height*.07)});
 }
 const mid=k=>median(centres.map(c=>c[k]));
 const x=mid('cx'),y=mid('cy'),left=mid('left'),right=mid('right'),bottom=mid('bottom');
 if(centres.some(c=>Math.abs(c.cx-x)>7||Math.abs(c.cy-y)>7||
    Math.abs(c.left-left)>2||Math.abs(c.right-right)>2||Math.abs(c.bottom-bottom)>3))return;
 // Keep the side opposite the reaction clear of chat and player chrome.
 // Include the area immediately beside the webcam when the focus is near it.
 const w=Math.round((right-left)*.44),h=w*screenAspect;
 const start=Math.max(edge+2,Math.round(x-w*.6)),top=bottom-h;
 if(start+w>right-2||x<start+w*.24||y<top+h*.2||y>bottom-8)return;
 return rect(start,top,w,h);
}

function panels(frames,anchor,clip){
 const reaction=clip.screenReaction;
 if(reaction.sequence!=='claim-check'||(clip.speed??1)!==1)return;
 const index=reaction.beats?.check;
 if(!Number.isInteger(index)||index<1||!Array.isArray(clip.captions))return;
 const check=clip.captions[index]?.start;
 const parts=validated(clip.segments,clip.start,clip.end,clip);
 if(!parts||!Number.isFinite(check)||parts.some((p,i)=>i&&p.start<parts[i-1].end))return;
 const part=parts.find(p=>p.start<=check&&p.end>check);
 if(!part)return;
 const at=part.start>clip.start?part.start:check;
 const opening=[],tail=[];
 for(const p of parts){
  const first=Math.ceil((p.start-clip.start)*3-.5);
  const end=Math.min(frames.length,Math.ceil((p.end-clip.start)*3-.5));
  if(end-first<2)return;
  for(let i=first;i<end;i++)(clip.start+(i+.5)/3<at?opening:tail).push(frames[i]);
 }
 if(opening.length<4||tail.length<5)return;
 const cam=sideCamera([...opening,...tail],anchor);
 if(!cam)return;
 return {camera:cam.camera,chat:chat(opening),player:player(tail,cam.edge),at};
}
module.exports={panels,seam};
