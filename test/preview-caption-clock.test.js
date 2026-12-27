'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const cut=require('../public/cut-order');
const editor=fs.readFileSync(require.resolve('../public/editor.js'),'utf8');
function slice(start,end){
 const a=editor.indexOf(start),b=editor.indexOf(end,a+1);
 assert.ok(a>=0&&b>a);
 return editor.slice(a,b);
}
const clock=slice('function elapsedAt(','let titleDrag=');
const frame=new Function('cvCut',clock+'\nreturn captionFrameTime;')(cut);
test('The previous word stays visible until the next encoded frame, including at a cut',()=>{
 const at=t=>frame(t,25)<1.9?'with':'me';
 assert.equal(at(1.899),'with');
 assert.equal(at(1.9),'with');
 assert.equal(at(1.919999),'with');
 assert.equal(at(1.92),'me');
 const parts=[{start:22,end:23},{start:10,end:15}];
 const fromSource=t=>at(cut.position(parts,t).elapsed/2);
 assert.equal(fromSource(12.8),'with');
 assert.equal(fromSource(12.84),'me');
 const paint=slice('function drawFrame(','function titlePoint(');
 assert.match(paint,/const captionTime=captionFrameTime\(elapsed,doc.outputFps\)/);
 assert.match(paint,/captionTime<cue.from\|\|captionTime>=cue.to/);
 assert.match(paint,/captionTime-cue.from/);
});
test('Constant frame rate preview holds the same cue between boundaries at all export rates',()=>{
 for(const rate of [24,25,30,50,60]){
  for(const n of [0,1,29,47,83,247,6501,42913]){
   const at=n/rate;
   assert.equal(frame(at,rate),at);
   assert.equal(frame(at+.9999/rate,rate),at);
   if(n>0)assert.equal(frame(at-.0001/rate,rate),(n-1)/rate);
  }
 }
 for(const rate of [0,undefined,null])assert.equal(frame(1.919,rate),1.919);
});
test('Pointer hit testing uses the visible output frame after reorder and speed changes',()=>{
 const handler=slice('function titlePoint(', "for(const name of ['pointermove','pointerup','pointercancel','lostpointercapture']");
 const build=new Function('cvCut','doc','video','canvas','captionPreview','window',clock+
  "\nlet titleDrag=null,mode='edit';const activeDraft=()=>doc;\n"+handler);
 const hit=(time,fps,emoji=false)=>{
  let clicks=0,down;
  const canvas={addEventListener(name,fn){assert.equal(name,'pointerdown');down=fn;},
   getBoundingClientRect(){return {width:1080,height:1920,left:0,top:0};},setPointerCapture(){clicks++;}};
  const doc={segments:[{start:22,end:23},{start:10,end:15}],speed:2,outputFps:fps,hookEnabled:true,titleStyle:'vault'};
  const box=emoji?{style:'TitleEmoji',x:510,y:340,size:60}:{titleBox:{left:510,right:570,top:310,bottom:370}};
  build(cut,doc,{currentTime:time,pause(){}},canvas,{events:[{from:0,to:1.9,...box}]},{});
  down({button:0,pointerId:0,clientX:540,clientY:340,preventDefault(){},stopImmediatePropagation(){}});
  return clicks;
 };
 for(const emoji of [false,true]){
  assert.equal(hit(12.81,25,emoji),1);
  assert.equal(hit(12.84,25,emoji),0);
  assert.equal(hit(12.81,0,emoji),0);
  assert.equal(hit(16,25,emoji),0);
 }
});
