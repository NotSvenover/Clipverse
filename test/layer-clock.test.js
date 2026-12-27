'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const media=require('../lib/media');
const {compose}=require('../lib/layers');
const {alignSource}=require('../lib/montage-clock');
const {subtitleClock}=require('../lib/finishing');
const {gain}=require('../public/layers');

const main={width:32,height:18,duration:90,audio:false};
const source=()=>({file:__filename,media:main});
function graphFor(rows,fps,total,cut){
 const clip={sourceId:'src',start:cut,end:cut+total,outputFps:fps,outputRatio:'original',layers:rows};
 const extra=[],args=compose(clip,main,['-vf','null,ass=unused'],extra,{},source,[])('anull');
 args[1]=args[1].replace('[0:v]','[0:V:0]');
 alignSource(args,clip);
 const graph=subtitleClock(args[1],'ass=unused',clip).replace('ass=unused','null');
 return {extra,graph};
}
function overlay(at,duration,rate){
 return {id:'one',kind:'replay',at,duration,rate,size:1,x:0,y:0,seek:.1,mute:true};
}
test('convert the main clock before the first active video gate only',()=>{
 const a=overlay(.06667,.4,1),b={...a,id:'two',at:1.9};
 const {graph}=graphFor([a,b],50,3,0);
 assert.equal(graph.split('fps=fps=50').length,2);
 assert.ok(graph.indexOf('fps=fps=50')<graph.indexOf('[layerBase1]'));
 assert.doesNotMatch(graph.slice(graph.indexOf('[layerBase1]')),/fps=/);
 assert.doesNotMatch(graphFor([a],0,3,0).graph,/fps=/);
 assert.match(graphFor([{...a,enabled:false}],50,3,0).graph,/fps=50:eof_action=pass/);
});

test('half-open replay edges survive normal speed, different source rates and the last framesync tick',async t=>{
 const key='layer-ticks-'+randomUUID(),dir=path.resolve('test-output',key);
 const old=process.env.CLIPVERSE_TEST_RUN;
 process.env.CLIPVERSE_TEST_RUN=key;
 t.after(async()=>{
  if(old===undefined)delete process.env.CLIPVERSE_TEST_RUN;
  else process.env.CLIPVERSE_TEST_RUN=old;
  await fs.rm(dir,{recursive:true,force:true});
 });
 await fs.mkdir(dir,{recursive:true});
 // Independent oracle: white source on black. Count the title-free frames
 // and inspect every luma tick, including frame 811 of the 28.533 s cut.
 for(const [input,fps,at,duration,speed,frames,cut] of [
  [30,30,25.46666,1.6,1,856,6],[24,30,.06667,.4,1,60,0],
  [30,60,.18333,.13334,.5,120,0],[60,25,.115,.21235,2,50,0],
  [25,50,.33333,.21667,1.25,100,6],[50,24,.08333,.25,.75,48,0]
 ]){
  const row=overlay(at,duration,speed),total=frames/fps;
  const {graph,extra}=graphFor([row],fps,total,cut);
  const {data}=await media.run(['-filter_complex_threads','1','-threads','1','-f','lavfi','-i','color=black:s=32x18:r='+input+':d='+total,
   '-threads','1','-t',extra[3],'-f','lavfi','-i','color=white:s=32x18:r=30:d=3',
   '-filter_complex',graph.replace('[1:v:0]','[1:v:0]settb=1/15360,'),'-map','[out]','-threads','1',
   '-t',String(total),'-fps_mode','passthrough','-pix_fmt','yuv420p','-f','rawvideo','pipe:1'],undefined,undefined,dir,undefined,true);
  const bytes=32*18*1.5;
  assert.equal(data.length,frames*bytes,input+' to '+fps+' fps');
  for(let n=0;n<frames;n++){
   const tick=Math.round(n*1e5/fps),inside=tick>=Math.round(at*1e5)&&tick<Math.round((at+duration)*1e5);
   assert.equal(gain(row,n/fps)>0,inside);
   assert.equal(data[n*bytes]>128,inside,input+' to '+fps+' fps on frame '+n);
  }
 }
});
