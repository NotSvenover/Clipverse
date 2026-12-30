'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {captionsFor,claughCaptions,timedWords,editCaption,montageCaptions}=require('../lib/short-captions');
const {alignAutomatic,alignStory,canAlign,refineWords,locate}=require('../lib/alignment');
const {respectSilence}=require('../lib/caption-silence');
const {decorate}=require('../lib/dialogue-captions');

function row(speaker,start,end,items){
 const words=items.map(([text,start,end,extra])=>({text,start,end,...extra}));
 return {speaker,start,end,words,text:words.map(w=>w.text).join(' '),language:'en',quality:.9,timing:'duration'};
}
const render=(captions,options={})=>captionsFor({...claughCaptions,start:0,end:3,captions,...options});
const active=text=>Array.from(text.matchAll(/\{\\1c&H00F4FF&\}([^{}]+)/g),m=>m[1]);
const lit=events=>events.flatMap(e=>active(e.text).map(token=>[token,e.from,e.to]));
const clock=t=>t.split(':').reduce((n,s)=>n*60+Number(s),0);
const exported=ass=>ass.split('\n').filter(l=>l.startsWith('Dialogue: 0,')&&l.includes(',Caption,,'))
 .map(text=>({text,from:clock(text.split(',')[1]),to:clock(text.split(',')[2])}));
function check(events){
 for(const [i,e] of events.entries()){
  assert.ok(e.to>e.from&&(!i||events[i-1].to<=e.from));
  assert.ok(active(e.text).length<=1);
 }
}

test('a short interruption uses its measured onset and the interrupted speaker can finish the sentence',()=>{
 const a=row('A',0,2.4,[['Look',0,.35],['right',.4,1],['there.',1.61,2.2]]);
 const b=row('B',.24,2.1,[['Where?',.812,1.304]]);
 const previous=structuredClone([a,b]);
 const {preview,ass,warnings}=render([b,a]);
 assert.deepEqual(lit(preview),[['LOOK',0,.35],['RIGHT',.4,.81],['WHERE?',.82,1.3],['THERE.',1.61,2.2]]);
 assert.ok(preview.every(e=>!e.text.includes('WHERE?')||!e.text.includes('THERE.')));
 assert.match(warnings.join(' '),/Overlappende/);
 assert.deepEqual(lit(exported(ass)),lit(preview));
 check(preview);
 check(exported(ass));
 const split=decorate(ass,{shots:[{kind:'split',at:0,duration:1.04},{kind:'reaction',at:1.04,duration:2}]});
 check(exported(split));
 assert.deepEqual(lit(exported(split)).filter(([text])=>text==='WHERE?'),[['WHERE?',.82,1.04],['WHERE?',1.04,1.3]]);
 assert.deepEqual([a,b],previous);
});

test('simultaneous onsets have one slot, a disputed reply stays white, source-clock montage uses the same rule',()=>{
 const a=row('A',10,12,[['Here',10.22,10.82],['now',10.91,11.02],['please.',11.74,11.92]]);
 const b=row('B',10.6,11.6,[['Wait',10.91,11.16,{checkText:true}],['up!',11.18,11.48]]);
 const captions=montageCaptions({segments:[{start:10,end:12}],captions:[a,b]});
 const {preview}=render(captions);
 check(preview);
 assert.deepEqual(lit(preview),[['HERE',.22,.82],['UP!',1.18,1.48],['PLEASE.',1.74,1.92]]);
 assert.deepEqual(active(preview.find(e=>e.from<=1&&e.to>1).text),[]);
});

test('a speaker change never shows the reply during a pause, even inside one ASR line',()=>{
 const a=row('A',0,1,[['Ready',0,.8]]);
 const b=row('B',1,2.2,[['Go!',1.35,1.77]]);
 assert.equal(render([a,b]).preview.find(e=>e.text.includes('GO!')).from,1.35);
 const combined=row('A',0,2,[['Good',0,.25],['idea',.25,.5],['Really?',.56,1.1,{speaker:'B'}]]);
 const {preview}=render([combined]);
 assert.ok(preview.every(e=>!e.text.includes('GOOD')||!e.text.includes('REALLY')));
});

test('manual edits, locked clocks and unsupported rows are never merged or re-estimated on overlap',async()=>{
 const a=row('A',0,2,[['Keep',0,.4],['this',.4,1.1],['line',1.45,1.89]]);
 const b=row('B',.65,1.45,[['Hello',.95,1.23]]);
 for(const item of [editCaption(a,'start',.51,1),{...a,locked:true},
  {...a,words:a.words.map(w=>({...w,locked:true}))},{...a,locks:{captions:true}}]){
  assert.equal(canAlign(item),false);
  const rows=[item,b],snapshot=structuredClone(rows);
  assert.equal(await alignAutomatic(rows,new Float32Array(48000),0,null,false,null,assert.fail),rows);
  assert.deepEqual(lit(render(rows).preview),[['KEEP',0,.4],['HELLO',.95,1.23]]);
  assert.deepEqual(rows,snapshot);
 }
 const missing={...b,timing:'estimated'};
 assert.deepEqual(lit(render([a,missing]).preview),[['KEEP',0,.4]]);
});

test('automatic timing reuses the PCM once, keeps silent opening words uncertain and releases the final word before silence',async()=>{
 const offset=200;
 const samples=new Float32Array(32000);
 samples.fill(.1,6720,18560); // 0.42 through 1.16 seconds
 const cue=row('B',200,201.5,[['No',200.1,200.26,{estimated:true}],['way',200.34,200.42],
  ['they',200.58,200.84],['won!',200.84,201.3]]);
 const original=structuredClone(cue);
 let calls=0;
 const result=await alignAutomatic([cue],samples,offset,null,false,null,async rows=>{calls++;return rows});
 assert.equal(calls,1);
 assert.equal(result[0].text,cue.text);
 assert.ok(timedWords(result[0]));
 assert.deepEqual(result[0].words.map(w=>[w.start,w.end,!!w.estimated]),
  [[200.42,200.5,true],[200.5,200.58,true],[200.58,200.84,false],[200.84,201.16,false]]);
 const {preview,warnings}=render(result,{start:200,end:202});
 assert.equal(preview[0].from,.42);
 assert.deepEqual(lit(preview),[['THEY',.58,.84],['WON!',.84,1.16]]);
 assert.match(warnings.join(' '),/blijven wit/);
 assert.deepEqual(cue,original);
 assert.equal(respectSilence(result,samples,offset),result);
});

test('room sound, clicks, short gaps, uncertain sources and competing voices do not establish an acoustic edge',()=>{
 const cue=row('B',0,1.5,[['No',.1,.26,{estimated:true}],['way',.34,.42],['they',.58,.84],['won!',.84,1.3]]);
 const audio=new Float32Array(32000);
 audio.fill(.1,6720);
 for(const scope of [cue,...cue.words]){
  for(const key of ['manual','locked','privacyReview','blocked','music','overlap','translated']){
   scope[key]=true;
   const rows=[cue];
   assert.equal(respectSilence(rows,audio,0),rows);
   delete scope[key];
  }
 }
 const rows=[cue];
 for(const samples of [audio.slice().fill(.003),audio.slice().fill(.1,2600),audio.slice().fill(0,6740),
  audio.slice().fill(0),audio.slice().fill(NaN,1900,2000),audio.slice(0,4500)]){
  assert.equal(respectSilence(rows,samples,0),rows);
 }
 const competing=[cue,row('A',1,1.7,[['Hey',1.1,1.6]])];
 assert.equal(respectSilence(competing,audio,0),competing);
});

test('one sustained answer can lose both silent edges without changing the enclosing cue',()=>{
 const a=row('B',0,1,[['Hey!',.1,.9]]);
 const samples=new Float32Array(16000);
 samples.fill(.1,4800,11200);
 const fixed=respectSilence([a],samples,0);
 assert.deepEqual(fixed,[{...a,words:[{text:'Hey!',start:.3,end:.7}]}]);
 assert.deepEqual(lit(render(fixed).preview),[['HEY!',.3,.7]]);
});

test('a confident CTC sentence cannot promote an unsupported word or discard a speaker boundary',()=>{
 const alphabet="....|ETAONIHSRDLUMWCFGYPBVK'XJQZ";
 function scores(letters){
  const data=new Float32Array(100*32);
  for(let i=0;i<100;i++)data[i*32]=9;
  for(const [i,t] of [...letters].entries())if(t!==' ')data[(6+i*3)*32+alphabet.indexOf(t)]=25;
  return data;
 }
 const cue=row('A',0,1.5,[['Get',.12,.3],['a',.3,.36,{estimated:true}],
   ['ticket!',.36,.94,{speaker:'B',breakBefore:true,checkText:true}]]);
 for(const candidate of ['GET TICKET','GETATICKET']){
  const words=refineWords(cue,locate(cue,scores(candidate),0));
  assert.ok(timedWords({...cue,words}));
  assert.equal(!!words[1].estimated,candidate==='GET TICKET');
  assert.equal(words[2].speaker,'B');
  assert.equal(words[2].breakBefore,true);
  assert.equal(words[2].checkText,true);
 }
});

test('a coarse story cannot borrow the next speaker’s audio to align a missing tail',async()=>{
 const cues=['A','B'].map((speaker,i)=>({text:'Try again.',start:i,end:i+1,speaker,timing:'estimated',language:'en'}));
 const result=await alignStory(cues,new Float32Array(48000),0,null,false,async rows=>{
  assert.equal(rows[0],cues[0]);
  return rows;
 });
 assert.deepEqual(result,cues);
});

test('decoded libass frames match the focus preview before, during and after a second voice',async t=>{
 const fs=require('node:fs/promises');
 const path=require('node:path');
 const {randomUUID}=require('node:crypto');
 const id='turns-'+randomUUID(),dir=path.join(__dirname,'..','test-output',id);
 const file=path.join(dir,'turns.ass');
 await fs.mkdir(dir,{recursive:true});
 const prior=process.env.CLIPVERSE_TEST_RUN;
 process.env.CLIPVERSE_TEST_RUN=id;
 t.after(async()=>{
  if(prior===undefined)delete process.env.CLIPVERSE_TEST_RUN;
  else process.env.CLIPVERSE_TEST_RUN=prior;
  await fs.rm(dir,{recursive:true,force:true});
 });
 const a=row('A',0,1.55,[['Wait',0,.55],['there.',1.12,1.42]]);
 const b=row('B',.18,1.25,[['No',.35,.58,{checkText:true}],['now!',.7,.98]]);
 const {ass,preview}=render([a,b]);
 await fs.writeFile(file,ass);
 const {data}=await require('../lib/media').run(['-filter_threads','1','-f','lavfi','-i','color=black:s=360x640:r=10:d=1.6',
  '-vf','ass=turns.ass,crop=360:160:0:320,format=rgb24','-threads','1','-f','rawvideo','pipe:1'],undefined,undefined,dir,undefined,true);
 const stride=360*160*3;
 assert.equal(data.length,16*stride);
 for(let frame=0;frame<16;frame++){
  const expected=preview.filter(e=>e.from<=frame/10&&e.to>frame/10);
  let yellow=0,white=0;
  for(let i=frame*stride;i<(frame+1)*stride;i+=3){
   if(data[i]<180||data[i+1]<180)continue;
   if(data[i+2]<100)yellow++;
   if(data[i+2]>180)white++;
  }
  assert.equal(yellow>20,lit(expected).length===1,'yellow at frame '+frame);
  assert.equal(white+yellow>20,expected.length===1,'visible at frame '+frame);
 }
});
