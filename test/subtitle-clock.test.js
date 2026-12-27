const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const media=require('../lib/media');
const {captionsFor}=require('../lib/short-captions');
const {subtitleClock}=require('../lib/finishing');

test('only the final caption operation gets the clock correction, including font directories',()=>{
 const instruction="ass=captions-12-3.ass:fontsdir='D\\:/A, B/fonts'";
 const graph='[0:v]setsar=1,'+instruction+'[sub];[sub][1:v]overlay[out]';
 const result=subtitleClock(graph,instruction,{outputFps:50});
 assert.equal(result,'[0:v]setsar=1,fps=50:eof_action=pass,settb=AVTB,setpts=PTS+1,'+instruction+',setpts=PTS-1[sub];[sub][1:v]overlay[out]');
 assert.doesNotMatch(subtitleClock(graph,instruction,{outputFps:'bad'}),/fps=/);
 assert.throws(()=>subtitleClock(graph,'ass=missing.ass',{}),/ondertitelspoor/);
});

// Draw a different shade every centisecond instead of using letters or OCR.
// This exercises all exact boundaries, including 32.30 and 32.62 at 50 fps.
// The oracle uses the frame index and rational frame rate, never FFmpeg's
// floating point presentation time or the application's event selection.
function markers(seconds){
 const ts=i=>'0:00:'+String(Math.floor(i/100)).padStart(2,'0')+'.'+String(i%100).padStart(2,'0');
 let s=captionsFor({start:0,end:seconds,captions:[]}).ass.trimEnd()+'\n';
 for(let i=0;i<seconds*100;i++){
  const fill=i%2?'303030':'FFFFFF';
  s+='Dialogue: 0,'+ts(i)+','+ts(i+1)+',Caption,,0,0,0,,{\\an7\\pos(0,0)\\1c&H'+fill+
   '&\\fscx100\\bord0\\shad0\\p1}m 0 0 l 1080 0 1080 1920 0 1920 0 0\n';
 }
 return s;
}
async function isolated(t){
 const dir=path.join(__dirname,'..','test-output','caption-clock-'+randomUUID());
 const prev=process.env.CLIPVERSE_TEST_RUN;
 process.env.CLIPVERSE_TEST_RUN=path.basename(dir);
 t.after(async()=>{
  if(prev===undefined)delete process.env.CLIPVERSE_TEST_RUN;
  else process.env.CLIPVERSE_TEST_RUN=prev;
  await fs.rm(dir,{recursive:true,force:true});
 });
 await fs.mkdir(dir,{recursive:true});
 return dir;
}

test('explicit export rates keep the last picture after the blurred background split',async t=>{
 const dir=await isolated(t),ass='ass=clock.ass';
 await fs.writeFile(path.join(dir,'clock.ass'),markers(1));
 const graph='[0:v]split[bg][fg];[bg]scale=64:96[back];[fg]scale=64:36[front];'+
  '[back][front]overlay=0:30,setsar=1,'+ass+',format=gray,crop=2:2:28:28[out]';
 for(const [fps,outputFps] of [[24,24],[25,50],[30,60],[60,30]]){
  const filter=subtitleClock(graph,ass,{layout:'blur',outputFps});
  const {data}=await media.run(['-threads','1','-filter_complex_threads','1','-f','lavfi',
   '-i','color=black:s=64x36:r='+fps+':d=1','-filter_complex',filter,'-map','[out]',
   '-fps_mode','passthrough','-threads','1','-pix_fmt','gray','-f','rawvideo','pipe:1'],undefined,undefined,dir,undefined,true);
  assert.equal(data.length,4*outputFps,fps+' to '+outputFps);
  for(let i=0;i<outputFps;i++)assert.equal(data[i*4]>156,Math.floor(i*100/outputFps)%2===0,'frame '+i);
 }
});

test('no active colour slips a frame on integer, fractional or converted frame rates',async t=>{
 const dir=await isolated(t),seconds=33,ass='ass=clock.ass';
 await fs.writeFile(path.join(dir,'clock.ass'),markers(seconds));
 for(const [a,b,outputFps=0] of [[24,1],[25,1],[30,1],[50,1],[60,1],[24000,1001],[30000,1001],[60000,1001],[24,1,50],[60,1,25]]){
  const vf=subtitleClock(ass,ass,{outputFps})+',format=gray,crop=2:2:28:28';
  const {data}=await media.run(['-threads','1','-filter_threads','1','-f','lavfi','-i','color=black:s=64x64:r='+a+'/'+b+':d='+seconds,
   '-vf',vf,'-fps_mode','passthrough','-threads','1','-pix_fmt','gray','-f','rawvideo','pipe:1'],undefined,undefined,dir,undefined,true);
  const n=outputFps||a,d=outputFps?1:b;
  assert.equal(data.length,Math.ceil(seconds*n/d)*4);
  for(let i=0;i<data.length/4;i++){
   const tick=Math.floor(i*d*100/n);
   assert.equal(data[4*i]>156,tick%2===0,'frame '+i+' at '+a+'/'+b+' → '+(outputFps||'source')+', tick '+tick);
  }
 }
});

test('encoded 25 to 50 fps export shows each colour at its own onset and keeps a silent gap white',async t=>{
 const dir=await isolated(t);
 const source=path.join(dir,'source.mp4');
 const run=args=>media.run(args,undefined,undefined,dir,undefined,true);
 await run(['-f','lavfi','-i','color=black:s=270x480:r=25:d=0.48','-f','lavfi','-i',
  'anullsrc=r=48000:cl=stereo:d=0.48','-threads','1','-c:v','libx264','-c:a','aac',source]);
 const words=[{text:'Wait',start:.06,end:.18},{text:'now',start:.22,end:.38}];
 const clip={...require('../lib/short-captions').claughCaptions,id:'precise',revision:1,layout:'fit',outputRatio:'9:16',
  outputFps:50,outputSize:720,titleStyle:'vault',hookEnabled:false,normalizeAudio:false,start:0,end:.48,
  captions:[{start:0,end:.44,text:'Wait now',words}]};
 const {output}=await media.render(source,clip,dir);
 const {data}=await run(['-threads','1','-i',path.join(dir,output),'-an','-vf','scale=180:320,format=rgb24',
  '-fps_mode','passthrough','-threads','1','-f','rawvideo','pipe:1']);
 const pixels=180*320*3;
 assert.equal(data.length,pixels*24);
 for(let i=0;i<24;i++){
  let yellow=0,white=0;
  for(let n=i*pixels;n<(i+1)*pixels;n+=3){
   if(data[n]>140&&data[n+1]>140){
    if(data[n+2]<78)yellow++;
    if(data[n+2]>140)white++;
   }
  }
  assert.equal(yellow>6,(i>=3&&i<9)||(i>=11&&i<19),'frame '+i+', yellow='+yellow);
  if(i>=9&&i<11)assert.ok(white>10);
 }
});
