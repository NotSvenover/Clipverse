'use strict';
const fs=require('node:fs'),vm=require('node:vm');
const test=require('node:test'),assert=require('node:assert/strict');
const script=name=>fs.readFileSync(require.resolve('../public/'+name),'utf8');
function studio(clock={}){
 const nodes=new Map(),events={},live=[],actions=[],views=[];
 const html=script('index.html');
 for(const m of html.matchAll(/id="([\w-]+)"/g)){
  const id=m[1],node={value:'',dataset:{},checked:false,hidden:false,innerHTML:'',disabled:false,focus(){},scrollIntoView(){},
   addEventListener(type,fn){this['on'+type]=fn},querySelectorAll(){return []},replaceChildren(){this.innerHTML=''}};
  nodes.set('#'+id,node);
 }
 for(const id of ['#batchAdd input','#batchPicker summary','#ytLookup button[type=submit]'])nodes.set(id,{focus(){}});
 const $=s=>{assert.ok(nodes.has(s),'Missing DOM control '+s);return nodes.get(s)};
 const modes=html.match(/<select id="archiveMode"[^>]*>(.*?)<\/select>/s)[1];
 const archiveMode=modes.match(/<option value="([^"]+)" selected/)?.[1]??modes.match(/<option value="([^"]+)"/)[1];
 for(const [id,value] of Object.entries({archiveMode,archiveQuality:'scan',archiveChoice:'0',radarLength:'story',radarCount:'auto',
  humorOnly:'mixed',batchCount:'auto',batchMinutes:'30',ytKind:'videos',ytCount:'auto',ytMinutes:'60'}))$('#'+id).value=value;
 const state={monitors:[],sources:[],jobs:[],clips:[],radar:{active:false,results:[]}};
 const window={addEventListener(key,fn){events[key]=fn},liveChannels:{prefill(...args){live.push(args)}},clipLibrary:{open(options){views.push(options)}}};
 const env={window,state,$,location:{hash:'#batch'},localStorage:{getItem(){},setItem(){}},requestAnimationFrame:cb=>cb(),active:()=>false,
  source:id=>state.sources.find(s=>s.id===id),esc:s=>String(s).replaceAll('<','&lt;'),exported:()=>true,
  update:(s,html)=>{$(s).innerHTML=html},api:async()=>[],post:async(path,payload)=>{
   actions.push({path,payload});
   if(path==='/api/radar/preview')return [{name:'<creator>',date:'2025-03-29T00:00:00Z',vod:'5678',duration:3600,
    range:{start:1050,end:1350,mark:1200},mode:payload.mode,estimate:{windows:1,transferMB:150,storageMB:150}}];
   if(path==='/api/urls/recognize')return {url:'https://www.youtube.com/@sample/live',platform:'YouTube',kind:'channel'};
   return {};
  }};
 $('#batchMinutes').parentElement={firstChild:{}};
 const context=vm.createContext({...env,...clock});
 for(const name of ['batch.js','youtube-radar.js'])vm.runInContext(script(name),context);
 events['cv-state']();
 return {$,window,live,actions,views,state,events};
}
const submit={preventDefault(){}};
test('Start and queue share verified review totals including between jobs, without extra polling',async()=>{
 const item={vod:'12345',name:'<channel>',duration:3600,state:'pending',status:'fetching',mode:'full',range:{start:0,end:3600},
  windows:[],gaps:[],mediaGaps:[],stages:{},seconds:{review:1800,pending:60,media:3456},remainingMinutes:45};
 const location={hash:'#home'};
 let calls=0;
 const {$,events,state}=studio({location,api:async route=>{assert.equal(route,'/api/radar/coverage');calls++;return [item]}});
 const tick=async()=>{events['cv-state']();await new Promise(resolve=>setImmediate(resolve))};
 assert.equal(calls,0);
 state.radar={active:true,results:[{name:item.name,vod:item.vod,mode:item.mode,jobs:[]}]};
 await tick();await tick();
 const html=$('#homeArchive').innerHTML;
 assert.match(html,/&lt;channel>/);
 assert.match(html,/50% beoordeeld/);
 assert.match(html,/00:30:00 van 01:00:00 · nog ongeveer 45 min/);
 assert.doesNotMatch(html,/3456/);
 location.hash='#queue';events.hashchange();
 assert.equal($('#queueArchive').innerHTML,html);
 assert.equal(calls,1);
 item.seconds.review=360;delete item.remainingMinutes;
 state.radar.active=false;
 state.jobs=[{id:'p',archiveVersion:'v',status:'running'}];
 await tick();
 assert.match($('#queueArchive').innerHTML,/10% beoordeeld/);
 assert.doesNotMatch($('#queueArchive').innerHTML,/ongeveer/);
 state.jobs[0].status='done';await tick();
 assert.equal($('#homeArchive').innerHTML,'');
 assert.equal($('#queueArchive').innerHTML,'');
 assert.equal(calls,2);
});
test('a late response cannot leave an old full VOD on Start, and a sample never appears as full',async()=>{
 const late=Promise.withResolvers(),location={hash:''};
 const {$,state,events}=studio({location,api:()=>late.promise});
 state.radar={active:true,results:[{mode:'full',vod:'5678',jobs:[]}]};
 events['cv-state']();state.radar.active=false;events['cv-state']();
 late.resolve([{mode:'full',duration:60,status:'fetching',range:{start:0,end:60},seconds:{review:15}}]);
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal($('#homeArchive').innerHTML,'');
 state.radar={active:true,results:[{mode:'quick',vod:'5678',jobs:[]}]};events['cv-state']();
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal($('#homeArchive').innerHTML,'');
});
test('live gap lookup remains a preview until the user starts the precise time range',async()=>{
 const actions=[],liveGap='mock-event';
 const {$}=studio({post:async(path,body)=>{
  actions.push({path,body});
  if(path==='/api/radar/preview')return [{name:'channel',vod:'5678',liveGap,mode:'gaps',range:{start:334,end:476},
    estimate:{windows:1,transferMB:110,storageMB:110}}];
  return {};
 }});
 const button={dataset:{missed:liveGap}};
 await $('#archiveMissedRows').onclick({target:{closest:()=>button}});
 assert.equal(actions.length,1);assert.equal(actions[0].path,'/api/radar/preview');
 assert.equal($('#archiveStart').value,334);
 assert.equal($('#archiveEnd').value,476);
 assert.match($('#radarStatus').textContent,/geschat/);
 assert.equal($('#radarGo').textContent,'Analyseer dit stuk');
 $('#archiveStart').value='334';$('#archiveEnd').value='476';
 await $('#radarGo').onclick();
 assert.equal(actions.length,2);
 assert.equal(actions[1].body.source,'5678');assert.equal(actions[1].body.mode,'gaps');assert.equal(actions[1].body.liveGap,liveGap);
});
test('editing the source while a live gap is loading cannot select the old result',async()=>{
 const late=Promise.withResolvers();
 const {$}=studio({post:()=>late.promise});
 const button={dataset:{missed:'target'}};
 const pending=$('#archiveMissedRows').onclick({target:{closest:()=>button}});
 $('#archiveSource').value='another';$('#archiveSource').oninput();
 late.resolve([{name:'old',vod:'5678',liveGap:'target',range:{start:1,end:60},estimate:{windows:1}}]);
 await pending;assert.equal($('#archiveSource').value,'another');assert.equal($('#archiveOptions').hidden,true);
});
test('job and source refresh update the archive proof, preserve manual options and invalidate stale previews',async()=>{
 const item={id:'gap',start:100000,end:197000,channel:'fixture',reason:'connection',evidence:'source'};
 const snapshots=[],calls=[],preview=Promise.withResolvers();
 let phase='open',reads=0;
 const {$,state,events}=studio({
  api:async path=>{
   if(path!=='/api/radar/missed')return [];
   reads++;
   return [{...item,archiveStatus:phase}];
  },
  post:path=>{calls.push(path);return preview.promise}
 });
 const tick=async()=>{events['cv-state']();await new Promise(resolve=>setImmediate(resolve));snapshots.push($('#archiveMissedRows').innerHTML)};
 await tick();await tick();
 assert.equal(reads,1);
 const pending=$('#archiveMissedRows').onclick({target:{closest:()=>({dataset:{missed:item.id}})}});
 const job={id:'job',archiveVersion:'v',status:'queued'};
 state.jobs.push(job);phase='queued';await tick();
 preview.resolve([{name:'fixture',vod:'5678',liveGap:item.id,range:{start:0,end:157},estimate:{windows:1}}]);
 await pending;
 assert.equal($('#archiveOptions').hidden,true);
 assert.equal($('#archiveSource').value,'');
 assert.match(snapshots.at(-1),/Al in de wachtrij/);
 assert.doesNotMatch(snapshots.at(-1),/Vind opname/);
 for(const [status,label] of [['running','loopt'],['paused','Gepauzeerd'],['failed','mislukt']]){
  job.status=phase=status;await tick();assert.ok(snapshots.at(-1).includes(label));
 }
 assert.match(snapshots.at(-1),/Vind opname/);
 job.status='done';phase='complete';
 state.sources.push({id:'s',name:'file',radar:{version:'v'},missing:false});
 await tick();
 assert.match(snapshots.at(-1),/Archief volledig nagekeken/);
 assert.doesNotMatch(snapshots.at(-1),/Vind opname|hersteld/);
 assert.match($('#archiveMissedTitle').textContent,/1 van 1 nagekeken/);
 state.sources[0].missing=true;phase='stale';await tick();
 assert.match(snapshots.at(-1),/gewijzigd of weg.*Vind opname/);
 assert.deepEqual(calls,['/api/radar/preview']);
});
test('a failed manual lookup and a stopped import both allow a fresh lookup without launching a second job',async()=>{
 const item={id:'gap',start:100000,end:197000,channel:'fixture',reason:'connection'};
 const calls=[];
 let phase='open';
 const {$,state,events}=studio({
  location:{get hash(){return '#batch'},set hash(value){assert.equal(value,'batch')}},
  api:async path=>path==='/api/radar/missed'?[{...item,archiveStatus:phase}]:[],
  post:async path=>{
   calls.push(path);
   if(calls.length===1)throw Error('Niet beschikbaar.');
   return [{name:'fixture',vod:'5678',liveGap:item.id,range:{start:0,end:157},estimate:{windows:1}}];
  }
 });
 const button={dataset:{missed:item.id}};
 const find=()=>$('#archiveMissedRows').onclick({target:{closest:()=>button}});
 await find();
 assert.equal(button.disabled,false);
 assert.match($('#archiveMissedNote').textContent,/Niet beschikbaar/);
 await find();
 assert.equal($('#radarGo').hidden,false);
 phase='fetching';state.radar.active=true;events['cv-state']();
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal($('#radarGo').hidden,true);
 phase='interrupted';state.radar.active=false;events['cv-state']();
 await new Promise(resolve=>setImmediate(resolve));
 assert.match($('#archiveMissedRows').innerHTML,/onderbroken.*Vind opname/);
 await find();
 assert.equal($('#radarGo').hidden,false);
 assert.deepEqual(calls,Array(3).fill('/api/radar/preview'));
});
test('an open panel rechecks file identity, withdraws unverified results and recovers after a failed refresh',async()=>{
 const item={id:'gap',start:100000,end:197000,channel:'fixture',reason:'connection'};
 let now=1000,reads=0;
 const {$,events}=studio({
  Date:class extends Date{static now(){return now}},
  api:async path=>{
   if(path!=='/api/radar/missed')return [];
   if(++reads===2)throw Error('Offline');
   return [{...item,archiveStatus:reads===1?'complete':'stale'}];
  }
 });
 const tick=async()=>{events['cv-state']();await new Promise(resolve=>setImmediate(resolve))};
 $('#archiveMissed').open=true;await tick();
 assert.match($('#archiveMissedRows').innerHTML,/volledig nagekeken/);
 now+=29999;await tick();assert.equal(reads,1);
 now++;await tick();assert.equal(reads,2);
 assert.doesNotMatch($('#archiveMissedRows').innerHTML,/volledig nagekeken/);
 assert.match($('#archiveMissedTitle').textContent,/onbekend/);
 await tick();assert.equal(reads,3);
 assert.match($('#archiveMissedRows').innerHTML,/gewijzigd of weg.*Vind opname/);
});
test('a late response for an older job cannot replace the current gap list',async()=>{
 const stale=Promise.withResolvers();
 let first=true;
 const item={id:'gap',start:100000,end:197000,channel:'fixture',reason:'connection'};
 const {$,state,events}=studio({api:async path=>{
  if(path!=='/api/radar/missed')return [];
  if(first){first=false;return stale.promise}
  return [{...item,archiveStatus:'partial'}];
 }});
 state.jobs.push({id:'job',archiveVersion:'v',status:'done'});events['cv-state']();
 stale.resolve([{...item,archiveStatus:'complete'}]);
 await new Promise(resolve=>setImmediate(resolve));
 assert.match($('#archiveMissedRows').innerHTML,/deels nagekeken.*Vind opname/);
});
test('archive picker keeps the exact link time, previews before import and escapes provider text',async()=>{
 const {$,window,actions}=studio();
 const url='https://www.twitch.tv/videos/5678?t=20m00s';
 window.archivePicker.prefill(url);
 assert.equal($('#archiveSource').value,url);assert.equal(actions.length,0);
 assert.match($('#archiveHint').textContent,/2½ minuut/);
 await $('#archiveLookup').onsubmit(submit);
 assert.equal(actions[0].path,'/api/radar/preview');assert.equal(actions[0].payload.source,url);
 assert.equal(actions[0].payload.mode,'full');
 assert.equal($('#radarGo').hidden,false);
 assert.doesNotMatch($('#archiveChoice').innerHTML,/<creator>/);
 assert.match($('#archiveEstimate').textContent,/150 MB/);
 await $('#radarGo').onclick();
 assert.equal(actions[1].path,'/api/radar');assert.equal(actions[1].payload.source,'5678');assert.equal(actions[1].payload.from,1200);
 assert.equal(actions[1].payload.mode,'full');
});
test('history reports reviewed time separately from downloaded footage and an optional estimate',async()=>{
 const item={vod:'12345',name:'A',state:'pending',status:'fetching',mode:'full',range:{start:0,end:3600},
  windows:[],gaps:[],mediaGaps:[],stages:{},seconds:{review:3599.8,pending:.2,media:3600},remainingMinutes:65};
 const {$,events,state}=studio({api:async route=>route==='/api/radar/coverage'?[item]:[]});
 await new Promise(resolve=>setImmediate(resolve));
 const html=()=>$('#archiveHistory').innerHTML;
 assert.match(html(),/99% beoordeeld · nog ongeveer 1 uur 5 min/);
 item.state='complete';item.seconds.review=3600;item.seconds.pending=0;delete item.remainingMinutes;
 state.jobs.push({id:'recheck',status:'done',extraStories:'parent'});
 events['cv-state']();
 await new Promise(resolve=>setImmediate(resolve));
 assert.match(html(),/100% beoordeeld/);
 assert.doesNotMatch(html(),/nog ongeveer/);
});
test('default picker explains full coverage and cost and still offers explicit sampling',async()=>{
 const {$,window,actions}=studio();
 assert.equal($('#archiveMode').value,'full');
 window.archivePicker.prefill('5678');
 assert.equal($('#archiveMode').value,'full');
 assert.equal($('#archiveMarksPanel').hidden,true);
 assert.match($('#archiveHint').textContent,/hele opname.*tijd, dataverkeer en opslag/);
 window.archivePicker.prefill('5678','quick');
 assert.match($('#archiveHint').textContent,/Steekproef/);
 assert.equal($('#archiveMarksPanel').hidden,false);
 await $('#archiveLookup').onsubmit(submit);
 await $('#radarGo').onclick();
 assert.deepEqual(actions.map(a=>a.payload.mode),['quick','quick']);
});
test('batch and YouTube live entries each open the same populated live form without starting monitors',async()=>{
 const {$,live,actions}=studio();
 for(const value of ['First','Second']){
  const input={value};
  $('#batchAdd').onsubmit({...submit,target:{querySelector(){return input}}});
 }
 await $('#batchRun').onclick();
 assert.deepEqual([...live[0][0]],['first','second']);assert.equal(live[0][1],30);
 $('#ytInput').value='@sample';$('#ytKind').value='live';$('#ytKind').oninput();
 await $('#ytLookup').onsubmit(submit);
 assert.equal(live[1][0],'https://www.youtube.com/@sample/live');assert.equal(live[1][1],60);
 assert.deepEqual(actions.map(a=>a.path),['/api/urls/recognize']);
});
test('resume preserves the requested source range and opens results in the shared collection',async()=>{
 const {$,state,actions,views}=studio();
 const click=dataset=>$('#archiveHistory').onclick({target:{closest(){return {dataset}}}});
 await click({resume:'5678',begin:'25',end:'600'});
 assert.equal(actions.length,0);
 await $('#radarGo').onclick();
 const {mode,source,from,to}=actions[0].payload;
 assert.deepEqual([mode,source,from,to],['gaps','5678','25','600']);
 state.sources.push({id:'s',radar:{vod:'5678'}});
 state.clips.push({id:'c',sourceId:'s'},{id:'other',sourceId:'elsewhere'});
 await click({archiveFilter:'5678'});
 assert.deepEqual([...views[0].clipIds],['c']);assert.equal(views[0].view,'clips');
});
test('batch picker shows the inherited end before navigation, preserving the requested duration',async()=>{
 const {$,window,live,events}=studio();
 window.liveChannels.groupTiming=()=>({end:'tot 18:20'});
 $('#batchAdd').onsubmit({...submit,target:{querySelector(){return {value:'First'}}}});
 events['cv-state']();
 assert.match($('#batchMinutes').parentElement.firstChild.textContent,/tot 18:20/);
 assert.equal($('#batchMinutes').disabled,true);
 await $('#batchRun').onclick();assert.equal(live[0][1],30);
 window.liveChannels.groupTiming=()=>({});
 events['cv-state']();assert.equal($('#batchMinutes').disabled,false);
});
test('one opt-in timer owns offset windows and releases on disable or page exit',async()=>{
 let held=false,now=0;
 const hour=3600000;
 const navigator={locks:{async request(key,options,callback){
  assert.equal(key,'clipverse.archive.hourly');assert.equal(options.ifAvailable,true);
  if(held)return callback(null);
  held=true;try{return await callback({name:key})}finally{held=false}
 }}};
 function view(){
  const document={hidden:false},timers=new Set();
  const x=studio({navigator,document,Date:class extends Date{static now(){return now}},
   setInterval(fn,ms){assert.equal(ms,hour);timers.add(fn);return fn},clearInterval(fn){timers.delete(fn)}});
  x.$('#batchAdd').onsubmit({...submit,target:{querySelector(){return {value:'First'}}}});
  const enable=value=>{const box=x.$('#radarAuto');box.checked=value;box.onchange({target:box})};
  return {...x,enable,timers,document,tick:()=>Promise.all([...timers].map(fn=>fn()))};
 }
 const first=view(),second=view();
 assert.equal(first.timers.size+second.timers.size,0);
 first.$('#archiveMode').value='quick';first.$('#archiveMode').oninput();
 first.enable(true);now+=hour/2;second.enable(true);
 first.window.archivePicker.prefill('5678');
 assert.equal(second.$('#radarAuto').checked,false);
 assert.match(second.$('#radarStatus').textContent,/ander venster/);
 assert.equal(first.timers.size+second.timers.size,1);
 now+=hour/2;await first.tick();now+=hour/2;await second.tick();
 assert.deepEqual(first.actions.map(a=>[a.path,...a.payload.names,a.payload.latestOnly]),[['/api/radar','first',true]]);
 assert.equal(first.actions[0].payload.mode,'quick');
 assert.equal(second.actions.length,0);
 now+=hour;first.document.hidden=true;await first.tick();assert.equal(first.actions.length,1);
 first.enable(false);await new Promise(setImmediate);assert.equal(held,false);
 second.enable(true);assert.equal(second.timers.size,1);
 now+=hour;await second.tick();assert.equal(second.actions.length,1);
 assert.equal(second.actions[0].payload.mode,'full');
 second.events.pagehide();await new Promise(setImmediate);assert.equal(held,false);assert.equal(second.timers.size,0);
});
test('without cross-window locks hourly checking stays off, manual archive checks still work',async()=>{
 const {$,actions}=studio();
 $('#batchAdd').onsubmit({...submit,target:{querySelector(){return {value:'First'}}}});
 const box=$('#radarAuto');box.checked=true;box.onchange({target:box});
 assert.equal(box.checked,false);assert.match($('#radarStatus').textContent,/handmatig/);
 await $('#radarGo').onclick();assert.equal(actions[0].payload.latestOnly,false);
});


function comparisonUi(overrides={}){
 const original={id:'match',clipId:'clip',sourceId:'archive',liveId:'live',choices:[],evidence:[],eligible:false,
  conflict:{},timing:{reference:{start:3},source:{start:40}},...overrides};
 const actions=[];
 let respond;
 const ui=studio({post:async(path,payload)=>{
  actions.push({path,payload});
  if(!payload.diagnostic)return original;
  return new Promise(resolve=>{respond=result=>resolve({...original,...result})});
 }});
 const box=ui.$('#archiveCompare');
 const controls={},players=[0,1].map(()=>({pause(){this.paused=true},parentNode:{firstChild:{}}}));
 let focused;
 box.querySelectorAll=()=>players;
 box.querySelector=key=>{
  if(!box.innerHTML.includes(key.slice(1,key.startsWith('[')?-1:undefined)))return null;
  return controls[key]??={focus(){focused=key}};
 };
 box.contains=button=>!!box.innerHTML&&Object.values(controls).includes(button);
 return {actions,box,players,focus:()=>focused,
  compare:()=>ui.$('#archiveHistory').onclick({target:{closest:()=>({dataset:{compare:'clip',source:'archive'}})}}),
  reply:result=>respond(result),get:key=>box.querySelector('['+key+']')};
}

test('a changing soundtrack clock explains why a draft is unavailable without offering a false fix',async()=>{
 for(const delta of [420,undefined,'<u>',0]){
  const ui=comparisonUi({soundDriftMs:delta,conflict:null});
  await ui.compare();
  assert.equal(!!ui.get('data-archive-drift'),delta===420);
  if(delta===420)assert.match(ui.box.innerHTML,/420 ms.*korter fragment/);
  assert.doesNotMatch(ui.box.innerHTML,/archiveCopy"|data-check-conflict|<u>/);
 }
});
test('archive conflict refinement jumps to both local clocks but cannot unlock a draft',async()=>{
 const ui=comparisonUi();
 await ui.compare();
 const go=ui.get('data-check-conflict');
 const pending=go.onclick();await go.onclick();
 assert.equal(ui.actions.length,2);
 assert.equal(JSON.stringify(ui.actions[1]),JSON.stringify({path:'/api/radar/compare',payload:{id:'match',clipId:'clip',sourceId:'archive',diagnostic:true}}));
 ui.reply({diagnostic:{status:'review',archiveAt:140,liveAt:5.25,sourceAt:42.5,residual:-4.3,bounds:{live:{start:3},source:{start:40},archive:{start:137.5}}}});
 await pending;
 assert.equal(ui.focus(),'[data-rewind-review]');
 assert.match(ui.box.innerHTML,/4,30 s eerder/);
 assert.match(ui.box.innerHTML,/live\/video#t=5\.25/);
 assert.match(ui.box.innerHTML,/archive\/video#t=42\.5/);
 assert.doesNotMatch(ui.box.innerHTML,/id="archiveCopy"/);
 ui.get('data-rewind-review').onclick();
 assert.deepEqual(ui.players.map(p=>p.currentTime),[3,40]);
 assert.match(ui.get('data-archive-hint').innerHTML,/begint rond 00:02:1[78]/);
 ui.get('data-rewind-review').onclick();
 assert.deepEqual(ui.players.map(p=>p.currentTime),[5.25,42.5]);
 ui.players[1].paused=false;ui.players[0].onplay();
 assert.equal(ui.players[1].paused,true);
});
test('a late conflict diagnostic cannot reopen the panel or substitute different media',async()=>{
 const ui=comparisonUi();
 await ui.compare();
 const first=ui.get('data-check-conflict').onclick();
 ui.reply({diagnostic:{status:'inconclusive'},liveId:'wrong'});
 await first;
 assert.match(ui.box.querySelector('#archiveCopyStatus').textContent,/opnieuw/);
 const second=ui.get('data-check-conflict').onclick();
 ui.get('data-close-compare').onclick();
 ui.reply({diagnostic:{status:'inconclusive'}});
 await second;
 assert.equal(ui.box.hidden,true);
 assert.equal(ui.box.innerHTML,'');
});
