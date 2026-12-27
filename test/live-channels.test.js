'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const live=require('../lib/live-five');
const turn=()=>new Promise(resolve=>setImmediate(resolve));
const url=name=>'https://www.twitch.tv/'+name;
function setup({limit=1,lookup=async name=>({liveStatus:'live',broadcastId:name}),network}={}){
 const db=new Map(),monitors=new Map(),starts=[],probes=[];
 let send,concurrent=0,peak=0;
 const save=(key,value)=>db.set(value.id,structuredClone(value));
 const launch=m=>{
  starts.push(m);monitors.set(m.id,new AbortController());
  save('monitor',{...m,status:'live',scans:9,processing:'Analyse bezig'});
 };
 const api=live.register({get(){},post:(path,handler)=>send=handler},{
  save,get:id=>structuredClone(db.get(id)),all:()=>[...db.values()].filter(m=>m.url),
  monitors,launch,limit:()=>limit,stopping:()=>false,optionsFor:x=>x,network,
  async inspect(link,signal){
   const name=link.split('/').pop();probes.push(name);peak=Math.max(peak,++concurrent);
   try{return {meta:await lookup(name,signal)}}finally{concurrent--}
  }
 });
 function post(body,status=200){
  let result,code=200;
  send({body},{json(data){result=data},status(value){code=value;return this}});
  assert.equal(code,status,JSON.stringify(result));return result;
 }
 return {post,api,db,monitors,starts,probes,peak:()=>peak,launch};
}
test('Twitch aliases, handles and links collapse to a single login with no unrelated destinations',()=>{
 assert.deepEqual(live.channels(['  @First ','FiRsT','m.twitch.tv/first?ref=test','https://www.twitch.tv/FIRST/about','twitch.tv/first/']),['first']);
 for(const bad of ['bad/name','https://example.com/first','twitch.tv/videos/123','javascript:first','@','twitch.tv/directory',null])assert.throws(()=>live.channels([bad]));
});
test('add to a busy group preserves capture, deadline, scans and analysis, and rejects stale edits',async()=>{
 const {post,api,starts,monitors,probes}=setup({limit:2});
 const session=post({names:['first'],minutes:45});await turn();
 const controller=monitors.get(starts[0].id);
 const response=post({run:session.run,add:true,names:['@First','twitch.tv/SECOND']});
 assert.deepEqual(response.duplicates,['first']);assert.deepEqual(response.added,['second']);
 assert.deepEqual(post({add:true,names:['second']}).added,[]);
 await turn();
 assert.deepEqual(probes,['first','second']);assert.equal(starts.length,2);
 assert.equal(starts[1].resumeUntil,session.until);assert.equal(starts[1].groupRun,session.run);
 assert.equal(api.summary().channels[0].scans,9);assert.equal(api.summary().channels[0].processing,'Analyse bezig');
 post({remove:true,run:'stale',names:['first']},409);
 post({add:true,names:['b@d']},400);
 post({remove:true,names:['second']});
 assert.ok(monitors.get(starts[1].id).signal.aborted);assert.ok(!controller.signal.aborted);
 assert.deepEqual(api.summary().names,['first']);
});
test('edits use idle probe capacity immediately, prioritize additions, and discard late results',async()=>{
 const slow=Promise.withResolvers(),slow2=Promise.withResolvers();
 const {post,api,starts,probes,peak}=setup({lookup:name=>name==='first'?slow.promise:name==='second'?slow2.promise:{liveStatus:'offline'}});
 post({names:['first'],minutes:30});
 post({add:true,names:['second','later']});
 assert.deepEqual(probes,['first','second']);
 post({add:true,names:['urgent']});
 post({remove:true,names:['first']});
 slow.resolve({liveStatus:'live'});await turn();
 assert.deepEqual(probes,['first','second','urgent','later']);assert.equal(peak(),2);
 api.stop();post({names:['newrun'],minutes:10});slow2.resolve({liveStatus:'live'});await turn();
 assert.equal(starts.length,0);assert.deepEqual(api.summary().names,['newrun']);
});
for(const [size,capacity] of [[10,1],[25,3],[50,5],[75,3]])test(size+' watched, '+capacity+' recordings, oldest waiting channel advances',async()=>{
 const {post,api,starts,probes,monitors,db,peak}=setup({limit:capacity});
 const names=Array.from({length:size},(_,i)=>'channel'+i);
 post({names,minutes:30});await turn();
 assert.equal(peak(),2);assert.equal(probes.length,size);assert.equal(starts.length,capacity);
 assert.equal(api.summary().channels.filter(c=>c.state==='waiting').length,size-capacity);
 post({add:true,names:['extra']});await turn();
 assert.equal(api.summary().channels.at(-1).state,'waiting');
 const first=starts[0];monitors.delete(first.id);db.delete(first.id);
 await api.tick();assert.equal(starts.at(-1).url,url(names[capacity]));assert.equal(monitors.size,capacity);
});
test('manual stop and group membership are independent and one broadcast is launched only once',async()=>{
 const {post,api,starts,launch,monitors}=setup({limit:4,lookup:()=>({liveStatus:'live',broadcastId:'same'})});
 const manual={id:'manual',platform:'Twitch',url:url('manual')};launch(manual);
 post({names:['manual','alias1','alias2'],untilShutdown:true});await turn();
 assert.equal(starts.length,2);assert.equal(api.summary().channels[2].shared,true);
 api.exclude(manual);assert.equal(api.summary().names.length,3);
 post({remove:true,names:['manual']});api.stop();
 assert.equal(monitors.get('manual').signal.aborted,false);
});
test('failed lookups back off independently of offline and live checks',async()=>{
 const {post,api,probes}=setup({lookup:name=>{if(name==='failed')throw Error('private data');return {liveStatus:name==='away'?'offline':'live'}}});
 post({names:['failed','away','available'],minutes:10});await turn();
 assert.deepEqual(api.summary().channels.map(c=>c.state),['error','offline','live']);
 assert.ok(!JSON.stringify(api.summary()).includes('private data'));
 await api.tick();assert.equal(probes.filter(n=>n==='failed').length,1);
});
test('only verified platform identities with matching broadcasts collapse and remain idempotent',async()=>{
 const {post,api,starts}=setup({limit:3,lookup:name=>({liveStatus:'live',channelId:'42',broadcastId:name==='other'?'second':'first'})});
 post({names:['known','renamed','other'],minutes:20,options:{preset:'gaming'}});await turn();
 assert.deepEqual(api.summary().names,['known','other']);assert.equal(starts.length,2);
 assert.equal(starts[0].options.preset,'gaming');
 assert.deepEqual(post({add:true,names:['renamed']}).duplicates,['known']);
 post({remove:true,names:['known']});
 assert.deepEqual(post({add:true,names:['renamed']}).added,['renamed']);await turn();
});
test('gaming budget defers capture, reports why, then permits a later probe',async()=>{
 let reason='Gamemodus';
 const network={waitReason:()=>reason,snapshot:()=>({gamingMode:!!reason,limitMbps:5})};
 const {post,api,starts}=setup({network});
 post({names:['first'],minutes:20});await turn();
 assert.equal(starts.length,0);assert.equal(api.summary().network.gamingMode,true);
 assert.equal(api.summary().channels[0].waitReason,reason);
 reason=null;await api.tick();assert.equal(starts.length,1);
});
test('managed restart pending group is cancelled before a controller is available',async()=>{
 const {post,starts,monitors,db,api}=setup();
 post({names:['first'],minutes:20});await turn();
 const first=starts[0];monitors.delete(first.id);
 api.stop();assert.equal(db.get(first.id).resumeUntil,undefined);
 assert.equal(db.get(first.id).status,'stopped');
});
test('a late network rejection keeps its reason after the capture controller exits',async()=>{
 const {post,api,db,monitors,starts}=setup();
 post({names:['first'],minutes:15});await turn();
 const row=db.get(starts[0].id);
 delete row.resumeUntil;row.status='waiting';row.detail='Geen capaciteit.';monitors.delete(row.id);
 assert.equal(api.summary().channels[0].state,'waiting');
 assert.equal(api.summary().channels[0].waitReason,row.detail);
 await api.tick();assert.equal(api.summary().channels[0].state,'live');
});
test('configured media budget gates a live group and resumes after gaming mode changes',async()=>{
 const network=require('../lib/network-budget').createBudget();
 const settings={gamingMode:true,channels:3,networkMbps:10};
 network.configure(()=>settings);
 const {post,api,starts}=setup({network});
 post({names:['first'],minutes:15});await turn();
 const snapshot=api.summary();
 assert.equal(snapshot.network.limitMbps,4);assert.equal(snapshot.channels[0].state,'waiting');
 assert.match(snapshot.channels[0].waitReason,/netwerk/i);assert.equal(starts.length,0);
 settings.gamingMode=false;await api.tick();
 assert.equal(api.summary().network.limitMbps,8);assert.equal(starts.length,1);
});
test('probe diagnostics are allowlisted and inaccessible streams back off for at least 48 minutes',async()=>{
 const {post,api}=setup({lookup:name=>{throw Object.assign(Error('sensitive'),{code:'CLIPVERSE_'+name.toUpperCase()})}});
 post({names:['access','timeout','network','rate','unrecognized'],minutes:300});await turn();
 const rows=api.summary().channels;
 assert.deepEqual(rows.map(c=>c.failure),['CLIPVERSE_ACCESS','CLIPVERSE_TIMEOUT','CLIPVERSE_NETWORK','CLIPVERSE_RATE',null]);
 assert.ok(rows[0].retryAt-rows[0].at>=48*60000);assert.ok(rows[3].retryAt-rows[3].at>=96000);
 assert.ok(!JSON.stringify(rows).includes('sensitive'));
});
function browser(){
 const fields={},requests=[],memory=new Map(),window={};
 function element(){return {value:'',dataset:{},children:[],parentElement:{},classList:{toggle(){}},querySelector(){return {}},setAttribute(){},append(...nodes){this.children.push(...nodes)},replaceChildren(...nodes){this.children=nodes},focus(){}}}
 const el=id=>fields[id]??=element();
 const document={getElementById:el,createElement:element};
 const state={names:['first'],limit:1,recording:1,run:'current',channels:[{name:'first',state:'live'}],until:Date.now()+60000};
 const context={window,document,location:{},requestAnimationFrame:cb=>cb(),sessionStorage:{setItem:(k,v)=>memory.set(k,v),getItem:k=>memory.get(k),removeItem:k=>memory.delete(k)},api:async()=>state,post:async(path,body)=>{requests.push({path,body});return {...state,added:['next'],duplicates:[]}}};
 el('minutes').value='240';
 const reload=()=>vm.runInNewContext(fs.readFileSync(require.resolve('../public/live-channels.js'),'utf8'),context);
 reload();return {window,el,requests,context,reload};
}
test('history and group agree on buffered, recovered and uncovered live time',()=>{
 const {window:{liveChannels:{scanStatus}}}=browser();
 const live={state:'live',skipped:140,backlog:100,recovered:5,deferredReason:'gaming'};
 const history={status:'live',skippedSeconds:240,missedSeconds:140,deferredSeconds:100,recoveredSeconds:5,deferredReason:'gaming'};
 assert.deepEqual([...scanStatus(live)],['100 s bewaard · analyse na gamemodus','40 s niet geanalyseerd','5 s ingehaald']);
 assert.deepEqual(scanStatus(live),scanStatus(history));
 assert.deepEqual([...scanStatus({...history,missedSeconds:0,deferredSeconds:0,recoveredSeconds:145})],['145 s ingehaald']);
 assert.deepEqual([...scanStatus({skippedSeconds:120})],['120 s niet geanalyseerd']);
});
test('typed input survives refresh, reload and a pending submission, preserving one add request',async()=>{
 const {window,el,requests,context,reload}=browser();
 const field=el('liveUrl');field.value='@next';field.oninput();
 await window.liveChannels.refresh();assert.equal(field.value,'@next');
 field.value='';reload();assert.equal(field.value,'@next');await window.liveChannels.refresh();
 const pending=Promise.withResolvers(),post=context.post;
 context.post=async(...args)=>{await pending.promise;return post(...args)};
 const task=window.liveChannels.start({});await window.liveChannels.start({});
 field.value='another';field.oninput();pending.resolve();await task;
 assert.equal(field.value,'another');assert.equal(requests.length,1);
 assert.equal(requests[0].body.add,true);assert.equal(requests[0].body.run,'current');
});
test('YouTube shortcut keeps custom duration and restart options, a failed request keeps the link',async()=>{
 const {window,el,requests,context}=browser();
 await window.liveChannels.refresh();
 window.liveChannels.prefill('youtube.com/@creator',17,{preset:'example'});
 await window.liveChannels.start({});
 assert.equal(requests[0].path,'/api/monitors');assert.equal(requests[0].body.minutes,17);assert.equal(requests[0].body.preset,'example');
 window.liveChannels.prefill('https://youtube.com/@example',null);
 context.post=async()=>{throw Error('offline')};
 await assert.rejects(window.liveChannels.start({}),/offline/);assert.equal(el('liveUrl').value,'https://youtube.com/@example');
});
test('explicit requested duration and existing group expiry are visible before duplicate submission',async()=>{
 const {window,el,requests,context}=browser();
 const s=await window.liveChannels.refresh();
 window.liveChannels.prefill(['first'],30);
 const hint=el('channelHint5').textContent;
 assert.match(hint,/30 minuten/);assert.ok(hint.includes(window.liveChannels.groupTiming().end));
 context.post=async(path,body)=>{requests.push(body);return {...s,added:[],duplicates:['first']}};
 await window.liveChannels.start({});
 assert.deepEqual(JSON.parse(JSON.stringify(requests)),[{add:true,run:'current',names:['first']}]);
 assert.match(el('channelNote5').textContent,/al/);
});
test('a replaced or ended group cannot silently change where typed Twitch names are submitted',async()=>{
 const {window,el,requests,context}=browser();
 const s=await window.liveChannels.refresh();
 window.liveChannels.prefill(['next'],30);
 context.api=async()=>({...s,run:'replacement',untilShutdown:true,until:8640000000000000});
 await window.liveChannels.refresh();await window.liveChannels.start({});
 assert.equal(requests.length,0);assert.equal(el('liveUrl').value,'next');
 assert.match(el('channelHint5').textContent,/pc uitgaat/);
 context.api=async()=>({...s,run:null,until:0});
 await window.liveChannels.refresh();await window.liveChannels.start({});
 assert.equal(requests.length,0);assert.equal(el('minutes').disabled,false);
 await window.liveChannels.start({});assert.equal(requests[0].body.minutes,30);
});
test('Twitch recording shortcuts retain the requested archive time and skip monitor submission',async()=>{
 const {window,requests}=browser();let url;
 window.archivePicker={prefill:value=>url=value};
 window.liveChannels.prefill('twitch.tv/videos/123456?t=1h4m');
 await window.liveChannels.start({});
 assert.equal(url,'https://twitch.tv/videos/123456?t=1h4m');assert.equal(requests.length,0);
});
test('network display uses the measured payload and toggles only the gaming setting',async()=>{
 const {window,el,context}=browser();const calls=[];
 const network={gamingMode:false,receiveMbps:2.5,limitMbps:7,reason:'Testreden'};
 const read=context.api;
 context.api=async(url,request)=>{
  if(url==='/api/settings'){calls.push(request);network.gamingMode=JSON.parse(request.body).gamingMode;return {}}
  return {...await read(),network};
 };
 await window.liveChannels.refresh();
 assert.match(el('liveBandwidth5').textContent,/2,5 Mbps.*7 Mbps.*Testreden/);
 await el('liveGaming5').onclick();
 assert.equal(calls[0].method,'PUT');assert.deepEqual(JSON.parse(calls[0].body),{gamingMode:true});
 assert.equal(el('liveGaming5').textContent,'Gamemodus aan');
});
test('real manual route queues a finite YouTube session only once and restores its deadline without persistence',()=>{
 // Exercise the HTTP handler and resume loop without booting the desktop,
 // opening a socket or running an external tool.
 const server=fs.readFileSync(require.resolve('../server'),'utf8');
 const source=server.slice(server.indexOf('function restoreWatchlist(){'),server.indexOf("app.post('/api/monitors/:id/chat'"));
 const db=new Map(),monitors=new Map([['busy',{}]]),launched=[];
 let handler;
 const context={app:{post:(route,fn)=>{if(route==='/api/monitors')handler=fn}},
  ingest:{...require('../lib/ingest'),hasTool:()=>true},resources:require('../lib/resources'),
  optionsFor:x=>x,settings:{channels:1},crypto:require('node:crypto'),monitors,activeLiveRecords:new Map(),
  restart:{stopping:()=>false},all:()=>[...db.values()],
  monitorStatus:(m,status,detail)=>{Object.assign(m,{status,detail});db.set(m.id,m)},
  launchMonitor:m=>{launched.push(m);monitors.set(m.id,{})}};
 vm.runInNewContext(source,context);
 function request(body,expected){
  let code=0,result;
  handler({body},{status(n){code=n;return this},json(x){result=x}});
  assert.equal(code,expected);return result;
 }
 const start=Date.now();
 const row=request({url:'https://youtube.com/@creator',minutes:15},202);
 assert.equal(row.status,'waiting');assert.equal(row.watchlist,false);assert.equal(row.enabled,false);
 assert.ok(row.resumeUntil>=start+900000&&row.resumeUntil<=Date.now()+900000);
 request({url:'https://m.youtube.com/@creator/live',minutes:20},409);
 request({url:'https://youtube.com/@other',minutes:null,watchlist:false},409);
 assert.equal(launched.length,0);monitors.clear();context.restoreWatchlist();
 assert.equal(launched[0].id,row.id);
 const expired=request({url:'https://youtube.com/@other',minutes:1},202);
 expired.resumeUntil=Date.now()-1;monitors.clear();db.delete(row.id);context.restoreWatchlist();
 assert.equal(expired.status,'done');assert.equal(launched.length,1);
});
