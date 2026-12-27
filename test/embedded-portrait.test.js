'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {detect}=require('../lib/embedded-portrait');

const width=192,height=108,pixels=width*height;
const inset={x:.34,w:.32,top:0,bottom:1};
function phone(frame,n,{left=65,right=left,bar=5,rule=false}={}){
 frame.fill(bar);
 for(let y=0;y<height;y++){
  const i=y*width;
  for(let x=left;x<width-right;x++)frame[i+x]=48+((x+3*y+n*3)%50);
  if(rule)frame[i+left]=frame[i+width-1-right]=180;
 }
}
function example(draw=phone,{fps=30,length=3}={}){
 const info={width:1920,height:1080,fps};
 const start=27.317,clip={start,end:start+length};
 const calls=[];
 const samples=Array.from({length:Math.round(length*4)},()=>({faces:[],inset:{...inset}}));
 async function run(args,onLine,max,cwd,signal){
  calls.push({args,max,signal});
  const first=Math.round((+args[1]-start)*fps);
  const count=Number(args[args.indexOf('-frames:v')+1]);
  const data=Buffer.alloc(pixels*count);
  for(let i=0;i<count;i++)draw(data.subarray(i*pixels,(i+1)*pixels),first+i);
  return {data};
 }
 return {file:'movie.mp4',info,clip,samples,run,calls};
}

test('uses exact source frames for a centred phone shot and keeps the neighbouring wide shots',async()=>{
 for(const fps of [25,30,30000/1001,60]){
  const stop=Math.round(fps*2.5);
  const ctx=example((f,n)=>n<21||n>=stop?f.fill(105):phone(f,n),{fps});
  const before=structuredClone([ctx.clip,ctx.samples]);
  const start=ctx.clip.start;
  assert.deepEqual(await detect(ctx),[{start:start+21/fps,end:start+stop/fps,x:63/width,w:1-126/width}]);
  assert.deepEqual([ctx.clip,ctx.samples],before);
 }
});

test('a dark blurred surround needs both rules and excludes mixed transition frames',async()=>{
 const ctx=example((f,n)=>{
  if(n<17)return f.fill(125);
  phone(f,n,{left:62-Math.floor((n-17)/20),bar:22,rule:true});
  if(n<19)for(let y=0;y<height;y+=2)f[y*width+2]=60;
 });
 assert.deepEqual(await detect(ctx),[{start:ctx.clip.start+19/30,end:ctx.clip.end,x:57/width,w:1-114/width}]);
 for(const options of [{bar:25},{bar:90,rule:true},{left:60,right:68,rule:true},{left:42}]){
  assert.deepEqual(await detect(example((f,n)=>phone(f,n,options))),[]);
 }
});

test('a moving highlight touching one boundary of a phone shot does not interrupt the plain dark gutters',async()=>{
 for(const [w,h] of [[1440,1080],[1920,1080],[2350,1000]]){
  const edge=Math.round((1-9/16*h/w)*width/2);
  const ctx=example((f,n)=>{
   phone(f,n,{left:edge});
   if(n===44)for(let y=0;y<height;y++)f[y*width+edge]=210;
  });
  ctx.info={...ctx.info,width:w,height:h};
  ctx.samples.forEach(s=>s.inset={x:edge/width,w:1-2*edge/width});
  const x=(edge-2)/width;
  assert.deepEqual(await detect(ctx),[{...ctx.clip,x,w:1-2*x}]);
 }
});

test('a brief corner logo, caption, edge text, auxiliary camera or black-frame dropout cannot cause a jump',async()=>{
 for(const pixel of [0,width-1,pixels-1,pixels-width,59,pixels-61]){
  const ctx=example((f,n)=>{phone(f,n);if(n===45)f[pixel]=200;});
  assert.deepEqual(await detect(ctx),[]);
 }
 const dropout=example((f,n)=>n===45?f.fill(0):phone(f,n));
 assert.deepEqual(await detect(dropout),[]);
 const camera=example((f,n)=>{
  phone(f,n,{rule:true});
  for(let y=70;y<height;y++)f.fill(45,y*width,y*width+38);
 });
 assert.deepEqual(await detect(camera),[]);
});

test('keeps faint lettering and sustained introductory overlays in a dim gutter visible',async()=>{
 for(const duration of [10,90]){
  const ctx=example((f,n)=>{
   phone(f,n);
   if(n<duration)for(let y=10;y<18;y++)f.fill(17,y*width+5,y*width+9);
  });
  assert.deepEqual(await detect(ctx),[]);
 }
});

test('rejects static cards, black screens, flashes, off-centre images and a moving dark scene',async()=>{
 for(const draw of [
  f=>phone(f,0),f=>f.fill(0),(f,n)=>n<20?phone(f,n):f.fill(65),
  (f,n)=>phone(f,n,{left:44,right:76}),
  (f,n)=>{phone(f,n);for(let i=0;i<pixels;i+=13)f[i]=(i+n)%31;},
  (f,n)=>{f.fill(0);for(let y=47;y<57;y++)f.fill(80+n,y*width+65,y*width+127);}
 ])assert.deepEqual(await detect(example(draw)),[]);
});

test('keeps an outside face, uncertain face box, platform footer or potential text/face overlap wide',async()=>{
 const ctx=example(),sample=ctx.samples[6];
 sample.faces=[{x:.35,w:.15}];
 assert.deepEqual(await detect(ctx),[]);
 sample.faces=[{x:.52,w:.1}];
 assert.equal((await detect(ctx)).length,1);
 ctx.clip.captions=[{start:ctx.clip.start,end:ctx.clip.end}];
 assert.deepEqual(await detect(ctx),[]);
 ctx.clip.hideCaptions=true;
 ctx.clip.hook='A title';
 assert.deepEqual(await detect(ctx),[]);
 ctx.clip.hookEnabled=false;
 assert.equal((await detect(ctx)).length,1);
 sample.faces=[{x:.5}];
 assert.deepEqual(await detect(ctx),[]);
 sample.faces=[];
 sample.inset.footer=.9;
 assert.deepEqual(await detect(ctx),[]);
});

test('requires complete face evidence inside a proposed shot, allowing missing samples outside it',async()=>{
 const ctx=example((f,n)=>n<160||n>=238?f.fill(120):phone(f,n),{length:10});
 ctx.samples.forEach((s,i)=>{
  if(i<17||i>33)delete ctx.samples[i];
  else if(![22,27].includes(i))s.inset=null;
 });
 const controller=new AbortController();
 ctx.signal=controller.signal;
 const found=await detect(ctx);
 assert.deepEqual(found,[{start:ctx.clip.start+160/30,end:ctx.clip.start+238/30,x:63/width,w:1-126/width}]);
 const [{args,max,signal}]=ctx.calls;
 assert.deepEqual(args.slice(0,5),['-ss',String(ctx.clip.start+3.5),'-noaccurate_seek','-i',ctx.file]);
 assert.match(args[args.indexOf('-vf')+1],/fps=fps=source_fps:start_time=0:round=up/);
 assert.ok(args.includes('-an')&&args.includes('gray'));
 assert.equal(max,165*pixels);
 assert.equal(signal,ctx.signal);
 const incomplete=ctx.samples.slice();
 delete incomplete[24];
 assert.deepEqual(await detect({...ctx,samples:incomplete}),[]);
 // A crop cannot begin or end at the edge of a partial analysis.
 ctx.run=example(phone,{length:10}).run;
 assert.deepEqual(await detect(ctx),[]);
});

test('avoids the decode for missing hints, broken clocks, unsupported layouts and oversized clips',async()=>{
 const ctx=example();
 for(const patch of [
  {samples:[]},{samples:ctx.samples.map((s,i)=>i===1?s:{...s,inset:null})},
  {info:{...ctx.info,fps:0}},{info:{...ctx.info,sar:.4}},
  {info:null},{clip:{...ctx.clip,start:'12'}},{clip:{...ctx.clip,end:Infinity}},
  {clip:{...ctx.clip,outputFps:60}},{clip:{...ctx.clip,segments:[{}]}},
  {clip:{...ctx.clip,outputRatio:'1:1'}},{clip:{start:0,end:90},samples:null}
 ])assert.deepEqual(await detect({...ctx,...patch}),[]);
 assert.equal(ctx.calls.length,0);
});

test('respects non-square samples and includes the final partial frame when checking the tail',async()=>{
 const ctx=example((f,n)=>n===90?f.fill(100):phone(f,n),{length:3.01});
 ctx.info={...ctx.info,width:1440,sar:4/3};
 const found=await detect(ctx);
 assert.deepEqual(found,[{start:ctx.clip.start,end:ctx.clip.start+3,x:63/width,w:1-126/width}]);
});

test('temporal evidence supports two complete shots and an independent decode without face hints',async()=>{
 const ctx=example((f,n)=>n>=60&&n<90?f.fill(155):phone(f,n),{length:5});
 const clips=await detect({...ctx,samples:undefined});
 assert.deepEqual(clips.map(s=>[s.start,s.end]),[[ctx.clip.start,ctx.clip.start+2],[ctx.clip.start+3,ctx.clip.end]]);
});

test('fails closed on truncated reads and preserves cancellation and storage errors',async()=>{
 const ctx=example();
 assert.deepEqual(await detect({...ctx,run:async()=>({data:Buffer.alloc(89*pixels)})}),[]);
 assert.deepEqual(await detect({...ctx,run:async()=>{throw Error('decode');}}),[]);
 const storage=Object.assign(Error('space'),{code:'CLIPVERSE_STORAGE'});
 await assert.rejects(detect({...ctx,run:async()=>{throw storage;}}),storage);
 const controller=new AbortController();
 await assert.rejects(detect({...ctx,signal:controller.signal,run:async()=>{controller.abort();return {};}}),{name:'AbortError'});
 await assert.rejects(detect({...ctx,signal:controller.signal}),{name:'AbortError'});
 assert.equal(ctx.calls.length,0);
});

test('yields during long frame scans and honours cancellation after decoding',async()=>{
 const ctx=example(phone,{length:6});
 const controller=new AbortController();
 setImmediate(()=>controller.abort());
 await assert.rejects(detect({...ctx,signal:controller.signal}),{name:'AbortError'});
 assert.equal(ctx.calls.length,1);
});
