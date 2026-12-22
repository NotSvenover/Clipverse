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
test('Gameplay requires sustained action and tail, rewards a timed response',()=>{
 const {gameplayMoments}=require('../lib/stream-review');
 const pick={start:0,end:15,peak:8,score:85};
 const still=Array(15).fill(.006);
 still[8]=.4;
 assert.deepEqual(gameplayMoments([pick],still),[]);
 const action=Array(15).fill(.06);
 assert.deepEqual(gameplayMoments([{...pick,end:9}],action),[]);
 const ranked=gameplayMoments([pick,{...pick,evidence:[{role:'Vervolg',time:309}]}],action,0,300);
 assert.equal(ranked.length,2);
 assert.ok(ranked[0].score>ranked[1].score);
});
test('HypeVault puts the facecam above the game and preserves explicit legacy order',()=>{
 const {studioOptions}=require('../lib/editor');
 const hv=require('../lib/short-presets').presetSettings('viral-streamer');
 assert.equal(studioOptions(hv,{}).gameTop,false);
 assert.equal(studioOptions({...hv,gameTop:true},{}).gameTop,true);
 assert.equal(studioOptions({},{}).gameTop,false);
 assert.equal(studioOptions({gameZoom:3,gameFocus:-1},{}).gameZoom,2);
});
