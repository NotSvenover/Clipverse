'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {acceleratedArgs,decode}=require('../lib/media-av1');
const request={file:'C:\\local\\sample.mp4',start:5,length:10,width:384,height:224,aux:'a.raw',info:{
 format:'video/mp4',startTime:0,sar:1,duration:25,canRemux:false,needsProxy:false,
 width:3840,height:2160,fps:59.94,
 streams:{video:0,videoCount:1,audioCount:1,subtitleCount:0,attachedPictures:0}
}};
const args=['-ss','5','-i',request.file,'-t','10','-vf','fps=1,scale=64:36','-pix_fmt','gray','-an','-f','rawvideo',request.aux,
 '-t','10','-vf','fps=1:start_time=0,scale=384:224','-pix_fmt','bgr24','-an','-f','rawvideo','pipe:1'];
test('only probed progressive 1080p Twitch analysis can use the bundled H.264 decoder',async()=>{
 const {archiveVerified,record,eligible}=require('../lib/media-av1');
 const h={...request,archive:true,info:{...request.info,canRemux:true,width:1920,height:1080}};
 assert.equal(eligible(h),false);
 const fast=acceleratedArgs(args,h,'balanced',{});
 assert.equal(fast[7],'h264');
 assert.equal(fast.filter(x=>x.startsWith('fps=')&&x.includes('hwdownload,format=nv12')).length,2);
 for(const change of [{archive:false},{start:.5},{info:{...h.info,canRemux:false}},
  {info:{...h.info,streams:{...h.info.streams,videoCount:2}}},{width:768}]){
  assert.equal(acceleratedArgs(args,{...h,...change},'balanced',{}),undefined);
 }
 for(const env of [{CLIPVERSE_CPU_ONLY:'1'},{CLIPVERSE_NVDEC:'0'}])
  assert.equal(acceleratedArgs(args,h,'balanced',env),undefined);
 assert.equal(acceleratedArgs(args,h,'eco',{}),undefined);
 assert.equal(!!await archiveVerified(h,async()=>structuredClone(h.info)),false);
 const video='h264 (High) (avc1), yuv420p(tv, bt709, progressive), 1920x1080';
 for(const [text,side] of [[video,'displaymatrix'],[video,'HDR'],[video.replace('709','2020'),''],[video.replace('progressive','top first'),'']]){
  record(h.info,h.file,text,side,'');
  assert.equal(await archiveVerified(h,assert.fail),false);
 }
 const restored=structuredClone(h);
 assert.equal(await archiveVerified(restored,async file=>{
  record(h.info,file,video,video,'');
  return h.info;
 }),true);
 assert.equal(await archiveVerified(restored,assert.fail),true);
 await assert.rejects(archiveVerified({...restored,file:'C:\\local\\next.mp4'},async()=>{
  throw Object.assign(Error('no space'),{code:'ENOSPC'});
 }),/no space/);
});
test('AV1 NVDEC is restricted to offline 1 Hz UHD analysis and copies after the sampling step',()=>{
 const original=args.slice();
 const fast=acceleratedArgs(args,request,'balanced',{});
 assert.deepEqual(fast.slice(0,10),['-ss','5','-hwaccel','cuda','-hwaccel_output_format','cuda','-c:v','av1','-i',request.file]);
 assert.deepEqual(fast.filter(x=>x.startsWith('fps=')),[
  'fps=1,hwdownload,format=nv12,format=yuv420p,scale=64:36',
  'fps=1:start_time=0,hwdownload,format=nv12,format=yuv420p,scale=384:224'
 ]);
 assert.deepEqual(args,original);
 for(const env of [{CLIPVERSE_CPU_ONLY:'1'},{CLIPVERSE_NVDEC:'0'}])assert.equal(acceleratedArgs(args,request,'balanced',env),undefined);
 for(const mode of [undefined,'eco','random'])assert.equal(acceleratedArgs(args,request,mode,{}),undefined);
 for(const info of [{width:1280},{fps:120},{height:2176},{startTime:.01},{sar:.99}])
  assert.equal(acceleratedArgs(args,{...request,info:{...request.info,...info}},'performance',{}),undefined);
 for(const changed of [args.slice(1),[...args,'other.mp4'],args.map(x=>x.replace('fps=1','fps=4'))])
  assert.equal(acceleratedArgs(changed,request,'quality',{}),undefined);
});
test('failed or incomplete hardware streams are cleaned before CPU retry and the binary is rechecked',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'cvnvtest-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const aux=path.join(dir,'grey.raw'),r={...request,aux};
 for(const fail of ['driver','short-rgb','short-grey','absent','replaced','both','valid']){
  const calls=[];
  const data=Buffer.alloc(10*r.width*r.height*3),gray=Buffer.alloc(10*64*36);
  const out=await decode(r,null,async binary=>{
   calls.push(binary?'cpu':'bundled');
   assert.equal(fs.existsSync(aux),false);
   fs.writeFileSync(aux,gray);
   if(binary&&fail==='both')throw Error('CPU unavailable');
   return {data};
  },async()=>{
   calls.push('verify');
   return fail==='absent'||fail==='replaced'&&calls.length>1?undefined:'trusted';
  },async binary=>{
   assert.equal(binary,'trusted');
   calls.push('gpu');
   fs.writeFileSync(aux,fail==='short-grey'?gray.subarray(1):gray);
   if(['driver','both','replaced'].includes(fail))throw Error('No device');
   return {data:fail==='short-rgb'?data.subarray(1):data};
  });
  assert.equal(out.data,data);
  assert.deepEqual(calls,fail==='valid'?['verify','gpu']:fail==='absent'?['verify','bundled']:
    ['verify','gpu','verify',...(fail==='replaced'?['bundled']:fail==='both'?['cpu','bundled']:['cpu'])]);
  fs.unlinkSync(aux);
 }
});
test('cancellation and storage failures do not cause a second decode',async()=>{
 for(const code of ['CLIPVERSE_STORAGE','ENOSPC','EDQUOT','abort']){
  const cancel=new AbortController(),cause=Object.assign(Error(code),{code});
  let retries=0;
  await assert.rejects(decode({...request,signal:cancel.signal},null,()=>retries++,async()=>'binary',async()=>{
   if(code==='abort')cancel.abort(cause);
   throw cause;
  }),err=>err===cause);
  assert.equal(retries,0);
 }
});
