'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const {readFileSync}=require('node:fs');
const script=name=>readFileSync(require.resolve('../public/'+name+'.js'),'utf8');
const app=script('app'),editor=script('editor');
const create=app.slice(app.indexOf("$('#createSet').onclick"),app.indexOf("$('#clearUrl').onclick"));
const submit=app.slice(app.indexOf('async function submit('),app.indexOf("$('#linkForm').onsubmit"));
const actions=editor.slice(editor.lastIndexOf("document.addEventListener('click',async event=>{"));

function queuePage(){
 const elements={},scrolls=[],requests=[];
 const $=key=>key==='#options input:invalid'?null:elements[key]??={
  after(){},addEventListener(name,fn){this[name]=fn},querySelectorAll:()=>[],pause(){}
 };
 let hash='#queue',rows=[];
 const location={get hash(){return hash},set hash(s){hash='#'+s.replace(/^#/,'')}};
 const window={addEventListener(name,fn){this[name]=fn}};
 const document={addEventListener(){},activeElement:{isConnected:true,closest:()=>null}};
 const filters=['all','analysis','output'].map(kind=>({
  dataset:{kind},closest(){return this},setAttribute(name,value){this[name]=value}
 }));
 $('#queueKinds').querySelectorAll=()=>filters;
 $('#allJobs').querySelectorAll=selector=>selector==='[data-task]'?rows:[];
 function update(selector,html){
  if($(selector).html===html)return;
  $(selector).html=html;
  for(const row of rows)row.isConnected=false;
  rows=Array.from(html.matchAll(/data-task="([^"]+)"/g),([,task])=>({
   dataset:{task},isConnected:true,querySelectorAll:()=>[],closest(){return this},
   focus(){document.activeElement=this},scrollIntoView(){scrolls.push(task)}
  }));
 }
 let clock=0;
 const env={window,document,location,$,Date:class extends Date{static now(){return clock}},prepared:'source',options:()=>({}),error:e=>{throw e},
  post:async url=>{requests.push(url);return {id:'new',type:'analyze'}},refresh:async()=>{}};
 vm.runInNewContext(script('queue'),env);
 const view=env.queueView=window.clipQueue.view({$,update,esc:String,time:String,when:String});
 vm.runInNewContext(submit+create,env);
 const receive=jobs=>{view.accept({jobs,clips:[],sources:[]});view.draw()};
 const filter=kind=>$('#queueKinds').click({target:filters.find(b=>b.dataset.kind===kind)});
 const selected=()=>filters.filter(b=>b['aria-pressed']==='true').map(b=>b.dataset.kind);
 const show=()=>{$('#queue').hidden=false;window.hashchange()};
 const start=async()=>{
  location.hash='create';$('#queue').hidden=true;window.hashchange();
  await $('#createSet').onclick({preventDefault(){}});
  assert.equal(location.hash,'#queue');
  assert.deepEqual(requests,['/api/sources/source/analyze']);
 };
 receive([]);
 return {$,document,scrolls,filter,selected,start,receive,show,wait:ms=>{clock+=ms;view.tick()}};
}

test('a late status never keeps loading forever or steals focus from another task',async()=>{
 const page=queuePage();
 await page.start();page.show();
 page.wait(11999);
 assert.match(page.$('#queueSummary').textContent,/Nieuwe taak/);
 page.wait(1);
 assert.match(page.$('#queueSummary').textContent,/status ontbreekt/);
 page.receive([{id:'new',type:'analyze',status:'queued'}]);
 assert.equal(page.$('#queueSummary').textContent,'1 open taak');
 assert.deepEqual(page.scrolls,[]);
});

test('Maak clips reveals the exact analysis after Exports, even when navigation precedes the snapshot',async()=>{
 const page=queuePage();
 page.filter('output');
 await page.start();page.show();
 assert.deepEqual(page.selected(),['all']);
 assert.match(page.$('#queueSummary').textContent,/Nieuwe taak/);
 const job={id:'new',type:'analyze',status:'queued'};
 page.receive([job]);
 assert.equal(page.$('#queueSummary').textContent,'1 open taak');
 assert.equal(page.document.activeElement.dataset.task,'new');
 page.receive([{...job,status:'running'}]);
 assert.equal(page.document.activeElement.dataset.task,'new');
 assert.deepEqual(page.scrolls,['new']);
 page.filter('output');page.receive([job]);
 assert.deepEqual(page.selected(),['output']);
 assert.doesNotMatch(page.$('#allJobs').html,/data-task="new"/);
});

test('an analysis beyond the first page waits for a visible queue and respects the Analyses filter',async()=>{
 const page=queuePage();
 page.filter('analysis');await page.start();
 const jobs=Array.from({length:12},(_,i)=>({id:'older'+i,type:'analyze',status:'queued',queuePosition:i+1}));
 page.receive([...jobs,{id:'new',type:'analyze',status:'queued',queuePosition:13}]);
 assert.deepEqual(page.scrolls,[]);
 page.show();
 assert.deepEqual(page.selected(),['analysis']);
 assert.deepEqual(page.scrolls,['new']);
 assert.equal(page.document.activeElement.dataset.task,'new');
});

function duplication(){
 const requests=[],opened=[],errors=[],batch=['a','b'];
 const button={dataset:{duplicate:'a'},closest(){return this}};
 const document={body:{},addEventListener(name,fn){this[name]=fn},querySelectorAll:()=>[],createElement:()=>({})};
 const elements={},$=key=>elements[key]??={value:'',after(){}};
 const state={clips:batch.map(id=>({id}))};
 const env={document,state,$,window:{addEventListener(){}},localStorage:{getItem:()=>null},renderCollections(){},
  MutationObserver:class{observe(){}},location:{hash:'#library'},drafts:new Map(),error:e=>errors.push(e.message),
  post:async url=>{requests.push(url);return {id:'copy'}},
  refresh:async()=>{state.clips.unshift({id:'unrelated'},{id:'copy'})},
  studioOpen:id=>opened.push(id)};
 vm.runInNewContext(script('library'),env);
 env.window.clipLibrary.open({clipIds:batch});
 vm.runInNewContext(actions,env);
 return {env,requests,opened,errors,button,click:()=>document.click({target:button})};
}
test('Dupliceren opens the server-returned ID after refresh, independent of the batch and list order',async()=>{
 const d=duplication();
 await d.click();
 assert.deepEqual(d.requests,['/api/clips/a/duplicate']);
 assert.deepEqual(d.opened,['copy']);
 assert.deepEqual(d.env.state.clips.filter(d.env.window.clipLibrary.matches).map(c=>c.id),['a','b']);
 assert.equal(d.button.disabled,false);
 assert.deepEqual(d.errors,[]);
});
test('an unsaved edit blocks duplication and a missing copy never opens the original',async()=>{
 const d=duplication();
 d.env.drafts.set('a',{dirty:true});d.env.saveDraft=async()=>false;
 await d.click();
 assert.deepEqual(d.requests,[]);
 d.env.drafts.clear();d.env.refresh=async()=>{};
 await d.click();
 assert.deepEqual(d.opened,[]);
 assert.match(d.errors.at(-1),/kopie is gemaakt/);
 assert.equal(d.button.disabled,false);
});
test('a late duplicate cannot redirect the user away from a newer destination',async()=>{
 const d=duplication();
 d.env.refresh=async()=>{d.env.state.clips.push({id:'copy'});d.env.location.hash='#live'};
 await d.click();
 assert.deepEqual(d.opened,[]);
 assert.deepEqual(d.errors,[]);
});
