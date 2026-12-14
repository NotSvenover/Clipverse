const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs/promises');
process.env.CLIPVERSE_TEST_RUN='tempo-'+require('node:crypto').randomUUID();
const media=require('../lib/media'),{withMontage}=require('../lib/editor');
(async()=>{
 const dir=path.resolve('test-output',process.env.CLIPVERSE_TEST_RUN);
 await fs.mkdir(dir,{recursive:true});
 const file=path.resolve('test-output/apollo.webm'),source={file,media:await media.probe(file)};
 for(const speed of [.5,1.5,2]){
  const clip={speed,peak:21,start:16,end:22,segments:[{start:16,end:18},{start:20,end:22}],
   captions:[{start:20.5,end:21.5,text:'Apollo',words:[{text:'Apollo',start:20.5,end:21.5}]}]};
  await withMontage(clip,source,dir,undefined,async(c,input)=>{
   assert.equal(c.captions[0].words[0].start,2.5/speed);
   assert.equal(c.peak,3/speed);
   const doc={...c,id:'speed'+speed,revision:1,layout:'fit',outputSize:720};
   const result=await media.render(input.file,doc,dir);
   const qc=await require('../lib/short-video').checkRender(path.join(dir,result.output),doc,input.media);
   assert.ok(qc.info.audio&&Math.abs(qc.info.duration-4/speed)<.16);
   assert.ok(!qc.warnings.some(w=>w.includes('videoklok')));
   console.log(speed,qc.info.duration,result.encoder,qc.warnings);
  });
 }
})().catch(err=>{console.error(err);process.exitCode=1});
