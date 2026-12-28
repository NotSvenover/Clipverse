'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {refine}=require('../lib/story-ending');

function example({fps=30,tail=0,follow=.7,drop=3,cut,flash,sound,frame}={}){
 const start=17.376,end=start+12;
 const narrative={narrated:'memory',nextCueStart:end+follow,beats:[
  {role:'setup',start,end:start+8},{role:'turn',start:start+8,end}
 ]};
 const candidate={start,end,peak:start+8,narrative};
 const captions=[
  {text:'We took an old boat.',start,end:start+8},
  {text:'Safely ashore.',language:'en',start:end-.8,end,timing:'aligned',words:[
    {text:'Safely',start:end-.8,end:end-.5},
    {text:'ashore.',start:end-.48,end:end-tail}
  ]}
 ];
 const source={file:'example.mp4',media:{fps,duration:200,audio:true}};
 const calls=[],warnings=[];
 async function run(args,unused,max,cwd,signal){
  calls.push(args);
  if(args.includes('-vn')){
   const rms=sound||((t)=>t<drop ? .1 : .01);
   const buffer=Buffer.alloc(60*160*4);
   for(let i=0;i<60*160;i++)buffer.writeFloatLE(rms(Math.floor(i/160)-20)*(i%2?-1:1),i*4);
   return {data:buffer};
  }
  const pixels=64*36,center=Math.ceil(.4*fps);
  const buffer=Buffer.alloc(2*center*pixels);
  for(let i=0;i<2*center;i++){
   const t=i-center;
   const shade=frame?frame(t):t>=cut&&(!flash||t<cut+flash)?181:34;
   buffer.fill(shade,i*pixels,(i+1)*pixels);
  }
  return {data:buffer};
 }
 return {candidate,captions,source,calls,warnings,run};
}
async function unchanged(ctx){
 const before=structuredClone([ctx.candidate,ctx.captions]);
 const result=await refine(ctx);
 assert.strictEqual(result.candidate,ctx.candidate);
 assert.strictEqual(result.captions,ctx.captions);
 assert.deepEqual([result.candidate,result.captions],before);
}

test('releases a clipped word in the measured trough on the delivery clock',async()=>{
 for(const [fps,drop,frames] of [[30,3,3],[25,7,4],[60,2,5],[50,12,9]]){
  const ctx=example({fps,drop}),{candidate,captions,calls}=ctx;
  const before=structuredClone(candidate);
  const result=await refine(ctx),out=result.candidate;
  assert.ok(Math.abs(out.end-candidate.end-frames/fps)<1e-6);
  assert.deepEqual(out.narrative.ending,{reason:'release',originalEnd:candidate.end,lastWordEnd:candidate.end});
  assert.equal(out.narrative.beats.at(-1).end,out.end);
  assert.strictEqual(result.captions,captions);
  assert.deepEqual(candidate,before);
  assert.equal(calls.length,2);
  assert.ok(calls[1].includes('-noaccurate_seek'));
  await unchanged({...ctx,...result});
  assert.equal(calls.length,2);
 }
});
test('removes only the persistent new shot after the aligned final word',async()=>{
 const ctx=example({tail:.13,cut:-3,follow:0}),{candidate,captions}=ctx;
 const before=structuredClone([candidate,captions]);
 const result=await refine(ctx),out=result.candidate;
 assert.ok(Math.abs(out.end-candidate.end+.1)<1e-6);
 assert.equal(out.narrative.ending.reason,'shot');
 assert.equal(out.narrative.beats.at(-1).end,out.end);
 assert.equal(result.captions.at(-1).end,out.end);
 assert.strictEqual(result.captions.at(-1).words,captions.at(-1).words);
 assert.strictEqual(result.captions[0],captions[0]);
 assert.deepEqual([candidate,captions],before);
});
test('does not lengthen through stable music, silence, another voice, a shot or the next cue',async()=>{
 for(const opts of [
  {sound:()=>.1},{sound:()=>.001},{sound:t=>t<0 ? .12 : .009},
  {sound:t=>t<1 ? .09 : t===6 ? .11 : .01},{sound:t=>t<1 ? .09 : t<4 ? .3 : .01},
  {drop:16},{drop:4,follow:.11},{drop:5,cut:2},{drop:2,cut:-1}
 ])await unchanged(example(opts));
});
test('keeps within-story cuts, late speech, camera motion, flashes and possible reactions',async()=>{
 for(const opts of [
  {},{cut:-3,tail:.09},{cut:-5,tail:.19},{cut:-2,flash:1},{cut:-3,flash:4},
  {frame:t=>t<-2?15:t>0?245:100+70*(t+2)},
  {cut:-2,sound:t=>t===-4 ? .25 : .02},{cut:-1,follow:.5},{cut:0}
 ])await unchanged(example({tail:.15,follow:0,...opts}));
});
test('no decoding without confirmed context, timing and an unedited closing beat',async()=>{
 for(const change of [
  x=>delete x.candidate.narrative.nextCueStart,
  x=>x.candidate.narrative.nextCueStart=x.candidate.end-.01,
  x=>x.candidate.narrative.nextCueStart=Infinity,
  x=>delete x.candidate.narrative.narrated,
  x=>x.candidate.narrative.beats.at(-1).role='laughter',
  x=>x.candidate.segments=[{start:0,end:1}],
  x=>x.source.liveWindow={final:true},
  x=>x.source.media.audio=false,
  x=>x.source.media.fps=NaN,
  x=>x.captions.at(-1).timing='duration',
  x=>x.captions[0].manual=true,
  x=>x.captions.at(-1).chapterEnd=true,
  x=>x.captions.at(-1).blocked=true,
  x=>x.captions.at(-1).repetitionDetected=true,
  x=>x.captions.at(-1).words[0].manual=true,
  x=>x.captions.at(-1).words.at(-1).checkText=true,
  x=>x.captions.at(-1).words.at(-1).estimated=true,
  x=>x.captions.at(-1).words.at(-1).text='ahead.'
 ]){
  const ctx=example();change(ctx);
  await unchanged(ctx);
  assert.equal(ctx.calls.length,0,String(change));
 }
});
test('rejects short reads and damaged PCM, relays cancellation and storage failure',async()=>{
 for(const data of [Buffer.alloc(4),Buffer.alloc(60*160*4,255)]){
  await unchanged({...example(),run:async()=>({data})});
 }
 const ctx=example(),original=ctx.run;
 await unchanged({...ctx,run:async(...a)=>a[0].includes('-vn')?original(...a):{data:Buffer.alloc(100)}});
 await unchanged({...ctx,run:async()=>{throw Error('decode')}});
 assert.equal(ctx.warnings.length,1);
 const storage=Object.assign(Error('disk'),{code:'CLIPVERSE_STORAGE'});
 await assert.rejects(refine({...ctx,run:async()=>{throw storage}}),storage);
 const abort=new AbortController();
 await assert.rejects(refine({...ctx,signal:abort.signal,run:async(...args)=>{
  assert.strictEqual(args.at(-1),abort.signal);
  abort.abort();
  return original(...args);
 }}),{name:'AbortError'});
});
test('fractional frame rates keep the phase of a nonzero clip origin',async()=>{
 const fps=30000/1001,ctx=example({fps});
 const {candidate}=await refine(ctx);
 assert.ok(candidate.end>ctx.candidate.end);
 const count=(candidate.end-candidate.start)*fps;
 assert.ok(Math.abs(count-Math.round(count))<1e-6);
 assert.ok(candidate.end-ctx.candidate.end>=.09);
 assert.ok(candidate.end-ctx.candidate.end<.09+1/fps);
});
test('a late peak and a previous overlapping caption both protect a short reaction',async()=>{
 const peak=example({tail:.13,cut:-2,follow:0});
 peak.candidate.peak=peak.candidate.end-.02;
 await unchanged(peak);
 const overlap=example({tail:.13,cut:-2,follow:0});
 overlap.captions[0].end=overlap.candidate.end-.02;
 await unchanged(overlap);
});
test('an internally edited story with a later closing beat retains every earlier beat',async()=>{
 const ctx=example({follow:0,tail:.09,cut:-1});
 const {candidate}=ctx;
 const turn=candidate.narrative.beats.at(-1);
 turn.end=candidate.end-1;
 candidate.narrative.beats.push({role:'closing',start:turn.end,end:candidate.end});
 const out=await refine(ctx);
 assert.equal(out.candidate.narrative.ending.reason,'shot');
 assert.equal(out.candidate.narrative.beats.at(-1).role,'closing');
 assert.strictEqual(out.candidate.narrative.beats.at(-2),turn);
 assert.equal(out.candidate.narrative.beats.at(-1).end,out.candidate.end);
});

function turnFixture(){
 const end=6,info={audio:true,fps:30,duration:12};
 const last={start:5,end,quality:.94,timing:'aligned',text:'Good news.',language:'en',
  words:[{text:'Good',start:5,end:5.35},{text:'news.',start:5.4,end}]};
 const next={start:end,end:6.8,language:'en',quality:.96,timing:'duration',text:'Come here.',
  words:[{text:'Come',start:6.1,end:6.28},{text:'here.',start:6.29,end:6.71}]};
 const candidate={start:0,end,peak:3,narrative:{sequence:'reveal',nextTurn:end,beats:[{start:5,end,role:'closing'}]}};
 const control={calls:0};
 const match=async([cue])=>[{...cue,timing:'aligned',words:[last.words[0],{...last.words[1],end:6.04},
  {text:'Come',start:control.onset??6.34,end:6.5},{text:'here.',start:6.52,end:6.78}]}];
 const run=async(args,_,limit)=>{
  control.calls++;
  if(args.includes('gray')){
   const data=Buffer.alloc(limit,30);
   if(control.cut)data.fill(150,2*64*36);
   return {data};
  }
  const time=Number(args[1]),duration=Number(args[args.indexOf('-t')+1]);
  const audio=new Float32Array(Math.round(duration*16000)).fill(.015);
  if(!control.noAttack)audio.fill(.15,Math.round((6.34-time)*16000));
  if(control.noise)audio.fill(.1,Math.round((6.09-time)*16000),Math.round((6.12-time)*16000));
  return {data:Buffer.from(audio.buffer)};
 };
 return {candidate,captions:[last],spoken:[structuredClone(last),next],source:{file:'test',media:info},control,run,match};
}
const {refineTurn}=require('../lib/story-ending');
test('a pinned final sound can coast to a jointly verified pause before a different voice',async()=>{
 const x=turnFixture(),before=structuredClone(x.candidate);
 const {candidate,captions}=await refineTurn(x);
 assert.deepEqual(x.candidate,before);
 assert.equal(candidate.checkBeforeUse,true);
 assert.equal(candidate.narrative.ending.reason,'speaker');
 assert.equal(candidate.narrative.nextTurn,6.34);
 assert.ok(candidate.end>=6.2&&candidate.end<=6.26);
 assert.equal(candidate.narrative.beats.at(-1).end,candidate.end);
 assert.equal(candidate.end*30,Math.round(candidate.end*30));
 assert.equal(x.control.calls,2);
 assert.equal(captions,x.captions);
 assert.equal(captions[0].words.at(-1).end,6);
});
test('a conflicting attack, extra shot, poor clock, missing word or absent new voice preserves the original boundary',async()=>{
 for(const patch of [{cut:true},{noAttack:true},{noise:true},{onset:6.17},{onset:6.48}]){
  const x=turnFixture();Object.assign(x.control,patch);
  const out=await refineTurn(x);
  assert.equal(out.candidate,x.candidate,JSON.stringify(patch));
 }
 const x=turnFixture();x.match=async rows=>rows;
 assert.equal((await refineTurn(x)).candidate,x.candidate);
});
test('manual cuts, ambiguous transcripts, chapter changes and privacy boundaries cannot request another decode',async()=>{
 for(const patch of [x=>x.spoken[1].chapterStart=true,x=>x.spoken[1].words[0].checkText=true,
  x=>x.spoken[0].text='Different.',x=>x.candidate.locks={timeline:true},x=>x.spoken[0].privacyReview=true,
  x=>x.spoken[1].manual=true,x=>x.spoken[1].quality=.6,x=>x.source.liveWindow=true,
  x=>x.candidate.segments=[{start:0,end:6}],x=>x.candidate.narrative.nextTurn=6.01,
  x=>x.spoken.push({...x.spoken[1],start:6.01}),x=>x.captions[0].words[1].end=5.94]){
  const x=turnFixture();patch(x);
  assert.equal((await refineTurn(x)).candidate,x.candidate,String(patch));
  assert.equal(x.control.calls,0,String(patch));
 }
});
test('a failed last-word check is advisory but never swallows cancellation or a storage fault',async()=>{
 for(const error of [Object.assign(Error('disk'),{code:'CLIPVERSE_STORAGE'}),Object.assign(Error('stop'),{name:'AbortError'})]){
  await assert.rejects(refineTurn({...turnFixture(),run:async()=>{throw error}}),error);
 }
 const x=turnFixture(),warnings=[];
 const out=await refineTurn({...x,run:async()=>{throw Error('tool')},warnings});
 assert.equal(out.candidate,x.candidate);
 assert.equal(warnings.length,1);
});

function decisionFixture(){
 const x=turnFixture(),{narrative:n}=x.candidate;
 delete n.sequence;
 n.beats.unshift({role:'decision',start:2,end:3});
 const {match,run,control}=x;
 x.match=async(cues,pcm,from,signal,single,inspect)=>{
  const out=await match(cues);
  const alphabet="....|ETAONIHSRDLUMWCFGYPBVK'XJQZ",scores=new Float32Array(150*32);
  for(let i=0;i<150;i++)scores[i*32]=9;
  for(const [i,symbol] of [[17,'|'],[20,'N'],[29,'E'],[40,'W'],[51,control.other?'T':'S'],[57,'|'],[67,'C'],[70,'O'],[73,'M'],[76,'E'],[78,'|']]){
   scores[i*32+alphabet.indexOf(symbol)]=24;
  }
  out[0].words[1].end=out[0].words[2].start;
  if(!control.noPath)inspect(cues[0],out[0].words,scores,5,alphabet);
  return out;
 };
 x.run=async(...args)=>{
  const {data}=await run(...args);
  if(args[0].includes('gray')){
   if(!control.still)data.fill(145,(control.early?5:9)*64*36,control.flash?10*64*36:data.length);
  }else{
   const samples=new Float32Array(data.buffer,data.byteOffset,data.length/4),origin=Number(args[0][1]);
   if(!control.silent)samples.fill(.2,Math.round((5.95-origin)*16000),Math.round(((control.flat?6.28:6.11)-origin)*16000));
  }
  return {data};
 };
 return x;
}
test('a trailing syllable in a decision can finish up to the first changed frame, without the next voice',async()=>{
 const x=decisionFixture(),before=structuredClone(x.captions);
 const {candidate,captions}=await refineTurn(x);
 assert.equal(candidate.narrative.ending.reason,'syllable');
 assert.ok(Math.abs(candidate.end-(6+5/30))<1e-6);
 assert.equal(captions.at(-1).words.at(-1).end,candidate.end);
 assert.equal(captions.at(-1).text,'Good news.');
 assert.deepEqual(x.captions,before);
 assert.equal(x.candidate.end,6);
});
test('a camera flash, wrong word, missing valley or unverified next speaker never authorizes extra frames',async()=>{
 for(const patch of [{flash:true},{early:true},{still:true},{silent:true},{flat:true},{other:true},
    {noPath:true},{noAttack:true},{onset:6.14},{onset:6.48}]){
  const x=decisionFixture();Object.assign(x.control,patch);
  const out=await refineTurn(x);
  assert.equal(out.candidate,x.candidate,JSON.stringify(patch));
  assert.equal(out.captions,x.captions);
 }
});
