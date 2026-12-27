'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const fs=require('node:fs'),vm=require('node:vm');
const {reader}=require('../lib/local-transcript');

const source={id:'video',media:{duration:800},sha256:'media'};
function fixture(t){
 const db=new DatabaseSync(':memory:');
 t.after(()=>db.close());
 db.exec('CREATE TABLE records(id TEXT PRIMARY KEY,kind TEXT NOT NULL,body TEXT NOT NULL)');
 const reads=[];
 const save=(kind,row)=>db.prepare('INSERT OR REPLACE INTO records VALUES (?,?,?)').run(row.id,kind,JSON.stringify(row));
 function get(id,kind){
  reads.push([kind,id]);
  const found=db.prepare('SELECT body FROM records WHERE kind=? AND id=?').get(kind,id);
  return found&&JSON.parse(found.body);
 }
 function pass(id,offset,positions,options={}){
  const job={id,sourceId:source.id,status:offset===800?'done':'cancelled',analysisSource:'video:media',
   analysisSeconds:offset,totalAnalysisSeconds:800,created:'2025-01-01',...options};
  const blocks=positions.map(start=>({id:id+'-transcript-'+start,offset:start,jobId:id,sourceId:job.sourceId,
   segments:[{start:start+31,end:start+34,text:id+' '+start,words:[{text:'sample',start:start+31,end:start+32}]}]}));
  job.checkpoint={offset,transcriptCount:blocks.length,transcriptEnd:blocks.at(-1)?.segments[0].end||0};
  save('job',job);
  for(const block of blocks)save('transcript',block);
  return {job,blocks};
 }
 return {db,get,save,pass,reads,read:s=>reader(db,get)(s||source)};
}

test('a later failed pass cannot displace an intact completed scan, including silent windows',t=>{
 const x=fixture(t);
 const full=x.pass('first',800,[0,150,450,600]);
 x.pass('second',300,[0,150],{status:'failed',updated:'2025-02-01'});
 const rows=x.read();
 assert.deepEqual(rows.map(row=>row.text),['first 0','first 150','first 450','first 600']);
 assert.deepEqual(rows[0].transcriptOrigin,{jobId:'first',scanSeconds:800,scanComplete:true});
 assert.equal(rows.at(-1).end,634);
 assert.deepEqual(rows.map(({transcriptOrigin,...cue})=>cue),full.blocks.flatMap(b=>b.segments));
 assert.equal(x.reads.filter(([kind])=>kind==='transcript').length,4);
 assert.equal(x.get(full.blocks[0].id,'transcript').segments[0].transcriptOrigin,undefined);
});

test('a single partial run retains its own cue times, even past the durable resume offset',t=>{
 const x=fixture(t);
 const {job,blocks}=x.pass('longer',300,[0,150]);
 blocks[1].segments[0].end=job.checkpoint.transcriptEnd=389.5;
 x.save('job',job);x.save('transcript',blocks[1]);
 x.save('transcript',{...blocks[1],id:'longer-transcript-300',offset:300});
 x.pass('recent',150,[0],{updated:'2025-02-01'});
 const rows=x.read();
 assert.deepEqual(rows.map(row=>row.text),['longer 0','longer 150']);
 assert.equal(rows.at(-1).end,389.5);
 assert.deepEqual(rows[1].transcriptOrigin,{jobId:'longer',scanSeconds:300,scanComplete:false});
 assert.ok(!x.reads.some(([,id])=>id==='longer-transcript-300'));
});

test('job timestamps settle ties independently of insertion order, including replaced rows',t=>{
 const x=fixture(t);
 x.pass('newer',800,[0,150],{updated:'2025-01-02'});
 const old=x.pass('older',800,[0,150]);
 x.save('transcript',old.blocks[0]);
 assert.equal(x.read()[0].transcriptOrigin.jobId,'newer');
 old.job.updated='2025-01-03';
 x.save('job',old.job);
 assert.equal(x.read()[0].transcriptOrigin.jobId,'older');
});

test('corrupt, incomplete or misattributed runs are skipped without combining their rows',t=>{
 const x=fixture(t);
 x.pass('partial',150,[0]);
 const invalid=[
  (job,block)=>{block.jobId='partial'},
  (job,block)=>{block.sourceId='other'},
  (job,block)=>{block.offset=450},
  (job,block)=>{block.segments[0].end=820},
  (job,block)=>{block.segments[0].start=-1},
  (job,block)=>{block.segments=[]},
  job=>{job.analysisSource='video:changed'},
  job=>{job.totalAnalysisSeconds=810},
  job=>{job.checkpoint.transcriptEnd=710},
  job=>{job.checkpoint.transcriptCount++},
  job=>{job.analysisSeconds=450},
  job=>{job.checkpoint=null},
 ];
 for(const change of invalid){
  const {job,blocks}=x.pass('full',800,[0,150]);
  change(job,blocks[0]);
  x.save('job',job);x.save('transcript',blocks[0]);
  assert.deepEqual(x.read().map(c=>c.text),['partial 0']);
 }
 assert.deepEqual(x.read({...source,sha256:'replacement'}),[]);
});

test('a batch reads its catalog once, skips unrelated words, and does not infer a job from an orphan key',t=>{
 const x=fixture(t);
 const {blocks}=x.pass('legacy',300,[0,150],{analysisSource:undefined});
 x.pass('elsewhere',300,[0],{sourceId:'extra',analysisSource:'extra:media'});
 x.save('transcript',{...blocks[0],jobId:'absent',id:'absent-transcript-0'});
 let scans=0;
 const read=reader({prepare(sql){scans++;return x.db.prepare(sql)}},x.get);
 assert.equal(scans,0);
 assert.equal(read(source).length,2);
 assert.equal(read({...source,id:'unknown'}).length,0);
 assert.equal(scans,1);
 assert.equal(x.reads.filter(([kind])=>kind==='transcript').length,2);
});

test('one broken record cannot suppress a valid pass, but database failures stay visible',t=>{
 const x=fixture(t);
 x.pass('valid',300,[0,150]);
 x.pass('bad',800,[0,150]);
 x.db.prepare("UPDATE records SET body='{' WHERE id=?").run('bad-transcript-150');
 assert.equal(x.read()[0].transcriptOrigin.jobId,'valid');
 x.db.prepare("UPDATE records SET body='{' WHERE id=?").run('bad');
 assert.equal(x.read()[0].transcriptOrigin.jobId,'valid');
 assert.throws(()=>reader(x.db,()=>{throw Error('database closed')})(source),/database closed/);
});

test('local origin survives candidate selection and both editable platform variants',t=>{
 const x=fixture(t);
 const {job,blocks}=x.pass('scene',150,[0]);
 const cues=['This is her last chance to land it.','Come on, almost there!','She just made it!','Oh my god, that was close!']
  .map((text,i)=>({text,start:3*i,end:3*i+2}));
 blocks[0].segments=cues;
 job.checkpoint.transcriptCount=cues.length;
 job.checkpoint.transcriptEnd=cues.at(-1).end;
 x.save('job',job);x.save('transcript',blocks[0]);
 const rows=x.read();
 const [pick]=require('../lib/interest').indexed(rows,source,[]);
 assert.ok(pick);
 const platform=require('../lib/platform-edit');
 const draft=platform.build(source,pick.captions,{
  segments:[{start:pick.start,end:pick.end}],turn:{start:pick.peak},hooks:[pick.hook,pick.hook]},false);
 const versions=platform.variants(draft,rows);
 assert.equal(versions.length,2);
 for(const result of [pick,draft,...versions]){
  assert.ok(result.captions.length);
  for(const cue of result.captions)assert.deepEqual(cue.transcriptOrigin,{jobId:'scene',scanSeconds:150,scanComplete:false});
 }
});

test('localLines and the platform batch choose the same fallback, preserving cached and inline precedence',async t=>{
 const x=fixture(t);
 x.pass('complete',800,[0,150,450]);
 x.pass('rerun',150,[0]);
 const server=fs.readFileSync(require.resolve('../server.js'),'utf8');
 const script=server.slice(server.indexOf('function localLines('),server.indexOf('function comedyPicks('))+
  server.slice(server.indexOf('let selectingPairs='),server.indexOf("app.post('/api/clips/:id/platform-pair'"));
 const inline=[{text:'inline'}],cached=[{text:'platform'}];
 const sources=[source,{...source,id:'inline',transcript:inline},{...source,id:'external',url:'example',transcript:inline}]
  .map(s=>({...s,creator:'sample',file:'virtual'}));
 let entries,handler;
 const context={app:{post:(route,fn)=>{assert.equal(route,'/api/platform-batch');handler=fn}},
  db:x.db,get:x.get,all:kind=>{assert.ok(['source','clip'].includes(kind));return kind==='source'?sources:[]},
  newest:()=>0,fs:{existsSync:()=>true,readFileSync:()=>'{"events":[]}'},
  path:require('node:path'),captionCache:'virtual',ingest:{captionKey:()=>'example'},comedySource:{turns:()=>cached},
  require:name=>{
   if(name==='./lib/local-transcript')return {reader};
   assert.equal(name,'./lib/platform-edit');
   return {select:items=>{entries=items;return []},prepare:async()=>{}};
  },AbortSignal};
 vm.runInNewContext(script,context);
 const direct=context.localLines(source);
 await handler({body:{}},{json:()=>{},status:()=>assert.fail('unexpected route error')});
 assert.deepEqual(entries[0].rows,direct);
 assert.equal(direct[0].transcriptOrigin.jobId,'complete');
 assert.equal(entries[1].rows,inline);
 assert.equal(entries[2].rows,cached);
});
