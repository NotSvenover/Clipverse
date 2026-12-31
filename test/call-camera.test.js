'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const {classify,callPanels,callFraming,detect}=require('../lib/inset-video');
const faces=require('../lib/faces'),{framingFor}=require('../lib/short-video');
const F=require('../public/framing');
const width=384,height=224,ratio=16/9,media={width:1920,height:1080};
const clip={preset:'viral-streamer',layout:'viral',start:10,end:14,captions:[]};

function frame({right=false,other=false,cam=true,shirt=false,shadow=false,left=142,end=242,top=0,bottom=224,scale=1}={}){
 const buffer=Buffer.alloc(width*height*3*scale*scale);
 const fill=(x1,y1,x2,y2,v)=>{
  for(let y=y1*scale;y<y2*scale;y++){
   const row=y*width*scale;
   buffer.fill(v,3*(row+x1*scale),3*(row+x2*scale));
  }
 };
 fill(left,top,end,bottom,130);
 if(shadow)fill(end-14,0,end,180,4);
 if(cam)fill(right?278:0,0,right?384:106,62,100);
 if(shirt)fill(right?320:6,49,right?378:64,62,12);
 if(other)fill(right?0:278,0,right?106:384,62,100);
 for(let row=4;row<36;row+=6)fill(right?5:284,row,right?100:379,row+2,170);
 fill(right?10:367,92,right?17:374,150,230);
 return buffer;
}
const panel=options=>callPanels(frame(options),0,width,height);
function samples(right=false){
 const p=panel({right});
 return Array.from({length:16},(_,i)=>({
  callPanels:{...p},inset:null,
  faces:[
   {x:right?.86:.14,y:.15,w:.04,h:.08,score:.84},
   {x:.49+i*.0008,y:.56,w:.18,h:.4,score:.93},
   {x:.58,y:.16,w:.04,h:.10,score:.86}
  ],
  motion:Array.from({length:16},(_,k)=>k===7?.06:k===(right?13:2)?.01:0)
 }));
}

test('only the 4 Hz framing grid records call panels, leaving the moment selector unchanged',async()=>{
 // Exercise the real pixel loop without a video decoder, model or private footage.
 const mod={},data=frame();
 const output={};
 for(const stride of [8,16,32])for(const key of ['cls','obj','bbox'])output[key+'_'+stride]={data:[]};
 const model={Tensor:class{},InferenceSession:{create:async()=>({run:async()=>output})}};
 vm.runInNewContext(fs.readFileSync(require.resolve('../lib/faces'),'utf8'),{
  module:mod,__dirname,require:name=>{
   if(name==='node:fs')return {existsSync:()=>true};
   if(name==='onnxruntime-node')return model;
   return name.startsWith('./')?require('../lib/'+name.slice(2)):require(name);
  }
 });
 for(const fps of [1,4,5]){
  const [s]=await mod.exports.track('fake',media,0,1/fps,null,true,fps,false,{width,height,fps,data});
  assert.equal(s.inset,null);
  assert.deepEqual(s.callPanels,fps===4?panel():undefined);
  assert.equal(detect([s,s,s]),null);
 }
});

test('a centered phone needs two tall edges, dark gutters and exactly one complete top camera',()=>{
 for(const right of [false,true]){
  const data=frame({right,scale:2});
  const p=callPanels(Buffer.concat([Buffer.alloc(data.length),data]),data.length,width*2,height*2);
  assert.equal(p.right,right);
  assert.ok(p.margin<=142/width&&p.margin>.36);
 }
 for(const invalid of [{cam:false},{other:true},{top:68},{bottom:136},{left:132},{end:225},{left:0,end:384}]){
  assert.equal(panel(invalid),undefined,JSON.stringify(invalid));
 }
 for(const x of [18,282]){
  const replay=frame();
  for(let y=116;y<170;y++)replay.fill(140,3*(y*width+x),3*(y*width+x+80));
  assert.equal(callPanels(replay,0,width,height),undefined);
 }
 assert.equal(classify(frame(),0,width,height),null);
});

test('a missed host does not make the caller the host, and the same complete phone reaches editable layers',async t=>{
 let grid;
 t.mock.method(faces,'track',async()=>grid);
 for(const right of [false,true]){
  grid=samples(right);
  const hostCamera=F.host(grid,ratio);
  for(const s of grid.slice(4,6))s.faces.shift();
  const before=structuredClone(grid);
  for(const bands of [false,true]){
   const doc={...clip,hostCamera,titleStyle:'gold',hook:bands?'Answer':''};
   const out=await framingFor('fake',media,doc);
   assert.equal(out.layout,'camera');
   assert.ok(out.camera.w>hostCamera.w*1.35);
   assert.equal(out.camera.x>.5,right);
   assert.ok(out.inset.x<=142/width&&out.inset.x+out.inset.w>=242/width);
   assert.equal(out.inset.y,0);
   assert.equal(out.inset.h,1);
   const layers=F.initialLayers({...doc,...out},ratio,bands);
   assert.equal(layers.gameplay.fit,true);
   assert.equal(layers.gameplay.sh,1);
   assert.ok(Math.abs(layers.camera.sw-out.camera.w)<1e-6);
   assert.ok(Math.abs(layers.gameplay.sw-out.inset.w)<1e-6);
  }
  assert.deepEqual(grid,before);
 }
});

test('a saved export keeps call framing when the self-view resembles an in-person group',async t=>{
 const grid=samples();
 for(const {faces} of grid){faces[0].h=.115;faces[2].h=.1}
 assert.equal(F.groupScene(grid),true);
 t.mock.method(faces,'track',async()=>grid);
 const direct={...clip,directDraft:true,protected:true,revision:3,locks:{},fitInset:true};
 const out=await framingFor('fake',media,direct);
 assert.equal(out.layout,'camera');
 assert.equal(out.inset.h,1);
 assert.deepEqual(await framingFor('fake',media,{...direct,protected:false}),out);
 assert.equal(callFraming({...direct,locks:{camera:true}},grid,ratio,false),undefined);
});

test('dark clothing over half of the webcam base still leaves a measurable edge on the other half',async t=>{
 let grid;
 t.mock.method(faces,'track',async()=>grid);
 for(const right of [false,true]){
  grid=samples(right);
  const normal=await framingFor('fake',media,clip);
  grid[12].callPanels=panel({right,shirt:true});
  assert.ok(grid[12].callPanels);
  assert.deepEqual(await framingFor('fake',media,clip),normal);
 }
});

test('a momentary shadow needs the same measured phone edge before and after it',()=>{
 const grid=samples();
 grid[6].callPanels=panel({shadow:true});
 grid[6].faces.splice(1,1);
 assert.deepEqual(callFraming(clip,grid,ratio,false),callFraming(clip,samples(),ratio,false));
 for(const i of [0,5,7,15]){
  const cut=samples();
  cut[6].callPanels=cut[i].callPanels=grid[6].callPanels;
  assert.equal(callFraming(clip,cut,ratio,false),null);
 }
 grid[6].callPanels=panel({shadow:true,left:143,end:241});
 assert.equal(callFraming(clip,grid,ratio,false),null);
 grid[6].callPanels=panel({shadow:true});
 grid[6].faces.shift();
 assert.equal(callFraming(clip,grid,ratio,false),null);
});

test('a sustained hand over a face needs a stable camera, a visible guest and matching host positions at both ends',()=>{
 const doc={...clip,end:22},grid=[...samples(),...samples(),...samples()];
 for(const s of grid.slice(14,27))s.faces.shift();
 assert.ok(callFraming(doc,grid,ratio,false));
 for(const change of [
  s=>s[27].faces[0].x+=.04,s=>s[15].motion[2]=.12,s=>s[27].motion[2]=.12,s=>s[19].faces.shift(),
  s=>s.slice(27,31).forEach(f=>f.faces.shift()),s=>s.push(...s.splice(0,27))
 ]){
  const bad=structuredClone(grid);
  change(bad);
  assert.equal(callFraming(doc,bad,ratio,false),null,String(change));
 }
});

test('a short edit can include a verified occlusion and an independent phone freeze',()=>{
 const doc={...clip,end:26},grid=Array.from({length:4},()=>samples()).flat();
 // After trimming a long call, a single quiet occlusion occupies a larger fraction of the cut.
 for(const s of grid.slice(15,27))s.faces.shift();
 for(const s of grid.slice(40,48))s.faces.shift();
 for(const s of grid.slice(3,10))s.faces.splice(1,1);
 assert.ok(callFraming(doc,grid,ratio,false));
 const changed=structuredClone(grid);
 changed[18].motion[0]=.12;
 assert.equal(callFraming(doc,changed,ratio,false),null);
 const repeated=structuredClone(grid);
 for(const s of repeated.slice(54,62))s.faces.shift();
 assert.equal(callFraming(doc,repeated,ratio,false),null);
});

test('a desktop cut, panel shift or unsafe speaker keeps the entire shot visible',async t=>{
 let grid;
 t.mock.method(faces,'track',async()=>grid);
 for(const change of [
  s=>delete s[0].callPanels,s=>delete s[7].callPanels,s=>delete s.at(-1).callPanels,s=>s.pop(),
  s=>s[6].callPanels.margin-=.02,s=>s[7].callPanels.h-=.04,s=>s[8].callPanels.right=true,
  s=>s[4].faces[0].y=.25,s=>s[6].faces.push({...s[6].faces[0],x:.88}),
  s=>s.forEach(f=>f.faces[0].score=.73),s=>s.forEach(f=>f.callPanels=panel({bottom:184})),
  s=>s.forEach(f=>f.motion[7]=0),s=>s.forEach(f=>f.motion[2]=0),
  s=>s.slice(5).forEach(f=>f.faces.shift()),s=>s.slice(6).forEach(f=>f.faces.splice(1,1))
 ]){
  grid=samples();
  change(grid);
  const result=await framingFor('fake',media,clip);
  assert.equal(result.layout,'blur',String(change));
  assert.equal(result.inset,undefined);
  assert.equal(result.shared,undefined);
  assert.match(result.warnings[0],/volledig beeld/i);
 }
});

test('a guest already cropped by the original phone stays full-height with a review warning',async t=>{
 const grid=samples();
 t.mock.method(faces,'track',async()=>grid);
 for(const s of grid)Object.assign(s.faces[1],{x:.47,y:.66,w:.31,h:.77});
 const result=await framingFor('fake',media,clip);
 assert.equal(result.layout,'camera');
 assert.equal(result.inset.y,0);
 assert.equal(result.inset.h,1);
 assert.match(result.warnings[0],/oorspronkelijke telefoonbeeld/);
});

test('desktop, phone self-view alone, locks and explicit framing choices cannot activate call fitting',()=>{
 const grid=samples();
 assert.ok(callFraming(clip,grid,ratio,false));
 const desktop=grid.map(({callPanels,...rest})=>rest);
 const mini=grid.map(s=>({...s,faces:[s.faces[0],s.faces[2]]}));
 for(const frames of [desktop,mini])assert.equal(callFraming(clip,frames,ratio,false),undefined);
 for(const edit of [
  {layout:'manual'},{manual:true},{manualCrop:true},{camera:{}},{frameLayers:{}},{fitInset:false},
  {hostCamera:null},{groupScene:true},{preset:'gaming'},{zoom:1.5},{locks:{layout:true}},
  {locks:{camera:true}},{locks:{gameplay:true}},{narrative:{preserveScreen:true}},{outputRatio:'1:1'}
 ])assert.equal(callFraming({...clip,...edit},grid,ratio,false),undefined,JSON.stringify(edit));
});
