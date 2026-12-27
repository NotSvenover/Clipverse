'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const recovery=require('../lib/live-recovery');
const epoch=Date.UTC(2026,1,1);
const read=file=>fs.readFileSync(require.resolve('../'+file),'utf8');

function monitor(id='m'){
 return {id,url:'https://www.twitch.tv/fixture',platform:'Twitch',captureId:'capture-'+id,
  broadcastId:'Twitch:1234',meta:{platform:'Twitch',broadcastId:'1234'},active:true,status:'live',
  options:{fastLive:true},startedAt:epoch,archiveChanged:'v1',
  archiveClock:{streamId:'1234',channel:'fixture',end:epoch+500000}};
}
const span=(start,end,reason='connection')=>({start:epoch+start,end:epoch+end,reason});
function entry(id,items,other={}){
 return {id:'live-gap-'+String(id).padStart(36,'0'),channel:'fixture',streamId:'1234',monitorId:'m',items,...other};
}

test('three interruptions remain distinct from analysis and round once, after the next confirmed session',()=>{
 const m=monitor(),journal=new Map();
 delete m.archiveClock;delete m.archiveChanged;
 const index=recovery.coverageIndex(()=>[...journal.values()].reverse());
 let base=0;
 // Relative timing of the observed stall, without any production identifiers.
 for(const [i,opened] of [0,127167,256004,392302].entries()){
  const record=recovery.session({monitor:m,meta:m.meta,base,opened:epoch+opened,
   save:(kind,row)=>journal.set(row.id,structuredClone(row))});
  record();
  assert.equal(index([m])(m.id)?.count||0,Math.max(0,i-1));
  base+=i===3?40.176693:30.334312;
  m.capturedSeconds=m.analyzedSeconds=base;
  record();record(true);
 }
 assert.equal(m.lastGapCount,1);
 assert.deepEqual(index([m])(m.id),{count:3,seconds:301});
 assert.equal(m.analysisGaps,undefined);
 assert.equal(journal.size,3);
});

test('unordered overlapping, adjoining and repeated records are merged once and only for the verified broadcast',()=>{
 const m=monitor(),second=monitor('second');
 const journal=[
  entry(1,[span(200001,245000),span(10000,90000),span(300000,340000,'analysis')]),
  entry(2,[span(100000,150000),span(20000,100000),span(10000,90000)]),
  entry(3,[span(310000,380000)],{channel:'other'}),
  entry(4,[span(310000,380000)],{streamId:'789'}),
  entry(5,[span(310000,380000)],{monitorId:second.id}),
  entry(6,[span(550000,600000),span(120000,110000)]),
  entry(7,[span(300000,350000)],{id:'bad'})
 ];
 let reads=0;
 const index=recovery.coverageIndex(kind=>{assert.equal(kind,'live-gap');reads++;return journal});
 let summary=index([m,second]);
 assert.deepEqual(summary(m.id),{count:2,seconds:185});
 assert.deepEqual(summary(second.id),{count:1,seconds:70});
 m.archiveClock.end+=10000;
 for(let i=0;i<20;i++)summary=index([structuredClone(second),structuredClone(m)]);
 assert.equal(reads,1);
 journal[0].items=[];journal[1].items=[];
 m.archiveChanged='v2';
 assert.equal(index([m,second])(m.id),undefined);
 assert.equal(reads,2);
 m.meta.broadcastId='789';
 assert.equal(index([m])(m.id),undefined);
 m.broadcastId='Twitch:789';m.archiveClock.streamId='789';
 assert.deepEqual(index([m])(m.id),{count:1,seconds:70});
 m.url='https://www.twitch.tv/other';
 assert.equal(index([m])(m.id),undefined);
});

test('unknown, mismatched and unconfirmed clocks cannot show historical coverage',()=>{
 const m=monitor(),index=recovery.coverageIndex(()=>assert.fail('unverified monitor read the journal'));
 for(const change of [{archiveChanged:null},{platform:'YouTube'},{archiveClock:null},{broadcastId:'Twitch:789'},
  {meta:{broadcastId:'789'}},{url:'https://example.invalid/fixture'},{archiveClock:{...m.archiveClock,end:NaN}}]){
  assert.equal(index([{...m,...change}])(m.id),undefined);
 }
});

test('compact monitor projection reads the separate journal once and sends only counts and duration',()=>{
 const source=read('server.js'),m=monitor();
 const init=source.slice(source.indexOf('const recordingCoverage='),source.indexOf("app.get('/api/state'"));
 const start=source.indexOf("const monitorRows=records('monitor')");
 const project=source.slice(start,source.indexOf('const removed=new Set',start));
 let reads=0;
 const get=vm.runInNewContext(init+'\n(()=>{'+project+'return monitorState[0]})',{
  require:key=>{assert.equal(key,'./lib/live-recovery');return recovery},
  all:key=>{assert.equal(key,'live-gap');reads++;return [entry(1,[span(60000,96000)])]},
  records:key=>{assert.equal(key,'monitor');return [structuredClone(m)]},
  newest:()=>0,monitors:new Map([[m.id,{}]]),liveAudience:new Map(),monitorJobs:new Map(),monitorClips:new Map()
 });
 assert.deepEqual(get().connectionGaps,{count:1,seconds:36});
 assert.equal(get().active,true);assert.equal(reads,1);
 assert.equal(m.connectionGaps,undefined);
});

// Only run the two existing view functions in memory. No server, document
// navigation, browser process, media decoder or network request is needed.
function view(){
 let now=epoch+500000;
 const m={...monitor(),capturedSeconds:91.002936,analyzedSeconds:91.002936,lastSegmentAt:now,
  scans:3,connectionGaps:{count:3,seconds:301},detail:'Stream opnemen',lastGapCount:0};
 const summary={names:[],channels:[],limit:3,recording:1,until:now+600000,run:'run',
  manual:[{name:'fixture',monitorId:m.id,url:m.url,state:'live',manual:true}]};
 const fields={},events={};
 function node(){
  return {value:'',children:[],dataset:{},parentElement:{},classList:{toggle(){}},setAttribute(){},
   querySelector(){return {}},append(...nodes){this.children.push(...nodes)},replaceChildren(...nodes){this.children=nodes}};
 }
 const el=id=>fields[id]??=node();
 const window={addEventListener:(name,fn)=>events[name]=fn};
 const context={window,document:{createElement:node,getElementById:el},location:{},state:{monitors:[m]},
  Date:class extends Date{static now(){return now}},sessionStorage:{getItem(){}},
  api:async route=>{assert.equal(route,'/api/live-five');return summary},
  statuses:{live:'Live'},esc:String,time:String,image:()=>'',thumbnail:()=>''};
 vm.runInNewContext(read('public/live-channels.js'),context);
 const app=read('public/app.js'),start=app.indexOf('function monitorCard(');
 const card=vm.runInNewContext(app.slice(start,app.indexOf('\n}',start)+2)+'\nmonitorCard',context);
 const text=(i=0)=>el('channels5').children[i].children[1].textContent;
 return {m,summary,el,text,history:()=>card(m),refresh:window.liveChannels.refresh,
  refreshState:()=>events['cv-state'](),advance:n=>now+=n};
}
test('individual session, shared card and history agree, including changes delivered only via studio state',async()=>{
 const x=view();
 await x.refresh();
 for(const text of [x.text(),x.history()]){
  assert.match(text,/1 min 31 s beeld ontvangen/);
  assert.match(text,/Opname eerder 3× onderbroken \(ca\. 5 min 1 s\)/);
  assert.match(text,/Analyse 0 s achter/);
  assert.doesNotMatch(text,/niet geanalyseerd/);
 }
 assert.match(x.history(),/Gemiste stukken/);
 x.m.connectionGaps={count:4,seconds:360};
 x.m.analyzedSeconds-=10;
 x.refreshState();
 assert.match(x.text(),/4× onderbroken \(ca\. 6 min\)/);
 assert.match(x.text(),/Analyse 10 s achter/);
 x.summary.names=['other'];
 x.summary.channels=[{monitorId:'m',name:'other',state:'live',shared:true,broadcastId:'1234'}];
 await x.refresh();
 assert.match(x.el('liveCount52').textContent,/2 gevolgd · 1 in opname/);
 assert.match(x.text(0),/gedeelde uitzending/);
 for(const index of [0,1])assert.equal(x.text(index).match(/onderbroken/g).length,1);
});

test('stale image is provisional, without an invented fourth gap or a reassuring zero lag',async()=>{
 const x=view();
 x.advance(30000);await x.refresh();assert.match(x.text(),/Neemt op/);
 x.advance(1);await x.refresh();
 for(const text of [x.text(),x.history()]){
  assert.match(text,/Geen recent beeld bevestigd/);
  assert.match(text,/3× onderbroken/);
  assert.doesNotMatch(text,/Neemt op|Stream opnemen|Analyse 0 s achter|4×/);
 }
 x.m.lastSegmentAt+=30001;x.refreshState();
 assert.match(x.text(),/Neemt op/);
 assert.doesNotMatch(x.history(),/Geen recent beeld/);
 delete x.m.connectionGaps;x.refreshState();
 assert.doesNotMatch(x.text(),/onderbroken/);
 assert.doesNotMatch(x.history(),/Gemiste stukken/);
});

test('a late alias summary cannot borrow footage or downtime from another broadcast',async()=>{
 const x=view();
 x.summary.names=['other'];
 x.summary.channels=[{monitorId:'m',name:'other',state:'live',shared:true,broadcastId:'987',scans:9,lag:0}];
 await x.refresh();
 assert.match(x.text(0),/Gedeelde uitzending controleren/);
 assert.doesNotMatch(x.text(0),/Neemt op|beeld ontvangen|onderbroken|scans|s achter/);
 assert.match(x.text(1),/Neemt op/);
 assert.match(x.el('liveCount52').textContent,/2 gevolgd · 1 in opname/);
 x.summary.channels[0].broadcastId='1234';await x.refresh();
 assert.match(x.text(0),/3× onderbroken/);
});
