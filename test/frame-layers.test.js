'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const F=require('../public/framing');
const {validatedLayers,studioOptions,stageTrack}=require('../lib/editor');
const {graph,montageLayers,sceneRanges}=require('../lib/frame-layers');
const {cameraCoverage,sharedBox}=require('../lib/short-video');
const {captionsFor,claughCaptions}=require('../lib/short-captions');
const media=require('../lib/media');

const ratio=16/9;
const camera={x:0,y:.15,w:.24,h:.31};
function makeFrame(doc={},bands=false){
 const initial=F.initialLayers({layout:'camera',camera,...doc},ratio,bands);
 return {layout:doc.layout??'camera',origin:'viral',initial,...initial,shots:[]};
}
test('legacy split, lower facecam and title bands have the expected source and stage geometry',()=>{
 for(const gold of [false,true])for(const gameTop of [false,true]){
  const frame=makeFrame({gameTop,gameZoom:1.6,gameFocus:.92,gameY:.1},gold);
  assert.deepEqual(validatedLayers(frame),frame);
  const a=frame.camera,b=frame.gameplay;
  assert.equal(a.h,gold?676:768);assert.equal(b.h,gold?848:1152);
  assert.equal(gameTop?b.y:a.y,gold?198:0);
  assert.equal(gameTop?b.y+b.h:a.y+a.h,gameTop?a.y:b.y);
  assert.ok(Math.abs((1-b.sw)*.92-b.sx)<1e-6);
  assert.ok(Math.abs((1-b.sh)*.1-b.sy)<1e-6);
  assert.ok(Math.abs(a.sw*ratio/a.sh-a.w/a.h)<1e-5);
 }
});
test('contain keeps a complete phone inset and cover scales any layer without stretching it',()=>{
 const inset={x:.4,y:.1,w:.25,h:.8};
 const frame=makeFrame({inset});
 const placed=F.placed(frame.gameplay,ratio);
 assert.equal(placed.sw,inset.w);assert.equal(placed.sh,inset.h);
 assert.equal(placed.sx,inset.x);assert.equal(placed.sy,inset.y);
 assert.ok(placed.w<frame.gameplay.w&&placed.h===frame.gameplay.h);
 const edited=F.placed({...frame.camera,w:408,h:604},ratio);
 assert.ok(Math.abs(edited.sw*ratio/edited.sh-edited.w/edited.h)<1e-6);
 const wide=makeFrame({layout:'blur'});
 assert.equal(wide.camera.hidden,true);assert.equal(wide.gameplay.sw,1);
 assert.equal(wide.gameplay.fit,true);
});
test('shots inherit whole clip overrides and isolate a camera change from adjacent game edits',()=>{
 const original=makeFrame(),gameplay=F.layer({...original.gameplay,sx:.1});
 const camera=F.layer({...original.camera,x:130,w:500});
 const first=F.override(original,{gameplay},{start:1,end:8});
 const next=F.override(first,{camera},{start:3,end:6});
 assert.deepEqual(next.shots.map(s=>[s.start,s.end]),[[1,3],[3,6],[6,8]]);
 assert.deepEqual(F.layersAt(next,3),{camera,gameplay,background:'black'});
 assert.deepEqual(F.layersAt(next,6),{camera:original.camera,gameplay,background:'black'});
 assert.deepEqual(F.override(next,{camera:null},{start:3,end:6}),first);
 assert.deepEqual(F.override(next,{camera}),{...first,camera});
 assert.deepEqual(validatedLayers(next),next);
 assert.deepEqual(original,makeFrame());
});
test('frame draft persistence strips foreign fields and rejects dangerous or contradictory layers',()=>{
 const f=makeFrame();
 const safe=studioOptions({frameLayers:{...f,filter:'junk',camera:{...f.camera,extra:true}}},{}).frameLayers;
 assert.deepEqual(f,safe);assert.deepEqual(studioOptions({},{frameLayers:f}).frameLayers,f);
 assert.equal(studioOptions({frameLayers:null},{frameLayers:f}).frameLayers,null);
 for(const bad of [{x:'0,scale=0'},{w:Infinity},{y:-2},{h:1},{sx:1},{sh:0},{hidden:'false'}])
  assert.equal(validatedLayers({...f,camera:{...f.camera,...bad}}),null);
 for(const part of [{layout:'bad'},{background:'bad'},{shots:[{start:1,end:1,camera:f.camera}]},
    {shots:[{start:1,end:8,camera:f.camera},{start:2,end:6,gameplay:f.gameplay}]},
    {camera:{...f.camera,hidden:true},shots:[{start:1,end:4,gameplay:{...f.gameplay,hidden:true}}]}])
  assert.equal(validatedLayers({...f,...part}),null);
 assert.ok(F.activeLayers({layout:'camera',frameLayers:f}));
 assert.equal(F.activeLayers({layout:'camera',outputRatio:'1:1',frameLayers:f}),false);
 assert.equal(F.activeLayers({layout:'fit',frameLayers:f}),false);
});
test('source-time shots map to output across cuts, trims and playback speed without editing the saved draft',()=>{
 const f=F.override(makeFrame(),{background:'blur'},{start:11,end:23});
 const segments=[{start:10,end:15},{start:20,end:26}];
 const copy=montageLayers({frameLayers:f,segments,speed:2});
 assert.deepEqual(copy.shots.map(s=>[s.start,s.end]),[[.5,2.5],[2.5,4]]);
 assert.deepEqual(sceneRanges({frameLayers:copy,start:0,end:5.5},ratio).map(s=>[s.start,s.end]),[[0,.5],[.5,4],[4,5.5]]);
 assert.deepEqual(sceneRanges({frameLayers:f,start:10,end:15},ratio).map(s=>[s.start,s.end]),[[0,1],[1,5]]);
 assert.equal(f.shots[0].start,11);
});
test('opening a longer live source moves shot edits with their original footage',()=>{
 const frameLayers=F.override(makeFrame(),{background:'blur'},{start:12,end:14});
 const clip={sourceId:'old',id:'fixture',start:10,end:15,revision:1,frameLayers};
 const draft=require('../lib/extend-source').copyDraft(clip,{sourceId:'new',offset:40},60);
 assert.deepEqual(draft.frameLayers.shots,[{start:52,end:54,background:'blur'}]);
 assert.deepEqual(clip.frameLayers.shots,[{start:12,end:14,background:'blur'}]);
 assert.deepEqual(draft.frameLayers.camera,frameLayers.camera);
});
test('dragged subtitle coordinates match the export and leave the title untouched',()=>{
 const clip={...claughCaptions,start:0,end:3,captions:[{start:0,end:1,text:'Go'},{start:1,end:3,text:'Right there'}],
  hook:'Watch closely',titleStyle:'vault',titlePlacement:'overlay',titleY:350,layout:'camera'};
 const base=captionsFor(clip);
 const edited=captionsFor({...clip,captionX:445,captionBottom:900});
 const subtitles=edited.preview.filter(c=>c.style==='Caption');
 assert.equal(subtitles.length,2);
 for(const line of subtitles){
  assert.ok(line.text.includes('\\pos(445,1020)'));
  assert.ok(edited.ass.includes(line.text));
 }
 const titles=result=>result.preview.filter(c=>c.titleBox);
 assert.ok(titles(base).length);assert.deepEqual(titles(base),titles(edited));
 assert.deepEqual(captionsFor({...clip,captionX:0,captionBottom:0}),base);
 assert.equal(studioOptions({captionX:1200},{}).captionX,1080);
 assert.equal(studioOptions({captionX:'-1'},{}).captionX,0);
});
test('one safe horizontal anchor covers all spoken reveals and the dynamic shadow',()=>{
 const words=['See','that','shiny','coin'].map((text,i)=>({text,start:i*.5,end:(i+1)*.5}));
 const clip={start:0,end:2,captionX:1,captionBottom:850,captionSize:76,emphasis:true,
  captions:[{start:0,end:2,text:'See that shiny coin',words}],safeZone:'tiktok'};
 for(const settings of [claughCaptions,{captionProfile:'dynamic'}]){
  const {preview,ass}=captionsFor({...settings,...clip});
  const anchors=text=>[...text.matchAll(/\\pos\((\d+),/g)].map(m=>Number(m[1]));
  const all=anchors(ass);
  assert.ok(all.length>=4);assert.ok(all[0]>76&&all[0]<912);
  assert.equal(new Set(all).size,1);
  for(const cue of preview)assert.deepEqual(anchors(cue.text),[all[0]]);
  if(settings.captionProfile==='dynamic')assert.match(ass,/,CaptionShadow,/);
 }
});
test('manual focus preserves adjacent samples, interpolation and cuts in output time',()=>{
 const track={interval:.25,points:[.2,.3,.4,.5,.5,.6,.7,.8],cuts:[1,3,7]};
 const next=F.editTrack(track,.5,2,.75,true,1.5);
 assert.deepEqual(next.points,[.2,.3,.75,.75,.75,.75,.7,.8]);
 assert.deepEqual(next.cuts,[1,2,6,7]);
 assert.deepEqual(stageTrack(next,2),next);
 assert.equal(F.trackAt(track,.125),.2);
 assert.equal(F.trackAt({points:[0,1]},.5),.5);
 assert.equal(F.trackAt(next,1.49),.75);
 assert.equal(F.trackAt(next,1.5),.7);
 assert.deepEqual(track.cuts,[1,3,7]);
});
test('a centered face is insufficient if its edges are lost or a different speaker replaces the inset',()=>{
 const sample=(x,w=.08)=>({faces:[{x,y:.28,w,h:.15,score:.91}]});
 const stable=Array(8).fill(sample(.12));
 assert.deepEqual(cameraCoverage(stable,camera),{present:8,clipped:0,firstUnsafe:null});
 assert.equal(cameraCoverage([...stable,...Array(4).fill(sample(.23))],camera).firstUnsafe,8);
 assert.equal(cameraCoverage([...stable,...Array(4).fill(sample(.81))],camera).firstUnsafe,8);
 assert.equal(cameraCoverage([...stable,sample(.81)],camera).firstUnsafe,null);
 const group={faces:[sample(.42).faces[0],sample(.58).faces[0]],motion:Array(16).fill(0)};
 assert.ok(sharedBox(Array(10).fill(group),ratio));
 group.motion[0]=.4;
 assert.equal(sharedBox(Array(10).fill(group),ratio),undefined);
});
test('four synthetic frames keep the chosen panels, normalized source and shot boundary in FFmpeg',async t=>{
 try{await fs.access(media.ffmpeg)}catch{return t.skip('Local FFmpeg is unavailable')}
 const layer=(x,y,w,h,sx)=>F.layer({x,y,w,h,sx,sy:0,sw:.45,sh:1});
 const frame=makeFrame();
 frame.camera=layer(0,0,1080,768,0); // red left source
 frame.gameplay=layer(0,768,1080,1152,.55); // blue right source
 const moved=layer(540,0,540,768,0);
 const next=F.override(frame,{camera:moved},{start:12.5,end:13});
 const filter=graph({start:12,end:13,frameLayers:next},ratio,'','blank.ass').replace('ass=blank.ass','scale=54:96,format=rgb24');
 const input='color=red:s=128x72:r=4:d=1,drawbox=x=64:y=0:w=64:h=72:color=blue:t=fill';
 const {data}=await media.run(['-filter_complex_threads','1','-f','lavfi','-i',input,'-filter_complex',filter,
  '-map','[out]','-threads','1','-f','rawvideo','pipe:1'],undefined,1024*1024,undefined,undefined,true);
 assert.equal(data.length,54*96*3*4);
 const rgb=(frame,x,y)=>{const index=((frame*96+y)*54+x)*3;return [...data.subarray(index,index+3)]};
 for(let i=0;i<4;i++){
  const [red,green,blue]=rgb(i,10,16);
  assert.ok(green<12&&blue<12&&(i<2?red>230:red<12));
  assert.ok(rgb(i,42,16)[0]>230);
  assert.ok(rgb(i,10,70)[2]>230);
 }
});
test('one-frame shots do not remove frames from the final video clock',async t=>{
 try{await fs.access(media.ffmpeg)}catch{return t.skip('Local FFmpeg is unavailable')}
 const frame=makeFrame();
 const hidden={...frame.camera,hidden:true};
 let next=F.override(frame,{camera:hidden},{start:.125,end:.25});
 next=F.override(next,{gameplay:{...frame.gameplay,hidden:true}},{start:.25,end:.375});
 const filter=graph({start:0,end:1,frameLayers:next},ratio,'','blank.ass').replace('ass=blank.ass','scale=54:96,format=rgb24');
 const {data}=await media.run(['-filter_complex_threads','1','-f','lavfi','-i','color=blue:s=128x72:r=8:d=1',
  '-filter_complex',filter,'-map','[out]','-threads','1','-r','8','-fps_mode','cfr','-f','rawvideo','pipe:1'],
  undefined,1024*1024,undefined,undefined,true);
 assert.equal(data.length,54*96*3*8);
 const blue=(i,y)=>data[((i*96+y)*54+12)*3+2]>230;
 for(let i=0;i<8;i++){
  assert.equal(blue(i,10),i!==1);
  assert.equal(blue(i,70),i!==2);
 }
});
