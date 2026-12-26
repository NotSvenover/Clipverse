'use strict';
// Run separately with node test/render-recovery-e2e.js. No HTTP listener,
// production database, real channel, user media or process signalling.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {randomUUID,createHash}=require('node:crypto');
const {DatabaseSync}=require('node:sqlite');
const {spawnSync}=require('node:child_process');
const {setTimeout:wait}=require('node:timers/promises');
const root=path.join(__dirname,'..','test-output');
const digest=file=>createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const rows=(db,kind)=>db.prepare('SELECT body FROM records WHERE kind=?').all(kind).map(r=>JSON.parse(r.body));
function setup(api){
 const db=new DatabaseSync(path.join(api,'clipverse.sqlite'));
 db.exec('PRAGMA journal_mode=WAL; CREATE TABLE records(id TEXT PRIMARY KEY,kind TEXT NOT NULL,body TEXT NOT NULL)');
 const save=(kind,row)=>db.prepare('INSERT INTO records VALUES (?,?,?)').run(row.id,kind,JSON.stringify(row));
 save('settings',{id:'resource-settings',values:{mode:'eco',cpuThreads:1,gpu:false}});
 const source={id:randomUUID(),file:path.join(api,'uploads','source.mp4'),name:'Synthetic scene',
  signals:{audience:[{time:4,z:6}],hasChat:true},platform:'Lokaal',created:new Date().toISOString()};
 save('source',source);
 save('job',{id:randomUUID(),type:'analyze',sourceId:source.id,status:'queued',events:[],clipIds:[],
  options:{asr:false,duration:5,preset:'clean',selection:'1',threshold:0},created:source.created});
 db.close();
 return source;
}
async function worker(phase){
 const run=process.env.CLIPVERSE_TEST_RUN;
 assert.match(run,/^render-recovery-[a-f0-9-]{36}$/);
 assert.equal(process.env.CLIPVERSE_CPU_ONLY,'1');
 const api=path.join(root,run,'api');
 assert.ok(fs.existsSync(path.join(api,'clipverse.sqlite')));
 const media=require('../lib/media');
 const {db,recover}=require('../server');
 if(phase==='committed')require('../lib/delivery').complete=()=>process.exit(83);
 const render=media.render,rename=fs.renameSync;
 media.render=async(...args)=>{
  fs.appendFileSync(path.join(api,'encodes.log'),phase+'\n');
  const result=await render(...args);
  // FFmpeg has exited. The app has not validated or journalled the staged output.
  if(phase==='encoded')process.exit(81);
  return result;
 };
 fs.renameSync=function(from,to){
  const result=rename(from,to);
  // Crash after the actual rename but before the synchronous save('clip').
  if(phase==='published'&&path.dirname(to)===path.join(api,'exports')&&to.endsWith('.mp4'))process.exit(82);
  return result;
 };
 await recover();
 for(let i=0;i<600;i++){
  const [job]=rows(db,'job');
  if(job.status==='failed'||job.status==='cancelled')throw Error(job.error||job.status);
  if(job.status==='done'){
   assert.equal(phase,'recover','no crash boundary reached: '+JSON.stringify(job.events.slice(-4)));
   db.close();return;
  }
  await wait(50);
 }
 throw Error('Recovery did not finish in 30 seconds.');
}
async function trial(phase){
 const run='render-recovery-'+randomUUID();
 process.env.CLIPVERSE_TEST_RUN=run;
 process.env.CLIPVERSE_CPU_ONLY='1';
 const dir=path.join(root,run),api=path.join(dir,'api');
 fs.mkdirSync(root,{recursive:true});
 fs.mkdirSync(dir);
 fs.mkdirSync(path.join(api,'uploads'),{recursive:true});
 const source=setup(api);
 const media=require('../lib/media');
 media.configure({threads:()=>1});
 await media.run(['-f','lavfi','-i','testsrc2=size=160x90:rate=10:duration=8','-vf',"negate=enable='gte(t,4)'",'-c:v','libx264','-preset','ultrafast',source.file],undefined,undefined,undefined,undefined,true);
 const original=digest(source.file);
 function start(mode,status){
  const child=spawnSync(process.execPath,[__filename,'worker',mode],{cwd:path.join(__dirname,'..'),windowsHide:true,env:process.env,encoding:'utf8'});
  if(child.error)throw child.error;
  assert.equal(child.status,status,mode+' '+child.stderr+' '+child.stdout);
 }
 function snapshot(){
  const db=new DatabaseSync(path.join(api,'clipverse.sqlite'));
  try{
   assert.equal(db.prepare('PRAGMA quick_check').get().quick_check,'ok');
   const clips=rows(db,'clip'),jobs=rows(db,'job');
   assert.equal(clips.length,1);assert.equal(jobs.length,1);
   return {clip:clips[0],job:jobs[0]};
  }finally{db.close()}
 }
 start(phase,{encoded:81,published:82,committed:83}[phase]);
 const before=snapshot();
 assert.equal(before.job.status,'running');
 assert.equal(before.job.checkpoint,undefined);
 assert.equal(!!before.clip.export,phase==='committed');
 assert.equal(before.clip.analysisStages.length,1);
 assert.ok(!before.clip.export?.delivery);
 const video=path.join(api,'exports','clip-'+before.clip.id+'-1.mp4');
 assert.equal(fs.existsSync(video),phase!=='encoded');
 assert.equal(!!before.clip.analysisPending,phase==='published');
 const validated=phase!=='encoded'?digest(video):null;
 if(validated)assert.ok((await media.probe(video)).duration>=4.9);
 start('recover',0);
 const {job,clip}=snapshot();
 assert.equal(job.status,'done');
 assert.equal(job.checkpoint.offset,8);
 assert.deepEqual(job.clipIds,[before.clip.id]);
 assert.equal(clip.id,before.clip.id);
 assert.equal(clip.export.file,path.basename(video));
 assert.equal(clip.export.revision,1);
 assert.equal(clip.export.encoder,'libx264');
 assert.ok(!clip.analysisPending);
 assert.ok(!clip.analysisStages);
 assert.ok(clip.export.delivery);
 assert.equal(digest(source.file),original);
 if(validated)assert.equal(digest(video),validated);
 assert.deepEqual(fs.readdirSync(path.join(api,'exports')).filter(n=>n.endsWith('.mp4')),[path.basename(video)]);
 const encodes=fs.readFileSync(path.join(api,'encodes.log'),'utf8').trim().split('\n');
 assert.deepEqual(encodes,validated?[phase]:[phase,'recover']);
 const info=await media.probe(video);
 assert.ok(Math.abs(info.duration-(clip.end-clip.start))<.31);
 await media.run(['-xerror','-i',video,'-f','null','-']);
 const leftovers=fs.readdirSync(path.join(api,'tmp')).filter(n=>n.startsWith('render-'));
 assert.deepEqual(leftovers,[]);
 console.log({phase,duration:info.duration,encoder:clip.export.encoder,encodes,retainedStages:leftovers.length,delivered:!!clip.export.delivery});
 // This fresh, UUID-scoped fixture is the only directory owned by this test.
 assert.equal(path.dirname(dir),root);
 fs.rmSync(dir,{recursive:true,force:true});
}
async function safety(){
 const recovery=require('../lib/analysis-recovery');
 fs.mkdirSync(root,{recursive:true});
 const dir=fs.mkdtempSync(path.join(root,'render-guards-'));
 const tmp=path.join(dir,'tmp'),out=path.join(dir,'exports');
 fs.mkdirSync(tmp);fs.mkdirSync(out);
 const original=path.join(dir,'source.mp4');
 fs.writeFileSync(original,'original');
 let clip={id:randomUUID(),revision:1,analysisJobId:randomUUID(),sourceId:randomUUID(),review:'pending',autoGenerated:true};
 const save=(kind,row)=>{clip=structuredClone(row)};
 function stage(){
  const folder=fs.mkdtempSync(path.join(tmp,'render-'));
  recovery.track(dir,clip,folder,save);
  return folder;
 }
 const video='clip-'+clip.id+'-1.mp4',thumbnail=clip.id+'-1.jpg';
 const unknown=stage(),replaced=stage(),linked=stage(),junction=stage(),clean=stage();
 const untracked=fs.mkdtempSync(path.join(tmp,'render-'));
 fs.writeFileSync(path.join(unknown,'keep.txt'),'unrelated');
 fs.renameSync(path.join(replaced,video),path.join(dir,'moved'));
 fs.writeFileSync(path.join(replaced,video),'manual replacement');
 fs.unlinkSync(path.join(linked,video));
 fs.linkSync(original,path.join(linked,video));
 const moved=path.join(dir,'moved-folder');
 fs.renameSync(junction,moved);
 await fs.promises.symlink(moved,junction,process.platform==='win32'?'junction':'dir');
 try{
  const valid=stage();
  for(const name of fs.readdirSync(valid))fs.writeFileSync(path.join(valid,name),'output');
  clip=recovery.journal(clip,valid,{revision:1,file:video,thumbnail},false);
  recovery.cleanup(dir,clip,save);
  assert.ok(fs.existsSync(clean),'no cleanup before commit');
  recovery.restore(dir,clip,save);
  assert.ok(recovery.committed(dir,clip));
  recovery.cleanup(dir,clip,save);
  assert.ok(!fs.existsSync(clean)&&!fs.existsSync(valid));
  assert.equal(fs.readFileSync(path.join(unknown,'keep.txt'),'utf8'),'unrelated');
  assert.equal(fs.readFileSync(path.join(replaced,video),'utf8'),'manual replacement');
  assert.equal(fs.readFileSync(path.join(linked,video),'utf8'),'original');
  assert.equal(fs.readFileSync(original,'utf8'),'original');
  assert.ok(fs.existsSync(path.join(moved,video))&&fs.existsSync(untracked));
  fs.writeFileSync(path.join(out,thumbnail),'unexpected new thumbnail');
  assert.ok(!recovery.committed(dir,clip),'all output identities must match');
 }finally{await fs.promises.unlink(junction)}
 assert.equal(path.dirname(dir),root);
 fs.rmSync(dir,{recursive:true,force:true});
 console.log('Stage guards passed');
}
async function main(){
 if(process.argv[2]==='worker')return worker(process.argv[3]);
 await safety();
 if(process.argv[2]==='guards')return;
 for(const phase of ['encoded','published','committed'])await trial(phase);
}
main().catch(error=>{console.error(error);process.exitCode=1});
