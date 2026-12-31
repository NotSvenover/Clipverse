'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const media=require('../lib/media');
const fm=require('../lib/footage-match');
const hz=50,seconds=n=>n/hz,env=levels=>({levels,hz,duration:seconds(levels.length)});
function sequence(seconds,seed=5){
 let level=5;
 return Float32Array.from({length:seconds*hz},(_,i)=>{
  seed=(Math.imul(seed,1664525)+1013904223)>>>0;
  level=.6*level+.4*(3+6*seed/4294967296);
  return level;
 });
}
function stream(parts){
 const result=new Float32Array(parts.reduce((n,p)=>n+p.length,0));
 let start=0;
 for(const p of parts){result.set(p,start);start+=p.length;}
 return result;
}
const rng=(start,end,peak)=>({start,end,peak});
const at=(s,a,b)=>s.slice(Math.round(a*hz),Math.round(b*hz));

test('the audio reader consumes a stream with odd packet boundaries and retains only levels',async t=>{
 const pcm=Buffer.alloc(2*(160*2+7));
 for(let k=0;k<160;k++)pcm.writeInt16LE(k%2?-1200:1200,k*2);
 t.mock.method(media,'run',async(args,onLine,max,cwd,signal,input,onBytes,consume)=>{
  assert.equal(args[args.indexOf('-map')+1],'0:a:0');
  assert.equal(args[args.indexOf('-threads:a')+1],'1');
  assert.equal(args.at(-1),'pipe:1');
  async function* split(){
   for(let p=0;p<pcm.length;p+=19)yield pcm.subarray(p,p+19);
  }
  await consume(split());
 });
 const audio=await fm.read('test.mp4');
 assert.deepEqual(Object.keys(audio).sort(),['duration','hz','levels']);
 assert.equal(audio.hz,50);
 assert.equal(audio.levels.length,2);
 assert.ok(Math.abs(audio.levels[0]-Math.log1p(1200))<1e-5);
 assert.equal(audio.levels[1],0);
 assert.ok(Math.abs(audio.duration-327/8000)<1e-8);
});
test('input is local only, cancellation propagates during streaming and a truncated sample fails',async t=>{
 const a=new AbortController();
 t.mock.method(media,'run',async(...args)=>{
  async function* packets(){
   yield Buffer.alloc(17);
   a.abort();
   yield Buffer.alloc(12);
  }
  await args.at(-1)(packets());
 });
 await assert.rejects(fm.read('https://example.invalid/stream'),/lokaal/);
 await assert.rejects(fm.read('pipe:0'),/lokaal/);
 await assert.rejects(fm.read('test.mp4',a.signal),{name:'AbortError'});
 await assert.rejects(fm.read('test.mp4'),/Onvolledig/);
});
test('locates an interior clip on the original clock after a gain change, in both directions',async()=>{
 const dialogue=sequence(21),original=stream([sequence(930.24,2),dialogue,sequence(153,4)]);
 const edited=stream([sequence(35.6,6),dialogue.map((v,i)=>.85*v+.72+.025*Math.sin(i)),sequence(31,2)]);
 const match=await fm.locate(env(edited),env(original),rng(36.1,56.1,46.6));
 assert.deepEqual([match.start,match.end,match.peak],[930.74,950.74,941.24]);
 assert.ok(match.confidence>.99&&match.hits.length>=3);
 assert.ok(match.hits.every(h=>Math.abs(h.original-h.reference-894.64)<1e-6&&h.score>=.9));
 const back=await fm.locate(env(original),env(edited),rng(930.74,950.74,941.24));
 assert.deepEqual([back.start,back.end,back.peak],[36.1,56.1,46.6]);
});
test('one continuous dialogue in the original can contain footage omitted on either side of the payoff',async()=>{
 const s=sequence(40),t=sequence(40,8);
 const full=stream([t,at(s,0,9),at(t,1,7),at(s,9,24),at(t,3,7),at(s,24,40),t]);
 const m=await fm.locate(env(s),env(full),rng(0,40,20));
 assert.deepEqual([m.start,m.peak,m.end],[40,66,90]);
 const atCut=await fm.locate(env(s),env(full),rng(0,40,24));
 assert.equal(atCut.peak,74);
});
test('a cue just before an edit resolves to the same proven reply across different ranges',async()=>{
 const a=sequence(40,7),gap=sequence(6,23),key=20*hz,cut=key+3;
 // Three frames of the lead-in precede a six-second omission. Looking up
 // the cue at a single offset loses the beginning of the reply.
 for(let i=0;i<3;i++){
  gap[gap.length-3+i]=a[key+i]-3;
  gap[i]=a[cut+i]+1.8;
 }
 const full=stream([a.slice(0,cut),gap,a.slice(cut)]);
 for(const w of [rng(0,40,20),rng(1.38,39.86,20),rng(.9,40,19.98),rng(0,40,20.06)]){
  const found=await fm.locate(env(a),env(full),w);
  assert.deepEqual([found.start,found.peak,found.end],[w.start,26.06,w.end+6]);
  assert.ok(found.confidence>=.935);
  assert.ok(found.hits.some(h=>h.reference===20.06&&h.original===26.06&&h.score>=.97));
 }
 // Either an unaccounted frame or a frame that fits both sides makes
 // the exact boundary uncertain. Both adjacent windows must be unique.
 const missing=full.slice(),ambiguous=full.slice();
 missing[key]+=2;ambiguous[cut]=a[cut];
 for(const other of [missing,ambiguous,stream([full,at(a,16.2,20)]),stream([full,at(a,20.06,23.86)])])
  assert.equal(await fm.locate(env(a),env(other),rng(0,40,20)),null);
});
test('a longer montage is traced through multiple edits with different offsets',async()=>{
 const a=sequence(119,37),b=sequence(40,6);
 const full=stream([b,at(a,0,24),at(b,1,7),at(a,24,63),at(b,3,7),at(a,63,90),at(b,10,28),at(a,90,119),b]);
 const m=await fm.locate(env(a),env(full),rng(0,119,70));
 assert.deepEqual([m.start,m.peak,m.end],[40,120,187]);
});
test('silence, sparse pulses, unrelated dialogue, and repeated or nearly repeated footage give no location',async()=>{
 const a=sequence(32),b=sequence(32,23),query=rng(0,32,14);
 const pulses=a.map((_,i)=>i%139?0:8);
 for(const other of [b,stream([a,b,a]),stream([a,b,a.map((v,i)=>v+.04*Math.cos(i))]),new Float32Array(4000)]){
  assert.equal(await fm.locate(env(a),env(other),query),null);
 }
 assert.equal(await fm.locate(env(pulses),env(pulses),query),null);
});
test('a different or repeated payoff cannot borrow the score of a matching intro and outro',async()=>{
 const a=sequence(40),b=sequence(40,33);
 for (const other of [
  stream([at(a,0,20),at(b,20,24),at(a,24,40)]),
  stream([at(a,0,19),at(b,19,21),at(a,21,40)]),
  stream([a,b,at(a,15,25)]),stream([at(a,20,40),at(a,0,20)]),
  stream([at(a,0,20),sequence(80,56),at(a,20,40)]),
  stream([at(b,0,14),at(a,14,24),at(b,24,40)])
 ])assert.equal(await fm.locate(env(a),env(other),rng(0,40,20)),null);
 // Just one replaced word can disappear in a high-scoring 3.8 s window.
 const original=sequence(40,41),changed=original.slice();
 changed.set(at(sequence(40,6),20,20.5),20*hz);
 assert.equal(await fm.locate(env(original),env(changed),rng(0,40,20)),null);
});
test('rejects invalid clocks and insufficient evidence and yields to cancellation on long recordings',async()=>{
 const a=env(sequence(23)),b=env(sequence(2700,12));
 for(const q of [null,rng(-1,15,2),rng(0,6,6),rng(0,24,15),rng(8,10,9),rng(2,17,NaN)]){
  assert.equal(await fm.locate(a,b,q),null);
 }
 assert.equal(await fm.locate(a,{...b,hz:25},rng(0,22,10)),null);
 assert.equal(await fm.locate(a,{...b,duration:NaN},rng(0,22,10)),null);
 const abort=new AbortController();
 setImmediate(()=>abort.abort());
 await assert.rejects(fm.locate(a,b,rng(0,22,10),abort.signal),{name:'AbortError'});
 await assert.rejects(fm.read('test.mp4',abort.signal),{name:'AbortError'});
});

test('one sweep serves repeated queries, keeps mixed widths ordered and never memoizes a later search',async()=>{
 const values=sequence(24,37),a=env(values);
 const full=stream([sequence(82,4).slice(0,4091),values,sequence(164,71)]);
 let reads=0;
 // Count visits to the original clock without judging performance by wall time.
 const original=env(new Proxy(full,{get(data,key){
  if(key==='0')reads++;
  return Reflect.get(data,key,data);
 }}));
 const range=rng(2,23,13.4);
 const one=await fm.locate(a,original,range),single=reads;
 assert.ok(single>0);
 reads=0;
 const copies=await fm.locateMany(a,original,[range,{...range},range]);
 assert.equal(reads,single);
 assert.deepEqual(copies,[one,one,one]);
 assert.notEqual(copies[0].hits,copies[1].hits);
 const mixed=await fm.locateMany(a,env(full),[rng(0,6,2.4),null,rng(1,8.52,4),range,rng(11,17.34,13)]);
 assert.deepEqual(mixed.map(m=>m&&[m.start,m.end,m.peak,m.hits.length]),[
  [81.82,87.82,84.22,7],null,[82.82,90.34,85.82,6],
  [83.82,104.82,95.22,10],[92.82,99.16,94.82,6]
 ]);
 full.fill(0);
 assert.equal(await fm.locate(a,original,range),null);
});

test('a later near-copy still competes across tiles and equal block averages are never proof',async()=>{
 const values=sequence(24,37),a=env(values),range=rng(0,24,12.4);
 const compare=amount=>env(stream([sequence(82,4).slice(0,4091),values,sequence(164,71).slice(0,8197),
  values.map((v,i)=>v+amount*Math.sin(i*1.7))]));
 // Expected anchors from the full per-frame scan on either side of the uniqueness margin.
 assert.equal(await fm.locate(a,compare(.45),range),null);
 const hit=await fm.locate(a,compare(.46),range);
 assert.deepEqual([hit.start,hit.peak,hit.end,hit.confidence],[81.82,94.22,105.82,1]);
 assert.deepEqual(hit.hits.map(h=>h.reference),[2.88,5.78,11.54,12.4,14.42,17.32,20.2]);
 const reversed=values.map((_,i)=>values[i-i%10+9-i%10]);
 assert.equal(await fm.locate(a,env(reversed),range),null);
});

test('large batches keep every requested result and respond to cancellation between probes',async()=>{
 const a=env(sequence(50,81)),b=env(stream([sequence(6,72),a.levels]));
 const ranges=Array.from({length:80},(_,i)=>rng(i/10,20+i/10,12+i/10));
 const hits=await fm.locateMany(a,b,ranges);
 assert.deepEqual(hits.map(hit=>hit.peak),ranges.map((_,i)=>18+i/10));
 const abort=new AbortController();
 setImmediate(()=>abort.abort());
 await assert.rejects(fm.locateMany(a,b,ranges,abort.signal),{name:'AbortError'});
});
