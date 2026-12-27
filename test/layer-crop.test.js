'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const crop=require('../public/layer-crop');
const {previewBox}=require('../public/layers');
const {compose,options}=require('../lib/layers');
const {studioOptions}=require('../lib/editor');
const media={width:474,height:232,duration:20,audio:true};
const region={sourceWidth:474,sourceHeight:232,left:42,top:8,width:378,height:210};
const replay={id:'a',kind:'replay',seek:1.75,at:.35,duration:1.1,x:.5,y:0,size:1,mute:true,rate:.5};
const insert={...replay,kind:'insert',assetId:'angle',credit:'Own angle',cleared:true,rate:undefined};
const doc={sourceId:'src',start:1,end:3};
function render(row,m=media){
 const extra=[];
 const graph=compose({...doc,layers:[row]},media,['-vf','null,ass=unused'],extra,{},
  ()=>({file:__filename,media:m}),[])('anull')[1];
 return {graph,extra};
}
test('source rectangle and 1:2 preview have the same edges and preserve independent framing',()=>{
 const r=crop.project(region,media,237,116);
 assert.deepEqual(r,{sx:21,sy:4,sw:189,sh:105,w:378,h:210});
 assert.deepEqual(previewBox(insert,540,960,r.w,r.h,{w:1080,h:1920}),{x:0,y:0,w:540,h:300});
 for(const row of [replay,insert]){
  const {graph,extra}=render({...row,crop:region});
  assert.match(graph,/,crop=378:210:42:8,scale=1080:600,setsar=1,/);
  assert.match(graph,/overlay=0:0:/);
  assert.deepEqual(extra,render(row).extra);
  assert.deepEqual(studioOptions({contrast:1},{...doc,layers:[{...row,crop:region}]}).layers[0].crop,region);
  assert.equal(row.crop,undefined);
 }
});
test('pixel aspect is corrected once after cropping, irrespective of the proxy size',()=>{
 const m={...media,sar:1.25};
 const p=crop.project(region,m,355,140);
 assert.equal(p.w,472.5);assert.equal(p.h,210);
 assert.ok(Math.abs((p.sx+p.sw)/355-(42+378)/474)<1e-8);
 assert.match(render({...insert,crop:region},m).graph,/crop=378:210:42:8,scale=1080:480,setsar=1/);
});
test('moving an edge keeps opposite edges fixed and accepts only even, bounded rectangles',()=>{
 const f=crop.bounds(media);
 assert.ok(crop.full(f));
 assert.deepEqual(crop.move(crop.move(f,'nw',42,8),'se',-54,-14),region);
 for(const edge of ['move','nw','ne','se','sw'])for(const x of [-999,-6,0,9,901])for(const y of [-999,-4,0,9,991]){
  const r=crop.move(region,edge,x,y);
  assert.deepEqual(crop.validate(r,media),r);
  if(edge==='move'){assert.equal(r.width,region.width);assert.equal(r.height,region.height)}
  if(edge.includes('n'))assert.equal(r.top+r.height,218);
  if(edge.includes('w'))assert.equal(r.left+r.width,420);
 }
 assert.equal(crop.full(crop.bounds({width:511,height:269})),true);
 assert.equal(crop.full(region),false);
});
test('reject malformed or stale crop data, never project onto another resolution at export',()=>{
 for(const bad of [{width:-2},{top:7},{left:NaN},{left:98},{height:242},{width:Infinity},
  {left:'0,scale=2:2'},{height:2.5},{sourceWidth:0},{sourceHeight:1e12}]){
  assert.throws(()=>options({layers:[{...insert,crop:{...region,...bad}}]}),/uitsnede/);
 }
 for(const kind of ['effect','text','transition','sound'])assert.throws(()=>options({layers:[{kind,crop:region}]}),/beeldlaag/);
 assert.throws(()=>render({...insert,crop:region},{...media,width:480}),/afmetingen/);
 assert.throws(()=>crop.project(region,{...media,height:240},120,60),/afmetingen/);
 assert.deepEqual(options({layers:[{...replay,crop:{...region,file:'ignored'}}]}).layers[0].crop,region);
 assert.ok(!Object.hasOwn(options({layers:[replay]}).layers[0],'crop'));
 assert.doesNotMatch(render(replay).graph,/,crop=/);
});
