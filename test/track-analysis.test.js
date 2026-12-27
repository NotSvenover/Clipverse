'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {create}=require('../lib/track-analysis');

function setup(t){
 const base=fs.mkdtempSync(path.join(os.tmpdir(),'cv-music-refresh-'));
 t.after(()=>fs.rmSync(base,{recursive:true,force:true}));
 const file=path.join(base,'sound.wav');
 fs.writeFileSync(file,'fixture');
 const track={id:'music-a',file,name:'Eerste versie',duration:30,bpm:null,beats:[]};
 const state={track,reads:0,writes:0,begin:Promise.withResolvers(),pending:Promise.withResolvers()};
 state.run=create({
  get:(id,kind)=>{assert.equal(kind,'music');if(id===track.id&&state.track)return {...state.track}},
  save:(kind,next)=>{assert.equal(kind,'music');state.writes++;state.track=next},
  enqueue:async(task,id,kind)=>{assert.equal(kind,'edit');return task()},
  readMusic:async(input,signal,options)=>{
   assert.equal(input,file);state.reads++;
   state.begin.resolve({options,signal});
   return state.pending.promise;
  }
 });
 return state;
}
test('one remeasurement serves two listeners, keeps renames and never overwrites the track',async t=>{
 const f=setup(t),a=new AbortController(),b=new AbortController();
 const left=f.run('music-a',a.signal),right=f.run('music-a',b.signal);
 const {signal}=await f.begin.promise;
 a.abort();
 await assert.rejects(left,{name:'AbortError'});
 assert.equal(signal.aborted,false);
 f.track.name='Eigen titel';
 f.pending.resolve({beats:[.03,.53],bpm:120,rhythmVersion:2});
 const done=await right;
 assert.deepEqual(done.beats,[.03,.53]);
 assert.equal(done.name,'Eigen titel');assert.equal(done.id,'music-a');
 assert.equal(fs.readFileSync(done.file,'utf8'),'fixture');
 assert.deepEqual([f.reads,f.writes],[1,1]);
});
test('a later file replacement or removal cannot attach old beat timings',async t=>{
 for(const change of [f=>{f.track=null},f=>fs.writeFileSync(f.track.file,'another source')] ){
  const f=setup(t),request=f.run('music-a',new AbortController().signal);
  await f.begin.promise;change(f);
  f.pending.resolve({bpm:124});
  await assert.rejects(request,/muziek|track/i);
  assert.equal(f.writes,0);
 }
});
test('cancelled final listener leaves even late decoder results untouched',async t=>{
 const f=setup(t),abort=new AbortController();
 f.track.duration=.34;
 const request=f.run('music-a',abort.signal);
 const {signal,options}=await f.begin.promise;
 assert.equal(options.effect,true);
 abort.abort();assert.equal(signal.aborted,true);
 f.pending.resolve({bpm:null,beats:[]});
 await assert.rejects(request,{name:'AbortError'});
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(f.writes,0);
});
test('retry after a decoder failure remains available for an existing track',async t=>{
 const f=setup(t);
 const request=f.run('music-a');
 await f.begin.promise;
 f.pending.reject(Error('decode failed'));await assert.rejects(request,/decode failed/);
 f.pending=Promise.withResolvers();
 f.pending.resolve({beats:[],bpm:null,rhythmVersion:2});
 const done=await f.run('music-a');
 assert.deepEqual([done.rhythmVersion,f.reads,f.writes],[2,2,1]);
});
