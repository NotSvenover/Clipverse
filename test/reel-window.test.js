'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {snapshot,postInfo,guide,checkpoints,summarize}=require('../lib/evidence');
const publishedAt='2025-03-20T13:00:00Z';
const post=postInfo({platform:'instagram',video:'AbCd987',withoutExport:true,publishedAt});
const values={source:'Instagram Insights',at:'2025-03-20T15:00:00Z',period:'insight',visibility:'public',views:91};
test('Reel viewers and share of plays are independent of reach and exposure age',()=>{
 const s=snapshot({...values,viewers:75,nonFollowerShare:92.1},post);
 assert.equal(s.viewers,75);
 assert.equal(s.reach,null);
 assert.equal(s.nonFollowerShare,92.1);
 assert.equal(s.period,'insight');
 assert.equal(s.followers,null);
 assert.match(guide('instagram',s),/geen meetperiode/);
 const earlier=snapshot({...values,at:'2025-03-20T14:00:00Z',period:'lifetime',views:115},post);
 const stored=summarize({...post,snapshots:[earlier,s]});
 assert.equal(stored.inconsistent,false);
 assert.equal(s.velocity,null);
 assert.deepEqual(checkpoints(stored),{});
});
test('Empty Reel fields and reported zeroes stay separate. Public counters cannot take insights',()=>{
 const s=snapshot({...values,viewers:0,nonFollowerShare:0},post);
 assert.equal(s.viewers,0);
 assert.equal(s.nonFollowerShare,0);
 for(const key of ['viewers','nonFollowerShare']){
  assert.equal(snapshot(values,post)[key],null);
  assert.throws(()=>snapshot({...values,period:'item',[key]:0},post));
 }
 for(const v of [{viewers:2.5},{viewers:-1},{nonFollowerShare:101},{nonFollowerShare:-.1}]){
  assert.throws(()=>snapshot({...values,...v},post));
 }
 assert.throws(()=>snapshot(values,{...post,platform:'youtube'}));
});
