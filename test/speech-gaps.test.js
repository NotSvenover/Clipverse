'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {locate,restore,corroborate}=require('../lib/speech-gaps');
const {rollingSpeech}=require('../lib/live-analysis');
const {transcript,store}=require('../lib/window-cache');
const rate=16000;
const samples=n=>new Float32Array(n*rate);
const line=(start,text='Is that really yours?')=>({text,start,end:start+1,quality:.85,language:'en'});
const support=async (rows,audio,offset,signal,single)=>{
 assert.equal(single,true);assert.equal(offset,0);
 return rows.map(c=>({...c,timing:'aligned',words:c.text.split(/\s+/).map((text,i)=>({text,start:c.start+i*.2,end:c.start+i*.2+.14}))}));
};
const frames=(start,n=8,score=.9)=>Array.from({length:n},(_,i)=>({time:start+.48+i*.48,score}));
const transcriptRows=[line(0),line(7,'A different line.')];

test('a peak, low voice confidence, a short break, or no model cannot fill text',()=>{
 for(const evidence of [undefined,[],frames(1,1),frames(1,4),frames(1,8,.35),frames(1,8,NaN)]){
  assert.deepEqual(locate(transcriptRows,24,evidence),[]);
 }
 assert.deepEqual(locate([line(0),line(4)],24,frames(1)),[]);
 assert.deepEqual(locate([line(0,'The crowd is quiet.')],24,frames(1)),[]);
 assert.deepEqual(locate([{...line(0),manual:true}],24,frames(1)),[]);
});
test('a manual span stays intact. A recovery keeps the audio clock and is marked for review',async()=>{
 const fixed={...line(5,'Custom text.'),manual:true};
 const rows=[line(0),fixed];
 const out=await restore({captions:rows,samples:samples(24),frames:frames(11,14),offset:10,align:support,
  decode:async audio=>{
   assert.ok(audio.length<=4*rate);
   return [{...line(.3,'It was my brother.'),words:[{text:'It',start:.3,end:.44}]}];
  }});
 assert.equal(out.inserted,1);
 assert.equal(rows.length,2);
 assert.equal(out.captions[2],fixed);
 const restored=out.captions[1];
 assert.equal(restored.checkBeforeUse,true);
 assert.equal(restored.recovered,true);
 assert.ok(Math.abs(restored.words[0].start-1.3)<.001);
});
test('uncertain, repeated, outside, excessively fast or unmatched words cannot enter the draft',async()=>{
 const out=await restore({captions:transcriptRows,frames:frames(1),samples:samples(20),align:async rows=>rows,decode:async()=>[
  {...line(.1),quality:.32},{...line(.1),quality:NaN},line(.1,'no no no no no no no'),
  line(.1,'one two three four five six seven eight nine'),line(5),
  {...line(.1),words:[{text:'outside',start:-.3,end:.1}]}
 ]});
 assert.equal(out.tried,1);assert.equal(out.inserted,0);
 assert.deepEqual(out.captions,transcriptRows);
});
test('never bridge a freshly detected break or overwrite an earlier cue',async()=>{
 const out=await restore({captions:transcriptRows,frames:frames(1),samples:samples(20),align:support,decode:async()=>[line(.1,'I know.'),line(1.2,'Next round!')]});
 assert.equal(out.interrupted,true);assert.equal(out.inserted,0);
 assert.equal(out.captions,transcriptRows);
  const rows=require('../lib/speech-gaps').markRestart(out);
  assert.deepEqual(rows,[{...transcriptRows[0],chapterEnd:true},{...transcriptRows[1],chapterStart:true}]);
  assert.equal(transcriptRows[0].chapterEnd,undefined);
});
test('one short live recovery at most, two offline, no retry when canceled',async()=>{
 const rows=[line(0),line(11),line(25)],voice=[...frames(1),...frames(12),...frames(26)];
 const picks=locate(rows,120,voice);assert.equal(picks.length,2);
 const fast=locate(rows,120,voice,{live:true});assert.equal(fast.length,1);
 assert.ok(fast[0].start>=25&&fast[0].end-fast[0].start<=6);
 const controller=new AbortController();controller.abort();
 await assert.rejects(restore({captions:rows,frames:voice,samples:samples(60),signal:controller.signal,decode:()=>assert.fail()}),{name:'AbortError'});
});
test('cached speech suffix and rolling speech pass the real offset to voice repair',async()=>{
 const context={key:'voice',stride:10},cache=store();
 await transcript(cache,{...context,offset:0},samples(30),async(_,__,progress)=>{progress(20*rate);return [line(12)]});
 let offset;
 await transcript(cache,{...context,offset:10},samples(30),async(_,__,___,start)=>{offset=start;return []});
 assert.equal(offset,10);
 const speech=rollingSpeech(),window={monitorId:'one',captureId:'x',start:0,end:30};
 await speech.read(window,samples(30),async()=>[line(13)]);
 await speech.read({...window,start:10,end:40},samples(30),async(_,start)=>{offset=start;return []});
 assert.equal(offset,16);
});

test('high timing scores alone never verify a missing answer',async()=>{
 const raw=[{...line(.2,'This card is mine.'),timing:'aligned',words:[{text:'spoofed'}]}];
 const out=await corroborate(raw,samples(3),null,async rows=>{
  assert.equal(rows[0].timing,'estimated');assert.equal(rows[0].words,undefined);return rows;
 });
 assert.equal(out.length,0);assert.equal(raw[0].timing,'aligned');
 const approved=await corroborate(raw,samples(3),null,support);
 assert.equal(approved.length,1);assert.equal(approved[0].words.length,4);
});
test('do not force an English match for Dutch speech, a partial phrase, a loop or an out-of-clock cue',async()=>{
 const row=line(.25);
 const out=await corroborate([{...row,language:'nl'},line(.25,'huh'),{...row,loopAdjusted:true},line(3),
  {...row,manual:true},{...row,repetitionDetected:true},{...row,quality:.38}],samples(3),null,()=>assert.fail());
 assert.deepEqual(out,[]);
 for(const words of [[{start:.2,end:.9}],Array(4).fill({start:.25,end:.5})]){
  const rejected=await corroborate([row],samples(3),null,async rows=>[{...rows[0],timing:'aligned',words}]);
  assert.equal(rejected.length,0);
 }
});
test('aborting while the verifier runs cannot insert a partial transcript',async()=>{
 const ac=new AbortController();
 await assert.rejects(corroborate([line(.2)],samples(3),ac.signal,async()=>{ac.abort();return []}),{name:'AbortError'});
});
