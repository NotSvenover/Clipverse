'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {archiveReview,channelReview}=require('../lib/preflight');
const publishedAt='2026-02-11T08:12:00.000Z',published=Date.parse(publishedAt);
const post={platform:'tiktok',video:'id',publishedAt,withoutExport:true,snapshots:[{visibility:'public'}]};
const project={id:'old',sourceId:'shared',title:'The big draw',revision:4,start:10,end:23,
 captions:[{start:10,end:22,text:'then the mailman arrived at the front of the store'}],
 export:{revision:4,media:{duration:13},sourceSegments:[{start:10,end:23}]}};
const stat={platform:'tiktok',video:'id',clip:project.id,published:published+36000,views:0};
const current={sourceId:'shared',title:'A new event',segments:[{start:2,end:40}],dialogue:'Across the aisle then the mailman arrived at the front of the store while they watched.'};
const review=({posts=[post],stats=[stat],other=project,source,platform='tiktok',now=current}={})=>
 archiveReview(posts,platform,now,stats,(id,kind)=>kind==='source'?source:id===other?.id?other:undefined);
const compare=(a,b)=>channelReview([{...post,clipId:'old',withoutExport:false}],'tiktok',a,()=>b);
const piece=(start,end,dlg)=>({...current,segments:[{start,end}],dialogue:dlg||current.dialogue});
test('a short excerpt and its much longer parent remain visible as an excerpt in either direction',()=>{
 const cut={...piece(10,23,project.captions[0].text),title:'Fresh title'};
 for(const [a,b] of [[cut,current],[current,cut]]){
  const r=compare(a,b);
  assert.deepEqual(r.groups.similar,['id']);
  assert.equal(r.rows[0].evidence.excerpt,1);
 }
});
test('long offset overlap with sustained identical dialogue can indicate the same development',()=>{
 const a=piece(2,22,'ran after the cab then the mailman arrived at the front of the store');
 const b=piece(9,65,'then the mailman arrived at the front of the store and saw the two people seated at the window');
 assert.equal(compare(a,b).rows[0].evidence.excerpt,13/20);
 assert.equal(compare(b,a).rows[0].evidence.excerpt,13/20);
});
test('a shared greeting, a reused intro, disjoint topics and generic titles are weak evidence',()=>{
 const a=piece(10,20,'welcome back everybody this is the show');
 const b=piece(10,60,a.dialogue+' and now we build a birdhouse');
 const c=piece(0,40,'the words and even the story are different');
 const d=piece(10,14,'the wall fell down on the beach');
 for(const [x,y] of [[a,b],[a,c],[d,c],[d,piece(20,40,'another time another place')],
  [piece(10,22,'a pair of shoes are gone the batteries were dying'),{...piece(10,20,'a pair of shoes are gone the glass fell'),segments:[{start:10,end:20},{start:40,end:80}]}]]){
  assert.deepEqual(compare(x,y).groups.similar,[]);
 }
});
test('a count at zero, repeated snapshots and matching UTC minute provide one local lead, never equivalent to a signed publication',()=>{
 const posts=[structuredClone(post)],stats=[{...stat},{...stat,views:21}],other=structuredClone(project);
 const a={posts,stats,other},before=structuredClone(a),r=review(a);
 assert.equal(r.total,1);assert.equal(r.inspected,1);assert.equal(r.possible.length,1);
 assert.deepEqual(Object.keys(r.possible[0]),['video','publishedAt','seconds','spoken']);
 assert.equal(r.possible[0].seconds,13);
 assert.doesNotMatch(JSON.stringify(r),/mailman|store|old|shared|big draw|stamp|revision/);
 assert.deepEqual(a,before);
 const exact=channelReview(posts,'tiktok',current,()=>{throw Error('no lookup')});
 assert.equal(exact.compared,0);assert.equal(exact.total,0);assert.deepEqual(exact.groups.similar,[]);
});
test('no historical fallback for missing or stale binding, other platform, hidden post, or missing publication date',()=>{
 for(const delta of [{stamp:'bad'},{clipId:'old'},{withoutExport:false},{platform:'youtube'},{publishedAt:null},{video:null},
   {snapshots:[{visibility:'public'},{visibility:'private'}]},{snapshots:[{visibility:'unknown'}]}]){
  assert.equal(review({posts:[{...post,...delta}]}),undefined);
 }
 assert.equal(review({platform:'instagram'}),undefined);
});
test('conflicting identifiers, time, deletion, manual privacy and wrong versions refuse the link',()=>{
 for(const stats of [[],[{...stat,video:'b'}],[{...stat,platform:'youtube'}],[{...stat,error:'timeout'}],
  [{...stat,views:null}],[{...stat,published:published+60000}],[stat,{...stat,published:published-1}],[stat,{...stat,clip:'c'}]]){
  assert.equal(review({stats}).inspected,0);
 }
 for(const delta of [{sensitive:true},{privacyReview:{}},{trashedAt:Date.now()},{export:null},{revision:5},
  {captions:[{start:12,end:13,text:'my security code is 482109'}]}]){
  assert.equal(review({other:{...project,...delta}}).inspected,0);
 }
 assert.equal(review({source:{transcript:[{start:14,end:18,text:'my security code is 482109'}]}}).inspected,0);
});
