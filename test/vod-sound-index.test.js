'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const {identity}=require('../lib/archive-file');
const {version}=require('../lib/archive');
const {url}=require('../lib/archive-discovery');
const archive=require('../lib/archive-media'),audio=require('../lib/footage-match');
const index=require('../lib/vod-sound-index');
const hz=50,id='456789',env=levels=>({levels,hz,duration:levels.length/hz});
function noise(seconds,seed=8){
 return Float32Array.from({length:seconds*hz},()=>3+6*((seed=(seed*48271)%2147483647)/2147483647));
}
async function fixture(t,length=80){
 const DATA=await fs.mkdtemp(path.join(os.tmpdir(),'vod-sound-'));
 t.after(()=>fs.rm(DATA,{force:true,recursive:true}));
 await fs.mkdir(path.join(DATA,'uploads'));await fs.mkdir(path.join(DATA,'tmp'));
 const full=noise(length),cache=path.join(DATA,'vod-sound-v1',id);
 const formats=['1080p60','160p','360p','120p','100p'].map((format_id,i)=>({
  format_id,height:parseInt(format_id),tbr:240,url:'https://example.invalid/'+i+'.m3u8?secret=hidden',
  protocol:'m3u8_native',vcodec:'h264',acodec:i===3?'none':'aac',has_drm:i===4
 }));
 const vod={id,duration:length,host:'sample',muted:[]};
 const info={meta:{originalUrl:url(id)},raw:{id:'v'+id,formats}};
 Object.defineProperty(vod,'inspection',{value:info});
 const reads=[],requests=[],progress=[],files=[],manifests=[];
 const slice=(a,b)=>env(full.slice(a*hz,b*hz));
 t.mock.method(audio,'read',async file=>{
  reads.push(file);
  const [a,b]=JSON.parse(await fs.readFile(file,'utf8'));
  return slice(a,b);
 });
 async function source(start,end,group=0,muted=[]){
  const file=path.join(DATA,crypto.randomUUID()+'.mp4'),body=JSON.stringify([start,end]);
  await fs.writeFile(file,body);
  const sha256=crypto.createHash('sha256').update(body).digest('hex');
  return {file,sha256,platform:'Twitch',attributionUrl:url(id),media:{duration:end-start,audio:true},
   radar:{version,vod:id,origin:start,mediaEnd:end,start:0,end:end-start,scan:{start,end},group,muted,
    identity:identity(await fs.stat(file),sha256)}};
 }
 const collect=archive.collect;
 let playlist='#EXTM3U\n';
 for(let i=0;i<length;i+=10)playlist+='#EXTINF:'+Math.min(10,length-i)+',\n'+i+'.ts\n';
 const transport=t.mock.method(archive,'download',async(link,signal)=>{
  signal.throwIfAborted();assert.equal(link,formats[1].url);
  manifests.push(link);
  return Buffer.from(playlist);
 });
 const stub=t.mock.method(archive,'collect',async(v,data,signal,accept,opts)=>{
  requests.push(v);
  return collect(v,data,signal,accept,{...opts,
   fetchBytes:opts.fetchBytes||transport,
   mux:async(w,file)=>{files.push(file);await fs.writeFile(file,JSON.stringify([w.origin,w.end]))},
   probe:async file=>{
    const [a,b]=JSON.parse(await fs.readFile(file,'utf8'));
    return {duration:b-a,height:160,audio:true};
   }});
 });
 const base={DATA,vod,reference:slice(10,70),windows:[{start:0,end:32,peak:19},{start:39,end:59,peak:42}],
  check:()=>{},progress:p=>progress.push(p)};
 return {DATA,full,base,reads,requests,progress,files,cache,source,slice,stub,transport,manifests,
  seed:async(...args)=>index.seed({DATA,source:await source(...args),check:base.check}),
  changePlaylist:fn=>playlist=fn(playlist)};
}
test('uses the smallest playable format, reuses verified coverage and joins an HLS boundary on the VOD clock',async t=>{
 const f=await fixture(t),{base}=f;
 await f.seed(20,60);
 const hits=await index.locate(base);
 assert.deepEqual(hits,[{start:10,end:42,peak:29,confidence:1},{start:49,end:69,peak:52,confidence:1}]);
 assert.equal(f.requests.length,1);
 const [request]=f.requests;
 assert.equal(base.vod.inspection.raw.formats.length,5);
 assert.equal(request.inspection.raw.formats.length,1);
 assert.equal(request.inspection.raw.formats[0].format_id,'160p');
 assert.equal(JSON.stringify(request).includes('secret'),false);
 assert.deepEqual(request.picks.map(p=>[p.start,p.end]),[[0,20],[60,80]]);
 assert.equal(f.manifests.length,1);
 assert.deepEqual(f.progress.map(p=>p.seconds),[40,60,80]);
 assert.deepEqual(await fs.readdir(path.join(f.DATA,'uploads')),[]);
 const cached=await fs.readdir(f.cache);
 assert.equal(cached.length,3);
 for(const file of cached){
  const body=await fs.readFile(path.join(f.cache,file));
  assert.ok(body.length<41*hz*4+200);
  for(const s of ['secret','https:','mp4',f.DATA])assert.ok(!body.includes(s));
 }
 assert.deepEqual(await index.locate(base),hits);
 assert.equal(f.manifests.length,2);
 assert.equal(f.requests.length,1);assert.equal(f.reads.length,3);
});
for(const [kind,change] of [['mute','20-muted.ts'],['gap','#EXT-X-GAP\n20.ts'],['discontinuity','#EXT-X-DISCONTINUITY\n20.ts']]){
 test('a new HLS '+kind+' vetoes an old cached match without redownloading media',async t=>{
  const f=await fixture(t),first=await index.locate(f.base);
  assert.equal(first[0].peak,29);assert.equal(first[1].peak,52);
  const reads=f.reads.length,files=f.files.length;
  f.changePlaylist(s=>s.replace('20.ts',change));
  assert.deepEqual(await index.locate(f.base),[null,first[1]]);
  assert.equal(f.manifests.length,2);assert.equal(f.requests.length,1);
  assert.equal(f.reads.length,reads);assert.equal(f.files.length,files);
 });
}
test('one current playlist covers old and missing intervals without fetching unavailable media',async t=>{
 const f=await fixture(t);
 await f.seed(0,40);
 f.changePlaylist(s=>s.replace('20.ts','#EXT-X-GAP\n20.ts').replace('70.ts','70-muted.ts'));
 const hits=await index.locate(f.base);
 assert.equal(hits[0],null);assert.equal(hits[1].peak,52);
 assert.equal(f.manifests.length,1);assert.equal(f.requests.length,1);
 assert.deepEqual(f.requests[0].picks.map(p=>[p.start,p.end]),[[40,70]]);
});
test('offline uses only complete verified coverage, preserving known mutes',async t=>{
 const f=await fixture(t);
 await f.seed(0,70,0,[{start:20,end:30}]);
 const offline={...f.base,offline:true};
 assert.deepEqual(await index.locate(offline),[null,null]);
 await f.seed(70,80);
 const hits=await index.locate(offline);
 assert.equal(hits[0],null);assert.equal(hits[1].peak,52);
 assert.equal(f.manifests.length,0);assert.equal(f.requests.length,0);
});
test('failed or aborted playlist checks never fall back to an older hit',async t=>{
 const f=await fixture(t),controller=new AbortController();
 await f.seed(0,80);
 f.changePlaylist(()=>'<html>unavailable</html>');
 await assert.rejects(index.locate(f.base));
 f.changePlaylist(()=>'#EXTM3U\n');
 await assert.rejects(index.locate(f.base));
 f.changePlaylist(()=>'#EXTM3U\n#EXTINF:10,\n0.ts\n');
 await assert.rejects(index.locate(f.base),{archiveCode:'timing'});
 f.transport.mock.mockImplementation(async link=>{throw Error('Network failed '+link)});
 await assert.rejects(index.locate({...f.base,offline:'false'}),error=>
  error.archiveCode==='temporary'&&!/secret|https:|hidden/.test(error.message));
 const storage=Object.assign(Error('disk'),{code:'CLIPVERSE_STORAGE'});
 f.transport.mock.mockImplementation(async()=>{throw storage});
 await assert.rejects(index.locate(f.base),storage);
 f.transport.mock.mockImplementation(async()=>{controller.abort();return Buffer.from('#EXTM3U\n')});
 await assert.rejects(index.locate({...f.base,signal:controller.signal}),{name:'AbortError'});
 assert.equal(f.requests.length,0);
});
test('overlapping cache spans count once, but two distinct broadcasts of the same words are ambiguous',async t=>{
 const f=await fixture(t,160);
 f.full.set(f.full.slice(0,80*hz),80*hz);
 await f.seed(0,90);await f.seed(70,160);
 assert.deepEqual(await index.locate(f.base),[null,null]);
 assert.deepEqual(f.progress,[{seconds:160,total:160}]);
 assert.equal(f.requests.length,0);
});
test('does not infer dialogue across a mute or HLS clock change even on replay',async t=>{
 const f=await fixture(t);
 f.changePlaylist(s=>s.replace('20.ts','#EXT-X-DISCONTINUITY\n20.ts').replace('50.ts','50-muted.ts'));
 assert.deepEqual(await index.locate(f.base),[null,null]);
 assert.deepEqual(await index.locate(f.base),[null,null]);
 assert.equal(f.requests.length,1);
});
test('an HLS gap does not shift later dialogue',async t=>{
 const g=await fixture(t);
 g.changePlaylist(s=>s.replace('20.ts','#EXT-X-GAP\n20.ts'));
 const hits=await index.locate(g.base);
 assert.equal(hits[0],null);assert.equal(hits[1].peak,52);
});
test('bounds temporary video, overlaps adjacent chunks and discards every temporary upload',async t=>{
 const f=await fixture(t,3330);
 const hits=await index.locate(f.base),p=f.requests[0].picks;
 assert.equal(hits[0].start,10);assert.equal(hits[1].end,69);
 assert.equal(p.length,3);assert.ok(p.every(s=>s.mediaEnd-s.mediaStart<=1506));
 assert.ok(p[0].mediaEnd>p[1].mediaStart);
 assert.equal(f.progress.at(-1).seconds,3330);
 assert.deepEqual(await fs.readdir(path.join(f.DATA,'uploads')),[]);
});
test('seed requires the correct file hash and consistent archive clocks, and never modifies a local source',async t=>{
 const f=await fixture(t),source=await f.source(0,80),opts={DATA:f.DATA,check:()=>{}};
 const badHash='a'.repeat(64);
 for(const bad of [{...source,attributionUrl:url('1')},{...source,radar:{...source.radar,start:1}},
  {...source,sha256:badHash,radar:{...source.radar,identity:{...source.radar.identity,sha256:badHash}}}]){
  await assert.rejects(index.seed({...opts,source:bad}),{archiveCode:'identity'});
 }
 assert.equal(f.reads.length,0);
 assert.equal(await fs.readFile(source.file,'utf8'),'[0,80]');
 const storage=Object.assign(Error('disk'),{code:'CLIPVERSE_STORAGE'});
 await assert.rejects(index.seed({...opts,source,check:n=>{if(n)throw storage}}),storage);
 await assert.rejects(fs.stat(f.cache),{code:'ENOENT'});
});
test('a corrupt envelope is replaced only after validating new audio, and another VOD cannot supply coverage',async t=>{
 const f=await fixture(t);
 await f.seed(0,80);
 const file=path.join(f.cache,(await fs.readdir(f.cache))[0]);
 const data=await fs.readFile(file);data[data.length-1]^=1;await fs.writeFile(file,data);
 const other={...f.base.vod,id:'55',inspection:f.base.vod.inspection};
 await assert.rejects(index.locate({...f.base,vod:other}),{archiveCode:'identity'});
 assert.equal(f.requests.length,0);
 assert.equal((await index.locate(f.base))[0].peak,29);assert.equal(f.requests.length,1);
});
test('cancellation and storage failures do not activate unverified data or leave search video',async t=>{
 const f=await fixture(t),a=new AbortController();
 a.abort();
 await assert.rejects(index.locate({...f.base,signal:a.signal}),{name:'AbortError'});
 assert.equal(f.requests.length,0);
 const b=new AbortController();
 audio.read.mock.mockImplementation(async()=>{b.abort();return f.slice(0,50)});
 await assert.rejects(index.locate({...f.base,signal:b.signal}),{name:'AbortError'});
 assert.deepEqual(await fs.readdir(path.join(f.DATA,'uploads')),[]);
 await assert.rejects(fs.stat(f.cache),{code:'ENOENT'});
});
test('a failed download cannot make a partial search look unique',async t=>{
 const f=await fixture(t);
 await f.seed(0,70);
 f.stub.mock.mockImplementation(async()=>({absent:[],failed:[{start:70,end:80}]}));
 await assert.rejects(index.locate(f.base),{archiveCode:'temporary'});
});
test('no search video is requested for empty or unusable queries or a fully muted archive',async t=>{
 const f=await fixture(t);
 assert.deepEqual(await index.locate({...f.base,windows:[]}),[]);
 assert.deepEqual(await index.locate({...f.base,reference:null}),[null,null]);
 assert.deepEqual(await index.locate({...f.base,windows:[null,{start:10,end:15,peak:13}]}),[null,null]);
 f.base.vod.muted=[{start:0,end:80}];
 assert.deepEqual(await index.locate(f.base),[null,null]);
 assert.equal(f.manifests.length,0);
 assert.equal(f.requests.length,0);
});
test('new mute metadata overrides a verified older cache without requesting the video again',async t=>{
 const f=await fixture(t);
 await f.seed(0,80);
 f.base.vod.muted=[{start:18,end:18.2}];
 const [first,second]=await index.locate(f.base);
 assert.equal(first,null);assert.equal(second.peak,52);
 assert.equal(f.requests.length,0);
});
test('an audio timing mismatch prevents writing cache and always removes the temporary video',async t=>{
 const f=await fixture(t);
 audio.read.mock.mockImplementation(async()=>f.slice(0,39));
 await assert.rejects(index.locate(f.base),{archiveCode:'timing'});
 assert.deepEqual(await fs.readdir(path.join(f.DATA,'uploads')),[]);
 await assert.rejects(fs.stat(f.cache),{code:'ENOENT'});
});

test('one batch sees the current muted timeline and cannot share old search results with the next call',async t=>{
 const f=await fixture(t);
 await f.seed(0,80);
 const original=audio.locateMany;
 const batch=t.mock.method(audio,'locateMany',async(...args)=>original(...args));
 const [a,b]=f.base.windows,query={...f.base,windows:[b,a,b],offline:true};
 const first=await index.locate(query);
 assert.deepEqual(first.map(h=>h.peak),[52,29,52]);
 assert.equal(batch.mock.callCount(),1);
 query.vod.muted=[{start:51,end:53}];
 const second=await index.locate(query);
 assert.deepEqual(second,[null,first[1],null]);
 assert.equal(batch.mock.callCount(),2);
 assert.equal(f.manifests.length,0);
 assert.equal(f.requests.length,0);
});

test('even correctly hashed envelopes with invalid levels cannot establish offline coverage',async t=>{
 const f=await fixture(t);
 await f.seed(0,80);
 const file=path.join(f.cache,(await fs.readdir(f.cache))[0]);
 const data=await fs.readFile(file);
 for(const value of [NaN,Infinity,-.1,11.1]){
  data.writeFloatLE(value,data.indexOf(10,32)+1);
  crypto.createHash('sha256').update(data.subarray(32)).digest().copy(data,0);
  await fs.writeFile(file,data);
  assert.deepEqual(await index.locate({...f.base,offline:true}),[null,null]);
 }
 assert.equal(f.manifests.length,0);
 assert.equal(f.requests.length,0);
});
