'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {restore,snapshot}=require('../lib/versions');
const {captionsFor}=require('../lib/short-captions');
const edited={id:'synthetic',revision:4,start:0,end:3,layout:'fit',outputRatio:'9:16',
 preset:'context',hook:'Saved Title',hookEnabled:true,titleMode:'on',titleStyle:'classic',
 captions:[{start:.2,end:1.55,text:'Saved Words',manual:true}]};
const hidden={...edited,preset:'original',revision:1};
const styles=clip=>captionsFor(clip).preview.map(c=>c.style);

test('a layout-only restore cannot hide or reveal protected text in the rendered export',()=>{
 for(const [part,label] of [['captions','ondertiteling'],['title','titel']]){
  for(const visible of [edited,{...edited,preset:'original',layout:'headline'}]){
   for(const [source,target] of [[visible,hidden],[hidden,visible]]){
    const clip={...source,locks:{[part]:true}};
    const before=snapshot(clip);
    // The comparison remains available and shows the effect of the older layout.
    const preview=restore(clip,target,'layout',true);
    assert.notDeepEqual(styles(clip),styles(preview));
    assert.throws(()=>restore(clip,target,'layout'),e=>e.status===409&&e.message.includes(label));
    assert.deepEqual(snapshot(clip),before);
    assert.deepEqual(styles(restore({...clip,locks:{}},target,'layout')),styles(preview));
    assert.deepEqual(styles(restore(clip,target,'all')),styles(preview));
   }
  }
 }
});

test('a permitted layout adjustment keeps unrelated manual text rendered and locked',()=>{
 const clip={...edited,locks:{captions:true,title:true}};
 const result=restore(clip,{...edited,layout:'blur',safeZone:'shorts'},'layout');
 assert.equal(result.layout,'blur');
 assert.equal(result.safeZone,'shorts');
 assert.deepEqual(result.locks,clip.locks);
 assert.deepEqual(result.captions,clip.captions);
 assert.deepEqual(styles(result),['Caption','Hook']);
});

test('empty or already hidden protected tracks do not prevent a layout change',()=>{
 for(const fields of [{hookEnabled:false,hideCaptions:true},{hook:'',captions:[]}]){
  const clip={...edited,...fields,locks:{title:true,captions:true}};
  assert.deepEqual(styles(clip),[]);
  assert.deepEqual(styles(restore(clip,hidden,'layout')),[]);
 }
});
