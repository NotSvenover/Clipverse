'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {gather,plan}=require('../lib/archive-callback');
const archive=require('../lib/archive');
const cut=require('../public/cut-order');

// Same dialogue as repeated-attempt.test.js, 1,000 seconds into a VOD.
// Each ASR pass sees the overlapping handles on its own local clock.
const script=[
 [10,'One more game.',.8],[10.8,'I swear I’m not addicted.'],
 [88,'Try that answer again.'],[178,'I one more, I’m not addicted, I swear.'],
 [256,'We can get this.'],[369,'One more.',1],[370,'I have to end it on a 600 plus.'],
 [372,'I’m sorry.',.8],[420,'Name a country.'],
 [511,'It was such a good run and then I messed it up.',2.6],[514,'Name a color.']
];
function cue(start,text,duration=2){
 const labels=text.split(' '),step=duration/labels.length;
 return {text,start,end:start+duration,language:'en',quality:.9,timing:'aligned',
  words:labels.map((text,i)=>({text,start:start+i*step,end:start+(i+1)*step-.01}))};
}
function fixture(starts=[1000,1200,1400]){
 return starts.map((start,i)=>{
  const origin=start-150,mediaEnd=start+350,scan={start,end:start+200};
  const radar={version:archive.version,vod:'123456789',streamId:'1234',group:1,date:'2026-01-01',
   format:'mp4',mode:'full',origin,mediaEnd,scan,start:150,end:350};
  const source={id:'s'+i,sha256:String(i+1).repeat(64),creator:'Player',platform:'Twitch',radar,
   media:{width:1920,height:1080,fps:30,sar:'1:1',audio:true,duration:500}};
  const parent={id:'j'+i,options:{preset:'viral-streamer',range:'story',selection:'auto',
   asr:true,storyMix:true,language:'auto',threshold:25}};
  const rows=script.map(([t,...rest])=>cue(t+1000-origin,...rest)).filter(r=>r.start>=0&&r.end<=500);
  return {source,parent,rows,muted:[]};
 });
}
function collect(windows,change=()=>{},read=s=>windows.find(w=>w.source.id===s.id)){
 const anchor=windows.at(-1).source;
 const record={vod:anchor.radar.vod,entries:windows.map(({source:s,parent})=>
  ({sourceId:s.id,jobId:parent.id,scan:s.radar.scan})).reverse()};
 change(record);
 return gather(anchor,record,id=>windows.find(w=>w.source.id===id)?.source,read);
}
const near=(actual,expected)=>assert.ok(Math.abs(actual-expected)<.00001,actual+' vs '+expected);

test('callback keeps one owner per line, four playable parts and both 150-second handles',()=>{
 const windows=fixture(),before=structuredClone(windows);
 const found=collect(windows);
 assert.deepEqual(found.map(w=>w.source.id),['s0','s1','s2']);
 const {callback,pick,pieces,rows}=plan(found);
 assert.equal(callback.anchor,'s2');
 assert.deepEqual(callback.imports,windows.map(({source:s,parent})=>
  ({id:s.id,job:parent.id,hash:s.sha256,origin:s.radar.origin})));
 assert.deepEqual([callback.from,callback.to],[859,1664]);
 assert.deepEqual(pieces.map(p=>[p.source.id,p.start,p.end]),[['s0',9,350],['s1',150,350],['s2',150,414]]);
 assert.ok(pick.start>=150&&callback.to-callback.from-pick.end>=150);
 assert.equal(pick.kind,'last-try');
 assert.equal(pick.peak+callback.from,1511);
 const parts=cut.validated(pick.segments,pick.start,pick.end);
 assert.equal(parts.length,4);
 for(const [i,[start,end]] of [[1009.88,1012.98],[1177.88,1180.18],[1368.88,1372.98],[1510.1,1514]].entries()){
  near(parts[i].start+callback.from,start);
  near(parts[i].end+callback.from,end);
 }
 assert.deepEqual(rows.map(r=>r.text),script.map(r=>r[1]));
 assert.deepEqual(pick.captions,[0,1,3,5,6,7,9].map(i=>rows[i]));
 for(const [i,[t,...rest]] of script.entries()){
  const original=cue(t+1000,...rest),row=rows[i];
  assert.equal(row.words.length,original.words.length);
  for(const k of ['start','end']){
   near(row[k]+callback.from,original[k]);
   row.words.forEach((word,n)=>near(word[k]+callback.from,original.words[n][k]));
  }
 }
 assert.deepEqual(windows,before);
});

test('an isolated webcam montage needs the activity in the opening, not several cuts later',()=>{
 const windows=fixture();
 const row=windows[0].rows[0];
 windows[0].rows[0]=cue(row.start,'One more.',.8);
 assert.equal(plan(collect(windows)),undefined);
});
test('gather stops at ambiguous coverage, failed proof or different analysis settings',()=>{
 const windows=fixture();
 assert.deepEqual(collect(windows,r=>{r.vod='999'}),[]);
 assert.equal(collect(windows,r=>r.entries.push({...r.entries[1]})).length,1);
 assert.equal(collect(windows,r=>{r.entries[1].sourceId='missing'}).length,1);
 assert.deepEqual(collect(windows,undefined,()=>{throw Error('Missing transcript')}),[]);
 windows[1].parent.options.threshold++;
 assert.equal(collect(windows).length,1);
 windows[2].parent.options.storyMix=false;
 assert.deepEqual(collect(windows),[]);
});

test('callbacks cannot cross groups, scan gaps or incompatible audio tracks',()=>{
 for(const change of [s=>s.radar.group++,s=>s.radar.scan.start++,s=>{s.media.audio=false}]){
  const windows=fixture();
  change(windows[2].source);
  assert.equal(collect(windows).length,1);
  assert.equal(plan(windows),undefined);
 }
 const silent=fixture();
 for(const {source:s} of silent)s.media.audio=false;
 assert.equal(plan(collect(silent)),undefined);
});

test('the callback needs complete handles and cannot join files inside a delivery',()=>{
 const short=fixture();
 short[2].source.radar.mediaEnd=1663;
 short[2].source.media.duration=413;
 assert.equal(plan(collect(short)),undefined);
 // The second seam now bisects the statement of the goal at VOD 1371 s.
 const speech=fixture([971,1171,1371]);
 assert.equal(plan(collect(speech)),undefined);
});

test('privacy in skipped speech and confirmed interruptions in kept parts block the callback',()=>{
 const privateGap=fixture();
 privateGap[1].rows.find(r=>r.text==='We can get this.').private=true;
 assert.equal(plan(collect(privateGap)),undefined);
 for(const set of [(w,b)=>{w.source.breaks=[b]},(w,b)=>{w.parent.breaks=[b]},(w,b)=>w.muted.push(b)]){
  const windows=fixture();
  set(windows[1],{start:320,end:321,confirmed:true});
  assert.equal(plan(collect(windows)),undefined);
 }
 const gap=fixture();
 gap[1].source.breaks=[{start:200,end:205,confirmed:true}];
 assert.deepEqual(plan(collect(gap)).regions,[{start:391,end:396,confirmed:true}]);
});

test('existing exports and manual edits reserve actual footage on each import clock',()=>{
 const windows=collect(fixture());
 const exported={sourceId:'s0',start:158,end:164,export:{file:'existing.mp4'}};
 const manual={sourceId:'s2',start:260,end:270,manual:true};
 for(const clip of [exported,manual])assert.equal(plan(windows,[clip]),undefined);
 // Both ends of the montage lie outside the retained goal at local 319–323 s.
 const other={sourceId:'s1',manual:true,start:300,end:336,segments:[{start:300,end:310},{start:330,end:336}]};
 assert.ok(plan(windows,[other]));
 other.segments[0].end=320;
 assert.equal(plan(windows,[other]),undefined);
});

test('a manual clip in an earlier window’s trailing handle also reserves the opening',()=>{
 const windows=collect(fixture([800,1000,1200,1400]));
 const result=plan(windows);
 assert.deepEqual(result.callback.imports.map(s=>s.id),['s1','s2','s3']);
 // The first window contributes no media but contains VOD 1009–1012.
 const manual={sourceId:'s0',start:359,end:362,manual:true};
 assert.equal(plan(windows,[manual]),undefined);
 assert.ok(plan(windows,[{...manual,start:350,end:359}]));
});

test('other windows and previous callbacks reserve the payoff only on the same VOD',()=>{
 const windows=collect(fixture()),vod=windows[0].source.radar.vod;
 for(const [source,start] of [[{id:'later',radar:{vod,origin:1450}},61],
  [{id:'joined',callback:{vod,from:859}},652]]){
  const clip={sourceId:source.id,start,end:start+1,export:{file:'existing.mp4'}};
  assert.equal(plan(windows,[clip],[source]),undefined);
  (source.radar||source.callback).vod='987654321';
  assert.ok(plan(windows,[clip],[source]));
 }
});
