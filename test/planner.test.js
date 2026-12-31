const test=require('node:test'),assert=require('node:assert/strict');
const Time=require('../public/plan-time');
const {createPlanner,manage,suggest,validate,reconcile}=require('../lib/planner');
const {metadata,status,transfer}=require('../lib/publish');
const media={width:1080,height:1920,duration:20,format:'video/mp4',fps:30};
const date=()=>Time.local(Date.now()+86400000*7);
test('a late intro and a moved ending use the edited clock for the cover and omit unused dialogue',()=>{
 const clip={start:3,end:907,speed:2,segments:[{start:900,end:907},{start:3,end:8}],peak:4,captions:[
  {start:3,end:4,text:'We found it.'},{start:82,end:85,text:'Secret information?'},{start:902,end:906,text:'Where did it go?'}]};
 const {values}=suggest(clip);
 assert.equal(values.cover,'4.00');
 assert.match(values.title,/Where did it go/);
 assert.doesNotMatch(JSON.stringify(values),/Secret/i);
});
const draft=()=>({title:'Opname',description:'Een test',tags:'test, voorbeeld',language:'nl',category:'22',mode:'later',route:'upload',local:date(),account:'a',cover:'1',privacy:'public',audit:'yes',kids:'no',paid:'no',synthetic:'no'});
test('Amsterdam weigert gaten, dubbele en verstreken tijd, accepteert beide offsets',()=>{
 const gap='2027-03-28T02:30',fold='2027-10-31T02:30';
 assert.throws(()=>Time.resolve(gap,null,0),/zomertijd/);
 assert.throws(()=>Time.resolve(fold,null,0),/wintertijd/);
 const [a,b]=Time.options(fold);
 assert.equal(Time.resolve(fold,b,0)-Time.resolve(fold,a,0),3600000);
 assert.throws(()=>Time.resolve(fold,a,a),/verstreken/);
});
test('Weekverdeling slaat dubbelen, bezette tijden en klokwissel over',()=>{
 const slots=Time.slots(['a','b','a','c'],[0],['02:30','19:00'],['2027-03-28T19:00'],Date.parse('2027-03-27T00:00Z'));
 assert.deepEqual([...slots.values()],['2027-04-04T02:30','2027-04-04T19:00','2027-04-11T02:30']);
});
test('Platformhashtag staat één keer in nieuwe voorstellen en blijft bewerkbaar',()=>{
 const planner=createPlanner({get:()=>undefined});
 const clip={id:'a',title:'SHORTS funny',start:0,end:10,export:{media}};
 const tags=p=>planner.suggestions(clip,p).values.hashtags;
 assert.equal(tags('youtube'),'#Shorts');
 assert.equal(tags('tiktok'),'#CLAUGH #fyp');
 clip.captions=[{start:0,end:2,text:'We are playing Minecraft.'}];
 assert.equal(tags('youtube'),'#Minecraft #Shorts');
 assert.equal(tags('tiktok'),'#Minecraft #CLAUGH #fyp');
 clip.title='';clip.captions=[];
 assert.equal(tags('youtube'),'#Shorts');
 assert.equal(tags('tiktok'),'#CLAUGH #fyp');
});
test('Lokale teksten, voorkeuren en playlist gebruiken alleen de geselecteerde inhoud',()=>{
 const clip={title:'Bospad',start:10,end:30,export:{media},frameTime:'4.75'};
 const blank=suggest(clip);
 assert.equal(blank.missing,true);assert.equal(blank.values.privacy,'');assert.equal(blank.values.paid,undefined);
 const s=suggest(clip,{transcript:[{start:1,end:3,text:'Geheim'},{start:12,end:14,text:'De eekhoorn springt.'}]},{language:'en',privacy:'private',playlist:'Natuur',match:'eekhoorn'});
 assert.equal(s.values.hook,'');assert.equal(s.values.caption,'“De eekhoorn springt.”');assert.match(s.values.title,/eekhoorn/);
 assert.equal(s.values.cover,'4.75');assert.equal(s.values.playlist,'Natuur');assert.equal(s.values.privacy,'private');
 assert.ok(!JSON.stringify(s).includes('Geheim'));
});
test('Limieten, auditstatus en expliciete verklaringen',()=>{
 const d=draft();
 for(const patch of [{title:'a'.repeat(101)},{description:'€'.repeat(1700)},{tags:'ab'.repeat(251)},{paid:''},{synthetic:''},{audit:''},{kids:''},{cover:'25'},{privacy:'private'}])
  assert.throws(()=>validate({...d,...patch},'youtube',media,10,metadata));
 assert.throws(()=>validate({...d,caption:'a'.repeat(2201)},'tiktok',media,10,metadata));
});
function fixture(){
 const db=new Map(),sent=[];
 const save=(k,r)=>db.set(k+r.id,structuredClone(r));
 const get=(id,k)=>structuredClone(db.get(k+id));
 const all=k=>[...db].filter(([key])=>key.startsWith(k)).map(([,r])=>structuredClone(r));
 const c={id:'video',sourceId:'src',revision:1,export:{file:'test.mp4',media,revision:1}};save('clip',c);
 save('source',{id:'src',media});
 const deps={checkTikTok(){},save,get,all,metadata,status,active:new Map(),account:{info:async()=>({granted:[manage]}),check:async()=>({profile:{id:'a',name:'Maker'},token:'mock'})},
 file:async()=>({key:'key',c,info:media,bytes:Buffer.alloc(10),hash:'hash'}),run:j=>sent.push(j)};
 function start(){return createPlanner(deps)}
 const planner=start();
 async function prepare(p='tiktok',d=draft()){
  const b={id:'video',p,d,key:'key',version:0,locks:{title:true}};
  Object.assign(b,await planner.action('planSave',b));
  return {...b,...await planner.action('planReview',b),confirm:true};
 }
 return {get,save,all,sent,start,planner,prepare,deps};
}
test('Conceptwijziging maakt ticket ongeldig en behoudt handmatige tekst bij herstart',async()=>{
 const f=fixture(),b=await f.prepare();
 await f.planner.action('planSave',{...b,d:{...b.d,title:'Mijn titel'}});
 await assert.rejects(f.planner.action('planConfirm',b));
 const saved=(await f.start().action('planList',{})).drafts[0];
 assert.equal(saved.d.title,'Mijn titel');assert.equal(saved.locks.title,true);assert.equal(f.sent.length,0);
});
test('Gelijke bevestigingen, herstart, verlopen inboxlevering en lokale annulering',async()=>{
 const f=fixture(),b=await f.prepare();
 const r=await Promise.allSettled([1,2].map(()=>f.planner.action('planConfirm',b)));
 assert.equal(r.filter(x=>x.status==='fulfilled').length,1);
 const j=f.all('submission')[0];j.at=Date.now()-62000;f.save('submission',j);
 await f.start().tick();assert.equal(f.sent.length,0);assert.match(f.all('submission')[0].status,/opnieuw beoordelen/);
 const next=await f.planner.action('planReview',b);
 const job=await f.planner.action('planConfirm',{...b,...next});
 await f.start().action('planCancel',job);assert.equal(f.get(job.jobId,'submission').status,'Geannuleerd');
});
test('Herstart blokkeert een gemiste inboxopdracht ook binnen dezelfde minuut',async()=>{
 const f=fixture(),b=await f.prepare();
 await f.planner.action('planConfirm',b);
 const j=f.all('submission')[0];j.at=Date.now()-100;f.save('submission',j);
 await f.start().tick();
 assert.equal(f.sent.length,0);
 assert.match(f.all('submission')[0].status,/opnieuw beoordelen/);
});
test('Gelijktijdige controles versturen een inboxopdracht hoogstens eenmaal',async t=>{
 t.mock.method(Date,'now',()=>clock);
 let clock=Date.parse('2027-01-10T18:00Z');
 const f=fixture(),b=await f.prepare();
 await f.planner.action('planConfirm',b);
 const j=f.all('submission')[0];j.at=clock+100;f.save('submission',j);
 clock+=200;
 await Promise.all([f.planner.tick(),f.planner.tick()]);await f.start().tick();
 assert.equal(f.sent.length,1);
});
test('TikTok rechecks the reviewed export before confirmation and again at delivery',async t=>{
 t.mock.method(Date,'now',()=>clock);
 let clock=Date.parse('2027-01-10T18:00Z'),hold=false;
 const f=fixture();
 f.deps.checkTikTok=()=>{if(hold)throw Object.assign(Error('hold'),{safe:'Nieuwe waarschuwing'})};
 const planner=f.start(),b={id:'video',p:'tiktok',d:draft(),key:'key',version:0,locks:{}};
 Object.assign(b,await planner.action('planSave',b));
 const check=await planner.action('planReview',b);
 hold=true;
 await assert.rejects(planner.action('planConfirm',{...b,...check,confirm:true}),/hold/);
 assert.equal(f.all('submission').length,0);
 hold=false;
 await planner.action('planConfirm',{...b,...await planner.action('planReview',b),confirm:true});
 const j=f.all('submission')[0];j.at=clock+100;f.save('submission',j);
 clock+=200;hold=true;await planner.tick();
 assert.equal(f.sent.length,0);assert.match(f.all('submission')[0].status,/Nieuwe waarschuwing/);
});
test('A source downgrade blocks review and confirmation but leaves the local draft and reminders available',async()=>{
 for(const p of ['youtube','tiktok']){
  const f=fixture(),b=await f.prepare(p);
  f.save('source',{id:'src',media:{width:1280,height:720}});
  await assert.rejects(f.planner.action('planReview',b),/1280 × 720/);
  await assert.rejects(f.planner.action('planConfirm',b),/1280 × 720/);
  assert.equal(f.all('submission').length,0);
  assert.equal(f.sent.length,0);
  const saved=await f.planner.action('planSave',{...b,d:{...b.d,title:'Mijn concept'}});
  const reminder={...b,...saved,d:{...b.d,route:'reminder',account:''}};
  Object.assign(reminder,await f.planner.action('planSave',reminder));
  const result=await f.planner.action('planReview',reminder);
  const job=await f.planner.action('planConfirm',{...reminder,...result});
  assert.equal(f.get(job.jobId,'submission').reminder,true);
  await f.planner.action('planCancel',job);
  assert.equal(f.sent.length,0);
 }
});
test('A pending inbox delivery is checked after restart, including its original and freshly inspected MP4',async t=>{
 let clock=Date.parse('2027-01-10T18:00Z');
 t.mock.method(Date,'now',()=>clock);
 const low={...media,width:720,height:1280};
 for(const changed of ['source','output']){
  const f=fixture(),b=await f.prepare();
  await f.planner.action('planConfirm',b);
  const j=f.all('submission')[0];j.at=clock+100;f.save('submission',j);
  if(changed==='source')f.save('source',{id:'src',media:low});
  else{
   const before=f.deps.file;
   f.deps.file=async()=>({...await before(),info:low});
  }
  const worker=f.start();
  const listing=await worker.action('planList',{});
  if(changed==='source')assert.match(listing.jobs[0].publicationIssue,/720 × 1280/);
  clock+=200;
  await worker.tick();
  assert.equal(f.sent.length,0);
  const stopped=f.get(j.id,'submission');
  assert.equal(stopped.waiting,false);
  assert.equal(stopped.retryable,true);
  assert.match(stopped.status,/720 × 1280.*opnieuw beoordelen/);
 }
});
test('Na een onderbroken controlelus vereist een gemist inboxmoment nieuwe goedkeuring',async t=>{
 t.mock.method(Date,'now',()=>clock);
 let clock=Date.parse('2027-01-10T18:00Z');
 const f=fixture(),b=await f.prepare();
 await f.planner.action('planConfirm',b);
 const j=f.all('submission')[0];j.at=clock+19000;f.save('submission',j);
 clock+=20000;
 await f.planner.tick();
 assert.equal(f.sent.length,0);
 assert.match(f.all('submission')[0].status,/opnieuw beoordelen/);
});
test('Mislukte accountcontrole en offline status veroorzaken geen nieuwe upload',async()=>{
 const f=fixture(),b=await f.prepare();
 await f.planner.action('planConfirm',b);
 const j=f.all('submission')[0];j.waiting=false;j.remote='id';f.save('submission',j);
 f.deps.account.check=async()=>{throw Error('expired')};
 await f.start().tick();assert.match(f.all('submission')[0].status,/onbekend/);assert.equal(f.sent.length,0);
});
test('Herinnering gebruikt geen account of upload, wijzigen blokkeert een wachtende opdracht',async()=>{
 const f=fixture(),b=await f.prepare('tiktok',{...draft(),route:'reminder',account:''});
 await f.planner.action('planConfirm',b);
 await f.planner.action('planSave',{...b,d:{...b.d,caption:'aangepast'}});
 assert.equal(f.all('submission')[0].waiting,false);assert.equal(f.sent.length,0);
});
test('YouTube verzetten en annuleren vereisen externe bevestiging',async()=>{
 const f=fixture(),b=await f.prepare('youtube');
 await f.planner.action('planConfirm',b);
 const j=f.all('submission')[0];j.remote='video';j.running=false;f.deps.active.clear();f.save('submission',j);
 let remote={privacyStatus:'private',publishAt:new Date(j.at).toISOString()};
 f.deps.call=async(url,o)=>{
  if(o.method==='PUT')remote=JSON.parse(o.body).status;
  return {body:{items:[{snippet:{channelId:'a'},status:remote}]}};
 };
 const worker=f.start(),local=Time.local(j.at+3600000);
 await worker.action('planMove',{jobId:j.id,previous:j.at,hash:j.hash,local,confirm:true});
 assert.equal(f.all('submission')[0].status,'Gepland bij YouTube');
 f.save('source',{id:'src',media:{width:640,height:360}});
 const at=f.get(j.id,'submission').at;
 await assert.rejects(worker.action('planMove',{jobId:j.id,previous:at,hash:j.hash,
  local:Time.local(at+3600000),confirm:true}),/640 × 360/);
 await worker.action('planCancel',{jobId:j.id});assert.match(f.all('submission')[0].status,/privé bevestigd/);
 assert.equal(reconcile(j,{status:{privacyStatus:'public',uploadStatus:'processed'}}),'Gepubliceerd');
});
test('YouTube gaat altijd eerst privé en verwerpt een verlopen tijd vóór de eerste byte',async()=>{
 const j={at:Date.now()+10000},c=new AbortController();
 let calls=0;
 await assert.rejects(transfer('youtube','mock',Buffer.alloc(10),{...draft(),synthetic:false,paid:false},j,()=>{},c.signal,async(url,o)=>{
  const s=JSON.parse(o.body).status;
  assert.equal(s.privacyStatus,'private');assert.equal(s.publishAt,undefined);
  j.at=Date.now()-1;return {headers:new Headers({location:'https://www.googleapis.com/test'})};
 },async()=>{calls++}),/verstreken/);
 assert.equal(calls,0);
});
for(const [change,name] of [
 ['none','Lokale HTTP-keten verifieert privé-upload, planning en afzonderlijk TikTok-resultaat'],
 ['draft','Herstelde concepttekst geeft een gewijzigde upload geen nieuwe planningsgoedkeuring'],
 ['source','YouTube blijft privé als de bronmeting tijdens upload wijzigt']
])test(name,async t=>{
 const express=require('express'),app=express(),fs=require('node:fs'),path=require('node:path');
 const {register}=require('../lib/publish');
 const DATA=path.resolve('test-output','plan-'+require('node:crypto').randomUUID());
 fs.mkdirSync(path.join(DATA,'exports'),{recursive:true});
 fs.writeFileSync(path.join(DATA,'exports','test.mp4'),'fixture');
 const f=fixture(),steps=[];
 f.save('clip',{...f.get('video','clip'),start:0,end:20,captions:[],sourceId:'src'});
 f.save('source',{id:'src',name:'Test',platform:'Local',media});
 t.after(()=>fs.rmSync(DATA,{recursive:true,force:true}));
 let remote,youtubeDraft;
 app.use(express.json());
 require('../lib/preflight').register(app,{...f.deps,DATA,media:{probe:async()=>({...media,audio:true})},overlay:{inspect:async()=>[]}});
 register(app,{...f.deps,port:0,DATA,probe:async()=>media,
  call:async(url,o)=>{
   if(url.includes('uploadType')){
    const data=JSON.parse(o.body);steps.push('privé');
    assert.equal(data.status.privacyStatus,'private');assert.equal(data.status.publishAt,undefined);
    assert.deepEqual(data.snippet.tags,['test','voorbeeld']);
    return {headers:new Headers({location:'https://www.googleapis.com/example'})};
   }
   if(url.includes('/inbox/'))throw Object.assign(Error('offline'),{rejected:true});
   if(o.method==='PUT'){steps.push('plannen');remote=JSON.parse(o.body).status;return {body:{}}}
   steps.push('lezen');return {body:{items:[{snippet:{channelId:'a'},status:remote}]}};
  },
  put:async()=>{
   if(change==='source')f.save('source',{id:'src',media:{width:640,height:360}});
   if(change==='draft'){
    const b=youtubeDraft;
    const {version}=await send('planSave',{...b,d:{...b.d,title:'Gewijzigd tijdens upload'}});
    await send('planSave',{...b,version});
   }
   remote={privacyStatus:'private'};
   return Response.json({id:'remote',snippet:{channelId:'a'},status:remote});
  }
 });
 const server=app.listen(0,'127.0.0.1');await require('events').once(server,'listening');
 t.after(()=>server.close());
 const origin='http://127.0.0.1:'+server.address().port;
 const send=async(a,data={})=>{
  const r=await fetch(origin+'/api/publishing/'+a,{method:'POST',headers:{origin,'Content-Type':'application/json'},body:JSON.stringify({id:'video',...data})});
  const result=await r.json();assert.ok(r.ok,result.error);return result;
 };
 const {key}=await send('preview');
 for(const p of change==='source'?['youtube']:['youtube','tiktok']){
  const b={key,p,version:0,d:{...draft(),mode:p==='youtube'?'later':'now'}};
  Object.assign(b,await send('planSave',b));
  if(p==='youtube')youtubeDraft=b;
  else{
   await assert.rejects(send('planReview',b),/Controleer eerst/);
   const endpoint=origin+'/api/preflight/video';
   const report=(await (await fetch(endpoint)).json()).reports.tiktok;
   const items=report.checks.map(q=>({id:q.id,state:'checked',note:'Test',start:null,end:null,
    ...(q.id==='feed'?{platformCheck:'unavailable'}:{}),...(q.id==='contribution'?{basis:'own'}:{}),...(q.id==='disclosure'?{disclosure:{music:'no',media:'no',label:'no'}}:{})}));
   const verify=await fetch(endpoint,{method:'POST',headers:{origin,'Content-Type':'application/json'},
    body:JSON.stringify({platform:p,key:report.key,previousId:null,items})});
   const saved=await verify.json();assert.ok(verify.ok,saved.error);assert.equal(saved.tiktokHold,'');
  }
  const {ticket}=await send('planReview',b);
  assert.equal((await send('planSave',b)).version,b.version);
  await send('planConfirm',{...b,ticket,confirm:true});
 }
 for(let i=0;i<50&&f.all('submission').some(j=>j.running);i++)await new Promise(r=>setTimeout(r,10));
 const rows=(await send('planList')).jobs;
 assert.deepEqual(steps,change==='none'?['privé','lezen','plannen','lezen']:['privé','lezen']);
 const youtube=rows.find(j=>j.platform==='youtube');
 if(change==='source'){
  assert.match(youtube.status,/640 × 360/);
  assert.deepEqual(remote,{privacyStatus:'private'});
  return;
 }
 if(change==='draft')assert.match(youtube.status,/Concept gewijzigd/);
 else assert.equal(youtube.status,'Gepland bij YouTube');
 assert.match(rows.find(j=>j.platform==='tiktok').status,/niet verzonden/);
 assert.equal(JSON.stringify(rows).includes('mock'),false);
});
