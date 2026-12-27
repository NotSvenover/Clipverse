'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {youtubeChannel,youtubeEntries}=require('../lib/ingest');
const {chooseBounds,sustainedStory}=require('../lib/highlights');
const {portraitTrack}=require('../lib/short-video');
test('YouTube Radar accepts handles and channel URLs only',()=>{
 for(const input of ['Jynxzi','@Jynxzi','https://www.youtube.com/@Jynxzi/live','https://youtube.com/@Jynxzi/videos'])assert.equal(youtubeChannel(input),'@Jynxzi');
 for(const input of ['https://youtube.com.evil.com/@Jynxzi','https://example.com','@foo/watch?v=123','../../bad',''])assert.throws(()=>youtubeChannel(input));
});
test('YouTube Radar separates uploads and completed streams and deduplicates entries',()=>{
 const video={duration:600,id:'abcdefghijk',view_count:54,title:'Example'};
 const replay={...video,id:'abcdefghij2',live_status:'was_live'};
 const list=[video,replay,video,{...video,id:'abcdefghij3',live_status:'is_live'},{...video,id:'abcdefghij4',availability:'private'},null];
 const rows=youtubeEntries(list,'videos');
 assert.equal(rows.length,1);assert.equal(rows[0].views,54);
 assert.deepEqual(youtubeEntries(list,'videos',new Set([rows[0].url])),[]);
 assert.equal(youtubeEntries(list,'streams')[0].url,'https://www.youtube.com/watch?v=abcdefghij2');
});
test('story keeps a distant setup and payoff only when there is sustained activity',()=>{
 const cues=Array.from({length:8},(_,i)=>({start:2+i*4,end:5.9+i*4,text:i?'This is a statement.':'Can he win?'}));
 const levels=Array(60).fill(0);
 const long=chooseBounds(27,cues,60,60,levels,levels,'story',2);
 assert.ok(long.start<=2&&long.end>=29.9&&long.end-long.start<=60);
 const sparse=cues.filter((_,i)=>i===0||i>4);
 assert.equal(sustainedStory(long,sparse,levels,levels),false);
 const short=chooseBounds(27,sparse,60,60,levels,levels,'story',2);
 assert.ok(short&&short.end-short.start<=20);
});
test('solo framing protects groups, small cameras and sudden changes',()=>{
 const single={faces:[{x:.38,y:.41,h:.34,w:.16,score:.95}]};
 const frames=Array(20).fill(single);
 assert.equal(portraitTrack(frames,16/9).tracking.points.length,20);
 for(const face of [{...single.faces[0],x:.88},{...single.faces[0],h:.09},{...single.faces[0],y:.9}])assert.equal(portraitTrack([...frames,{faces:[face]}],16/9),null);
 assert.equal(portraitTrack([...frames,{faces:[...single.faces,...single.faces]}],16/9),null);
});
test('standalone estimated outros need review, confirmed speech is retained',()=>{
 const {suspectOutro}=require('../lib/stream-review');
 const cue={text:'Thank you for watching!',timing:'estimated'};
 assert.equal(suspectOutro([cue],12),true);
 assert.equal(suspectOutro([{...cue,manual:true}],12),false);
 assert.equal(suspectOutro([cue,{...cue,text:'We did it!'}],12),false);
});
test('single decode keeps identical grayscale and face frame samples',async t=>{
 const fs=require('node:fs/promises'),path=require('node:path');
 const media=require('../lib/media'),faces=require('../lib/faces');
 try{await fs.access(media.ffmpeg)}catch{return t.skip('Local FFmpeg is unavailable')}
 const dir=await fs.mkdtemp(path.join(require('node:os').tmpdir(),'clipverse-frames-'));
 const file=path.join(dir,'sample.mp4');
 try{
  await media.run(['-f','lavfi','-i','testsrc2=size=320x180:rate=24:duration=5','-threads','1',file],undefined,undefined,undefined,undefined,true);
  const x=await faces.analysisFrames(file,{width:320,height:180},.3,3.8);
  for(const [filter,format,expected] of [['fps=1,scale=64:36','gray',x.frames],['fps=1:start_time=0,scale='+x.width+':'+x.height,'bgr24',x.data]]){
   const {data}=await media.run(['-ss','0.3','-i',file,'-t','3.8','-vf',filter,'-pix_fmt',format,'-an','-f','rawvideo','pipe:1']);
   assert.ok(data.length&&data.equals(expected));
  }
 }finally{await fs.rm(file,{force:true});await fs.rmdir(dir)}
});
test('a webcam in the first half of a recording does not crop a later group shot',()=>{
 const {scene}=require('../public/framing');
 const host={x:.15,y:.63,h:.19,score:.97};
 const samples=[...Array(20).fill({faces:[host]}),...Array(20).fill({faces:[host,{...host,x:.71}]})];
 assert.ok(scene(samples,16/9,0,20).hostCamera);
 assert.deepEqual(scene(samples,16/9,20,40),{groupScene:true,hostCamera:null});
});
test('adaptive timing keeps an active challenge through guesses and avoids padding a short exchange',()=>{
 const cues=Array.from({length:14},(_,i)=>({start:2+i*4,end:5.9+i*4,text:i===0?'If you win you get a million dollars.':i===11?'Do you want to decide?':'Step '+i+' is done.'}));
 const levels=Array(80).fill(.05);
 const long=chooseBounds(52,cues,80,60,levels,levels,'story',2);
 assert.ok(long&&long.start<=2&&long.end>=57.9&&long.end-long.start<=60);
 const short=chooseBounds(12,cues.slice(1,6),80,60,levels,levels,'story',2);
 assert.ok(short&&short.end-short.start>=12&&short.end-short.start<25);
});

test('low memory falls back to sequential reads even for a short scene',t=>{
 t.mock.method(require('node:os'),'freemem',()=>1024**3);
 const faces=require('../lib/faces');
 for(const wide of [false,true]){
  assert.equal(faces.sceneFrames('no-file-required',{width:480,height:270},.34,3.8,undefined,wide),null);
 }
});
test('joint scene read preserves face and header clocks with one decoder',async t=>{
 // Fix only the branch selection for this tiny fixture. Both streams are decoded for real.
 t.mock.method(require('node:os'),'freemem',()=>4*1024**3);
 const fs=require('node:fs/promises'),path=require('node:path');
 const media=require('../lib/media'),faces=require('../lib/faces');
 try{await fs.access(media.ffmpeg)}catch{return t.skip('Local FFmpeg is unavailable')}
 const dir=await fs.mkdtemp(path.join(require('node:os').tmpdir(),'clipverse-layout-'));
 const file=path.join(dir,'sample.mp4');
 try{
  await media.run(['-f','lavfi','-i','testsrc2=size=480x270:rate=30:duration=5','-threads','1',file],undefined,undefined,undefined,undefined,true);
  const info={width:480,height:270};
  assert.equal(faces.sceneFrames(file,info,0,999,undefined,true),null);
  for(const wide of [false,true]){
   const x=await faces.sceneFrames(file,info,.34,3.8,undefined,wide);
   assert.equal(x.fps,5);
   for(const [filter,format,expected] of [
    ['fps='+(wide?2:1)+',scale=320:180','rgb24',x.frames],
    ['fps=5:start_time=0,scale='+x.width+':'+x.height,'bgr24',x.data]
   ]){
    const {data}=await media.run(['-ss','0.34','-i',file,'-t','3.8','-vf',filter,'-pix_fmt',format,'-an','-f','rawvideo','pipe:1']);
    assert.ok(data.length&&data.equals(expected));
   }
  }
  const controller=new AbortController();
  controller.abort();
  await assert.rejects(faces.sceneFrames(file,info,.34,3.8,controller.signal,true));
 }finally{await fs.rm(file,{force:true});await fs.rmdir(dir)}
});
