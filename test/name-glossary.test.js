'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {glossaryEntries,glossaryWord,suggestions,apply}=require('../lib/name-review');
const {timedWords}=require('../lib/short-captions');

const sourceId='test-source';
function context(...rows){
 return {sourceId,source:{id:sourceId},clipId:'test-edit',glossary:glossaryEntries(rows,sourceId)};
}
function fixture(text='Try “zea!” next.'){
 const words=text.split(' ').map((word,i)=>({text:word,start:.2+i*.3,end:.45+i*.3}));
 return {sourceId,id:'test-edit',revision:2,segments:[{start:0,end:4}],
  captions:[{start:0,end:words.at(-1).end,text,words}]};
}
test('a short name needs the exact user-entered reading, with case and punctuation preserved',()=>{
 const doc=fixture(),before=structuredClone(doc);
 const ctx=context({name:'Zéa',heard:'zea'});
 const [item]=suggestions(doc,ctx);
 assert.equal(item.from,'“zea!”');
 assert.equal(item.to,'“Zéa!”');
 assert.equal(item.basis,'glossary');
 assert.equal(item.retime,false);
 assert.equal(item.reason,'Zelf opgegeven spelling');
 const next=apply(doc,ctx,item)[0];
 assert.equal(next.text,'Try “Zéa!” next.');
 assert.deepEqual(next.words[1],{...before.captions[0].words[1],text:'“Zéa!”'});
 assert.deepEqual(next.words[0],before.captions[0].words[0]);
 assert.deepEqual(doc,before);
 for(const text of ['Try Zea.','Try ZEa.','Try zia.','Try Zeaa.','Try Zéa.','Try azeal.'])
  assert.deepEqual(suggestions(fixture(text),ctx),[]);
 assert.deepEqual(suggestions(doc,context({name:'Zéa'})),[]);
});
test('custom spelling supports handles, apostrophes, multiword names and a changed word count',()=>{
 assert.equal(glossaryWord('“T4vo’s?”'),'T4vo');
 assert.equal(glossaryWord('“Zoë!”'),'Zoë');
 assert.equal(glossaryWord('https://example.invalid'),'');
 const doc=fixture('I saw two rocks.'),ctx=context({name:'T4vo',heard:'two rocks'});
 const [item]=suggestions(doc,ctx);
 assert.equal(item.to,'T4vo.');
 assert.equal(item.retime,true);
 const next=apply(doc,ctx,item)[0];
 assert.equal(next.text,'I saw T4vo.');
 assert.equal(next.words[2].start,doc.captions[0].words[2].start);
 assert.equal(next.words[2].end,doc.captions[0].words[3].end);
 assert.ok(next.words[2].estimated&&timedWords(next));
 const single=fixture("I saw “shale’s” pet."),pair=context({name:"Sha O’Ne",heard:'shale'});
 const [offer]=suggestions(single,pair);
 assert.equal(offer.to,'“Sha O’Ne’s”');
 const split=apply(single,pair,offer)[0];
 assert.ok(split.words[2].estimated&&split.words[3].estimated);
 assert.deepEqual(split.words[4],single.captions[0].words[3]);
});
test('only explicit, valid, source-scoped names and exact readings enter the glossary',()=>{
 const clean=glossaryEntries([{name:'  Ze\u0301a   Tea  ',heard:'zea',text:'irrelevant',stamp:'discard'}],sourceId);
 assert.deepEqual(clean,[{name:'Zéa Tea',heard:'zea',sourceId,userProvided:true}]);
 for(const rows of [
  [{name:''}],[{name:'<script>'}],[{name:'Zea\nTea'}],[{name:'one two three four'}],[{name:'1234'}],
  [{name:'A'.repeat(65)}],[{name:'Zea',heard:'<word>'}],[{name:'Zea',heard:23}],[{name:'Zea',sourceId:'other'}],
  [{name:'Zea',sensitive:true}],[{name:'Zea',privacyReview:{}}],[{name:'Zea'},{name:'zea'}],
  [{name:'Zea',heard:'zee'},{name:'Zoe',heard:'ZEE'}],[{name:'Zea',heard:'bee'},{name:'Bee',heard:'zea'}],
  Array.from({length:129},(_,i)=>({name:'Entry'+i}))]){
  assert.throws(()=>glossaryEntries(rows,sourceId));
 }
 const doc=fixture(),ctx=context({name:'Zea',heard:'zea'});
 assert.equal(suggestions(doc,ctx)[0].to,'“Zea!”');
 assert.deepEqual(suggestions(doc,{...ctx,glossary:[{name:'Zea',heard:'zea',sourceId}]}),[]);
 assert.deepEqual(suggestions(doc,{...ctx,glossary:[{name:'Zea',heard:'zea',sourceId:'other',userProvided:true}]}),[]);
});
test('changing or removing the entry invalidates old proposals without touching a manual edit',()=>{
 const doc=fixture(),ctx=context({name:'Zéa',heard:'zea'}),[item]=suggestions(doc,ctx);
 assert.equal(apply(doc,context(),item),null);
 assert.equal(apply(doc,context({name:'Zia',heard:'zea'}),item),null);
 assert.equal(apply(doc,context({name:'Zéa',heard:'zia'}),item),null);
 for(const patch of [
  d=>d.locks={captions:true},d=>d.captions[0].manual=true,d=>d.captions[0].words[1].manual=true,
  d=>d.sensitive=true,d=>d.captions[0].privacyReview={},d=>d.captions[0].words[1].sensitive=true,
  d=>d.segments=[{start:0,end:.6},{start:.6,end:4}],d=>d.sourceId='other',d=>d.id='other']){
  const changed=structuredClone(doc);patch(changed);
  assert.deepEqual(suggestions(changed,ctx),[]);
  assert.equal(apply(changed,ctx,item),null);
 }
});
test('explicit pairs do not expand phonetic rules or bridge cuts, line breaks or pauses',()=>{
 const ctx=context({name:'Zavannah',heard:'two rocks'});
 assert.deepEqual(suggestions(fixture('Zavannnah.'),ctx),[]);
 for(const patch of [
  d=>d.captions[0].words[3].breakBefore=true,
  d=>d.captions[0].words[3].emphasis=true,
  d=>d.captions[0].words[2].end=.84,
  d=>d.segments=[{start:0,end:1.07},{start:1.07,end:4}]]){
  const doc=fixture('I saw two rocks.');patch(doc);
  assert.deepEqual(suggestions(doc,ctx),[]);
 }
 assert.deepEqual(suggestions(fixture('I saw two, rocks.'),ctx),[]);
 assert.equal(suggestions(fixture('Zavannnah.'),context({name:'Zavannah'}))[0].to,'Zavannah.');
});
