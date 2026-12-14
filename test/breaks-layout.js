const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
process.env.CLIPVERSE_TEST_RUN='layout-'+require('node:crypto').randomUUID();
const media=require('../lib/media');
(async()=>{
 assert.match(fs.readFileSync('public/index.html','utf8'),/<details hidden id="advancedFeeds">[^]*?<form id="discoverSearch">/);
 const dir=media.scratchDirectory();
 fs.mkdirSync(dir,{recursive:true});
 const source=path.join(dir,'sample.mp4');
 await media.run(['-f','lavfi','-i','color=blue:s=640x360:r=10:d=2','-vf',"drawbox=x=0:y=0:w=160:h=112:t=fill:c=red,drawbox=x=240:y=0:w=160:h=360:t=fill:c=green,negate=enable='gte(t,1)'",source],undefined,undefined,undefined,undefined,true);
 for(const layout of ['camera','blur']){
  const clip={layout,id:layout,revision:1,camera:{x:0,y:0,w:.25,h:.31},start:0,end:2,captions:[],preset:'viral-streamer'};
  const {output}=await media.render(source,clip,dir);
  const {data}=await media.run(['-i',path.join(dir,output),'-vf','fps=1','-pix_fmt','rgb24','-f','rawvideo','pipe:1']);
  const rgb=(x,y,n=0)=>{const i=((n*1920+y)*1080+x)*3;return [...data.subarray(i,i+3)]};
  const red=p=>p[0]>180&&p[1]<40,green=p=>p[1]>90&&p[0]<40;
  if(layout==='camera'){
   assert(red(rgb(540,765)));assert(green(rgb(540,771)));assert(green(rgb(540,1900)));
  }else{
   assert(red(rgb(10,700)));assert(rgb(1070,960)[2]>180);
   for(const y of [100,1820])assert(Math.abs(rgb(540,y)[0]-rgb(540,y,1)[0])>80);
  }
 }
 console.log('Verborgen filters, camera 40%, centraal spel en bewegende blur OK');
})().catch(e=>{console.error(e);process.exitCode=1});
