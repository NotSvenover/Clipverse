'use strict';

const path=require('node:path');
const FPS=5;

// Find isolated dark camera cutouts. Estimate their length and inclination
// from second moments so that a tilted screen still has the same proportions.
function cutouts(gray,W,H,mark,queue){
 const result=[];
 const step=[-1,1,-W,W];
 for(const threshold of [56,100,142]){
  for(let i=0;i<gray.length;i++)mark[i]=gray[i]<threshold?1:0;
  // Prevent a component wrapping from a row end to the next row.
  for(let i=0;i<gray.length;i+=W)mark[i]=0;
  for(let i=0;i<gray.length;i++){
   if(!mark[i])continue;
   let n=1;
   queue[0]=i;mark[i]=0;
   for(let j=0;j<n;j++){
    const p=queue[j];
    for(let k=0;k<4;k++){
     const q=p+step[k];
     if(mark[q]){mark[q]=0;queue[n++]=q}
    }
   }
   if(n<14||n>490)continue;
   let x=0,y=0,xx=0,yy=0,xy=0,avg=0;
   for(let j=0;j<n;j++){
    const u=queue[j]%W,v=(queue[j]/W)|0;
    x+=u;y+=v;xx+=u*u;yy+=v*v;xy+=u*v;avg+=gray[queue[j]];
   }
   if(avg/n>98)continue;
   x/=n;y/=n;
   xx=xx/n-x*x;yy=yy/n-y*y;xy=xy/n-x*y;
   const root=Math.hypot(xx-yy,2*xy);
   const w=Math.sqrt(6*(xx+yy+root)),h=Math.sqrt(Math.max(0,6*(xx+yy-root)));
   const a=.5*Math.atan2(2*xy,xx-yy);
   if(h<2||n<w*h*.82||y<3||y>H-25)continue;
   if(w>=9&&w<=40&&Math.abs(a)<=.58&&w/h>=2.2&&w/h<=5.2){
    result.push({x,y,w,a,shade:avg/n});
   }else if(w>=4&&w<=8.5&&w/h<1.28&&avg/n<70&&threshold===100){
    // A round punch-hole gives no reliable angle. Require an isolated,
    // high-contrast opening, then let the bezel determine the angle.
    const p=Math.round(y)*W+Math.round(x),r=Math.round(.8*w);
    if(x<20||x>W-20||y<r||Math.min(gray[p-r],gray[p+r],gray[p+r*W])<avg/n+65)continue;
    for(let i=-4;i<=4;i++)result.push({x,y,w:w*4.1,a:i*.1,shade:avg/n,round:true});
   }
  }
 }
 return result;
}

function screen(gray,W,H,{x,y,w,a,shade,round}){
 const sine=Math.sin(a),cosine=Math.cos(a);
 function sample(u,v){
  const i=Math.round(x+u*cosine-v*sine),j=Math.round(y+u*sine+v*cosine);
  if(i<0||j<0||i>=W||j>=H)return NaN;
  return gray[i+j*W];
 }
 // The display continues to both sides of the cutout. Its top bezel is
 // roughly one third of a cutout width above it.
 let field=0,top=0;
 for(const sign of [-1,1]){
  let total=0;
  for(let i=0;i<6;i++){
   const u=sign*w*(.64+i*.13),light=sample(u,0);
   let rim=255;
   for(let v=Math.round(w*.22);v<=Math.round(w*.4);v++)rim=Math.min(rim,sample(u,-v));
   total+=light-shade;
   top+=Math.max(0,Math.min(1,(light-rim)/55))/12;
  }
  if(!(total>6*24))return;
  field+=total/12;
 }
 if(!(field>=43&&top>=(round ? .88 : .55)))return;
 // Fit both long edges, leaving room for a thumb over part of either side.
 let best;
 for(let d=Math.round(1.66*w);d<=Math.round(2.14*w);d++){
  let edges=0,weak=1;
  for(const sign of [-1,1]){
   let side=0;
   for(let i=0;i<14;i++){
    const v=w*(.08+i*.18),inside=sample(sign*(d-.25*w),v);
    const rim=Math.min(sample(sign*d,v),sample(sign*(d-1),v),sample(sign*(d+1),v));
    side+=Math.max(0,Math.min(1,(inside-rim)/55))/14;
   }
   edges+=side/2;weak=Math.min(weak,side);
  }
  const fit=edges*.7+weak*.3-.25*Math.abs(d/w-1.9);
  if(Number.isFinite(fit)&&(!best||fit>best.fit))best={d,fit,weak};
 }
 if(!best||best.fit<(round ? .68 : .33)||best.weak<(round ? .58 : .15))return;
 const {d,fit}=best;
 const confidence=.3*Math.min(1,field/90)+.4*top+.3*Math.min(1,fit/.8);
 const cx=x-sine*2*d,cy=y+cosine*2*d;
 if(confidence<.75||cy>H||cx<0||cx>W||4.2*d>H)return;
 return {x:cx/W,y:cy/H,w:2*d/W,h:4.2*d/H,confidence};
}

function detect(gray,W,H,mark,queue){
 const candidates=cutouts(gray,W,H,mark,queue).map(c=>screen(gray,W,H,c)).filter(Boolean);
 const best=candidates.sort((a,b)=>b.confidence-a.confidence)[0];
 // Ambiguous screens require an editor's choice.
 if(candidates.some(p=>Math.abs(p.x-best.x)>best.w||Math.abs(p.y-best.y)>best.h*.6))return;
 return best;
}

// Require several observations with similar size and motion. Never interpolate
// through a cut, an occlusion, or a switch to an unrelated screen.
async function measurements(data,W,H,start,end,signal,header=0){
 const size=W*H+header;
 if(!data.length||data.length%size)return [];
 const mark=new Uint8Array(W*H),queue=new Int32Array(W*H);
 const points=[];
 let group=[];
 function finish(){
  const first=group[0];
  if(group.length>=3&&group.some(p=>p.confidence>=.84)&&
    group.some(p=>Math.hypot((p.x-first.x)*W,(p.y-first.y)*H)>=4))points.push(...group);
  group=[];
 }
 for(let offset=0;offset<data.length;offset+=size){
  if(offset%(size*3)===0)await new Promise(resolve=>setImmediate(resolve));
  signal?.throwIfAborted();
  const at=start+offset/size/FPS;
  if(at>=end)break;
  if(header&&!data.subarray(0,header).equals(data.subarray(offset,offset+header)))return [];
  const p=detect(data.subarray(offset+header,offset+size),W,H,mark,queue);
  if(!p)continue;
  const last=group.at(-1);
  if(last&&(at-last.at>.61||Math.abs(p.x-last.x)>.17||Math.abs(p.y-last.y)>.25||
     Math.max(last.w,p.w)>1.55*Math.min(last.w,p.w)))finish();
  group.push({at,...p});
 }
 finish();
 return points;
}

// Local, bounded analysis. Use the same stream selection, protocol restrictions,
// cancellation and storage budget as the other app measurements.
async function track({file,start,end,ffmpeg,signal}={}){
 signal?.throwIfAborted();
 if(typeof file!=='string'||!file||!Number.isFinite(start)||!Number.isFinite(end)||start<0||end-start<.4||end-start>120)return [];
 const media=require('./media');
 if(ffmpeg!=null&&(typeof ffmpeg!=='string'||path.resolve(ffmpeg)!==media.ffmpeg))return [];
 const count=Math.ceil((end-start)*FPS);
 const filter='fps='+FPS+':start_time=0:round=up,scale=640:360:force_original_aspect_ratio=decrease';
 let data;
 try{
  ({data}=await media.run(['-ss',String(start),'-threads','2','-i',file,'-t',String(end-start),
   '-filter_threads','1','-vf',filter,'-frames:v',String(count),'-an','-pix_fmt','gray',
   '-vcodec','pgm','-f','image2pipe','pipe:1'],undefined,count*(640*360+32),undefined,signal));
 }catch(error){
  signal?.throwIfAborted();
  if(error.code==='CLIPVERSE_STORAGE'||error.name==='AbortError')throw error;
  return [];
 }
 signal?.throwIfAborted();
 // PGM carries the actual scaled dimensions, avoiding a separate file probe.
 const match=/^P5\n(\d{1,3}) (\d{1,3})\n255\n/.exec(data.toString('latin1',0,32));
 if(!match||+match[1]<80||+match[2]<80||+match[1]>640||+match[2]>360)return [];
 return measurements(data,+match[1],+match[2],start,end,signal,match[0].length);
}

module.exports={track,measurements};
