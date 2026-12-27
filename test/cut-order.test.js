'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const cut=require('../public/cut-order');
const editor=require('../lib/editor');
const {variants}=require('../lib/platform-edit');
const {montageCaptions}=require('../lib/short-captions');
const parts=Object.freeze([{start:9,end:11},{start:1,end:3},{start:6,end:7}].map(Object.freeze));

test('playback order survives save, including noncontiguous source ranges',()=>{
 assert.deepEqual(cut.bounds(parts),{start:1,end:11});
 assert.deepEqual(editor.segmentsFor(parts,1,11),parts);
 assert.equal(editor.durationOf({segments:parts}),5);
 assert.deepEqual(cut.validated(undefined,0,1),[{start:0,end:1}]);
 assert.deepEqual(cut.validated([{start:9,end:9.04}],9,9.04),[{start:9,end:9.04}]);
 assert.equal(cut.validated(parts,9,7),null);
 assert.equal(cut.validated(parts,1,12),null);
 assert.equal(cut.validated([...parts,{start:2,end:6}],1,11),null);
 assert.equal(cut.validated([{start:1,end:151},{start:301,end:332}],1,332),null);
 assert.equal(cut.validated(Array.from({length:25},(_,i)=>({start:i,end:i+1})),0,25),null);
 assert.equal(cut.validated([{start:0,end:NaN}],0,5),null);
 assert.equal(cut.validated([{start:0,end:.001}],0,.001),null);
});
test('source to output and output to source map exactly at both sides of every join',()=>{
 for(const [t,expected,index] of [[0,9,0],[1.999,10.999,0],[2,1,1],[3.999,2.999,1],[4,6,2],[4.999,6.999,2]]){
  const at=cut.sourceAt(parts,t);
  assert.ok(Math.abs(at-expected)<1e-8);
  const pos=cut.position(parts,at);
  assert.ok(pos.inCut);
  assert.equal(pos.index,index);
  assert.ok(Math.abs(pos.elapsed-t)<1e-8);
 }
 assert.equal(cut.sourceAt(parts,-1),9);
 assert.equal(cut.sourceAt(parts,999),7);
 assert.deepEqual(cut.position(parts,3),{index:1,elapsed:4,inCut:false});
 assert.deepEqual(cut.position(parts,4),{index:2,elapsed:4,inCut:false});
 assert.deepEqual(cut.position(parts,13),{index:-1,elapsed:5,inCut:false});
});
test('reorder, replace and trim use playback order and source neighbors independently',()=>{
 assert.deepEqual(cut.move(parts,1,-1),[parts[1],parts[0],parts[2]]);
 assert.deepEqual(cut.move(parts,0,1),[parts[1],parts[0],parts[2]]);
 for(const [i,s] of [[-1,1],[0,-1],[2,1],[4,-1],[0,'1'],[0,2]])assert.equal(cut.move(parts,i,s),null);
 assert.deepEqual(cut.adjacent(parts,0,15),{left:7,right:15});
 assert.deepEqual(cut.adjacent(parts,2,15),{left:3,right:9});
 assert.deepEqual(cut.adjacent(parts,1,15),{left:0,right:6});
 assert.deepEqual(cut.replace(parts,0,3.4563,11),[{start:3.456,end:5.456},parts[1],parts[2]]);
 for(const t of [5,2.5,-1,Infinity,11.9])assert.equal(cut.replace(parts,0,t,12),null);
});
test('captions and timed words follow dialogue through a reorder',()=>{
 const captions=[1,6,9].map(start=>({start,end:start+.5,text:'s'+start,words:[{text:'s'+start,start,end:start+.5}]}));
 const moved=montageCaptions({segments:parts,captions});
 assert.deepEqual(moved.map(c=>[c.text,c.start,c.words[0].end]),[['s9',0,.5],['s1',2,2.5],['s6',4,4.5]]);
 assert.equal(captions[0].words[0].start,1);
});
test('neither platform variation can trim or pad across manually ordered joins',()=>{
 const clip={start:1,end:11,segments:parts,hook:'The last clue',captions:[{start:2.1,end:2.4,text:'Why?'}]};
 for(const variant of variants(clip,[{start:0,end:1,text:'A complete setup.'}])){
  assert.deepEqual(variant.segments,parts);
  assert.deepEqual(cut.bounds(variant.segments),{start:1,end:11});
  assert.deepEqual(variant.captions,clip.captions);
 }
});

const alternative={peak:12,narrative:{tight:{start:10,end:15}}};
const docWithLead=()=>({segments:[{start:8,end:15}],captions:[{start:8.1,end:10.4,text:'Which colour?',
 words:[{start:8.1,end:9.9,text:'Which'},{start:10,end:10.4,text:'colour?'}]}]});
test('a shorter opening keeps the peak and response, and an earlier source cue can still be restored',()=>{
 const doc=docWithLead(),old=structuredClone(doc);
 const segments=cut.shorter(doc,alternative);
 assert.deepEqual(segments,[{start:10,end:15}]);
 assert.equal(cut.shorter({...doc,segments},alternative),null);
 assert.deepEqual(doc,old);
 assert.equal(segments[0].end,old.segments[0].end);
 assert.equal(montageCaptions({...doc,segments})[0].text,'colour?');
 assert.equal(montageCaptions(doc)[0].text,'Which colour?');
});
test('a shorter opening never crosses a protected word, rearrangement, manual track or timed overlay',()=>{
 for(const patch of [{stageTrack:{}},{locks:{timeline:true}},{layers:[{}]},{noteAt:0},{cutawayStart:0},
  {sourceAudio:{}},{speed:0},{segments:[...parts]},{segments:[{start:8,end:13}]},{captions:[null]}]){
  assert.equal(cut.shorter({...docWithLead(),...patch},alternative),null,JSON.stringify(patch));
 }
 assert.equal(cut.shorter({...docWithLead(),locks:{camera:true}},{...alternative,tracking:{}}),null);
 for(const change of [c=>c.manual=true,c=>delete c.words,c=>c.words[0].estimated=true,
   c=>c.words[1].start=9.9,c=>c.words[0].end=10.2]){
  const doc=docWithLead();change(doc.captions[0]);
  assert.equal(cut.shorter(doc,alternative),null,String(change));
 }
});
test('an absent, stale or non-contained alternative cannot replace the current edit',()=>{
 const doc=docWithLead();
 for(const tight of [undefined,{}, {start:13,end:15},{start:7,end:15},{start:10,end:14},
  {start:10,end:17},{start:8.09,end:15},{start:NaN,end:15}]){
  assert.equal(cut.shorter(doc,{peak:12,narrative:{tight}}),null);
 }
 assert.equal(cut.shorter(doc),null);
 assert.equal(cut.shorter(null,alternative),null);
});

const {draftName}=require('../lib/short-captions');
test('library labels follow the audible phrase inside a split cue and finish adjacent dialogue',()=>{
 const rows=[{start:0,end:2,text:'Discarded Which colour',words:[
  {text:'Discarded',start:0,end:.8},{text:'Which',start:1,end:1.4},{text:'colour',start:1.4,end:2}]},
  {start:2,end:3,text:'is this?'},{start:4,end:5,text:'Other scene!'}];
 const old=structuredClone(rows);
 assert.equal(draftName(rows,{start:.9,end:4},'fallback'),'Which colour is this?');
 assert.equal(draftName(rows,{start:.9,end:2},'fallback'),'Which colour');
 assert.equal(draftName(rows,{segments:[{start:4,end:5},{start:.9,end:3}]},'fallback'),'Other scene!');
 assert.deepEqual(rows,old);
 rows[1].chapterStart=true;
 assert.equal(draftName(rows,{start:.9,end:4},'fallback'),'Which colour');
 rows[0].words[2].estimated=true;
 assert.equal(draftName(rows,{start:.9,end:2},'fallback'),'fallback');
});
test('a hidden, removed or unmeasured partial cue cannot leak into a new draft label',()=>{
 const rows=[{start:0,end:2,text:'Offscreen statement'},{start:2,end:3,text:'Withheld',privacyReview:true},
  {start:4,end:5,text:'Another topic'}];
 assert.equal(draftName(rows,{start:.3,end:3},'local label'),'local label');
});
