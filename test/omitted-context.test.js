'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {inspectTimeline}=require('../lib/preflight');
const {missingContext}=require('../lib/omitted-context');
function row(start,end,text,language='en'){
 const tokens=text.split(' '),step=(end-start)/tokens.length;
 return {text,start,end,language,timing:'aligned',quality:.96,
  words:tokens.map((text,i)=>({text,start:start+i*step,end:start+(i+.95)*step}))};
}
const left={start:5,end:9},right={start:21,end:25};
function dialogue(){
 return [row(5,9,'The entire group was in the lobby.'),
  row(9,15,'Their coach brought them to the wrong airport.'),
  row(15,21,'The snow was falling very fast.'),
  row(21,25,'So we had to call another driver.')];
}
function inspect(rows,options={}){
 const {segments=[left,right],speed=1,audio=true,extra={},duration=8/speed}=options;
 const clip={captions:[],segments:[{start:0,end:25}],speed:2,export:{sourceSegments:segments,speed},...extra};
 return inspectTimeline(clip,{audio,duration},[],rows);
}
const notices=(rows,opts)=>inspect(rows,opts).findings.filter(r=>r.text.includes('uitleg'));
test('missing explanation uses delivered speed and order, with two seconds of listening context',()=>{
 const rows=dialogue(),copy=structuredClone(rows);
 for(const speed of [1,1.25,2,.5]){
  const findings=notices(rows,{speed,extra:{hideCaptions:true}});
  assert.equal(findings.length,1);const [r]=findings;
  assert.equal(r.check,'ending');
  assert.equal(r.start,4/speed-2);
  assert.equal(r.end,4/speed+2);
  assert.ok(r.text.includes((4/speed).toString().replace('.',',')+' s'));
  assert.doesNotMatch(JSON.stringify(findings),/coach|airport|driver/);
 }
 assert.deepEqual(rows,copy);
});
test('a causal explanation may span two cues and can also be Dutch',()=>{
 let rows=dialogue();
 rows[1]=row(9,15,'It turned out');
 rows[2]=row(15,21,'all our tickets were for tomorrow.');
 assert.equal(notices(rows).length,1);
 rows=[row(5,9,'De tas lag daar.','nl'),row(9,15,'Ze kwam erachter dat het ticket nog','nl'),
  row(15,21,'in de kamer lag.','nl'),row(21,25,'Dus ging ik direct terug.','nl')];
 assert.equal(notices(rows).length,1);
});
test('silence, routine edits, short cuts and switching topics are not a missing cause',()=>{
 const rows=dialogue();
 for(const x of [undefined,[],[rows[0],rows[3]],rows.slice(0,3)])assert.deepEqual(notices(x),[]);
 for(const [i,t] of [[0,'Great.'],[1,'It was a very windy day today.'],[2,'Anyway, next question.'],[3,'They have a garden.']]){
  const copy=dialogue();copy[i]=row(copy[i].start,copy[i].end,t);
  assert.deepEqual(notices(copy),[],t);
 }
 for(const segments of [[right,left],[left],[left,{start:10,end:15}],[left,{start:80,end:90}]])
  assert.deepEqual(notices(rows,{segments}),[]);
 assert.deepEqual(notices(rows,{audio:false}),[]);
 assert.deepEqual(notices(rows,{duration:3}),[]);
 assert.deepEqual(missingContext([left,right],rows,0,9),[]);
});
test('a cutaway already played at the start or later is not missing',()=>{
 const story=dialogue(),intro={start:9,end:15};
 assert.deepEqual(notices(story,{segments:[intro,left,right],duration:14}),[]);
 assert.deepEqual(notices(story,{segments:[left,right,intro],duration:14}),[]);
 assert.deepEqual(notices(story,{segments:[left,{start:9,end:21},right],duration:20}),[]);
});
test('missing coverage, unverifiable cuts and uncertain words remain unscored',()=>{
 for(const delta of [{chapterStart:true},{chapterEnd:true},{manual:true},{blocked:true},{quality:.6},{timing:'estimated'},
  {sparse:true},{privacyReview:true},{language:'nl'},{sensitive:true},{words:[]},{words:[null]}]){
  const rows=dialogue();Object.assign(rows[1],delta);
  assert.deepEqual(missingContext([left,right],rows,1,8),[]);
 }
 const rows=dialogue();rows[1].words[4].estimated=true;
 assert.deepEqual(notices(rows),[]);
 assert.deepEqual(notices(dialogue(),{extra:{sensitive:true}}),[]);
});
test('no discarded credential, private words or source times escape the review',()=>{
 const rows=dialogue();
 rows[1]=row(9,15,'Their coach showed them the private login code 477198.');
 const result=inspect(rows);
 assert.doesNotMatch(JSON.stringify(result.findings),/477198|private login/);
 assert.equal(notices(rows).length,0);
 rows[1]=row(9,19,'They found my house online and they shared it in the lobby.');
 rows[2]=row(19,21,'Then they waited.');
 const summary=inspect(rows);
 assert.equal(notices(rows).length,1);
 assert.doesNotMatch(JSON.stringify(summary.findings),/house|lobby|online|19 s/);
 const kept=inspect(rows,{segments:[{start:5,end:20},right],duration:19});
 assert.equal(kept.privacyReview,true);
 assert.ok(kept.findings.some(r=>r.check==='context'));
});
