'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {recover,agrees}=require('../lib/selected-speech');
const {claughCaptions,captionsFor}=require('../lib/short-captions');
const offset=5328.12;
const audio=new Float32Array(16000*6);
const scripts=['Why would you say that?','You made him mad.','Take everything now.'];
function line(i,measured=false){
 const text=scripts[i],start=i*2+(measured?0:offset);
 const words=text.split(' ').map((text,j)=>({text,start:start+j*.31+.1,end:start+j*.31+.39}));
 return {text,start,end:start+2,language:'en',quality:.85,timing:measured?'duration':i===1?'aligned':'estimated',words};
}
const old=scripts.map((_,i)=>line(i)),fresh=scripts.map((_,i)=>line(i,true));
const count=rows=>captionsFor({preset:'viral-streamer',layout:'blur',safeZone:'tiktok',hook:'',
 ...claughCaptions,start:offset,end:offset+6,captions:rows}).preview.filter(e=>e.text.includes('\\1c&H'));
test('one continuous six second excerpt near the end of a 90 minute video recovers all three speakers',async()=>{
 const snapshot=structuredClone(old);
 let calls=0;
 const next=await recover(old,audio,offset,null,async input=>{calls++;assert.equal(input,audio);return fresh});
 assert.equal(calls,1);
 assert.equal(count(old).length,4);
 assert.equal(count(next).length,12);
 assert.deepEqual(old,snapshot);
 assert.equal(next[2].words[0].start,offset+4.1);
 assert.equal(fresh[2].words[0].start,4.1);
 for(const cue of count(next))assert.equal(cue.text.split('\\1c&H').length,2);
 assert.equal(await recover(next,audio,offset,null,async()=>{calls++}),next);
 assert.equal(calls,1);
});
test('leave locked, manually supervised, translated and edited words entirely alone',async()=>{
 let calls=0;
 for(const x of [{manual:true},{locks:{captions:true}},{sensitive:true},{translated:true},{loopAdjusted:true},
  {language:'nl'},{timing:'manual'},{chapterEnd:true},{sourceSpelling:'Brand'},{speaker:'Alex'},{gapAfter:{}},
  {words:old[0].words.map(w=>({...w,manual:true}))},{words:old[0].words.map(w=>({...w,cutSound:true}))}]){
  const before=old.map((q,i)=>i===0?{...q,...x}:q);
  assert.equal(await recover(before,audio,offset,null,async()=>{calls++}),before);
 }
 assert.equal(calls,0);
});
test('reject unrelated, truncated, uncertain and overlapping transcripts',async()=>{
 for(const a of [fresh.slice(1),fresh.slice(0,2),[fresh[2],fresh[0],fresh[1]],
  fresh.map(r=>({...r,start:0})),fresh.map(r=>({...r,quality:.41})),fresh.map(r=>({...r,words:undefined})),
  fresh.map(r=>({...r,words:r.words.map(w=>({...w,estimated:true}))})),fresh.map(r=>({...r,text:'Other words'})),
  undefined,[]]){
  assert.equal(await recover(old,audio,offset,null,async()=>a),old);
 }
 const same=structuredClone(old);
 assert.ok(agrees(old,same));
 assert.ok(!agrees(old,same.map(q=>({...q,start:q.start+11,end:q.end+11}))));
 const middle={text:'several lost words would change the entire story right here',start:offset+2.5,end:offset+3};
 assert.equal(agrees([old[0],...Array(5).fill(old[1]),middle,old[2]],[old[0],...Array(5).fill(old[1]),old[2]]),false);
});
test('weak spelling remains marked, a missing recognizer does not destroy captions and cancellation is not swallowed',async()=>{
 const changed=structuredClone(fresh);
 changed[0].words[1].checkText=true;
 assert.equal(count(await recover(old,audio,offset,null,async()=>changed)).length,11);
 assert.equal(await recover(old,audio,offset,null,async()=>{throw Error('offline')}),old);
 const aborted=new AbortController();
 await assert.rejects(recover(old,audio,offset,aborted.signal,async()=>{aborted.abort();return fresh}),{name:'AbortError'});
 await assert.rejects(recover(old,audio,offset,null,async()=>{throw Object.assign(Error('disk'),{code:'CLIPVERSE_STORAGE'})}),/disk/);
});
test('recovery cannot start another full recording pass',async()=>{
 let calls=0;
 for(const invalid of [audio.slice(0,100),new Float32Array(16000*181),new Float32Array(0)])
  assert.equal(await recover(old,invalid,offset,null,async()=>{calls++}),old);
 assert.equal(calls,0);
});
