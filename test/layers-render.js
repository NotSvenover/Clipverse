// Standalone, CPU-only, synthetic regression. No remote or application access.
// node --test test/layers-render.js
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
process.env.CLIPVERSE_TEST_RUN='layers-'+randomUUID();
process.env.CLIPVERSE_CPU_ONLY='1';
const media=require('../lib/media');
const {withMontage}=require('../lib/editor');
const {readMusic}=require('../lib/cinematic');
const {size,raster,matrix}=require('../public/preview-layout');
const {previewBox}=require('../public/layers');
media.configure({threads:()=>1,mode:()=>'eco'});
const root=path.resolve('test-output',process.env.CLIPVERSE_TEST_RUN);
const output=file=>path.join(root,file);
const generate=args=>media.run(['-y',...args],undefined,undefined,undefined,undefined,true);
const sound={kind:'sound',id:'sfx',assetId:'tone',at:.4,duration:.32,volume:.6,cleared:true,credit:'Synthetic test pulse'};
const clip={id:'synthetic',sourceId:'source',revision:1,layout:'fit',captions:[],hideCaptions:true,hookEnabled:false,
 start:0,end:3.2,segments:[{start:0,end:.9},{start:1.1,end:3.2}],speed:1.5,outputRatio:'original',normalizeAudio:false};
async function samples(file){
 const {data}=await media.run(['-i',file,'-vn','-ac','1','-ar','8000','-f','s16le','pipe:1']);
 return (t,n=400)=>{
  let sum=0;
  for(let i=0;i<n;i++)sum+=data.readInt16LE(2*(Math.round(t*8000)+i))**2;
  return Math.round(Math.sqrt(sum/n));
 };
}
async function pixels(file){
 const {data}=await media.run(['-i',file,'-an','-vf','fps=25,crop=2:2:(iw-2)/2:(ih-2)/2','-pix_fmt','rgb24','-f','rawvideo','pipe:1']);
 return t=>[...data.subarray(12*Math.round(t*25),12*Math.round(t*25)+3)];
}
test('real local MP4, silent and audible sources, short sound, trimmed sped-up sequence and replay',async t=>{
 await fs.mkdir(root,{recursive:true});
 t.after(async()=>{
  assert.equal(path.dirname(root),path.resolve('test-output'));
  assert.ok(path.basename(root).startsWith('layers-'));
  await fs.rm(root,{force:true,recursive:true});
 });
 const sine='sine=frequency=550:sample_rate=48000';
 await generate(['-f','lavfi','-i',"color=red:s=240x160:r=25,drawbox=w=iw:h=ih:c=blue:t=fill:enable='gte(t,1)'",
  '-f','lavfi','-i',sine,'-t','3.4','-c:v','libx264','-c:a','aac',output('source.mp4')]);
 await generate(['-f','lavfi','-i','color=lime:s=240x160:r=25','-t','2','-c:v','libx264',output('green.mp4')]);
 await generate(['-f','lavfi','-i',sine,'-t','0.35',output('tone.wav')]);
 const source={file:output('source.mp4'),media:await media.probe(output('source.mp4'))};
 const green={file:output('green.mp4'),media:await media.probe(output('green.mp4'))};
 const tone={file:output('tone.wav'),...await readMusic(output('tone.wav'),undefined,{effect:true})};
 await assert.rejects(readMusic(tone.file),/1 tot 180/);
 const get=id=>({source,green,tone})[id];
 const layers=[
  {kind:'insert',id:'picture',assetId:'green',at:.4,duration:.4,size:.5,cleared:true,credit:'Green test card',fadeIn:.08,fadeOut:.08},
  {kind:'replay',id:'repeat',seek:.1,at:1,duration:.32,size:.8},
  {kind:'effect',id:'gray',style:'gray',at:.12,duration:.16},
  {kind:'transition',id:'dip',style:'black',at:1.4,duration:.4},sound
 ];
 const result=await withMontage({...clip,sourceAudio:{mute:true},layers},source,root,null,(cut,item)=>
  media.render(item.file,{...cut,inputMedia:item.media},root,null,null,get));
 const file=output(result.output),info=await media.probe(file);
 assert.ok(Math.abs(info.duration-2)<.15);
 const pixel=await pixels(file),level=await samples(file);
 assert.ok(pixel(.04)[0]>200);
 assert.ok(Math.max(...pixel(.2))-Math.min(...pixel(.2))<8);
 assert.ok(pixel(.6)[1]>190,'insert '+pixel(.6));
 assert.ok(pixel(.92)[2]>190);
 assert.ok(pixel(1.16)[0]>200,'replay '+pixel(1.16));
 assert.ok(Math.max(...pixel(1.6))<16,'transition '+pixel(1.6));
 assert.ok(pixel(1.92)[2]>190);
 assert.ok(level(.2)<10&&level(.48)>600&&level(.83)<10);
 const silent=await media.render(green.file,{...clip,revision:2,segments:undefined,inputMedia:green.media,
  end:1.5,speed:1,layers:[sound]},root,null,null,get);
 const inserted=await samples(output(silent.output));
 assert.ok(inserted(.2)<10&&inserted(.48)>600&&inserted(.82)<10);
 const adjusted=await media.render(source.file,{...clip,revision:3,segments:undefined,inputMedia:source.media,
  end:1.6,speed:1,sourceAudio:{offset:.2,volume:.4,fadeIn:.2,fadeOut:.2}},root,null,null,get);
 const levels=await samples(output(adjusted.output));
 assert.ok(levels(.04)<10&&levels(.6)>500&&levels(.6)<1300);
 assert.ok(levels(.21)<levels(.6)*.4&&levels(1.53)<levels(.6)*.5);
 // At 0.5x the source crosses red to blue at 1.04 + (1 - 0.6) / 0.5 = 1.84.
 // The base is already blue, so check the independently stretched audio too.
 const slow=await media.render(source.file,{...clip,revision:7,segments:undefined,inputMedia:source.media,
  end:2.68,speed:1,sourceAudio:{mute:true},
  layers:[{...layers[1],at:1.04,seek:.6,duration:1.24,rate:.5,mute:false}]},root,null,null,get);
 const slowFile=output(slow.output),slowPixel=await pixels(slowFile),slowLevel=await samples(slowFile);
 assert.ok(Math.abs((await media.probe(slowFile)).duration-2.68)<.1);
 for(const [t,channel] of [[1,2],[1.12,0],[1.68,0],[1.96,2],[2.4,2]])
  assert.ok(slowPixel(t)[channel]>200,'replay pixel at '+t+': '+slowPixel(t));
 for(const t of [.6,.96,2.36,2.56])assert.ok(slowLevel(t)<10,'unexpected base sound at '+t);
 for(const t of [1.12,1.68,2.12])assert.ok(slowLevel(t)>600,'missing replay audio at '+t);
 // Check the grade and insert against the live preview's coordinates. The
 // wide canvas contains the entire recording, with a black area on each side.
 const grade={brightness:.05,contrast:1.15,saturation:.5};
 const card={...layers[0],at:0,duration:.48,fadeIn:0,fadeOut:0,x:.6,y:.2,size:.33};
 const wide={...clip,...grade,revision:5,outputRatio:'16:9',outputSize:720,end:.48,speed:1,
  segments:undefined,inputMedia:source.media,layers:[card]};
 const movie=await media.render(source.file,wide,root,null,null,get);
 const {w,h}=size(wide.outputRatio,source.media);
 const {data}=await media.run(['-ss','0.24','-i',output(movie.output),'-frames:v','1',
  '-vf','scale='+w+':'+h,'-pix_fmt','rgb24','-f','rawvideo','pipe:1']);
 const at=(x,y)=>{const i=(Math.floor(y)*w+Math.floor(x))*3;return [...data.subarray(i,i+3)]};
 assert.equal(data.length,3*w*h);
 const rect=previewBox(card,w,h,green.media.width,green.media.height,raster(wide,source.media));
 const left=rect.x,right=rect.x+rect.w,top=rect.y,bottom=rect.y+rect.h;
 const x=(left+right)/2,y=(top+bottom)/2;
 for(const [a,b] of [[left+3,y],[right-3,y],[x,top+3],[x,bottom-3]])assert.ok(at(a,b)[1]>225);
 for(const [a,b] of [[left-3,y],[right+3,y],[x,top-3],[x,bottom+3]])assert.ok(at(a,b)[1]<70);
 assert.ok(at(65,h/2)[0]<15&&at(80,h/2)[0]>140);
 const rgb=matrix(grade).split(' ').map(Number),base=at(w/2,h*.55);
 for(let c=0;c<3;c++)assert.ok(Math.abs(base[c]-Math.round(254*rgb[5*c]+255*rgb[5*c+4]))<=7);
 // Start on blue, replay a red source interval over it, then cut back to red.
 // A negative source offset advances audio and leaves the end silent.
 const moved={...clip,revision:6,speed:1,end:2.1,segments:[{start:1.1,end:2.1},{start:0,end:.6}],
  sourceAudio:{offset:-.3},layers:[{...layers[1],at:.2},sound]};
 const reordered=await withMontage(moved,source,root,null,(cut,item)=>
  media.render(item.file,{...cut,inputMedia:item.media},root,null,null,get));
 const movedPixel=await pixels(output(reordered.output)),movedLevels=await samples(output(reordered.output));
 assert.ok(movedPixel(.08)[2]>200&&movedPixel(.36)[0]>200&&movedPixel(.64)[2]>200&&movedPixel(1.2)[0]>200);
 assert.ok(movedLevels(1.2)>500&&movedLevels(1.46)<10);
 // Simulate an existing authorized automatic suggestion with local test video.
 // Verify that its manually shortened window is respected on a 720p render.
 const cutaways=require('../lib/cutaways');
 t.mock.method(cutaways,'placement',()=>({file:green.file,at:.1,length:.7}));
 const old=await media.render(source.file,{...clip,revision:4,inputMedia:source.media,
  end:.96,speed:1,segments:undefined,layout:'blur',outputRatio:'9:16',outputSize:720,
  hideGroupShot:true,cutawayStart:.28,cutawayLimit:.28,
  layers:[sound,{kind:'effect',id:'dim',style:'dim',at:.64,duration:.2}]},root,null,null,get);
 const oldPixels=await pixels(output(old.output));
 assert.ok(oldPixels(.16)[0]>200&&oldPixels(.4)[1]>200&&oldPixels(.6)[0]>200);
 assert.ok(Math.abs(oldPixels(.72)[0]-165)<=8&&oldPixels(.72)[1]<8&&oldPixels(.72)[2]<8,'dim '+oldPixels(.72));
 assert.ok(oldPixels(.88)[0]>200);
});
