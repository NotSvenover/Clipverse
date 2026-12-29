'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {measurements,track}=require('../lib/phone-track');

const W=384,H=224;
// In-memory rotated phones, deliberately placed away from the frame centre.
function phone(frame,x,y,{angle=.2,shape='pill',rim=true}={}){
 const sin=Math.sin(angle),cos=Math.cos(angle);
 for(let row=0;row<H;row++)for(let col=0;col<W;col++){
  const u=(col-x)*cos+(row-y)*sin,v=(row-y)*cos-(col-x)*sin;
  const edge=Math.min(35-Math.abs(u),73-Math.abs(v));
  if(edge<0)continue;
  const camera=shape==='pill'?Math.hypot(Math.max(0,Math.abs(u)-6),v+67)<3:
   shape==='hole'&&Math.hypot(u,v+67)<2.5;
  frame[row*W+col]=camera||rim&&edge<2?10:205;
 }
}
function fixture(options={},edit=()=>{}){
 const data=Buffer.alloc(W*H*8,options.rim===false?205:85);
 for(let i=0;i<8;i++){
  const frame=data.subarray(i*W*H,(i+1)*W*H);
  phone(frame,80+i*6,110,options);
  edit(frame,i);
 }
 return data;
}
const sample=data=>measurements(data,W,H,17.35,18.95);

test('tilted moving handset reports observed centres, size and absolute source times',async()=>{
 for(const options of [{angle:.23},{angle:-.22},{angle:0,shape:'hole'},{angle:.2,shape:'hole'}]){
  const rows=await sample(fixture(options));
  assert.ok(rows.length>=6,JSON.stringify(options)+' yielded '+rows.length);
  for(const p of rows){
   const i=Math.round((p.at-17.35)*5);
   assert.ok(p.at>=17.35&&p.at<18.95);
   assert.ok(Math.abs(p.x*W-(80+i*6))<5);
   assert.ok(Math.abs(p.y*H-110)<9);
   assert.ok(Math.abs(p.w*W-70)<9&&Math.abs(p.h*H-146)<20);
   assert.ok(p.confidence>=.75&&p.confidence<=1);
  }
 }
});

test('a banner, missing rim, isolated hit, two targets or a stationary overlay is insufficient',async()=>{
 const stationary=fixture();
 for(let i=1;i<8;i++)stationary.copy(stationary,i*W*H,0,W*H);
 for(const data of [
  fixture({shape:'none'}),fixture({rim:false}),stationary,
  fixture({},(f,i)=>{if(i!==3)f.fill(70)}),
  fixture({},(f,i)=>phone(f,285-i*5,110))
 ])assert.deepEqual(await sample(data),[]);
});

test('gaps have no synthetic positions and malformed data does not produce a track',async()=>{
 const data=fixture({},(f,i)=>{if(i===3||i===4)f.fill(10)});
 const rows=await sample(data);
 assert.deepEqual(rows.map(p=>Math.round((p.at-17.35)*5)),[0,1,2,5,6,7]);
 assert.deepEqual(await sample(data.subarray(1)),[]);
});

test('invalid windows and unavailable decoder fall back, cancellation propagates',async()=>{
 for(const options of [{},{file:'x',start:-1,end:3},{file:'x',start:5,end:4},
  {file:'x',start:0,end:121},{file:'x',start:1,end:4,ffmpeg:'unavailable'}]){
  assert.deepEqual(await track(options),[]);
 }
 const controller=new AbortController();
 controller.abort();
 await assert.rejects(track({file:'x',start:1,end:4,signal:controller.signal}),{name:'AbortError'});
 await assert.rejects(measurements(fixture(),W,H,1,4,controller.signal),{name:'AbortError'});
});

test('bounded video-only reads preserve source clock and reject inconsistent frame geometry',async t=>{
 const media=require('../lib/media'),raw=fixture();
 const chunks=[];
 for(let offset=0;offset<raw.length;offset+=W*H){
  chunks.push(Buffer.from('P5\n'+W+' '+H+'\n255\n'),raw.subarray(offset,offset+W*H));
 }
 const controller=new AbortController();
 const opts={file:'sample.mov',ffmpeg:media.ffmpeg,start:7,end:8.6,signal:controller.signal};
 const calls=[];
 t.mock.method(media,'run',async(args,onLine,maxBytes,cwd,signal)=>{
  const data=Buffer.concat(chunks);
  calls.push({args,maxBytes,signal});
  return {data};
 });
 const points=await track(opts);
 assert.equal(points.length,8);
 assert.equal(points[0].at,7);
 assert.equal(points.at(-1).at,8.4);
 const [{args,maxBytes,signal}]=calls;
 assert.equal(args[args.indexOf('-ss')+1],'7');
 assert.equal(args[args.indexOf('-i')+1],opts.file);
 assert.ok(args.includes('-an'));
 assert.ok(maxBytes>=raw.length&&maxBytes<=8*(640*360+32));
 assert.equal(signal,opts.signal);
 chunks[4]=Buffer.from('P5\n383 224\n255\n');
 assert.deepEqual(await track(opts),[]);
});

test('a decoder failure falls back but a storage limit still reaches the caller',async t=>{
 const media=require('../lib/media');
 const opts={file:'sample.mov',start:0,end:2};
 const failure=Error('decoder');
 t.mock.method(media,'run',async()=>{throw failure});
 assert.deepEqual(await track(opts),[]);
 failure.code='CLIPVERSE_STORAGE';
 await assert.rejects(track(opts),{code:'CLIPVERSE_STORAGE'});
});
