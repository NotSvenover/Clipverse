// Small real libass render. The oracle uses the analytic curve and the
// rational frame index, independently of the canvas and ASS samplers.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const media=require('../lib/media');
const {captionsFor,contextTiming,contextPose}=require('../lib/short-captions');
const {subtitleClock}=require('../lib/finishing');

const width=416,height=130;
const plate={kind:'text',enabled:true,text:'$12,000',label:'CORE CHRISTMAS',tint:'FFFFFF',keepClear:true,x:.5,y:.22,size:.62};
const cards=[
 {...plate,id:'a',at:.10,duration:.90,motion:'smooth'},
 {...plate,id:'b',at:1,duration:.40,motion:'smooth'},
 {...plate,id:'c',at:1.4,duration:.80,motion:'fade'},
 {...plate,id:'d',at:2.2,duration:.10},
 {...plate,id:'e',at:2.3,duration:.9,motion:'smooth',headline:true,claughAccent:true,label:'',text:'My first violin'}
];
const headline=contextTiming(cards.at(-1));

function pixels(data,frame){
 let max=0,ink=0,moment=0;
 const start=frame*width*height;
 for(let i=0;i<width*height;i++){
  const value=data[start+i];
  if(value>max)max=value;
  if(value>8){ink+=value;moment+=value*Math.floor(i/width)}
 }
 return {opacity:max/255,y:moment/ink};
}
function expected(t){
 const row=cards.find(c=>Math.round(c.at*1000)<=t&&t<Math.round((c.at+c.duration)*1000));
 if(!row)return [0,0];
 if(!row.motion)return [1,0];
 const speed=row.id==='b'?2:1;
 const elapsed=(t-row.at*1000)*speed,remaining=row.duration*1000*speed-elapsed;
 const ease=x=>x>=1?1:6*x**5-15*x**4+10*x**3;
 const into=ease(elapsed/300),out=ease(remaining/240);
 return [into*out,row.motion==='fade'?0:(6*(1-into)-4*(1-out))/speed];
}

test('real ASS ramps, holds and adjacent cut endpoints match the intended motion on every frame',async t=>{
 const parent=path.join(__dirname,'..','test-output');
 await fs.mkdir(parent,{recursive:true});
 const dir=await fs.mkdtemp(path.join(parent,'context-layer-motion-'));
 const file=path.join(dir,'cards.ass');
 t.after(async()=>{await fs.rm(file,{force:true});await fs.rmdir(dir)});
 const {ass,warnings}=captionsFor({start:75.19,end:78.39,captions:[],hideCaptions:true,hookEnabled:false,layers:cards});
 assert.deepEqual(warnings,[]);
 await fs.writeFile(file,ass);
 for(const [fps,den,outputFps] of [[60000,1001,0],[25,1,50]]){
  const instruction="ass=cards.ass:fontsdir='../../public/fonts'";
  const vf=subtitleClock(instruction,instruction,{outputFps})+',crop='+width+':'+height+':62:146,format=gray';
  const {data}=await media.run(['-v','error','-threads','1','-filter_threads','1','-f','lavfi','-i',
   'color=black:s=540x960:r='+fps+'/'+den+':d=3.2','-vf',vf,'-fps_mode','passthrough',
   '-threads','1','-pix_fmt','gray','-f','rawvideo','pipe:1'],undefined,undefined,dir,undefined,true);
  const hz=outputFps||fps,count=data.length/(width*height);
  assert.equal(count,Math.ceil(3.2*hz/den));
  const baseline=pixels(data,Math.floor(.5*hz/den)).y;
  const headlineY=pixels(data,Math.floor(2.8*hz/den)).y;
  let maxAlpha=0,maxY=0;
  for(let i=0;i<count;i++){
   const ms=Math.floor(i*den*1000/hz),pose=contextPose(headline,ms/1000);
   // Compare the actual moving headline to the editor clock, including
   // frames falling between the two adjacent ASS keys.
   const [opacity,dy]=pose?[pose.opacity,pose.dy/2]:expected(ms);
   const p=pixels(data,i);
   maxAlpha=Math.max(maxAlpha,Math.abs(p.opacity-opacity));
   if(opacity===0)assert.equal(p.opacity,0,'unexpected ink at '+ms+' ms');
   if(opacity>.18)maxY=Math.max(maxY,Math.abs(p.y-(pose?headlineY:baseline)-dy));
  }
  t.diagnostic(count+' frames at '+hz+'/'+den+' fps, max opacity error '+maxAlpha.toFixed(4)+', max centre error '+maxY.toFixed(3)+' px');
  assert.ok(maxAlpha<.025);
  assert.ok(maxY<.75);
 }
});
