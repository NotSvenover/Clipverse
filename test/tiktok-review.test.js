'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const gate=require('../lib/tiktok-review');
const {answers,questions}=require('../lib/preflight');
const clip={id:'a',sourceId:'b',revision:2,export:{file:'final.mp4',artifact:'output1'}};
const binding=gate.binding(clip,{creator:'A'},[],'New post');
function review(){
 return {platform:'tiktok',created:'2026-12-24T11:00:00Z',clipId:'a',revision:2,hash:'bytes',tiktokBinding:binding,
  items:['rights','contribution','feed','overlay','disclosure'].map(id=>({id,state:'checked',note:'earlier promise next to the outcome',
   ...(id==='feed'?{platformCheck:'clear'}:{}),...(id==='contribution'?{start:1,end:3,basis:'comparison'}:{})}))};
}
test('An edit count, free text, permission or a surface change is insufficient',()=>{
 const row=review();
 assert.equal(gate.verdict(row),'');
 for(const basis of [undefined,'unknown','surface','bogus']){
  row.items[1].basis=basis;
  assert.ok(gate.verdict(row));
 }
 row.items[1].basis='commentary';row.items[1].start=3;
 assert.match(gate.verdict(row),/Markeer/);
 row.items[1].basis='own';assert.equal(gate.verdict(row),'');
 row.privateReview=true;assert.match(gate.verdict(row),/context/);
 row.items.push({id:'context',state:'concern'});assert.match(gate.verdict(row),/problemen/);
});
test('A later concern wins. Other channels cannot approve a transfer. Rechecks use the reviewed export and notices',()=>{
 const row=review(),check=(rows,c=clip,h='bytes',b=binding)=>gate.requireReview(rows,c,h,b);
 check([row]);
 assert.throws(()=>check([{...row,platform:'instagram'}]));
 const next={...row,created:'2026-12-24T12:00:00Z',items:[]};
 assert.throws(()=>check([next,row]));
 assert.throws(()=>check([row],{...clip,revision:3}));
 assert.throws(()=>check([row],clip,'new-digest'));
 for(const b of [
  gate.binding(clip,{creator:'A'},[],'Edited post'),
  gate.binding(clip,{creator:'B'},[],'New post'),
  gate.binding(clip,{creator:'A'},[{video:'v',restriction:{notice:'restriction'}}],'New post')
 ])assert.throws(()=>check([row],clip,'bytes',b));
});
test('A platform warning holds a reviewed comparison and never applies to another platform',()=>{
 const row=review();
 const item=row.items.find(i=>i.id==='feed');
 item.platformCheck='warning';
 assert.match(gate.verdict(row),/waarschuwing/);
 item.platformCheck='unknown';assert.match(gate.verdict(row),/Content Check/);
 item.platformCheck='unavailable';assert.equal(gate.verdict(row),'');
 const save={id:'feed',platformCheck:'warning',note:'',state:'checked',start:null,end:null};
 assert.deepEqual(answers([save],questions('tiktok',10),10),[save]);
 assert.throws(()=>answers([{...save,id:'rights'}],questions('youtube',10),10));
});
test('TikTok-only decision is scoped to contribution, never borrowed by Shorts or Reels',()=>{
 const item={id:'contribution',basis:'commentary',state:'checked',note:'analysis',start:1,end:2};
 const validate=(p,v)=>answers([v],questions(p,10),10);
 assert.deepEqual(validate('tiktok',item),[item]);
 for(const platform of ['instagram','youtube'])assert.throws(()=>validate(platform,item));
 for(const patch of [{basis:'guaranteed'},{id:'feed'},{end:11}])assert.throws(()=>validate('tiktok',{...item,...patch}));
});
