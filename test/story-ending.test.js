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
