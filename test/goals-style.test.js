const test=require('node:test');
const assert=require('node:assert/strict');
const {measurement}=require('../lib/goals');
const {captionsFor}=require('../lib/short-captions');
test('Groei bewaart nul en onderscheidt ontbrekende cijfers',()=>{
 const row={platform:'youtube',title:'Road',views:0,stayed:0};
 assert.deepEqual(measurement({...row,id:'settings'}),row);
 for(const bad of [{views:-1},{views:1.5},{stayed:101},{title:''},{platform:'a'}])assert.throws(()=>measurement({...row,...bad}));
});
test('Poster verandert alleen de titel gedurende de hele clip',()=>{
 const clip={start:0,end:12,titlePlacement:'overlay',layout:'camera',preset:'viral-streamer',titleStyle:'gold',hook:'Watch the road',captions:[{start:1,end:3,text:'Wait for me'}]};
 const a=captionsFor(clip),b=captionsFor({...clip,titlePoster:true});
 const dialogue=x=>x.ass.split('\n').filter(s=>s.includes(',Caption,'));
 assert.ok(dialogue(b).length);
 assert.deepEqual(dialogue(a),dialogue(b));
 assert.match(b.ass,/0:00:00.00,0:00:12.00,Headline.*Impact.*WATCH THE .*18E9FF.*ROAD/);
});
