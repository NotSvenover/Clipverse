'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {studioOptions}=require('../lib/editor');
const {snapshot,restore}=require('../lib/versions');
const {styleSettings}=require('../public/finish');
const controls=require('../public/dialogue-controls');
const plan={version:1,shots:['archive','split','focus','wide','reaction'].map((kind,i)=>({kind,at:i*2,duration:1})),
 badge:{at:1,duration:4,name:'Alex'}};
const clip={id:'call',revision:1,dialoguePlan:plan,start:2,end:14,captions:[],layout:'blur'};
const defaults={enabled:true,phone:true,archive:true,badge:true,disabledShots:[],name:''};

test('only an existing phone plan accepts display choices, never replacement media, paths or shot times',()=>{
 const input={dialoguePlan:{...plan,file:'other.mp4'},dialogueOptions:{enabled:false,phone:false,archive:false,badge:false,
  name:' René-8 ',disabledShots:[4,0,4],file:'other.mp4',shots:[],badgeAt:3}};
 for(const dialoguePlan of [undefined,null,{...plan,version:2},{...plan,shots:[null]},{...plan,shots:Array(25).fill(plan.shots[0])}]){
  const saved=studioOptions(input,{...clip,dialoguePlan});
  assert.ok(!('dialoguePlan' in saved)&&!('dialogueOptions' in saved));
 }
 const saved=studioOptions(input,clip);
 assert.ok(!('dialoguePlan' in saved));
 assert.deepEqual(saved.dialogueOptions,{enabled:false,phone:false,archive:false,badge:false,name:'René-8',disabledShots:[0,4]});
 assert.deepEqual(studioOptions({},clip).dialogueOptions,defaults);
});

test('partial edits retain previous choices and malformed changes cannot erase a disabled shot or overwrite the name',()=>{
 const previous={...defaults,phone:false,name:'Eva',disabledShots:[1,3]};
 const before={...clip,dialogueOptions:previous};
 const update=input=>studioOptions({dialogueOptions:input},before).dialogueOptions;
 for(const name of [{},'a'.repeat(19),'11','<tag>','A\nB','A{\\pos(1,2)}']){
  assert.deepEqual(update({name}),previous);
 }
 for(const disabledShots of [[-1],[0.5],['1'],[5],[false],[0,{}],Array(25).fill(2),'all']){
  assert.deepEqual(update({enabled:'false',phone:1,disabledShots}),previous);
 }
 assert.deepEqual(update({badge:false}),{...previous,badge:false});
 assert.deepEqual(update({name:'',disabledShots:[]}),{...defaults,phone:false});
 assert.deepEqual(update(undefined),previous);
});

test('dialogue options follow insert versions and never travel with a saved style or a replacement plan',()=>{
 const edit={...clip,revision:2,dialogueOptions:{...defaults,disabledShots:[3],name:'Sam'}};
 const stored=snapshot(edit);
 assert.ok(!('dialoguePlan' in stored));
 assert.deepEqual(stored.dialogueOptions,edit.dialogueOptions);
 const restored=restore(clip,stored,'inserts');
 assert.deepEqual(restored.dialogueOptions,edit.dialogueOptions);
 assert.equal(restored.dialoguePlan,clip.dialoguePlan);
 assert.equal(restore(restored,snapshot(clip),'inserts').dialogueOptions,undefined);
 assert.deepEqual(restore(edit,snapshot(clip),'title').dialogueOptions,edit.dialogueOptions);
 assert.throws(()=>restore({...edit,locks:{inserts:true}},snapshot(clip),'inserts'),{status:409});
 const style=styleSettings(edit);
 assert.ok(!('dialoguePlan' in style)&&!('dialogueOptions' in style));
});

test('editor drafts, undo, redo and recovery snapshots keep the original plan out of PATCH bodies',async()=>{
 const src=fs.readFileSync(require.resolve('../public/editor.js'),'utf8');
 const slice=(a,b)=>src.slice(src.indexOf(a),src.indexOf(b,src.indexOf(a)+1));
 const editor=vm.runInNewContext([
  slice('function snapshot(', 'function activeDraft('),
  slice('function historyItem(', 'async function loadHistory('),
  slice('function commit(', 'window.cvVersionEditor='),
  slice('function editDoc(', 'function paintCaptionPlacement('),
  'const activeDraft=()=>current.doc,currentClip=()=>clip;',
  'const current={revision:1,doc:snapshot(clip),undo:[],redo:[],dirty:true};',
  'let selectedPart=0,mode="edit";',
  '({snapshot,current,editDoc,restoreHistory})'
 ].join('\n'),{window:{DialogueControls:controls},clip,structuredClone,settings:[],cvTitles:{options:()=>({}),recut(){}},
  queueSave(){},cancelListen(){},paintEditor(){},status(){}});
 assert.deepEqual(editor.current.doc.dialogueOptions,defaults);
 assert.ok(!('dialoguePlan' in editor.current.doc));
 assert.ok(!('dialogueOptions' in editor.snapshot({...clip,dialoguePlan:undefined})));
 editor.editDoc(doc=>{doc.dialogueOptions.disabledShots.push(1);doc.dialogueOptions.enabled=false});
 assert.deepEqual(editor.current.doc.dialogueOptions.disabledShots,[1]);
 assert.equal(clip.dialogueOptions,undefined);
 await editor.restoreHistory('undo');
 assert.deepEqual(editor.current.doc.dialogueOptions,defaults);
 await editor.restoreHistory('redo');
 assert.equal(editor.current.doc.dialogueOptions.enabled,false);
 const saved=snapshot({...clip,...studioOptions(editor.current.doc,clip)});
 assert.deepEqual(editor.snapshot(saved,plan).dialogueOptions,editor.current.doc.dialogueOptions);
 assert.deepEqual(editor.snapshot(snapshot(clip),plan).dialogueOptions,defaults);
});
