'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const {restore,recompose,snapshot}=require('../lib/versions');
const framing=require('../public/framing');
const tracked={revision:3,start:1,end:3,layout:'track',tracking:{interval:.5,points:[.3,.4,.6,.7]},locks:{camera:true}};
test('ordinary editor drafts respect automatic and manual tracking until explicitly unlocked',()=>{
 const {trackRestriction}=require('../public/versions');
 const draft={segments:[{start:1,end:3}],speed:1,locks:{camera:true},layout:'track'};
 const shorter={...draft,segments:[{start:1,end:2.5}]};
 assert.match(trackRestriction(draft,shorter,tracked),/Ontgrendel/);
 assert.match(trackRestriction(draft,{...draft,speed:1.5},tracked),/volgpunten/);
 assert.match(trackRestriction({...draft,stageTrack:tracked.tracking},{...draft,stageTrack:null}),/volgpunten/);
 assert.equal(trackRestriction(draft,{...shorter,locks:{}},tracked),undefined);
 assert.equal(trackRestriction(draft,{...draft,hook:'Retitled'},tracked),undefined);
 assert.equal(trackRestriction(draft,shorter,{}),undefined);
 assert.equal(trackRestriction(tracked,draft),undefined);
});
const rejected=(clip,stored,part,word)=>assert.throws(()=>restore(clip,stored,part),
 error=>error.status===409&&error.message.includes(word));

test('profiles and ordinary saves cannot disable locked framing through the aspect ratio',()=>{
 const {trackRestriction}=require('../public/versions');
 const {preset}=require('../public/title-controls');
 for(const part of ['camera','gameplay','layout']){
  for(const source of [{layout:'camera'},{layout:'fit',frameLayers:{layout:'fit'}}]){
   const doc={...source,outputRatio:'9:16',locks:{[part]:true}};
   for(const settings of [{outputRatio:'original',layout:'fit'},{layout:'fit',outputRatio:'16:9'}]){
    const result=structuredClone(doc);
    preset(result,{...settings,contrast:1.04});
    assert.deepEqual(result,{...doc,contrast:1.04});
    assert.match(trackRestriction(doc,{...doc,...settings}),/Ontgrendel/);
    assert.equal(trackRestriction(doc,{...doc,...settings,locks:{}}),undefined);
   }
   const wide={...doc,outputRatio:'16:9'};
   assert.match(trackRestriction(wide,doc),/Ontgrendel/);
   assert.equal(trackRestriction(wide,{...wide,outputRatio:'4:5'}),undefined);
  }
 }
 const plain={layout:'fit',locks:{camera:true}};
 preset(plain,{outputRatio:'4:5'});
 assert.equal(plain.outputRatio,'4:5');
});

test('a different clock cannot delete a protected track during a timeline-only restore',()=>{
 const previous={...tracked,start:0};
 const before=snapshot(tracked);
 rejected(tracked,previous,'timeline','volgpunten');
 assert.deepEqual(snapshot(tracked),before);
 assert.deepEqual(restore(tracked,{...tracked,speed:1},'timeline').tracking,tracked.tracking);
 assert.equal(restore({...tracked,locks:{}},previous,'timeline').tracking,undefined);
 assert.equal(restore(tracked,previous,'all').start,0);
});

test('layout and output changes cannot silently disable a protected layer',()=>{
 for(const key of ['camera','gameplay']){
  const clip={...tracked,layout:'camera',locks:{[key]:true}};
  rejected(clip,{...clip,layout:'fit'},'layout',key);
  rejected(clip,{...clip,gameTop:true},'layout',key);
  rejected(clip,{...clip,outputRatio:'original'},'output',key);
  assert.equal(restore(clip,{...clip,outputSize:720},'output').outputSize,720);
  assert.equal(restore(clip,{...clip,safeZone:'shorts'},'layout').safeZone,'shorts');
 }
});

test('restoring one shot preserves the protected neighbour and cannot activate an unrelated older frame',()=>{
 const pair=framing.initialLayers({layout:'camera',cropX:.4},16/9);
 const frame={...pair,initial:pair,layout:'camera',shots:[]};
 const current={revision:2,layout:'camera',locks:{gameplay:true},frameLayers:frame};
 const past={...current,frameLayers:framing.override(frame,{camera:{...pair.camera,w:780}},{start:1,end:3})};
 rejected({...current,frameLayers:null},past,'camera','gameplay');
 rejected({...current,locks:{layout:true}},past,'camera','beeldindeling');
 const next=restore(current,past,'camera');
 assert.equal(framing.layersAt(next.frameLayers,2).camera.w,780);
 assert.deepEqual(framing.layersAt(next.frameLayers,2).gameplay,pair.gameplay);
});

test('title recomposition retains manually corrected words, framing, audio, timeline and placement',()=>{
 const edit={...tracked,titleManualPosition:true,titleY:480,hook:'Previous',
  captions:[{start:1,end:2,text:'Edited',manual:true}],sourceAudio:{mute:true},gameFocus:.22,
  locks:{camera:true,captions:true,gameplay:true,timeline:true,audio:true}};
 const result=recompose(edit,{layout:'blur',gameFocus:.7,titleY:300,hook:'New'},'New',[]);
 assert.equal(result.hook,'New');
 for(const key of ['locks','captions','sourceAudio','gameFocus','titleY','layout','tracking','start','end'])
  assert.deepEqual(result[key],edit[key],key);
});

test('the version dialog still compares a restricted change and only sends a permitted restore',async()=>{
 const nodes={},writes=[];
 const field=id=>nodes[id]??={value:'',add(){},setAttribute(){},addEventListener(){},
  getContext:()=>({clearRect(){},fillText(){}}),replaceChildren(option){this.value=option?.value||''}};
 const dialog={contains:node=>Object.values(nodes).includes(node),querySelector:id=>field(id.slice(8)),querySelectorAll:()=>Object.values(nodes),
  setAttribute(){},addEventListener(){},showModal(){this.open=true},close(){this.open=false}};
 const button=field('Open'),entry={id:'one',revision:3,doc:{...tracked,captions:[],segments:[{start:1,end:3}]}};
 const document={body:{append(){}},getElementById:()=>({after(){}}),createElement:type=>type==='button'?button:dialog};
 const window={addEventListener(){},cvEditor:{video:{currentTime:1,readyState:0,addEventListener(){}},saveDraft:async()=>true},
  cvVersionEditor:{entry:()=>entry,showFrame(){},snapshot:x=>x,restore:async(data,key)=>{writes.push(key);return true}}};
 const restriction='Deze tijdlijn wist de beschermde volgpunten. Ontgrendel eerst de camera.';
 const api=async url=>url.endsWith('versions')?{revision:3,versions:[],baseline:{revision:1}}:
  {revision:1,base:3,doc:entry.doc,restriction:url.endsWith('=timeline')?restriction:undefined};
 vm.runInNewContext(fs.readFileSync(require.resolve('../public/versions.js'),'utf8'),
  {window,document,api,Option:class{constructor(label,value){this.value=value}}});
 button.onclick();
 await new Promise(resolve=>setImmediate(resolve));
 const choose=async key=>{field('Part').value=key;await field('Part').onchange()};
 await choose('timeline');
 assert.equal(field('Message').textContent,restriction);
 assert.match(field('Then').textContent,/tijdlijn/);
 assert.equal(field('Restore').disabled,true);
 await field('Restore').onclick();
 await choose('camera');
 assert.equal(field('Restore').disabled,true);
 await choose('title');
 assert.equal(field('Restore').disabled,false);
 await field('Restore').onclick();
 assert.deepEqual(writes,['title']);
});
