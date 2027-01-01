'use strict';
// HH:MM:SS in the host's upper-left overlay. These masks are used
// exclusively for recognition. The editor always shows the real pixels.
const templates=[
 '001100 011110 111111 110011 110011 110011 110011 011110 001100',
 '000000 001100 001100 000110 000110 000110 000100 000110 000000',
 '011100 111110 010011 000010 000110 001100 011000 111110 011110',
 '001100 011110 010110 000010 001110 001111 000011 011110 001100',
 '000000 000100 001100 011100 111110 111110 011110 000110 000000',
 '001110 011110 011000 011100 011110 000011 000010 011110 011100',
 '000000 001110 011100 111100 111110 110011 110011 111110 011100',
 '011110 011110 000110 000110 001100 001100 001000 011000 000000',
 '001100 011110 110110 111110 011110 111011 110011 011110 001100',
 '011100 111110 110011 110011 111111 011110 000110 001100 000000'
].map(t=>Array.from(t.replaceAll(' ',''),Number));
const width=384,height=270,bytes=width*height,fps=6;
function spans(n,test){
 const spans=[];
 for(let i=0;i<n;i++)if(test(i)){
  if(spans.at(-1)?.end===i)spans.at(-1).end++;
  else spans.push({start:i,end:i+1});
 }
 return spans;
}
function digit(img,x,y,h,cell){
 const mask=[];
 for(let row=0;row<9;row++)for(let col=0;col<6;col++){
  let dark=0,total=0;
  for(let j=Math.round(y+h*row/9);j<Math.round(y+h*(row+1)/9);j++)
   for(let i=Math.round(x+cell*col/6);i<Math.round(x+cell*(col+1)/6);i++){
    total++;
    if(img[j*width+i]<115)dark++;
   }
  mask.push(Number(dark>total*.38));
 }
 const errors=templates.map((t,d)=>({d,n:t.reduce((sum,b,i)=>sum+(mask[i]!==b),0)})).sort((a,b)=>a.n-b.n);
 return errors[0].n<=12&&errors[1].n-errors[0].n>=2?errors[0].d:null;
}
function read(img){
 for(const {start:y,end} of spans(height,j=>img.subarray(j*width+10,j*width+230).some(p=>p<100))){
  const h=end-y;
  if(h<32||h>70)continue;
  const cols=spans(width,i=>{
   for(let j=y;j<end;j++)if(img[j*width+i]<100)return true;
  });
  const colons=cols.filter(c=>c.end-c.start>=h*.09&&c.end-c.start<h*.29&&
   spans(h,j=>img.subarray((y+j)*width+c.start,(y+j)*width+c.end).some(p=>p<100)).length===2);
  if(colons.length!==2)continue;
  const [a,b]=colons.map(c=>(c.start+c.end)/2),period=b-a,cell=period*.41;
  if(period/h<1.38||period/h>1.92||a-period*.91<0||b+period*.91>width)continue;
  const digits=[a-period*.91,a-period*.5,a+period*.09,a+period*.49,b+period*.09,b+period*.49]
   .map(x=>digit(img,x,y,h,cell));
  if(digits.includes(null)||digits[2]>5||digits[4]>5)continue;
  return {value:digits.reduce((v,n,i)=>v+n*[36000,3600,600,60,10,1][i],0),x:a,period,y,h};
 }
}
function crossing(samples,hour){
 const target=hour*3600;
 const stable=(s,r)=>s&&Math.abs(r.x-s.x)<=2&&Math.abs(r.y-s.y)<=2&&Math.abs(s.period-r.period)<=2;
 const hits=[];
 for(let i=1;i<samples.length;i++){
  const r=samples[i];
  if(r?.value!==target||samples[i-1]?.value!==target-1)continue;
  const matches=(a,b,n)=>samples.slice(Math.max(0,i+a),i+b).filter(s=>stable(s,r)&&s.value===n).length;
  if(matches(-6,0,target-1)<4||matches(0,6,target)<4||matches(6,12,target+1)<4)continue;
  const left=Math.max(0,2*Math.floor((r.x-r.period*.97)/2)),top=2*Math.floor((r.y-4)/2);
  if(top<0)continue;
  hits.push({index:i,rect:{left,top,width:2*Math.ceil((r.x+r.period*1.97-left)/2),height:2*Math.ceil((r.h+9)/2)}});
 }
 if(hits.length===1)return hits[0];
}
async function find(source,from,end,hour,signal){
 if(!(from>=0&&end>from&&end-from<=24))return;
 const {data}=await require('./media').run(['-v','error','-ss',String(from),'-i',source.file,
  '-an','-t',String(end-from),'-vf','fps='+fps+',scale=1920:1080,crop='+width+':'+height+':0:0',
  '-pix_fmt','gray','-f','rawvideo','-'],undefined,bytes*Math.ceil((end-from)*fps+1),undefined,signal);
 const samples=[];
 for(let i=0;i+bytes<=data.length;i+=bytes)samples.push(read(data.subarray(i,i+bytes)));
 const hit=crossing(samples,hour);
 if(!hit)return;
 const {rect,index}=hit,k=source.media.width/1920;
 // Do not continue the crop past a missing or discontinuous clock.
 for(let i=index;i<samples.length;i+=fps){
  const chunk=samples.slice(i,i+fps);
  if(chunk.length>=3&&chunk.filter(r=>r&&Math.abs(r.value-hour*3600-(i-index)/fps)<1.1&&
   Math.abs(r.x-samples[index].x)<3&&Math.abs(r.y-samples[index].y)<3).length<chunk.length*.5)return;
 }
 return {time:from+index/fps,crop:Object.fromEntries(Object.entries(rect).map(([name,n])=>[name,2*Math.round(k*n/2)]))};
}
module.exports={read,crossing,find};
