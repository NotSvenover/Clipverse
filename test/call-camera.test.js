'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const {classify,callPanels,callFraming,detect}=require('../lib/inset-video');
const faces=require('../lib/faces'),{framingFor}=require('../lib/short-video');
const panels=require('../lib/stream-panels'),{discovered}=require('../lib/story-sequence');
const {presetSettings}=require('../lib/short-presets'),{studioOptions}=require('../lib/editor');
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

test('a verified phone overrides a provisional group from automatic selection, never an explicit framing choice',async t=>{
 const grid=samples();
 for(const {faces} of grid){faces[0].h=.115;faces[2].h=.1}
 const coarse=F.scene(grid.filter((_,i)=>i%4===0),ratio,0,4);
 assert.deepEqual(coarse,{groupScene:true,hostCamera:null});
 const doc={...clip,...coarse,autoGenerated:true,review4:true};
 t.mock.method(faces,'track',async()=>grid);
 const out=await framingFor('fake',media,doc);
 assert.equal(out.layout,'camera');
 assert.equal(out.inset.h,1);
 for(const changes of [{autoGenerated:false},{fitInset:false},{locks:{camera:true}},{manual:true}])
  assert.equal((await framingFor('fake',media,{...doc,...changes})).inset,undefined);
 for(const s of grid)delete s.callPanels;
 assert.equal((await framingFor('fake',media,doc)).layout,'blur');
});

test('the editor keeps a measured call during a title edit and discards stale evidence after a cut',()=>{
 const code=fs.readFileSync(require.resolve('../public/editor.js'),'utf8');
 const draft=new Function('defaults',code.slice(code.indexOf('function draftCamera('),code.indexOf('function elapsedAt('))+
  '\nreturn draftCamera;')({cropX:.5,cropY:.5,zoom:1});
 const segments=[{start:10,end:14}],measurement=callFraming(clip,samples(),ratio,false);
 const asset={...measurement,layout:'camera',sourceSegments:segments};
 const saved={...clip,groupScene:true,autoGenerated:true,export:asset};
 const doc={...clip,segments,hook:'What happened?'};
 const expected={camera:asset.camera,inset:asset.inset};
 assert.deepEqual(draft(doc,saved),expected);
 assert.deepEqual(draft(doc,saved,{...asset,camera:{x:.08}}),{...expected,camera:{x:.08}});
 for(const change of [{fitInset:false},{preset:'gaming'},{layout:'manual'},{segments:[{start:11,end:15}]}])
  assert.deepEqual(draft({...doc,...change},saved),{});
 assert.deepEqual(draft(doc,saved,{layout:'blur'}),{});
 assert.deepEqual(draft(doc,{...saved,autoGenerated:false}),{});
 const manual={...doc,layout:'camera',cropX:.5,cropY:.5,zoom:1};
 assert.deepEqual(draft(manual,{...saved,camera:{x:.2}}),{camera:{x:.2}});
 assert.deepEqual(draft({...manual,zoom:1.1},{...saved,camera:{x:.2}}),{});
});

const source={id:'video',file:'virtual',media:{...media,duration:90,audio:true}};
function story(kind,overrides={}){
 const initial={...clip,...presetSettings('viral-streamer','bold'),sourceId:source.id,kind,
  autoGenerated:true,interest:true,storyArc:true,revision:1,review:'pending',
  layout:'blur',inputMedia:source.media,shared:{x:0,w:1},trimFooter:0,titlePlacement:'overlay',
  segments:[{start:10,end:14}],peak:12,captions:[
   {start:10.1,end:11.5,text:'Are you coming tomorrow?'},{start:12,end:13.8,text:'Yes, I am.'}
  ],...overrides};
 return discovered(initial,source,{kind,reason:'The question and answer belong together.'});
}

test('automatic dialogue stories reach the same call framing on first export and after a title edit',async t=>{
 const grid=samples();
 t.mock.method(faces,'track',async(file,info,start,end,signal,adaptive,fps)=>{
  assert.deepEqual([file,info,start,end,adaptive,fps],[source.file,source.media,10,14,true,4]);
  return grid;
 });
 for(const kind of ['call-challenge','unit-price','withdrawn-plan','dialogue-story']){
  const c=story(kind),before=structuredClone(c);
  assert.equal(c.layout,'blur');
  assert.ok(c.frameLayers);
  const selected=await panels.propose(c,source);
  assert.deepEqual(c,before);
  assert.equal(selected.storyEdit.visual,'call');
  assert.equal(selected.layout,'viral');
  assert.equal(selected.frameLayers,undefined);
  assert.equal(selected.shared,undefined);
  assert.equal(selected.captionBottom,0);
  assert.equal(selected.captions,c.captions);
  assert.equal(selected.segments,c.segments);
  const result=await framingFor(source.file,source.media,selected);
  assert.equal(result.layout,'camera');
  assert.equal(result.inset.h,1);
  const saved={...selected,...studioOptions({},selected),revision:2,protected:true,title:'Edited'};
  assert.deepEqual(await framingFor(source.file,source.media,saved),result);
  const manual={...saved,...studioOptions({fitInset:false},saved)};
  assert.equal((await framingFor(source.file,source.media,manual)).inset,undefined);
 }
 const anchor=F.scene(grid,ratio,0,4);
 const withHost=story('dialogue-story',anchor);
 assert.deepEqual((await panels.propose(withHost,source)).hostCamera,anchor.hostCamera);
 assert.equal(story('another-story',anchor),undefined);
 assert.equal(story('dialogue-story',{...anchor,locks:{camera:true}}),undefined);
});

test('a desktop, changed phone, or existing custom shot keeps the original story intact',async t=>{
 let grid=samples();
 const c=story('dialogue-story'),before=structuredClone(c);
 const read=t.mock.method(faces,'track',async()=>grid);
 const moved=structuredClone(c.frameLayers);
 moved.gameplay.x+=6;
 for(const edit of [
  {fitInset:false},{locks:{gameplay:true}},{keepOriginalEdit:true},{manualCrop:true},{protected:true},
  {preset:'gaming'},{captionBottom:570},{shared:{x:.08,w:.84}},{frameLayers:moved},{revision:2},
  {segments:[{start:10,end:11},{start:12,end:14}]},{storyEdit:{...c.storyEdit,visual:'webcam'}}
 ])assert.equal(await panels.propose({...c,...edit},source),undefined,JSON.stringify(edit));
 for(const edit of [{temporary:true},{private:true},{liveWindow:{}},{breaks:[{start:11,end:13,confirmed:true}]}])
  assert.equal(await panels.propose(c,{...source,...edit}),undefined);
 assert.equal(read.mock.callCount(),0);
 const selected=await panels.propose(c,source);
 delete grid[9].callPanels;
 assert.equal(await panels.propose(c,source),undefined);
 grid=grid.map(({callPanels,...rest})=>rest);
 assert.equal(await panels.propose(c,source),undefined);
 const changed=await framingFor(source.file,source.media,selected);
 assert.equal(changed.layout,'blur');
 assert.equal(changed.inset,undefined);
 assert.deepEqual(c,before);
});

test('a late manual camera adjustment or cancellation takes precedence over pending panel measurements',async t=>{
 const c=story('dialogue-story'),controller=new AbortController();
 const read=t.mock.method(faces,'track',async()=>{
  c.frameLayers.gameplay.x+=6;
  return samples();
 });
 assert.equal(await panels.propose(c,source),undefined);
 assert.equal(read.mock.callCount(),1);
 controller.abort();
 await assert.rejects(panels.propose(story('dialogue-story'),source,controller.signal),{name:'AbortError'});
 assert.equal(read.mock.callCount(),1);
});

test('a dialogue can remove an interruption while preserving one verified phone layout across both cuts',async t=>{
 const segments=[{start:10,end:14},{start:19,end:23}];
 const c=story('withdrawn-plan',{end:23,segments,peak:20,captions:[
  {start:10.1,end:12,text:'Are we still going?'},{start:20,end:22.3,text:'No, they changed the date.'}
 ]});
 const s={...source,breaks:[{start:14,end:19,confirmed:true}]};
 const before=structuredClone(c),ranges=[];
 let second=samples();
 t.mock.method(faces,'track',async(file,info,start,end)=>{
  if(file==='joined')return [...samples(),...second];
  ranges.push({start,end});
  return start===10?samples():second;
 });
 assert.equal(c.storyEdit.cuts,1);
 const selected=await panels.propose(c,s);
 assert.deepEqual(ranges,segments);
 assert.equal(selected.storyEdit.visual,'call');
 assert.deepEqual(selected.segments,segments);
 assert.deepEqual(selected.captions,c.captions);
 const joined={...selected,start:0,end:8,segments:undefined};
 const out=await framingFor('joined',source.media,joined);
 assert.equal(out.layout,'camera');
 assert.equal(out.inset.h,1);
 assert.ok(out.camera.x<.1);
 for(const other of [
  samples(true), // One valid call on either side cannot share a crop.
  samples().map(({callPanels,...rest})=>rest),
  samples().map(frame=>({...frame,faces:[{x:.28,y:.35,h:.22,w:.1,score:.95},{x:.7,y:.36,h:.23,w:.1,score:.95}]}))
 ]){
  second=other;
  assert.equal(await panels.propose(c,s),undefined);
  assert.equal((await framingFor('joined',source.media,joined)).layout,'blur');
 }
 assert.equal(panels.eligible(c,{...s,breaks:[{start:19.2,end:20,confirmed:true}]}),false);
 assert.deepEqual(c,before);
});

test('a short reply needs two full call shots and uninterrupted proof in between',async t=>{
 const reply={start:16,end:17.78},segments=[{start:10,end:14},reply,{start:20,end:24}];
 const c=story('call-challenge',{segments,end:24,peak:21,captions:[
  {start:10.1,end:12,text:'Are you coming?'},{start:16.1,end:17.6,text:'When should I be there?'},
  {start:21,end:23,text:'Next week.'}
 ]});
 let middle=samples().slice(0,7);
 t.mock.method(faces,'track',async(file,info,start)=>start===reply.start?middle:samples());
 assert.equal(callFraming({...clip,...reply},middle,ratio,false),null);
 assert.equal((await panels.propose(c,source)).storyEdit.visual,'call');
 for(const change of [frame=>frame.faces.shift(),frame=>frame.faces.splice(1,1),
  frame=>delete frame.callPanels,frame=>frame.callPanels.partial=true,frame=>frame.callPanels.tall=false]){
  middle=samples().slice(0,7);
  change(middle[3]);
  assert.equal(await panels.propose(c,source),undefined);
 }
 middle=samples(true).slice(0,7);
 assert.equal(await panels.propose(c,source),undefined);
});

test('a guest in profile needs a fixed self-view, continuous host and a moving phone until the face returns',async t=>{
 const c=story('dialogue-story',{end:26,segments:[{start:10,end:26}],peak:24,captions:[
  {start:10.1,end:12,text:'Are you free?'},{start:24,end:25.7,text:'Yes, next week.'}
 ]});
 const before=structuredClone(c);
 let coarse,fine;
 t.mock.method(faces,'track',async(file,info,start,end,signal,adaptive,fps,detail)=>detail?fine:coarse);
 for(const side of [false,true]){
  coarse=Array.from({length:4},()=>samples(side)).flat();
  for(const sample of coarse.slice(24,34))sample.faces.splice(1,1);
  fine=structuredClone(coarse);
  for(const sample of coarse.slice(20,30))sample.faces.shift();
  const out=await panels.propose(c,source);
  assert.equal(out.storyEdit.visual,'call');
  assert.ok(F.activeLayers(out));
  const scene=F.layersAt(out.frameLayers,16),phone=F.placed(scene.gameplay,ratio);
  assert.equal(scene.background,'blur');
  assert.ok(phone.fit&&phone.sy===0&&phone.sh===1&&phone.sx<=fine[0].callPanels.margin);
  assert.equal(1920-out.captionBottom,phone.y);
  assert.equal(F.layersAt(out.frameLayers,c.end).camera.hidden,true);
  assert.deepEqual(F.layersAt(out.frameLayers,25),scene);
  for(const change of [
   g=>delete g[28].callPanels,g=>g[28].faces.pop(),g=>g[28].faces[0].y=.26,
   g=>g[28].motion.fill(0),g=>g[34].motion[7]=.3,g=>g[34].faces[1].y=.94,
   g=>g[28].faces.push({...g[28].faces[0],x:.86}),g=>g[28].callPanels.right=!side,
   g=>g.slice(34,40).forEach(s=>s.faces.splice(1,1))
  ]){
   const original=fine;
   fine=structuredClone(original);change(fine);
   assert.equal(await panels.propose(c,source),undefined,String(change));
   fine=original;
  }
 }
 assert.deepEqual(c,before);
});

test('a short cut with a lost webcam needs a second measurement and only a verified pause hides the phone',async t=>{
 const segments=[{start:10,end:14},{start:18,end:30},{start:35,end:38}];
 const c=story('dialogue-story',{end:38,segments,peak:36,captions:[
  {start:10.1,end:12,text:'I checked the price.'},{start:21,end:25,text:'It costs ten each.'},
  {start:36,end:37.5,text:'For one?'}
 ]});
 const coarse=[samples(),[...samples(),...samples(),...samples()],samples().slice(0,12)];
 for(const r of coarse[1].slice(20,28)){
  r.faces.splice(1,1);
  r.motion[7]=.001;
 }
 for(const i of [20,28])coarse[1][i].motion.fill(.15,7,9);
 const fine=structuredClone(coarse);
 for(const r of coarse[2].slice(0,11))r.faces.shift();
 const reads=[];
 let second=fine;
 t.mock.method(faces,'track',async(file,info,start,end,signal,adaptive,fps,detail)=>{
  reads.push({start,end});
  return (detail?second:coarse)[segments.findIndex(s=>s.start===start)];
 });
 const out=await panels.propose(c,source);
 assert.deepEqual(reads,[...segments,...segments]);
 assert.equal(out.storyEdit.visual,'call');
 assert.deepEqual(out.captions,c.captions);
 assert.deepEqual(out.segments,segments);
 const {montageLayers,sceneRanges}=require('../lib/frame-layers');
 const frame=montageLayers(out);
 const ranges=sceneRanges({...out,frameLayers:frame,start:0,end:19},ratio);
 assert.deepEqual(ranges.map(r=>[r.start,r.end,r.scene.planes.length]),[[0,9,2],[9,11,1],[11,19,2]]);
 for(const r of ranges)assert.deepEqual(r.scene.planes.at(-1),ranges[0].scene.planes.at(-1));
 assert.equal(F.layersAt(out.frameLayers,16).camera.hidden,true);
 for(const change of [g=>g[2][4].faces.shift(),g=>g[2][0].callPanels.right=true,
  g=>delete g[1][23].callPanels,g=>g[1][23].faces[0].y=.26,g=>g[0].pop()]){
  second=structuredClone(fine);change(second);
  assert.equal(await panels.propose(c,source),undefined,String(change));
 }
 for(const change of [g=>g[1][20].motion.fill(0),g=>g[1][21].motion[7]=.05,
  g=>g[1][24].faces.pop(),g=>g[1][28].faces[1].x=.58]){
  second=structuredClone(fine);change(second);
  const ordinary=await panels.propose(c,source);
  assert.ok(ordinary.frameLayers.shots.every(s=>!s.gameplay.hidden),String(change));
 }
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
