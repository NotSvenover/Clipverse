'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const media=require('../lib/media');
const {graph}=require('../lib/montage-clock');

// Each synthetic input begins at its selected in-point. Opposite DC levels
// expose the step at each jump, and a pulse on the right tracks edit time.
async function render(parts,levels,fps=30,speed=1){
 const inputs=levels.flatMap(level=>['-f','lavfi','-i',
  'color=s=32x32:r='+fps+':d=0.25[out0];aevalsrc='+level+'|eq(n\\,120):s=48000:d=0.25[out1]']);
 const {filter}=graph(parts,{audio:true,fps},speed);
 const {data}=await media.run([...inputs,'-filter_complex_threads','1','-filter_complex',filter+';[v]nullsink',
  '-map','[a]','-f','f32le','pipe:1'],undefined,undefined,undefined,undefined,true);
 const pcm=new Float32Array(data.buffer,data.byteOffset,data.length/4);
 return {left:pcm.filter((_,i)=>i%2===0),right:pcm.filter((_,i)=>i%2===1)};
}

test('only source jumps are softened, with no change to stereo timing or outer edges',async()=>{
 const parts=[{start:.2,end:.3},{start:.3,end:.392},{start:.7,end:.761},{start:.01,end:.085}];
 const {left,right}=await render(parts,[.5,.5,-.5,.5]);
 const jump=9216,reverse=12144;
 assert.equal(left.length,15744);
 assert.deepEqual([...right.keys()].filter(i=>right[i]!==0),[120,4920,jump+120,reverse+120]);
 assert.ok(left.slice(0,jump-96).every(v=>v===.5));
 assert.ok(left.slice(jump+96,reverse-96).every(v=>v===-.5));
 assert.ok(left.slice(reverse+96).every(v=>v===.5));
 for(const join of [jump,reverse]){
  assert.ok(left[join-1]===0&&left[join]===0);
  for(let i=join-96;i<=join+96;i++)assert.ok(Math.abs(left[i]-left[i-1])<.009);
 }
});

test('a one-frame insert keeps its centre even with jumps at both ends',async()=>{
 const parts=[{start:0,end:.1},{start:.7,end:.705},{start:.2,end:.3}];
 const {left,right}=await render(parts,[.5,-.5,.5],120);
 assert.equal(left.length,9840);
 assert.ok(left[4800]===0&&left[5039]===0);
 assert.ok(left.slice(4860,4980).every(v=>v===-.5));
 assert.equal(right[4920],1);
});

test('sub-sample rounding, continuous speed edits and silent video need no cut ramps',()=>{
 const parts=[{start:.2,end:.3},{start:.1+.2,end:.4}];
 const media={fps:30,audio:true};
 assert.doesNotMatch(graph(parts,media,1).filter,/afade/);
 assert.doesNotMatch(graph([parts[0]],media,1.5).filter,/afade/);
 assert.doesNotMatch(graph(parts.reverse(),{fps:30,audio:false},1).filter,/afade|\[a\]/);
});
