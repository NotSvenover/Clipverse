'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const d=require('../lib/archive-discovery'),m=require('../lib/archive-media'),a=require('../lib/archive');
const id='987654',signal=new AbortController().signal;
const meta={kind:'vod',platform:'Twitch',originalUrl:d.url(id),published:'2026-12-31T02:43:06Z',duration:600,liveStatus:'live'};
const raw={is_live:true,was_live:true,live_status:'is_live',extractor_key:'TwitchVod',id:'v'+id,duration:600,
 formats:[{url:'https://example.test/hd.m3u8',format_id:'1080p60',height:1080,fps:60}]};
const range={start:200,end:290},opts={mode:'full',from:200,to:290};
const pl=['#EXTM3U','#EXT-X-PLAYLIST-TYPE:EVENT','#EXT-X-MEDIA-SEQUENCE:0','#EXT-X-TWITCH-ELAPSED-SECS:0.000',
 '#EXT-X-PROGRAM-DATE-TIME:2026-12-31T02:43:03.616Z',...Array.from({length:60},(_,i)=>'#EXTINF:10.000,\n'+i+'.ts')].join('\n');
const services={load:async()=>({raw,meta}),helix:async()=>a.fail('No account','credentials')};
const discover=(t={id},o=opts,s=services)=>d.discover(t,o,new Set(),signal,s);
test('only an explicitly timed public Twitch archive is eligible while live',async()=>{
 assert.throws(()=>d.verify({raw,meta},id),{archiveCode:'growing'});
 for(const change of [{has_drm:true},{is_advertisement:true},{id:null},{id:'v99'},{extractor_key:'TwitchStream'},
  {was_live:false},{is_live:false},{availability:'subscriber_only'},{duration:undefined}])
  assert.throws(()=>d.verify({raw:{...raw,...change},meta},id,range));
 for(const change of [{originalUrl:'https://www.twitch.tv/channel'},{kind:'stream'},{platform:'YouTube'},{published:null}])
  assert.throws(()=>d.verify({raw,meta:{...meta,...change}},id,range));
 for(const o of [{},{from:310},{from:1,to:451},{...opts,mode:'gaps'}])
  await assert.rejects(discover({id},o),{archiveCode:'growing'});
 const vod=await discover({id,mark:200},{mode:'quick'});
 assert.ok(vod.fixedWindow);
 assert.deepEqual(vod.range,{start:50,end:350,mark:200});
 assert.ok(!JSON.stringify(vod).includes('hd.m3u8'));
});
test('reads only a completed historical window with the original 150s handles, with and without Helix',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'cv-event-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 fs.mkdirSync(path.join(dir,'uploads'));
 for(const s of [services,{helix:async()=>({data:[{id,created_at:meta.published,duration:'10m',viewable:'public'}]})}]){
  const vod=await discover({id},opts,s);
  const accepted=[];
  const result=await m.collect(vod,dir,signal,async x=>accepted.push(x),{
   load:services.load,fetchBytes:async()=>Buffer.from(pl
    .replace('20.ts','#EXT-X-PROGRAM-DATE-TIME:2026-12-31T02:46:23.625Z\n20.ts')
    .replace('40.ts','#EXT-X-PROGRAM-DATE-TIME:2026-12-31T02:49:43.632Z\n40.ts')
    .replaceAll('\n','\r\n')),
   mux:async(w,file)=>{assert.equal(w.items.length,39);fs.writeFileSync(file,'placeholder')},
   probe:async()=>({height:1080,fps:60,duration:390,audio:true})});
  assert.deepEqual(result.failed,[]);
  assert.equal(accepted.length,1);
  assert.deepEqual(accepted[0].radar.scan,range);
  assert.equal(accepted[0].radar.origin,50);
  assert.equal(accepted[0].radar.mediaEnd,440);
 }
});
test('rejects sliding, incomplete or misaligned live playlists before any segment or output',async()=>{
 const vod=await discover();
 for(const bad of [pl.replace('EVENT','VOD'),pl.replace('SEQUENCE:0','SEQUENCE:2'),pl.replace('0.000\n#EXT-X-PROGRAM','7.000\n#EXT-X-PROGRAM'),
  pl.replace('02:43','02:44'),pl.replace('PROGRAM-DATE-TIME','UNKNOWN'),pl.replace('EVENT','EVENT\n#EXT-X-PLAYLIST-TYPE:EVENT'),
  pl.replace('20.ts','#EXT-X-PROGRAM-DATE-TIME:2026-12-31T02:43:03.616Z\n20.ts'),
  pl.replace('20.ts','#EXT-X-PROGRAM-DATE-TIME:2026-12-31T02:46:33.616Z\n20.ts'),
  pl.replace('20.ts','#EXT-X-PROGRAM-DATE-TIME:2026-12-31T02:46:24.616Z\n20.ts'),
  pl.replace('20.ts','#EXT-X-PROGRAM-DATE-TIME:2026-12-31T02:46:23.616Z\n#EXT-X-PROGRAM-DATE-TIME:2026-12-31T02:46:23.623Z\n20.ts'),
  pl.replace('20.ts','#EXT-X-PROGRAM-DATE-TIME:invalid\n20.ts'),
  pl.replace('20.ts','#EXT-X-GAP\n20.ts'),pl.replace('20.ts','#EXT-X-DISCONTINUITY\n20.ts'),
  pl.slice(0,pl.indexOf('\n#EXTINF:10.000,\n41.ts')),pl+'\n#EXT-X-SKIP:SKIPPED-SEGMENTS=3',pl+'\n#EXT-X-ENDLIST']){
  let count=0;
  await assert.rejects(m.collect(vod,'',signal,assert.fail,{fetchBytes:async()=>{count++;return Buffer.from(bad)},mux:assert.fail}),{archiveCode:'growing'});
  assert.equal(count,1);
 }
 for(const change of [{mediaEnd:300},{mediaStart:62},{end:301,mediaEnd:451}]){
  const fake={...vod,picks:[{...vod.picks[0],...change}]};
  await assert.rejects(m.collect(fake,'',signal,assert.fail,{load:services.load,fetchBytes:async()=>Buffer.from(pl),mux:assert.fail}),{archiveCode:'growing'});
 }
});
test('sparse event clocks tolerate bounded rounding without changing completed VOD parsing',()=>{
 const base=raw.formats[0].url,tag='#EXT-X-PROGRAM-DATE-TIME:',zero=Date.parse(meta.published);
 const date=ms=>tag+new Date(zero+ms).toISOString();
 const prefix=['#EXTM3U',date(0),...Array.from({length:3000},(_,i)=>'#EXTINF:10.000,\n'+i+'.ts')].join('\n');
 const tail=drift=>prefix+'\n'+date(30000000+drift)+'\n#EXTINF:10,\n3000.ts';
 assert.equal(m.segments(tail(1200),base,true).duration,30010);
 assert.throws(()=>m.segments(tail(1600),base,true),{archiveCode:'growing'});
 assert.equal(m.segments(tail(1600),base).duration,30010);
 // Whole-second program tags lose sub-second precision. A gap still
 // advances the clock even though no media URI is fetched for it.
 const gap=['#EXTM3U',date(0),'#EXT-X-GAP','#EXTINF:9.8,','0.ts',date(9000).replace('.000Z','Z'),'#EXTINF:10,','1.ts'];
 assert.equal(m.segments(gap.join('\n'),base,true).parts[0].at,9.8);
});
