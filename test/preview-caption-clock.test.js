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
const clock=slice('function elapsedAt(','let textDrag=');
const frame=new Function('cvCut',clock+'\nreturn captionFrameTime;')(cut);
test('one preview loop survives rapid restarts, checks every cut and paints only on output frames',()=>{
 const pending=new Map(),events={},rendered={addEventListener(){}};
 const video={currentTime:7,paused:false,readyState:4,addEventListener(name,fn){events[name]=fn;}};
 const doc={segments:[{start:7,end:10}],speed:1,outputFps:30};
 let next=0,painted=0,updates=0,checks=0;
 const run=()=>{const entries=[...pending.values()];pending.clear();for(const fn of entries)fn();};
 const init=new Function('cvCut','doc','video','rendered','document','requestAnimationFrame','cancelAnimationFrame',
  'enforceSequence','drawFrame','updatePosition',clock+
  "\nlet mode='edit',listening;const player=()=>video,activeDraft=()=>doc;\n"+
  slice('let playbackTick,','async function togglePlayback')+'\nreturn value=>mode=value;');
 const setMode=init(cut,doc,video,rendered,{},fn=>{pending.set(++next,fn);return next;},key=>pending.delete(key),
  ()=>checks++,()=>painted++,()=>updates++);
 for(let i=0;i<20;i++){events.play();video.paused=true;events.pause();video.paused=false;}
 events.play();
 assert.equal(pending.size,1);
 const initial=painted,ticks=checks;
 for(let i=1;i<144;i++){video.currentTime=7+i/144;events.timeupdate();run();}
 assert.equal(1+painted-initial,30);
 assert.equal(checks-ticks,143);
 assert.equal(pending.size,1);
 video.seeking=true;video.currentTime=9;run();assert.equal(1+painted-initial,30);
 video.seeking=false;events.seeked();assert.equal(1+painted-initial,31);
 setMode('source');
 const before=updates;
 for(let i=1;i<5;i++){video.currentTime=10+i;run();}
 assert.equal(updates-before,4);
 video.paused=true;events.pause();assert.equal(pending.size,0);
});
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
 const build=new Function('cvCut','doc','video','canvas','captionPreview','window','$','captionHits',clock+
  "\nlet textDrag=null,mode='edit';const activeDraft=()=>doc;\n"+handler);
 const hit=(time,fps,emoji=false,locks={},captionHits=[])=>{
  let clicks=0,down;
  const canvas={addEventListener(name,fn){assert.equal(name,'pointerdown');down=fn;},
   getBoundingClientRect(){return {width:1080,height:1920,left:0,top:0};},setPointerCapture(){clicks++;}};
  const doc={locks,segments:[{start:22,end:23},{start:10,end:15}],speed:2,outputFps:fps,hookEnabled:true,titleStyle:'vault'};
  const box=emoji?{style:'TitleEmoji',x:510,y:340,size:60}:{titleBox:{left:510,right:570,top:310,bottom:370}};
  build(cut,doc,{currentTime:time,pause(){}},canvas,{events:[{from:0,to:1.9,...box}]},{},()=>({}),captionHits);
  down({button:0,pointerId:0,clientX:540,clientY:340,preventDefault(){},stopImmediatePropagation(){}});
  return clicks;
 };
 for(const emoji of [false,true]){
  assert.equal(hit(12.81,25,emoji),1);
  assert.equal(hit(12.81,25,emoji,{title:true}),0);
  assert.equal(hit(12.84,25,emoji),0);
  assert.equal(hit(12.81,0,emoji),0);
  assert.equal(hit(16,25,emoji),0);
 }
 const captions=[{left:510,right:570,top:310,bottom:370}];
 assert.equal(hit(12.84,25,false,{title:true},captions),1);
 assert.equal(hit(12.84,25,false,{captions:true},captions),0);
});
