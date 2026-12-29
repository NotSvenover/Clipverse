'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const {createHash}=require('node:crypto');
const media=require('../lib/media');
const {identity}=require('../lib/archive-file');
const {assemble}=require('../lib/callback-media');

async function fixture(t,transport=false){
 try{await fs.access(media.ffmpeg)}catch{t.skip('Local FFmpeg is unavailable');return}
 const root=path.join(__dirname,'..','test-output');
 await fs.mkdir(root,{recursive:true});
 const dir=await fs.mkdtemp(path.join(root,'callback-media-'));
 const restore=media.configure({threads:()=>1});
 const at=name=>path.join(dir,name);
 const original=at('original.mp4'),output=at('joined.mp4');
 t.after(async()=>{
  restore();
  for(const name of ['original.mp4','joined.mp4','0.mp4','1.mp4','2.mp4','wrong.mp4','piece.ts']){
   await fs.rm(at(name),{force:true});
  }
  await fs.rmdir(dir);
 });
 const run=(args,generated)=>media.run(args,undefined,undefined,dir,undefined,generated);
 await run(['-n','-f','lavfi','-i','testsrc2=size=128x72:rate=60:duration=21.12',
  '-f','lavfi','-i','aevalsrc=0.16*sin(2*PI*(430*t+8*t*t))|0.1*sin(2*PI*(190*t+12*t*t)):s=48000:d=21.12',
  '-c:v','libx264','-preset','veryfast','-g','120','-sc_threshold','0','-bf','3','-c:a','aac','-b:a','160k',original],true);
 const windows=[];
 async function source(file,i){
  const info=await media.probe(file);
  const sha256=createHash('sha256').update(await fs.readFile(file)).digest('hex');
  const stamp=identity(await fs.stat(file),sha256);
  const origin=2600+i*6;
  return {file,sha256,media:info,radar:{vod:'123456789',streamId:'1234',format:'1080p60',group:0,
   origin,mediaEnd:origin+info.duration,identity:stamp}};
 }
 const tracks=['-map','0:V:0','-map','0:a:0','-c','copy'];
 for(let i=0;i<3;i++){
  const file=at(i+'.mp4');
  const input=['-ss',String(i*6),'-i',original,'-t','10.11',...tracks];
  if(transport){
   await run(['-y',...input,'-f','mpegts',at('piece.ts')]);
   await run(['-n','-f','mpegts','-i',at('piece.ts'),...tracks,file],['mpegts']);
  }else await run(['-n',...input,'-avoid_negative_ts','disabled','-movie_timescale','1000000','-use_editlist','1',file]);
  windows.push(await source(file,i));
 }
 const pieces=windows.map((source,i)=>({source,start:[1.5,2.3,1.1][i],end:[8.3,7.1,7.7][i]}));
 const join=(p=pieces,signal,check)=>assemble(p,output,signal,check);
 return {windows,pieces,join,source,run,at,dir,original,output};
}

test('three windows keep every decoded frame and both audio channels across both GOP joins',async t=>{
 const ctx=await fixture(t);if(!ctx)return;
 const {join,output,run,original,windows,dir}=ctx;
 const checks=[];
 const info=await join(undefined,undefined,n=>checks.push(n));
 assert.equal(info.startTime,0);
 assert.ok(info.audio&&info.duration>=18.2&&info.duration<18.3);
 assert.ok(checks.some(n=>n>0));
 const decode=async (input,seek)=>(await run(['-ss',String(seek),'-i',input,'-t','4',
  '-map','0:V:0','-map','0:a:0','-fps_mode','passthrough','-c:a','pcm_f32le','-f','streamhash','pipe:1'])).data;
 // The nominal cuts are at 8.3 and 13.1. The actual splice uses the preceding
 // shared random-access packet and a separate, earlier AAC packet.
 for(const at of [6,10]){
  assert.deepEqual(await decode(output,at-1.5),await decode(original,at));
 }
 for(const s of windows)assert.deepEqual(identity(await fs.stat(s.file),s.sha256),s.radar.identity);
 assert.deepEqual((await fs.readdir(dir)).sort(),['0.mp4','1.mp4','2.mp4','joined.mp4','original.mp4']);
});

test('transport remux with independent AAC offsets supports fractional handles and real edges',async t=>{
 const ctx=await fixture(t,true);if(!ctx)return;
 const {join,pieces,output}=ctx;
 pieces[0].start=1.37;
 const info=await join();
 assert.ok(info.duration>=18.33&&info.duration<18.43);
 await fs.unlink(output);
 pieces[0].start=0;
 pieces[1].start=2;pieces[0].end=8;
 pieces[2].start=2;pieces[1].end=8;
 pieces[2].end=9.1;
 const full=await join();
 assert.ok(full.duration>=21.1&&full.duration<21.2);
});

test('gaps, substituted tracks, ambiguous sources and file replacements fail without publishing',async t=>{
 const ctx=await fixture(t);if(!ctx)return;
 const {join,pieces,windows,source,run,at,output}=ctx;
 const [a,b,c]=pieces;
 await assert.rejects(join([a,{...b,start:b.start+.1},c]));
 await assert.rejects(join([a,{...b,end:b.source.media.duration+.01},c]));
 await assert.rejects(join([a,c]));
 const change=async patch=>assert.rejects(join([a,{...b,source:{...b.source,...patch}},c]));
 await change({media:{...b.source.media,streams:{...b.source.media.streams,audioCount:2}}});
 await change({radar:{...b.source.radar,group:1}});
 await change({radar:{...b.source.radar,identity:null}});
 // A valid 48 kHz stereo track from the wrong six seconds cannot stand in
 // for the original, even when the picture and stored file proof agree.
 await run(['-n','-i',windows[1].file,'-i',windows[0].file,'-map','0:V:0','-map','1:a:0','-c','copy',at('wrong.mp4')]);
 await assert.rejects(join([a,{...b,source:await source(at('wrong.mp4'),1)},c]),/overlap/);
 await fs.appendFile(windows[1].file,'changed');
 await assert.rejects(join(),/gewijzigd/);
 await assert.rejects(fs.access(output),{code:'ENOENT'});
});

test('a late abort, storage refusal, damaged output or competing writer never clobbers the target',async t=>{
 const ctx=await fixture(t);if(!ctx)return;
 const {join,output,dir}=ctx;
 const originalFiles=await fs.readdir(dir);
 await assert.rejects(join(undefined,AbortSignal.abort()),{name:'AbortError'});
 await assert.rejects(join(undefined,undefined,()=>{throw Object.assign(Error('space'),{code:'CLIPVERSE_STORAGE'})}),
  {code:'CLIPVERSE_STORAGE'});
 const call=media.run,controller=new AbortController();
 let mode='cancel';
 t.mock.method(media,'run',async(args,...rest)=>{
  const result=await call(args,...rest);
  if(!args.includes('framehash')||!args.some(a=>a.endsWith('source.mp4')))return result;
  if(mode==='cancel')controller.abort();
  if(mode==='replacement')await fs.appendFile(args[args.indexOf('-i')+1],'changed');
  if(mode==='packet'){
   const data=result.data.toString().replace(/^(1,.*?,\s*)([a-f0-9]{64})/m,(_,prefix)=>prefix+'0'.repeat(64));
   assert.notEqual(data,result.data.toString());
   return {...result,data:Buffer.from(data)};
  }
  if(mode==='exists')await fs.writeFile(output,'external',{flag:'wx'});
  return result;
 });
 await assert.rejects(join(undefined,controller.signal),{name:'AbortError'});
 mode='packet';
 await assert.rejects(join(),/pakketten/);
 mode='replacement';
 await assert.rejects(join(),/gewijzigd/);
 assert.deepEqual(await fs.readdir(dir),originalFiles);
 mode='exists';
 await assert.rejects(join(),{code:'EEXIST'});
 await assert.rejects(join(),{code:'EEXIST'});
 assert.equal(await fs.readFile(output,'utf8'),'external');
});
