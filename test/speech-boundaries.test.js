'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {decodeSpeech}=require('../lib/speech');
const {store,transcript}=require('../lib/window-cache');

const rate=16000;
const audio=duration=>new Float32Array(duration*rate).fill(.03);
const words=rows=>rows.flatMap(c=>c.words);
function fixture({cut=24,replace=false,alter=()=>{}}={}){
 const calls=[];
 const decode=async(chunk,language,retry)=>{
  const start=chunk.byteOffset/(rate*4),length=chunk.length/rate;
  assert.equal(retry,false);
  calls.push([start,length]);
  // Use one absolute media clock, including when a cached block starts partway through.
  const word=(text,a,b)=>({text,start:cut+a-start,end:cut+b-start});
  const cue=(...items)=>({text:items.map(w=>w.text).join(' '),timing:'duration',words:items,
   start:items[0].start-.04,end:items.at(-1).end+.04});
  const left=cue(word('got',-1.6,-1.3),word('news.',-1.3,-.88));
  const right=cue(word('And',.24,.4),word('more',.4,.72));
  const segments=[];
  if(length===6){
   const delta=start===cut-3?0:.04;
   const middle=replace?[word('Station',-.52+delta,-.04+delta)]:
    [word('A',-.44+delta,-.28+delta),word('boat',-.28+delta,.12+delta)];
   segments.push(cue(...left.words,...middle,...right.words));
  }else if(start===cut-24){
   segments.push(left);
   if(replace)segments.push(cue(word('Stationary',-.72,-.24)));
  }else if(start===cut)segments.push(right);
  else if(start===0&&cut===48)segments.push(cue(word('Earlier',-30,-29.64)));
  const result={confidence:1,segments};
  alter(result,{start,length,cut});
  return result;
 };
 return {calls,decode};
}

function valid(rows){
 for(const [i,c] of rows.entries()){
  assert.equal(c.text,c.words.map(w=>w.text).join(' '));
  assert.ok(c.start>=(rows[i-1]?.end??0)&&c.start<=c.words[0].start);
  for(const [j,w] of c.words.entries()){
   assert.ok(w.start>=(c.words[j-1]?.end??c.start)&&w.end>w.start&&w.end<=c.end);
  }
 }
}

test('a clipped isolated word needs matching timed anchors and two agreeing contexts',async()=>{
 const starts=[],model=fixture({replace:true});
 const result=await decodeSpeech(audio(48),'en',{...model,onWindow:start=>starts.push(start/rate)});
 assert.deepEqual(model.calls,[[0,24],[24,24],[21,6],[20,6]]);
 assert.deepEqual(starts,[0,24]);
 assert.deepEqual(result.map(c=>c.text),['got news.','Station','And more']);
 assert.equal(result[1].words[0].start,23.48);
 assert.equal(result[1].end,24);
 assert.equal(result[2].words[0].start,24.24);
 valid(result);
});

test('a word crossing the last cut survives rolling cache reuse once, with its source time',async()=>{
 const cache=store(),source=audio(84),model=fixture({cut:48});
 const read=offset=>transcript(cache,{key:'native',stride:12,offset},source.subarray(offset*rate,(offset+72)*rate),
  (samples,notes,onWindow)=>decodeSpeech(samples,'en',{...model,onWindow}));
 const first=await read(0),second=await read(12);
 assert.equal(first.completeUntil,24);
 assert.equal(second.reused,12);
 assert.deepEqual(model.calls.filter(([,length])=>length!==6).map(([at])=>at),[0,24,48,24,48,72]);
 for(const [offset,block] of [[0,first],[12,second]]){
  valid(block.segments);
  assert.deepEqual(block.segments.map(c=>c.text),['Earlier','got news.','A boat','And more']);
  const boat=words(block.segments).find(w=>w.text==='boat');
  assert.equal(boat.start+offset,47.72);
  assert.equal(boat.end+offset,48.12);
 }
 const calls=model.calls.length;
 assert.deepEqual((await read(12)).segments,second.segments);
 assert.equal(model.calls.length,calls);
});

test('inconsistent, unsupported, repeated or uncertain additions preserve every original cue',async()=>{
 for(const change of [
  (c,w)=>{w[3].text='news'},
  (c,w)=>{w[2].text='boat'},
  (c,w)=>{w[3].text='20'},
  (c,w)=>{w[3].estimated=true},
  (c,w)=>{w[3].checkText=true},
  (c,w)=>{w[0].text='different'},
  (c,w)=>{w[5].text='elsewhere'},
  (c,w)=>{w[4].start+=.6},
  (c,w)=>{w[3].end+=.3},
  (c,w)=>{w[3].start-=.1},
  c=>{c.timing='estimated'},
  (c,w,start)=>{if(start===20)w[3].text='plane'},
  (c,w,start)=>{if(start===20)w[3].start+=.18},
  ()=>{throw Error('Optional decoder unavailable')}
 ]){
  const model=fixture({alter:({segments},info)=>{
   if(info.length===6)change(segments[0],segments[0].words,info.start);
  }});
  const result=await decodeSpeech(audio(48),'en',model);
  assert.deepEqual(result.map(c=>c.text),['got news.','And more'],String(change));
  valid(result);
 }
});

test('no extra decoding for live, silence, tagged speech, manual edits or other timing modes',async()=>{
 for(const mode of ['live','quiet','speaker','manual','timing','chapter','language']){
  const data=audio(48);
  if(mode==='quiet')data.fill(0,24*rate-1000,24*rate+1000);
  const model=fixture({alter:({segments},{start})=>{
   if(start)return;
   const left=segments[0];
   if(mode==='timing')left.timing='estimated';
   if(mode==='chapter')left.chapterEnd=true;
   if(mode==='speaker')left.speaker='first';
   if(mode==='manual')left.manual=true;
  }});
  const result=await decodeSpeech(data,mode==='language'?'nl':'en',{...model,retryLowConfidence:mode!=='live'});
  assert.equal(model.calls.length,2,mode);
  assert.deepEqual(result.map(c=>c.text),['got news.','And more']);
 }
});

test('an unrelated replacement or a proposed split of a single original word is refused',async()=>{
 for(const alternative of ['Harbour','Station more']){
  const model=fixture({replace:true,alter:({segments},{length})=>{
   if(length===6)segments[0].words[2].text=alternative;
  }});
  const result=await decodeSpeech(audio(48),'en',model);
  assert.deepEqual(result.map(c=>c.text),['got news.','Stationary','And more']);
 }
});

test('the first word of the next turn cannot disappear into the corrected word',async()=>{
 const model=fixture({replace:true,alter:({segments},{length})=>{
  if(length===6){
   const words=segments[0].words;
   words[2].text='StationaryAnd';
   words.splice(3,1);
  }
 }});
 const result=await decodeSpeech(audio(48),'en',model);
 assert.deepEqual(result.map(c=>c.text),['got news.','Stationary','And more']);
});

test('five consecutive eligible cuts get at most one pair of probes per 144 seconds',async()=>{
 const model=fixture();
 const main=fixture();
 const left=await main.decode(audio(24),'en',false);
 const right=await main.decode(audio(48).subarray(24*rate),'en',false);
 let count=0;
 const result=await decodeSpeech(audio(144),'en',{decode:(chunk,lang,retry)=>{
  if(chunk.length===6*rate)return model.decode(chunk,lang,retry);
  count++;
  return {confidence:1,segments:[...right.segments,...left.segments]};
 }});
 assert.equal(count,6);
 assert.deepEqual(model.calls,[[21,6],[20,6]]);
 assert.equal(result.filter(c=>c.text==='A boat').length,1);
 valid(result);
});

test('cancellation during the optional decode is propagated',async()=>{
 const controller=new AbortController();
 const model=fixture({alter:(_,info)=>{if(info.length===6)controller.abort()}});
 await assert.rejects(decodeSpeech(audio(48),'en',{...model,signal:controller.signal}),{name:'AbortError'});
 assert.equal(model.calls.length,3);
 const failure=Object.assign(Error('output unavailable'),{code:'CLIPVERSE_STORAGE'});
 const broken=fixture({alter:(_,info)=>{if(info.length===6)throw failure}});
 await assert.rejects(decodeSpeech(audio(48),'en',broken),failure);
});

test('a one-sided signal at the cut cannot justify a word crossing into silence',async()=>{
 const data=audio(48),model=fixture();
 data.fill(0,24*rate,24.24*rate);
 const result=await decodeSpeech(data,'en',model);
 assert.deepEqual(result.map(c=>c.text),['got news.','And more']);
 assert.equal(model.calls.length,2);
});

test('a probe with overlapping anchors or an explicit turn marker cannot bridge the seam',async()=>{
 for(const change of [
  c=>{c.words[4].start-=.18},
  c=>{c.speaker='other'},
  c=>{c.chapterStart=true}
 ]){
  const model=fixture({alter:({segments},{length})=>{
   if(length===6)change(segments[0]);
  }});
  const result=await decodeSpeech(audio(48),'en',model);
  assert.deepEqual(result.map(c=>c.text),['got news.','And more'],String(change));
 }
});

test('two matching contexts cannot add a capitalized name, number or negation mid-phrase',async()=>{
 for(const text of ['Morgan','twenty','not','never']){
  const model=fixture({alter:({segments},{length})=>{
   if(length===6)segments[0].words[3].text=text;
  }});
  const result=await decodeSpeech(audio(48),'en',model);
  assert.deepEqual(result.map(c=>c.text),['got news.','And more'],text);
 }
});

test('empty ASR continuation, empty confirmation and an intervening empty window stay empty',async()=>{
 for(const blank of [24,21,20]){
  const model=fixture({alter:({segments},{start})=>{
   if(start===blank)segments.length=0;
   if(blank===24&&start===48)segments.push({timing:'duration',text:'Later on',start:0,end:.6,
    words:[{text:'Later',start:.08,end:.32},{text:'on',start:.4,end:.56}]});
  }});
  const rows=await decodeSpeech(audio(blank===24?72:48),'en',model);
  assert.deepEqual(rows.map(c=>c.text),['got news.',blank===24?'Later on':'And more']);
  assert.equal(model.calls.length,blank===20?4:3);
 }
});

test('conflicting currency, sign and percentage are not equivalent numeric anchors',async()=>{
 for(const [primary,alternative] of [['$18','€18'],['$18','18'],['18','£18'],['-18','18'],['18%','18']]){
  const model=fixture({alter:({segments},{length,start})=>{
   if(start===0)return;
   const cue=segments[0];
   cue.words.at(-1).text=length===6&&start===20?alternative:primary;
   cue.text=cue.words.map(w=>w.text).join(' ');
  }});
  const rows=await decodeSpeech(audio(48),'en',model);
  assert.deepEqual(rows.map(c=>c.text),['got news.','And '+primary],alternative);
 }
});

test('a shared prefix cannot turn an existing negation or number into a different word',async()=>{
 for(const [was,next] of [['Never','Neverland'],['Five','Fiver']]){
  const model=fixture({replace:true,alter:({segments},{length,start})=>{
   if(start===0)segments[1].text=segments[1].words[0].text=was;
   if(length===6)segments[0].words[2].text=next;
  }});
  const rows=await decodeSpeech(audio(48),'en',model);
  assert.deepEqual(rows.map(c=>c.text),['got news.',was,'And more']);
 }
});
