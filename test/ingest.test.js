const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const http=require('node:http');
const path=require('node:path');
const {capture,recognize}=require('../lib/ingest');
const media=require('../lib/media');

test('Herkent YouTube-links en Twitch-kanalen en VODs',()=>{
 assert.deepEqual(recognize('https://youtu.be/FlpstXNjImY?t=15'),{platform:'YouTube',kind:'video',url:'https://www.youtube.com/watch?v=FlpstXNjImY'});
 assert.equal(recognize('https://youtube.com/@NASA/streams').url,'https://www.youtube.com/@NASA/live');
 assert.equal(recognize('https://www.youtube.com/live/FlpstXNjImY').kind,'stream');
 assert.equal(recognize('https://twitch.tv/NASA').url,'https://www.twitch.tv/nasa');
 assert.equal(recognize('https://www.twitch.tv/videos/123456').kind,'vod');
 for(const url of ['file:///film.mp4','https://youtube.com.invalid/watch?v=FlpstXNjImY','https://user@twitch.tv/nasa','https://twitch.tv:81/nasa']){
  assert.throws(()=>recognize(url));
 }
});

test('Vangt lokale HLS op en levert een venster vóór het einde', {timeout:45000}, async()=>{
 const dir=await fs.mkdtemp(path.resolve('test-output','test-hls-'));
 const captureDir=path.join(dir,'capture');
 await fs.mkdir(captureDir);
 let ended=false, firstBeforeEnd=false;
 let server;
 try{
  await media.run(['-f','lavfi','-i','testsrc2=size=160x90:rate=15','-t','14','-c:v','libx264','-g','30','-sc_threshold','0','-f','hls','-hls_time','2','-hls_list_size','0','playlist.m3u8'],undefined,undefined,dir,undefined,true);
  const playlist=await fs.readFile(path.join(dir,'playlist.m3u8'),'utf8');
  const segments=playlist.match(/#EXTINF:[^\n]+\nplaylist\d+\.ts/g);
  const opened=Date.now();
  server=http.createServer(async(req,res)=>{
   if(req.url==='/playlist.m3u8')return res.end(playlist);
   if(req.url==='/live.m3u8'){
    const count=Math.min(segments.length,3+Math.floor((Date.now()-opened)/2500));
    ended=count===segments.length;
    return res.writeHead(200,{'Content-Type':'application/vnd.apple.mpegurl'}).end('#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:2\n#EXT-X-MEDIA-SEQUENCE:0\n'+segments.slice(0,count).join('\n')+'\n'+(ended?'#EXT-X-ENDLIST\n':''));
   }
   if(!/^\/playlist\d+\.ts$/.test(req.url))return res.writeHead(404).end();
   res.end(await fs.readFile(path.join(dir,req.url.slice(1))));
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const windows=[];
  await capture({url:'http://127.0.0.1:'+server.address().port+'/live.m3u8',protocol:'m3u8_native'},
   captureDir,AbortSignal.timeout(30000),20,async(snapshot,start,end)=>{
    if(!windows.length)firstBeforeEnd=!ended;
    const info=await media.probe(snapshot);
    windows.push({start,end,duration:info.duration});
    await fs.rm(snapshot,{force:true});
   },2,2);
  assert.ok(firstBeforeEnd);
  assert.ok(windows.length>1);
  assert.ok(windows.every(window=>window.end>window.start&&window.duration>0));
  assert.ok((await fs.readdir(captureDir)).filter(file=>file.endsWith('.mp4')).length<=4);

  const backlogDir=path.join(dir,'backlog');
  await fs.mkdir(backlogDir);
  let skipped=0, windowsProcessed=0;
  await capture({url:'http://127.0.0.1:'+server.address().port+'/playlist.m3u8',protocol:'m3u8_native'},
   backlogDir,AbortSignal.timeout(20000),null,async snapshot=>{
    windowsProcessed++;
    await fs.rm(snapshot,{force:true});
   },2,2,{bufferSeconds:()=>4,skipped:seconds=>{skipped+=seconds;}});
  assert.ok(skipped>0);
  assert.ok(windowsProcessed>0);
  const historyDir=path.join(dir,'history'),history=[];
  await fs.mkdir(historyDir);
  await capture({url:'http://127.0.0.1:'+server.address().port+'/playlist.m3u8',protocol:'m3u8_native'},
   historyDir,AbortSignal.timeout(20000),null,async(snapshot,start,end,final,prior)=>{
    history.push({start,end,prior,duration:(await media.probe(snapshot)).duration});
    await fs.rm(snapshot,{force:true});
   },2,2,{lookback:4});
  assert.equal(history[0].prior,0);
  assert.ok(history.some(w=>w.prior>0&&w.duration>history[0].duration));
 }finally{
  if(server)await new Promise(resolve=>server.close(resolve));
  await fs.rm(dir,{recursive:true,force:true});
 }
});
