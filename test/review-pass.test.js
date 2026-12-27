'use strict';
const fs=require('node:fs'),path=require('node:path');
const assert=require('node:assert/strict'),test=require('node:test');
const {create}=require('../lib/review-pass');

function cue(start,end,text){
 const words=text.split(' '),at=i=>start+(end-start)*i/words.length;
 return {text,start,end,language:'en',quality:.96,timing:'duration',
  words:words.map((text,i)=>({text,start:at(i),end:at(i+1)}))};
}
function example(t,opts={}){
 fs.mkdirSync(path.resolve('test-output'),{recursive:true});
 const root=fs.mkdtempSync(path.resolve('test-output','review-pass-'));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const file=path.join(root,'english.mp4');
 fs.writeFileSync(file,'fixture media identity');
 const store=new Map();
 const s={id:'src',media:{duration:38,audio:true},file,liveWindow:{start:0,captureId:'capture'},transcript:[]};
 const item={id:'rev',capture:'capture',sourceId:s.id,start:5,end:10.1,peak:8.6};
 const rows=[cue(4,6,'Do you trust the compass?'),cue(6.5,8.5,"We don't trust the compass."),
  cue(9,11.5,'I trust the compass.'),cue(11.9,12.5,'Wow!'),cue(14,15.5,'The bus is here.')];
 const save=(type,value)=>store.set(type+':'+value.id,structuredClone(value));
 const get=(id,type)=>structuredClone(store.get(type+':'+id));
 save('source',s);save('live-review',item);
 const state={time:0,calls:0,holds:[]};
 const pass=create({get,save,now:()=>state.time,breaks:()=>state.holds,
  enqueue:async(fn,id,lane)=>{assert.equal(lane,'edit');return fn()},
  decode:async(src,signal)=>{state.calls++;return opts.read?opts.read(src,signal,rows):rows}});
 return {pass,s,item,rows,state,save,get};
}

test('rechecking the actual source never offers an arbitrary range or an expired alternative',async t=>{
 const {pass,state,item,rows,s,get,save}=example(t);
 const original=structuredClone(rows);
 const view=await pass.inspect('rev');
 assert.equal(view.status,'suggested');
 assert.equal((await pass.inspect('rev')).ticket,view.ticket);
 assert.equal(state.calls,1);
 assert.doesNotMatch(JSON.stringify(view),/compass|captions|transcript/);
 const draft=pass.accept('rev',view.ticket);
 assert.equal(draft.start,3.82);assert.equal(draft.end,12.86);
 assert.equal(draft.captions.length,4);assert.deepEqual(rows,original);
 assert.deepEqual(get('rev','live-review'),item);
 assert.deepEqual(get(s.id,'source'),s);
 assert.throws(()=>pass.accept('rev','other'));
 save('live-review',{...item,id:'another'});
 assert.throws(()=>pass.accept('another',view.ticket));
 state.time+=15*60*1000;
 assert.throws(()=>pass.accept('rev',view.ticket));
 assert.notEqual((await pass.inspect('rev')).ticket,view.ticket);
 assert.equal(state.calls,2);
});
test('a replaced source, new interruption or changed cut invalidates a preview',async t=>{
 const {pass,s,item,save,state}=example(t);
 const a=await pass.inspect('rev');
 fs.appendFileSync(s.file,'replacement');
 assert.throws(()=>pass.accept('rev',a.ticket));
 const b=await pass.inspect('rev');
 assert.notEqual(a.ticket,b.ticket);
 state.holds=[{start:12,end:13,confirmed:true}];
 assert.throws(()=>pass.accept('rev',b.ticket));
 assert.equal((await pass.inspect('rev')).status,'unchanged');
 state.holds=[];
 const c=await pass.inspect('rev');
 save('live-review',{...item,start:3});
 assert.throws(()=>pass.accept('rev',c.ticket));
 assert.equal((await pass.inspect('rev')).status,'suggested');
 pass.forget('rev');
 assert.throws(()=>pass.accept('rev',c.ticket));
});
test('a private cue discovered on repeat masks only the card and retains no literal in its report',async t=>{
 const {pass,rows,get,state}=example(t);
 rows[1]=cue(6.5,8.5,'My verification code is 482715.');
 assert.deepEqual(await pass.inspect('rev'),{status:'privacy'});
 const blocked=get('rev','live-review');
 assert.equal(blocked.quote,'');
 assert.equal(blocked.sensitive,true);
 assert.doesNotMatch(JSON.stringify(blocked),/482715|verification/);
 assert.equal((await pass.inspect('rev')).status,'privacy');
 assert.equal(state.calls,1);
});
test('overlapping requests share decoding yet validate separate cut identities and cancellation',async t=>{
 const gate=Promise.withResolvers();
 const {pass,save,item,state}=example(t,{read:async(src,signal,rows)=>{
  await gate.promise;signal.throwIfAborted();return rows;
 }});
 save('live-review',{...item,id:'second',end:15});
 const abort=new AbortController();
 const a=pass.inspect('rev',abort.signal);
 const b=pass.inspect('second');
 const c=pass.inspect('rev');
 abort.abort();
 await assert.rejects(a,{name:'AbortError'});
 gate.resolve();
 assert.equal((await b).status,'unchanged');
 assert.equal((await c).status,'suggested');
 assert.equal(state.calls,1);
 await pass.drain();
});
test('late results are rejected after changes and a stopped final request cannot persist',async t=>{
 const gate=Promise.withResolvers(),started=Promise.withResolvers();
 const {pass,item,save,get}=example(t,{read:async()=>{
  started.resolve();await gate.promise;return [cue(5,8,'My door code is 214809.')];
 }});
 const abort=new AbortController(),first=pass.inspect('rev',abort.signal);
 await started.promise;abort.abort();
 await assert.rejects(first,{name:'AbortError'});
 const pending=pass.inspect('rev');
 save('live-review',{...item,end:10.5});
 gate.resolve();
 await assert.rejects(pending,/gewijzigd/);
 await pass.drain();
 assert.equal(get('rev','live-review').privacyReview,undefined);
});
test('unsupported sources make no request to a remote or fallback recognizer',async t=>{
 const {pass,s,save,state}=example(t);
 save('source',{...s,media:{duration:7200,audio:true}});
 await assert.rejects(pass.inspect('rev'),/audiospoor/);
 save('source',{...s,media:{duration:120,audio:false}});
 await assert.rejects(pass.inspect('rev'),/audiospoor/);
 assert.equal(state.calls,0);
});
