'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const {questions,answers,register}=require('../lib/preflight');

const item=(id,extra={})=>({id,state:'unknown',note:'',start:null,end:null,...extra});
const choices={footage:'licensed',sound:'own',music:'missing'};
const consent=item('rights',{state:'checked',note:'Source agreement reviewed. Music still unresolved.',youtubeRights:choices});
const claim=youtubeClaim=>item('shorts',{youtubeClaim});
const checked=(items,platform='youtube')=>answers(items,questions(platform,43),43);
const bad=items=>assert.throws(()=>checked(items),e=>e.status===400);

test('YouTube separates footage, voices and music rights from claim effects, technical audio and disclosure',()=>{
 const legacy=[item('rights',{state:'checked',note:'Earlier notes'}),item('shorts',{state:'checked'})];
 assert.deepEqual(checked(legacy),legacy);
 assert.deepEqual(checked([item('rights',{youtubeRights:{}})])[0].youtubeRights,
  {footage:'unknown',sound:'unknown',music:'unknown'});
 for(const effect of ['unknown','checking','none','unresolved','noVisibilityImpact','regional','blocked']){
  const items=[consent,claim(effect),item('audio',{state:'checked'}),item('disclosure',{disclosure:{music:'no',media:'no',label:'no'}})];
  assert.deepEqual(checked(items),items);
 }
 for(const music of ['absent','licensed','own','missing']){
  const entry={...consent,youtubeRights:{footage:'own',sound:'absent',music}};
  assert.deepEqual(checked([entry]),[entry]);
 }
 bad([{...consent,youtubeRights:{music:'own'}}]);
 bad([{...consent,note:'  '}]);
 bad([{...claim('unknown'),state:'checked'}]);
});

test('Reject foreign, misplaced or invented review states rather than inferring authorization',()=>{
 for(const platform of ['instagram','tiktok']){
  assert.throws(()=>checked([consent],platform),e=>e.status===400);
  assert.throws(()=>checked([item('audio',{youtubeClaim:'blocked'})],platform),e=>e.status===400);
 }
 for(const id of ['audio','disclosure','rights','contribution'])bad([item(id,{youtubeClaim:'noVisibilityImpact'})]);
 for(const id of ['audio','disclosure','shorts','contribution'])bad([item(id,{youtubeRights:choices})]);
 for(const youtubeRights of [null,[],true,{music:'__proto__'},{sound:'toString'},{footage:'absent'},{music:'approved'},
   {music:true},{music:null},{own:'yes'}])bad([item('rights',{youtubeRights})]);
 for(const value of [false,null,{},[],'__proto__','authorized','approved','eligible'])bad([claim(value)]);
});

async function fixture(t){
 const DATA=await fs.mkdtemp(path.join(os.tmpdir(),'cv-platform-preflight-'));
 t.after(()=>fs.rm(DATA,{force:true,recursive:true}));
 await fs.mkdir(path.join(DATA,'exports'));
 const file=path.join(DATA,'exports','version.mp4');
 await fs.writeFile(file,'synthetic reviewed version');
 const clip={id:'a',sourceId:'src',revision:4,start:0,end:43,export:{file:'version.mp4',revision:4},
  layers:[{kind:'sound',at:2,duration:20,credit:'Chosen music',volume:.45,cleared:true}]};
 const db={clip:[clip],source:[{id:'src',creator:'Artist'}],preflight:[],publicationDraft:[],planDraft:[],submission:[],evidence:[]};
 const all=k=>structuredClone(db[k]||[]);
 const app={get:(_,h)=>app.read=h,post:(_,h)=>app.write=h};
 register(app,{DATA,all,get:(id,k)=>all(k).find(row=>row.id===id),save:(k,row)=>{
  assert.equal(k,'preflight');
  db.preflight.push(structuredClone(row));
 },media:{probe:async()=>({duration:43,width:360,height:640,audio:true})},overlay:{inspect:async()=>[]}});
 async function request(body,expected=200){
  let status=200,result;
  await app[body?'write':'read']({params:{id:'a'},body,is:()=>true},
   {set(){},status(s){status=s;return this},json(x){result=x}});
  assert.equal(status,expected,result?.error);
  return result;
 }
 const save=(platform,report,items,code)=>request({platform,key:report.key,previousId:report.current?.id??null,items},code);
 return {db,request,save,file};
}

test('Same rendered MP4, three sets of choices. A reported block cannot alter or stop TikTok or Instagram',async t=>{
 const {db,request,save,file}=await fixture(t);
 const original=structuredClone(db.clip);
 const {reports,findings}=await request();
 assert.ok(findings.some(f=>f.check==='rights'&&f.text.includes('Chosen music')));
 assert.equal(reports.youtube.current,null);
 const disclosure=music=>item('disclosure',{disclosure:{music,media:'no',label:'unknown'}});
 const youtube=[consent,claim('noVisibilityImpact'),disclosure('yes')];
 const first=await save('youtube',reports.youtube,youtube);
 for(const platform of ['tiktok','instagram']){
  assert.equal(reports[platform].youtubeReview,undefined);
  assert.deepEqual((await request()).reports[platform],reports[platform]);
  await save(platform,reports[platform],[consent],400);
  await save(platform,reports.youtube,[item('rights')],409);
  await save(platform,reports[platform],[item('rights',{note:platform}),disclosure(platform==='instagram'?'unknown':'no')]);
 }
 const before=(await request()).reports;
 assert.deepEqual(before.youtube.current,first);
 const blocked=await save('youtube',before.youtube,[consent,claim('blocked'),disclosure('yes')]);
 assert.equal(blocked.items[1].youtubeClaim,'blocked');
 const after=(await request()).reports;
 for(const platform of ['tiktok','instagram']){
  assert.deepEqual(after[platform],before[platform]);
  await save(platform,before[platform],before[platform].current.items);
 }
 assert.deepEqual((await request()).reports.youtube.current,blocked);
 assert.deepEqual(db.clip,original);
 for(const key of ['planDraft','publicationDraft','submission','evidence'])assert.deepEqual(db[key],[]);
 assert.equal(await fs.readFile(file,'utf8'),'synthetic reviewed version');
 await fs.writeFile(file,'different synthetic version');
 const changed=(await request()).reports;
 for(const r of Object.values(changed))assert.equal(r.current,null);
 assert.deepEqual(changed.youtube.history.map(x=>x.items[1].youtubeClaim),['blocked','noVisibilityImpact']);
 await save('youtube',after.youtube,youtube,409);
});

test('YouTube-only draft text and labels cannot invalidate a TikTok review or enter a Reel',async t=>{
 const {db,request,save}=await fixture(t);
 const {reports}=await request();
 const entry=await save('tiktok',reports.tiktok,[item('rights',{note:'Local TikTok text'})]);
 const d={youtube:'A',synthetic:true,title:'Only for YouTube',description:'Voice recording',hashtags:'#YouTube'};
 db.publicationDraft.push({id:'publication-a',d});
 const now=(await request()).reports;
 assert.equal(now.tiktok.current.id,entry.id);
 assert.equal(now.tiktok.draft,'');
 assert.equal(now.tiktok.key,reports.tiktok.key);
 assert.equal(now.youtube.draft,'Only for YouTube\nVoice recording\n#YouTube');
 assert.equal(now.youtube.plannedLabel,null);
 assert.deepEqual(now.instagram,reports.instagram);
 d.youtube='';
 assert.deepEqual((await request()).reports.tiktok,now.tiktok);
 d.youtube='A';
 Object.assign(d,{tiktok:'B',caption:'Shared caption',hashtags:'#common'});
 const shared=(await request()).reports;
 assert.equal(shared.tiktok.draft,'Shared caption\n#common');
 const current=await save('tiktok',shared.tiktok,[item('audio',{state:'checked'})]);
 Object.assign(d,{youtube:'another',title:'New YouTube title',description:'New YouTube description',synthetic:false,privacy:'private'});
 const updated=(await request()).reports;
 assert.deepEqual(updated.tiktok.current,current);
 assert.notEqual(updated.youtube.key,shared.youtube.key);
 assert.deepEqual(updated.instagram,reports.instagram);
 db.planDraft.push({id:'plan-a-youtube',d:{synthetic:'yes',caption:'Separate YouTube plan'}});
 assert.deepEqual((await request()).reports.tiktok,updated.tiktok);
});

test('An exact old shared key can retain an earlier note with identical visible text',async t=>{
 const {db,request,save}=await fixture(t);
 const {hash}=await request();
 const key=createHash('sha256').update(JSON.stringify(['a',4,'version.mp4',hash])).digest('hex');
 const d={caption:'The same caption',synthetic:false};
 db.planDraft.push({id:'plan-a-tiktok',key,d});
 const prior=await save('tiktok',(await request()).reports.tiktok,[item('rights',{note:'Earlier notes'})]);
 db.planDraft=[];
 db.publicationDraft.push({id:'publication-a',d});
 const scoped=(await request()).reports.tiktok;
 assert.notEqual(scoped.key,prior.key);
 assert.deepEqual(scoped.current,prior);
 const updated=await save('tiktok',scoped,prior.items);
 d.synthetic=true;
 assert.deepEqual((await request()).reports.tiktok.current,updated);
 d.caption='A changed caption';
 assert.equal((await request()).reports.tiktok.current,null);
});
