'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const {captionsFor,claughCaptions,timedWords}=require('../lib/short-captions');
const {heldWordWindows,extendHeldWords}=require('../lib/held-word');
const {alignAutomatic,alignAutomaticStory,locate}=require('../lib/alignment');

// Deterministic gliding pulse with a changing harmonic envelope and breath.
// No speech recordings or model files are needed for these unit tests.
const rate=16000;
function spoken(samples,t,duration,pitch=145){
 let seed=73,phase=0;
 const from=Math.round(t*rate),length=Math.round(duration*rate);
 for(let i=0;i<length;i++){
  const u=i/length;
  seed=(1664525*seed+1013904223)>>>0;
  phase+=2*Math.PI*(pitch+38*u+5*Math.sin(10*u))/rate;
  const envelope=.075+.125*Math.sin(Math.PI*u)**2;
  const shape=Math.sin(phase)+.36*Math.sin(2*phase)+(.06+.7*u)*Math.sin(5*phase);
  samples[from+i]=envelope*(shape+(.08+.27*u)*(seed/2147483648-1));
 }
}
function example(offset=0){
 const s=new Float32Array(4*rate);
 const rows=['Wow','so','good!'].map((text,i)=>{
  const t=offset+[.36,1.66,2.88][i];
  return {text,language:'en',quality:1,timing:'duration',start:t-.08,end:t+.35,words:[{text,start:t,end:t+.16}]};
 });
 const target=[.88,.84,.30];rows.forEach((v,i)=>spoken(s,v.words[0].start-offset,target[i],135+i*15));
 const proof={start:rows[0].start,end:rows[2].words[0].end+.16,language:'en',timing:'aligned',text:'Wow so good!',words:rows.map((r,i)=>({text:r.text,start:r.words[0].start+.01,end:r.words[0].start+target[i]}))};
 return {s,rows,proof};
}



test('a held pair changes only the two ends and keeps later words and manual data intact',()=>{
 const {s,rows,proof}=example();
 const manual={...rows[2],manual:true,start:3.3,end:3.9,words:[{text:'good!',start:3.4,end:3.6,manual:true}]};
 rows.push(manual);
 const snapshot=structuredClone({rows,proof,s});
 assert.deepEqual(heldWordWindows(rows),[{start:rows[0].start,end:proof.end,text:proof.text,language:'en',timing:'estimated'}]);
 const fixed=extendHeldWords(rows,s,0,[proof]);
 assert.notEqual(fixed,rows);
 assert.deepEqual(fixed.slice(0,2).map(c=>c.words[0].end),[1.24,2.50]);
 for(const [i,row] of fixed.entries()){
  assert.ok(timedWords(row));
  assert.equal(row.start,rows[i].start);
  assert.equal(row.words[0].start,rows[i].words[0].start);
  assert.equal(row.text,rows[i].text);
  assert.equal(row.timing,rows[i].timing);
  if(i>=2)assert.equal(row,rows[i]);
 }
 assert.deepEqual({rows,proof,s},snapshot);
 assert.equal(extendHeldWords(fixed,s,0,[proof]),fixed);
});

test('one yellow word survives the held vowels and releases before silence',()=>{
 const {s,rows,proof}=example();
 const captions=extendHeldWords(rows,s,0,[proof]);
 const {preview}=captionsFor({...claughCaptions,captionFlow:'focus',start:0,end:4,captions});
 const lit=preview.filter(x=>x.text.includes('1c&H00F4FF&'));
 assert.deepEqual(lit.map(x=>[x.from,x.to]),[[.36,1.24],[1.66,2.5],[2.88,3.04]]);
 assert.ok(lit.every(x=>x.text.split('1c&H00F4FF&').length===2));
});

test('source-relative audio honors its offset, a truncated or displaced window does not qualify',()=>{
 const {rows,s,proof}=example(11.25);
 assert.equal(extendHeldWords(rows,s,11.25,[proof])[0].words[0].end,12.49);
 for(const offset of [0,11,11.5,NaN,-1,Infinity])assert.equal(extendHeldWords(rows,s,offset,[proof]),rows);
 assert.equal(extendHeldWords(rows,s.subarray(0,3*rate),11.25,[proof]),rows);
 assert.equal(extendHeldWords(rows,new Int16Array(s.length),11.25,[proof]),rows);
});

test('no changes without matching independent evidence for both words and an audible anchor',()=>{
 const {rows,s,proof}=example();
 assert.equal(extendHeldWords(rows,s),rows);
 assert.equal(extendHeldWords(rows,s,0,[proof,proof]),rows);
 assert.equal(extendHeldWords(rows,s,0,heldWordWindows(rows)),rows);
 assert.equal(extendHeldWords(rows,s.slice().fill(0,Math.round(2.7*rate)),0,[proof]),rows);
 for(const mutate of [
  c=>{c.words[0].end-=.3},c=>{c.words[1].end+=.2},c=>{c.words[2].start+=.2},
  c=>{c.words[1].checkText=true},c=>{c.manual=true},c=>{c.start+=.01},
  c=>{c.words[0].text='Oh'},c=>{c.text='Oh so good!'},c=>{c.words.pop()},
  c=>{c.timing='duration'},c=>{c.language='nl'},c=>{c.words[0].end=NaN}
 ]){
  const copy=structuredClone(proof);
  mutate(copy);
  assert.equal(extendHeldWords(rows,s,0,[copy]),rows);
 }
});

test('manual, uncertain, disordered, mixed or non-speech cues are never candidates',()=>{
 const {rows}=example();
 assert.deepEqual(heldWordWindows(rows.slice(0,2)),[]);
 assert.deepEqual(heldWordWindows(null),[]);
 for(const flag of ['manual','locked','sensitive','checkText','estimated','chat','blocked','music','overlap','privacyReview','laugh','chapterStart','chapterEnd','uncertainSpeech','gapAfter']){
  for(const scope of ['cue','word']){
   const copy=structuredClone(rows);
   (scope==='cue'?copy[1]:copy[1].words[0])[flag]=true;
   assert.deepEqual(heldWordWindows(copy),[],flag);
  }
 }
 for(const change of [
  c=>{c[1].language='nl'},c=>{c[0].timing='aligned'},c=>{c[2].quality=.89},
  c=>{c[1].words[0].locks={captions:true}},c=>{c[0].beforeCut=0},
  c=>{c[1].speaker='other'},c=>{c[0].text=c[0].words[0].text='Because'},
  c=>{c[0].text=c[0].words[0].text='Wow!'},c=>{c[1].start=.4},c=>{c[2].words[0].start=NaN},
  c=>{c[0].end=Infinity},c=>{c[2].words=null},c=>{delete c[1]},c=>{delete c[2].words[0]}
 ]){
  const copy=structuredClone(rows);
  change(copy);
  assert.deepEqual(heldWordWindows(copy),[]);
 }
});

// Model-shaped CTC frames from a single known batch. Repeated callbacks
// must reuse this same evidence without another recognizer or inference.
function batch(){
 const alphabet="....|ETAONIHSRDLUMWCFGYPBVK'XJQZ";
 const scores=new Float32Array(200*32);
 for(let i=0;i<200;i++)scores[i*32]=10;
 for(const [frame,letter] of [[19,'W'],[31,'O'],[51,'W'],[84,'S'],[114,'O'],
   [145,'G'],[146,'O'],[148,'O'],[150,'D']])scores[frame*32+alphabet.indexOf(letter)]=25;
 return scores;
}

test('new automatic captions use one ordinary alignment, preserving onsets and inspection calls',async()=>{
 const origin=3.25,{rows,s}=example(origin),scores=batch();
 const snapshot=structuredClone(rows);
 const aligned=rows.map(c=>({...c,timing:'aligned',words:[{...c.words[0],start:c.words[0].start+.04}]}));
 const events=[];
 let calls=0;
 const match=async(input,audio,offset,signal,single,inspect)=>{
  calls++;
  assert.equal(input,rows);
  assert.equal(audio,s);
  assert.equal(offset,origin);
  assert.equal(single,false);
  input.forEach((c,i)=>inspect(c,aligned[i].words,scores,offset));
  return aligned;
 };
 const result=await alignAutomatic(rows,s,origin,undefined,false,(...args)=>events.push(args),match);
 assert.equal(calls,1);
 assert.equal(events.length,3);
 assert.ok(events.every(([r,w,scoresSeen,at],i)=>r===rows[i]&&w===aligned[i].words&&scoresSeen===scores&&at===origin));
 assert.deepEqual(rows,snapshot);
 assert.deepEqual(result.slice(0,2).map(c=>c.words[0].end),[4.49,5.75]);
 assert.ok(result.every((c,i)=>c.words[0].start===aligned[i].words[0].start&&c.timing==='aligned'));
 assert.equal(result[2],aligned[2]);
});

test('partial, ambiguous or contradictory evidence preserves the exact normal alignment',async()=>{
 const {rows,s}=example(),scores=batch();
 for(const scenario of ['no-scores','no-fit','partial','overlap','missing-vowel','gap','late','silence','single']){
  const normal=structuredClone(rows).map(c=>({...c,timing:'aligned'}));
  if(scenario==='gap')normal[1].gapAfter={reason:'omission'};
  if(scenario==='late'){normal[0].words[0].start+=.19;normal[0].words[0].end+=.19}
  const audio=scenario==='silence'?s.slice().fill(0,8800,15000):s;
  const match=async(input,audio,offset,signal,single,inspect)=>{
   if(scenario==='single'||scenario==='no-scores')return normal;
   const send=data=>inspect(input[0],normal[0].words,data,offset);
   if(scenario==='partial')send(scores.slice(0,150*32));
   else if(scenario==='no-fit')send(new Float32Array(scores.length));
   else if(scenario==='missing-vowel'){
    const weak=scores.slice().fill(0,31*32+1,32*32);
    assert.ok(locate(heldWordWindows(rows)[0],weak,offset));
    send(weak);
   }else{
    send(scores);
    if(scenario==='overlap')send(scores.slice());
   }
   return normal;
  };
  assert.equal(await alignAutomatic(rows,audio,0,undefined,scenario==='single',undefined,match),normal,scenario);
 }
});

test('new-caption paths leave locks, manual words and cancellation alone',async()=>{
 for(const change of [
  c=>{c.manual=true},c=>{c.timing='manual'},c=>{c.words[0].manual=true},
  c=>{c.locks={captions:true}},c=>{c.words[0].locked=true}
 ]){
  const {rows,s}=example();
  change(rows[1]);
  assert.equal(await alignAutomatic(rows,s,0,undefined,false,undefined,assert.fail),rows);
  assert.equal(await alignAutomaticStory(rows,s),rows);
 }
 const {rows,s}=example(),controller=new AbortController();
 await assert.rejects(alignAutomatic(rows,s,0,controller.signal,false,undefined,async()=>{
  controller.abort();
  return rows;
 }),{name:'AbortError'});
});

test('a quiet hole, mid-word interruption or later competing voice vetoes the pair',()=>{
 const {rows,s,proof}=example();
 for(const [start,end] of [[.66,.68],[.54,1.15],[1.92,2.07],[1.65,2.75]]){
  const audio=s.slice().fill(0,Math.round(start*rate),Math.round(end*rate));
  assert.equal(extendHeldWords(rows,audio,0,[proof]),rows);
 }
 const other=new Float32Array(s.length);
 spoken(other,.91,.7,230);
 const overlap=s.map((x,i)=>x+other[i]);
 assert.equal(extendHeldWords(rows,overlap,0,[proof]),rows);
});

test('steady notes, vibrato, a chord, monotone buzz, pulsed background and silence leave the word unchanged',()=>{
 const {rows,s,proof}=example();
 const carriers=[
  (t,p)=>Math.sin(t*2*Math.PI*180),
  (t,p)=>Math.sin(p),
  (t,p)=>Math.sin(p)+.42*Math.sin(2*p),
  (t,p)=>Math.sin(p)+.45*Math.sin(2*p)*Math.sin(7*t)+.36*Math.sin(3*p),
  t=>Math.sin(2*Math.PI*200*t)+Math.sin(2*Math.PI*250*t)+Math.sin(2*Math.PI*300*t),
  (t,p)=>Math.sign(Math.cos(p)),
  (t,p)=>Math.sin(p)*Math.exp(-25*(t%.2)),
  ()=>0
 ];
 for(const carrier of carriers){
  const audio=s.slice();
  let phase=0;
  for(let i=0;i<.88*rate;i++){
   const t=i/rate;
   phase+=2*Math.PI*(145+45*t+4*Math.sin(31*t))/rate;
   audio[Math.round(.36*rate)+i]=(.1+.08*Math.sin(7*t))*carrier(t,phase);
  }
  assert.equal(extendHeldWords(rows,audio,0,[proof]),rows);
 }
});
