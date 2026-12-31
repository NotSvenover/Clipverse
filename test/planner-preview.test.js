const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');

function fixture(sourceMedia={width:1920,height:1080}){
 const clip=id=>({id,title:'Clip '+id,sourceId:'src',start:0,end:10,revision:2,export:{file:id+'.mp4',revision:2,media:{width:1080,height:1920}}});
 const records={
  source:[{id:'src',media:sourceMedia}],
  clip:[clip('fresh'),clip('old')],
  planDraft:[{id:'plan-old-youtube',clip:'old',p:'youtube',key:'previous',version:4,d:{title:'Mijn titel'},locks:{title:true}}],
  submission:[{id:'queued',clip:'old',platform:'youtube',waiting:true,at:Date.now()+86400000,status:'Wacht'}]
 };
 const calls=[],writes=[];
 // Run the real preview and planning handlers with no server, accounts or media files.
 let handler,scans=0;
 const media={probe:async()=>({duration:10,width:1080,height:1920}),run:async()=>{
  scans++;return {data:Buffer.alloc(64*36,128)};
 }};
 const mockFiles={
  stat:async()=>({size:1}),
  open:async()=>({read:async()=>({bytesRead:1}),close:async()=>{}})
 };
 const module={exports:{}};
 const deps={'./planner':require('../lib/planner'),'./accounts':require('../lib/accounts'),
  './publication-quality':require('../lib/publication-quality'),'./media':media,'node:fs/promises':mockFiles};
 vm.runInNewContext(fs.readFileSync(require.resolve('../lib/publish'),'utf8'),{
  module,Buffer,require:id=>deps[id]||require(id)
 });
 const offline=()=>assert.fail('Geen externe verbinding verwacht');
 module.exports.register({get(){},post(path,fn){handler=fn}},{
  port:0,DATA:'simulation',probe:media.probe,call:offline,put:offline,
  account:{info:async()=>({})},
  get:(id,kind)=>structuredClone(records[kind]?.find(row=>row.id===id)),
  all:kind=>structuredClone(records[kind]||[]),
  save(kind,row){writes.push([kind,structuredClone(row)])}
 });
 const post=async(path,body)=>{
  const action=path.split('/').pop();
  calls.push({action,body:structuredClone(body)});
  const headers={host:'localhost:9876',origin:'http://localhost:9876'};
  const req={body,params:{action},socket:{remoteAddress:'127.0.0.1',localPort:9876},get:k=>headers[k],is:k=>k==='application/json'};
  let response;
  await handler(req,{set(){},json:r=>{response=r},status(){return this},sendStatus:offline});
  if(response.error)throw Error(response.error);
  return response;
 };
 const nodes=new Map();
 function $(selector){
  if(!nodes.has(selector))nodes.set(selector,{replaceChildren(){},remove(){},querySelector:()=>null});
  return nodes.get(selector);
 }
 const dialog=$('#publishDialog'),window={};
 dialog.showModal=()=>{dialog.open=true};
 dialog.close=()=>{dialog.open=false;dialog.onclose()};
 const click=(action,arg='')=>{
  const target={dataset:{action,arg},closest:s=>s==='[data-action]'?target:null};
  return dialog.onclick({target});
 };
 const context=vm.createContext({window,$,document:{addEventListener(){}},post,esc:String,TextEncoder,structuredClone,
  PlanTime:require('../public/plan-time'),localStorage:{getItem:()=>null}});
 vm.runInContext(fs.readFileSync(require.resolve('../public/planner'),'utf8'),context);
 return {open:window.openPublication,click,calls,writes,scans:()=>scans,$,post};
}
test('Planning bekijken, wisselen en sluiten laat voorstellen, wachttaken en omslagen ongemoeid',async()=>{
 const f=fixture();
 await f.open(['fresh','old','fresh']);
 assert.match(f.$('#planPanel').innerHTML,/planProposal/);
 await f.click('pick','2');
 assert.match(f.$('#planPanel').innerHTML,/Mijn titel/);
 assert.match(f.$('#planPanel').innerHTML,/wachtende opdracht/);
 await f.click('review');
 assert.match(f.$('#planNote').textContent,/Concept opslaan/);
 await f.click('pick','3');
 await f.click('close');
 assert.deepEqual(f.calls.map(c=>c.action),['planList','preview','preview']);
 assert.ok(f.calls.slice(1).every(c=>c.body.readOnly===true));
 assert.equal(f.scans(),0);
 assert.deepEqual(f.writes,[]);
});
test('Expliciet opslaan bewaart alleen het gekozen platform zonder verzenden',async()=>{
 const f=fixture();
 await f.open('fresh');
 await f.click('pick','1');
 await f.click('save');
 assert.deepEqual(f.calls.map(c=>c.action),['planList','preview','planSave']);
 assert.deepEqual(f.writes.map(([kind,row])=>[kind,row.id]),[['planDraft','plan-fresh-tiktok']]);
 assert.equal(f.$('#planNote').textContent,'Concept opgeslagen.');
});
test('Bestaande omslaganalyse blijft beschikbaar bij een apart aangevraagde herberekening',async()=>{
 const f=fixture();
 await f.post('/api/publishing/preview',{id:'fresh',variant:1});
 assert.equal(f.scans(),1);
 assert.deepEqual(f.writes.map(([kind])=>kind),['frameSuggestion']);
});
test('A 360p recording keeps its preview and draft controls, with a warning even on the waiting item',async()=>{
 const f=fixture({width:640,height:360});
 await f.open('fresh');
 assert.match(f.$('#planPanel').innerHTML,/640 × 360/);
 assert.match(f.$('#planPanel').innerHTML,/Proefmontage downloaden/);
 assert.doesNotMatch(f.$('#planPanel').innerHTML,/Zelf uploaden/);
 const queue=await f.post('/api/publishing/planList',{});
 assert.match(queue.jobs[0].publicationIssue,/640 × 360/);
 assert.deepEqual(f.writes,[]);
 await f.click('save');
 assert.deepEqual(f.writes.map(([kind])=>kind),['planDraft']);
});
