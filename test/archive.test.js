'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const a=require('../lib/archive'),d=require('../lib/archive-discovery'),m=require('../lib/archive-media');
const radar=require('../lib/radar');
const signal=new AbortController().signal;
const row={id:'123456789',duration:'6h42m01s',created_at:'2025-03-29T23:10:00Z',stream_id:'777',user_id:'42',user_name:'Example'};
const vod=d.video(row);
const clip=(id,vod_offset,seconds=15)=>({id,vod_offset,video_id:row.id,broadcaster_id:'42',duration:seconds,title:'Scene',view_count:60});
test('archive request honors explicit ID, source clocks and date validation',()=>{
 const opts=a.request({source:'https://m.twitch.tv/videos/123456789?t=1h08m01s',names:['other'],date:'2023-02-31'});
 assert.deepEqual(opts.targets,[{id:row.id,mark:4081}]);
 assert.equal(a.target('twitch.tv/videos/123456789#t=20m00s').mark,1200);
 assert.deepEqual(a.bounds(3600,{},1200),{start:1050,end:1350,mark:1200});
 assert.deepEqual(a.bounds(1300,{from:1200}),{start:1050,end:1300,mark:1200});
 assert.deepEqual(a.bounds(3600,{from:0,to:10},1200),{start:0,end:10,mark:null});
 assert.equal(a.seconds('4:36:41.7'),16601.7);
 assert.deepEqual(a.target('https://www.twitch.tv/Example/videos'),{name:'example'});
 assert.deepEqual(a.request({names:['A1','a1','B2']}).targets,[{name:'a1'},{name:'b2'}]);
 for(const x of ['https://twitch.tv.evil.test/videos/123','https://user@twitch.tv/videos/123','https://twitch.tv:81/videos/1','file://twitch.tv/videos/1','https://twitch.tv/videos/22?t=oops'])assert.throws(()=>a.target(x));
 for(const body of [{date:'2023-02-29'},{from:'15:93'},{from:-3},{from:40,to:39},{mode:'other'}])assert.throws(()=>a.request({source:'Example',...body}));
 assert.throws(()=>a.request({names:Array(7).fill('alpha')}));
 assert.throws(()=>a.bounds(300,{from:301}));
});
test('an old VOD never requires channel status, recent archives, or a fresh ID',async()=>{
 const calls=[];
 const result=await radar.scan('https://www.twitch.tv/videos/'+row.id+'?t=20m00s',new Set([row.id]),'auto',signal,false,{},
  {helix:async(route,params)=>{calls.push([route,params]);return {data:[row]}}});
 assert.deepEqual(calls,[['videos',{id:row.id}]]);
 assert.equal(result.range.start,1050);
 assert.equal(result.range.end,1350);
 assert.equal(result.picks.length,1);
 assert.equal(result.streamId,'777');
 assert.equal(result.muted,null);
 await assert.rejects(d.lookup({id:row.id},{},new Set(),signal,{helix:async()=>({data:[]})}),{archiveCode:'unavailable'});
 await assert.rejects(d.lookup({id:row.id},{},new Set(),signal,{helix:async()=>({data:[{...row,viewable:'private'}]})}),{archiveCode:'restricted'});
});
test('direct-link metadata fallback rejects mismatched identity and keeps signed links out of reports',async()=>{
 const helix=async()=>a.fail('No account','credentials');
 const info={raw:{id:'v'+row.id,formats:[{url:'https://cdn.test/?secret'}]},meta:{originalUrl:d.url(row.id),duration:7200}};
 const [result]=await d.lookup({id:row.id},{},new Set(),signal,{helix,load:async()=>info});
 assert.equal(result.id,row.id);
 assert.doesNotMatch(JSON.stringify(result),/secret/);
 assert.throws(()=>d.verify({...info,raw:{id:'v42'}},row.id));
 assert.throws(()=>d.verify({...info,raw:{has_drm:true}},row.id));
});
test('walk archive pages with Amsterdam date at the DST boundary and detect repeated cursors',async()=>{
 const helix=async(route,p)=>{
  if(route==='users')return {data:[{id:'42'}]};
  assert.equal(p.first,100);
  if(!p.after)return {data:[{...row,id:'234567891',created_at:'2025-03-31T02:05:00Z'}],pagination:{cursor:'next'}};
  assert.equal(p.after,'next');return {data:[row]};
 };
 const [item]=await d.lookup({name:'example'},{date:'2025-03-30'},new Set([row.id]),signal,{helix});
 assert.equal(item.id,row.id);
 await assert.rejects(d.lookup({name:'example'},{date:'2024-01-02'},new Set(),signal,{helix:async r=>r==='users'?{data:[{id:'42'}]}:{data:[],pagination:{cursor:'same'}}}),{archiveCode:'pagination'});
});
test('viewer cues paginate, deduplicate IDs, ignore missing offsets and preserve two distinct rounds 75 s apart',async()=>{
 const call=[];
 const result=await d.anchors(vod,signal,async(route,p)=>{
  call.push(p);
  assert.equal(route,'clips');
  return p.after?{data:[clip('a',10),clip('b',85),clip('c',88),clip('d',null),{...clip('x',48),video_id:'999'}]}:
   {data:[clip('a',10)],pagination:{cursor:'more'}};
 });
 assert.equal(call.length,2);
 assert.equal(call[1].after,'more');
 assert.ok(Date.parse(call[1].ended_at)>Date.parse(vod.date)+vod.duration*1000);
 assert.equal(result.partial,false);
 assert.deepEqual(d.cluster(result.rows,vod,10).map(p=>[p.offset,p.votes]),[[85,2],[10,1]]);
 assert.equal(d.cluster([clip('a',10),clip('b',24),clip('c',37)],vod,10)[0].duration,42);
});
test('saturated clip pages split into smaller intervals and remain bounded',async()=>{
 let count=0;
 const {partial}=await d.anchors(vod,signal,async()=>({data:Array.from({length:100},(_,i)=>clip('id'+i,i)),pagination:{cursor:String(++count)}}));
 assert.equal(count,24);assert.equal(partial,true);
});
test('default archive discovery covers a long recording through its fractional tail without viewer clips',async()=>{
 const duration=12*3600+.125,requests=[];
 const helix=async route=>{
  requests.push(route);
  if(route==='users')return {data:[{id:'42'}]};
  assert.equal(route,'videos');
  return {data:[{...row,duration:'12h0m0.125s'}]};
 };
 const seen=new Set([row.id]);
 const scan=await radar.scan('example',seen,undefined,signal,false,{},{helix});
 assert.equal(scan.mode,'full');assert.equal(scan.count,'auto');
 assert.deepEqual(requests,['users','videos']);
 assert.deepEqual(a.union(scan.picks),[{start:0,end:duration}]);
 assert.equal(a.duration(scan.picks),duration);
 assert.equal(scan.picks.at(-1).mediaEnd,duration);
 assert.ok(scan.picks.every(p=>p.end-p.start<=300&&p.mediaEnd-p.mediaStart<=600));
 // A story can start in a previous core. At a shared boundary only the
 // second job owns its peak, while both jobs retain the editable context.
 const [first,second]=scan.picks;
 const matches=[first,second].flatMap(core=>{
  const {mediaStart}=core;
  const anchor={scan:core,start:core.start-mediaStart,end:core.end-mediaStart,mode:'full'};
  const peak=first.end-mediaStart;
  return radar.rank([{start:peak-90,peak,end:peak+90}],anchor,0)
   .map(p=>[p.start+mediaStart,p.end+mediaStart]);
 });
 assert.deepEqual(matches,[[first.end-90,first.end+90]]);
 await assert.rejects(radar.scan('example',seen,'auto',signal,true,{},{helix}),{archiveCode:'seen'});
});
test('explicit quick search retains independent discovery without viewer clips or after temporary cue failure',async()=>{
 for(const error of [false,true]){
  const result=await radar.scan('example',new Set(),'auto',signal,false,{mode:'quick'},{helix:async r=>{
   if(r==='users')return {data:[{id:'42'}]};
   if(r==='videos')return {data:[row]};
   if(error)throw Error('429');
   return {data:[]};
  }});
  assert.equal(result.anchorState,error?'limit':'empty');
  assert.equal(result.picks.length,3);assert.equal(result.picks[0].start,0);
  assert.equal(result.picks.at(-1).end,vod.duration);
  assert.ok(a.duration(result.picks)<vod.duration);
 }
});
test('complete scan and resumption cover every requested second once with editable margins',()=>{
 const input={...vod,range:a.bounds(vod.duration,{}),mode:'full'};
 const all=a.plan(input);
 assert.deepEqual(a.union(all),[{start:0,end:vod.duration}]);
 assert.equal(a.duration(all),vod.duration);
 for(const p of all){
  assert.equal(p.mediaStart,Math.max(0,p.start-150));
  assert.equal(p.mediaEnd,Math.min(vod.duration,p.end+150));
 }
 const previous=[{start:0,end:7000},{start:6500,end:9000},{start:10000,end:vod.duration}];
 const gaps=a.plan({...input,mode:'gaps'},previous);
 assert.deepEqual(a.union(gaps),[{start:9000,end:10000}]);
 assert.equal(a.duration(gaps),1000);
 const estimate=a.estimate(gaps);
 assert.ok(estimate.storageMB>estimate.transferMB);
 assert.deepEqual(a.plan(input,all),[]);
 const picks=[{peak:5,score:72},{peak:25,score:93},{peak:60,score:85}];
 const result=radar.rank(picks,{scan:{start:10,end:60},start:10,end:60,mode:'full'},0);
 assert.deepEqual(result.map(p=>[p.peak,p.score]),[[25,93]]);
});
test('manual marks and local cues remain separate from optional viewer clips',()=>{
 const {marks}=a.request({source:'example',marks:'01:08:01, 4100, 4100, 04:36:41'});
 assert.deepEqual(marks,[4081,4100,16601]);
 const picks=a.plan({...vod,range:a.bounds(vod.duration,{}),mode:'quick',marks,cues:[2000,3100]});
 for(const t of [4081,4100,16601,2000,3100])assert.ok(picks.some(p=>p.start<=t&&p.end>t));
 assert.throws(()=>a.request({source:'example',marks:Array(13).fill('1')}));
});
test('a playlist gap, muted span, discontinuity and lost ending keep their own VOD coordinates',()=>{
 const playlist=m.segments(['#EXTM3U','#EXTINF:9.5,','1.ts','#EXT-X-GAP','#EXTINF:8.25,','2.ts',
  '#EXTINF:5,','3-muted.ts','#EXT-X-DISCONTINUITY','#EXTINF:7.25,','4.ts'].join('\n'),'https://cdn.test/path/media.m3u8');
 assert.deepEqual(playlist.gaps,[{start:9.5,end:17.75}]);
 assert.deepEqual(playlist.muted,[{start:17.75,end:22.75}]);
 assert.deepEqual(playlist.breaks,[22.75]);
 const range={start:0,end:40};
 const split=m.split(playlist,[{...range,mediaStart:0,mediaEnd:40}]);
 assert.deepEqual(split.map(w=>[w.origin,w.end]),[[0,9.5],[17.75,22.75],[22.75,30]]);
 assert.deepEqual(a.missing(range,split.map(w=>w.core)),[{start:9.5,end:17.75},{start:30,end:40}]);
});
test('failure classifications never infer a deletion from a missing response',()=>{
 for(const [text,code] of [['403','restricted'],['Video expired','expired'],['Video deleted','deleted'],['not currently live','offline'],['Twitch 429','limit'],['unknown 404','temporary']]){
  assert.equal(a.category(Error(text)).code,code);
 }
});
