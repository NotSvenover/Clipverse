const media=require('./media');
async function measure(file,signal){
 const info=await media.probe(file,signal);
 const seconds=Math.min(info.duration,120);
 const {data}=await media.run(['-i',file,'-t',String(seconds),'-vf','fps=5,scale=64:36','-pix_fmt','rgb24','-an','-f','rawvideo','pipe:1'],undefined,6*1024**2,undefined,signal);
 const frame=64*36*3,count=Math.floor(data.length/frame);
 if(count<2)throw Error('Referentie te kort.');
 let sum=0,squares=0,chroma=0,delta=0,last=-2;
 const cuts=[];
 for(let f=0;f<count;f++){
  let change=0;
  for(let i=f*frame;i<(f+1)*frame;i+=3){
   const r=data[i],g=data[i+1],b=data[i+2],y=.2126*r+.7152*g+.0722*b;
   sum+=y;squares+=y*y;chroma+=Math.max(r,g,b)-Math.min(r,g,b);
   if(f)change+=Math.abs(r-data[i-frame])+Math.abs(g-data[i-frame+1])+Math.abs(b-data[i-frame+2]);
  }
  change/=frame;
  if(change>42&&f-last>=2){cuts.push(f/5);last=f;}
  delta+=change;
 }
 const pixels=count*frame/3,mean=sum/pixels;
 let rhythm=null;
 if(info.audio){
  const audio=await media.run(['-i',file,'-t',String(seconds),'-vn','-ac','1','-ar','8000','-f','s16le','pipe:1'],undefined,2*1024**2,undefined,signal);
  const {beats,bpm,drop}=require('./cinematic').measureMusic(audio.data);
  if(bpm)rhythm={bpm,drop,beatCount:beats.length,aligned:cuts.filter(t=>beats.some(b=>Math.abs(t-b)<=.12)).length};
 }
 const ratio=info.width*(info.sar||1)/info.height;
 const aspect=['9:16','16:9','4:5','1:1','4:3'].find(r=>{const [w,h]=r.split(':');return Math.abs(ratio*h/w-1)<.025})??null;
 return {rhythm,aspect,seconds,width:info.width,height:info.height,cuts,shotSeconds:seconds/(cuts.length+1),mean,
 contrast:Math.sqrt(Math.max(0,squares/pixels-mean**2)),chroma:chroma/pixels,change:delta/(count-1)};
}
module.exports={measure};
