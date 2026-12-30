const test=require('node:test');
const assert=require('node:assert/strict');
const {presets,presetSettings}=require('../lib/short-presets');
const {captionsFor}=require('../lib/short-captions');
const {dimensions}=require('../lib/finishing');
const source={width:1280,height:720};
const draft={
 start:0,end:2,hook:'De opening',captions:[{start:0,end:1,text:'Hallo!'}],
 segments:[{start:0,end:2}]
};

test('Alle zeven stijlen leveren verschillende renderinstellingen en bewaren de montage',()=>{
 const output=new Set();
 for(const [id,preset] of Object.entries(presets)){
  const clip={...draft,preset:id,...presetSettings(id)};
  assert.deepEqual(presetSettings(id),preset.settings);
  assert.equal(clip.captions,draft.captions);
  assert.equal(clip.segments,draft.segments);
  const {preview,ass}=captionsFor(clip);
  if(id==='original'){
   assert.deepEqual(dimensions(clip,source),[1280,720]);
   assert.equal(preview.length,0);
   assert.doesNotMatch(ass,/Dialogue:/);
   assert.equal(clip.normalizeAudio,false);
  }else{
   assert.deepEqual(dimensions(clip,source),[1080,1920]);
   assert.match(ass,/HALLO!/);
   if(id==='viral-streamer'){
    const saved=require('../lib/editor').studioOptions(clip,{});
    assert.equal(saved.titleStyle,'story');
    assert.equal(saved.titlePlacement,'overlay');
    assert.ok(preview.some(e=>e.style==='Headline'&&e.from===0&&e.to===draft.end&&!e.text.includes('18E9FF')));
    assert.ok(!preview.some(e=>e.style==='Hook'));
   }else assert.ok(preview.some(e=>e.style==='Hook'));
  }
  output.add([clip.layout,clip.denoise,ass].join('|'));
 }
 assert.equal(output.size,7);
});

test('Compacte stijl wijzigt de gedeelde instellingen niet en oude presets blijven behouden',()=>{
 const compact=presetSettings('speaker','minimal');
 assert.equal(compact.captionSize,50);
 assert.equal(presetSettings('speaker').captionSize,70);
 assert.deepEqual(presetSettings('context'),{});
 assert.deepEqual(presetSettings('__proto__'),{});
});

test('Original zonder voorafgaande bronanalyse behoudt afmetingen en verbergt tekst',async()=>{
 const fs=require('node:fs/promises');
 const path=require('node:path');
 const media=require('../lib/media');
 await fs.mkdir('test-output',{recursive:true});
 const dir=await fs.mkdtemp(path.resolve('test-output','original-'));
 const src=path.join(dir,'source.mp4');
 await media.run(['-f','lavfi','-i','color=blue:s=640x360:r=10','-t','2','-c:v','libx264',src],
  undefined,undefined,undefined,undefined,true);
 const result=await media.render(src,{...draft,id:'test',revision:1,preset:'original'},dir);
 const info=await media.probe(path.join(dir,result.output));
 assert.deepEqual([info.width,info.height],[640,360]);
 assert.doesNotMatch(await fs.readFile(path.join(dir,'captions-test-1.ass'),'utf8'),/Dialogue:/);
});
