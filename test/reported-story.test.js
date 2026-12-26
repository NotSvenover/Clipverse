'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const report=require('../lib/reported-story');
const names=require('../lib/speech-names');
const {durationOf}=require('../lib/editor');
const {montageCaptions}=require('../lib/short-captions');
const {qualify}=require('../lib/viewer-check');
function cue(start,end,text){
 const words=text.split(' '),step=(end-start)/words.length;
 return {text,start,end,language:'en',timing:'aligned',
  words:words.map((text,i)=>({text,start:start+i*step,end:start+(i+1)*step}))};
}
const dialogue=[
 cue(0,6,'Mara Finch restored a bakery next to the garden.'),
 cue(6,14,'A supplier kicked them out of the market, so they bought the bakery and every stall.'),
 cue(14,16,'Our suppliers hated us.'),cue(16,17,'What about now?'),cue(17,19,'We have no suppliers.'),
 cue(19,22,'Then the film jumps to the next season.')
];
const source=[
 ...dialogue,cue(311,316,'There was another update.'),
 cue(316,320,'On camera she showed how the garden changed.'),
 cue(320,322,'Welcome to our garden!'),cue(322,325,'Every stall belongs to us.'),cue(325,331,'It took a lot of work.')
];
const lines=source.slice(-5).map(c=>cue(c.start-311,c.end-311,c.text));
function plan(){
 const picks=report.scan(source);
 report.plan(picks,()=>source);
 return {...picks[0],captions:dialogue.slice(0,5)};
}
test('a change in circumstances needs a cause, a concrete callback and a complete answer',()=>{
 const picks=report.scan(source,{offset:150});
 assert.equal(picks.length,1);
 const [p]=picks;
 assert.equal(qualify(p),p);
 assert.equal(p.start,0);
 assert.equal(p.end,19);
 assert.equal(p.peak,17);
 assert.deepEqual(p.narrative.beats.map(b=>b.start),[150,156,164,166,167]);
 assert.deepEqual(p.narrative.report.link,['supplier']);
 for(const [at,patch] of [[4,{text:'Not anymore.'}],[4,{text:'We have no suppliers because'}],[4,{quality:.1}],
  [5,{text:'But actually I lied.'}],[0,{chapterEnd:true}],[1,{text:'They had a nice lunch.'}],
  [2,{manual:true}],[1,{blocked:true}],[1,{text:'A supplier sponsored them so they were happy.'}],
  [3,{text:'Want coffee?'}],[3,{chapterStart:true}],[1,{language:'nl'}],[2,{start:15.5}]]){
  assert.equal(report.scan(source.map((r,i)=>i===at?{...r,...patch}:r)).length,0,JSON.stringify(patch));
 }
 assert.equal(report.scan(source.slice(0,4)).length,0);
 assert.equal(report.scan(source.map(r=>({...r,speaker:'solo'}))).length,0);
});
test('a bounded second pass avoids broad joins, ambiguous demonstrations and ordinary videos',()=>{
 const c=plan();
 const probe=c.narrative.search;
 assert.deepEqual(probe,{start:311,end:331,near:316,until:325});
 assert.equal(report.probe(c,source.slice(0,6)),undefined);
 assert.equal(report.probe(c,source.map(r=>({...r,text:r.text.replace('garden','show')}))),undefined);
 const copy=source.slice(-5).map(r=>cue(r.start+90,r.end+90,r.text));
 assert.equal(report.probe(c,[...source,...copy]),undefined);
 assert.equal(report.probe(c,source.map((r,i)=>i===8?{...r,chapterStart:true}:r)),undefined);
 report.plan([{}],()=>assert.fail('an ordinary selection must not read the full transcript'));
});
test('independent source ranges keep the date and interview intact, editable and in story order',()=>{
 const base=plan();
 const result=report.insert(base,base.narrative.search,lines);
 assert.deepEqual(result.segments,[{start:0,end:14},{start:316,end:325},{start:14,end:19}]);
 assert.equal(result.end,325);
 assert.equal(durationOf(result),28);
 assert.equal(base.segments,undefined);
 assert.equal(base.captions.length,5);
 assert.equal(result.narrative.report.illustration.start,316);
 const captions=montageCaptions(result);
 assert.deepEqual(captions.map(c=>c.text),[...dialogue.slice(0,2),...lines.slice(1,4),...dialogue.slice(2,5)].map(x=>x.text));
 assert.deepEqual(captions.map(c=>c.start),[0,6,14,18,20,23,25,26]);
 for(const r of captions)assert.ok(r.words[0].start===r.start&&r.words.at(-1).end===r.end);
 assert.equal(captions.at(-1).end,28);
});
test('no inserted footage from an unverified, interrupted, unrelated or qualified quote',()=>{
 const c=plan(),p=c.narrative.search;
 for(const [index,patch] of [[1,{timing:'estimated'}],[1,{manual:true}],[2,{text:'We are joking.'}],
  [2,{chapterEnd:true}],[3,{text:'Not every stall belongs to us.'}],[3,{text:'Our favorite stalls are blue'}],
  [4,{text:'But the real owner was someone else.'}],[3,{end:12.9}],[2,{words:[]}]])
  assert.equal(report.insert(c,p,lines.map((r,i)=>i===index?{...r,...patch}:r)),undefined);
 assert.equal(report.insert(c,p,lines.slice(0,3)),undefined);
 assert.equal(report.insert({...c,segments:[{start:0,end:19}]},p,lines),undefined);
 assert.equal(report.insert({...c,captions:c.captions.map(r=>({...r,manual:true}))},p,lines),undefined);
 assert.equal(report.insert(c,{...p,until:330},lines),undefined);
 assert.equal(report.insert(c,{...p,start:2},lines),undefined);
 assert.equal(report.insert(c,{...p,end:323},lines),undefined);
});
test('merged name spellings need an unambiguous source and measured word boundaries',async()=>{
 const title="Inside Lena Clark's Workshop";
 const estimated={...cue(0,3,'Lenaclark made a toy.'),timing:'estimated'};
 const corrected=await names.match([estimated],title,[],0,undefined,async rows=>rows.map(c=>({...cue(c.start,c.end,c.text),sourceSpelling:c.sourceSpelling})));
 assert.equal(corrected[0].text,'Lena Clark made a toy.');
 assert.equal(corrected[0].words.length,5);
 assert.equal(corrected[0].sourceSpelling,estimated.text);
 assert.equal((await names.match([estimated],title,[],0,undefined,async x=>x))[0],estimated);
 for(const t of ['Someone else','',undefined,"Lena Clark's and Lenna Clark's workshop"])assert.equal(names.split([estimated],t)[0],estimated);
 for(const patch of [{manual:true},{timing:'aligned'},{language:'nl'},{text:'An unrelated video.'}]){
  const c={...estimated,...patch};
  assert.equal(names.split([c],title)[0],c);
 }
});
