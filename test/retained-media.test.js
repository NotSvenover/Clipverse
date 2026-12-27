'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const media=require('../lib/media');
const {retainMedia}=require('../lib/retained-media');

async function fixture(t,{rate=44100,audio=true,audioDuration=11.2,fps='30000/1001'}={}){
 try{await fs.access(media.ffmpeg)}catch{t.skip('Local FFmpeg is unavailable');return}
 const root=path.join(__dirname,'..','test-output');
 await fs.mkdir(root,{recursive:true});
 const dir=await fs.mkdtemp(path.join(root,'retained-media-'));
 const file=path.join(dir,'source.mp4'),output=path.join(dir,'kept.mp4');
 const restore=media.configure({threads:()=>1});
 t.after(async()=>{
  restore();
  for(const name of [file,output])await fs.rm(name,{force:true});
  await fs.rmdir(dir);
 });
 await media.run(['-n','-f','lavfi','-i','testsrc2=size=128x72:rate='+fps+':duration=11.2',
  ...(audio?['-f','lavfi','-i','aevalsrc=0.16*sin(2*PI*(430*t+8*t*t))|0.1*sin(2*PI*(190*t+12*t*t)):s='+rate+':d='+audioDuration]:[]),
  '-c:v','libx264','-preset','veryfast','-g','60','-sc_threshold','0','-bf','3',
  ...(audio?['-c:a','aac','-b:a','160k']:['-an']),file],
  undefined,undefined,undefined,undefined,true);
 const info=await media.probe(file);
 const run=patch=>retainMedia({file,output,start:5.51,end:7.3,media:info,...patch});
 const original=await fs.readFile(file);
 const intact=async()=>{
  assert.ok(original.equals(await fs.readFile(file)));
  assert.deepEqual(await fs.readdir(dir),['source.mp4']);
 };
 return {file,output,info,run,intact,bytes:original.length};
}

test('NTSC and B frames keep the absolute keyframe and all packet clocks at zero, middle and EOF',async t=>{
 const ctx=await fixture(t);if(!ctx)return;
 const {run,info,output,file,intact,bytes}=ctx;
 for(const [start,end,first] of [[5.51,7.3,4.004],[0,3.1,0],[9.23,info.duration,8.008]]){
  const saved=await run({start,end});
  assert.ok(Math.abs(saved.start-first)<1e-6);
  assert.equal(saved.end,saved.start+saved.media.duration);
  assert.ok(saved.start<=start&&saved.end>=end-1e-6);
  assert.ok(saved.media.audio&&saved.media.startTime===0);
  assert.ok((await fs.stat(output)).size<bytes);
  const {video,audio}=saved.proof.packets;
  assert.equal(video.codec,'h264');assert.equal(audio.codec,'aac');
  assert.equal(video.first,0);assert.ok(video.decodeStart<0);
  assert.ok(video.count>50&&audio.count>50);
  assert.ok(Math.abs(video.end-audio.end)<.04);
  assert.equal(saved.proof.decoded.length,3);
  for(const window of saved.proof.decoded){
   assert.match(window.video,/^[a-f0-9]{64}$/);assert.match(window.audio,/^[a-f0-9]{64}$/);
  }
  // An additional uninterrupted decode checks both channels and every
  // displayed picture from the random-access point into the kept story.
  const compare=async (input,seek)=> (await media.run(['-ss',String(seek),'-i',input,'-t','2.1',
   '-map','0:V:0','-map','0:a:0','-fps_mode','passthrough','-c:a','pcm_f32le','-f','streamhash','pipe:1'])).data;
  assert.ok((await compare(file,first)).equals(await compare(output,0)));
  await fs.unlink(output);await intact();
 }
});

test('silent originals stay silent without synthesising a track',async t=>{
 const ctx=await fixture(t,{audio:false,fps:'30'});if(!ctx)return;
 const saved=await ctx.run();
 assert.equal(saved.media.audio,false);
 assert.equal(saved.proof.packets.audio,null);
 assert.ok(saved.proof.decoded.every(item=>item.audio===null));
});

test('a short audio track cannot be hidden behind a longer video duration',async t=>{
 const ctx=await fixture(t,{audioDuration:5.1});if(!ctx)return;
 await assert.rejects(ctx.run({start:3.1,end:5}),/lopen niet gelijk/);
 await ctx.intact();
});

test('invalid ranges, a pre-existing path, cancellation and a competing writer never clobber files',async t=>{
 const ctx=await fixture(t,{rate:48000});if(!ctx)return;
 const {run,output,file,intact}=ctx;
 for(const patch of [{start:-1},{end:NaN},{end:20},{start:6,end:6},{output:file}]){
  await assert.rejects(run(patch));
 }
 await assert.rejects(run({signal:AbortSignal.abort()}),{name:'AbortError'});
 await fs.writeFile(output,'existing');
 await assert.rejects(run(),{code:'EEXIST'});
 assert.equal(await fs.readFile(output,'utf8'),'existing');
 await fs.unlink(output);
 const execute=media.run;
 const controller=new AbortController();
 let mode='cancel';
 t.mock.method(media,'run',async(args,...rest)=>{
  const result=await execute(args,...rest);
  if(args.some(arg=>String(arg).endsWith('part.mp4'))&&args.includes('-n')){
   if(mode==='cancel')controller.abort();
   else await fs.writeFile(output,'concurrent',{flag:'wx'});
  }
  return result;
 });
 await assert.rejects(run({signal:controller.signal}),{name:'AbortError'});
 await intact();
 mode='compete';
 await assert.rejects(run(),{code:'EEXIST'});
 assert.equal(await fs.readFile(output,'utf8'),'concurrent');
 await fs.unlink(output);await intact();
});

test('changed packets, presentation timestamps or decoded PCM fail closed and release the stage',async t=>{
 const ctx=await fixture(t,{rate:48000});if(!ctx)return;
 const execute=media.run;
 let mode;
 t.mock.method(media,'run',async(args,...rest)=>{
  const result=await execute(args,...rest);
  if(!args.some(arg=>String(arg).endsWith('part.mp4'))||args.includes('-n')||
     args.includes('pcm_f32le')!==(mode==='pcm'))return result;
  const report=result.data.toString();
  const altered=mode==='pts'?report.replace(/^(0,\s*-?\d+,\s*)-?\d+,/m,'$19999,'):
   report.replace(mode==='pcm'?/^(1,.*?,\s*)([a-f0-9]{64})/m:/^(0,.*?,\s*)([a-f0-9]{64})/m,
    (_,prefix)=>prefix+'0'.repeat(64));
  assert.notEqual(altered,report);
  return {...result,data:Buffer.from(altered)};
 });
 for(mode of ['packet','pts','pcm']){
  await assert.rejects(ctx.run(),mode==='pcm'?/Gedecodeerde controle/:/Pakketten of tijdcodes/);
  await ctx.intact();
 }
});
