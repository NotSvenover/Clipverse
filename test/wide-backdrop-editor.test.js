'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const {studioOptions}=require('../lib/editor');
const {snapshot,restore}=require('../lib/versions');
const {preset}=require('../public/title-controls');
const {styleSettings}=require('../public/finish');
const legacy={id:'wide',revision:1,start:1,end:8,layout:'blur',blur:16};
const ink={...legacy,wideBackdrop:'ink'};
const src=fs.readFileSync(require.resolve('../public/editor.js'),'utf8');

test('wide backdrop is opt-in on a legacy document, round-trips both choices and retains its manual blur amount',()=>{
 for(const value of [undefined,null,'none','#0b0c10',false,['ink']]){
  assert.ok(!Object.hasOwn(studioOptions({wideBackdrop:value},legacy),'wideBackdrop'));
  assert.equal(studioOptions({wideBackdrop:value},ink).wideBackdrop,'ink');
 }
 assert.equal(studioOptions({wideBackdrop:'ink'},legacy).wideBackdrop,'ink');
 const changed=studioOptions({wideBackdrop:'blur'},ink);
 assert.equal(changed.wideBackdrop,'blur');
 assert.equal(changed.blur,16);
 assert.equal(studioOptions({blur:8},changed).wideBackdrop,'blur');
});

test('background follows the layout version and protected styles leave the saved choice intact',()=>{
 assert.equal(restore(ink,snapshot(legacy),'layout').wideBackdrop,undefined);
 assert.equal(restore(ink,snapshot(legacy),'camera').wideBackdrop,'ink');
 assert.equal(restore(legacy,snapshot(ink),'layout').wideBackdrop,'ink');
 const locked={...ink,locks:{layout:true}};
 preset(locked,styleSettings({wideBackdrop:'blur'}));
 assert.equal(locked.wideBackdrop,'ink');
 assert.throws(()=>restore(locked,snapshot(legacy),'layout'),{status:409});
});

test('only portrait wide footage and automatic calls expose the backdrop, preserving custom frame backgrounds',()=>{
 const code=src.slice(src.indexOf('function wideLayout('),src.indexOf('function paintEditor('));
 const visible=vm.runInNewContext(code+'\ncanChooseBackdrop',{clipFraming:require('../public/framing'),
  DialogueLayout:require('../public/dialogue-layout'),cvCut:require('../public/cut-order')});
 for(const layout of ['blur','speaker','viral'])assert.equal(visible({...legacy,layout}),true);
 for(const layout of ['fit','headline','camera','split','manual','track','crop','auto'])assert.equal(visible({...legacy,layout}),false);
 assert.equal(visible({...ink,outputRatio:'1:1'}),false);
 assert.equal(visible({...ink,frameLayers:{layout:'blur',background:'black'}}),false);
 const call={...legacy,layout:'auto',segments:[{start:1,end:8}]};
 const clip={...call,dialoguePlan:{version:1,layout:'auto',signature:'0:7000'}};
 assert.equal(visible(call,clip),true);
 assert.equal(visible({...call,dialogueOptions:{enabled:false}},clip),false);
});

test('the manual group button keeps ink solid when opening a custom composition',()=>{
 const code=fs.readFileSync(require.resolve('../public/frame-controls.js'),'utf8');
 const group={},state={ratio:16/9,layers:{camera:{}}},F=require('../public/framing');
 let scene;
 vm.runInNewContext(code.slice(code.indexOf("by('frameGroup').onclick"),code.indexOf('function pair(gameTop)')),
  {state,F,by:()=>group,apply:layers=>{scene=layers},pick(){}});
 for(const [doc,background] of [[legacy,'blur'],[ink,'black'],[{...ink,wideBackdrop:'blur'},'blur']]){
  state.doc=doc;
  group.onclick();
  assert.equal(scene.background,background);
  assert.equal(scene.camera.hidden,true);
 }
});

test('an undo queued behind an ink autosave restores implicit blur without rewriting untouched legacy clips',async()=>{
 const state={clips:[legacy]},requests=[];
 const entry={id:legacy.id,revision:1,doc:{segments:[{start:1,end:8}]},dirty:true};
 const code=src.slice(src.indexOf('async function saveDraft('),src.indexOf('function studioOpen('));
 const save=vm.runInNewContext(code+'\nsaveDraft',{state,cvCut:require('../public/cut-order'),structuredClone,clearTimeout,
  clearRecovery(){},store(){},status(){},fetch:async(url,{body})=>{
   const doc=JSON.parse(body);
   requests.push(doc);
   return {ok:true,json:async()=>({...state.clips[0],...doc,revision:doc.revision+1})};
  }});
 assert.equal(await save(entry),true);
 assert.ok(!Object.hasOwn(requests[0],'wideBackdrop'));
 entry.dirty=true;entry.doc.wideBackdrop='ink';
 const pending=save(entry);
 entry.dirty=true;delete entry.doc.wideBackdrop;
 assert.equal(await pending,true);
 assert.deepEqual(requests.map(r=>r.wideBackdrop),[undefined,'ink','blur']);
 assert.equal(state.clips[0].wideBackdrop,'blur');
});
