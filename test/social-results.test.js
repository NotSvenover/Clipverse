const test=require('node:test');
const assert=require('node:assert/strict');
const {feedback}=require('../lib/social-results');
const {build,linkReports}=require('../lib/learning');
const rows=Array.from({length:6},(_,i)=>({platform:'tiktok',comparable:true,views:500,seconds:i<3?10:44,likes:i<3?3:12,shares:1,saves:0,comments:1}));
test('Use social evidence only as a limited ranking signal',()=>{
 const score=build([],[],rows);
 assert.equal(score(44,false),1);
 assert.equal(score(11,true),0);
 assert.equal(score.samples,0);
 assert.deepEqual(score.engagement.rates,[10,28]);
 for(const patch of [{views:299},{platform:'youtube'},{saves:undefined},{comparable:false}]){
  assert.equal(feedback([...rows.slice(0,5),{...rows[5],...patch}]).preferred,null);
 }
 assert.equal(feedback(rows.map((r,i)=>({...r,likes:i===0?300:4}))).preferred,null);
});
test('Link only unambiguous platform IDs with a valid export and respect unlink',()=>{
 const r={platform:'youtube',video:'123456789ab'},k={platform:'YouTube',videoId:r.video,clip:'a',status:'studio'};
 const clips=[{id:'a',revision:2,export:{revision:2,media:{duration:21}}}];
 assert.equal(linkReports([r],[k],clips)[0].seconds,21);
 for(const calendar of [[k,k],[{...k,platform:'TikTok'}],[{...k,videoId:'123456789ac'}]])assert.equal(linkReports([r],calendar,clips)[0].clipId,undefined);
 assert.equal(linkReports([{...r,unlinked:true}],[k],clips)[0].clipId,undefined);
});
