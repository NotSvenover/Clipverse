'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const {register,questions,answers}=require('../lib/preflight');

const checks=questions('youtube',20);
const empty={id:'contribution',state:'unknown',note:'',start:null,end:null};
const checked={...empty,state:'checked',note:'De belofte staat naast de afloop.',start:4,end:10};
const review=(item,previous)=>answers([item],checks,20,previous)[0];
const bad=fn=>assert.throws(fn,error=>error.status===400);

test('Shorts originality is a human observation on the existing contribution item',()=>{
 assert.equal(checks.filter(q=>q.id==='contribution').length,1);
 assert.deepEqual(review(empty),{...empty,originality:'unknown'});
 for(const originality of ['own','editorial','surface']){
  const item={...checked,originality};
  assert.deepEqual(review({...item,eligible:true,rights:'yes',score:99}),item);
  assert.deepEqual(review({...empty,originality}),{...empty,originality});
  bad(()=>review({...item,note:' '}));
 }
 for(const originality of [null,undefined,'unknown','eligible','copyright','toString','__proto__',[],{},false])
  bad(()=>review({...checked,originality}));
 bad(()=>review({...empty,originality:null}));
 bad(()=>review({...empty,originality:'surface',state:'concern',note:'Herstel de context.'}));
 assert.equal(review({...checked,originality:'unknown',state:'concern'}).state,'concern');
});

test('Rights, Content ID checks and other platforms cannot attest originality for a Short',()=>{
 for(const id of ['rights','shorts','disclosure'])bad(()=>review({...empty,id,originality:'own'}));
 const rights={...checked,id:'rights'};
 const items=answers([rights,{...empty,id:'shorts',state:'checked'},empty],checks,20);
 assert.equal(items[2].originality,'unknown');
 for(const destination of ['tiktok','instagram']){
  const list=questions(destination,20);
  assert.deepEqual(answers([checked],list,20),[checked]);
  bad(()=>answers([{...checked,originality:'editorial'}],list,20));
 }
});

test('Only an unchanged earlier checked note may stay uncategorized',()=>{
 assert.deepEqual(review(checked,[checked]),checked);
 for(const edit of [{note:'Nieuwe uitleg'},{start:1},{end:11},{originality:'unknown'}])
  bad(()=>review({...checked,...edit},[checked]));
 bad(()=>review(checked,[{...checked,originality:'own'}]));
 bad(()=>review(checked,[{...checked,state:'unknown'}]));
 assert.equal(review({...checked,originality:'editorial'},[checked]).originality,'editorial');
});

test('Shorts review survives unrelated edits, keeps legacy notes and stays bound to its draft and MP4',async t=>{
 const DATA=await fs.mkdtemp(path.join(os.tmpdir(),'cv-originality-'));
 t.after(()=>fs.rm(DATA,{force:true,recursive:true}));
 await fs.mkdir(path.join(DATA,'exports'));
 const file=path.join(DATA,'exports','sample.mp4');
 await fs.writeFile(file,'synthetic bytes only');
 const clip={id:'sample',revision:2,sourceId:'src',start:1,end:21,export:{file:'sample.mp4',revision:2}};
 const db={clip:[clip],source:[{id:'src',creator:'Artist'}],preflight:[],planDraft:[],submission:[]};
 const all=kind=>structuredClone(db[kind]||[]);
 const app={get:(_,handler)=>app.read=handler,post:(_,handler)=>app.write=handler};
 register(app,{DATA,all,get:(id,kind)=>all(kind).find(row=>row.id===id),save:(kind,row)=>{
  assert.equal(kind,'preflight');
  db.preflight.push(structuredClone(row));
 },media:{probe:async()=>({duration:20,width:360,height:640,audio:true})},overlay:{inspect:async()=>[]}});
 async function request(body,expected=200){
  let status=200,result;
  await app[body?'write':'read']({params:{id:clip.id},body,is:()=>true},
   {set(){},status(s){status=s;return this},json(value){result=value}});
  assert.equal(status,expected,result?.error);
  return result;
 }
 const {reports}=await request();
 assert.deepEqual(Object.keys(reports.youtube.originality),['unknown','own','editorial','surface']);
 assert.equal(reports.youtube.current,null);
 assert.equal(reports.tiktok.originality,undefined);
 assert.equal(reports.instagram.originality,undefined);
 const key=reports.youtube.key;
 const body={platform:'youtube',key,previousId:null,items:[checked]};
 await request(body,400);
 db.preflight.push({id:'older',platform:'youtube',clipId:clip.id,revision:2,key,created:'2025-01-01',items:[checked]});
 const prior=(await request()).reports.youtube.current;
 assert.deepEqual(prior.items,[checked]);
 const next=await request({...body,previousId:prior.id,items:[checked,{...empty,id:'audio',state:'checked'}]});
 assert.deepEqual(next.items[0],checked);
 const edit={...body,previousId:next.id,items:[{...checked,originality:'editorial'}]};
 const saved=await request(edit);
 await request(edit,409);
 const loaded=(await request()).reports;
 assert.deepEqual(loaded.youtube.current.items,edit.items);
 assert.equal(loaded.youtube.current.id,saved.id);
 assert.equal(loaded.youtube.history.at(-1).id,prior.id);
 for(const destination of ['tiktok','instagram']){
  assert.equal(loaded[destination].current,null);
  assert.equal(loaded[destination].key,reports[destination].key);
 }
 db.planDraft.push({id:'plan-sample-youtube',d:{caption:'New copy'}});
 assert.equal((await request()).reports.youtube.current,null);
 await request({...edit,previousId:saved.id},409);
 db.planDraft=[];
 await fs.writeFile(file,'synthetic bytes edit');
 const after=(await request()).reports.youtube;
 assert.equal(after.current,null);
 assert.equal(after.history[0].items[0].originality,'editorial');
 await request({...edit,previousId:saved.id},409);
 assert.equal(db.preflight.length,3);
 assert.deepEqual(db.submission,[]);
});
