'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {register,stamp,selector,compare,checkpoints,snapshot,summarize,review,postInfo,guide}=require('../lib/evidence');
const when=h=>new Date(Date.UTC(2020,0,1)+h*3600000).toISOString();
const clip={clipId:'c',sourceId:'s',seconds:31,stamp:'stamp',revision:1};
const meta={platform:'tiktok',video:'1234567890123456789',topic:'sport',format:'portrait',creator:'maker',slot:'early',publishedAt:when(0),stamp:clip.stamp};
function sample(patch={},at=72){
 return {at:when(at),source:'studio',visibility:'public',eligibility:'eligible',views:500,shares:7,excluded:{shares:2},checked:true,completion:30,...patch};
}
function row(info={},data={}){
 const post=postInfo({...meta,...info},clip);
 post.snapshots=[snapshot(sample(data),post)];
 return summarize(post);
}
test('Preserve raw totals, unknown attribution and zero denominators',()=>{
 const read=data=>row({},data).snapshots[0];
 const s=read({saves:7,comments:0,followers:0,excluded:{shares:2,followers:0}});
 assert.equal(s.shares,7);
 assert.equal(s.organic.shares,5);
 assert.equal(s.rates.shares,10);
 assert.equal(s.rates.saves,null);
 assert.equal(s.rates.comments,null);
 assert.equal(s.rates.followers,0);
 assert.equal(read({views:0}).rates.shares,null);
 assert.equal(read({views:null}).views,null);
 assert.throws(()=>read({excluded:{shares:8}}));
 assert.throws(()=>read({excluded:{likes:0}}));
 assert.throws(()=>read({views:'20'}));
});
test('Different percentage conventions, accurate timestamps and retention points',()=>{
 const yt=row({platform:'youtube',video:'0123456789A'},{shown:0,viewed:159,stayed:71,retention:[{sec:3,percent:109},{sec:1,percent:105}]}).snapshots[0];
 assert.equal(yt.shown,0);
 assert.equal(yt.viewed,159);
 assert.equal(yt.completion,undefined);
 assert.equal(yt.retention[0].sec,1);
 for(const patch of [{at:when(-1)},{at:'2020-03-01'},{drop:32},{completion:159},{retention:[{sec:32,percent:2}]},{retention:[{sec:1,percent:10},{sec:1,percent:20}]}]){
  assert.throws(()=>row({},patch));
 }
 assert.throws(()=>row({stamp:'stale'}));
});
test('A later successful appeal preserves earlier restriction evidence',()=>{
 const p=row();
 const denied=snapshot(sample({eligibility:'restricted',scope:'post',notice:'reason',appeal:'denied',decisionAt:when(2)},6),p);
 const granted=snapshot(sample({scope:'post',notice:'restored',appeal:'granted',decisionAt:when(12)},24),p);
 const result=summarize({...p,snapshots:[...p.snapshots,granted,denied]});
 assert.equal(result.restricted,true);
 assert.equal(result.snapshots[0].appeal,'denied');
 assert.equal(result.snapshots[1].appeal,'granted');
 assert.equal(compare([result,row()]).length,0);
 assert.throws(()=>row({},{eligibility:'restricted'}));
});
test('Velocity uses actual elapsed time and sparse checks remain unknown',()=>{
 const p=row();
 p.snapshots=[snapshot(sample({views:10},6.25),p),snapshot(sample({views:null},24),p),snapshot(sample({views:90},46.25),p)];
 const t=summarize(p);
 assert.equal(t.snapshots[2].velocity,2);
 assert.equal(t.snapshots[1].velocity,null);
 assert.equal(checkpoints(t)[2],undefined);
 const other=structuredClone(t);other.video='9876543210123456789';
 const groups=compare([t,other]);
 assert.equal(groups.length,2);
 assert.equal(groups.find(g=>g.fields[6]===48).variants[0].stats.growth.value,80);
 t.snapshots.push(snapshot(sample({views:1},72),t));
 assert.equal(summarize(t).inconsistent,true);
});
test('Never pool provisional, unknown, different ages, subjects, formats or platforms',()=>{
 const p=row();
 const others=[row({slot:'late'}),row({topic:'games'}),row({format:'other'}),row({creator:'other'}),row({platform:'youtube',video:'ABCDEFGHIJK'}),row({},{eligibility:'noNotice'}),row({},{eligibility:'unknown'}),row({},{at:when(79)}),row({},{visibility:'processing'})];
 for(const o of others)assert.deepEqual(compare([p,o]),[]);
});
test('Independent edit corrections and story ratings with unique source safeguards',()=>{
 assert.throws(()=>review({},clip));
 const rows=Array.from({length:16},(_,i)=>review({story:i<8?'approve':'reject',edit:i<8?'reject':'approve',correction:'Trimmed'}, {...clip,sourceId:'src'+i,laugh:i<8}));
 const score=arr=>selector(k=>k==='evidence-review'?arr:[]);
 assert.equal(score(rows)(31,true),1);
 assert.equal(score(rows)(31,false),-1);
 assert.equal(score(rows)(42,true),0);
 assert.equal(score(rows.slice(1))(31,true),0);
 assert.equal(score(rows.map(r=>({...r,sourceId:'one'})))(31,true),0);
 assert.equal(score(rows.map(r=>({...r,story:'unknown'})))(31,true),0);
});
test('Only replicated like-for-like eligible results can affect a platform',()=>{
 const rows=Array.from({length:20},(_,i)=>{
  const laugh=i%2===0;
  return {...row({topic:i<10?'first':'second',video:String(i).padStart(18,'0')},{completion:laugh?60:25,shares:laugh?9:3}),laugh,sourceId:'s'+i};
 });
 const score=(arr,platform)=>selector(k=>k==='evidence'?arr:[],platform)(31,true);
 assert.equal(score(rows,'tiktok'),1);
 assert.equal(score(rows),0);
 assert.equal(score(rows,'youtube'),0);
 assert.equal(score(rows.slice(1),'tiktok'),0);
 rows[0].snapshots[0].checked=false;
 assert.equal(score(rows,'tiktok'),0);
});
test('Registered local routes reject conflicts, stale media and duplicate observations',t=>{
 const DATA=fs.mkdtempSync(path.join(os.tmpdir(),'cv-evidence-'));
 const dir=path.join(DATA,'exports');fs.mkdirSync(dir);
 const file=path.join(dir,'sample.mp4');
 fs.writeFileSync(file,'placeholder');
 t.after(()=>{fs.unlinkSync(file);fs.rmdirSync(dir);fs.rmdirSync(DATA)});
 const c={id:'c',sourceId:'s',revision:1,export:{file:'sample.mp4',revision:1,media:{duration:31}}};
 const store={clip:{c}};
 const get=(id,k)=>structuredClone(store[k]?.[id]);
 const all=k=>Object.values(structuredClone(store[k]||{}));
 const save=(k,r)=>{(store[k]??={})[r.id]=r};
 const routes={};
 register({get:(url,fn)=>routes[url]=fn,post:(url,fn)=>routes[url]=fn},{get,all,save,DATA});
 function send(route,body,params){
  let code=200,result;
  routes['/api/evidence'+route]({params,body,is:()=>true},{json:data=>result=data,status(n){code=n;return this},sendStatus:n=>code=n,set(){},sendFile:name=>result=name});
  return {code,result};
 }
 const body={...meta,...sample(),clipId:'c',revision:1,stamp:stamp(c,DATA)};
 const {result:{id}}=send('/snapshot',body);
 assert.ok(id);
 assert.equal(send('/snapshot',{...body,postId:id}).code,400);
 assert.equal(send('/snapshot',{...body,at:when(74)}).code,400);
 assert.equal(send('/review',{...body,story:'approve'}).code,200);
 const replay=()=>send('/replay/:clipId/:stamp',null,{clipId:'c',stamp:body.stamp});
 assert.equal(replay().result,file);
 fs.writeFileSync(file,'different replacement');
 assert.equal(replay().code,404);
 assert.equal(send('/review',{...body,story:'approve'}).code,400);
 assert.equal(send('/snapshot',{...body,postId:id,at:when(74)}).code,200);
 const data=send('').result;
 assert.equal(data.posts[0].snapshots.length,2);
 assert.equal(data.reviews.length,1);
 assert.equal(data.posts[0].stamp,body.stamp);
});

test('Insights form preserves zero, blanks and decimal retention when switching platforms',async()=>{
 class Element {
  constructor(tag){this.tag=tag;this.children=[];this.isConnected=true;this.value=''}
  append(n){n.parentElement=this;this.children.push(n)}
  replaceChildren(...nodes){this.children=nodes}
  remove(){}
  setAttribute(){}
  showModal(){}
  close(){}
  get valueAsNumber(){return Number(this.value)}
  get walk(){return this.children.flatMap(n=>[n,...(n.walk||[])])}
  get elements(){return this.walk.filter(n=>n.name)}
 }
 const document={body:new Element('body'),createElement:n=>new Element(n)},window={};
 const state={clips:[clip],posts:[],reviews:[],metrics:[],growth:[],cohorts:[]};
 let body;
 require('node:vm').runInNewContext(fs.readFileSync(require.resolve('../public/evidence.js'),'utf8'),{
  window,document,api:async()=>state,post:async(u,b)=>{body=b;return {id:'x'}},
  FormData:class{constructor(f){return f.elements.map(e=>[e.name,e.value])}}
 });
 const n=new Element('div');
 await window.cvEvidence.mount(n);
 n.walk.find(e=>e.textContent==='Publicatie koppelen').onclick();
 const form=document.body.walk.find(e=>e.tag==='form');
 const fields=Object.fromEntries(form.elements.map(e=>[e.name,e]));
 const set=(k,v)=>fields[k].value=v;
 set('clipId','c');set('video','1234567890a');set('platform','youtube');fields.platform.onchange();
 set('publishedAt','2025-01-01T10:00');set('views','0');set('source','studio');set('points','1 78,4\n3 42');set('shares','2');set('omit_shares','0');
 await form.onsubmit({preventDefault(){}});
 assert.equal(body.stamp,clip.stamp);
 assert.equal(body.platform,'youtube');
 assert.equal(body.retention[0].percent,78.4);
 assert.equal(body.views,0);
 assert.equal(body.excluded.shares,0);
 assert.equal(body.excluded.likes,null);
 assert.equal(body.shown,null);
 assert.equal(body.feedViews,null);
 assert.equal(body.feedEngaged,null);
 assert.equal(body.forYou,undefined);
});

test('Shorts separates exposure, attributed traffic, engaged counts and stayed',()=>{
 const yt={platform:'youtube',video:'0123456789A'};
 const data={recognition:'short',views:230,feedViews:120,engaged:96,feedEngaged:61};
 const obs=overrides=>row(yt,{...data,...overrides}).snapshots[0];
 const s=obs();
 assert.equal(s.shown,null);
 assert.equal(s.feedViews,120);
 assert.equal(s.engaged,96);
 assert.equal(s.feedEngaged,61);
 assert.equal(s.views,230);
 assert.equal(s.stayed,null);
 assert.match(guide('youtube',s),/Feedbereik onbekend/);
 assert.match(guide('youtube',obs({shown:0})),/nul vertoningen/);
 assert.match(guide('youtube',obs({shown:210})),/Bleef kijken ontbreekt/);
 assert.match(guide('youtube',obs({shown:3,feedViews:1,feedEngaged:61,stayed:100})),/passen niet/);
 assert.match(guide('youtube',obs({shown:3,feedViews:1,feedEngaged:1,stayed:100})),/weinig/);
 assert.match(guide('youtube',obs({shown:210,recognition:'unknown'})),/herkent/);
 assert.match(guide('youtube',obs({visibility:'private'})),/zichtbaarheid/);
 assert.match(guide('youtube',obs({eligibility:'restricted',notice:'reason',scope:'post'})),/beperking/);
 const tt=row({},data).snapshots[0];
 assert.equal(tt.feedViews,undefined);
 assert.doesNotMatch(guide('tiktok',tt),/Shorts/);
 assert.throws(()=>obs({feedViews:-1}));
 assert.throws(()=>obs({feedEngaged:1.5}));
});
test('Rolling reports, attributed traffic and public inventory are not lifetime growth',()=>{
 const yt={platform:'youtube',video:'0123456789A'};
 const p=row(yt);
 const reading=(h,views,period='lifetime')=>snapshot(sample({period,periodEnd:'2020-01-01',views,feedViews:4},h),p);
 p.snapshots=[reading(6,70),reading(24,2,'7d'),reading(48,8,'28d'),reading(72,10,'item'),reading(73,null),reading(74,138)];
 const t=summarize(p);
 assert.equal(t.inconsistent,false);
 for(const s of t.snapshots.slice(1,-1))assert.equal(s.velocity,null);
 assert.equal(t.snapshots.at(-1).velocity,1);
 assert.equal(checkpoints(t)[24],undefined);
 assert.equal(checkpoints(t)[48],undefined);
 assert.equal(compare([t,structuredClone(t)]).some(c=>c.fields[6]===48),false);
 assert.throws(()=>row(yt,{period:'7d'}));
 assert.throws(()=>row(yt,{period:'28d',periodEnd:'2019-02-31'}));
 assert.throws(()=>row(yt,{period:'other'}));
});
test('Missing Shorts exposure never becomes selector evidence from feed views alone',()=>{
 const rows=Array.from({length:20},(_,i)=>{
  const laugh=i%2===0;
  return {...row({platform:'youtube',topic:i<10?'first':'second',video:String(i).padStart(11,'0')},
   {recognition:'short',engaged:140,feedViews:260,stayed:51,viewed:laugh?60:25,shares:laugh?9:3}),laugh,sourceId:'s'+i};
 });
 const score=()=>selector(k=>k==='evidence'?rows:[],'youtube')(31,true);
 assert.equal(score(),0);
 for(const p of rows)p.snapshots[0].shown=800;
 assert.equal(score(),1);
 rows[0].snapshots[0].period='7d';
 assert.equal(score(),0);
});

test('Shorts reach comparison at matched ages distinguishes zero, missing, traffic and exposure',()=>{
 const {shortsReach}=require('../lib/evidence');
 function entry(n,observations){
  const post=postInfo({platform:'youtube',video:String(n).padStart(11,'0'),publishedAt:when(0),withoutExport:true});
  post.snapshots=observations.map(([age,data])=>snapshot({at:when(age),source:'Studio',visibility:'public',recognition:'short',...data},post));
  return summarize(post);
 }
 const rows=[
  entry(1,[[24.8,{views:0}],[25,{views:12,shown:34,feedViews:3}]]),
  entry(2,[[24,{views:250,feedShare:96.7}]]),
  entry(3,[[24,{shown:0,feedViews:0,views:6}]]),
  entry(4,[[24,{shown:51,views:2,feedShare:0}]]),
  entry(5,[[24,{views:0,shown:3,feedViews:2}]]),
  entry(6,[[24,{views:4,period:'7d',periodEnd:'2020-01-02'}]]),
  entry(7,[[24,{recognition:'unknown',views:1}]]),
  entry(8,[[24,{shown:20,feedViews:9,eligibility:'restricted',notice:'notice',scope:'post'}]]),
  entry(9,[[24,{shown:6,feedViews:2,eligibility:'noNotice'}]]),
  entry(10,[[26.5,{views:1,shown:9}]]),
  entry(11,[[24,{views:0,period:'item'}]]),
  row()
 ];
 const {total,reports}=shortsReach(rows);
 assert.equal(total,11);
 assert.deepEqual(reports.find(r=>r.h===24),{h:24,reported:5,unusable:3,unconfirmed:4,shown:2,zero:1,unknown:2,
  traffic:2,noTraffic:1,zeroShare:1,noBreakdown:1,zeroViews:1,missingViews:1,stayed:{n:0,value:null}});
 assert.equal(reports.find(r=>r.h===48).reported,0);
 assert.equal(rows[1].snapshots[0].feedViews,null);
 assert.equal(rows[1].snapshots[0].shown,null);
 assert.match(guide('youtube',rows[1].snapshots[0]),/wél kijkers/);
 assert.equal(compare(rows).length,0);
 assert.throws(()=>entry(1,[[24,{feedShare:100.01}]]));
});

test('A Studio-only measurement cannot train on a guessed clip and can bind to the right file exactly once',t=>{
 const folder=fs.mkdtempSync(path.join(os.tmpdir(),'evidence-link-'));
 t.after(()=>fs.rmSync(folder,{recursive:true,force:true}));
 fs.mkdirSync(path.join(folder,'exports'));
 fs.writeFileSync(path.join(folder,'exports','sample.mp4'),'original');
 const c={id:'j',sourceId:'src',revision:4,export:{file:'sample.mp4',revision:4,media:{duration:24}}};
 const store={clip:{j:c}},get=(id,k)=>structuredClone(store[k]?.[id]);
 const routes={};
 register({get:()=>{},post:(url,fn)=>routes[url]=fn},{DATA:folder,get,all:()=>[],save:(k,r)=>{(store[k]??={})[r.id]=r}});
 function call(type,body){
  let code=200;
  routes['/api/evidence/'+type]({body,is:()=>true},{json(){},status(n){code=n;return this}});
  return code;
 }
 const source={platform:'youtube',video:'00000000001',publishedAt:when(0),postTitle:'Example',withoutExport:true,recognition:'short',source:'Studio',at:when(24),drop:13,views:0};
 assert.equal(call('snapshot',{...source,clipId:c.id}),400);
 assert.equal(call('snapshot',source),200);
 const postId='evidence:youtube:'+source.video;
 const saved=get(postId,'evidence');
 assert.equal(saved.snapshots[0].shown,null);
 assert.equal(saved.clipId,undefined);
 assert.equal(saved.title,'Example');
 assert.equal(call('snapshot',source),400);
 const input={platform:source.platform,video:source.video,postId,clipId:'j',revision:4};
 assert.equal(call('attach',input),400);
 input.stamp=stamp(c,folder);
 c.export.media.duration=5;
 assert.equal(call('attach',input),400);
 c.export.media.duration=24;
 assert.equal(call('attach',input),200);
 assert.equal(call('attach',input),400);
 const linked=get(postId,'evidence');
 assert.equal(linked.originalTitle,'Example');
 assert.deepEqual(linked.snapshots,saved.snapshots);
 assert.equal(linked.clipId,c.id);
 assert.equal(linked.publishedAt,saved.publishedAt);
 assert.equal(call('snapshot',{...source,postId,at:when(48),views:12}),200);
 assert.equal(get(postId,'evidence').snapshots.length,2);
});
