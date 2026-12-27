'use strict';
// Compare the active picture of a portrait reference with its landscape
// original. Geometry is used only for evidence. It never changes the render.
const width=64,height=48,size=width*height,fps=4,hz=25;
const rounded=n=>Math.round(n*1000)/1000;
const median=values=>values.sort((a,b)=>a-b)[Math.floor(values.length/2)];
function compact(spatial,rate){
 const step=rate/fps,count=Math.floor(spatial.length/size/step);
 const frames=new Uint8Array(count*48);
 for(let f=0;f<count;f++){
  const from=(f*step+Math.floor(step/2))*size;
  for(let y=0;y<6;y++)for(let x=0;x<8;x++){
   let sum=0;
   for(let j=0;j<8;j++)for(let i=0;i<8;i++)sum+=spatial[from+(8*y+j)*width+x*8+i];
   frames[f*48+y*8+x]=Math.round(sum/64);
  }
 }
 return frames;
}
function activeRows(bytes){
 const count=Math.floor(bytes.length/size);
 if(count<4)return null;
 const active=[];
 for(let y=0;y<height;y++){
  let visible=0;
  for(let f=0;f<count;f++){
   const offset=f*size+y*width;
   for(let x=0;x<width;x++)if(bytes[offset+x]>16)visible++;
  }
  if(visible>count*width*.65)active.push(y);
 }
 const top=active[0],h=active.at(-1)-top+1;
 if(active.length<10||active.length<h*.9||top<2||top+h>height-2)return null;
 return {x:0,y:top,w:width,h};
}
// A persistent bright panel against changing camera footage can be a chat
// counter or a live scoreboard. It needs a human check, never an automatic fix.
function cornerWarnings(source,range){
 const {spatial,spatialRate:rate}=source;
 if(!spatial||!rate||range.duration<3)return [];
 const first=Math.max(0,Math.ceil((range.start-source.start)*rate));
 const end=Math.min(Math.floor(spatial.length/size),Math.floor((range.start+range.duration-source.start)*rate));
 const notes=[];
 for(const x of [0,width-8]){
  for(let y=2;y<=height/3;y++){
   const panel=[],surround=[];
   for(let f=first;f<end;f+=Math.max(1,Math.floor(rate/2))){
    const p=f*size+y*width+x;
    let mid=0,above=0,below=0;
    for(let i=0;i<8;i++){
     mid+=spatial[p+i]+spatial[p+i+width];
     above+=spatial[p+i-2*width];below+=spatial[p+i+3*width];
    }
    panel.push(mid/16);surround.push(Math.max(above,below)/8);
   }
   if(panel.length<5||panel.filter(n=>n>148).length<panel.length*.9||
     Math.max(...surround)-Math.min(...surround)<48||median(panel)-median(surround)<40)continue;
   notes.push('Mogelijk vast schermpaneel '+(x?'rechtsboven':'linksboven')+
    '. Controleer teller en chat. Laat de bronvermelding intact.');
   break;
  }
 }
 return notes;
}
function grid({x,y,w,h}){
 const result=[];
 for(let j=1;j<=11;j++)for(let i=1;i<=18;i++){
  const u=Math.max(1,Math.min(width-2,Math.floor(x+i*w/19))),v=Math.floor(y+j*h/12);
  result.push(v*width+u);
 }
 return result;
}
function similarity(ref,src,frame,at,refGrid,srcGrid){
 const a=frame*size,b=at*size;
 if(a<0||b<0||a+size>ref.length||b+size>src.length)return -1;
 let ar=0,br=0,aa=0,bb=0,ab=0;
 const count=refGrid.length;
 for(let i=0;i<count;i++){
  // Sample a three-pixel horizontal footprint on the small analysis copy.
  // Resizing and the different cell widths otherwise amplify subpixel shifts.
  const p=a+refGrid[i],q=b+srcGrid[i];
  const first=(ref[p]+ref[p-1]+ref[p+1])/3,second=(src[q]+src[q+1]+src[q-1])/3;
  ar+=first;br+=second;aa+=first*first;bb+=second*second;ab+=first*second;
 }
 const va=aa-ar*ar/count,vb=bb-br*br/count;
 if(va<64*count||vb<64*count)return -1;
 return (ab-ar*br/count)/Math.sqrt(va*vb);
}
function verify(span,guide,source,region){
 const choice=span.choices[0];
 if(span.choices.length!==1||choice.confidence!=='strong'||!choice.evidence.some(e=>e.kind==='sound'))return;
 const first=Math.ceil(span.start*fps),last=Math.floor(span.end*fps)-1;
 if(last-first<5)return;
 const offset=choice.start-source.start-span.start,rate=source.spatialRate||fps;
 const nominal=Math.round(offset*rate),tolerance=rate>fps?1:0;
 const refGrid=grid(region);
 const test=(frame,points,shift)=>similarity(guide.spatial,source.spatial,frame,
  Math.round((frame+.5)*rate/fps-.5)+shift,refGrid,points);
 // Learn the location on a handful of frames. Measure agreement on different
 // frames so the reported evidence cannot be a single lucky alignment.
 const anchors=[.1,.3,.5,.7,.9].map(p=>first+Math.round((last-first)*p));
 let best;
 for(let h=height;h>=height*.65;h-=2){
  const w=Math.round(width*guide.aspect/source.aspect*h/region.h);
  if(w>width||w<12)continue;
  for(let y=0;y<=height-h;y+=2)for(let x=0;x<=width-w;x+=2){
   const points=grid({x,y,w,h});
   for(let delta=-tolerance;delta<=tolerance;delta++){
    const shift=nominal+delta;
    const score=median(anchors.map(f=>test(f,points,shift)));
    if(!best||score>best.score)best={score,points,shift};
   }
  }
 }
 if(!best||best.score<.81)return;
 const measure=f=>test(f,best.points,best.shift);
 const good=[],scores=[];
 let distinct=0;
 for(let f=first;f<=last;f++)if(!anchors.includes(f)){
  const score=measure(f);
  scores.push(score);
  if(score>=.78){
   good.push({f,score});
   // A static set, title or HUD can otherwise appear to confirm any clock.
   const before=test(f,best.points,best.shift-rate),after=test(f,best.points,best.shift+rate);
   if(score-Math.max(before,after)>.1)distinct++;
  }
 }
 if(good.length<3||good.length<scores.length*.55||distinct<Math.max(2,good.length*.25))return;
 choice.evidence.push({kind:'image',at:good[0].f/fps,count:good.length,checked:scores.length,
  similarity:rounded(median(scores)),method:'active-picture',offset:rounded(best.shift/rate+source.start)});
 return {measure,offset};
}
function residuals(span,proof,reference,source){
 const first=Math.round(span.start*hz),last=Math.round(span.end*hz);
 const shift=Math.round(proof.offset*hz);
 const diff=i=>reference[i]-source[i+shift];
 const gain=median(Array.from({length:last-first},(_,i)=>diff(first+i)).filter(Number.isFinite));
 return i=>Math.abs(diff(i)-gain);
}
function gapBoundary(left,right,a,b,reference,source){
 if(!a||!b||right.start-left.end>6||b.offset-a.offset<.35)return;
 const first=Math.round(left.end*hz),last=Math.round(right.start*hz);
 const before=residuals(left,a,reference,source),after=residuals(right,b,reference,source);
 const diff=[];
 let delta=0,minimum=0,cut=first;
 for(let i=first;i<last;i++){
  const x=before(i),y=after(i);
  if(!Number.isFinite(x+y))return;
  delta+=x-y;
  if(delta<minimum){minimum=delta;cut=i+1;}
  diff.push({x,y});
 }
 const errors=diff.map(({x,y},i)=>first+i<cut?x:y);
 if(!errors.length||errors.reduce((sum,n)=>sum+n,0)/errors.length>.3||
   errors.filter(n=>n>.6).length>errors.length*.1)return;
 const t=cut/hz;
 let n=0,agree=0,misses=0;
 for(let f=Math.ceil(left.end*fps);f<Math.floor(right.start*fps);f++){
  const score=(f+.5)/fps<t?a.measure(f):b.measure(f);
  n++;
  if(score>=.78){agree++;misses=0;}else misses++;
  if(misses>2)return;
 }
 if(agree<4||agree<n*.7)return;
 return {at:t,matched:agree,checked:n};
}
function corroborate(spans,guide,source){
 if(!guide.spatial||!source.spatial||guide.aspect>=1||source.aspect<=1)return spans;
 const region=activeRows(guide.spatial);
 if(!region)return spans;
 const proofs=spans.map(span=>verify(span,guide,source,region));
 for(let i=1;i<spans.length-1;i++){
  const left=spans[i-1],gap=spans[i],right=spans[i+1];
  if(gap.choices.length||gap.conflict||gap.unverified||!proofs[i-1]||!proofs[i+1])continue;
  const boundary=gapBoundary(left,right,proofs[i-1],proofs[i+1],guide.levels,source.levels);
  if(!boundary)continue;
  const a=left.choices[0],b=right.choices[0];
  const end=rounded(a.end+boundary.at-left.end),start=rounded(b.start+boundary.at-right.start);
  if(end>start||end<=a.start||start>=b.end)continue;
  left.end=right.start=boundary.at;
  a.end=end;b.start=start;
  left.boundaryReview={...boundary,from:gap.start,to:gap.end};
  a.confidence='review';
  spans.splice(i,1);proofs.splice(i,1);
 }
 return spans;
}
module.exports={corroborate,activeRows,compact,cornerWarnings};
