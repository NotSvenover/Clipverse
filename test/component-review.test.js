'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {register,stamp,review,selector}=require('../lib/evidence');
const {groups}=require('../public/versions');
const meta={clipId:'clipA',sourceId:'src',revision:1,stamp:null,seconds:4};
const raw={segments:[{start:45,end:47},{start:3,end:7},{start:45,end:47}],speed:2};
const basic={edit:'reject',element:'captions',beat:'opening',point:0,correction:'One word appears too soon.'};

function example(t){
 const DATA=fs.mkdtempSync(path.join(os.tmpdir(),'studio-feedback-'));
 const dir=path.join(DATA,'exports'),file=path.join(dir,'sample.mp4');
 fs.mkdirSync(dir);fs.writeFileSync(file,'placeholder');
 t.after(()=>{fs.unlinkSync(file);fs.rmdirSync(dir);fs.rmdirSync(DATA)});
 const clip={...raw,id:'clipA',revision:1,sourceId:'src',captions:[],export:{revision:1,file:'sample.mp4',media:{duration:4}}};
 const list={clip:{clipA:clip}};
 const save=(k,r)=>{(list[k]??={})[r.id]=r};
 const get=(id,k)=>list[k]?.[id],all=k=>Object.values(list[k]||{});
 const versions={load:()=>({captions:[]})};
 const restart=()=>{
  const routes={};
  const add=(url,fn)=>routes[url]=fn;
  register({get:add,post:add},{get,all,save,DATA,versions});
  return (key='',body={})=>{
   let code=200,result;
   routes['/api/evidence'+key]({is:()=>true,body},{json:r=>result=r,status(n){code=n;return this}});
   return {code,result};
  };
 };
 const send=restart(),body={...meta,stamp:stamp(clip,DATA)};
 const vote=patch=>send('/review',{...body,...basic,...patch});
 const publish={...body,platform:'tiktok',video:'1234567890123456789',publishedAt:'2020-01-02T00:00:00Z',
  at:'2020-01-03T00:00:00Z',source:'studio',views:500,shares:3,likes:1,excluded:{shares:3}};
 return {restart,list,versions,get,save,clip,body,file,send,vote,publish};
}

test('Review points reference the rendered shot, including first frame, speed, cuts and repeats',()=>{
 for(const [point,expected] of [[0,45],[.5,46],[1,3],[2.5,6],[3,45],[3.75,46.5]]){
  const r=review({...basic,point,sourcePoint:50},meta,raw);
  assert.equal(r.sourcePoint,expected);
  assert.equal(r.point,point);
 }
 assert.equal(review(basic,{...meta,seconds:6},raw).sourcePoint,null);
 assert.equal(review({...basic,point:null},meta,raw).sourcePoint,null);
 for(const point of [-1,4,4.1,'1',NaN,Infinity])assert.throws(()=>review({...basic,point},meta,raw));
 for(const field of [{beat:'unknown'},{element:'__proto__'},{element:'review'}])assert.throws(()=>review({...basic,...field},meta,raw));
});

test('All editable groups use the same names as the editor and no feedback replaces another',t=>{
 const {vote,send}=example(t);
 const {elements}=send().result;
 assert.deepEqual(Object.keys(elements).sort(),['all',...Object.keys(groups).filter(name=>name!=='review')].sort());
 for(const key of Object.keys(elements))assert.equal(vote({element:key}).code,200);
 assert.equal(send().result.reviews.length,Object.keys(elements).length);
});

test('A later correction links only to its own earlier component and only compares that component',t=>{
 const {vote,get,clip,versions}=example(t);
 const first=vote({}),prior=get(first.result.id,'evidence-review');
 const request={follows:prior.id,previous:{changed:true}};
 assert.equal(vote(request).code,400);
 clip.revision=2;clip.hook='A different title';
 const next={...request,revision:2,stamp:null};
 const saved=patch=>get(vote(patch).result.id,'evidence-review');
 assert.deepEqual(saved(next).previous,{id:prior.id,revision:1,changed:false});
 clip.captions=[{text:'Yes'}];
 assert.equal(saved(next).previous.changed,true);
 assert.equal(vote({...next,element:'title'}).code,400);
 assert.equal(vote({...next,follows:'other'}).code,400);
 versions.load=()=>{throw Object.assign(Error('Missing'),{status:404})};
 assert.equal(saved(next).previous.changed,null);
 clip.sourceId='elsewhere';
 assert.equal(vote(next).code,400);
 assert.deepEqual(get(first.result.id,'evidence-review'),prior);
});

test('Sound and insert corrections stay independent even when both layers share one timeline',t=>{
 const {vote,get,clip,versions}=example(t);
 const ids=['audio','inserts'].map(element=>vote({element}).result.id);
 clip.revision=2;clip.layers=[{kind:'sound',at:1}];
 versions.load=()=>({layers:[]});
 const result=ids.map((follows,i)=>get(vote({revision:2,stamp:null,follows,element:i?'inserts':'audio'}).result.id,'evidence-review').previous.changed);
 assert.deepEqual(result,[true,false]);
});

test('Only the same source, clip, revision and export link a review to dated evidence',t=>{
 const {send,vote,save,file,publish,get,restart}=example(t);
 const before=vote({}).result.id;
 assert.equal(send('/snapshot',publish).code,200);
 const post=send().result.posts[0];
 for(const patch of [{sourceId:'other'},{clipId:'other'},{revision:2},{stamp:null},{stamp:'other'}]){
  save('evidence-review',{...get(before,'evidence-review'),...patch,id:JSON.stringify(patch)});
 }
 const id=vote({point:1,beat:'setup'}).result.id;
 const later=restart()().result.posts[0];
 assert.deepEqual(later.reviewIds,[before,id]);
 assert.equal(later.snapshots[0].organic.shares,0);
 assert.equal(later.snapshots[0].rates.likes,null);
 assert.equal(get(post.id,'evidence').reviewIds,undefined);
 fs.writeFileSync(file,'changed content');
 assert.equal(vote({}).code,400);
 assert.deepEqual(send().result.posts[0].reviewIds,[before,id]);
});

test('A verdict on a detail never replaces an independent story choice in the preference model',()=>{
 const rows=Array.from({length:16},(_,i)=>review({story:i<8?'approve':'reject'},{...meta,sourceId:'s'+i,laugh:i<8}));
 const score=arr=>{
  const model=selector(k=>k==='evidence-review'?arr:[]);
  return [model.active,model.samples,model(4,true),model(4,false)];
 };
 const base=score(rows);
 assert.deepEqual(base,[true,16,1,-1]);
 for(const patch of [{element:'captions'},{beat:'reveal'},{point:0}]){
  const detail=rows.map(r=>({...r,...patch,story:r.laugh?'reject':'approve',at:'2090-01-01'}));
  assert.deepEqual(score([...rows,...detail]),base);
  assert.deepEqual(score(detail),score([]));
 }
});
