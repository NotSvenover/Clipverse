const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const media=require('../lib/media');
const {studioOptions}=require('../lib/editor');
const {isProtected}=require('../public/versions');
const {captionsFor,claughCaptions,safeZone}=require('../lib/short-captions');
const make=(text,x={})=>({...claughCaptions,captionSize:91,start:0,end:2,wordsPerGroup:7,
 captions:[{start:0,end:1.75,manual:true,text,words:text.split(' ').map((text,i)=>({text,start:i*.25,end:(i+1)*.25}))}],...x});
const sentence="We're not supposed to leave.";
const plain=event=>event.text.replace(/\{[^}]*\}/g,'');

test('fit the two whole lines to the selected font without resizing at word changes',()=>{
 const next=make(sentence);
 assert.equal(next.captionFit,true);
 const {preview,ass}=captionsFor(next);
 assert.equal(preview.length,5);
 for(const [i,event] of preview.entries()){
  assert.equal(plain(event),"WE'RE NOT\\NSUPPOSED TO LEAVE.");
  assert.match(event.text,/\\fs91\\/);
  assert.equal(event.from,i*.25);
  assert.equal(event.to,(i+1)*.25);
  assert.ok(ass.includes(event.text));
 }
 const legacy={...next};
 delete legacy.captionFit;
 const old=captionsFor(legacy);
 assert.deepEqual(old,captionsFor({...next,captionFit:false}));
 assert.match(old.preview[0].text,/\\fs55\\/);
 assert.equal(plain(old.preview[0]),"WE'RE NOT SUPPOSED\\NTO LEAVE.");
 assert.equal(studioOptions({},legacy).captionFit,false);
 assert.equal(studioOptions({captionFit:true},legacy).captionFit,true);
 assert.equal(studioOptions({captionFit:'false'},next).captionFit,true);
 assert.equal(studioOptions({captionFit:false},next).captionFit,false);
 assert.ok(isProtected({locks:{captions:true}},'captionFit'));
});

test('one line stays readable and an unbreakable oversized word requests a split',()=>{
 const {preview}=captionsFor(make('IMMEDIATELY'));
 assert.equal(plain(preview[0]),'IMMEDIATELY');
 assert.match(preview[0].text,/\\fs91\\/);
 const wide=captionsFor(make('W'.repeat(51)));
 assert.equal(wide.preview.length,0);
 assert.match(wide.warnings.join(' '),/Splits/);
});

test('libass keeps the five selectable fonts within the selected safety margins even when dragged',async t=>{
 const dir=path.join(__dirname,'..','test-output','fit-'+randomUUID());
 const prev=process.env.CLIPVERSE_TEST_RUN;
 process.env.CLIPVERSE_TEST_RUN=path.basename(dir);
 t.after(async()=>{
  if(prev===undefined)delete process.env.CLIPVERSE_TEST_RUN;
  else process.env.CLIPVERSE_TEST_RUN=prev;
  await fs.rm(dir,{recursive:true,force:true});
 });
 await fs.mkdir(dir,{recursive:true});
 for(const captionFont of ['Arial','Arial Black','Arial Narrow','Verdana','Georgia']){
  for(const captionX of [1,1079]){
   const clip=make(sentence,{captionFont,captionX,captionBottom:512,safeInset:18});
   const zone=safeZone(clip);
   const {ass,warnings}=captionsFor(clip);
   assert.deepEqual(warnings,[]);
   await fs.writeFile(path.join(dir,'fit.ass'),ass);
   const {data}=await media.run(['-filter_threads','1','-f','lavfi','-i','color=black:s=1080x1920:r=1:d=1',
    '-vf','ass=fit.ass,crop=1080:240:0:1288,format=gray','-threads','1','-f','rawvideo','pipe:1'],undefined,undefined,dir,undefined,true);
   let first=1080,last=0,upper=0,lower=0;
   for(let i=0;i<data.length;i++){
    if(data[i]<130)continue;
    if(i<1080*120)upper++;else lower++;
    first=Math.min(first,i%1080);
    last=Math.max(last,i%1080);
   }
   const detail=JSON.stringify({captionFont,captionX,first,last,upper,lower,zone});
   assert.ok(upper>2000&&lower>2000,detail);
   assert.ok(first>=zone.left+6&&last<1080-zone.right-6,detail);
   assert.ok(captionX<540?first-zone.left<44:1080-zone.right-last<44,detail);
  }
 }
});
