const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const media=require('../lib/media');
const {capture}=require('../lib/ingest');
const {cleanCues,streamerTitle}=require('../lib/stream-review');

test('Estimated transcript can supply a short title, repeated ASR garbage cannot',()=>{
 const cues=[{start:1,end:2,text:'Wait, '.repeat(50)},{start:3,end:5,text:'Where are you at Marvin?',timing:'estimated',quality:.91}];
 assert.deepEqual(cleanCues(cues),[cues[1]]);
 assert.equal(streamerTitle(cues,0,6),cues[1].text);
 assert.equal(streamerTitle(cues,0,4),'');
 assert.equal(streamerTitle([{...cues[1],quality:.4}],0,6),'');
});

test('Timer drains completed segments while manual stop still cancels',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'cv-drain-'));
 t.after(()=>fs.rm(dir,{recursive:true,force:true}));
 const origin={url:'https://example.invalid/test.m3u8',protocol:'m3u8'};
 await media.run(['-f','lavfi','-i','color=blue:size=128x72:duration=1','-c:v','mpeg4',path.join(dir,'part-000000.mp4')],undefined,undefined,dir,undefined,true);
 await fs.writeFile(path.join(dir,'parts.csv'),'part-000000.mp4,0,1\n');
 const windows=[];
 const run=signal=>capture(origin,dir,signal,10,async(file,start,end,final)=>{
   assert.ok((await fs.stat(file)).size>0);
   windows.push([start,end,final]);
 },3,30,{recordingDeadline:AbortSignal.abort()});
 await assert.rejects(run(AbortSignal.abort()),{name:'AbortError'});
 await run(new AbortController().signal);
 assert.deepEqual(windows,[[0,1,true]]);
});