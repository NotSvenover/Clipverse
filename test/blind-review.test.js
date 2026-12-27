'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const {register}=require('../lib/blind-review');
function fixture(t){
 const DATA=fs.mkdtempSync(path.join(os.tmpdir(),'cv-pair-'));
 const dir=path.join(DATA,'exports');fs.mkdirSync(dir);
 const db=new DatabaseSync(':memory:');
 db.exec('CREATE TABLE records(id TEXT PRIMARY KEY,kind TEXT,body TEXT)');
 const get=(id,kind)=>JSON.parse(db.prepare('SELECT body FROM records WHERE id=? AND kind=?').get(id,kind)?.body||'null');
 const save=(kind,o)=>db.prepare('INSERT OR REPLACE INTO records VALUES (?,?,?)').run(o.id,kind,JSON.stringify(o));
 const all=kind=>db.prepare('SELECT body FROM records WHERE kind=?').all(kind).map(r=>JSON.parse(r.body));
 const clips=['first','second'].map(id=>({id,revision:1}));
 const files=[];
 for(const c of clips){
  const file=c.id+'.mp4';
  files.push(path.join(dir,file));
  fs.writeFileSync(files.at(-1),c.id);
  save('clip',{...c,title:'Sensitive title',sourceId:'event',start:0,end:30,export:{file,revision:1}});
 }
 t.after(()=>{db.close();for(const f of files)if(fs.existsSync(f))fs.unlinkSync(f);fs.rmdirSync(dir);fs.rmdirSync(DATA)});
 const handlers={};
 const startApp=()=>register({post:(route,fn)=>handlers[route]=fn},{get,save,all,DATA});
 startApp();
 function call(route,body){
  const response={statusCode:200,set(){},status(s){this.statusCode=s;return this},json(out){this.out=out}};
  handlers['/api/blind-review/'+route]({body,is:()=>true},response);
  return [response.statusCode,response.out];
 }
 const start=(items=clips)=>call('start',{clips:items});
 const opening=(token,choice,watched=[true,true])=>call('opening',{token,choice,watched,clipId:'fake'});
 const submit=(token,extra={})=>call('save',{token,outcome:'neither',dimension:'context',seenBefore:'no',sameEvent:true,
  checks:[{opening:true,ending:true,missing:'setup',meaningChanged:'unclear'},{opening:true,ending:true,missing:'reaction',meaningChanged:'no'}],...extra});
 const edit=(patch,id='second')=>save('clip',{...get(id,'clip'),...patch});
 return {clips,files,edit,all,start,opening,submit,startApp};
}
test('Only distinct current exports sharing actual retained footage can be paired',t=>{
 const {start,edit,clips,files}=fixture(t);
 assert.equal(start([])[0],400);
 assert.equal(start([clips[0],clips[0]])[0],400);
 assert.equal(start([clips[0],null])[0],409);
 edit({sourceId:'other'});assert.equal(start()[0],400);
 edit({sourceId:'event',start:30,end:50});assert.equal(start()[0],400);
 edit({start:29});assert.equal(start()[0],200);
 edit({export:{file:'first.mp4',revision:1}});assert.equal(start()[0],400);
 edit({export:{file:'second.mp4',revision:1},trashedAt:'today'});assert.equal(start()[0],409);
 edit({trashedAt:null,revision:2});assert.equal(start()[0],409);
 edit({revision:1});fs.unlinkSync(files[1]);assert.equal(start()[0],409);
});
test('Reject stale review after revision, source edit, unlink or replacement in place',t=>{
 const {start,submit,edit,all,files}=fixture(t);
 const {token}=start()[1];
 edit({revision:2});assert.equal(submit(token)[0],409);
 edit({revision:1,start:1});assert.equal(submit(token)[0],409);
 edit({start:0});fs.appendFileSync(files[1],'replacement');assert.equal(submit(token)[0],409);
 fs.unlinkSync(files[1]);assert.equal(submit(token)[0],409);
 assert.deepEqual(all('blind-review'),[]);
});
test('Require both starts and endings, missing material, meaning and event confirmation',t=>{
 const {start,submit,all}=fixture(t);
 const {token}=start()[1];
 const ok={opening:true,ending:true,missing:'none',meaningChanged:'no'};
 for(const patch of [{sameEvent:false},{dimension:'invalid'},{checks:[]},{checks:[null,ok]},
  {checks:[ok,{...ok,opening:false}]},{checks:[{...ok,ending:false},ok]},
  {checks:[ok,{...ok,missing:''}]},{checks:[ok,{...ok,meaningChanged:null}]},
  {outcome:'undecided'},{seenBefore:null},{note:'x'.repeat(501)}])assert.equal(submit(token,patch)[0],400);
 assert.deepEqual(all('blind-review'),[]);
});
for(const outcome of ['A','B','neither','tie'])test('Pin randomized order and store one private result for '+outcome,t=>{
 const {start,submit,all,clips,startApp}=fixture(t);
 const [s,{token,urls,...rest}]=start();
 assert.equal(s,200);assert.deepEqual(rest,{});
 const order=urls.map(url=>url.split('/').at(-2));
 assert.deepEqual([...order].sort(),['first','second']);
 const other=start([...clips].reverse())[1];
 const [code,result]=submit(token,{outcome,note:'  checked  ',winner:'fake'});
 assert.equal(code,200);assert.equal(result.pairs,1);assert.equal(result.sources,1);
 assert.equal(result.review.note,'checked');
 assert.equal(Object.hasOwn(result.review,'firstImpression'),false);
 assert.deepEqual(result.review.ids,order);
 assert.equal(submit(token)[0],409);assert.equal(submit(other.token)[0],409);
 startApp();assert.deepEqual(start([...clips].reverse())[1],result);
 const rows=all('blind-review');
 assert.equal(rows.length,1);
 assert.equal(rows[0].winner,({A:order[0],B:order[1]})[outcome]??null);
 assert.deepEqual(rows[0].clips.map(c=>c.stamp),urls.map(u=>u.split('/').at(-1)));
 assert.ok(!JSON.stringify(rows).includes('Sensitive title'));
 for(const k of ['evidence','evidence-review','metric','growth','job','submission'])assert.deepEqual(all(k),[]);
});

test('An overlapping source envelope cannot hide a deleted interval',t=>{
 const {start,edit}=fixture(t);
 edit({segments:[{start:0,end:4},{start:26,end:30}]},'first');
 edit({start:4,end:26});
 assert.equal(start()[0],400);
 edit({start:3,end:26});assert.equal(start()[0],200);
});

for(const choice of ['A','B','both','neither'])test('Keep the first impression separate from the final verdict · '+choice,t=>{
 const {start,opening,submit,startApp,all,clips}=fixture(t);
 const {token,urls}=start()[1];
 const order=urls.map(u=>u.split('/').at(-2));
 const other=start([...clips].reverse())[1];
 assert.deepEqual(opening(token,choice),[200,{ok:true}]);
 assert.equal(opening(token,'A')[0],409);
 assert.equal(opening(other.token,'B')[0],409);
 const later=start()[1];
 assert.equal(later.openingUnavailable,true);
 assert.ok(!JSON.stringify(later).includes('firstImpression'));
 assert.equal(submit(token,{sameEvent:false})[0],400);
 assert.equal(submit(token,{checks:[]})[0],400);
 assert.deepEqual(all('blind-review'),[]);
 const outcome=choice==='A'?'B':'A';
 const [code,result]=submit(token,{outcome,firstImpression:{choice:'tampered',clipId:'fake'}});
 assert.equal(code,200);
 const [row]=all('blind-review');
 assert.equal(result.pairs,1);
 assert.equal(row.winner,order[outcome==='A'?0:1]);
 assert.deepEqual(row.firstImpression,{choice,clipId:({A:order[0],B:order[1]})[choice]??null});
 assert.deepEqual(result.review.firstImpression,row.firstImpression);
 assert.deepEqual(result.review.ids,order);
 assert.equal(submit(other.token)[0],409);
 assert.equal(opening(later.token,'skip')[0],409);
 startApp();
 assert.deepEqual(start([...clips].reverse())[1],result);
 for(const k of ['evidence','evidence-review','metric','growth','job','submission','opening'])assert.deepEqual(all(k),[]);
});

test('Watching full footage excludes a late opening vote across tabs and reopened pairs',t=>{
 const {start,opening,submit,clips,all}=fixture(t);
 const a=start()[1],b=start([...clips].reverse())[1];
 assert.equal(opening(a.token,'skip',[])[0],200);
 assert.equal(opening(b.token,'A')[0],409);
 assert.equal(start()[1].openingUnavailable,true);
 assert.equal(submit(b.token,{outcome:'tie',firstImpression:{choice:'A'}})[0],200);
 const [row]=all('blind-review');
 assert.equal(row.winner,null);
 assert.equal(Object.hasOwn(row,'firstImpression'),false);
});

test('No first impression crosses a different order, stale export or expired in-memory session',t=>{
 const {start,opening,submit,all}=fixture(t);
 const a=start()[1],b=start()[1];
 assert.equal(opening(a.token,'both')[0],200);
 assert.equal(submit(b.token)[1].review.firstImpression,undefined);
 assert.equal(submit(a.token)[0],409);
 assert.equal(all('blind-review').length,1);
 const f=fixture(t),id=f.start()[1].token;
 for(const value of [undefined,null,{},'tie','a','',0])assert.equal(f.opening(id,value)[0],400);
 for(const watched of [[true,false],[false,true],[1,1],[true,true,true],null,{}])assert.equal(f.opening(id,'both',watched)[0],400);
 f.edit({revision:2});
 assert.equal(f.opening(id,'neither')[0],409);
 f.edit({revision:1});
 assert.equal(f.opening(id,'A')[0],200);
 f.startApp();
 assert.equal(f.submit(id)[0],409);
 assert.equal(f.opening(id,'skip')[0],409);
 assert.deepEqual(f.all('blind-review'),[]);
});
