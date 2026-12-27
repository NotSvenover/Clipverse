const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {execFileSync}=require('node:child_process');
const {palette,fromPalette,decodeReference,readLibrary,overlayTitles}=require('../lib/title-reference');
const {captionsFor}=require('../lib/short-captions');
const {presetSettings}=require('../lib/short-presets');
const {ffmpeg}=require('../lib/media');
const clip={...presetSettings('viral-streamer'),preset:'viral-streamer',layout:'camera',start:5,end:7,captions:[]};
const cry=fromPalette(palette(Buffer.from(Array.from({length:30000},(_,i)=>i%255))));
const art={'😭':cry,'😂':fromPalette(palette(Buffer.alloc(30000,195)))};
test('missing reference is reported without replacing artwork or dropping the title',()=>{
 const {preview,ass,warnings}=captionsFor({...clip,hook:'Wait 😂'},null,{});
 assert.match(warnings.join(' '),/😂 ontbreekt/);
 assert.ok(!ass.includes('😂')&&ass.includes('Wait'));
 assert.ok(!preview.some(c=>c.style==='TitleEmoji'));
 assert.throws(()=>decodeReference('cry',Buffer.alloc(10),ffmpeg),/Verkeerd/);
 assert.throws(()=>fromPalette([]),/Incomplete/);
});
test('a legacy palette cannot silently replace a missing approved crying face',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'title-legacy-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const file=path.join(dir,'title-cry.json');
 const original=JSON.stringify(palette(Buffer.alloc(30000,190)));
 fs.writeFileSync(file,original);
 const {preview,ass,titleWarnings}=captionsFor({...clip,hook:'Wait?! 😭'},null,readLibrary(dir));
 assert.match(titleWarnings.join(' '),/😭 ontbreekt/);
 assert.ok(!preview.some(c=>c.style==='TitleEmoji'));
 assert.ok(!ass.includes('😭')&&ass.includes('Wait?!'));
 assert.equal(fs.readFileSync(file,'utf8'),original);
});
test('recalculated checksums on altered local artwork do not repin either approved face',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'title-pins-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 fs.mkdirSync(path.join(dir,'title-art'));
 for(const [id,side,sourceHash] of [
  ['cry-v1',250,'666526c32add30e488d98e45076599caf5599359703f506e578477f93840c5fb'],
  ['joy-v1',160,'8badb6a4f0a47001619e0dff2b3baedab63138f2913b07b80401a69ff94e1317']
 ]){
  const bytes=Buffer.alloc(side*side*4,255);
  const sha256=require('node:crypto').createHash('sha256').update(bytes).digest('hex');
  fs.writeFileSync(path.join(dir,'title-art',id+'.json'),JSON.stringify({
   id,side,sourceHash,sha256,rgba:bytes.toString('base64'),scope:'local-only'
  }));
 }
 const {preview,ass,titleWarnings}=captionsFor({...clip,hook:'Wait?! 😭😂'},null,readLibrary(dir));
 assert.match(titleWarnings.join(' '),/😭 ontbreekt/);
 assert.match(titleWarnings.join(' '),/😂 ontbreekt/);
 assert.ok(!preview.some(c=>c.style==='TitleEmoji'));
 assert.doesNotMatch(ass,/😭|😂/u);
});
test('paired artwork reserves both boxes after punctuation even on a long second line',()=>{
 for(const title of ['Wait?!','Ron and Lacy let AI play GeoGuessr']){
  const {preview,ass}=captionsFor({...clip,hook:title+'😂️ 😭'},null,art);
  const icons=preview.filter(c=>c.style==='TitleEmoji');
  assert.deepEqual(icons.map(c=>c.layers[0]),[art['😂'],art['😭']]);
  assert.ok(icons[0].x+icons[0].size<icons[1].x);
  assert.ok(icons[1].x+icons[1].size<=912);
  assert.doesNotMatch(ass,/😂|😭|\\p1/);
 }
});
test('one RGBA overlay stays opaque on black and white and respects its timing',{skip:!fs.existsSync(ffmpeg)},async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'title-rgba-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const files=[],extra=[],filter=['-vf','null'];
 const cue={style:'TitleEmoji',layers:[cry],x:20,y:64,size:88,from:.5,to:1.5};
 const formats=await overlayTitles(filter,extra,[cue],1080,dir,files);
 assert.equal(formats[1],'rawvideo');
 assert.deepEqual(fs.readFileSync(files[0]),Buffer.from(cry.rgba,'base64'));
 const images=['black','white'].map(color=>execFileSync(ffmpeg,['-v','error','-threads','1','-filter_complex_threads','1',
  '-f','lavfi','-i','color='+color+':size=128x128:rate=2:duration=2',...extra,...filter,
  '-frames:v','4','-pix_fmt','rgb24','-f','rawvideo','pipe:1'],{windowsHide:true,timeout:5000}));
 const stride=128*128*3;
 for(const image of images){
  assert.equal(image.length,4*stride);
  assert.deepEqual(image.subarray(0,stride),image.subarray(3*stride));
  assert.deepEqual(image.subarray(stride,2*stride),image.subarray(2*stride,3*stride));
  assert.equal(image[0],image[stride]);
  assert.notEqual(image[0],image[stride+(64*128+64)*3]);
 }
 let count=0;
 for(let y=0;y<128;y++)for(let x=0;x<128;x++){
  if(Math.hypot(x-63.5,y-63.5)>38)continue;
  const offset=stride+3*(y*128+x);
  for(let i=offset;i<offset+3;i++)assert.equal(images[0][i],images[1][i]);
  count++;
 }
 assert.ok(count>4500);
});
test('the editor places one cached bitmap from the export RGBA bytes, with no inherited opacity',()=>{
 const vm=require('node:vm');
 const src=fs.readFileSync(require.resolve('../public/editor.js'),'utf8');
 const start=src.indexOf('const titleBitmaps='),end=src.indexOf('const iconBar=',start);
 assert.ok(start>=0&&end>start);
 let decoded=0,drawn=0;
 const surface={getContext:()=>({putImageData(image){
  decoded++;
  assert.equal(image.width,cry.side);
  assert.equal(image.height,cry.side);
  assert.deepEqual(Buffer.from(image.bytes),Buffer.from(cry.rgba,'base64'));
 }})};
 const ctx={globalAlpha:.1,save(){},restore(){},drawImage(canvas,...args){
  assert.equal(this.globalAlpha,1);
  assert.equal(canvas,surface);
  assert.deepEqual(args,[0,0,100,100]);
  drawn++;
 }};
 const browser={document:{createElement:()=>surface},atob,ImageData:class{
  constructor(bytes,width,height){Object.assign(this,{bytes,width,height})}
 }};
 vm.runInNewContext(src.slice(start,end),browser);
 const {preview}=captionsFor({...clip,hook:'Wait 😭'},null,art);
 const cue=preview.find(row=>row.style==='TitleEmoji');
 for(let i=0;i<2;i++)browser.drawTitleIcon(ctx,cue.layers,cue.size);
 assert.equal(decoded,1);
 assert.equal(drawn,2);
});
