'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const montage=require('../lib/original-montage');
const {identity}=require('../lib/archive-file');
const {url}=require('../lib/archive-discovery');
const {version}=require('../lib/archive');
const footage=require('../lib/footage-match');
const index=require('../lib/vod-sound-index');

const id='45291',other='45678',page=url(id),origin=5995.816;
const video={width:1920,height:1080,duration:390,audio:true};
const first={start:347.32,peak:365.4,end:384.7,kind:'call-challenge',reviewed:true};
const next={start:90,peak:108,end:130,kind:'unit-price'};
const absolute={start:6167.02,peak:6187.74,end:6207.04,confidence:.998};
const local={start:171.16,peak:191.88,end:211.18,confidence:.995};
const later={start:6285,peak:6301,end:6320,confidence:.967};
const shift=(hit,n)=>({...hit,start:hit.start+n,peak:hit.peak+n,end:hit.end+n});

async function fixture(t){
 const DATA=await fs.mkdtemp(path.join(os.tmpdir(),'original-montage-'));
 t.after(()=>fs.rm(DATA,{force:true,recursive:true}));
 const abort=new AbortController(),saved=new Map(),assets=new Map();
 const requests=[],verified=[],accepted=[],records=[],collected=[];
 const job={originalVod:id,stories:{matched:0,edited:0},clipIds:[]};
 const source={platform:'YouTube',kind:'video',file:'reference',media:{...video,width:640,height:360,duration:1200}};
 const config={remote:[absolute],hd:new Map([[first,local],[next,shift(later,-origin)]]),
  stream:{url:'https://example.invalid/original.m3u8',format_id:'1080p60',height:1080,width:1920}};
 async function make(start=origin,duration=390){
  const key=crypto.randomUUID(),file=path.join(DATA,key+'.mp4');
  await fs.writeFile(file,key);
  const sha256=crypto.createHash('sha256').update(key).digest('hex');
  const end=start+duration,proof=identity(await fs.stat(file),sha256);
  const raw={id:key,platform:'Twitch',attributionUrl:page,media:{...video,duration},file,sha256,
   radar:{vod:id,origin:start,mediaEnd:end,identity:proof,muted:[],group:0,version,scan:{start,end},start:0,end:duration}};
  assets.set(file,raw);
  return raw;
 }
 async function existing(whole=false){
  const {radar,...item}=whole?await make(0,12000):await make();
  if(whole)Object.assign(item,{kind:'vod',originalUrl:page});
  else item.originalSegment={vod:id,origin:radar.origin,mediaEnd:radar.mediaEnd,identity:radar.identity};
  saved.set(item.id,item);return item;
 }
 const opts={DATA,job,source,signal:abort.signal,check:()=>{},windows:[first],
  all:()=>[...saved.values()],get:key=>saved.get(key),
  save:(type,s)=>{assert.equal(type,'source');saved.set(s.id,structuredClone(s))},
  event:()=>{},accept:async(s,w)=>{accepted.push({s,w});job.clipIds.push(accepted.length)},
  inspect:async link=>{
   assert.equal(link,page);records.push('inspect');
   return {meta:{originalUrl:page,duration:12000},raw:{id:'v'+id,formats:[config.stream]}};
  },
  probe:async file=>assets.get(file).media,
  reader:{read:async file=>({file,duration:assets.get(file)?.media.duration??source.media.duration}),locate:async(ref,original,window)=>{
   assert.equal(ref.file,source.file);verified.push(window);return config.hd.get(window);
  }},
  locate:async({windows,progress})=>{
   records.push('index');requests.push(windows);progress({seconds:100,total:12000});return config.remote;
  },
  collect:async(v,data,signal,accept)=>{
   records.push('download');
   const raw=await make();collected.push(raw);
   if(config.prepare)await config.prepare(raw,v);
   await accept(raw);
   return {failed:[],absent:[]};
  }};
 return {opts,abort,job,existing,make,config,records,verified,accepted,collected,saved,requests};
}
test('only the requested Twitch original can be a master and a complete import avoids a second fetch',async t=>{
 const f=await fixture(t),s=await f.existing(true);
 const options={preset:'viral-streamer',selection:'auto',range:'story',storyMix:true,language:'en',asr:true,threshold:58};
 assert.equal(montage.request(page,f.opts.source,options),id);
 assert.throws(()=>montage.request('https://www.twitch.tv/channelname',f.opts.source,options));
 assert.throws(()=>montage.request(page,{...f.opts.source,media:video},options));
 for(const changes of [{platform:'YouTube'},{kind:'clip'},{originalUrl:url(other)},{attributionUrl:url(other)},
   {private:true},{watermarkParent:'copy'},{radar:{}},{temporary:true},{media:{...video,width:1440}},
   {media:{...video,audio:false}},{media:{...video,duration:NaN}},{originalSegment:{origin:0,vod:other}}]){
  assert.equal(montage.direct({...s,...changes},id),false);
 }
 f.config.hd.set(first,absolute);
 await montage.match(f.opts);
 assert.deepEqual(f.records,[]);assert.equal(f.accepted[0].s.id,s.id);
 assert.equal(f.accepted[0].w.peak,absolute.peak);
});
test('a newly downloaded fragment cannot rescue a rejected neighbour or one below the VOD threshold',async t=>{
 const f=await fixture(t),weak={...next,start:415,peak:420,end:435};
 f.opts.windows=[first,next,weak];f.config.remote=[absolute,null,{...later,confidence:.934}];
 f.config.hd.set(weak,shift(later,-origin));
 await montage.match(f.opts);
 assert.deepEqual(f.verified,[first]);assert.equal(f.accepted.length,1);
 assert.deepEqual(f.records,['inspect','index','download']);
 assert.deepEqual(f.accepted[0].w,{...local,kind:first.kind,reviewed:true,
   reference:{start:first.start,peak:first.peak,end:first.end}});
 assert.equal(f.accepted[0].s.originalSegment.origin,origin);
 assert.equal(f.accepted[0].s.radar,undefined);assert.equal(f.collected[0].committed,true);
 assert.deepEqual(f.job.stories,{matched:1,edited:1});
});
test('a cached excerpt requires a positive VOD match on each reuse and keeps the lower confidence',async t=>{
 const f=await fixture(t),s=await f.existing();
 f.opts.windows=[first,next];f.config.remote=[null,later];
 f.config.hd.set(next,{...shift(later,-origin),confidence:.998});
 await montage.match(f.opts);
 assert.deepEqual(f.records,['inspect','index']);assert.deepEqual(f.verified,[next]);
 assert.equal(f.accepted[0].s.id,s.id);assert.equal(f.accepted[0].w.confidence,later.confidence);
});
test('a cached file ending just before the reply must yield to another segment covering the entire conversation',async t=>{
 const f=await fixture(t),s=await f.existing();
 const hit={start:6819.94,peak:6862.86,end:6868.16,confidence:.995};
 s.media.duration=600;
 Object.assign(s.originalSegment,{origin:6265.816,mediaEnd:6865.816});
 f.config.remote=[hit];f.config.hd.set(first,shift(hit,-6650));
 f.config.prepare=raw=>Object.assign(raw.radar,{origin:6650,mediaEnd:7040});
 await montage.match(f.opts);
 assert.deepEqual(f.verified,[first]);assert.equal(f.collected.length,1);
 assert.equal(f.accepted[0].s.id,f.collected[0].id);
 assert.equal(f.accepted[0].w.end,hit.end-6650);
});
test('a malformed index does not associate entries with a different reference',async t=>{
 const f=await fixture(t);
 f.opts.windows=[first,next];
 await assert.rejects(montage.match(f.opts),/Onvolledige broncontrole/);
 assert.equal(f.collected.length,0);
});
test('two confirmed moments can share one HD file but an overlapping proposal cannot make another copy',async t=>{
 const f=await fixture(t),copy={...first,start:12,peak:23,end:40};
 f.opts.windows=[first,next,copy];f.config.remote=[absolute,later,shift(absolute,.4)];
 f.config.hd.set(copy,shift(local,.4));
 await montage.match(f.opts);
 assert.equal(f.collected.length,1);assert.equal(f.saved.size,1);
 assert.deepEqual(f.verified,[first,next]);assert.equal(f.accepted.length,2);
 assert.equal(f.accepted[0].s.id,f.accepted[1].s.id);
});
test('a wrong VOD, media clock, truncated group or muted interval is rejected before HD matching',async t=>{
 for(const change of [
  r=>r.vod=other,r=>r.origin*=1000,r=>r.mediaEnd=absolute.peak,
  r=>r.muted=[{start:absolute.start+1,end:absolute.peak}],
  r=>r.identity.sha256='bad'
 ]){
  const f=await fixture(t);f.config.prepare=s=>change(s.radar);
  await montage.match(f.opts);
  assert.equal(f.saved.size,0);assert.equal(f.verified.length,0);
  await assert.rejects(fs.stat(f.collected[0].file),{code:'ENOENT'});
 }
});
test('the setup, peak and ending must independently agree in VOD seconds',async t=>{
 for(const bad of [{start:local.start-1},{peak:local.peak+1},{end:local.end+1},
   {peak:local.peak*1000},{start:NaN},{confidence:.93},{confidence:99}]){
  const f=await fixture(t);f.config.hd.set(first,{...local,...bad});
  await montage.match(f.opts);
  assert.deepEqual(f.verified,[first]);assert.equal(f.accepted.length,0);assert.equal(f.saved.size,0);
  await assert.rejects(fs.stat(f.collected[0].file),{code:'ENOENT'});
 }
});
test('the actual HD file needs its own audio and matching frame dimensions and duration',async t=>{
 for(const bad of [{height:720},{width:1440},{audio:false},{duration:NaN},{duration:388}]){
  const f=await fixture(t);f.opts.probe=async()=>({...video,...bad});
  await montage.match(f.opts);
  assert.equal(f.verified.length,0);assert.equal(f.saved.size,0);
 }
 const f=await fixture(t);f.config.stream.width=1440;
 await assert.rejects(montage.match(f.opts),/Full HD/);
 assert.deepEqual(f.records,['inspect']);
 const g=await fixture(t);
 g.opts.reader.read=async file=>({file,duration:file===g.opts.source.file?1200:290});
 await montage.match(g.opts);
 assert.equal(g.verified.length,0);assert.equal(g.saved.size,0);
});
test('cancellation before acceptance discards an unsaved fragment, an interrupted render keeps its master',async t=>{
 const f=await fixture(t);
 f.opts.reader.locate=async()=>{f.abort.abort();return local};
 await assert.rejects(montage.match(f.opts),{name:'AbortError'});
 assert.equal(f.saved.size,0);await assert.rejects(fs.stat(f.collected[0].file),{code:'ENOENT'});
 const g=await fixture(t);
 g.opts.accept=async()=>{throw Error('interrupted render')};
 await assert.rejects(montage.match(g.opts),/interrupted render/);
 assert.equal(g.collected[0].committed,true);
 assert.ok((await fs.stat(g.collected[0].file)).isFile());
});
test('the source is checked again after acoustic matching and a moved clock is never accepted',async t=>{
 const f=await fixture(t),s=await f.existing();
 f.opts.reader.locate=async()=>{s.originalSegment.origin+=.2;return local};
 await montage.match(f.opts);
 assert.notEqual(f.accepted[0]?.s.id,s.id);
 const g=await fixture(t);
 g.opts.reader.locate=async(ref,original)=>{await fs.appendFile(original.file,'changed');return local};
 await assert.rejects(montage.match(g.opts),/gewijzigd/);
 assert.equal(g.saved.size,0);
});
test('edge handles preserve the story duration threshold while keeping the selected core in place',()=>{
 for(const delta of [-6166,-5210]){
  const hit=shift(absolute,delta),p=montage.range(hit,1000);
  assert.equal(p.start,Math.max(0,hit.start-16));assert.equal(p.end,Math.min(1000,hit.end+15));
  assert.ok(p.mediaStart>=0&&p.mediaEnd<=1000&&p.mediaEnd-p.mediaStart>=245);
 }
});
test('real envelope matching and a cached VOD index agree across independent clocks, offline',async t=>{
 const f=await fixture(t);
 let seed=341;
 const levels=Float32Array.from({length:12000*50},()=>3+6*((seed=(seed*48271)%2147483647)/2147483647));
 const envelope=(a,b)=>({levels:levels.slice(a*50,b*50),hz:50,duration:b-a});
 // Cache 4 bounded verified windows; network, ffmpeg and ASR stay off.
 let part;
 t.mock.method(require('../lib/archive-media'),'collect',async()=>assert.fail('offline cache miss'));
 t.mock.method(footage,'read',async()=>part);
 for(let start=0;start<12000;start+=3000){
  const s=await f.make(start,3000);part=envelope(start,start+3000);
  await index.seed({DATA:f.opts.DATA,source:s,check:()=>{}});
 }
 f.opts.reader={read:async file=>file===f.opts.source.file?envelope(6100,6300):envelope(5996,6386),locate:footage.locate};
 f.opts.windows=[{start:75,peak:91,end:115,kind:'selection'}];
 f.opts.locate=args=>index.locate({...args,offline:true});
 f.config.prepare=s=>{s.radar.origin=5996;s.radar.mediaEnd=6386};
 await montage.match(f.opts);
 assert.equal(f.accepted.length,1);
 const w=f.accepted[0].w;
 assert.deepEqual([w.start,w.peak,w.end],[179,195,219]);
 assert.deepEqual(w.reference,{start:75,peak:91,end:115});
});
