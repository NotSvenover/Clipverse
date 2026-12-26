'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const media=require('../lib/media');
const {withMontage,durationOf}=require('../lib/editor');
const {plan}=require('../lib/montage-clock');
const {audioPlan}=require('../lib/finishing');
test('AAC block padding must not cost the last spoken syllable after loudness normalization',async()=>{
 const end=5.1;
 const clip={start:0,end,captions:[{start:0,end,text:'Hear the ending.'}]};
 const {filter}=audioPlan(clip,true);
 assert.match(filter,/afade=t=in:d=0\.005/);
 assert.match(filter,/afade=t=out:st=[^:,]+:d=0\.008/);
 const duration=Math.ceil(end*48000/1024)*1024/48000;
 const {data}=await media.run(['-f','lavfi','-i','anoisesrc=d='+duration+':r=48000:amplitude=0.12:seed=45','-t',String(end),
  '-af',filter,'-ar','48000','-f','f32le','pipe:1'],undefined,undefined,undefined,undefined,true);
 assert.equal(data.length,Math.round(48000*end)*4);
 const tail=new Float32Array(data.buffer,data.byteOffset+data.length-1920,480);
 assert.ok(tail.some(v=>Math.abs(v)>.03),'10 ms of speech should not be silent');
});
const segments=Array.from({length:24},(_,i)=>{
 const start=(23-i)*.6+.035;
 return {start,end:start+.417};
});
test('twenty-four cuts share one rounding budget, not one frame per cut',()=>{
 for(const rate of [23.976,25,29.97,30,50,59.94,60,120,null]){
  const {fps,cuts}=plan(segments,rate);
  let length=0,frames=0,samples=0;
  cuts.forEach((cut,i)=>{
   length+=segments[i].end-segments[i].start;
   frames+=cut.frames;
   samples+=cut.samples;
   assert.ok(Math.abs(frames/fps-length)<=.5/fps+1e-8);
   assert.ok(Math.abs(samples/48000-length)<=.5/48000+1e-8);
  });
 }
});
async function pcm(file){
 const {data}=await media.run(['-i',file,'-vn','-ar','16000','-ac','1','-f','f32le','pipe:1']);
 return new Float32Array(data.buffer,data.byteOffset,data.length/4);
}
function correlation(a,from,b,to){
 let sum=0,x=0,y=0;
 for(let i=0;i<1800;i++){
  const u=a[from+i],v=b[to+i];
  sum+=u*v;x+=u*u;y+=v*v;
 }
 return sum/Math.sqrt(x*y);
}
test('real audio keeps the same clock through short reordered cuts and a silent edit',async t=>{
 await fs.mkdir(path.resolve('test-output'),{recursive:true});
 const dir=await fs.mkdtemp(path.resolve('test-output','cut-clock-'));
 const file=path.join(dir,'source.mp4');
 t.after(async()=>{await fs.rm(file,{force:true});await fs.rmdir(dir)});
 await media.run(['-f','lavfi','-i','testsrc2=s=160x90:r=30','-f','lavfi','-i','anoisesrc=sample_rate=48000:amplitude=0.25:seed=162','-t','14.5',
  '-c:v','libx264','-preset','ultrafast','-threads','1','-c:a','aac','-b:a','192k',file],undefined,undefined,undefined,undefined,true);
 const info=await media.probe(file);
 const input=await pcm(file);
 const edits=[segments[0],...segments.slice(8,19),segments[23]];
 const clip={captions:[],segments:edits,start:edits.at(-1).start,end:edits[0].end,peak:edits[0].start};
 const expected=durationOf(clip);
 await withMontage(clip,{file,media:info},dir,undefined,async(updated,movie)=>{
  assert.ok(Math.abs(updated.end-expected)<.04);
  const output=await pcm(movie.file);
  let elapsed=0;
  for(const part of edits){
   const inAt=Math.round((part.start+.12)*16000);
   const outAt=Math.round((elapsed+.12)*16000);
   let best=0;
   for(let diff=-16;diff<=16;diff++)best=Math.max(best,correlation(input,inAt,output,outAt+diff));
   assert.ok(best>.82,'audio shifted near '+elapsed+'s, correlation '+best);
   elapsed+=part.end-part.start;
  }
 });
 for(const speed of [2,.5]){
  const edit={...clip,speed};
  await withMontage(edit,{file,media:{...info,audio:speed===2}},dir,undefined,async(updated,movie)=>{
   assert.equal(movie.media.audio,speed===2);
   assert.equal(updated.speed,1);
   assert.ok(Math.abs(updated.end-expected/speed)<.085,JSON.stringify({speed,actual:updated.end,target:expected/speed}));
  });
 }
});
