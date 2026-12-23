const fs=require('node:fs');
const path=require('node:path');
const media=require('./media');
const {classify}=require('./inset-video');
const model=path.join(__dirname,'..','data','models','face_detection_yunet_2026may.onnx');
const available=()=>fs.existsSync(model);
let session, sessionThreads;
let threads=()=>2;
function configure(readThreads){threads=readThreads;}

function detections(output,width,height){
 const candidates=[];
 for(const stride of [8,16,32]){
  const cls=output['cls_'+stride].data,obj=output['obj_'+stride].data,box=output['bbox_'+stride].data;
  const cols=width/stride;
  for(let i=0;i<cls.length;i++){
   const score=Math.sqrt(Math.max(0,cls[i])*Math.max(0,obj[i]));
   if(score<.72)continue;
   const x=(i%cols+box[i*4])*stride/width;
   const y=(Math.floor(i/cols)+box[i*4+1])*stride/height;
   const size=Math.exp(box[i*4+2])*stride/width;
   if(x<0||x>1||y<0||y>1||size<.025||size>.9)continue;
   const tall=Math.exp(box[i*4+3])*stride/height;
   if(!Number.isFinite(tall)||tall<.025||tall>.99)continue;
   const landmarks=output['kps_'+stride]?.data;
   let mouthRatio;
   if(landmarks){
    const distance=k=>Math.hypot(landmarks[k]-landmarks[k+2],landmarks[k+1]-landmarks[k+3]);
    const eyes=distance(i*10);
    if(eyes*stride>=10)mouthRatio=distance(i*10+6)/eyes;
   }
   candidates.push({x,y,w:size,h:tall,score,mouthRatio});
  }
 }
 const faces=[];
 for(const face of candidates.sort((a,b)=>b.score-a.score)){
  if(faces.some(other=>Math.abs(other.x-face.x)<Math.max(other.w,face.w)*.55&&Math.abs(other.y-face.y)<Math.max(other.h,face.h)*.55))continue;
  faces.push(face);
 }
 return faces;
}

function strongestFace(faces,previous){
 let best,priority=0;
 for(const {x,w,score} of faces){
  const ranking=score*Math.sqrt(w)/(1+(previous===undefined?0:Math.abs(x-previous)*2));
  if(ranking>priority){best=x;priority=ranking;}
 }
 return best;
}

function geometry(info,detail){
 const ratio=info.width/info.height,size=detail?768:384;
 const width=Math.max(96,Math.round(Math.min(size,size*ratio)/32)*32);
 const height=Math.max(96,Math.round(Math.min(size,size/ratio)/32)*32);
 return {width,height};
}
async function analysisFrames(file,info,start,length,signal,live=false){
 // FFmpeg decodes once. Keep the two original sampling clocks and pixel formats.
 const gray=path.join(media.scratchDirectory(),require('node:crypto').randomUUID()+'.gray');
 const {width,height}=geometry(info,false);
 const time=String(length);
 try{
  const {data}=await media.run(['-ss',String(start),...(live?['-skip_frame','noref','-skip_loop_filter','all']:[]),'-i',file,
   '-t',time,'-vf','fps=1,scale=64:36','-pix_fmt','gray','-an','-f','rawvideo',gray,
   '-t',time,'-vf','fps=1:start_time=0,scale='+width+':'+height,'-pix_fmt','bgr24','-an','-f','rawvideo','pipe:1'],
   undefined,undefined,undefined,signal);
  const frames=await fs.promises.readFile(gray);
  if(!frames.length||!data.length||data.length%(width*height*3)||frames.length%(64*36))throw Error('Onvolledige beeldanalyse.');
  return {frames,data,width,height};
 }finally{await fs.promises.rm(gray,{force:true})}
}
async function track(file,info,start,end,signal,adaptive=false,fps=adaptive?4:1,detail=false,prepared){
 if(!available())return null;
 const ort=require('onnxruntime-node');
 const limit=threads();
 if(!session||sessionThreads!==limit){
  await session?.release();
  session=undefined;
  session=await ort.InferenceSession.create(model,{executionProviders:['cpu'],intraOpNumThreads:limit});
  sessionThreads=limit;
 }
 const runner=session;
 const {width,height}=geometry(info,detail&&end-start<=125);
 if(prepared&&(prepared.width!==width||prepared.height!==height||fps!==1||detail))throw Error('Verkeerd beeldformaat voor gezichtsdetectie.');
 const pixels=width*height, frameSize=pixels*3;
 const {data}=prepared??await media.run(['-ss',String(start),'-i',file,'-t',String(end-start),'-vf',
  `fps=${fps}:start_time=0,scale=${width}:${height}`,'-pix_fmt','bgr24','-an','-f','rawvideo','pipe:1'],undefined,undefined,undefined,signal);
 const count=Math.floor(data.length/frameSize);
 const points=[], samples=[];
 const input=new Float32Array(frameSize);
 let location, hits=0, misses=0;
 for(let frame=0;frame<count;frame++){
  signal?.throwIfAborted();
  const offset=frame*frameSize;
  for(let pixel=0;pixel<pixels;pixel++){
   for(let channel=0;channel<3;channel++)input[channel*pixels+pixel]=data[offset+pixel*3+channel];
  }
  const output=await runner.run({input:new ort.Tensor('float32',input,[1,3,height,width])});
  const detected=detections(output,width,height);
  if(adaptive){
   // Track motion outside the proposed crop, including gameplay and other subjects.
   const motion=Array(16).fill(0);
   if(frame){
    for(let y=0;y<height;y+=4)for(let x=0;x<width;x+=4){
     const idx=offset+(y*width+x)*3;
     const delta=Math.abs(data[idx]-data[idx-frameSize])+Math.abs(data[idx+1]-data[idx+1-frameSize])+Math.abs(data[idx+2]-data[idx+2-frameSize]);
     motion[Math.floor(x/width*16)]+=delta/(3*255*width*height/256);
    }
   }
   const previous=samples.at(-1)?.faces||[];
   for(const face of detected){
    // Compare normalized mouth texture against the forehead to discount camera motion.
    if(face.h*height<32)continue;
    const patch=(centerY)=>Array.from({length:32},(_,i)=>{
     const x=Math.min(width-1,Math.max(0,Math.round((face.x+(i%8-3.5)*face.w*.055)*width)));
     const y=Math.min(height-1,Math.max(0,Math.round((face.y+(centerY+(Math.floor(i/8)-1.5)*.045)*face.h)*height)));
     const pixel=offset+(y*width+x)*3;
     return (data[pixel]+data[pixel+1]+data[pixel+2])/3;
    });
    face.mouth=patch(.24);
    face.forehead=patch(-.2);
    const match=previous.filter(p=>p.mouth&&Math.abs(face.x-p.x)<face.w*.2&&Math.abs(face.y-p.y)<face.h*.2);
    if(match.length!==1)continue;
    if(Number.isFinite(face.mouthRatio)&&Number.isFinite(match[0].mouthRatio)){
     face.mouthChange=Math.abs(face.mouthRatio-match[0].mouthRatio);
    }
    const delta=(a,b)=>a.reduce((sum,n,i)=>sum+Math.abs(n-b[i]),0)/a.length;
    face.lipMotion=Math.max(0,delta(face.mouth,match[0].mouth)-1.4*delta(face.forehead,match[0].forehead));
   }
   samples.push({faces:detected,motion,inset:classify(data,offset,width,height)});
   continue;
  }
  const found=strongestFace(detected,misses<4?location:undefined);
  if(found!==undefined){
   hits++;misses=0;
   location=location===undefined?found:location+Math.max(-.18,Math.min(.18,(found-location)*.65));
  }else if(++misses>3 && location!==undefined){
   location+=(.5-location)*.18;
  }
  points.push(location);
 }
 if(adaptive)return samples;
 if(hits<Math.max(1,count*.4))return null;
 const first=points.find(value=>value!==undefined);
 return {coverage:Math.round(hits/count*100),points:points.map(value=>value??first)};
}
module.exports={configure,available,track,analysisFrames};
