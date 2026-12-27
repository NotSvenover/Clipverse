'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const calendar=require('../lib/calendar');
const {published,canPropose,summarize}=require('../public/calendar-summary');
const evidence=require('../lib/evidence');

const confirmed={status:'completed',publicationVerified:true,at:'2025-01-03T05:01:00Z',
 plannedAt:'2025-01-03T04:59:00Z',verifiedAt:'2025-01-03T05:12:00Z'};
const tt={...confirmed,id:'tt-demo',platform:'TikTok',videoId:'1234567890123456789'};
const ig={...confirmed,id:'ig-demo',platform:'Instagram',postId:'12345678901234567'};

test('only explicit publication with a valid platform identity and observation confirms an upload',()=>{
 for(const row of [tt,ig]){
  assert.ok(published(row));
  assert.ok(published({...row,plannedAt:undefined}));
  assert.ok(published({...row,verifiedAt:'2025-01-03T06:01:00+01:00'}));
  assert.ok(!canPropose(row));
  for(const action of ['cancel','change'])assert.throws(()=>calendar.validate(row,{action,local:'2042-01-03T13:00'}));
  for(const change of [{publicationVerified:undefined},{publicationVerified:false},{publicationVerified:'true'},
    {verifiedAt:undefined},{verifiedAt:'2025-01-03T05:00:59Z'},{verifiedAt:'2042-01-03T05:12:00Z'},
    {verifiedAt:'2025-02-29T05:12:00Z'},{at:'2025-01-03T05:01:00'},{at:'invalid'},
    {id:undefined},{ambiguous:true},{platform:'YouTube'},
    ...['studio','vidiq','screenshot','cancelled','aborted','interrupted','uploaded','failed'].map(status=>({status}))]){
   assert.equal(published({...row,...change},Date.parse('2026-01-03T00:00:00Z')),false,JSON.stringify(change));
  }
 }
 assert.equal(published({...ig,postId:undefined,videoId:tt.videoId}),false);
 assert.equal(published({...tt,videoId:undefined,postId:ig.postId}),false);
 assert.equal(published({...tt,videoId:Number(tt.videoId)}),false);
 assert.equal(published({...ig,postId:'ReelCode'}),false);
 const day=summarize([tt,ig]).byDay.get('2025-01-03');
 assert.deepEqual(day.Instagram,{night:0,day:1});
 assert.deepEqual(day.TikTok,{night:0,day:1});
});

async function fixture(t){
 const DATA=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'calendar-verified-'));
 t.after(()=>fs.rmSync(DATA,{recursive:true,force:true}));
 const root=path.join(DATA,'local'),filename=path.join(DATA,'calendar.json');
 const bytes=Buffer.from('0000ftypisom-verified-calendar'),relative='Plan/test.mp4';
 const localCopy={relative,size:bytes.length,sha256:crypto.createHash('sha256').update(bytes).digest('hex')};
 fs.mkdirSync(path.join(root,'Plan'),{recursive:true});
 fs.writeFileSync(path.join(root,relative),bytes);
 const checkedAt='2025-01-03T04:45:00Z';
 const write=rows=>fs.writeFileSync(filename,JSON.stringify({checkedAt,rows:rows.map(r=>({localCopy,...r}))}));
 const posts=[['tiktok',tt.videoId],['instagram',ig.postId],['instagram','Reel_K1']].map(([platform,video])=>
  evidence.postInfo({platform,video,publishedAt:tt.at,withoutExport:true}));
 const express=require('express'),app=express();
 app.use(express.json());
 const opts={DATA,desktopRoot:root,save:()=>assert.fail('confirmed posts are read-only'),
  all:kind=>kind==='evidence'?posts:[],get:(_,kind)=>kind==='calendarEdit'?{version:2,changes:{action:'cancel'}}:null};
 calendar.register(app,opts);evidence.register(app,opts);
 const server=app.listen(0,'127.0.0.1');
 t.after(()=>server.close());
 await require('node:events').once(server,'listening');
 const url='http://127.0.0.1:'+server.address().port+'/api/';
 const body=async route=>{const res=await fetch(url+route);assert.equal(res.status,200);return res.json()};
 const list=()=>body('calendar');
 const find=post=>calendar.linkedCopies(DATA,root)(post);
 const measured=async video=>(await body('evidence')).posts.find(p=>p.video===video).receipt;
 const preview=async(id,proof)=>{
  const res=await fetch(url+'calendar/'+id+'/preview'+(proof?'?proof='+proof:''),{headers:{range:'bytes=4-7'}});
  const value=await res.text();
  if(res.status===206)assert.equal(value,'ftyp');
  return res.status;
 };
 const edit=async(id,action)=>fetch(url+'calendar/edit',{method:'POST',headers:{'Content-Type':'application/json'},
  body:JSON.stringify({id,action,version:0,checkedAt,local:'2042-01-03T06:01',comments:true,privacy:'public',text:'Should not save'})});
 return {write,list,preview,edit,find,measured,posts,filename,localCopy};
}

test('Studio to confirmed TikTok keeps the exact measurement and invalidates the old preview',async t=>{
 const {write,list,preview,edit,find,measured,posts,filename}=await fixture(t);
 write([{id:tt.id,platform:tt.platform,videoId:tt.videoId,status:'studio',at:tt.at}]);
 const previous=await measured(tt.videoId);
 assert.equal(await preview(previous.id,previous.proof),206);
 write([tt,ig]);
 const source=fs.readFileSync(filename);
 const fresh=await measured(tt.videoId);
 assert.equal(fresh.id,previous.id);assert.notEqual(fresh.proof,previous.proof);
 assert.equal(await preview(tt.id,previous.proof),404);
 assert.equal(await preview(tt.id,fresh.proof),206);
 assert.equal(await preview(ig.id,fresh.proof),404);
 const {rows}=await list();
 assert.equal(rows[0].previewProof,fresh.proof);
 for(const r of rows){
  assert.ok(published(r));assert.equal(r.edit,null);assert.ok(r.hasLocalCopy);
  for(const action of ['change','cancel','reset'])assert.equal((await edit(r.id,action)).status,409);
 }
 assert.deepEqual(fs.readFileSync(filename),source);
 const post=posts[0];
 assert.deepEqual(find({...post,publishedAt:'2025-01-03T06:01:00+01:00'}),fresh);
 for(const wrong of [{publishedAt:tt.plannedAt},{publishedAt:null},{publishedAt:'2025-01-03T05:01:01Z'},{withoutExport:false},
   {video:'1234567890123456788'},{id:'evidence:tiktok:another'},{platform:'youtube'},{clipId:'other'},{stamp:'other'}]){
  assert.equal(find({...post,...wrong}),undefined);
 }
});

test('legacy transfers never become verified copies and duplicate records block correlation',async t=>{
 const {write,list,preview,find,posts,localCopy}=await fixture(t);
 write([tt]);
 const post=posts[0],current=find(post);
 for(const change of [{status:'vidiq'},{status:'cancelled'},{status:'aborted'},{status:'failed'},
   {publicationVerified:undefined},{publicationVerified:false},{verifiedAt:undefined},{verifiedAt:tt.plannedAt},
   {videoId:'1234567890123456788'},{at:tt.plannedAt}]){
  write([{...tt,...change}]);
  assert.equal(find(post),undefined);
  assert.equal(await preview(tt.id,current.proof),404);
 }
 for(const change of [{status:'completed',postId:'another'},{account:'another'},{plannedAt:tt.at},
   {verifiedAt:'2025-01-03T05:13:00Z'},{localCopy:{...localCopy,sha256:'f'.repeat(64)}}]){
  write([{...tt,...change}]);
  assert.equal(await preview(tt.id,current.proof),404);
 }
 for(const duplicate of [{...tt,id:'alias'},{...tt,id:'old',status:'cancelled'},{...tt,videoId:'1234567890123456788'},{...ig,id:tt.id}]){
  write([tt,duplicate]);
  assert.equal(find(post),undefined);
  assert.equal(await preview(tt.id,current.proof),404);
  assert.equal(await preview(tt.id),404);
  assert.ok((await list()).rows.every(r=>r.ambiguous&&!r.hasLocalCopy&&!published(r)));
 }
});

test('a numeric Meta id proves no public shortcode and cannot reuse a stale Reel preview',async t=>{
 const {write,list,preview,measured,find,posts}=await fixture(t);
 write([ig]);
 const [row]=(await list()).rows;
 assert.match(row.previewProof,/^[a-f0-9]{64}$/);
 assert.equal(await preview(ig.id,row.previewProof),206);
 assert.equal(await measured(ig.postId),undefined);
 assert.equal(await measured('Reel_K1'),undefined);
 write([{...ig,postId:'12345678901234568'}]);
 assert.equal(await preview(ig.id,row.previewProof),404);
 write([{...ig,reelCode:'Reel_K1'}]);
 const linked=await measured('Reel_K1');
 assert.equal(await preview(ig.id,linked.proof),206);
 assert.equal(await measured(ig.postId),undefined);
 assert.equal(find({...posts[2],id:undefined,video:'reel_K1'}),undefined);
 assert.equal(find({...posts[2],publishedAt:ig.plannedAt}),undefined);
 write([{...ig,reelCode:'Reel_K1',publicationVerified:false}]);
 assert.equal(await preview(ig.id,linked.proof),404);
 assert.equal(await measured('Reel_K1'),undefined);
});
