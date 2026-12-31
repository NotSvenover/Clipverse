'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const media=require('../lib/media');
const {withMontage}=require('../lib/editor');
const {plan}=require('../lib/montage-clock');

test('cinema cuts retain every selected frame, including a one-frame insert',()=>{
 for(const rate of [23.976,24000/1001,24]){
  const parts=[[87,112],[13,14],[46,53]].map(([a,b])=>({start:a/rate,end:b/rate}));
  const {fps,cuts}=plan(parts,rate);
  assert.equal(fps,rate);
  assert.deepEqual(cuts.map(c=>c.frames),[25,1,7]);
  assert.equal(cuts.reduce((n,c)=>n+c.samples,0),Math.round(33*48000/rate));
 }
});
test('existing 40 ms edits keep the previous clock if native rounding would drop an insert',()=>{
 const inserts=Array.from({length:24},(_,i)=>({start:i,end:i+.04}));
 for(const rate of [24,23.976,20,0,null,Infinity])assert.deepEqual(plan(inserts,rate),plan(inserts,30));
 assert.throws(()=>plan([{start:0,end:.001}],24),/minstens één beeld/);
});
test('a 24 fps intermediate has the correct first and last image of each reordered film shot',async t=>{
 await fs.mkdir(path.resolve('test-output'),{recursive:true});
 const dir=await fs.mkdtemp(path.resolve('test-output','film-clock-'));
 const file=path.join(dir,'source.mp4');
 t.after(async()=>{await fs.rm(file,{force:true});await fs.rmdir(dir)});
 // Encode the source frame number in luma. A repeated or skipped image is
 // visible even when the file reports the requested frame rate and duration.
 await media.run(['-f','lavfi','-i','nullsrc=s=64x64:r=24:d=2,geq=lum=24+4*N:cb=128:cr=128',
  '-c:v','libx264','-qp','0','-threads','1',file],undefined,undefined,undefined,undefined,true);
 const info=await media.probe(file);
 const spans=[[25,35],[7,8],[13,19],[38,48],[0,4]];
 const parts=spans.map(([a,b])=>({start:a/24,end:b/24}));
 const expected=spans.flatMap(([a,b])=>Array.from({length:b-a},(_,i)=>a+i));
 const clip={captions:[],segments:parts,start:0,end:2,peak:25/24,outputFps:24};
 await withMontage(clip,{file,media:info},dir,undefined,async(updated,movie)=>{
  assert.equal(movie.media.fps,24);
  const {data}=await media.run(['-i',movie.file,'-vf','extractplanes=y,crop=2:2',
   '-fps_mode','passthrough','-pix_fmt','gray','-f','rawvideo','pipe:1']);
  const actual=Array.from({length:data.length/4},(_,i)=>Math.round((data[i*4]-24)/4));
  assert.deepEqual(actual,expected);
 });
});
