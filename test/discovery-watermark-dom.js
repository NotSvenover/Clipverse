const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const {parseHTML}=require(require('node:path').resolve(process.argv[2]||'node_modules/linkedom'));
const {document,window}=parseHTML(fs.readFileSync('public/index.html','utf8'));
const $=selector=>document.querySelector(selector);
const fields=(selector)=>{
 const form=$(selector), collection=new Proxy({}, {get:(_,key)=>form.querySelector('[name="'+String(key)+'"]'),ownKeys:()=>Array.from(new Set([...form.querySelectorAll('[name]')].map(e=>e.name))),getOwnPropertyDescriptor:()=>({configurable:true,enumerable:true})});
 Object.defineProperty(form,'elements',{value:collection});
 for(const el of Object.values(collection))el.reportValidity=()=>true;
 return collection;
};
fields('#discoverSearch');
const lf=fields('#discoverLinks'), wf=fields('#wmForm');
for(const select of document.querySelectorAll('select')){
 select.add=option=>select.append(option);
 let value=select.querySelector('option')?.getAttribute('value')||'';
 Object.defineProperty(select,'value',{get:()=>value,set:next=>{value=String(next);},configurable:true});
}
for(const video of document.querySelectorAll('video')){video.load=()=>{};video.pause=()=>{};video.currentTime=0;video.duration=4;}
window.Option=function(label,value){const option=document.createElement('option');option.textContent=label;option.value=value;return option;};
const tik={id:'123456789012345',platform:'TikTok',title:'Training',creator:'Maker',url:'https://www.tiktok.com/@maker/video/123456789012345',
 category:'Streams',published:new Date(Date.now()-2*3600000).toISOString(),badge:'100.000+',notes:[],views:125000,preview:'https://www.tiktok.com/player/v1/123456789012345',importable:true};
const state={sources:[{id:'one',name:'Bron',media:{duration:4}},{id:'two',name:'Schone bron',media:{duration:4}}],
 jobs:[{id:'render-test',status:'done'}]};
const location={hash:'#discover'};
const postCalls=[], feedCalls=[];
let autoRefresh, offline=false;
window.setInterval=(callback,delay)=>{assert.equal(delay,15*60000);autoRefresh=callback;return 1;};
window.clearInterval=()=>{autoRefresh=null;};
const ctx=vm.createContext({window,document,$,location,state,source:id=>state.sources.find(s=>s.id===id),
 esc:x=>String(x??''),exported:c=>!!c.export,thumbnail:()=>'',safeUrl:x=>x||'',when:x=>x,time:x=>x,image:()=>'',error:err=>{throw err;},
 api:async url=>{
  feedCalls.push(url);
  if(offline)throw Error('offline');
  if(url.includes('twitch/test'))return {message:'Configuratie ontbreekt.'};
  const manual=url.includes('refresh=1');
  return {successful:true, lastSuccessfulAt:Date.now(), added:manual?1:0, newIds:manual?['TikTok:'+tik.id]:[],
   diagnostics:{TikTok:{count:1,shown:1,checked:2,succeeded:1,message:'Een deel is mislukt.',failures:[{count:1,message:'Verzoeklimiet bereikt.'}]},
    Twitch:{count:0,shown:0,checked:0,succeeded:0,message:'Configuratie ontbreekt.'}},items:[{...tik,title:url.includes('refresh=1')?'Nieuwe training':tik.title},
   {...tik,title:'Oude snapshot',published:'2000-01-01T00:00:00Z'}]};
 },
 post:async(url,body)=>{postCalls.push({url,body:structuredClone(body)});return url.includes('watermark')?{id:'render-test'}:tik;},
 submit:()=>{},freshState:async()=>{},refresh:async()=>{},showSource:()=>{},currentClip:()=>({sourceId:'one'}),prepared:'one',
 crypto,Option:window.Option,FormData:function(){return [];},URL,URLSearchParams,AbortController,structuredClone,setTimeout,clearTimeout,Intl});
for(const name of ['quick','discovery','watermark'])vm.runInContext(fs.readFileSync('public/'+name+'.js','utf8'),ctx);
(async()=>{
 await new Promise(setImmediate);
 assert.match($('#discoverStatus').textContent,/Laatste succesvolle controle/);
 assert.match($('#viralSourceChecks').textContent,/Twitch.*Configuratie ontbreekt/);
 assert.match($('#viralSourceChecks').textContent,/Verzoeklimiet bereikt/);
 await $('#testViralTwitch').onclick();
 assert.match($('#viralTwitchStatus').textContent,/Configuratie ontbreekt/);
 assert.equal($('#viralRefresh').textContent,'Vernieuwen');
 assert.equal($('#advancedFeeds').hidden,true);
 assert.match($('#discoverResults').textContent,/Streams.*TikTok.*2 uur geleden.*125.000 weergaven/);
 assert.doesNotMatch($('#discoverResults').textContent,/Oude snapshot/);
 await $('#viralRefresh').onclick();
 assert.match(feedCalls.at(-1),/refresh=1/);
 assert.match($('#discoverResults').textContent,/Nieuwe training.*Nieuw/);
 assert.match($('#discoverStatus').textContent,/1 nieuwe clip toegevoegd/);
 offline=true;
 await $('#viralRefresh').onclick();
 assert.match($('#discoverResults').textContent,/Nieuwe training/);
 assert.match($('#discoverStatus').textContent,/mislukt/);
 offline=false;
 autoRefresh();
 await new Promise(setImmediate);
 assert.equal(feedCalls.at(-1),'/api/viral?refresh=auto');
 assert.match($('#discoverStatus').textContent,/Geen nieuwe clips gevonden/);
 $('#savedClips').onclick();
 await new Promise(setImmediate);
 assert.equal(feedCalls.at(-1),'/api/discovery?savedOnly=1');
 $('#savedClips').onclick();
 await new Promise(setImmediate);
 assert.equal(feedCalls.at(-1),'/api/viral?');
 const item=$('[data-look]');
 $('#discoverResults').onclick({target:item});
 await new Promise(setImmediate);
 assert.equal($('#discoverTitle').textContent,'Training');
 assert.equal($('#discoverDetail iframe'),null);
 assert.ok($('#discoverDetail [data-mode="watch"]'));
 $('#discoverDetail .discovery-embed button:last-child').onclick();
 assert.match($('#discoverDetail iframe').src,/tiktok/);
 assert.match($('#discoverDetail').textContent,/Alleen link/);
 assert.equal($('#discoverDetail [data-mode]').dataset.mode,'download');
 state.sources[0].attributionUrl=tik.url;
 $('#discoverResults').onclick({target:item});
 assert.equal($('#discoverDetail video').src,'/api/sources/one/video');
 assert.equal($('#discoverDetail iframe'),null);
 state.sources[0].attributionUrl='https://m.youtube.com/shorts/abcdefghijk?feature=share';
 const status=document.createElement('span');
 const beforeDownload=postCalls.length;
 assert.equal(await window.obtainVideo('https://www.youtube.com/watch?v=abcdefghijk',status),state.sources[0]);
 assert.equal(status.textContent,'Lokaal beschikbaar.');
 assert.equal(postCalls.length,beforeDownload);
 const obtainVideo=window.obtainVideo;
 let finishDownload,downloads=0;
 window.obtainVideo=()=>new Promise(resolve=>{finishDownload=resolve});
 window.downloadSource=()=>downloads++;
 ctx.inputVersion=1;
 $('#url').reportValidity=()=>true;
 const pendingDownload=$('#downloadUrl').onclick({currentTarget:$('#downloadUrl')});
 await new Promise(setImmediate);
 ctx.inputVersion++;
 finishDownload(state.sources[0]);
 await pendingDownload;
 assert.equal(downloads,0);
 window.obtainVideo=obtainVideo;
 delete state.sources[0].attributionUrl;
 $('#discoverResults').onclick({target:item});
 assert.equal($('#discoverDetail a').getAttribute('href'),tik.url);
 await $('#discoverDetail').onclick({target:$('[data-save]')});
 assert.equal(postCalls.at(-1).url,'/api/discovery/save');
 assert.equal(postCalls.at(-1).body.url,tik.url);

 state.sources[0].originalUrl=tik.url;
 state.clips=[{id:tik.id,sourceId:'one',directDraft:true}];
 let opened;
 Object.assign(ctx,{refreshing:false,fetch:async()=>({ok:true}),studioOpen:id=>{opened=id}});
 for(const mode of ['edit','mark']){
  $('#discoverResults').onclick({target:$('[data-look]')});
  await $('#discoverDetail').onclick({target:$('[data-mode="'+mode+'"]')});
  if(mode==='edit')assert.equal(opened,tik.id);
  else {assert.equal(location.hash,'watermark');assert.equal($('#wmBefore').src,'/api/sources/one/video');}
 }
 lf.links.value=tik.url+'\n'+tik.url+'?copy=1';
 await $('#discoverLinks').onsubmit({preventDefault(){},submitter:{value:'inspect'}});
 assert.match($('#discoverBatch').textContent,/Dubbele post overgeslagen/);
 $('#openWatermark').onclick();
 assert.equal($('#wmBefore').src,'/api/sources/one/video');
 let scanned=0;
 ctx.sampleMarks=async()=>{scanned++;return [{corner:'Rechtsboven',samples:9,patch:{operation:'restore',start:1,end:3,width:.2,height:.1,frames:[{time:1,x:.8,y:.1}]}}]};
 $('#wmBefore').readyState=2;
 await $('#wmFind').onclick();
 assert.equal(scanned,0);
 wf.authorized.checked=true;$('#wmForm').onchange({target:wf.authorized});
 await $('#wmFind').onclick();
 assert.equal(scanned,1);assert.equal(wf.operation.value,'none');
 $('#wmSuggestions button').click();
 assert.equal(wf.operation.value,'restore');assert.equal(+wf.start.value,1);
 $('#wmUndo').onclick();assert.equal(wf.operation.value,'none');
 wf.operation.value='blur';$('#wmForm').onchange({target:wf.operation});
 assert.equal($('#wmRegion').hidden,false);
 $('#wmBefore').currentTime=2;$('#wmKeyAdd').onclick();
 assert.equal($('#wmKeys').children.length,2);
 $('#wmUndo').onclick();assert.equal($('#wmKeys').children.length,1);
 $('#wmRedo').onclick();assert.equal($('#wmKeys').children.length,2);
 $('#wmUndo').onclick();assert.equal($('#wmKeys').children.length,1);
 $('#wmBefore').currentTime=4;
 wf.x.value='15';$('#wmForm').onchange({target:wf.x});
 wf.start.value='1';$('#wmForm').onchange({target:wf.start});
 wf.end.value='3';$('#wmForm').onchange({target:wf.end});
 await $('#wmForm').onsubmit({preventDefault(){}});
 const trimmed=postCalls.at(-1).body.frames;
 assert.deepEqual(trimmed.map(frame=>frame.time),[1,3]);
 assert.ok(Math.abs(trimmed[0].x-.75)<1e-8);
 assert.ok(Math.abs(trimmed[1].x-.35)<1e-8);
 $('#wmClean').value='two';$('#wmClean').onchange();
 assert.equal($('#wmBefore').src,'/api/sources/two/video');
 $('#wmToggleOriginal').onclick();assert.equal($('#wmBefore').src,'/api/sources/one/video');
 wf.authorized.checked=true;$('#wmForm').onchange({target:wf.authorized});
 await $('#wmForm').onsubmit({preventDefault(){}});
 assert.equal(postCalls.at(-1).body.sourceId,'two');
 assert.equal(postCalls.at(-1).body.attributionId,'one');
 assert.match($('#wmAfter').src,/render-test\/video/);
 assert.match($('#wmDownload').getAttribute('href'),/render-test\/download/);
 state.clips=[];
 Object.assign(ctx,{URL,confirm:()=>true,update:(selector,html)=>{$(selector).innerHTML=html}});
 state.savedLinks=[tik];
 $('#addClip').showModal=()=>$('#addClip').open=true;
 $('#addClip').close=()=>$('#addClip').open=false;
 ctx.playSource=(player,item)=>{player.src='/api/sources/'+item.id+'/video'};
 vm.runInContext(fs.readFileSync('public/mine.js','utf8'),ctx);
 for(const page of ['library','discover']){
  $('#'+page+' [data-addclip]').click();
  assert.ok($('#addClip').open);
  $('#clipLink').value=tik.url;
  await $('#checkClip').onsubmit({preventDefault(){}});
  assert.equal($('#clipSample video').src,'/api/sources/one/video');
  assert.match($('#clipChoices').textContent,/Eigen bestand koppelen/);
  const post=ctx.post;
  ctx.post=async()=>{throw Error('Link opslaan mislukt');};
  const saveLink=$('#clipChoices button:last-child');
  await saveLink.onclick({currentTarget:saveLink});
  assert.equal($('#clipNote').textContent,'Link opslaan mislukt');
  assert.equal($('#clipChoices button:first-child').textContent,'Eigen bestand koppelen');
  assert.equal($('#clipChoices button:last-child').textContent,'Opnieuw proberen');
  ctx.post=async(url,body)=>{
   assert.equal(url,'/api/discovery/save');
   assert.equal(body.url,tik.url);
  };
  await saveLink.onclick({currentTarget:saveLink});
  assert.match($('#clipNote').textContent,/Link opgeslagen/);
  assert.equal(saveLink.textContent,'Link opslaan');
  ctx.post=post;
  $('#leaveClip').click();
 }
 assert.match($('#mine').textContent,/Downloaden/);
 assert.equal($('#mine a[download]').getAttribute('href'),'/api/sources/one/download');
 assert.ok($('#discoverDetail [data-mode=download]'));
 state.sources[1].created='2026-03-01';state.sources[0].created='2026-01-02';
 window.renderMine();assert.equal($('#mine [data-place-source]').dataset.placeSource,'two');
 $('#mineSort').value='old';$('#mineSort').onchange();
 assert.equal($('#mineList [data-place-source]').dataset.placeSource,'one');
 $('#mineSearch').value='schone';$('#mineSort').value='rank';$('#mineSearch').oninput();
 assert.equal($('#mineList').children.length,1);
 $('#mineSearch').value='';$('#mineSearch').oninput();
 $('#clipSearch').value='schone';window.renderMine();assert.equal($('#librarySources').children.length,1);
 $('#clipSearch').value='';window.renderMine();
 Object.assign(ctx,{TextEncoder,localStorage:{getItem:()=>null}});
 const exportCheck=fs.readFileSync('public/app.js','utf8').match(/^const exported=.*;$/m)[0];
 vm.runInContext(exportCheck,ctx);
 state.clips=[];
 const calls=[];
 ctx.post=async(route,body)=>{
  calls.push(route);
  if(route==='/api/sources/one/draft'){
   state.clips.push({id:'chosen',directDraft:true,sourceId:'one',revision:2});return {id:'chosen'};
  }
  if(route==='/api/clips/chosen/export'){
   assert.equal(body.revision,2);
   Object.assign(state.clips.at(-1),{export:{revision:2},exportMissing:false});return {id:'render-test'};
  }
  if(route.endsWith('/planList'))return {jobs:[],drafts:[]};
  if(route.endsWith('/preview')){
   assert.equal(body.id,'chosen');
   return {title:'Mijn clip',key:'v2',revision:2,media:{width:1080,height:1920,duration:4},
    accounts:{youtube:{},tiktok:{}},plans:{youtube:{values:{title:'Mijn clip',tags:'test'}},tiktok:{values:{caption:'Eigen tekst'}}}};
  }
  if(route.endsWith('/planSave'))return {version:1};
  throw Error('Onverwachte actie '+route);
 };
 for(const name of ['prepare','plan-time','planner'])vm.runInContext(fs.readFileSync('public/'+name+'.js','utf8'),ctx);
 for(const d of document.querySelectorAll('dialog')){
  d.close=()=>{d.open=false;d.onclose?.()};d.showModal=()=>d.open=true;
 }
 $('#discoverResults').onclick({target:$('[data-look]')});
 await $('#discoverDetail').onclick({target:$('[data-mode=place]')});
 await new Promise(resolve=>setImmediate(resolve));
 assert.ok($('#publishDialog').open,$('#planNote')?.textContent);
 assert.ok($('#planForm [name=title]'),$('#planNote').textContent);
 await $('#publishDialog').onclick({target:$('[data-action=pick][data-arg="1"]')});
 assert.match($('#planPanel').textContent,/video.upload/);
 assert.match($('#planPanel').textContent,/Afronden in TikTok/);
 assert.ok($('#planForm [name=caption]'));
 assert.ok($('[data-action=setup]'));
 $('#publishDialog').close();
 $('#mine [data-place-source=one]').click();
 await new Promise(resolve=>setImmediate(resolve));
 assert.ok($('#publishDialog').open);
 assert.equal(calls.filter(r=>r.endsWith('/export')).length,1);
 $('#publishDialog').close();
 state.clips.at(-1).exportMissing=true;
 $('#mine [data-place-source=one]').click();
 await new Promise(resolve=>setImmediate(resolve));
 assert.ok($('#publishDialog').open,$('#planNote')?.textContent);
 assert.equal(calls.filter(r=>r.endsWith('/export')).length,2);
 assert.equal(calls.filter(r=>r.endsWith('/planSave')).length,6);
 assert.ok(!calls.some(r=>r.endsWith('/planConfirm')));
 const obsForm=$('#obsConnection');
 Object.defineProperty(obsForm,'elements',{value:{password:obsForm.querySelector('input')}});
 let ws;
 Object.assign(ctx,{btoa:s=>Buffer.from(s,'binary').toString('base64'),WebSocket:class{
  static OPEN=1;
  constructor(url,protocol){assert.equal(url,'ws://127.0.0.1:4455');assert.equal(protocol,'obswebsocket.json');this.readyState=1;ws=this;}
  send(message){this.identify=JSON.parse(message);}
  close(){this.onclose();}
 }});
 vm.runInContext(fs.readFileSync('public/obs.js','utf8'),ctx);
 obsForm.elements.password.value='mock';
 obsForm.onsubmit({preventDefault(){}});
 const msg=(op,d)=>ws.onmessage({data:JSON.stringify({op,d})});
 await msg(0,{authentication:{salt:'salt',challenge:'challenge'}});
 assert.equal(ws.identify.d.eventSubscriptions,64);
 assert.ok(ws.identify.d.authentication);
 assert.equal(obsForm.elements.password.value,'');
 await msg(2,{});
 await msg(5,{eventType:'ReplayBufferSaved',eventData:{savedReplayPath:'C:\\capture\\replay.mkv'}});
 assert.equal($('#obsReplay').textContent,'Opgeslagen door OBS: replay.mkv');
 assert.equal($('#obsImport').hidden,false);
 ws.close();
 const app=fs.readFileSync('public/app.js','utf8');
 const queued=[];
 let resolveJob;
 Object.assign(ctx,{Event:window.Event,options:()=>({}),refresh:async()=>{},post:async(route,{url})=>{
  if(route==='/api/urls/recognize')return {url,platform:'YouTube',liveStatus:'video'};
  assert.equal(route,'/api/urls/generate');
  queued.push(url);
  return queued.length===1?new Promise(r=>resolveJob=r):{id:'second'};
 }});
 vm.runInContext('let inputVersion=0,lookupTimer,lookup,pendingImport,recognized;'+app.slice(app.indexOf("$('#clearUrl').onclick"),app.indexOf('function isRecording')),ctx);
 const submitUrl=url=>{
  $('#url').value=url;$('#url').dispatchEvent(new window.Event('input'));
  return $('#linkForm').onsubmit({preventDefault(){},submitter:$('#generate')});
 };
 const first=submitUrl('https://youtu.be/abcdefghijk');
 await new Promise(setImmediate);$('#clearUrl').click();
 assert.equal($('#url').value,'');assert.equal($('#generate').disabled,false);
 await submitUrl('https://youtu.be/abcdefghij2');
 resolveJob({id:'first'});await first;
 assert.equal(vm.runInContext('pendingImport',ctx),'second');
 assert.match($('#recognized').textContent,/abcdefghij2/);
 $('#clearUrl').click();assert.equal($('#recognized').textContent,'');assert.equal(queued.length,2);
 console.log('DOM: providerstatus, kaart, embed, batchdeduplicatie, keyframes, undo, bronvergelijking en MP4-acties geslaagd.');
})().catch(err=>{console.error(err);process.exitCode=1;});

