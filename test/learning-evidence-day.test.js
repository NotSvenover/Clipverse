'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const fs=require('node:fs');
const os=require('node:os');
const {measurement}=require('../lib/shorts-trial');
const {snapshot,organic,archive}=require('../lib/social-results');
const {register,build,linkReports}=require('../lib/learning');
const evidence=require('../lib/evidence');

const DATA=path.join(__dirname,'not-present');
const id=i=>String(i).padStart(18,'0');
const example=(i,patch={})=>({
 platform:'tiktok',video:id(i),title:'Example',at:10,comparable:true,
 seconds:i<3?15:35,views:500,likes:i<3?2:23,comments:2,shares:4,saves:2,
 studio:{gained:1,ret:{3:30,10:20}},...patch
});
function localArchive(records={}){
 const routes={},app={get:(k,f)=>routes.get=f,post:(k,f)=>routes.post=f};
 const writes=[];
 register(app,{DATA,all:k=>records[k]||[],get:(id,k)=>records[k]?.find(r=>r.id===id),
  save:(k,r)=>writes.push([k,r]),db:{exec(){}}});
 function call(rows){
  let code=200,body;
  routes[rows?'post':'get']({is:()=>true,body:{rows}},{json:data=>body=data,status(n){code=n;return this}});
  return {code,body};
 }
 return {call,writes};
}

test('Archive preserves unknown self-shares, explicit zero and post identity across corrections',()=>{
 const series=[
  example(1),example(2,{ownShares:0}),example(3,{ownShares:3}),
  example(3,{at:11,shares:5}),example(3,{at:12,views:-1,ownShares:0}),
  example(4,{video:1234567890123456}),example(5,{platform:'instagram'})
 ];
 const rows=snapshot(DATA,series);
 assert.equal(rows.length,3);
 const read=n=>rows.find(r=>r.video===id(n));
 assert.equal(read(1).ownShares,null);
 assert.equal(organic(read(1)),null);
 assert.equal(organic(read(2)),4);
 assert.equal(read(3).at,11);
 assert.equal(organic(read(3)),2);
 assert.equal(snapshot(DATA,[example(3,{ownShares:3}),example(3,{at:11,shares:1})])[0].ownShares,null);
});

test('Loose counters preserve retention but cannot imply a duration or organic advantage',()=>{
 const growth=Array.from({length:6},(_,i)=>example(i));
 const {body}=localArchive({growth}).call();
 assert.equal(body.active,false);
 const e=body.engagement;
 assert.deepEqual(e.retention,[{n:6,value:30},{n:6,value:20}]);
 assert.equal(e.preferred,null);
 assert.equal(e.pressure,0);
 assert.deepEqual(e.rates,[null,null]);
 assert.equal(e.totals.shares,null);
 assert.equal(e.totals.saves,null);
 assert.equal(e.comments.perThousand,null);
 assert.equal(e.followers.perThousand,null);
});

test('Count each publication once in the historical series and keep known restrictions out',()=>{
 const growth=[example(0),example(0,{at:15}),example(1),example(2),example(3,{ownShares:2})];
 const history=[{platform:'tiktok',video:id(1),snapshots:[{appeal:'denied'},{eligibility:'noNotice'}]},
  {platform:'tiktok',video:id(2),snapshots:[{eligibility:'restricted'},{appeal:'granted'}]}];
 const {body:{engagement:e}}=localArchive({growth,evidence:history}).call();
 assert.deepEqual(e.counts,[1,1]);
 assert.equal(e.retention[0].n,2);
 assert.equal(e.totals.excluded,2);
 assert.equal(e.totals.shares,null);
});

test('Archive distinguishes per-clip follows, checked exclusions and partial attribution',()=>{
 const first=example(0,{followers:40,excluded:{likes:1,comments:1,saves:2,shares:1,followers:0}});
 const report=archive([first,structuredClone(first)]);
 assert.deepEqual(report.counts,[1,0]);
 assert.deepEqual(report.rates,[10,null]);
 assert.equal(report.followers.count,1);
 assert.equal(report.comments.count,1);
 assert.equal(report.totals.shares,3);
 assert.equal(report.totals.saves,0);
 const mixed=archive([first,example(2,{followers:42})]);
 assert.equal(mixed.rates[0],null);
 assert.equal(mixed.totals.shares,null);
 assert.deepEqual(mixed.followers,{count:1,perThousand:2,posts:1});
});

test('Residual helper cannot pool raw CSV posts, short loops and TikTok completions',()=>{
 const clips=Array.from({length:6},(_,i)=>({id:'c'+i}));
 const samples=platform=>clips.map((clip,i)=>({clipId:clip.id,platform,seconds:i<3?10:25,percent:i<3?90:20,views:600,laugh:i<3}));
 const yt=samples('youtube'),tt=samples('tiktok');
 assert.equal(build(clips,yt).active,true);
 for(const rows of [[...yt,...tt],tt.map((r,i)=>({...r,video:id(i)}))]){
  assert.equal(build(clips,rows).active,false);
  assert.equal(build(clips,rows)(10,true),0);
 }
});

test('Import cannot override a known export or silently attach an updated revision',()=>{
 const metric={platform:'tiktok',video:id(1),views:450,percent:31};
 const clip=['a','b'].map(id=>({id,revision:2,export:{revision:2,media:{duration:30}}}));
 const known={id:'evidence:tiktok:'+id(1),clipId:'a',revision:2,...metric,snapshots:[]};
 const bad=localArchive({clip,evidence:[known]});
 assert.equal(bad.call([{...metric,video:id(2)},{...metric,clipId:'b'}]).code,400);
 assert.deepEqual(bad.writes,[]);
 assert.equal(localArchive({clip,evidence:[{...known,revision:1}]}).call([{...metric,clipId:'a'}]).code,400);
 assert.equal(localArchive({clip,evidence:[{...known,stamp:'missing'}]}).call([{...metric,clipId:'a'}]).code,400);
 assert.equal(localArchive({clip,evidence:[known]}).call([{...metric,clipId:'a'}]).code,200);
 const link=post=>linkReports([metric],[{platform:'TikTok',videoId:metric.video,status:'studio',clip:'a'}],clip,[post])[0];
 assert.equal(link(known).clipId,'a');
 for(const patch of [{clipId:'b'},{revision:1},{clipId:null,withoutExport:true}])assert.equal(link({...known,...patch}).clipId,undefined);
});

test('Feed measurements reject coercion and preserve unknown, zero and decimal comma',()=>{
 const base={video:'TestVideo01',shown:100,stayed:'12,5'};
 assert.equal(measurement(base).stayed,12.5);
 assert.equal(measurement({...base,shown:'0',stayed:' '}).stayed,null);
 assert.equal(measurement({...base,stayed:'0'}).stayed,0);
 for(const patch of [{video:12345678901},{video:[base.video]},{shown:[45]},{shown:false},
  {stayed:[]},{stayed:[4]},{stayed:'0x10'},{stayed:'2e1'},{shown:0,stayed:'0'}]){
  assert.throws(()=>measurement({...base,...patch}));
 }
});

test('Historical traffic cannot clear a TikTok restriction or turn a missing follow count into zero',()=>{
 const p=evidence.postInfo({platform:'tiktok',video:id(1),withoutExport:true,publishedAt:'2020-01-01T00:00:00Z'});
 const first={at:'2020-01-02T00:00:00Z',source:'Studio',visibility:'public',views:500,forYou:99,
  eligibility:'restricted',appeal:'denied',scope:'post',notice:'Example',likes:4,shares:3,excluded:{likes:1,shares:3}};
 p.snapshots=[evidence.snapshot(first,p),evidence.snapshot({source:'Studio',at:'2020-01-03T00:00:00Z',eligibility:'noNotice'},p)];
 const {restricted,snapshots:[s,last]}=evidence.summarize(p);
 assert.equal(restricted,true);
 assert.equal(s.forYou,99);
 assert.equal(s.rates.likes,6);
 assert.equal(s.rates.shares,0);
 assert.equal(s.rates.followers,null);
 assert.equal(last.forYou,null);
 assert.equal(last.views,null);
 assert.equal(last.velocity,null);
});

const reel={platform:'instagram',video:'Demo_A-bC01',publishedAt:'2020-01-01T00:00:00Z',withoutExport:true};
const observed={at:'2020-01-02T00:00:00Z',visibility:'public',source:'Instagram'};
test('Reel identities are case-sensitive and excluded from CSV and other platform conventions',()=>{
 assert.equal(evidence.postInfo(reel).id,'evidence:instagram:Demo_A-bC01');
 assert.notEqual(evidence.postInfo({...reel,video:reel.video.toLowerCase()}).id,evidence.postInfo(reel).id);
 for(const video of ['','../wrong','https://example.test/reel/abc/','x'.repeat(65),12345678901]){
  assert.throws(()=>evidence.postInfo({...reel,video}));
 }
 assert.equal(localArchive().call([{...reel,views:250,percent:40}]).code,400);
 const p=evidence.postInfo(reel);
 const s=evidence.snapshot({...observed,views:2,shown:50,forYou:99,completion:80,viewed:110},p);
 assert.equal(s.period,'item');
 assert.equal(s.promotion,'unknown');
 for(const key of ['reach','initialViews','watch','watchTotal','likes','shares','followers'])assert.equal(s[key],null);
 for(const key of ['shown','forYou','completion','quickCheck','viewed'])assert.equal(s[key],undefined);
 assert.match(evidence.guide('instagram',s),/Reel/);
 assert.doesNotMatch(evidence.guide('instagram',s),/TikTok|Shorts|Voor jou/);
 for(const patch of [{reach:10},{initialViews:2},{watch:3},{watchTotal:10},{followers:1},{drop:0},{retention:[{sec:3,percent:30}]}]){
  assert.throws(()=>evidence.snapshot({...observed,...patch},p));
 }
});

test('Reels keep views, unique reach, initial plays and per-post follows separate across windows',()=>{
 const post=evidence.postInfo(reel);
 const insights={...observed,period:'lifetime',promotion:'organic',views:500,reach:345,initialViews:401,watchTotal:1200.5,
  shares:9,followers:3,excluded:{shares:2,followers:1},checked:true};
 const s=evidence.snapshot(insights,post);
 assert.equal(s.views,500);
 assert.equal(s.reach,345);
 assert.equal(s.initialViews,401);
 assert.equal(s.watchTotal,1200.5);
 assert.equal(s.watch,null);
 assert.equal(s.rates.shares,14);
 assert.equal(s.rates.followers,4);
 for(const promotion of ['boosted','unknown']){
  const measured=evidence.snapshot({...insights,promotion},post);
  assert.equal(measured.adjusted.shares,7);
  assert.equal(measured.organic.shares,null);
  assert.equal(measured.rates.shares,14);
 }
 assert.equal(evidence.snapshot({...insights,views:0,followers:0,excluded:{followers:0}},post).rates.followers,null);
 assert.equal(evidence.snapshot({...insights,reach:520,views:500},post).reach,520);
 for(const patch of [{reach:2.5},{initialViews:-1},{watchTotal:'123'},{promotion:'unsure'},{period:'7d'},{period:'28d',periodEnd:'2019-02-31'}]){
  assert.throws(()=>evidence.snapshot({...insights,...patch},post));
 }
 const publicRead=evidence.snapshot({...observed,at:'2020-01-03T00:00:00Z',views:20},post);
 const weekly=evidence.snapshot({...insights,period:'7d',periodEnd:'2020-01-03',at:'2020-01-04T00:00:00Z',views:40},post);
 const t=evidence.summarize({...post,snapshots:[weekly,s,publicRead]});
 assert.equal(t.inconsistent,false);
 assert.equal(t.snapshots.at(-1).velocity,null);
 assert.deepEqual(Object.keys(evidence.checkpoints(t)),['24']);
 assert.equal(evidence.shortsReach([t]).total,0);
});

test('A standalone Reel can acquire a verified upload time later without losing sparse readings',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'learning-reels-'));
 const folder=path.join(dir,'exports'),file=path.join(folder,'example.mp4');
 fs.mkdirSync(folder);
 fs.writeFileSync(file,'fixture');
 t.after(()=>{fs.unlinkSync(file);fs.rmdirSync(folder);fs.rmdirSync(dir)});
 const clip={id:'demo',sourceId:'src',revision:2,export:{file:'example.mp4',revision:2,media:{duration:30}}};
 const metric={platform:'youtube',video:reel.video};
 const link=()=>linkReports([metric],[{platform:'YouTube',videoId:reel.video,status:'studio',clip:clip.id}],[clip],[confirmed],dir)[0];
 const confirmed={...metric,clipId:clip.id,revision:2,stamp:evidence.stamp(clip,dir)};
 assert.equal(link().clipId,clip.id);
 fs.writeFileSync(file,'replacement');
 assert.equal(link().clipId,undefined);
 const store={clip:{demo:clip}};
 function open(){
  const routes={};
  evidence.register({get:(k,fn)=>routes[k]=fn,post:(k,fn)=>routes[k]=fn},{
   DATA:dir,get:(id,k)=>structuredClone(store[k]?.[id]),all:k=>structuredClone(Object.values(store[k]||{})),
   save:(k,r)=>{(store[k]??={})[r.id]=structuredClone(r)}
  });
  return (key='',body={})=>{
   let status=200,output;
   routes['/api/evidence'+key]({body,is:()=>true},{json:data=>output=data,status(v){status=v;return this}});
   return {status,output};
  };
 }
 let call=open();
 const info={...reel,publishedAt:null,...observed,views:4};
 const first=call('/snapshot',info);
 assert.equal(first.status,200);
 const postId=first.output.id;
 const next={...info,postId,period:'lifetime',views:30,at:'2020-01-03T00:00:00Z'};
 assert.equal(call('/snapshot',next).status,200);
 assert.equal(call('/snapshot',next).status,400);
 assert.equal(call('/snapshot',{...info,platform:'youtube'}).status,400);
 assert.equal(call('/snapshot',{...info,platform:'tiktok',video:id(1)}).status,400);
 assert.equal(call('/snapshot',{...info,video:'other',publishedAt:'2019-02-31T12:15:00Z'}).status,400);
 call=open();
 const read=()=>call().output.posts[0];
 const sparse=read();
 assert.equal(sparse.publishedAt,null);
 assert.deepEqual(sparse.snapshots.map(s=>[s.age,s.velocity]),[[null,null],[null,null]]);
 assert.ok(sparse.checkpoints.every(c=>c.views==null));
 const attach={platform:'instagram',video:reel.video,postId,clipId:clip.id,revision:clip.revision,stamp:evidence.stamp(clip,dir)};
 assert.equal(call('/attach',attach).status,400);
 assert.equal(call('/attach',{...attach,publishedAt:next.at}).status,400);
 const later={...next,views:54,at:'2020-01-04T00:00:00Z'};
 assert.equal(call('/snapshot',{...later,publishedAt:next.at}).status,400);
 assert.deepEqual(read(),sparse);
 assert.equal(call('/snapshot',{...later,publishedAt:reel.publishedAt}).status,200);
 assert.deepEqual(read().snapshots.map(s=>s.age),[24,48,72]);
 assert.equal(read().snapshots[1].velocity,null);
 assert.equal(read().snapshots[2].velocity,1);
 assert.equal(call('/attach',{...attach,publishedAt:'2019-12-01T00:00:00Z'}).status,400);
 assert.equal(call('/attach',attach).status,200);
 assert.equal(call('/attach',attach).status,400);
 const final=read();
 assert.equal(final.clipId,clip.id);
 assert.equal(final.publishedAt,new Date(reel.publishedAt).toISOString());
 assert.deepEqual(final.snapshots.map(s=>s.views),[4,30,54]);
 assert.equal(final.snapshots[0].reach,null);
 assert.equal(call().output.cohorts.length,0);
});

test('Reel insights remain separate from comparisons and do not train a selector',()=>{
 const rows=Array.from({length:20},(_,i)=>{
  const clip={sourceId:'src'+i,clipId:'clip'+i,revision:1,stamp:'stamp',seconds:31,laugh:i%2===0};
  const p=evidence.postInfo({...reel,video:'Code'+i,withoutExport:false,topic:i<10?'first':'second',
   creator:'sample',format:'portrait',slot:'morning',stamp:'stamp'},clip);
  p.snapshots=[evidence.snapshot({...observed,at:'2020-01-04T00:00:00Z',period:'lifetime',views:500,
   shares:clip.laugh?40:10,excluded:{shares:0},checked:true,promotion:'organic',eligibility:'eligible'},p)];
  return evidence.summarize(p);
 });
 assert.deepEqual(evidence.compare(rows),[]);
 for(const platform of ['instagram','tiktok','youtube'])assert.equal(evidence.selector(k=>k==='evidence'?rows:[],platform).active,false);
});

test('A positive engaged feed count is traffic, never an impression estimate',()=>{
 const post=evidence.postInfo({...reel,platform:'youtube'});
 const measure=patch=>evidence.snapshot({...observed,source:'Studio',recognition:'short',feedEngaged:5,...patch},post);
 const report=s=>evidence.shortsReach([evidence.summarize({...post,snapshots:[s]})]).reports.find(r=>r.h===24);
 const r=report(measure({}));
 assert.equal(r.unknown,1);
 assert.equal(r.traffic,1);
 assert.equal(r.shown,0);
 assert.match(evidence.guide('youtube',measure({})),/wél kijkers/);
 for(const patch of [{views:4},{views:0},{shown:0},{engaged:1},{feedViews:0}]){
  assert.equal(report(measure(patch)).unusable,1);
 }
});

test('Unrecognized videos and conflicting six-hour reports cannot inflate a Shorts comparison',()=>{
 const make=(i,patch)=>{
  const clip={sourceId:'src'+i,clipId:'clip'+i,revision:1,stamp:'stamp',seconds:31};
  const p=evidence.postInfo({...reel,platform:'youtube',video:String(i).padStart(11,'0'),withoutExport:false,
   creator:'sample',topic:'example',format:'portrait',slot:'morning',stamp:'stamp'},clip);
  const get=(at,views,extra)=>evidence.snapshot({...observed,eligibility:'eligible',recognition:'short',at,views,...extra},p);
  p.snapshots=[get('2020-01-01T06:00:00Z',12,patch),get('2020-01-03T00:00:00Z',30,{})];
  return evidence.summarize(p);
 };
 const a=make(1,{recognition:'other'}),b=make(2,{shown:0,feedViews:3});
 const rows=[a,structuredClone(a),b];
 assert.equal(evidence.shortsReach(rows).total,2);
 const groups=evidence.compare(rows);
 assert.equal(groups.length,1);
 assert.equal(groups[0].fields[6],48);
 assert.equal(groups[0].variants[0].n,2);
 assert.equal(groups[0].variants[0].stats.growth,undefined);
 assert.equal(evidence.compare([a,{...a,restricted:true},b]).length,0);
});

test('Old or inconsistent derived rates cannot supply the fifth eligible source',()=>{
 const rows=Array.from({length:20},(_,i)=>{
  const clip={sourceId:'src'+i,clipId:'clip'+i,revision:1,stamp:'stamp',seconds:31,laugh:i%2===0};
  const p=evidence.postInfo({...reel,platform:'tiktok',video:id(i),withoutExport:false,topic:i<10?'first':'second',
   creator:'sample',format:'portrait',slot:'morning',stamp:'stamp'},clip);
  p.snapshots=[evidence.snapshot({...observed,at:'2020-01-04T00:00:00Z',views:500,completion:clip.laugh?50:20,
   shares:clip.laugh?40:10,excluded:{shares:0},checked:true,eligibility:'eligible'},p)];
  return p;
 });
 const score=()=>evidence.selector(k=>k==='evidence'?rows:[],'tiktok')(31,true);
 assert.equal(score(),1);
 const sample=rows[0].snapshots[0];
 for(const patch of [{excluded:{}},{shares:null},{rates:{}},{rates:{shares:32}},{checked:'false'}]){
  rows[0].snapshots[0]={...sample,...patch};
  assert.equal(score(),0);
 }
});
