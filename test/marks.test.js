const test=require('node:test');
const assert=require('node:assert/strict');
const detect=require('../public/marks');
function fixture(mark){
 return Array.from({length:12},(_,k)=>{
  const pixels=new Uint8Array(200*160).fill(20+k*10);
  if(mark&&k>=2&&k<10)for(let y=10;y<25;y++)pixels.fill(240,y*200+157,y*200+188);
  return pixels;
 });
}
test('Vast hoeklogo binnen het gemarkeerde tijdsbereik',()=>{
 const hits=detect(fixture(true),200,160,24);
 assert.equal(hits.length,1);
 const {patch,corner}=hits[0];
 assert.equal(corner,'Rechtsboven');
 assert.equal(patch.start,4);assert.equal(patch.end,20);
 assert.equal(patch.operation,'restore');
 const x=patch.frames[0].x*(1-patch.width);
 assert.ok(x<157/200&&x+patch.width>188/200);
});
test('Geen voorstel voor stilstaand beeld, kort flitsend logo of effen achtergrond',()=>{
 const frames=fixture(true);
 assert.deepEqual(detect(Array(12).fill(frames[3]),200,160,12),[]);
 const clean=fixture(false);
 assert.deepEqual(detect(clean,200,160,12),[]);
 clean[4]=frames[4];clean[5]=frames[5];
 assert.deepEqual(detect(clean,200,160,12),[]);
});

test('FFmpeg-beelden met een tijdelijk hoeklogo',async()=>{
 const {run}=require('../lib/media');
 const {data}=await run(['-f','lavfi','-i','nullsrc=s=200x160:r=1:d=12,geq=lum=20+10*N:cb=128:cr=128,drawbox=x=157:y=10:w=31:h=15:color=white:t=fill:enable=between(t\\,2\\,9)','-pix_fmt','gray','-f','rawvideo','pipe:1'],undefined,undefined,undefined,undefined,true);
 assert.equal(data.length,12*32000);
 const hits=detect(Array.from({length:12},(_,i)=>data.subarray(i*32000,(i+1)*32000)),200,160,12);
 assert.deepEqual(hits.map(h=>[h.corner,h.patch.start,h.patch.end]),[['Rechtsboven',2,10]]);
});
