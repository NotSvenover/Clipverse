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
test('Exclude personal shares across updated snapshots without subtracting twice',()=>{
 const {snapshot,organic}=require('../lib/social-results');
 const {measurement}=require('../lib/goals');
 const input={...rows[0],shares:3,ownShares:3,title:'Test',video:'1234567890123456789',ret3:44,ret10:19};
 const r=measurement(input);
 const folder=require('node:path').join(__dirname,'not-present');
 const latest=snapshot(folder,[{...r,at:1},{...r,at:2,shares:4,ownShares:undefined}]);
 assert.equal(latest.length,1);
 assert.equal(organic(latest[0]),1);
 assert.equal(organic(r),0);
 assert.equal(organic({...r,shares:1}),0);
 assert.throws(()=>measurement({...input,ownShares:4}));
 assert.throws(()=>measurement({...input,ret3:105}));
});
test('Opening pressure adapts from retention and rewards a clear prompt only with enough data',()=>{
 const group=rows.map(r=>({...r,studio:{ret:{3:40,10:25}}}));
 const prompt=[{start:10,end:12,text:'What happened here?'}];
 assert.equal(build([],[],group.slice(0,2))(12,true,prompt,10),0);
 assert.equal(build([],[],group)(12,true,prompt,10),2);
 assert.equal(build([],[],group)(12,true,prompt,5),-2);
 const strong=group.map(r=>({...r,studio:{ret:{3:75,10:47}}}));
 assert.equal(build([],[],strong)(12,true,prompt,10),0);
 assert.equal(feedback(group.map(r=>({...r,likes:4,saves:r.seconds<20?5:0}))).preferred,'short');
});
test('Select an answered question repeated after laughter, rejecting ordinary introductions and duplicate phrases',()=>{
 const {comedyPicks}=require('../lib/comedy-picks');
 const lines=['How are you?', 'I am good thanks.', 'I wanted to ask you something.', '', 'How are you?'].map((text,i)=>({text,start:2*i,end:2*i+1.4,laugh:!text}));
 const contrasts=require('../lib/contrast').contrasts;
 assert.equal(contrasts(lines,'Creator',20).length,1);
 assert.equal(contrasts(lines.filter(l=>!l.laugh),'Creator',20).length,0);
 const source={creator:'Creator',media:{duration:20}};
 for(const hits of [[],[{time:6,score:.8}],[{time:8.2,score:.1}],[{time:12,score:.9}]]){
  assert.equal(comedyPicks(source,[],hits,[],lines,()=>2).some(p=>p.dialogueContrast),false);
 }
 const reaction=[{time:8.4,score:.55}];
 const picks=comedyPicks(source,[],reaction,[],lines,()=>2);
 const selected=picks.find(p=>p.dialogueContrast);
 assert.ok(selected.score<80);
 assert.doesNotMatch(selected.hook,/twice|same question/);
 const rejected={...selected,review:'rejected',sourceId:'one',captions:[]};
 assert.equal(comedyPicks({...source,id:'one'},[],reaction,[rejected],lines,()=>2).length,0);
 assert.ok(comedyPicks({...source,id:'two'},[],reaction,[rejected],lines,()=>2).length);
 assert.equal(picks.find(p=>p.dialogueContrast).learningAdjustment,2);
 assert.equal(comedyPicks(source,[],reaction,[{captions:lines}],lines,()=>2).filter(p=>p.dialogueContrast).length,0);
});

test('comments and attributable follows have independent denominators',()=>{
 const data=feedback([{...rows[0],followers:7,studio:{gained:2}},rows[1]]);
 assert.equal(data.comments.perThousand,2);
 assert.equal(data.followers.perThousand,4);
 assert.equal(feedback(rows.map(r=>({...r,followers:7}))).followers.perThousand,null);
 assert.equal(feedback([{...rows[1],followers:7,studio:{gained:0}}]).followers.perThousand,0);
});
