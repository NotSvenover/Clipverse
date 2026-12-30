'use strict';
const assert=require('node:assert/strict');
const test=require('node:test');
const {presetSettings}=require('../lib/short-presets');
const titles=require('../public/title-controls');
const {captionsFor,imageEdge}=require('../lib/short-captions');
const draft={...presetSettings('viral-streamer'),preset:'viral-streamer',layout:'fit',inputMedia:{width:1920,height:1080},
 start:9,end:33,hook:'Did Jason get blocked by his own teammate?',captions:[]};
test('CLAUGH uses a plain centered title, preserves off, and honours the edit clock',()=>{
 const clip={...draft};
 const rows=c=>captionsFor(c).preview.filter(x=>x.style==='Headline');
 assert.equal(clip.titleStyle,'story');
 assert.equal(clip.titlePoster,false);
 assert.equal(rows(clip).length,2);
 const y=rows(clip).map(r=>{
  assert.match(r.text,/Segoe UI Semibold.*FFFFFF.*bord4/);
  assert.doesNotMatch(r.text,/\\i1|\\fax|6A7CFE/);
  assert.deepEqual([r.from,r.to],[0,24]);
  return +r.text.match(/\\pos\(540,(\d+)/)[1];
 });
 assert.equal((y[0]+y[1])/2,imageEdge(clip));
 assert.equal(rows({...clip,hookEnabled:false}).length,0);
 assert.equal(rows({...clip,hook:''}).length,0);
 assert.equal(rows({...clip,titleStart:3,titleEnd:2}).length,0);
 assert.deepEqual(rows({...clip,titleStart:.5,titleEnd:3.2}).map(r=>[r.from,r.to]),[[.5,3.2],[.5,3.2]]);
 assert.equal(clip.captionFlow,'focus');
 const before={...clip,titleStyle:'vault',locks:{title:true}};
 titles.preset(before,titles.cleanStyle);
 assert.equal(before.titleStyle,'vault');
 titles.resetStyle(clip);
 assert.equal(clip.titleStyle,'story');
});

test('The approved Jason and Lacy breaks fit over the picture edge without orphaned prepositions',()=>{
 for(const [first,last] of [['Did Jason get blocked','by his own teammate?'],['Lacy says he coached LeBron','Now he’s coaching Jason']]){
  const clip={...draft,hook:first+' '+last};
  const rows=captionsFor(clip).preview.filter(x=>x.style==='Headline');
  assert.deepEqual(rows.map(row=>row.text.split('}').pop()),[first,last]);
  for(const [i,row] of rows.entries()){
   assert.ok(row.text.includes('(540,'+(imageEdge(clip)+(i?33:-33))+')'));
   assert.ok(row.text.includes('\\fs68'));
  }
 }
});
