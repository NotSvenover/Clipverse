'use strict';
const {observe}=require('./social-panels');
const {size,detect}=require('./context-objects');
const even=n=>2*Math.round(n/2);
const avg=a=>a.reduce((s,n)=>s+n,0)/a.length;
const median=a=>a.slice().sort((x,y)=>x-y)[Math.floor(a.length/2)];
const margin=(n,size)=>Math.max(0,Math.min(size,n));
const width=416,height=234,pad=91,pixels=size*size*3;
const fps=4;
function faces(s,start,end,signal,inspect){
 return require('./faces').track(s.file,s.media,start,end,signal,true,fps,true,undefined,inspect);
}
async function frames(source,location,signal,rate=3){
 const {data}=await require('./media').run(['-v','error','-ss',String(location.start),'-i',source.file,
  '-an','-t',(location.end-location.start).toFixed(5),'-vf','fps='+rate+',scale=416:234,pad=416:416:0:91',
  '-pix_fmt','rgb24','-f','rawvideo','-'],undefined,pixels*Math.ceil(rate*2.6),undefined,signal);
 const count=data.length/pixels;
 if(!Number.isInteger(count)||count<4)return [];
 return Array.from({length:count},(_,i)=>data.subarray(i*pixels,(i+1)*pixels));
}
function enoughRoom(samples){
 // A crop cannot be predicted safely when the webcam moves to a corner,
 // another person enters, or the actor leans under the floating picture.
 return samples?.length>=4&&samples.every(s=>{
  const people=s.faces.filter(f=>f.score>=.76&&f.h>.06);
  const a=people[0];
  return people.length===1&&a.h>=.18&&Math.abs(a.x-.5)<.115&&a.y-a.h*.66>.397;
 });
}
async function clear(source,cue,signal){
 const samples=await faces(source,cue.from,cue.from+cue.duration,signal);
 return samples?.length>=Math.floor(cue.duration*fps)&&enoughRoom(samples);
}
function moving(images,crop,info,W=width,H=height,P=pad){
 const left=Math.round(crop.left*W/info.width),top=P+Math.round(crop.top*H/info.height);
 const w=Math.round(crop.width*W/info.width),h=Math.round(crop.height*H/info.height);
 let changes=0;
 for(let k=1;k<images.length;k++){
  let total=0,active=0;
  for(let y=top+4;y<top+h-4;y+=3)for(let x=left+4;x<left+w-4;x+=3){
   const i=(y*W+x)*3+1;
   if(Math.abs(images[k][i]-images[k-1][i])>12)active++;
   total++;
  }
  if(active>total*.8)return false; // a flash or hard cut
  if(active>total*.026)changes++;
 }
 return changes>=Math.ceil((images.length-1)*.55);
}
// Locate both pillarbox edges in the source. Never guess a fixed X for
// somebody's browser, include its comments or use a profile thumbnail.
function portrait(samples,images,info,W,H){
 if(!samples?.length||images.length<4)return;
 const obs=samples.map(observe);
 if(obs.some(o=>o.grid||!o.screen||!o.cam)||obs.some(o=>(o.cam.x<.5)!==(obs[0].cam.x<.5)))return;
 const cx=median(obs.map(o=>o.screen.x));
 if(obs.some(o=>Math.abs(o.screen.x-cx)>.042||o.screen.h>.52))return;
 const mean=Array(width).fill(0);
 for(let x=0;x<width;x++)for(let y=80;y<200;y+=4){
  const i=(Math.floor(y*H/height)*W+Math.floor(x*W/width))*3+1;
  for(const im of images)mean[x]+=im[i]/(30*images.length);
 }
 const edge=dir=>{
  for(let step=45;step<=73;step++){
   const x=Math.round(cx*width)+dir*step;
   const outside=[1,3,5,7,9].map(n=>mean[x+dir*n]);
   const inside=[2,4,6].map(n=>mean[x-dir*n]);
   if(outside.every(v=>v<40)&&Math.max(...outside)-Math.min(...outside)<6&&avg(inside)>avg(outside)+13)return x;
  }
 };
 const a=edge(-1),b=edge(1);
 if(!(b-a>=103&&b-a<=121&&a>=30&&b<=width-30))return;
 const w=even((b-a-4)/width*info.width),h=even(w*382/300);
 const left=even(((a+b)/2/width*info.width)-w/2),top=even(info.height*.286);
 if(top+h>info.height*.9||obs.some(({screen:f,cam})=>cam.y+cam.h>top/info.height||
    f.x-f.w*.54<left/info.width||f.x+f.w*.54>(left+w)/info.width||f.y-f.h*.5<top/info.height||
    f.y+f.h*.5>(top+h)/info.height))return;
 return {width:w,height:h,left,top};
}
function subject(tracks,info,expected){
 if(tracks.length<4||tracks.some(boxes=>boxes.length>1))return;
 const points=tracks.flat();
 if(points.length<Math.ceil(.8*tracks.length)||!tracks[0].length||!tracks.at(-1).length||
    points.some(f=>f.cls!==(expected??points[0].cls)||Math.abs(f.x-.5)>.245||f.h<.165||f.w<.075)||
    median(points.map(f=>f.score))<.43)return;
 const x=median(points.map(f=>f.x)),y=median(points.map(f=>f.y));
 if(points.some(f=>Math.abs(f.x-x)>.085||Math.abs(f.y-y)>.11))return;
 const side=even(Math.min(.64*info.height,Math.max(.4*info.height,...points.map(f=>Math.max(f.w*info.width,f.h*info.height)*1.24))));
 // Keep the side chat columns outside the crop even when the subject moves.
 const left=even(Math.max(info.width*.275,Math.min(info.width*.725-side,x*info.width-side/2)));
 const top=even(margin(y*info.height-side/2,info.height-side));
 if(points.some(p=>p.x*info.width-p.w*info.width*.46<left||p.x*info.width+p.w*info.width*.46>left+side||
      p.y*info.height-p.h*info.height*.46<top||p.y*info.height+p.h*info.height*.46>top+side))return;
 return {left,top,width:side,height:side};
}
async function locate(source,loc,cue,signal){
 if(cue.type==='post'){
  // The face detector already decoded these frames. Their green channel
  // supplies the boundaries and the motion check without a second seek.
  let result;
  await faces(source,loc.start,loc.end,signal,(samples,data,w,h)=>{
   if(samples.length<Math.floor((loc.end-loc.start)*fps))return;
   const step=w*h*3,images=samples.map((_,i)=>data.subarray(i*step,(i+1)*step));
   const rect=portrait(samples,images,source.media,w,h);
   if(rect&&moving(images,rect,source.media,w,h,0))result=rect;
  });
  return result;
 }
 const images=await frames(source,loc,signal),tracks=[];
 const classes=cue.type==='pet'||[15,16].includes(loc.cls)?[15,16]:[loc.cls];
 for(const image of images)tracks.push(await detect(image,width,height,classes,signal));
 const rect=subject(tracks,source.media,loc.cls);
 if(rect&&moving(images,rect,source.media))return rect;
}
module.exports={enoughRoom,clear,locate,moving,portrait,subject,frames};
