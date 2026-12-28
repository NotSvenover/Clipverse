const {test}=require('node:test'),assert=require('node:assert/strict');
const {detect,warnings}=require('../lib/overlay-scan');
function sample(mark){
 const size=270*480,buf=Buffer.alloc(size*28);
 for(let t=0;t<28;t++){
  const bg=[45,120,68,167][t%4];
  buf.fill(bg,t*size,(t+1)*size);
  if(!mark)continue;
  const x=t<14?40:190,y=t<14?60:360;
  for(let j=0;j<32;j++)for(let i=0;i<32;i++)
   if(i%6<3)buf[t*size+(y+j)*270+x+i]=mark==='opaque'?235:Math.round(bg*.7+235*.3);
 }
 return buf;
}
test('faint marks switching corners are located and timed',()=>{
 const hits=detect(sample('transparent'),.5);
 assert.ok(hits.some(h=>h.x<90&&h.y<160&&h.at<7));
 assert.ok(hits.some(h=>h.x>=180&&h.y>=320&&h.at>7));
});
test('brightness changes and solid fixed text alone do not trigger',()=>{
 assert.deepEqual(detect(sample()),[]);
 assert.deepEqual(detect(sample('opaque')),[]);
});
test('missing samples require review',()=>assert.match(warnings(Buffer.alloc(0),1)[0],/handmatig/));
test('a white wordmark jumping from left to right is flagged',()=>{
 const buf=Buffer.alloc(270*480*12,60);
 for(let t=0;t<12;t++)for(let y=0;y<8;y++)for(let x=0;x<55;x++)
  if(x%5<2)buf[t*270*480+270*((t<6?30:400)+y)+(t<6?10:200)+x]=230;
 assert.ok(warnings(buf,.5).some(w=>w.includes('wisselend')));
});
const {sideSwap,review}=require('../lib/overlay-scan');
function stripes(mode){
 const size=270*480,buf=Buffer.alloc(size*16);
 for(let t=0;t<16;t++){
  const bg=[45,100,68,124][t%4];
  buf.fill(bg,t*size,(t+1)*size);
  for(const side of [0,1]){
   const right=mode==='reverse'?t<8:mode!=='static'&&t>=8;
   if(mode!=='both'&&Boolean(side)!==right)continue;
   const x0=side?197:7,y0=side?314:139;
   for(let j=0;j<12;j++)for(let i=0;i<56;i++){
    if(i%7<3)buf[t*size+(y0+j)*270+x0+i]=Math.round(bg*.81+235*.19);
   }
  }
 }
 return buf;
}

test('low contrast wordmarks switch even when they never reach the old brightness threshold',async()=>{
 for(const mode of ['forward','reverse']){
  const buf=stripes(mode),times=sideSwap(buf,.5);
  assert.ok(times);
  assert.equal(times[0]<times[1],mode==='forward');
  assert.deepEqual(await review(buf,.5),warnings(buf,.5));
 }
});

test('static and simultaneous graphics are not a change of side',()=>{
 for(const mode of ['static','both'])assert.equal(sideSwap(stripes(mode),.5),null);
});

test('the studio can cancel an active picture check between slices of analysis',async()=>{
 const controller=new AbortController();
 const reason=Error('stop local scan');
 setImmediate(()=>controller.abort(reason));
 await assert.rejects(review(Buffer.alloc(151*270*480),.5,controller.signal),error=>error===reason);
 await assert.rejects(review(Buffer.alloc(0),.5,controller.signal),error=>error===reason);
});
