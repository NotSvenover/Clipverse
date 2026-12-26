'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {detect}=require('../lib/interruptions');
const {matches}=require('../lib/twitch-slate');
const {visualFeatures}=require('../lib/media');

// Geometric test signals only: a moving luminance ramp and plain rectangles.
// No image, branding, characters or captured pixel data are required.
function synthetic(phase=0,omit=''){
 const f=Buffer.alloc(64*36);
 for(let y=0;y<36;y++)for(let x=0;x<64;x++){
  f[y*64+x]=omit==='gradient'?86:Math.round(45+1.6*x+12*Math.sin(phase+y/15+x/17));
 }
 function bar(y,left,right,amount){
  for(let x=left;x<right;x++)f[y*64+x]+=amount;
 }
 if(omit!=='badge')bar(5,28,36,65);
 if(omit!=='flatBadge')for(let x=28;x<36;x+=2)bar(5,x,x+1,8);
 if(omit!=='shadow')bar(7,28,36,-21);
 for(const [x,end] of [[11,28],[29,36],[37,39],[40,53]]){
  if(omit==='short'&&x>=37)continue;
  for(const [y,amount] of [[17,15],[18,35],[19,10]])bar(y,x,end,amount);
 }
 if(omit==='spaces')for(const x of [28,36])bar(18,x,x+1,35);
 if(omit!=='flatLine')for(let x=12;x<27;x+=3)bar(18,x,x+1,6);
 if(omit==='stripe')bar(18,27,38,38);
 if(omit!=='tail1')bar(19,40,42,18);
 if(omit!=='tail2')bar(19,45,47,19);
 if(omit==='margin')bar(18,0,10,20);
 if(omit==='hud')bar(25,4,19,90);
 if(omit==='texture')for(let i=0;i<f.length;i++)f[i]+=((i*37)%9)-4;
 return f;
}
const frames=[0,1.3,2.7].map(n=>synthetic(n));
const game=Buffer.alloc(2304,84);
function scan(list,extra={}){
 const raw=Buffer.concat(list);
 return detect({raw,visuals:visualFeatures(raw),duration:list.length,platform:'Twitch',...extra});
}
const hit=(start,end)=>({start,end,reason:'Twitch-reclamepauze',confirmed:true});

test('moving background with fixed marks is confirmed only for a Twitch source',()=>{
 assert(visualFeatures(Buffer.concat(frames)).slice(1).every(v=>v>.0015));
 assert.deepEqual(scan(frames),[hit(0,3)]);
 assert.deepEqual(scan([game,...frames,...frames,game],{offset:150}),[hit(151,157)]);
 for(const platform of [undefined,'Lokaal','YouTube'])assert.deepEqual(scan(frames,{platform}),[]);
});
test('boundary frames, partial bytes and separate short sightings do not widen the break',()=>{
 assert.deepEqual(scan([...frames.slice(0,2),game,...frames.slice(1)]),[]);
 assert.deepEqual(scan([frames[0],frames[1],frames[2].subarray(0,2303)]),[]);
 assert.deepEqual(scan(frames,{duration:2}),[]);
 assert.deepEqual(scan([...frames,game,...frames],{duration:6.8}),[hit(0,3),hit(4,6.8)]);
 assert.deepEqual(detect({duration:3,platform:'Twitch',visuals:[0,0,0]}),[]);
});
test('similar cards, flat backgrounds, games and extra overlays fail independent checks',()=>{
 for(const omit of ['badge','shadow','short','spaces','stripe','tail1','tail2','margin','hud','texture','gradient','flatBadge','flatLine']){
  const image=synthetic(0,omit);
  assert.equal(matches(image),false,omit);
  const breaks=scan(Array(24).fill(image),{levels:Array(24).fill(0)});
  assert(!breaks.some(b=>b.confirmed),omit);
 }
});
test('confirmed visual evidence excludes both automatic picks and live review suggestions',()=>{
 const {inspect}=require('../lib/highlights');
 const {candidates}=require('../lib/live-review');
 const lines=[
  {start:45,end:49,text:'Wie heeft de oude molen naast de dijk gebouwd?',speaker:'a'},
  {start:49,end:52,text:'Onverwacht bleek het mijn eigen broer!',speaker:'b'},
  {start:52,end:56,text:'Wauw, ik ben zo trots op hem.',speaker:'a'}
 ];
 const review={lines,from:44,duration:120,hits:[{time:52,score:.8}]};
 const input={segments:lines,levels:Array(120).fill(.01),visuals:Array(120).fill(.002),
  frames:Array.from({length:120},(_,i)=>({hash:String(i),clarity:80})),
  semantics:[{start:49,end:52,score:80,theme:'surprise',similarity:.5}],
  duration:120,target:15,threshold:0,offset:150,startLimit:45,endLimit:75};
 assert(candidates(review).length>0);
 assert(inspect(input).length>0);
 assert.deepEqual(candidates({...review,breaks:scan(frames,{offset:49})}),[]);
 assert.deepEqual(inspect({...input,excluded:scan(frames,{offset:199})}),[]);
 assert.deepEqual(inspect({...input,excluded:scan(frames,{offset:151})}),inspect(input));
});
