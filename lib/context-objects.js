'use strict';
// A single local CPU detector, only loaded for anchored mentions.
// OpenCV Zoo NanoDet-Plus, 416x416. Outputs are grouped by shape, not by name.
const fs=require('node:fs/promises');
const path=require('node:path');
const {createHash}=require('node:crypto');
const {name,sha}=require('../scripts/setup-context');
const size=416,area=size*size,mean=[103.53,116.28,123.675],dev=[57.375,57.12,58.395];
let session;
async function load(){
 const file=await fs.readFile(path.join(__dirname,'..','data','models',name));
 if(createHash('sha256').update(file).digest('hex')!==sha)throw Error('Controleer het lokale beeldmodel.');
 return require('onnxruntime-node').InferenceSession.create(file,{
  executionProviders:['cpu'],intraOpNumThreads:1,interOpNumThreads:1,logSeverityLevel:3,
  extra:{session:{'intra_op.allow_spinning':'0'}}
 });
}
// Four discrete distributions of distances from the anchor to each side.
function side(data,start){
 let largest=-Infinity,num=0,den=0;
 for(let i=0;i<8;i++)largest=Math.max(largest,data[start+i]);
 for(let i=0;i<8;i++){const p=Math.exp(data[start+i]-largest);num+=p*i;den+=p;}
 return num/den;
}
function decode(outputs,width,height,targets){
 const boxes=[],left=(size-width)/2,top=(size-height)/2;
 for(const {data,dims:[,count,classes]} of outputs){
  if(classes!==80)continue;
  const dist=outputs.find(o=>o.dims[1]===count&&o.dims[2]===32).data;
  const cols=Math.sqrt(count),stride=size/cols;
  for(let i=0;i<count;i++){
   for(const cls of targets){
    const score=data[i*80+cls];
    if(!(score>=.32))continue;
    let best=true;
    for(let j=0;j<80;j++)if(data[i*80+j]>score){best=false;break}
    if(!best)continue;
    const x=(i%cols+.5)*stride-.5-left,y=(Math.floor(i/cols)+.5)*stride-.5-top;
    const a=side(dist,i*32)*stride,b=side(dist,i*32+8)*stride;
    const c=side(dist,i*32+16)*stride,d=side(dist,i*32+24)*stride;
    const w=(a+c)/width,h=(b+d)/height;
    if(w>.035&&h>.05)boxes.push({cls,score,x:(x+(c-a)/2)/width,y:(y+(d-b)/2)/height,w,h});
   }
  }
 }
 const found=[];
 for(const b of boxes.sort((a,b)=>b.score-a.score)){
  if(!found.some(o=>o.cls===b.cls&&Math.abs(o.x-b.x)<(o.w+b.w)*.25&&Math.abs(o.y-b.y)<(o.h+b.h)*.25))found.push(b);
 }
 return found;
}
async function detect(rgb,w,h,classes,signal){
 if(rgb.length!==area*3||w>size||h>size)throw Error('Ongeldige beeldmeting.');
 signal?.throwIfAborted();
 const s=await(session??=load().catch(e=>{session=null;throw e;}));
 const data=new Float32Array(area*3);
 for(let c=0;c<3;c++)for(let i=0;i<area;i++)data[c*area+i]=(rgb[i*3+c]-mean[c])/dev[c];
 const tensor=new (require('onnxruntime-node').Tensor)('float32',data,[1,3,size,size]);
 signal?.throwIfAborted();
 const out=await s.run({[s.inputNames[0]]:tensor});
 signal?.throwIfAborted();
 return decode(Object.values(out),w,h,classes);
}
module.exports={size,detect,decode};
