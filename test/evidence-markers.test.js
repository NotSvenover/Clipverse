'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {snapshot,postInfo,summarize,guide,compare,shortsReach,register,stamp,selector}=require('../lib/evidence');

const publishedAt='2020-03-01T10:00:00Z';
const observed={at:'2020-03-02T10:00:00Z',source:'Studio',visibility:'public'};
const tiktok={platform:'tiktok',video:'000000000000000001',publishedAt,withoutExport:true};
const youtube={platform:'youtube',video:'TestFeed001',publishedAt,withoutExport:true};
const atSecond=(input,seconds=25)=>snapshot({...observed,...input},{...postInfo(tiktok),seconds});

test('A manually reported TikTok like peak is separate from loss, retention and like count',()=>{
 for(const likePeak of [0,2.25,25]){
  const s=atSecond({likePeak});
  assert.equal(s.likePeak,likePeak);
  assert.equal(s.drop,null);
  assert.equal(s.likes,null);
  assert.equal(s.organic.likes,null);
  assert.deepEqual(s.retention,[]);
 }
 for(const likePeak of [undefined,null,''])assert.equal(atSecond({likePeak,drop:4,likes:12}).likePeak,null);
 for(const likePeak of [-1,25.01,Infinity,NaN,'2',[2],false])assert.throws(()=>atSecond({likePeak}));
 const other={likePeak:3,drop:2,likes:4};
 for(const p of [postInfo(youtube),postInfo({...youtube,platform:'instagram'})]){
  const s=snapshot({...observed,...other,period:'lifetime'},p);
  assert.equal(s.likePeak,undefined);
  assert.equal(s.drop,2);
 }
});

test('Like markers give way to eligibility and low-data warnings and never contribute ranking evidence',()=>{
 const advice=detail=>guide('tiktok',atSecond({views:450,likes:12,likePeak:2,...detail}));
 assert.match(advice({drop:2}),/verschillende kijkers/);
 assert.match(advice({likePeak:0,drop:0}),/verschillende kijkers/);
 assert.match(advice({}),/afhaken/);
 assert.match(advice({drop:4}),/afzonderlijk|apart/);
 assert.match(advice({likes:0}),/nul likes/);
 assert.match(advice({views:5}),/weinig/i);
 assert.match(advice({visibility:'processing'}),/zichtbaarheid/);
 assert.match(advice({eligibility:'restricted',appeal:'denied',scope:'post',notice:'Example'}),/afgewezen/);
 const samples=Array.from({length:20},(_,i)=>{
  const clip={stamp:'stamp',clipId:'clip'+i,sourceId:'src'+i,laugh:i%2===0,seconds:30};
  const p=postInfo({...tiktok,video:String(i).padStart(18,'0'),withoutExport:false,stamp:'stamp',
   creator:'sample',topic:i<10?'first':'second',format:'portrait',slot:'noon'},clip);
  p.snapshots=[snapshot({...observed,at:'2020-03-04T10:00:00Z',checked:true,eligibility:'eligible',views:500,
   shares:clip.laugh?19:2,excluded:{shares:0},likePeak:clip.laugh?20:1},p)];
  return p;
 });
 const score=()=>selector(k=>k==='evidence'?samples:[],'tiktok');
 assert.equal(score().active,false);
 for(const p of samples)p.snapshots[0].completion=p.laugh?60:25;
 assert.equal(score()(31,true),1);
 for(const p of samples)p.snapshots[0].likePeak=p.laugh?0:30;
 assert.equal(score()(31,true),1);
});

test('Standalone TikTok markers survive reload and cannot be attached to a shorter export',t=>{
 const DATA=fs.mkdtempSync(path.join(os.tmpdir(),'cv-markers-'));
 const folder=path.join(DATA,'exports'),file=path.join(folder,'example.mp4');
 fs.mkdirSync(folder);
 fs.writeFileSync(file,'fixture');
 t.after(()=>{fs.unlinkSync(file);fs.rmdirSync(folder);fs.rmdirSync(DATA)});
 const clip={id:'demo',sourceId:'src',revision:2,export:{file:'example.mp4',revision:2,media:{duration:10}}};
 const store={clip:{demo:clip}};
 function open(){
  const routes={};
  register({get:(k,fn)=>routes[k]=fn,post:(k,fn)=>routes[k]=fn},{
   DATA,get:(id,k)=>structuredClone(store[k]?.[id]),all:k=>structuredClone(Object.values(store[k]||{})),
   save:(k,r)=>{(store[k]??={})[r.id]=structuredClone(r)}
  });
  return (key='',body={})=>{
   let status=200,output;
   routes['/api/evidence'+key]({body,is:()=>true},{json:data=>output=data,status(v){status=v;return this}});
   return {status,output};
  };
 }
 const send=open();
 const {output:{id:postId}}=send('/snapshot',{...tiktok,...observed,drop:0});
 delete store.evidence[postId].snapshots[0].likePeak;
 const {platform,video}=tiktok;
 const id={platform,video,postId};
 const later={...id,source:'Studio',at:'2020-03-03T10:00:00Z',likePeak:11.5,drop:4};
 assert.equal(send('/snapshot',later).status,200);
 assert.equal(send('/snapshot',later).status,400);
 const attach={...id,clipId:clip.id,revision:clip.revision,stamp:stamp(clip,DATA)};
 assert.equal(send('/attach',attach).status,400);
 const restored=open();
 const read=()=>restored().output.posts[0];
 assert.equal(read().withoutExport,true);
 assert.deepEqual(read().snapshots.map(s=>[s.likePeak,s.drop]),[[undefined,0],[11.5,4]]);
 clip.export.media.duration=12;
 assert.equal(restored('/attach',attach).status,200);
 assert.equal(read().snapshots[1].likePeak,11.5);
 assert.equal(restored('/snapshot',{...later,at:'2020-03-04T10:00:00Z',likePeak:13}).status,400);
 assert.equal(read().snapshots.length,2);
});

test('Shorts feed share is a reported percentage only, including zero and tiny samples',()=>{
 const post=postInfo(youtube);
 for(const feedShare of [null,0,0.2,100]){
  const s=snapshot({...observed,recognition:'short',views:1,feedShare},post);
  assert.equal(s.feedShare,feedShare);
  for(const key of ['shown','feedViews','feedEngaged','engaged','stayed'])assert.equal(s[key],null);
  const r=shortsReach([summarize({...post,snapshots:[s]})]).reports.find(r=>r.h===24);
  assert.equal(r.unknown,1);
  assert.equal(r.traffic,feedShare>0?1:0);
  assert.equal(r.noTraffic,0);
 }
 const s=snapshot({...observed,recognition:'short',shown:20,feedViews:4,views:6},post);
 assert.equal(s.feedShare,null);
 const items=[0,80].map((feedShare,i)=>{
  const p=postInfo({...youtube,withoutExport:false,video:'TestFeed00'+i,stamp:'sample',creator:'A',topic:'sport',format:'portrait',slot:'late'},
   {clipId:'c'+i,sourceId:'s'+i,stamp:'sample',seconds:31});
  const s=snapshot({...observed,views:135,eligibility:'eligible',recognition:'short',feedShare},p);
  return summarize({...p,snapshots:[s]});
 });
 const summary=compare(items)[0].variants[0].stats;
 assert.deepEqual(summary.feedShare,{n:2,value:40});
 assert.equal(summary.shown,undefined);
 assert.equal(summary.feedViews,undefined);
});

test('Zero public Reel actions do not reconstruct missing plays, reach or rates',()=>{
 const p=postInfo({...youtube,platform:'instagram',publishedAt:null});
 const s=snapshot({...observed,likes:0,comments:0,excluded:{likes:0}},p);
 assert.equal(s.likes,0);
 assert.equal(s.comments,0);
 assert.equal(s.adjusted.likes,0);
 assert.equal(s.adjusted.comments,null);
 assert.equal(s.organic.likes,null);
 assert.equal(s.rates.likes,null);
 for(const k of ['views','reach','initialViews','shares','watch','followers'])assert.equal(s[k],null);
 assert.match(guide('instagram',s),/alleen.*als/i);
});
