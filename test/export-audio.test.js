'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const {measure,cautions}=require('../lib/export-audio');
const overlay=require('../lib/overlay-scan');
const media=require('../lib/media');

const report=(peak,level='-17.4',edge='4.9')=>'[Parsed_ashowinfo_3 @ 0x7fea] n:0 pts:0 pts_time:0 fmt:mono\n'+
 '[Parsed_ashowinfo_3 @ 0x7fea] n:1 pts:4 pts_time:'+edge+' fmt:mono\n'+
 '[Parsed_ebur128_1 @ 0000000000cb] Summary:\r\n\r\n  Integrated loudness:\r\n    I:   '+level+
 ' LUFS\r\n    Threshold: -31.3 LUFS\r\n\r\n  True peak:\r\n    Peak:   '+peak+' dBFS\r\n';
test('The meter reads only terminal FFmpeg diagnostics and no metadata, raw audio or paths',()=>{
 const raw='title: Voice on disk\nPeak: 17 dBFS\nI: -12 LUFS\r\n';
 for(const malformed of [raw,report('NaN'),report('inf'),report('7','1e309'),report('-1').split('\n').slice(2).join('\n')]){
  assert.equal(measure(malformed,5),null);
 }
 assert.equal(measure(report('-1'),NaN),null);
 const late=measure(report('-1.2').split('\n').slice(1).join('\n'),5);
 assert.equal(late.headUnconfirmed,true);
 assert.match(cautions(late)[0],/begin/);
 const s=measure(raw+report('1.1')+'\n'+report('-1.2'),5);
 assert.deepEqual(s,{lufs:-17.4,peak:-1.2,silent:false,headUnconfirmed:false,tailUnconfirmed:false,quiet:[]});
 assert.deepEqual(cautions(s),[]);
 assert.match(cautions(null)[0],/mislukt/);
 assert.equal(measure(report('-42','-70.0'),5).lufs,null);
});
test('High true peak and a missing tail are listening prompts, never an automatic verdict',()=>{
 for(const peak of ['-0.0','0.0','1.2']){
  const s=measure(report(peak,'-12.0','0.024'),5);
  assert.equal(s.silent,false);
  assert.equal(s.tailUnconfirmed,true);
  assert.equal(cautions(s).length,2);
  assert.match(cautions(s)[0],/0 dBTP/);
 }
});
test('Silence markers use numeric presentation times, including an interval closed at EOF',()=>{
 const label='[silencedetect @ 0x341e] silence_end: ';
 const log=['title: '+label+'3.1 | silence_duration: 1.7',label+'5.025 | silence_duration: 2',
  label+'0.25 | silence_duration: 0.21',label+'-1 | silence_duration: 9',label+'10 | silence_duration: 3',
  label+'2.1e+0 | silence_duration: 2.101',report('-2.6')].join('\r\n');
 assert.deepEqual(measure(log,5).quiet,[{start:3.025,end:5},{start:0,end:2.1}]);
});
async function sample(t,filter){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'mp4-review-'));
 t.after(()=>fs.rm(root,{force:true,recursive:true}));
 const file=path.join(root,'test.mp4');
 await media.run(['-f','lavfi','-i','color=blue:s=180x320:r=10:d=5',
  ...(filter?['-f','lavfi','-i',filter,'-c:a','aac']:['-an']),
  '-c:v','libx264','-threads','1',file],undefined,undefined,undefined,undefined,true);
 const info=await media.probe(file);
 let sound;
 const warnings=await overlay.inspect(file,info.duration,undefined,info.audio?s=>{sound=s}:null);
 assert.ok(!warnings.some(w=>w.includes('mislukt')));
 return {file,sound};
}
test('Unsupported sound filter retries only the picture and never hides storage failures',async t=>{
 let calls=0,sound;
 const run=t.mock.method(media,'run',async args=>{
  calls++;
  if(args.includes('-af'))throw Error('Filter unavailable');
  return {data:Buffer.alloc(270*480*8)};
 });
 const flags=await overlay.inspect('fixture.mp4',4,undefined,value=>{sound=value});
 assert.equal(sound,null);
 assert.equal(calls,2);
 assert.ok(!flags.some(f=>f.includes('mislukt')));
 const storage=Object.assign(Error('no room'),{code:'CLIPVERSE_STORAGE'});
 run.mock.mockImplementation(async()=>{calls++;throw storage});
 await assert.rejects(overlay.inspect('fixture.mp4',4,undefined,()=>assert.fail()),e=>e===storage);
 assert.equal(calls,3);
});
test('Real muxes distinguish absent audio, silent PCM and a truncated sound track',async t=>{
 const absent=await sample(t,null);
 assert.equal(absent.sound,undefined);
 const silent=await sample(t,'anullsrc=r=48000:cl=mono:d=5');
 assert.deepEqual(silent.sound,{silent:true,peak:null,lufs:null,headUnconfirmed:false,tailUnconfirmed:false,quiet:[]});
 assert.match(cautions(silent.sound)[0],/volledig stil/);
 const short=await sample(t,'sine=f=1100:r=48000:d=2');
 assert.equal(short.sound.tailUnconfirmed,true);
 assert.ok(short.sound.peak>-21&&short.sound.peak<-13);
});
test('Real AAC measurement finds an internal two second quiet window and honours cancellation',async t=>{
 const {file,sound}=await sample(t,"sine=f=400:r=48000:d=5,volume=enable='between(t,1,3)':volume=0");
 assert.equal(sound.quiet.length,1);
 assert.ok(Math.abs(sound.quiet[0].start-1)<.05&&Math.abs(sound.quiet[0].end-3)<.05);
 assert.ok(sound.lufs<-16&&sound.lufs>-26);
 assert.deepEqual(cautions(sound),[]);
 const stop=new Error('cancel');
 await assert.rejects(overlay.inspect(file,5,AbortSignal.abort(stop),()=>assert.fail()),e=>e===stop);
});
