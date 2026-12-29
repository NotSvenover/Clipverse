'use strict';
const {layer}=require('../public/framing');
const {validatedLayers}=require('./frame-layers');
const {safeZone}=require('./short-captions');
const W=384,H=216,FPS=3;

function patch(f,x,y,w,h){
 const values=[];
 for(let j=y;j<y+h;j++)for(let i=x;i<x+w;i++)values.push(f[j*W+i]);
 return values;
}

// The far (opponent) clock sits above the board's rightmost file.
// Check the gutter, the clear run before the digits and their contrast.
// Its active and inactive backgrounds have opposite text polarity.
function timer(f,{x,y,w}){
 const right=x+w;
 const gutter=patch(f,right-30,y-11,30,1);
 const pad=patch(f,right-20,y-8,7,5),tone=pad[0];
 if(Math.max(...gutter)>80||Math.max(...pad)-Math.min(...pad)>10)return;
 const digits=patch(f,right-12,y-8,11,5);
 const light=tone>=115&&tone<200,dark=tone>40&&tone<95;
 if(light&&digits.filter(v=>v<tone-12).length>=14&&Math.min(...digits)<tone-24)return 'light';
 if(dark&&digits.filter(v=>v>tone+30).length>=16&&Math.max(...digits)>tone+80)return 'dark';
}

// Require the framed result, a bright heading, a coach message and
// the review button together. A missing grid alone is never a result.
function result(f,{x,y,w}){
 const cx=x+Math.round(w/2),cy=y+Math.round(w/2);
 const panel=patch(f,cx-38,cy-47,76,94);
 const heading=patch(f,cx-23,cy-46,46,13);
 const coach=patch(f,cx-21,cy-12,54,18);
 const button=patch(f,cx-34,cy+24,62,7);
 return panel.filter(v=>v<70).length>panel.length*.58&&
  heading.filter(v=>v<70).length>360&&heading.filter(v=>v>190).length>25&&
  coach.filter(v=>v>160).length>450&&button.filter(v=>v>120).length>350&&
  button.filter(v=>v>215).length>18;
}

// A keyed facecam can expose the application behind the subject. Measure
// its moving centre, then use a much narrower portrait only if its upper
// edge and foreground stay visible across the entire closing transition.
function presence(f,p){
 const v=patch(f,p.x,p.y,p.w,p.h);
 return v.filter(t=>t>90).length/v.length;
}
function closeup(frames,p,camY){
 for(const [i,f] of frames.entries()){
  let edge=0;
  for(let x=p.x;x<p.x+p.w;x++)edge+=Math.abs(f[(camY-2)*W+x]-f[camY*W+x]);
  const v=patch(f,p.x,p.y,p.w,p.h);
  if(edge<p.w*24||presence(f,p)<.8||Math.max(...v)-Math.min(...v)<90)return false;
  if(i){
   const prev=patch(frames[i-1],p.x,p.y,p.w,p.h);
   let motion=0;
   for(let j=0;j<v.length;j++)motion+=Math.abs(v[j]-prev[j]);
   if(motion<v.length*4)return false;
  }
 }
 return true;
}
async function clockPanels(c,sections,{anchoredCorner,board,boardRim,edges,even,source},readTimers){
 if(c.storyEdit?.kind!=='clock-reversal'||!Array.isArray(sections)||sections.length<2||
    sections.length!==c.segments?.length||sections.some((s,i)=>!Array.isArray(s)||s.length<3||
     Math.abs(s.length-FPS*(c.segments[i].end-c.segments[i].start))>1||
     s.some(f=>!(f instanceof Uint8Array)||f.length!==W*H)))return;
 const opening=sections[0],last=sections.at(-1),first=c.segments[0],end=c.segments.at(-1);
 const area=board(opening[0],edges(opening[0]));
 // Calibrated for a standard eight-file board with the browser outside
 // its rim. A smaller board can use a different clock and dialog layout.
 if(!area||area.w<150||area.w>160||area.y<30||area.y+area.h>H-12)return;
 const cams=sections.map(s=>anchoredCorner(s,true)),cy=cams[0]?.y;
 if(!cy||cams.some((cam,i)=>!cam||Math.abs(cam.y-cy)>1||anchoredCorner(sections[i],false)))return;
 const width=Math.round((H-cy+1)*4/3),left=W-width;
 if(width<102||width>125||left<area.x+area.w+6)return;
 // A small head sample is useful for detecting a duck or lean, but it
 // should never be scaled up to fill the entire facecam.
 const head={x:left+Math.round(.45*width),y:cy+2,w:Math.round(width*.28),h:Math.round(width*.46)};
 const center={x:head.x,y:cy+1,w:Math.round(width*.48),h:Math.round(width*.44)};
 const portrait={...head,x:left+Math.round(.40*width),w:Math.round(width*.37)};
 const seam=824,zone=safeZone(c),captionSize=Math.min(c.captionSize??100,86);
 if(seam<zone.top+captionSize+16||seam>1920-zone.bottom-captionSize-16)return;
 // Keep shoulders and hand gestures. Reserve the bottom desktop strip
 // and match the actual output aspect so placed() won't zoom in again.
 const height=H-cy-11,span=Math.floor(height*1080/seam);
 const box={x:W-span-2,y:cy+1,w:span,h:height};
 const camera=layer({x:0,y:0,w:1080,h:seam,...source(box)});
 // During the taunt or at checkmate a player can lean to the inside of
 // the frame. Choose a stable crop for each beat and trim side controls.
 const inner={...center,x:left+Math.round(width*.32)};
 const focus=frames=>frames.filter(f=>presence(f,inner)>presence(f,center)).length>frames.length/2?
  layer({...camera,...source({...box,x:left+Math.round(width*.07)})}):camera;
 const game=r=>layer({x:0,y:seam,w:1080,h:1080,...source(r)});
 const gameplay=game({...area,w:area.w+1,h:area.h+1});
 const clock=game({x:area.x+area.w-32,y:area.y-12,w:37,h:37});
 const shots=[],tones=new Set();
 let verdict,exit;
 for(const [n,s] of sections.entries()){
  const part=c.segments[n];
  for(const [i,f] of s.entries()){
   if(verdict!==undefined){
    if(boardRim(f,area)){
     if(exit!==undefined||!result(f,area))return;
    }else exit??=i;
    continue;
   }
   const grid=board(f,edges(f));
   if(!grid){
    if(s!==last||i<2||!boardRim(f,area)||!result(f,area))return;
    verdict=i;
    continue;
   }
   if(grid.x!==area.x||grid.y!==area.y||grid.w!==area.w)return;
   const tone=timer(f,area);
   if(!tone)return;
   if(!n)tones.add(tone);
   // When the player ducks out at a cut, show just the board before
   // any background notifications can enter the camera rectangle.
   if(presence(f,head)<.46){
    if(!n||s===last||i!==s.length-1)return;
    shots.push({start:part.end-.9,end:part.end,camera:{...camera,hidden:true},
     gameplay:{...gameplay,y:400}});
   }
  }
  if(!n){
   if(tones.size!==2)return;
   const until=Math.min(first.end,first.start+2.6),openingCam=focus(opening);
   // Establish the board before punching in on the opponent's time.
   // A spoken reference right at the cut needs no extra micro-shot.
   const word=c.captions[0]?.words?.find(w=>/^(?:time|seconds?|clock)\b/i.test(w.text));
   const at=word&&word.start-first.start>=.9&&until-word.start>=.9?word.start-.12:first.start;
   if(at>first.start&&openingCam!==camera)shots.push({start:first.start,end:at,camera:openingCam});
   shots.push({start:at,end:until,gameplay:clock,camera:openingCam});
   if(until<first.end&&openingCam!==camera)shots.push({start:until,end:first.end,camera:openingCam});
  }
 }
 if(verdict===undefined||(exit??last.length)-verdict<5)return;
 const start=end.start+verdict/FPS;
 let stop=end.end;
 if(exit!==undefined){
  if(last.length-exit>FPS*2||!closeup(last.slice(exit-1),portrait,cy))return;
  // Sample timing restarts at each cut. Leave the board a sample early
  // so an intervening desktop frame cannot reach the output.
  stop=end.start+(exit-1)/FPS;
 }
 const dialog=game({x:area.x+Math.round(area.w/2)-48,y:area.y+Math.round(area.w/2)-55,w:96,h:96});
 const visible=last.slice(verdict,exit===undefined?last.length:exit-1);
 if(visible.some(f=>presence(f,head)<.46))return;
 const reaction=focus(visible.slice(0,2*FPS));
 const reset=reaction!==camera&&stop-start>=3?start+2:stop;
 shots.push({start,end:reset,gameplay:dialog,camera:reaction});
 if(reset<stop)shots.push({start:reset,end:stop,gameplay:dialog});
 if(stop<end.end){
  const h=even(1080*portrait.h/portrait.w);
  shots.push({start:stop,end:end.end,gameplay:{...gameplay,hidden:true},
   camera:layer({x:0,y:even((1920-h)/2),w:1080,h,...source(portrait)})});
 }
 // A legible live clock replaces the opening punch-in. Keep the full
 // board visible. If digits are ambiguous, retain the native close-up.
 let timers;
 if(readTimers&&c.captions[0]?.words?.some(w=>/^seconds?\b/i.test(w.text)))timers=await readTimers(area,start);
 if(timers){
  const zoom=shots.find(s=>s.gameplay===clock);
  if(zoom)delete zoom.gameplay;
  const replay=require('./clock-timeline').endingReplay(c,area,start,stop,timers);
  if(replay){
   timers=replay;
   const w=even(seam*portrait.w/portrait.h);
   shots.at(-1).camera=layer({x:even((1080-w)/2),y:0,w,h:seam,...source(portrait)});
  }
 }
 const frameLayers=validatedLayers({layout:'camera',origin:'blur',background:'black',camera,gameplay,shots});
 if(!frameLayers)return;
 return {...c,...(timers?{layers:timers}:{}),layout:'camera',gameTop:false,frameLayers,captionSize,captionBottom:0,
  camera:{x:camera.sx,y:camera.sy,w:camera.sw,h:camera.sh},
  storyEdit:{...c.storyEdit,visual:'panels',reason:c.storyEdit.reason+' Klok, bord en uitslag in beeld bij de reactie.'}};
}
module.exports={clockPanels};
