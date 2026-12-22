const test=require('node:test');
const assert=require('node:assert/strict');
const {classify,detect,brokenScene}=require('../lib/inset-video');
const {profile,suggest}=require('../lib/reference-timing');
const {chooseBounds}=require('../lib/highlights');
function sample(left,right){
 const frame=Buffer.alloc(384*224*3);
 for(let y=0;y<224;y++)frame.fill(158,3*(y*384+left),3*(y*384+right));
 for(let y=132;y<224;y++)frame.fill(90,y*384*3,(y*384+118)*3);
 return {inset:classify(frame,0,384,224)};
}
test('centered portrait retains both sides despite a corner camera',()=>{
 const samples=Array(20).fill(sample(131,253));
 const box=detect(samples);
 assert.ok(Math.abs(box.x-131/384)<.01&&Math.abs(box.w-122/384)<.01);
 assert.equal(brokenScene(samples),false);
 assert.equal(detect(Array(10).fill(sample(0,384))),null);
 assert.equal(detect(Array(10).fill(sample(0,0))),null);
 assert.equal(detect(Array(10).fill(sample(180,320))),null);
});
test('black intro and switch to unrelated wide shot invalidate a fixed crop',()=>{
 const phone=Array(10).fill(sample(131,253)),wide=sample(0,384);
 assert.ok(brokenScene([sample(0,0),...phone]));
 assert.ok(brokenScene([...phone,wide,wide]));
 assert.equal(brokenScene([wide,...Array(9).fill(wide)]),false);
});
test('view ranks use independent channel baselines and creator aliases',()=>{
 const a=profile('Jynxzi');
 assert.equal(a.count,102);
 assert.deepEqual(profile('@caseoh_'),profile('CaseOh'));
 assert.ok(a.quick<a.dialogue&&a.dialogue<a.story);
 assert.notEqual(suggest(a,2,false,false,18),suggest(profile('Clix'),2,false,false,18));
 const data={'yt/a':[[12,1],[19,4],[25,7]],'tt/b':[[17,400],[21,200]]};
 const before=profile('a',data);
 data['yt/a'].forEach(r=>r[1]*=1000000);
 assert.deepEqual(profile('a',data),before);
});
test('reference affects real cut lengths while fixed duration options remain intact',()=>{
 const track=Array(80).fill(.05);
 const choose=(who,range)=>chooseBounds(35,[],80,60,track,track,range,0,profile(who));
 const a=choose('Jynxzi','story'),b=choose('Clix','story');
 assert.notEqual(a.end-a.start,b.end-b.start);
 assert.equal(a.timingBasis.count,102);
 assert.deepEqual(choose('Jynxzi','15-30'),choose('Clix','15-30'));
});
test('automatic count uses strong distinct moments and can return none',()=>{
 const {shortlist}=require('../lib/reference-timing'),{duplicate}=require('../lib/highlights');
 const clips=[91,90,88,84,66,50].map((score,i)=>({start:i*12,end:i*12+11,peak:i*12+5,score}));
 clips[1].start=8;
 assert.deepEqual(shortlist(clips,duplicate).map(c=>c.score),[91,88,84]);
 assert.deepEqual(shortlist(clips.slice(-1),duplicate),[]);
 assert.equal(shortlist(clips.slice(4),duplicate).length,1);
});
test('automatic Twitch selection adapts to votes and relative audience while fixed counts remain available',()=>{
 const {cluster}=require('../lib/radar');
 const vod={id:'123'};
 const clips=[1000,700,400,40,25,5].map((view_count,i)=>({view_count,video_id:vod.id,vod_offset:200*i,duration:20,title:'match'}));
 assert.equal(cluster(clips,vod,'auto').length,3);
 assert.equal(cluster([...clips,{...clips.at(-1),vod_offset:1001}],vod,'auto').length,4);
 assert.equal(cluster(clips,vod,2).length,2);
 assert.deepEqual(cluster([],vod,'auto'),[]);
});
