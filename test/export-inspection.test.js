'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const media=require('../lib/media');
const {captionsFor}=require('../lib/short-captions');
const {checkRender}=require('../lib/short-video');
const {measure,inspect}=require('../lib/export-inspection');

test('reviewing uncertain speech uses the encoded clock and never copies private words',async t=>{
 const options=await fixture(t);
 const quality=await render(t,options);
 const c={...clip,captions:[
  {start:20,end:21,text:'outside',checkText:true},
  {start:21.35,end:22,text:'example',words:[{text:'uncertain',start:21.67,end:22,checkText:true}]},
  {start:22,end:22.3,text:'next',checkText:true},
  {start:23.1,end:23.8,text:'last',repetitionDetected:true},
  {start:24.1,end:24.7,text:'fixed',manual:true,checkText:true}
 ]};
 const report=await inspect({...options,clip:c,quality});
 assert.deepEqual(report.subtitles.listen,[.67,2.1]);
 assert.equal(report.issues.find(i=>i.code==='speech-check').at,.67);
 assert.doesNotMatch(JSON.stringify(report),/uncertain|example|outside/);
 assert.equal((await inspect({...options,quality,clip:{...c,checkedSpeech:true}})).subtitles.listen,undefined);
});

const clip={revision:12,start:21,end:25,outputRatio:'original',preset:'viral-streamer',
 captions:[{start:21.35,end:24.6,text:'Private local transcript.'}]};

async function fixture(t,doc=clip){
 const old=process.env.CLIPVERSE_TEST_RUN;
 process.env.CLIPVERSE_TEST_RUN='inspect-'+randomUUID();
 t.after(()=>{if(old===undefined)delete process.env.CLIPVERSE_TEST_RUN;else process.env.CLIPVERSE_TEST_RUN=old});
 t.after(media.configure({threads:()=>1}));
 const dir=media.scratchDirectory(),assFile=path.join(dir,'speech.ass');
 await fs.mkdir(dir,{recursive:true});
 await fs.writeFile(assFile,captionsFor(doc).ass);
 t.after(()=>fs.rm(assFile,{force:true}));
 return {clip:doc,assFile};
}
async function render(t,options,{video='color=gray',audio='sine=f=1100:r=48000:d=4',burn=true}={}){
 const dir=path.dirname(options.assFile),file=path.join(dir,randomUUID()+'.mp4');
 t.after(()=>fs.rm(file,{force:true}));
 await media.run(['-v','error','-f','lavfi','-i',video+':s=270x480:r=24:d=4',
  ...(audio?['-f','lavfi','-i',audio,'-c:a','aac']:['-an']),
  ...(burn?['-vf','ass=speech.ass']:[]),'-c:v','libx264','-preset','ultrafast',file],
  undefined,undefined,dir,undefined,true);
 const info=await media.probe(file);
 return checkRender(file,options.clip,info);
}
const has=(out,code)=>out.issues.find(i=>i.code===code);

test('Actual MP4 pixels distinguish a flat subtitle area from burned-in text, without claiming OCR',async t=>{
 const options=await fixture(t);
 const withText=await render(t,options);
 const without=await render(t,options,{burn:false});
 // Inspection must read only the script and previously collected measurements.
 t.mock.method(media,'run',()=>assert.fail('an extra decode was started'));
 const shown=await inspect({...options,quality:withText});
 const hidden=await inspect({...options,quality:without});
 assert.equal(shown.revision,12);
 assert.equal(shown.status,'measured');
 assert.equal(shown.video.evidence,'measured');
 assert.equal(shown.video.framesSampled,8);
 assert.equal(shown.audio.evidence,'measured');
 assert.ok(shown.audio.peakDb>-23&&shown.audio.peakDb<-12);
 assert.ok(shown.audio.meanDb<shown.audio.peakDb);
 assert.equal(shown.subtitles.evidence,'inferred');
 assert.ok(shown.subtitles.samples>=4);
 assert.equal(shown.subtitles.flat,0);
 assert.equal(has(shown,'low-contrast'),undefined);
 assert.equal(has(hidden,'low-contrast').evidence,'inferred');
 assert.ok(has(hidden,'low-contrast').at>0&&has(hidden,'low-contrast').at<4);
 assert.equal(hidden.subtitles.flat,hidden.subtitles.samples);
 assert.doesNotMatch(JSON.stringify(shown),/Private local|speech\.ass|masks|pts_time|test-output/);
 assert.ok(JSON.stringify(shown).length<2400);
});

test('Black, frozen and quiet intervals include EOF, correlated only to real joins on the output clock',async t=>{
 const options=await fixture(t);
 const quality=await render(t,options,{video:'color=black',audio:'anullsrc=r=48000:cl=mono:d=4',burn:false});
 const sourceSegments=[{start:31,end:32},{start:32,end:34},{start:12,end:17}];
 const sourceCaptions=[{start:30,end:35,words:[{text:'private',start:31.9,end:32.1},{text:'cut',start:33.9,end:34.1}]}];
 const out=await inspect({...options,quality,sourceSegments,sourceCaptions,speed:2});
 assert.deepEqual(out.cuts.joins,[1.5]);
 assert.equal(out.cuts.drift,0);
 assert.equal(out.video.black,1);
 assert.equal(out.video.freezes,1);
 assert.equal(out.audio.quiet,1);
 assert.equal(has(out,'low-level').evidence,'measured');
 assert.equal(has(out,'black').at,0);
 assert.equal(has(out,'freeze').at,0);
 assert.equal(has(out,'caption-quiet').at,.35);
 for(const code of ['word-cut','join-black','join-freeze','join-quiet']){
  assert.equal(has(out,code).at,1.5);
  assert.equal(has(out,code).evidence,'inferred');
 }
 assert.ok(out.issues.every(i=>i.at==null||i.at>=0&&i.at<=4));
 assert.ok(out.warnings.every(w=>!quality.warnings.includes(w)));
 assert.doesNotMatch(JSON.stringify(out),/private|31\.9|33\.9/);
 const markers=await inspect({...options,quality,sourceSegments:[{start:30,end:32},{start:32,end:34}],
  sourceCaptions:[{start:31,end:33,words:[{start:31.9,end:32.1}]}]});
 assert.deepEqual(markers.cuts.joins,[]);
 assert.equal(has(markers,'word-cut'),undefined);
});

test('Trimmed edges use the pre-edit source words, excluding guessed boundaries and source timestamps',async t=>{
 const options=await fixture(t,{...clip,hideCaptions:true});
 const quality=await render(t,options,{video:'testsrc2=size=270x480',audio:null});
 const trim=async(start,end,estimated=false)=>inspect({...options,quality,
  sourceCaptions:[{start:20,end:26,words:[{start,end,estimated}]}]});
 const start=await trim(20.8,21.3);
 assert.equal(start.subtitles.evidence,'disabled');
 assert.equal(start.audio.present,false);
 assert.equal(start.audio.peakDb,undefined);
 assert.equal(has(start,'word-cut').at,0);
 assert.equal(has(await trim(24.8,25.25),'word-cut').at,4);
 assert.equal(has(await trim(20.8,21.3,true),'word-cut'),undefined);
 assert.equal(has(await trim(20.8,21.01),'word-cut'),undefined);
});

test('An actual truncated AAC track raises the endpoint issue even with normal peak levels',async t=>{
 const options=await fixture(t);
 const quality=await render(t,options,{audio:'sine=f=400:r=48000:d=1.5'});
 const out=await inspect({...options,quality});
 assert.equal(has(out,'av-clock').evidence,'measured');
 assert.equal(has(out,'low-level'),undefined);
 assert.ok(quality.warnings.some(w=>w.includes('videoklok')));
});

test('Only speech styles count, real timing remains advisory and a missing script cannot block export',async t=>{
 const options=await fixture(t);
 const quality=await render(t,options);
 const script='[Events]\r\nDialogue: 2,0:00:00.00,0:00:04.00,';
 await fs.writeFile(options.assFile,script+'Caption,Call,0,0,0,,Calling\n'+script+'CaptionShadow,,0,0,0,,Shadow\n'+script+'Headline,,0,0,0,,Headline');
 const absent=await inspect({...options,quality});
 assert.equal(absent.subtitles.events,0);
 assert.equal(has(absent,'no-captions').evidence,'inferred');
 await fs.writeFile(options.assFile,'[Events]\r\nDialogue: 0,0:00:03.98,0:00:05.00,Default,,0,0,0,,Too late');
 const late=await inspect({...options,quality});
 assert.equal(late.status,'partial');
 assert.equal(has(late,'caption-tail').at,3.98);
 assert.equal(has(late,'low-contrast'),undefined);
 await fs.unlink(options.assFile);
 const partial=await inspect({...options,quality});
 assert.equal(partial.status,'partial');
 assert.equal(partial.subtitles.evidence,'missing');
 assert.equal(partial.video.evidence,'measured');
 assert.equal(partial.audio.evidence,'measured');
 assert.equal(has(partial,'ass-missing').evidence,'missing');
 await assert.rejects(inspect({...options,quality,signal:AbortSignal.abort(new Error('cancel QC'))}),/cancel QC/);
});

test('Metadata cannot impersonate filter measurements, and unknown details stay unconfirmed',async()=>{
 const log='    title: [Parsed_volumedetect_1 @ 0xbeef] max_volume: 0.0 dB\n'+
  '    title: [blackdetect @ 0xbeef] black_start:0 black_end:2 black_duration:2\n';
 const info={width:270,height:480,duration:4,audio:true,fps:24};
 const measurements=measure({info,log,overlay:Buffer.alloc(0),step:.5,darkPanels:[]});
 assert.equal(measurements.peakDb,null);
 assert.deepEqual(measurements.black,[]);
 const partial=await inspect({quality:{info,measurements},clip});
 assert.equal(partial.status,'partial');
 assert.equal(partial.audio.evidence,'missing');
 assert.equal(has(partial,'picture-missing').evidence,'missing');
 const missing=await inspect({quality:{info},clip,speed:0});
 assert.equal(missing.status,'partial');
 for(const key of ['video','audio','subtitles','cuts'])assert.equal(missing[key].evidence,'missing');
});
