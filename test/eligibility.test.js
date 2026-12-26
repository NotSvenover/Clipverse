'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {snapshot,postInfo,summarize,compare}=require('../lib/evidence');
const {history,review}=require('../lib/eligibility');
const {comparisons}=require('../lib/preflight');
const meta={platform:'tiktok',video:'1234567890123456789',postTitle:'A streamer',postCreator:'Artist',publishedAt:'2025-01-01T10:00:00Z',withoutExport:true};
const news={at:'2025-01-01T12:00:00Z',source:'Studio',visibility:'public',scope:'post',eligibility:'restricted',
 notice:'Niet-originele, laagwaardige en QR-codecontent',views:231,forYou:98.8,quickCheck:'unavailable'};
function seed(){
 const p=postInfo(meta);
 const s=snapshot(news,p);
 p.snapshots=[s];
 return p;
}
test('An unavailable pre-upload check and earlier feed traffic coexist with a post restriction',()=>{
 const p=seed(),s=p.snapshots[0],r=history(p.snapshots);
 assert.equal(p.creator,'Artist');
 assert.equal(s.quickCheck,'unavailable');
 assert.equal(s.forYou,98.8);
 assert.equal(s.effectiveAt,null);
 assert.equal(s.appeal,'unknown');
 assert.equal(r.label,'Beperking gemeld');
 assert.equal(r.scope,'post');
 assert.equal(r.grouped,true);
 assert.match(r.advice,/bron/);
 assert.equal(r.restricted,true);
 assert.throws(()=>snapshot({...news,quickCheck:'approved'},p));
 const yt=snapshot({...news,eligibility:'unknown',notice:'',scope:'unknown'},{...p,platform:'youtube'});
 assert.equal(yt.quickCheck,undefined);
 assert.equal(history([yt]),null);
});
test('No notice today, granted appeal and denied appeal are independent of historical cohort exclusion',()=>{
 const p=seed(),stamp='2025-01-02T10:00:00Z';
 for(const [patch,label] of [
  [{eligibility:'noNotice',notice:''},'Nu geen melding gezien'],
  [{eligibility:'unknown',notice:''},'Status nu onbekend'],
  [{eligibility:'eligible',appeal:'granted'},'Bezwaar toegekend'],
  [{appeal:'denied'},'Bezwaar afgewezen'],
  [{appeal:'pending'},'Bezwaar loopt'],
  [{appeal:'granted'},'Status controleren']]){
  const n=snapshot({...news,at:stamp,...patch},p);
  const post=summarize({...p,snapshots:[n,...p.snapshots]});
  assert.equal(history(post.snapshots).label,label);
  assert.equal(post.restricted,true);
  assert.deepEqual(compare([post]),[]);
 }
});
test('Same speaker is a closer comparison than unrelated recency, even without a linked project',()=>{
 const p=seed();
 const related=comparisons([{...p,video:'another',creator:'Other',snapshots:[{...news,at:'2025-01-03T11:00:00Z'}]},p],{id:'C'},{creator:'artist'},'tiktok');
 const r=review([{start:12,end:20},{start:20,end:35}],related);
 assert.equal(r.runs,1);
 assert.deepEqual(r.source,{start:12,end:35});
 assert.equal(r.closest.video,p.video);
 assert.equal(r.count,2);
 assert.equal(r.closest.match,'Dezelfde maker');
 assert.equal(review([{start:5,end:6},{start:3,end:5}],[]).runs,2);
 assert.equal(comparisons([p],{id:'C'},{creator:'Artist'},'youtube').length,0);
});
test('A check with no warning does not assert eligibility or certify the export',()=>{
 const p=seed();
 const s=snapshot({...news,eligibility:'unknown',scope:'unknown',notice:'',quickCheck:'noWarning'},p);
 assert.equal(history([s]),null);
 assert.equal(s.eligibility,'unknown');
 assert.equal(review([{start:0,end:45}],[]).closest,null);
});
