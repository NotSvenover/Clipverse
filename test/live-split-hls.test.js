'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http');
const {execFileSync}=require('node:child_process');
const {ffmpeg}=require('../lib/media');
const {capture}=require('../lib/ingest');

test('one local HLS demuxer keeps a video flash and a separate audio cue aligned',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'cv-split-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:3}));
 const run=args=>execFileSync(ffmpeg,['-hide_banner','-nostdin','-v','error','-threads','1','-filter_threads','1',...args],
  {cwd:dir,windowsHide:true,timeout:10000});
 for(const track of ['audio','video']){
  const picture=track==='video';
  run(['-f','lavfi','-i',picture?'color=black:size=64x64:rate=10':'sine=frequency=617:sample_rate=48000',
   '-t','8',...(picture?['-vf',"drawbox=c=white:t=fill:enable='gte(t,4)'",'-c:v','libx264','-preset','ultrafast','-threads','1','-g','20','-bf','0']:
    ['-af',"volume=0:enable='lt(t,4)'",'-c:a','aac']),
   '-hls_time','2','-hls_list_size','0',track+'.m3u8']);
 }
 const calls=[];
 const server=http.createServer((req,res)=>{
  const file=req.url.slice(1).split('?')[0];
  if(!/^(?:audio|video)(?:\.m3u8|\d+\.ts)$/.test(file))return res.writeHead(404).end();
  calls.push(file);
  res.writeHead(200,{'Content-Type':file.endsWith('.m3u8')?'application/vnd.apple.mpegurl':'video/mp2t'})
   .end(fs.readFileSync(path.join(dir,file)));
 });
 t.after(()=>{server.closeAllConnections();server.close()});
 await new Promise((ok,fail)=>server.once('error',fail).listen(0,'127.0.0.1',ok));
 const base='http://127.0.0.1:'+server.address().port+'/';
 const url=track=>base+track+'.m3u8?private='+'x'.repeat(1200);
 const raw={url:url('video'),splitAudioUrl:url('audio'),protocol:'m3u8_native',tbr:7300,http_headers:{'User-Agent':'Fixture'}};
 let snapshot,origin;
 const timeline={append(){},sourceClock:{observe:ms=>{origin=ms}}};
 assert.ok(await capture(raw,dir,AbortSignal.timeout(10000),null,file=>{snapshot=file},3,10,{timeline}));
 assert.ok(Number.isFinite(origin));assert.ok(snapshot);
 assert.deepEqual(calls.filter(file=>file.endsWith('m3u8')).sort(),['audio.m3u8','video.m3u8']);
 const frames=run(['-i',snapshot,'-map','0:v','-vf','scale=1:1','-pix_fmt','gray','-f','rawvideo','pipe:1']);
 const pcm=run(['-i',snapshot,'-map','0:a','-ac','1','-ar','8000','-f','s16le','pipe:1']);
 const flash=frames.findIndex(x=>x>200)/10;
 let pos=0;
 while(pos<pcm.length&&Math.abs(pcm.readInt16LE(pos))<500)pos+=2;
 const tone=pos/16000;
 assert.ok(Math.abs(flash-4)<.15&&Math.abs(tone-flash)<.12,JSON.stringify({flash,tone}));
 assert.doesNotMatch(fs.readFileSync(path.join(dir,'window.ffconcat'),'utf8'),/private/);
 await assert.rejects(capture({...raw,splitAudioUrl:'file:///audio'},dir,new AbortController().signal),/HLS/);
});
