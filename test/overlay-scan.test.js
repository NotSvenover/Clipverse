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
