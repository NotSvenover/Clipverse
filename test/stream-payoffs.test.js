'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {scan}=require('../lib/reveal-stories');
const {compose}=require('../lib/social-panels');
const {durationOf}=require('../public/cut-order');
const {overlap}=require('../lib/interruptions');
const {montageLayers}=require('../lib/frame-layers');
const options={preset:'viral-streamer',range:'story',storyMix:true,language:'en',selection:'auto',threshold:25,asr:true};
const source={id:'a',platform:'Twitch',media:{width:1920,height:1080,duration:19000,audio:true}};
function row(start,text){
 const list=text.split(' '),dt=1.6/list.length;
 return {text,start,end:start+1.6,quality:.95,language:'en',timing:'aligned',
  words:list.map((text,i)=>({text,start:start+i*dt,end:start+(i+1)*dt-.01}))};
}
const find=(rows,opts={})=>scan(rows,{options,source,...opts});
const arc=()=>[row(8,'This reel is going to get 2.5 million views.'),row(10,'Mark my words.'),
 row(200,'Next round.'),row(500,'A different conversation.'),row(9900,'My reel is about to hit a million!'),
 row(9906,'Oh my gosh!'),row(9910,'Already at a million!'),row(9914,'This might get 2.5 million views.')];
test('a late callback is assembled on the source clock and only played intervals are reserved',()=>{
 const rows=arc(),gap={start:88,end:855};
 const [p]=find(rows,{used:[gap],blocked:c=>overlap(c,gap)});
 assert.equal(p.kind,'target-return');
 assert.equal(p.segments.length,5);
 assert.equal(p.captions.length,6);
 assert.ok(durationOf(p)<18&&p.end-p.start>9900);
 assert.equal(p.turnEvidence,'Already at a million!');
 assert.deepEqual(find(rows,{used:[p]}),[]);
 assert.deepEqual(find(rows,{blocked:c=>overlap(c,{start:9906,end:9908})}),[]);
 assert.deepEqual(find(rows,{insets:new Set([9907])}),[]);
});
test('reject predictions with different units, wrong subject, missing or speculative results and switched videos',()=>{
 for(const [i,t] of [[7,'This might get 2.5 million likes.'],[7,'This might get 25 million views.'],
  [7,'This video might get 2.5 million views.'],[6,'It might hit a million!'],
  [6,'Already at a million dollars!'],[6,'If we are at a million.'],[3,'I am uploading another reel.']]){
  const rows=arc(); rows[i]=row(rows[i].start,t);assert.deepEqual(find(rows),[],t);
 }
});
test('an exact target still needs a reaction and a matching subject',()=>{
 const a=row(1,'This channel will hit 50k subscribers.'),b=row(3600,'This channel just hit 50000 subscribers!'),c=row(3602,'No way!');
 assert.equal(find([a,b,c])[0].kind,'target-return');
 assert.deepEqual(find([a,b]),[]);
 assert.deepEqual(find([a,row(3600,'This stream just hit 50000 subscribers!'),c]),[]);
});
test('preserve privacy, source, quality and manual guards',()=>{
 for(const patch of [{private:true},{quality:.1},{manual:true},{repetitionDetected:true},{words:[]}]){
  const rows=arc();Object.assign(rows[6],patch);assert.deepEqual(find(rows),[]);
 }
 for(const patch of [{liveWindow:{}},{temporary:true},{retained:{}},{protected:true}]){
  assert.deepEqual(find(arc(),{source:{...source,...patch}}),[]);
 }
 assert.deepEqual(find(arc(),{options:{...options,threshold:99}}),[]);
 assert.deepEqual(find(arc(),{options:{...options,selection:'1'}}),[]);
});
test('a report from chat keeps the later correction and must concern the same person and action',()=>{
 const lines=[row(10,'Alex just declined me.'),row(300,'Hey Alex, can you repost my new video?'),
  row(4600,'Alex reposted?'),row(4602,'No way, Alex reposted.'),row(4604,'No way!'),
  row(4620,'You are lying to me about people reposting.')];
 const [p]=find(lines);
 assert.equal(p.kind,'chat-claim');
 assert.equal(p.segments.length,4);
 assert.equal(p.captions.at(-1).text,lines.at(-1).text);
 assert.deepEqual(find(lines.slice(0,-1)),[]);
 for(const text of ['Hey Toni, can you repost my video?','Alex, can you follow me?']){
  assert.deepEqual(find(lines.with(1,row(300,text))),[]);
 }
});
test('negotiation keeps the price, rejection and repeated agreement',()=>{
 const rows=["I'll share if you do something for me.",'What do you need?','Ten percent equity.','What the hell!',
 'Something else.', 'Give me a mil?', "I'm not giving you a million dollars!", "I'll share.", "I'll share, bro."].map((s,i)=>row(10+i*2,s));
 const [p]=find(rows);
 assert.equal(p.kind,'favor-price');
 assert.equal(p.captions.at(-1).text,rows.at(-1).text);
 assert.deepEqual(find(rows.with(2,row(14,'Nothing.'))),[]);
});
test('a same-value comeback keeps the changed unit and beats a later routine acceptance',()=>{
 const lines=["I'll share if you do something for me.",'What do you need?','Five percent equity.','What the hell!',
  'Listen to this.', 'My equity is worth 3 mil','one day.', 'My share will get you 3 million views.',
  'Give me a mil?', "I'm not giving you a million dollars!", "I'll share."].map((s,i)=>row(10+i*2,s));
 const last=rows=>find(rows)[0]?.captions.at(-1).text;
 assert.equal(last(lines),lines[7].text);
 for(const reply of ['My share will get you 3 thousand views.','My sale will get you 3 million views.',
  'My share will get you 3 million dollars.','My share will get you 3 million views and']){
  assert.equal(last(lines.with(7,row(24,reply))),lines.at(-1).text);
 }
 assert.equal(last(lines.slice(0,7)),lines[3].text);
});
test('a challenge needs a concrete counterargument, not just a denial',()=>{
 const rows=["I'm trying to beat a video record.",'Would you share it?', 'Can I be honest?', 'Yeah.',
 "You don't think I can get 8 million views?",'Not even close.', 'The outtakes will get more views than your video.'].map((s,i)=>row(10+i*2,s));
 assert.equal(find(rows)[0].captions[2].text,rows[2].text);
 assert.deepEqual(find(rows.slice(0,-1)),[]);
});
const sample=x=>({faces:[{x,y:.16,w:.05,h:.1,score:.95},{x:.36,y:.5,h:.34,w:.14,score:.97}]});
test('independent source ranges keep a stable seam and remap the webcam side on export',()=>{
 const c={segments:[{start:10,end:12},{start:9200,end:9202}],storyEdit:{kind:'target-return'}};
 const a=Array(8).fill(sample(.13)),b=Array(8).fill(sample(.85));
 const out=compose(c,[a,b]);
 assert.equal(out.frameLayers.camera.h,out.frameLayers.gameplay.y);
 const shot=montageLayers(out).shots[0];
 assert.equal(shot.start,2);
 assert.ok(shot.camera.sx>.7);
 assert.equal(shot.gameplay.y,out.frameLayers.gameplay.y);
 assert.equal(compose(c,[a,[]]),undefined);
 assert.equal(compose(c,[a,Array(8).fill({faces:[]})]),undefined);
 assert.equal(compose(c,[a,Array.from({length:8},(_,i)=>i%2?a[i]:b[i])]),undefined);
});
test('a chat correction can close the browser without losing the speaker or exposing other profiles',()=>{
 const c={segments:[{start:1,end:3},{start:12,end:14},{start:1600,end:1602}],storyEdit:{kind:'chat-claim'}};
 const grid=sample(.86);
 grid.faces.push({x:.56,y:.5,h:.12,w:.06,score:.9},{x:.65,y:.8,h:.11,w:.06,score:.9});
 const solo={faces:[{x:.45,y:.6,h:.33,w:.13,score:.97}]};
 const a=Array(8).fill(sample(.14)),b=Array(8).fill(grid),d=Array(8).fill(solo);
 const out=compose(c,[a,b,d]);
 const shots=montageLayers(out).shots;
 assert.deepEqual(shots.map(s=>s.start),[2,4]);
 assert.ok(shots.every(s=>s.gameplay.hidden&&!s.camera.hidden));
 assert.equal(shots[1].camera.h,1920);
 const {captionsFor}=require('../lib/short-captions');
 const {sourceAt}=require('../public/cut-order');
 const preview={...out,start:0,end:6,preset:'viral-streamer',captionStyle:'claugh',hookEnabled:false,
  captions:[{start:.2,end:1,text:'Please.'},{start:2.2,end:3,text:'Really?'},{start:4.2,end:5,text:'No.'}],
  previewSourceAt:t=>sourceAt(c.segments,t)};
 const exported={...preview,segments:undefined,previewSourceAt:undefined,frameLayers:montageLayers(out)};
 const anchors=doc=>captionsFor(doc).preview.map(c=>c.text.match(/pos\(540,(\d+)\)/)?.[1]);
 assert.deepEqual(anchors(exported),['810','540','540']);
 assert.deepEqual(anchors(preview),anchors(exported));
 assert.deepEqual(anchors({...preview,captionBottom:720}),['1200','1200','1200']);
 assert.equal(compose(c,[a,b,[...d.slice(0,7),sample(.85)]]),undefined);
});
test('an unrelated third clip in a gap never erases a full story during selection',()=>{
 const {ranked}=require('../lib/offline-selection');
 const trace=require('../lib/selection-trace').tracker({});
 const rows=[...arc(),row(2000,"I'll share if you do something for me."),row(2002,'What do you need?'),
  row(2004,'Ten percent equity.'),row(2006,'What the hell!')];
 const picks=find(rows,{trace});
 assert.equal(ranked(picks,trace,()=>false,{storyMix:true}).length,2);
});
