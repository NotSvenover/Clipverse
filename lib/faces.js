const fs=require('node:fs');
const path=require('node:path');
const media=require('./media');
const {classify,callPanels}=require('./inset-video');
const model=path.join(__dirname,'..','data','models','face_detection_yunet_2026may.onnx');
const available=()=>fs.existsSync(model);
let session, sessionThreads, measurement, rawFaces;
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
async function pairedFrames(file,info,start,length,signal,{live=false,rate=1,scene=0,report,archive=false}={}){
 // Both outputs share one input decoder. Each sample grid, pixel format and
 // scaling operation is the same as when rendered in two independent passes.
 const aux=path.join(media.scratchDirectory(),require('node:crypto').randomUUID()+'.raw');
 const {width,height}=geometry(info,false);
 const time=String(length);
 const filter=scene?'fps='+scene+',scale=320:180':'fps=1,scale=64:36';
 try{
  const args=['-ss',String(start),...(live?['-skip_frame','noref','-skip_loop_filter','all']:[]),'-i',file,
   '-t',time,'-vf',filter,'-pix_fmt',scene?'rgb24':'gray','-an','-f','rawvideo',aux,
   '-t',time,'-vf','fps='+rate+':start_time=0,scale='+width+':'+height,'-pix_fmt','bgr24','-an','-f','rawvideo','pipe:1'];
  const onBytes=require('./read-progress').framesToClock(report,width*height*3,rate);
  const {data}=!live&&!scene&&rate===1?
   await media.runAnalysis(args,{file,info,start,length,width,height,aux,signal,onBytes,archive}):
   await media.run(args,undefined,undefined,undefined,signal,false,onBytes);
  signal?.throwIfAborted();
  const frames=await fs.promises.readFile(aux);
  const bytes=scene?320*180*3:64*36;
  if(!frames.length||!data.length||data.length%(width*height*3)||frames.length%bytes)throw Error('Onvolledige beeldanalyse.');
  return {frames,data,width,height,fps:rate};
 }finally{await fs.promises.rm(aux,{force:true})}
}
function analysisFrames(file,info,start,length,signal,live=false,report,archive=false){
 return pairedFrames(file,info,start,length,signal,{live,report,archive});
}
function sceneFrames(file,info,start,length,signal,dialogue){
 const {width,height}=geometry(info,false);
 // Avoid holding two large raw frame arrays at once on lengthy or square footage.
 const scene=dialogue?2:1;
 const bytes=Math.ceil(length*5)*width*height*3+Math.ceil(length*scene)*320*180*3;
 if(length<1||bytes>192*1024**2||require('node:os').freemem()<1.5*1024**3+bytes*2)return null;
 return pairedFrames(file,info,start,length,signal,{rate:5,scene});
}
async function track(file,info,start,end,signal,adaptive=false,fps=adaptive?4:1,detail=false,prepared,inspect){
 if(!available())return null;
 const ort=require('onnxruntime-node');
 const limit=threads();
 if(!session||sessionThreads!==limit){
  await session?.release();
  session=undefined;
  session=await ort.InferenceSession.create(model,{executionProviders:['cpu'],intraOpNumThreads:limit});
  sessionThreads=limit;
  measurement=require('./window-cache').framingEvidence();
  rawFaces=require('./window-cache').faceEvidence();
 }
 const runner=session;
 const reuseBoxes=adaptive&&fps===1&&rawFaces;
 const {width,height}=geometry(info,detail&&end-start<=125);
 if(prepared&&(prepared.width!==width||prepared.height!==height||fps!==(prepared.fps??1)||detail))throw Error('Verkeerd beeldformaat voor gezichtsdetectie.');
 // Presampled frames and inset repair use pixels that a cached grid cannot supply.
 const reuse=adaptive&&!prepared&&!inspect&&fps===4?
  await measurement(file,{start,end,width,height,fps},signal):undefined;
 if(reuse?.samples)return reuse.samples;
 const pixels=width*height, frameSize=pixels*3;
 // Keep the frame grid anchored at the clip start. Long automatic clips
 // can exceed the decoder's 256 MiB stdout budget even at four fps.
 const perBlock=Math.max(1,Math.floor(96*1024**2/frameSize));
 const split=!prepared&&!inspect&&Math.ceil((end-start)*fps)*frameSize>192*1024**2;
 const points=[], samples=[];
 const input=new Float32Array(frameSize);
 const infer=async frame=>{
  for(let i=0,j=0;i<pixels;i++,j+=3){
   input[i]=frame[j];
   input[pixels+i]=frame[j+1];
   input[2*pixels+i]=frame[j+2];
  }
  return detections(await runner.run({input:new ort.Tensor('float32',input,[1,3,height,width])}),width,height);
 };
 let location,hits=0,misses=0,count=0,previousFrame;
 for(let block=0;;block++){
 const from=split?start+block*perBlock/fps:start;
 const until=split?Math.min(end,start+(block+1)*perBlock/fps):end;
 signal?.throwIfAborted();
 const {data}=prepared??await media.run(['-ss',String(from),'-i',file,'-t',String(until-from),'-vf',
  `fps=${fps}:start_time=0,scale=${width}:${height}`,'-pix_fmt','bgr24','-an','-f','rawvideo','pipe:1'],undefined,undefined,undefined,signal);
 const frames=Math.floor(data.length/frameSize);
 if(split&&(data.length%frameSize||until<end&&frames!==perBlock))throw Error('Onvolledige beeldanalyse.');
 count+=frames;
 for(let frame=0;frame<frames;frame++){
  signal?.throwIfAborted();
  const offset=frame*frameSize;
  const bgr=data.subarray(offset,offset+frameSize);
  const detected=reuseBoxes?await reuseBoxes(bgr,width,height,()=>infer(bgr),signal):await infer(bgr);
  if(adaptive){
   // Track motion outside the proposed crop, including gameplay and other subjects.
   const motion=Array(16).fill(0);
   if(frame||previousFrame){
    const prior=frame?data:previousFrame;
    const priorOffset=frame?offset-frameSize:0;
    for(let y=0;y<height;y+=4)for(let x=0;x<width;x+=4){
     const pixel=(y*width+x)*3,idx=offset+pixel,last=priorOffset+pixel;
     const delta=Math.abs(data[idx]-prior[last])+Math.abs(data[idx+1]-prior[last+1])+Math.abs(data[idx+2]-prior[last+2]);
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
   const sample={faces:detected,motion,inset:classify(data,offset,width,height)};
   // The 1 Hz moment selector uses inset.w to exclude scenes. Phone-call
   // evidence is only for the existing 4 Hz framing grid, including cache hits.
   if(fps===4){
    const panels=callPanels(data,offset,width,height);
    if(panels)sample.callPanels=panels;
   }
   samples.push(sample);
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
 if(!split||until>=end){
  if(adaptive){
   signal?.throwIfAborted();
   if(reuse&&data.length===count*frameSize)await reuse.save(samples);
   inspect?.(samples,data,width,height);
   return samples;
  }
  break;
 }
 // Copy one frame. A subarray would retain the entire previous block.
 if(adaptive)previousFrame=Buffer.from(data.subarray(-frameSize));
 }
 if(hits<Math.max(1,count*.4))return null;
 const first=points.find(value=>value!==undefined);
 return {coverage:Math.round(hits/count*100),points:points.map(value=>value??first)};
}
async function portraitSamples(file,info,start,end,signal){
 if(!available())return null;
 const {width,height}=geometry(info,false);
 const {data}=await media.runPortrait({file,info,start,end,signal,kind:'faces',width,height});
 signal?.throwIfAborted();
 if(!data.length||data.length%(width*height*3))return null;
 return track(file,info,start,end,signal,true,4,false,{data,width,height,fps:4});
}
module.exports={configure,available,track,analysisFrames,sceneFrames,portraitSamples,model};
