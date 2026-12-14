const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs');
const media=require('../lib/media'),{checkRender}=require('../lib/short-video'),{presets,presetSettings}=require('../lib/short-presets');
process.env.CLIPVERSE_TEST_RUN='finish-'+require('node:crypto').randomUUID();
const dir=path.resolve('test-output',process.env.CLIPVERSE_TEST_RUN);
fs.mkdirSync(dir);
(async()=>{
 const file=path.resolve('test-output/apollo.webm'),info=await media.probe(file);
 console.log(dir,await require('../lib/reference').measure(file));
 const thumbs=[];
 for(const preset of [...Object.keys(presets),'square','wide']){
  const clip={id:preset,revision:1,preset,start:16,end:19,hook:'Apollo 11',captions:[{start:16,end:19,text:'One small step.'}],...presetSettings(preset)};
  if(['viral','speaker'].includes(clip.layout))Object.assign(clip,await require('../lib/short-video').framingFor(file,info,clip));
  if(['square','wide'].includes(preset))Object.assign(clip,{layout:'fit',outputRatio:preset==='square'?'1:1':'16:9',outputSize:720,contrast:1.15,bitrate:8,outputFps:25});
  const t=Date.now(),result=await media.render(file,clip,dir);
  const out=path.join(dir,result.output),qc=await checkRender(out,clip,info);
  console.log(preset,result.encoder,Date.now()-t,qc.info.width,qc.info.height);
  assert(qc.info.audio);
  const {data}=await media.run(['-ss','1','-i',out,'-frames:v','1','-vf','scale=216:384:force_original_aspect_ratio=decrease,pad=216:384:(ow-iw)/2:(oh-ih)/2','-pix_fmt','rgb24','-f','rawvideo','pipe:1']);
  thumbs.push(data);
 }
 fs.writeFileSync(path.join(dir,'thumbs.raw'),Buffer.concat(thumbs));
 await media.run(['-f','rawvideo','-pix_fmt','rgb24','-s','216x384','-i',path.join(dir,'thumbs.raw'),'-vf','tile=3x3','-frames:v','1',path.join(dir,'sheet.jpg')],undefined,undefined,dir,undefined,true);
})().catch(err=>{console.error(err);process.exitCode=1});
