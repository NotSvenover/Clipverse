'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const F=require('../public/framing');
const {validatedLayers,sceneRanges,montageLayers}=require('../lib/frame-layers');
const ratio=16/9;
const protect={keepShots:true};

function mixed(){
 const initial=F.initialLayers({layout:'blur'},ratio);
 const crop=(start,end,sx)=>({start,end,gameplay:F.layer({...initial.gameplay,sx,sw:.32})});
 return {layout:'blur',origin:'blur',...initial,initial,shots:[crop(1,2,.34),crop(4,5,.31)]};
}
const edges=list=>list.map(({start,end})=>[start,end]);
const ranges=(frame,segments=[{start:0,end:6}])=>F.shotRanges(segments,frame.shots);

test('one continuous source has a wide opening, two crops, a wide interval and a tail',()=>{
 const frame=mixed(),before=structuredClone(frame);
 const list=ranges(frame);
 assert.deepEqual(edges(list),[[0,1],[1,2],[2,4],[4,5],[5,6]]);
 assert.deepEqual(list.map(({start})=>F.layersAt(frame,start).gameplay.sw),[1,.32,1,.32,1]);
 assert.deepEqual(frame,before);
});
test('shot navigation follows montage order, clips outside shots and preserves cut boundaries',()=>{
 const frame=mixed();
 const segments=[{start:4.5,end:5.5},{start:.2,end:1.75},{start:2,end:3},{start:3,end:4}];
 assert.deepEqual(edges(ranges(frame,segments)),[[4.5,5],[5,5.5],[.2,1],[1,1.75],[2,3],[3,4]]);
 assert.deepEqual(F.shotRanges(segments),segments);
 assert.deepEqual(edges(montageLayers({frameLayers:frame,segments,speed:2}).shots),
  [[0,.25],[.9,1.275]]);
});
test('editing the middle wide gap and resetting a crop preserve other source times and selectable edges',()=>{
 const frame=mixed(),list=ranges(frame);
 const changed=F.override(frame,{gameplay:F.layer({...frame.gameplay,y:380,h:608})},list[2],protect);
 assert.deepEqual(changed.shots[0],frame.shots[0]);
 assert.deepEqual(changed.shots[2],frame.shots[1]);
 assert.equal(F.layersAt(changed,2).gameplay.y,380);
 const reset=F.override(changed,{gameplay:null},list[1],protect);
 assert.deepEqual(validatedLayers(reset),reset);
 assert.deepEqual(edges(ranges(reset)),edges(list));
 for(const time of [.5,2,3.8,4,5.7])assert.deepEqual(F.layersAt(reset,time),F.layersAt(changed,time));
 assert.deepEqual(F.layersAt(reset,1.5),frame.initial);
 assert.equal(sceneRanges({start:0,end:6,frameLayers:reset},ratio).length,4);
});
test('equal-looking adjacent shots stay individually editable without changing legacy merging',()=>{
 const frame=mixed();
 frame.shots[1].start=2;
 const same={gameplay:frame.shots[0].gameplay},segment={start:2,end:5};
 const grouped=F.override(frame,same,segment);
 assert.deepEqual(edges(grouped.shots),[[1,5]]);
 const separate=F.override(frame,same,segment,protect);
 assert.deepEqual(edges(separate.shots),[[1,2],[2,5]]);
 const reset=F.override(separate,{camera:null,background:null,gameplay:null},segment,protect);
 assert.deepEqual(F.layersAt(reset,2),frame.initial);
 assert.deepEqual(F.layersAt(reset,1.9),F.layersAt(frame,1.9));
 assert.deepEqual(F.override(frame,{gameplay:frame.initial.gameplay}).shots,[]);
});
test('a shot that crosses a trim can only change inside the selected part',()=>{
 const frame=mixed(),parts=[{start:4.3,end:5.2},{start:1.5,end:1.8}];
 const changed=F.override(frame,{background:'black'},ranges(frame,parts)[2],protect);
 assert.deepEqual(edges(changed.shots),[[1,1.5],[1.5,1.8],[1.8,2],[4,5]]);
 assert.deepEqual(validatedLayers(changed),changed);
 for(const time of [1,1.49,1.8,1.95,4])assert.deepEqual(F.layersAt(changed,time),F.layersAt(frame,time));
 assert.equal(F.layersAt(changed,1.5).background,'black');
});
test('exceeding the stored shot limit leaves all crops untouched',()=>{
 const frame=mixed(),{gameplay}=frame.shots[0];
 frame.shots=Array.from({length:F.maxShots},(_,i)=>({start:2*i,end:2*i+1,gameplay}));
 const before=structuredClone(frame);
 assert.equal(F.override(frame,{background:'black'},{start:1,end:2},protect),null);
 assert.deepEqual(frame,before);
});
