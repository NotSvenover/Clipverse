'use strict';
const {layer}=require('../public/framing');
const {validatedLayers}=require('./frame-layers');
const {safeZone}=require('./short-captions');
const W=384,H=216,FPS=3;

function ink(f,x,y,w,h,limit){
 let count=0;
 for(let j=y;j<y+h;j++)for(let i=x;i<x+w;i++)if(f[j*W+i]>limit)count++;
 return count;
}

// Locate the outlined entry box by its long, parallel edges, then check
// the countdown, submit control and multiline prompt relative to that box.
// In the score animation the input disappears and the prompt moves down.
function entry(f){
 for(let y=186;y<=192;y++){
  if(ink(f,160,y,60,1,39)<55||ink(f,160,y+11,60,1,39)<55||
     ink(f,160,y+2,60,1,34)>6||ink(f,160,y+9,60,1,34)>6)continue;
  for(let x=138;x<=152;x++){
   if(ink(f,x,y+2,1,7,41)<6||ink(f,x+89,y+2,1,7,41)<6||
      ink(f,x-1,y+2,1,7,36)>1||ink(f,x+88,y+2,1,7,36)>1||
      ink(f,x-13,y+2,11,8,50)<5||ink(f,x+91,y,17,11,45)<80||
      ink(f,x-2,y-119,89,29,102)<150)continue;
   let prompt=y-119;
   while(prompt<y-90&&ink(f,x-2,prompt,89,1,125)<6)prompt++;
   if(prompt<y-90)return {x,y,prompt,typed:ink(f,x+3,y+2,78,7,90)>=6};
  }
 }
}

// Depth, round markers and score remain in place even during the dive.
// Independently require sparse ink in the lane below the moving prompt.
// A black surround, moving face and vertical inset are insufficient.
function playing(f,x,y){
 const depth=ink(f,x-21,y-161,20,7,90),points=ink(f,x+97,y-161,19,7,64);
 const center=ink(f,x-4,y-117,93,61,75);
 if(ink(f,x+91,y,17,11,45)>=80&&ink(f,x-13,y+2,11,8,50)<4)return false;
 return depth>=10&&depth<=60&&points>=3&&points<=40&&center>=6&&center<900&&
  ink(f,x+36,y-162,21,2,70)>=3&&ink(f,x+36,y-162,3,2,108)>0&&
  ink(f,x-26,y-49,159,43,86)<46&&ink(f,x-26,y-122,17,69,90)<75&&
  ink(f,x+99,y-122,34,69,90)<75;
}
function result(f,x,y){
 return ink(f,x+27,y-4,40,17,70)>=75&&ink(f,x+22,y-74,43,9,64)>=35&&
  ink(f,x+21,y-92,48,13,64)>=50&&ink(f,x+91,y,17,11,45)<20;
}
// A brief chart can follow a much longer score animation. Only magnify the
// live counter after the points have landed and the digits have settled.
function settled(frames,x,y){
 const last=frames.at(-1);
 for(const f of frames){
  if(!result(f,x,y)||ink(f,x+101,y-164,13,3,44)<4||ink(f,x+104,y-160,11,6,56)<8||
     ink(f,x+85,y-166,42,30,55)>58||ink(f,x+85,y-166,42,1,39)>2)return false;
  let change=0;
  for(let j=y-160;j<y-154;j++)for(let i=x+104;i<x+115;i++)
   change+=Math.abs(f[j*W+i]-last[j*W+i]);
  if(change>95)return false;
 }
 return true;
}

// The summary replaces the HUD with large digits beneath a compact logo.
// Never include the page below the chart or any subsequent scrolling list.
function summary(f,x,y){
 const score=ink(f,x,y-153,25,15,140),label=ink(f,x,y-164,24,7,100);
 return score>=28&&score<=125&&label>=20&&label<=85&&ink(f,x+25,y-165,71,29,68)<36&&
  ink(f,x-7,y-165,106,90,64)<550;
}

function quizPanels(c,sections,{anchoredCorner,median,even,source}){
 if(c?.storyEdit?.kind!=='quiz-run'||!Array.isArray(sections)||!sections.length||
    sections.length!==c.segments?.length||sections.some((a,i)=>!Array.isArray(a)||a.length<3||
     Math.abs(a.length-FPS*(c.segments[i].end-c.segments[i].start))>1||
     a.some(f=>!(f instanceof Uint8Array)||f.length!==W*H)))return;
 const cams=sections.map(a=>anchoredCorner(a,false));
 const cam=cams[0];
 if(!cam||cams.some((p,i)=>!p||Math.abs(p.y-cam.y)>2||anchoredCorner(sections[i],true)))return;
 const cy=Math.max(...cams.map(p=>p.y))+1,cw=Math.round((H-cy+2)*4/3)-3;
 const frames=sections.flat(),boxes=frames.map(entry),entries=boxes.filter(Boolean);
 if(entries.length<6||entries.filter(e=>e.typed).length<2)return;
 const x=median(entries.map(e=>e.x)),y=median(entries.map(e=>e.y));
 if(entries.some(e=>e.x!==x||e.y!==y)||x-26<=cw+3||cw<90)return;
 const area={x:x-26,y:y-145,w:159,h:159};
 // Check the webcam on individual samples too. The keyed background can
 // remove a corner edge briefly, but a missing face or flat insert is unsafe.
 for(const f of frames){
  const lit=ink(f,16,cy+2,cw-28,51,94);
  if(lit<400||lit>(cw-28)*51*.97)return;
 }
 const last=sections.at(-1),part=c.segments.at(-1);
 const first=frames.findIndex(f=>!playing(f,x,y));
 // A single repeated prompt, even with a blinking caret, cannot establish
 // a run. Look for actual input followed by the points and next control.
 let answered=false,rounds=0;
 for(let i=0;i<(first<0?frames.length:first);i++){
  if(boxes[i]?.typed)answered=true;
  if(answered&&result(frames[i],x,y)){rounds++;answered=false;}
 }
 if(rounds<2||answered)return;
 let chart;
 if(first!==-1){
  const at=first-(frames.length-last.length);
  if(at<3||!summary(last[at],x,y)||last.length-at>FPS*9)return;
  const tail=last.slice(at);
  for(const f of tail){
   let edge=0;
   for(let i=8;i<cw-14;i++)edge+=Math.abs(f[(cy-3)*W+i]-f[cy*W+i]);
   if(edge<(cw-22)*18)return;
  }
  if(tail.length>=3){
   const face=anchoredCorner(tail,false);
   if(!face||Math.abs(face.y-cam.y)>2||anchoredCorner(tail,true))return;
  }
  let end=at+1;
  while(end<last.length&&summary(last[end],x,y))end++;
  if(last.slice(end).some(f=>playing(f,x,y)))return;
  chart={at,end};
 }
 // Two lines of active speech have their own compact seam. The input
 // reaches the very bottom of the safe game crop, just above the taskbar.
 const gh=even(1080*area.h/area.w),captionSize=Math.min(c.captionSize??100,86);
 const margin=even(Math.ceil(captionSize*1.1)+(c.captionOutline??8)+5);
 const seam=gh+margin,top=seam+margin,ch=1920-top;
 const zone=safeZone(c);
 if(ch<600||top>1920-zone.bottom||entries.some(e=>(e.prompt-area.y)*gh/area.h<zone.top)||
    (x-13-area.x)*1080/area.w<zone.left||(x+108-area.x)*1080/area.w>1080-zone.right)return;
 const box={x:1,y:cy,w:cw,h:ch*cw/1080};
 if(box.y+box.h>H-1)return;
 const gameplay=layer({x:0,y:0,w:1080,h:gh,...source(area)});
 const camera=layer({x:0,y:top,w:1080,h:ch,...source(box)});
 const shots=[];
 if(chart){
  // Sample clocks start afresh at each jump. The FPS filter samples near
  // each interval's midpoint. Leave 1/15 s before the last observed chart
  // frame so a following scroll cannot slip in through rounding.
  const start=part.start+(chart.at+.3)/FPS;
  const visible=chart.end-chart.at>=2&&y-165>24;
  const stop=visible?part.start+(chart.end-.7)/FPS:part.start+chart.at/FPS;
  if(visible&&chart.at>=10&&settled(last.slice(chart.at-10,chart.at),x,y)){
   const counter={x:x+85,y:y-166,w:42,h:30},h=even(1080*counter.h/counter.w);
   shots.push({start:start-5/FPS,end:start,gameplay:layer({x:0,y:gh-h,w:1080,h,...source(counter)})});
  }
  if(visible){
   const score={x:x-7,y:y-165,w:106,h:90},h=even(1080*score.h/score.w);
   shots.push({start,end:stop,gameplay:layer({x:0,y:gh-h,w:1080,h,...source(score)})});
  }
  const close={x:1,y:cy,w:cw,h:H-cy-1},h=even(1080*close.h/close.w);
  shots.push({start:stop,end:part.end,gameplay:{...gameplay,hidden:true},
   camera:layer({x:0,y:top-h,w:1080,h,...source(close)})});
 }
 const frameLayers=validatedLayers({layout:'camera',origin:'blur',background:'black',camera,gameplay,shots});
 if(!frameLayers)return;
 return {...c,layout:'camera',gameTop:true,frameLayers,captionSize,captionBottom:1920-seam,
  camera:{x:camera.sx,y:camera.sy,w:camera.sw,h:camera.sh},
  storyEdit:{...c.storyEdit,visual:'panels',reason:c.storyEdit.reason+' Vraag, timer en antwoord boven de reactie.'}};
}
module.exports={quizPanels};
