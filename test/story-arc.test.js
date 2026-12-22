const test=require('node:test');
const assert=require('node:assert/strict');
const {arc,response}=require('../lib/story-arc');
const {captionsFor}=require('../lib/short-captions');
const motion=Array(120).fill(.04),levels=Array(120).fill(.01);
const lines=['Can you hear me?','Play me.','Look at this.','Wait a second.','Why that move?','Try again.','Caught you!'].map((text,i)=>({text,start:[0,6,24,49,68,85,110][i],end:[2,8,26,51,70,88,112][i]}));
test('Keeps the latest challenge through the reveal when the scene stays active',()=>{
 const cut=arc(111,lines,120,levels,motion);
 assert.deepEqual(cut,{start:5.75,end:112.7,storyArc:true});
 assert.ok(response(cut,lines,[]));
 assert.equal(arc(111,lines,120,levels,[]),null);
 assert.equal(arc(111,lines.slice(0,-1),120,levels,motion),null);
 assert.equal(arc(111,lines.map((l,i)=>i===4?{...l,text:'Look at the next clip.'}:l),120,levels,motion),null);
});
test('A question by itself, a promo, or a sensitive exchange does not qualify',()=>{
 const pick={start:0,end:10,peak:7},laugh=[{score:.5,time:8}];
 assert.equal(response(pick,lines,[]),null);
 assert.ok(response(pick,lines,laugh));
 assert.equal(response({...pick,sensitive:true},lines,laugh),null);
 assert.equal(response(pick,[...lines,{start:8,end:9,text:'Subscribe!'}],laugh),null);
});
test('White title card lasts the whole clip and leaves caption events intact',()=>{
 const clip={start:0,end:14,hook:'Ron asked the wrong crowd',titleY:768,titlePlacement:'overlay',layout:'camera',preset:'viral-streamer',captions:[{start:1,end:3,text:'Hi Ron!'}]};
 const style=require('../lib/editor').studioOptions({titleStyle:'card'},clip).titleStyle;
 const card=captionsFor({...clip,titleStyle:style}).ass;
 assert.ok(card.includes('0:00:00.00,0:00:14.00,TitleCard'));
 assert.ok(card.includes('pos(540,768)'));
 const events=ass=>ass.split('\n').filter(l=>l.startsWith('Dialogue:')&&l.includes(',Caption,'));
 assert.ok(events(card).length);
 assert.deepEqual(events(card),events(captionsFor({...clip,titleStyle:'gold'}).ass));
});
