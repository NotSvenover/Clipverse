'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const {request}=require('../public/queue');
const {project}=require('../lib/state-index');
const mine=new vm.Script(fs.readFileSync(require.resolve('../public/mine.js'),'utf8'));

const media={duration:600,width:1920,height:1080,audio:true};
const source={id:'video',name:'Sample',sha256:'abc',media};
const options={preset:'viral-streamer',selection:'auto',storyMix:true,range:'story',language:'auto',asr:true};
const scan={id:'scan',type:'url',sourceId:'video',status:'done',created:'2025-01-01',options,
 analysisSeconds:600,totalAnalysisSeconds:600,analysisSource:'video:abc',checkpoint:{offset:600,transcriptCount:80}};
function page({sources=[source],jobs=[scan],clips=[],send}={}){
 const calls=[],opened=[],updates=[],fields={},status={isConnected:true},location={hash:'#library'};
 const document={addEventListener(name,fn){this[name]=fn},querySelectorAll:()=>[]};
 const button={dataset:{extraStories:source.id},closest:()=>({querySelector:()=>status})};
 const click=()=>document.click({target:{closest:()=>button}});
 let html;
 const context={window:{},document,location,state:{sources,jobs,clips},$:key=>fields[key]??={value:''},
  esc:String,when:()=>'',time:String,safeUrl:()=>'',directButtons:()=>'',update:(_,content)=>{html=content},
  post:(url,body)=>request(url,{method:'POST',body:JSON.stringify(body)},{},(path,init)=>{
   calls.push([path,JSON.parse(init.body)]);
   return send();
  }),
  queueView:{openTask:job=>opened.push(job.id)},freshState:async()=>updates.push('refresh')};
 mine.runInNewContext(context);
 return {html,click,button,status,location,calls,opened,updates};
}

test('one visible clip per copy on the original search card, regardless of render source',()=>{
 const ref={referenceId:'video'};
 const clips=[{sourceId:'HD',sourceMatch:ref},{sourceId:'video',sourceMatch:ref},{sourceId:'unrelated'}];
 const {html}=page({clips,jobs:[{...scan,originalVod:'456'}]});
 assert.match(html,/data-project-clips="video">2 clips bekijken/);
 assert.match(html,/Twitch-opname in Full HD/);
 assert.match(html,/data-extra-stories="video"/);
});
const linked={id:'link',type:'analyze',sourceId:scan.sourceId,extraStories:scan.id,analysisSource:scan.analysisSource,
 status:'done',created:'2025-01-02',originalVod:'456'};
test('a later Twitch link survives a reload without replacing the original transcript job',()=>{
 const direct=page({jobs:[{...scan,originalVod:linked.originalVod}]}).html;
 const failed={...linked,id:'retry',created:'2025-01-03',status:'failed'};
 const extra={...linked,id:'extra',created:'2025-01-04'};
 delete extra.originalVod;
 for(const jobs of [[scan,linked],[extra,failed,linked,scan],[scan,failed,linked,extra]]){
  const {html,calls}=page({jobs:jobs.map(job=>project('job',JSON.stringify(job)))});
  assert.equal(html,direct);
  assert.deepEqual(calls,[]);
 }
});
test('a Twitch link belongs only to its own completed analysis and unchanged source',()=>{
 for(const patch of [{sourceId:'other'},{extraStories:'other'},{type:'export'},{analysisSource:'video:other'},
  {status:'running'},{status:'queued'},{status:'paused'},{status:'cancelled'},{status:'failed'},{originalVod:'bad'}]){
  assert.doesNotMatch(page({jobs:[scan,{...linked,...patch}]}).html,/Twitch-opname/);
 }
 const next={...scan,id:'next',created:'2025-01-03'};
 assert.doesNotMatch(page({jobs:[scan,next,linked]}).html,/Twitch-opname/);
 assert.doesNotMatch(page({jobs:[linked]}).html,/Twitch-opname|data-extra-stories/);
});
test('the latest completed Twitch link takes precedence by creation time and job ID',()=>{
 const stale={...linked,id:'z',analysisSource:'video:other',updated:'2025-01-04'};
 for(const jobs of [[scan,stale,linked],[scan,linked,stale]]){
  assert.doesNotMatch(page({jobs}).html,/Twitch-opname/);
  const latest={...linked,id:'a',created:'2025-01-03'};
  assert.match(page({jobs:[latest,...jobs]}).html,/Twitch-opname in Full HD/);
 }
});
test('completed Twitch windows can search the same footage again without claiming complete VOD coverage',()=>{
 const version='twitch-archive-2';
 const radar={version,origin:0,mediaEnd:210,scan:{start:0,end:60},identity:{sha256:'abc',stamp:'ok'}};
 const sources=[{...source,platform:'Twitch',media:{...media,duration:210},radar}];
 const job={...scan,type:'analyze',archiveVersion:version,analysisSeconds:210,totalAnalysisSeconds:210,radarAudit:{seconds:60},checkpoint:{offset:210,transcriptCount:80}};
 const {html}=page({sources,jobs:[job]});
 assert.match(html,/Twitch-fragment onderzocht van 0 tot 60/);
 assert.match(html,/data-extra-stories="video"/);
 for(const patch of [{archiveVersion:null},{radarAudit:null},{status:'running'},{analysisSource:'video:other'}])
  assert.doesNotMatch(page({sources,jobs:[{...job,...patch}]}).html,/data-extra-stories/);
});
test('one shortcut per eligible source, even with repeated scans or a later failed attempt',()=>{
 const previous={...scan,id:'prior',type:'analyze',options:{...options,language:'en'}};
 const stopped={...scan,id:'partial',status:'failed',created:'2025-01-02'};
 for(const jobs of [[scan],[previous],[previous,scan,stopped],[stopped,scan,previous]]){
  const {html}=page({jobs,sources:[source,{...source,id:'other'}]});
  assert.equal(html.match(/Zoek extra momenten/g)?.length,1);
  assert.match(html,/data-extra-stories="video"/);
  assert.match(html,/role="status" data-extra-status/);
 }
});

test('the shortcut needs a completed automatic pass with speech on the same long, wide local source',()=>{
 for(const patch of [{media:null},{missing:true},{mineHidden:true},{temporary:true},{liveWindow:{}},{radar:{}},
  {retained:{}},{archive:{}},{privacyReview:{}},{sensitive:true},{sha256:'changed'},{language:'nl'},
  {private:true},{blocked:true},{locked:true},{manual:true},{translated:true},{quality:null},{quality:.49},
  {media:{...media,audio:false}},{media:{...media,width:145,height:100}},{media:{...media,height:0}}]){
  assert.doesNotMatch(page({sources:[{...source,...patch}]}).html,/data-extra-stories/);
 }
 const duration=240;
 assert.doesNotMatch(page({sources:[{...source,media:{...media,duration}}],
  jobs:[{...scan,analysisSeconds:duration,totalAnalysisSeconds:duration,checkpoint:{offset:duration,transcriptCount:5}}]}).html,/data-extra-stories/);
 for(const patch of [{options:null},{sensitive:true},{privacyReview:{}},{prepareOnly:true},{comedyBatch:true},{type:'live'},
  {status:'cancelled'},{analysisSeconds:300,checkpoint:{offset:300}},{checkpoint:{offset:600,transcriptCount:0}}]){
  assert.doesNotMatch(page({jobs:[{...scan,...patch}]}).html,/data-extra-stories/);
 }
 for(const patch of [{preset:'auto'},{selection:'all'},{language:'nl'},{storyMix:false},{range:'compact'},
  {asr:false},{fastLive:true},{humorOnly:true}]){
  assert.doesNotMatch(page({jobs:[{...scan,options:{...options,...patch}}]}).html,/data-extra-stories/);
 }
 for(const status of ['running','queued','paused']){
  assert.doesNotMatch(page({jobs:[scan,{type:'export',sourceId:'video',status}]}).html,/data-extra-stories/);
 }
});

test('one request opens the returned task and refreshes state without reading current intake settings',async()=>{
 const p=page({send:()=>Response.json({id:'extra'},{status:202})});
 const submitted=p.click();
 assert.equal(p.button.disabled,true);
 await Promise.all([submitted,p.click()]);
 assert.deepEqual(p.calls,[['/api/sources/video/analyze',{extraStories:true}]]);
 assert.deepEqual(p.opened,['extra']);
 assert.deepEqual(p.updates,['refresh']);
 assert.equal(p.button.disabled,false);
 assert.equal(p.status.textContent,'');
});

test('an empty result or a busy source shows the server message inline, without opening the queue or retrying',async()=>{
 for(const [status,error] of [[422,'Geen nieuwe momenten gevonden.'],[409,'Analyse loopt al.']]){
  const p=page({send:()=>Response.json({error},{status})});
  await p.click();
  assert.equal(p.calls.length,1);
  assert.equal(p.button.disabled,false);
  assert.equal(p.status.textContent,error);
  assert.deepEqual(p.opened,[]);
 }
});

test('a failed connection or an unreadable rejection never resubmits the request',async()=>{
 for(const [send,message] of [
  [()=>new Response('',{status:500}),/Controleer de wachtrij/],
  [()=>{throw Error('offline')},/Geen bevestiging van de studio/],
 ]){
  const p=page({send});
  await p.click();
  assert.equal(p.calls.length,1);
  assert.match(p.status.textContent,message);
  assert.deepEqual(p.opened,[]);
 }
});

test('a late successful request refreshes in the background after leaving the library',async()=>{
 const p=page({send:()=>Response.json({id:'extra'},{status:202})});
 const submitted=p.click();
 p.location.hash='#edit';
 await submitted;
 assert.deepEqual(p.opened,[]);
 assert.deepEqual(p.updates,['refresh']);
});
