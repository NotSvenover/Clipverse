const test=require('node:test'),assert=require('node:assert/strict');
const {assess}=require('../lib/audience-story'),{trial}=require('../lib/shorts-trial');
test('reward early visual and playable prompts over greetings',()=>{
 const score=(text,start=0)=>assess({start:0,end:32,captions:[{start,end:5,text}]});
 assert.ok(score("Guess the screenshot").bonus>score("What's up?").bonus);
 assert.ok(!score("Guess the screenshot",3).direct);
});
test('TikTok test separate from Shorts, night and duplicates',()=>{
 const r={platform:'TikTok',status:'studio',videoId:'1234',at:'2026-12-25T13:00:00Z'};
 const rows=[r,r,{...r,videoId:'5678',at:'2026-12-25T01:00:00Z'}];
 assert.equal(trial(rows,'2026-12-25','TikTok').available,2);
 assert.equal(trial(rows,'2026-12-25').available,2);
});
