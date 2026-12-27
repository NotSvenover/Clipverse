'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {distinct,summarize,canPropose}=require('../public/calendar-summary');
const {validate,register,linkedCopies}=require('../lib/calendar');
const native={id:'ig-local',platform:'Instagram',at:'2042-01-03T00:45:00+01:00',status:'studio',partial:true};

test('native Reels keep Amsterdam nights apart from all three daily counts and TikTok spacing',()=>{
 const entries=[native,
  {...native,id:'end-night',platform:'instagram',at:'2042-01-03T04:59:00Z'},
  {...native,id:'start-day',status:'completed',at:'2042-01-03T05:00:00Z'},
  ...['cancelled','failed','draft','uploaded','vidiq','screenshot'].map(status=>({...native,id:status,status})),
  {jobId:'local',platform:'instagram',at:native.at},
  {...native,id:'unknown',platform:'other'},
  {...native,id:'no-offset',at:'2042-01-03T02:25'},
  {...native,id:'tt',platform:'TikTok',at:'2042-01-02T23:10:00Z'},
  {...native,id:'tt2',platform:'tiktok',at:'2042-01-03T00:10:00Z'},
  {...native,id:'short',platform:'YouTube',at:'2042-01-03T05:15:00Z'}];
 const {byDay,rows,alerts,invalid,unsupported}=summarize(entries);
 assert.equal(byDay.size,1);
 assert.deepEqual(byDay.get('2042-01-03'),{TikTok:{day:0,night:2},YouTube:{day:1,night:0},Instagram:{day:1,night:2}});
 assert.deepEqual([...alerts.values()].map(a=>[a.minutes,a.previous.id]),[[60,'tt']]);
 assert.equal(unsupported,1);assert.equal(invalid,1);
 assert.equal(rows.find(r=>r.jobId==='local').platform,'Instagram');
 const change=summarize(['00:45','01:45','05:00'].map(t=>({...native,id:t,at:'2026-10-25T'+t+':00Z'})));
 assert.deepEqual(change.byDay.get('2026-10-25').Instagram,{night:2,day:1});
});

test('repeated confirmations collapse by stable identity or exact Reel receipt, never title alone',()=>{
 const r={...native,name:'Same title',localCopy:{sha256:'f'.repeat(64)}};
 const repeated={...r,id:'new',at:'2042-01-02T23:45:00Z',verifiedAt:'2042-01-01T04:00:00Z'};
 const other={...r,id:'other',localCopy:{sha256:'e'.repeat(64)}};
 const later={...r,id:'later',at:'2042-01-03T05:00:00Z'};
 const anotherAccount={...r,id:'alt',account:'second'};
 const independent={...r,platform:'YouTube'};
 assert.deepEqual(distinct([r,repeated,r,other,later,anotherAccount,independent]),[repeated,other,later,anotherAccount,independent]);
 const cancelled={...repeated,status:'cancelled',verifiedAt:'2042-01-01T05:00:00Z'};
 assert.deepEqual(summarize([r,cancelled,repeated]).byDay.get('2042-01-03').Instagram,{day:0,night:0});
 const known={...native,videoId:'aB-C',id:'native-code'};
 const linked={...known,id:'linked',postId:'post-1',status:'completed'};
 assert.deepEqual(distinct([known,{...native,postId:'post-1'},linked]),[linked]);
 assert.equal(distinct([known,{...known,id:'other-code',videoId:'Ab-C'}]).length,2);
});

test('Instagram proposals only change local schedule or caption, without inventing account settings',()=>{
 const now=Date.parse('2042-01-01T00:00:00Z');
 const input={action:'change',local:'2042-01-04T00:45',text:'',comments:false,privacy:'public',title:'Ignore'};
 assert.deepEqual(validate(native,input,now),{action:'change',at:'2042-01-03T23:45:00.000Z'});
 assert.deepEqual(validate({...native,text:'Previous caption'},input,now),{action:'change',at:'2042-01-03T23:45:00.000Z',text:''});
 assert.deepEqual(validate(native,{action:'cancel'},now),{action:'cancel'});
 assert.throws(()=>validate(native,{...input,text:'a'.repeat(2201)},now));
 assert.equal(canPropose(native,Date.parse(native.at)),false);
 for(const r of [{...native,at:'2041-01-02T01:00Z'},{...native,status:'cancelled'},{...native,status:'completed'},
   {...native,ambiguous:true},{...native,platform:'other'}]){
  assert.throws(()=>validate(r,input,now));
  assert.throws(()=>validate(r,{action:'cancel'},now));
 }
});

test('calendar screen filters Reels, opens only the Meta planner and distinguishes expired from confirmed',async()=>{
 const controls={input:{},select:{focus(){}}};
 const root={querySelector:q=>controls[q],querySelectorAll:()=>[]};
 const form={elements:{text:{value:''}},querySelector:()=>null,addEventListener(){}};
 const modal={querySelector:q=>q==='form'?form:{},showModal(){}};
 const rows=[native,{...native,id:'tt',platform:'TikTok'},{...native,id:'yt',platform:'YouTube'},
  {...native,id:'past',at:'2025-01-03T11:00:00Z'},{...native,id:'public',status:'completed',at:'2025-01-03T12:00:00Z',
   publicationVerified:true,verifiedAt:'2025-01-03T12:03:00Z',postId:'12345678901234567'}];
 const calls=[];
 require('node:vm').runInNewContext(fs.readFileSync(require.resolve('../public/calendar.js'),'utf8'),{
  PlanTime:require('../public/plan-time'),window:{cvCalendar:require('../public/calendar-summary'),addEventListener(){}},
  document:{body:{append(){}},createElement:()=>modal,addEventListener(){}},location:{hash:'#calendar'},
  $:s=>s==='#calendar'?root:{addEventListener(){}},esc:s=>String(s??''),
  api:async url=>{calls.push(url);return {rows}},post:async url=>{calls.push(url);return {jobs:[],drafts:[]}}
 });
 await new Promise(resolve=>setImmediate(resolve));
 const click=dataset=>root.onclick({target:{closest:()=>({dataset})}});
 assert.deepEqual(calls,['/api/calendar','/api/publishing/planList']);
 assert.equal(root.innerHTML.match(/data-platform=/g).length,3);
 controls.select.onchange({target:{value:'Instagram'}});
 assert.doesNotMatch(root.innerHTML,/data-platform="(?:YouTube|TikTok)"/);
 assert.match(root.innerHTML,/Meta · 0 overdag, 1 vóór 06.00/);
 click({calRow:native.id});
 assert.ok(modal.innerHTML.includes('href="https://business.facebook.com/latest/posts/scheduled_posts"'));
 assert.doesNotMatch(modal.innerHTML,/tiktok\.com|youtube\.com|name="(?:comments|privacy)"/);
 assert.match(modal.innerHTML,/Reacties<\/dt><dd>Niet vastgelegd/);
 click({past:''});click({calRow:'past'});
 assert.match(modal.innerHTML,/Geplande tijd voorbij/);
 assert.doesNotMatch(modal.innerHTML,/Voorstel opslaan|Publicatie bevestigd/);
 click({calRow:'public'});
 assert.match(modal.innerHTML,/Publicatie bevestigd/);
 assert.equal(calls.length,2);
});

test('calendar plays a verified Reel without a remote id, keeps proposals local and preserves the Shorts trial',async t=>{
 const DATA=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'calendar-reels-'));
 t.after(()=>fs.rmSync(DATA,{recursive:true,force:true}));
 const root=path.join(DATA,'fixture'),file=path.join(DATA,'calendar.json');
 const bytes=Buffer.from('0000ftypisom-verified-mp4'),relative='Plan/Native.mp4';
 const video=path.join(root,relative);
 fs.mkdirSync(path.dirname(video),{recursive:true});fs.writeFileSync(video,bytes);
 const localCopy={relative,size:bytes.length,sha256:require('node:crypto').createHash('sha256').update(bytes).digest('hex')};
 const write=rows=>fs.writeFileSync(file,JSON.stringify({checkedAt:'source',rows}));
 const original=['TikTok','YouTube'].map(platform=>({...native,id:platform,platform,at:'2042-01-03T10:00:00Z'}));
 write(original);
 const express=require('express'),app=express(),edits=new Map();
 app.use(express.json());
 register(app,{DATA,desktopRoot:root,get:id=>edits.get(id),save:(kind,item)=>{assert.equal(kind,'calendarEdit');edits.set(item.id,item)}});
 const server=app.listen(0,'127.0.0.1');
 t.after(()=>server.close());
 await require('node:events').once(server,'listening');
 const url='http://127.0.0.1:'+server.address().port+'/api/calendar';
 const list=async()=>(await fetch(url)).json();
 const preview=()=>fetch(url+'/'+native.id+'/preview',{headers:{range:'bytes=4-7'}});
 const edit=body=>fetch(url+'/edit',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
 const before=await list();
 const r={...native,localCopy},reels=[r,{...r,id:'reimport'},{...native,id:'only-ig',at:'2042-01-04T11:00:00Z',comments:false}];
 write([...original,...reels]);
 const snapshot=fs.readFileSync(file,'utf8'),after=await list();
 assert.deepEqual(after.trial,before.trial);assert.deepEqual(after.tiktokTrial,before.tiktokTrial);
 assert.equal(after.rows.length,4);assert.equal(after.rows[3].comments,false);
 assert.deepEqual(after.rows[2],{...native,hasLocalCopy:true});
 assert.ok(!JSON.stringify(after).includes(localCopy.sha256)&&!JSON.stringify(after).includes(relative));
 const res=await preview();
 assert.equal(res.status,206);assert.equal(await res.text(),'ftyp');
 assert.equal(linkedCopies(DATA,root)({platform:'instagram',withoutExport:true,publishedAt:native.at}),undefined);
 const input={id:native.id,checkedAt:'source',action:'change',local:'2042-01-03T19:00',text:'Local only',version:0};
 assert.deepEqual((await (await edit(input)).json()).changes,{action:'change',at:'2042-01-03T18:00:00.000Z',text:'Local only'});
 assert.equal((await edit(input)).status,409);
 assert.equal((await (await edit({...input,version:1,action:'reset'})).json()).changes,null);
 assert.equal(fs.readFileSync(file,'utf8'),snapshot);
 write([r,{...r,at:'2042-01-04T05:00:00Z'}]);
 const repeated=await list();
 assert.equal(repeated.rows.length,1);assert.equal(repeated.rows[0].ambiguous,true);
 assert.equal(repeated.rows[0].hasLocalCopy,false);
 assert.equal((await preview()).status,404);
 assert.equal((await edit({...input,version:2})).status,409);
 write([r]);fs.writeFileSync(video,Buffer.alloc(bytes.length));
 assert.equal((await preview()).status,404);
});
