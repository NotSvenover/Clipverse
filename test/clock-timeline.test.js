'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {clockLayers,endingReplay,observe}=require('../lib/clock-timeline');
const {contextTiming,contextPose}=require('../lib/short-captions');
function part(...pairs){
 return {duration:pairs.length,samples:pairs.flatMap(pair=>Array(30).fill(pair))};
}
test('dual clocks hold during the other turn, jump only on a cut and finish before the result',()=>{
 const layers=clockLayers([
  part(['0:35','1:25'],['0:34','1:25'],['0:34','1:24']),
  part(['0:21','1:18'],['0:21','1:17'])
 ],'PLAYER');
 const at=t=>layers.filter(l=>contextPose(contextTiming(l),t)).map(l=>l.text);
 assert.deepEqual(at(0),['0:35','1:25']);
 assert.deepEqual(at(1),['0:34','1:25']);
 assert.deepEqual(at(2.99),['0:34','1:24']);
 assert.deepEqual(at(3),['0:21','1:18']);
 assert.deepEqual(at(4.99),['0:21','1:17']);
 assert.deepEqual(at(5),[]);
 assert.ok(layers.every(l=>l.motion==='none'&&l.editorial_reason==='game_clock'));
});
test('omit an unreliable near clock, never extrapolate a hidden or implausible far clock',()=>{
 assert.equal(clockLayers([part(['0:35',null],['0:34','1:10'])],'PLAYER').length,2);
 for(const value of [null,'0:36','0:32','0:35']){
  assert.equal(clockLayers([part(['0:35','1:10'],[value,'1:09'])],'PLAYER'),undefined);
 }
 assert.equal(clockLayers([part(['0:35']),part(['0:45'])],'PLAYER'),undefined);
 const glitch=part(['0:35'],['0:34']);
 glitch.samples[59]=['0:33'];
 assert.equal(clockLayers([glitch],'PLAYER'),undefined);
});
test('keep all observed seconds or use native footage when editor capacity is insufficient',()=>{
 const pairs=Array.from({length:26},(_,i)=>['0:'+(55-i),'1:'+(55-i)]);
 assert.equal(clockLayers([part(...pairs)],'PLAYER'),undefined);
 assert.equal(clockLayers([part(...pairs.slice(0,14))],'PLAYER').length,14);
});
test('the replay stays inside the verified board, with real time on the source and edit time on the layer',()=>{
 const clip={segments:[{start:1,end:6},{start:52,end:68}]},area={x:82,y:37,w:155,h:155};
 const [replay,label]=endingReplay(clip,area,63,66,[]);
 assert.equal(replay.at+replay.duration,21);
 assert.ok(replay.seek>=52&&replay.seek+replay.duration*replay.rate<63);
 assert.equal(replay.rate,.5);
 assert.ok(replay.mute&&replay.volume===0);
 assert.equal(replay.crop.width,replay.crop.height);
 assert.deepEqual([label.text,label.at,label.duration],['REPLAY 0.5x',replay.at,replay.duration]);
 assert.equal(endingReplay(clip,area,63,68,[]),undefined);
 assert.equal(endingReplay(clip,area,66.8,67,[]),undefined);
 assert.equal(endingReplay(clip,area,63,66,Array(23)),undefined);
});
test('unknown layouts, bad samples and a cancelled read never produce synthetic time',async()=>{
 const clip={segments:[{start:10,end:15}]},area={x:82,y:37,w:155,h:155};
 const source={media:{width:1920,height:1080}};
 assert.equal(await observe(clip,{media:{width:1280,height:720}},area,13,assert.fail),undefined);
 assert.equal(await observe(clip,source,area,13,async()=>({data:Buffer.alloc(10)})),undefined);
 await assert.rejects(observe(clip,source,area,13,assert.fail,AbortSignal.abort()),{name:'AbortError'});
});
