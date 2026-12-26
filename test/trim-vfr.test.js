'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const {spawnSync}=require('node:child_process');
const media=require('../lib/media');
const {withMontage}=require('../lib/editor');
const {frameTimes,timestamps}=require('../lib/frame-times');
const cut=require('../public/cut-order');

const parts=[{start:2.4,end:3.2},{start:1,end:1.9},{start:.089,end:.489}];
test('packet timestamps follow display order and ignore pre-roll and duplicates',()=>{
 const report=['#tb 0: 1/30000','0, -4004, -1001, 1001','0, -2002, 0, 1001',
  '0, -1001, 3003, 1001','0, 0, 1001, 1001','0, 1001, 2002, 1001','0, 2002, 3003, 1001'];
 assert.deepEqual(timestamps(Buffer.from(report.join('\r\n'))),[0,.033367,.066733,.1001]);
 assert.throws(()=>timestamps(Buffer.from('0, 0, 1001, 1001')),/beeldklok/);
});
test('decimal cut boundaries select the next shot even after a reorder',()=>{
 assert.equal(cut.sourceAt(parts,.8),1);
 assert.equal(cut.sourceAt(parts,1.7),.089);
 assert.ok(Math.abs(cut.sourceAt(parts,.799999)-3.199999)<1e-8);
 assert.ok(Math.abs(cut.sourceAt(parts,1.699999)-1.899999)<1e-8);
 assert.ok(Math.abs(cut.sourceAt(parts,.800001)-1.000001)<1e-8);
 assert.ok(Math.abs(cut.sourceAt(parts,1.700001)-.089001)<1e-8);
 assert.equal(cut.sourceAt(parts,2.1),.489);
});

// Each surviving frame encodes its original 30 Hz index in luma. Remove
// frames without closing the timestamp gaps. Keep an independent clean PCM
// reference before dropping two AAC blocks and a longer section of sound.
async function synthetic(file){
 const video="color=black:s=128x72:r=30:d=3.6,geq=lum='16+N*2':cb=128:cr=128,select='not(between(n,24,44)+between(n,68,85)+gte(n,98))'";
 const sound='anoisesrc=sample_rate=48000:d=3.6:amplitude=0.25:seed=165';
 const {data}=await media.run(['-f','lavfi','-i',video,'-f','lavfi','-i',sound,
  '-filter_complex',"[1:a]asplit=2[clean][tap];[tap]aselect='not(between(t,1.31,1.35)+between(t,2.4,2.75))'[gapped]",
  '-map','0:v','-map','[gapped]','-fps_mode','vfr','-c:v','libx264','-preset','ultrafast','-crf','0','-c:a','aac','-b:a','192k',file,
  '-map','[clean]','-ar','16000','-ac','1','-f','f32le','pipe:1'],undefined,undefined,undefined,undefined,true);
 return new Float32Array(data.buffer,data.byteOffset,data.length/4);
}
async function frames(file){
 const {data}=await media.run(['-i',file,'-an','-vf','crop=2:2:0:0','-pix_fmt','yuv420p','-fps_mode','passthrough','-f','rawvideo','pipe:1']);
 return Array.from({length:data.length/6},(_,i)=>Math.round((data[i*6]-16)/2));
}
async function samples(file){
 const {data}=await media.run(['-i',file,'-vn','-ar','16000','-ac','1','-f','f32le','pipe:1']);
 return new Float32Array(data.buffer,data.byteOffset,data.length/4);
}
function compare(reference,pcm,src,at){
 let xx=0,yy=0,xy=0;
 for(let i=0;i<960;i++){
  const x=reference[Math.round(src*16000)+i],y=pcm[Math.round(at*16000)+i];
  xx+=x*x;yy+=y*y;xy+=x*y;
 }
 const score=xy/Math.sqrt(xx*yy);
 assert.ok(score>.85,'audio at '+at+' s should match '+src+' s, correlation '+score);
}
function expected(segments){
 return segments.flatMap(part=>Array.from({length:Math.round((part.end-part.start)*30)},(_,i)=>{
  const n=Math.floor(part.start*30+i+1e-8);
  return n>=24&&n<45?23:n>=68&&n<86?67:Math.min(97,n);
 }));
}

test('VFR trim preserves held source frames and the source sample clock',async t=>{
 const name='trim-'+randomUUID(),root=path.resolve(__dirname,'..','test-output'),dir=path.join(root,name);
 const previous={CLIPVERSE_CPU_ONLY:process.env.CLIPVERSE_CPU_ONLY,CLIPVERSE_TEST_RUN:process.env.CLIPVERSE_TEST_RUN};
 const reset=media.configure({threads:()=>1,mode:()=>'eco'});
 process.env.CLIPVERSE_TEST_RUN=name;
 process.env.CLIPVERSE_CPU_ONLY='1';
 t.after(()=>{
  reset();
  for(const [key,value] of Object.entries(previous)){
   if(value===undefined)delete process.env[key];else process.env[key]=value;
  }
 });
 assert.equal(media.scratchDirectory(),path.join(dir,'api','tmp'));
 await fs.mkdir(root,{recursive:true});
 await fs.mkdir(dir);
 t.after(async()=>{
  assert.equal(path.relative(dir,await fs.realpath(dir)),'');
  await fs.rm(dir,{recursive:true,force:true});
 });
 const file=path.join(dir,'source.mp4'),reference=await synthetic(file);
 const info=await media.probe(file);
 assert.ok(info.fps<25&&info.audio);
 await t.test('a six-second hold is crossed without collecting the entire recording',async()=>{
  const long=path.join(dir,'long.mp4');
  await media.run(['-f','lavfi','-i',"color=black:s=96x54:r=30:d=64,select='not(between(n,31,210))'",
   '-fps_mode','vfr','-c:v','libx264','-preset','veryfast','-g','30','-bf','3',long],
   undefined,undefined,undefined,undefined,true);
  const held=await frameTimes(long,3.4,64);
  assert.equal(held.times.findLast(t=>t<=3.4),1);
  assert.equal(held.times.find(t=>t>3.4),7.033333);
  assert.ok(held.times.length<250&&held.through<64);
  const earlier=await frameTimes(long,.999999,64);
  assert.equal(earlier.times.findLast(t=>t<1),.966667);
  const late=await frameTimes(long,55.55,64);
  assert.equal(late.times.find(t=>t>55.55),55.566667);
 });
 const cases=[
  {label:'single',segments:[parts[1]],checks:[[1.12,.12],[1.45,.45],[1.7,.7]]},
  {label:'extended',segments:[{start:.7,end:1.9}],checks:[[.8,.1],[1.55,.85]],sourceAudio:{volume:1}},
  {label:'reordered',segments:parts,checks:[[2.9,.5],[3.1,.7],[1.1,.9],[1.65,1.45],[.189,1.8]]},
  {label:'tail',segments:[{start:3.3,end:3.5}],checks:[[3.36,.06]]},
  {label:'tail first',segments:[{start:3.3,end:3.5},parts[1]],checks:[[3.36,.06],[1.55,.75]]},
  {label:'millisecond',segments:[{start:.001,end:.401}],checks:[[.141,.14]]},
  {label:'split',segments:[{start:.089,end:.336},{start:.336,end:.489},parts[1]],
   uninterrupted:[parts[2],parts[1]],checks:[[.189,.1],[.389,.3],[1.1,.5]]}
 ];
 for(const [i,sample] of cases.entries()){
  const {label,segments,sourceAudio,checks}=sample;
  const clip={id:'trim',revision:i+1,...cut.bounds(segments),segments,preset:'original',layout:'fit',outputRatio:'original',
   outputFps:30,sourceAudio,captions:[],normalizeAudio:false};
  const movie=await withMontage(clip,{file,media:info},dir,undefined,async(doc,source)=>{
   const result=await media.render(source.file,{...doc,inputMedia:source.media},dir);
   assert.equal(result.encoder,'libx264');
   return path.join(dir,result.output);
  });
  await t.test(label+' frames including both sides of each cut',async()=>{
   assert.deepEqual(await frames(movie),expected(sample.uninterrupted||segments));
  });
  await t.test(label+' audio on each selected source interval',async()=>{
   const pcm=await samples(movie);
   for(const [src,at] of checks)compare(reference,pcm,src,at);
   if(label==='reordered')assert.ok(pcm.subarray(1600,3200).every(v=>Math.abs(v)<.003),'source gap must stay silent');
  });
 }
 // Opt in with a local Python/Playwright interpreter. Only the optional
 // step probe starts a private loopback server and uses a fresh database.
 if(process.env.CLIPVERSE_TRIM_PYTHON){
  const player=spawnSync(process.env.CLIPVERSE_TRIM_PYTHON,['-B',path.join(__dirname,'trim-vfr-e2e.py'),dir],
   {windowsHide:true,timeout:50000,encoding:'utf8',input:JSON.stringify({cases})});
  if(player.error)throw player.error;
  assert.equal(player.status,0,player.stderr);
  t.diagnostic(name+' '+player.stdout.trim());
 }
});
