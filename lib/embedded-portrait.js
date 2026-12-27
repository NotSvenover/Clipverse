'use strict';
const media=require('./media');
const clock=require('./montage-clock');

// Unlike the stacked webcam layout, this replaces a wide shot only while
// both gutters are expendable. Analyse on the same clock as the export.
const width=192,height=108,pixels=width*height;
const sampleRate=4,minSeconds=1.25,epsilon=1e-6;

// Existing 4 Hz face samples can nominate a time range, never a crop.
// The coarse detector can miss dark frames, especially on a blurred fill.
function windowFor(samples,ratio,frames,fps){
 if(!samples)return [0,frames];
 if(!Array.isArray(samples)||Math.abs(samples.length-frames/fps*sampleRate)>1)return;
 let first,last;
 for(const [i,s] of samples.entries()){
  const box=s?.inset;
  if(!(box?.w*ratio>=.46&&box.w*ratio<=.82&&Math.abs(box.x+box.w/2-.5)<.025))continue;
  first??=i;
  last=i;
 }
 if(first===last)return;
 return [Math.max(0,Math.floor((first/sampleRate-2)*fps)),
  Math.min(frames,Math.ceil(((last+1)/sampleRate+2)*fps))];
}

// Look inward from either side. Plain bars need a long straight step.
// A blurred surround additionally needs a narrow bright rule separating
// it from the phone image. Two dark edges in a night scene aren't enough.
function border(frame,ratio,right){
 const lo=Math.floor(width*(1-.8/ratio)/2),hi=Math.ceil(width*(1-.48/ratio)/2);
 let step,rule,best=0;
 for(let x=lo;x<=hi;x++){
  let rise=0,peak=0,top=0,bottom=0;
  for(let i=right?width-1-x:x;i<pixels;i+=width){
   const v=frame[i];
   if(v-frame[i+(right?2:-2)]<=12)continue;
   rise++;
   if(i<pixels/4)top++;
   if(i>=3*pixels/4)bottom++;
   if(v-frame[i+(right?-2:2)]>12)peak++;
  }
  if(rise>=height*.55&&Math.min(top,bottom)>=height*.07)step??=x;
  if(peak>best&&peak>=height*.6&&rise>=height*.72){rule=x;best=peak;}
 }
 return {step,rule};
}

// A local second difference separates a smooth blurred fill from small
// letters, a logo, chat or a second image. Check all rows including the
// corners. The two transition pixels next to the border stay in the crop.
function gutter(frame,margin,right,rule){
 let sum=0,roughness=0,low=255,high=0;
 for(let y=0;y<height;y++)for(let x=0;x<margin;x++){
  const i=y*width+(right?width-1-x:x),v=frame[i];
  if(!rule){
   low=Math.min(low,v);high=Math.max(high,v);
   if(high>18||high-low>10)return;
  }
  const dx=x?frame[i-1]+frame[i+1]-2*v:frame[i+(right?-1:1)]-v;
  const dy=y&&y<height-1?frame[i-width]+frame[i+width]-2*v:frame[i+(y?-width:width)]-v;
  if(Math.abs(dx)>=16||Math.abs(dy)>=16)return;
  roughness+=Math.abs(dx)+Math.abs(dy);
  sum+=v;
 }
 const area=height*margin;
 if(roughness<=area*2.5)return sum/area;
}

function symmetric(left,right){
 return left!==undefined&&right!==undefined&&Math.abs(left-right)<=2;
}

// null means the shape is absent. false marks a matching frame with
// unsafe content, so an intermittent overlay can veto the whole shot.
function measure(frame,ratio){
 const l=border(frame,ratio,false),r=border(frame,ratio,true);
 // A highlight against one edge can resemble a rule. In that case the
 // original straight step still counts, but only on plain dark gutters.
 const rule=symmetric(l.rule,r.rule);
 const left=rule?l.rule:l.step,right=rule?r.rule:r.step;
 if(!symmetric(left,right))return null;
 const margin=Math.min(left,right)-2;
 const a=gutter(frame,margin,false,rule),b=gutter(frame,margin,true,rule);
 if(a===undefined||b===undefined||a+b>(rule?64:24)||Math.max(a,b)>48)return false;
 let detail=0,lit=0;
 const bands=[0,0,0];
 const start=Math.max(left,right)+3;
 for(let y=1;y<height-1;y++)for(let x=start;x<width-start;x++){
  const i=y*width+x,v=frame[i];
  if(v>20){lit++;bands[Math.floor(3*y/height)]++;}
  if(Math.abs(frame[i-1]+frame[i+1]-2*v)>=12||Math.abs(frame[i-width]+frame[i+width]-2*v)>=12)detail++;
 }
 const area=(width-2*start)*(height-2);
 return lit>=area*.08&&Math.min(...bands)>=area*.003&&detail>=area*.015?margin:false;
}

// Require changes within the central image, not just a border around a
// static poster, intro card or caption. Compare samples a quarter second apart.
function moving(data,start,end,fps){
 const step=Math.round(fps/sampleRate);
 let changes=0;
 for(let n=start+step;n<end;n+=step){
  let changed=0;
  for(let y=0;y<height;y+=2)for(let x=width*3/8;x<width*5/8;x+=2){
   const i=n*pixels+y*width+x;
   if(Math.abs(data[i]-data[i-step*pixels])>10)changed++;
  }
  if(changed>pixels/16*.025&&++changes>=2)return true;
 }
 return false;
}

function protectedContent(samples,clip,start,end,x){
 if(!samples)return false;
 const text=clip.hookEnabled!==false&&clip.hook||!clip.hideCaptions&&clip.captions?.some(c=>c.start<end&&c.end>start);
 const first=Math.floor((start-clip.start)*sampleRate+epsilon),last=Math.ceil((end-clip.start)*sampleRate-epsilon);
 for(let i=first;i<last;i++){
  const s=samples[i];
  if(!Array.isArray(s?.faces)||s.inset?.footer!=null)return true;
  for(const f of s.faces){
   if(text||!(f?.w>0&&f.x-f.w*.65>=x&&f.x+f.w*.65<=1-x))return true;
  }
 }
 return false;
}

async function analyse(data,ratio,fps,clip,samples,offset,frames,signal){
 const count=data.length/pixels;
 const margins=[];
 for(let i=0;i<count;i++){
  if(i&&i%96===0){
   await new Promise(resolve=>setImmediate(resolve));
   signal?.throwIfAborted();
  }
  margins.push(measure(data.subarray(i*pixels,(i+1)*pixels),ratio));
 }
 const shots=[];
 for(let i=0;i<count;){
  if(margins[i]===null){i++;continue;}
  const first=i;
  let from=first;
  while(i<count&&margins[i]!==null)i++;
  let until=i;
  // Never start or stop on an unverified analysis-window edge. A short
  // dissolve can still contain the prior image, so keep those frames wide.
  if(!from&&offset||i===count&&offset+count<frames)continue;
  while(from<until&&!margins[from])from++;
  while(until>from&&!margins[until-1])until--;
  if(until-from<minSeconds*fps||Math.max(from-first,i-until)>Math.ceil(fps*.1))continue;
  const values=margins.slice(from,until),margin=Math.min(...values);
  if(!margin||Math.max(...values)-margin>width*.035||!moving(data,from,until,fps))continue;
  const start=clip.start+(offset+from)/fps;
  const end=offset+until===frames?clip.end:clip.start+(offset+until)/fps;
  const x=margin/width;
  if(!protectedContent(samples,clip,start,end,x))shots.push({start,end,x,w:1-2*x});
 }
 // Suppress rapid layout flicker when a single scene has unreliable edges.
 return shots.some((s,i)=>i&&s.start-shots[i-1].end<.5)?[]:shots;
}

// Half-open source seconds, normalised horizontal crop, always full height.
// No model or secondary file is needed. A partial read is never evidence.
async function detect({file,info,clip,samples,signal,run=media.run}){
 signal?.throwIfAborted();
 if(![info?.width,info?.height,info?.sar??1,info?.fps,clip?.start,clip?.end].every(Number.isFinite))return [];
 const ratio=info.width*(info.sar??1)/info.height,fps=info.fps;
 const length=clip.end-clip.start,frames=Math.ceil(length*fps-epsilon);
 if(!(info.width>0&&info.height>0&&ratio>=1.3&&ratio<=2.4&&fps>=20&&fps<=120&&clip.start>=0&&length>=minSeconds)||
    clip.segments?.length||clip.outputFps&&clip.outputFps!==fps||clip.outputRatio&&clip.outputRatio!=='9:16')return [];
 const range=windowFor(samples,ratio,frames,fps);
 if(!range)return [];
 const [offset,stop]=range,count=stop-offset;
 if(count<minSeconds*fps||count*pixels>48*1024**2)return [];
 const part={start:clip.start+offset/fps,end:stop===frames?clip.end:clip.start+stop/fps};
 const args=['-vf','scale='+width+':'+height+':flags=area','-an','-frames:v',String(count),
  '-fps_mode','passthrough','-pix_fmt','gray','-f','rawvideo','pipe:1'];
 clock.alignSource(args,part);
 let data;
 try{
  ({data}=await run([...clock.input(file,part.start),...args],undefined,count*pixels,undefined,signal));
 }catch(error){
  signal?.throwIfAborted();
  if(error.code==='CLIPVERSE_STORAGE'||error.name==='AbortError')throw error;
  return [];
 }
 signal?.throwIfAborted();
 if(!(data instanceof Uint8Array)||data.length!==count*pixels)return [];
 return analyse(data,ratio,fps,clip,samples,offset,frames,signal);
}
module.exports={detect};
