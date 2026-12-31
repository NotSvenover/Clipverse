'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const fs=require('node:fs/promises');
const {randomUUID,createHash}=require('node:crypto');
const media=require('../lib/media');
const {readSamples}=require('../lib/render-scan');
const {checkRender}=require('../lib/short-video');

function isolated(t){
 const old=process.env.CLIPVERSE_TEST_RUN;
 process.env.CLIPVERSE_TEST_RUN='render-scan-'+randomUUID();
 t.after(()=>{if(old===undefined)delete process.env.CLIPVERSE_TEST_RUN;else process.env.CLIPVERSE_TEST_RUN=old});
 t.after(media.configure({threads:()=>1}));
 return media.scratchDirectory();
}
const digest=buf=>createHash('sha256').update(buf).digest('hex');
const generate=args=>media.run(['-v','error',...args],undefined,undefined,undefined,undefined,true);

for(const [length,rate,audio] of [[4.83,'30000/1001',true],[76.5,'5',false],[179.8,'5',true]]){
 test('One decoder preserves every sample and reaches the last frame for '+length+' s',async t=>{
  const dir=isolated(t),file=path.join(dir,'sample.mp4');
  await generate(['-f','lavfi','-i','testsrc2=s=160x90:r='+rate,
   ...(audio?['-f','lavfi','-i','anullsrc=r=16000:cl=mono','-c:a','aac']:['-an']),
   '-c:v','libx264','-preset','ultrafast','-t',String(length),file]);
  const info=await media.probe(file);
  const poster={file:path.join(dir,'poster.jpg'),at:audio?(length<10?0:length-0.31):length*.467};
  if(!audio)await fs.writeFile(poster.file,'',{flag:'wx'});
  const reserved=!audio&&await fs.stat(poster.file,{bigint:true});
  const both=await readSamples(file,info,length,true,undefined,poster);
  if(reserved)assert.equal((await fs.stat(poster.file,{bigint:true})).ino,reserved.ino);
  await assert.rejects(readSamples(file,info,length,false,undefined,poster),/Onverwacht bestand/);
  // These are the old, independent reads. Do not construct them from the new graph.
  const rateOld=Math.min(2,150/info.duration);
  const {data:large}=await media.run(['-i',file,'-vf','fps='+rateOld+',scale=270:480,format=gray','-an','-frames:v','151','-f','rawvideo','pipe:1']);
  const {data:small}=await media.run(['-i',file,'-vf','fps=2,scale=90:160','-pix_fmt','gray','-an','-f','rawvideo','pipe:1']);
  const old=path.join(dir,'separate.jpg');
  await media.run(['-y','-i',file,'-ss',String(poster.at),'-frames:v','1','-vf','scale=270:480:force_original_aspect_ratio=decrease',old]);
  assert.deepEqual(await fs.readFile(poster.file),await fs.readFile(old));
  await fs.unlink(poster.file);
  await fs.unlink(old);
  assert.ok(large.length&&small.length);
  assert.equal(digest(both.overlay),digest(large));
  assert.equal(digest(both.panels),digest(small));
  assert.equal(both.step,1/rateOld);
  const clocks=label=>[...both.log.matchAll(new RegExp('Parsed_'+label+'_.*?pts_time:([\\d.]+)','g'))].map(m=>Number(m[1]));
  const v=clocks('showinfo'),a=clocks('ashowinfo');
  assert.equal(v[0],0);
  assert.ok(v.at(-1)>length-.35);
  if(audio){
   assert.ok(a.at(-1)>length-.25);
   assert.match(both.log,/silence_duration/);
  }else assert.deepEqual(a,[]);
  assert.deepEqual(await fs.readdir(dir),['sample.mp4']);
  await fs.unlink(file);
 });
}

test('Both black panels are detected on a silent input and the no-panel path needs no auxiliary file',async t=>{
 const dir=isolated(t),file=path.join(dir,'bars.mp4');
 await generate(['-f','lavfi','-i','color=black:s=90x160:r=5','-t','4','-c:v','libx264',file]);
 const info=await media.probe(file);
 const clip={captions:[],start:0,end:4,outputRatio:'original',preset:'viral-streamer'};
 const out=await checkRender(file,clip,info);
 assert.equal(out.warnings.filter(w=>w.includes('Zwart vlak')).length,2);
 assert.ok(out.warnings.some(w=>w.includes('Zwarte beelden')));
 assert.equal(out.warnings.some(w=>w.includes('videoklok')),false);
 const {panels}=await readSamples(file,info,4,false);
 assert.equal(panels,null);
 assert.deepEqual(await fs.readdir(dir),['bars.mp4']);
 await fs.unlink(file);
});

test('Failed or aborted QC cannot leave panel data behind or count as success',async t=>{
 const dir=isolated(t),file=path.join(dir,'broken.mp4');
 await fs.mkdir(dir,{recursive:true});
 await fs.writeFile(file,'not a video');
 const info={duration:5,audio:true};
 await assert.rejects(readSamples(file,info,5,true));
 await assert.rejects(readSamples(file,info,5,true,AbortSignal.abort(new Error('cancel QC'))),/cancel QC/);
 assert.deepEqual(await fs.readdir(dir),['broken.mp4']);
 await fs.unlink(file);
});
