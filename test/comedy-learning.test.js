const test=require('node:test');
const assert=require('node:assert/strict');
const {tune}=require('../lib/comedy');
const {build,validate}=require('../lib/learning');
const {reportRows}=require('../public/learning');
test('title uses only the first three seconds, including partial ASR segments',()=>{
 const {headline}=require('../lib/radar');
 assert.equal(headline([{start:0,end:2,text:'Should we leak the statement?'}],0,18,'',''),'');
 const first={start:15,end:17,text:'Why you guys laughing?'};
 const late={start:21,end:23,text:'You only have one chair!'};
 assert.equal(headline([first,late],15,29,'The chair is broken','Sam'),'Why are they laughing?');
 assert.equal(headline([late],15,29,'The chair is broken','Sam'),'');
 assert.equal(headline([{...first,end:21,text:'I had to hit the scale.'}],15,29,'',''),'');
 assert.equal(headline([{...first,end:21,words:[{text:'hit the scale',start:16,end:17},{text:'185 pounds',start:18,end:21}]}],15,29,'',''),'Time to weigh in');
});
test('shared shot protects off-centre faces and rejects sparse detection',()=>{
 const {sharedBox}=require('../lib/short-video');
 const frames=Array(10).fill({faces:[{x:.32,h:.2,w:.07,score:.9},{x:.65,h:.2,w:.08,score:.9}]});
 const box=sharedBox(frames,16/9);
 assert.ok(box.x<.25&&box.x+box.w>.73);
 assert.equal(sharedBox([...frames,...Array(6).fill({faces:[]})],16/9),undefined);
});
const pick={start:1,end:20,peak:13,score:62};
const input={offset:90,model:build([]),levels:Array(20).fill(.001),visuals:Array(20).fill(.01),
 segments:[{start:1,end:4,text:'My move.'},{start:10,end:13,text:'You look like a fish!'}]};
test('quiet gap trimmed in source time, with handles and editable reaction',()=>{
 assert.deepEqual(tune(pick,input).segments,[{start:91,end:94.8},{start:99.45,end:110}]);
 for(const x of [{visuals:Array(20).fill(.3)},{levels:[]},{laughs:[{time:7,score:.2}]},{segments:[{...input.segments[0],text:'Really?'},input.segments[1]]}])
  assert.equal(tune(pick,{...input,...x}).segments,undefined);
 assert.equal(tune({...pick,peak:7},input).segments,undefined);
});
test('laughter after speech, no bonus for isolated noise or unresolved setup',()=>{
 const hit={time:13,score:.7};
 assert.equal(tune(pick,{...input,laughs:[hit]}).score,62);
 assert.ok(tune(pick,{...input,laughs:[hit,{time:13.5,score:.5}]}).score>62);
 assert.ok(tune(pick,{...input,segments:[{start:12,end:15,text:'Guess what happens next!'}]}).unresolved);
});
test('learning needs at least three examples on both sides within a platform',()=>{
 const clips=Array.from({length:6},(_,id)=>({id:String(id)}));
 const rows=clips.map((c,i)=>({clipId:c.id,platform:'youtube',seconds:i<3?10:25,percent:i<3?100:20,views:101,laugh:i<3}));
 const score=build(clips,rows);
 assert.equal(score(11,true),4);assert.equal(score(24,false),-4);
 for(const patch of [{platform:'tiktok'},{views:99},{clipId:'4'}])
  assert.equal(build(clips,[...rows.slice(0,5),{...rows[5],...patch}])(11,true),0);
});
test('CSV uses exact video IDs, separates loops from completions',()=>{
 const yt=reportRows('Video,Title,Views,Average percentage viewed (%)\nKaRMyu1tRCs,"Funny, title",123,137.23%')[0];
 assert.equal(validate(yt).percent,137.23);
 const tt=reportRows('Video ID;Video views;Watched full video (%)\n7722118064606694678;632;37,5%')[0];
 assert.equal(validate(tt).percent,37.5);assert.equal(tt.video,'7722118064606694678');
 assert.throws(()=>validate({...tt,percent:101}));
 assert.throws(()=>validate({...tt,views:null}));
});
