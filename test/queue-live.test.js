'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const queue=require('../public/queue');
const source=fs.readFileSync(require.resolve('../public/live-channels.js'),'utf8');
function live(){
 let now=Date.now(),clock;
 const events={},fields={},reads=[],writes=[];
 function element(tag){
  return {tag,value:'',dataset:{},children:[],textContent:'',parentElement:{},classList:{toggle(){}},
   querySelector(key){return this.children.find(node=>node.tag===key)||{}},
   setAttribute(){},append(...nodes){this.children.push(...nodes)},
   replaceChildren(...nodes){this.children=nodes;this.textContent=''},focus(){}};
 }
 const el=id=>fields[id]??=element('div');
 const listen=(name,fn)=>events[name]=fn;
 const window={clipQueue:queue,addEventListener:listen,setInterval:fn=>{clock=fn;return 1},clearInterval:()=>{clock=null}};
 const document={getElementById:el,createElement:element,addEventListener:listen};
 const monitor={id:'m',captureId:'first',active:true,status:'live',capturedSeconds:40,lastSegmentAt:now-1200,options:{fastLive:true}};
 const summary={names:['first'],limit:3,recording:1,run:'current',channels:[{monitorId:'m',name:'first',state:'live'}],until:now+600000};
 const state={monitors:[monitor]};
 const context={window,document,location:{},state,requestAnimationFrame:cb=>cb(),sessionStorage:{setItem(){},getItem(){},removeItem(){}},
  Date:class extends Date {static now(){return now}},
  api:async url=>{reads.push(url);return summary},post:async(url,body)=>{writes.push([url,body]);return {...summary,added:['next'],duplicates:[]}}};
 el('minutes').value='240';
 vm.runInNewContext(source,context);
 const text=()=>el('channels5').children[0]?.querySelector('span').textContent;
 return {el,monitor,summary,context,events,document,state,text,reads,writes,
  advance:ms=>{now+=ms;clock?.()},...window.liveChannels};
}

test('a scheduled manual session is labelled as planned without claiming footage or a full queue',async()=>{
 const x=live();
 x.monitor.status='upcoming';delete x.monitor.capturedSeconds;
 Object.assign(x.summary,{channels:[],names:[],recording:0,manual:[{name:'YouTube',monitorId:'m',state:'upcoming',manual:true}]});
 await x.refresh();
 assert.match(x.text(),/Gepland.*wacht tot de uitzending begint/);
 assert.doesNotMatch(x.text(),/Neemt op|Opnieuw verbinden|opnameplek|Offline/);
 assert.equal(x.el('liveCount52').textContent,'1 gevolgd · 0 in opname');
});

test('live claims need recent advancing footage and cannot count shared monitors twice',async()=>{
 const x=live();
 x.summary.names.push('alias');
 x.summary.channels.push({monitorId:'m',name:'alias',state:'live',shared:true});
 await x.refresh();
 assert.match(x.text(),/Neemt op/);
 assert.equal(x.el('liveCount52').textContent,'2 gevolgd · 1 in opname');
 x.advance(31000);
 await x.refresh();
 assert.doesNotMatch(x.text(),/Neemt op/);
 assert.match(x.text(),/Geen recent beeld/);
 x.monitor.lastSegmentAt+=31000;
 x.events['cv-state']();
 assert.match(x.text(),/Neemt op/);
 x.monitor.detail='Opname klaar. Laatste clips monteren.';
 x.events['cv-state']();
 assert.doesNotMatch(x.text(),/Neemt op/);
 assert.match(x.text(),/Laatste clips/);
});

test('an inconsistent channel reply cannot announce recovery or displace the last known rows',async()=>{
 for(const patch of [
  {limit:undefined},{limit:NaN},{limit:-1},{until:null},{names:[]},{names:['first','first'],channels:[{name:'first'},{name:'first'}]},
  {manual:[{name:123}]},{names:[true],channels:[{name:true}]}
 ]){
  const x=live();
  await x.refresh();
  x.context.api=async()=>({...x.summary,...patch});
  await x.refresh({background:true});
  assert.equal(x.text(),'Status onbekend');
  assert.equal(x.el('liveCount52').textContent,'Opnamestatus onbekend');
  x.context.api=async()=>x.summary;
  await x.refresh();
  assert.match(x.text(),/Neemt op/);
  assert.equal(x.writes.length,0);
 }
});
test('a malformed write acknowledgement never triggers a repeated write or clears typed names',async()=>{
 const x=live();await x.refresh();
 x.el('liveUrl').value='next';
 let posts=0;
 x.context.post=async()=>{posts++;return {...x.summary,names:[]}};
 try{await x.start({})}catch(e){assert.match(e.message,/bevestiging/)}
 assert.equal(posts,1);
 assert.equal(x.el('liveUrl').value,'next');
 assert.equal(x.el('liveCount52').textContent,'Opnamestatus onbekend');
 await x.refresh();
 assert.equal(posts,1);
});
test('older servers must advance captured seconds within the same recording',async()=>{
 const x=live();
 delete x.monitor.lastSegmentAt;
 await x.refresh();
 assert.match(x.text(),/nog niet bevestigd/);
 x.monitor.capturedSeconds+=10;
 x.events['cv-state']();
 assert.match(x.text(),/Neemt op/);
 x.monitor.captureId='changed';
 x.monitor.capturedSeconds+=10;
 x.events['cv-state']();
 assert.doesNotMatch(x.text(),/Neemt op/);
});

test('failed live status hides recording claims, retains edits and recovers independently of queue reads',async()=>{
 const x=live();
 await x.refresh();
 const field=x.el('liveUrl'),api=x.context.api;
 field.value='unfinished';field.oninput();
 x.context.api=async()=>{throw Error('Failed to fetch')};
 assert.equal(await x.refresh({background:true}),null);
 x.advance(4000);
 assert.equal(x.el('liveHomeCount').textContent,'Livestatus onbekend');
 assert.equal(x.text(),'Status onbekend');
 assert.equal(x.el('channels5').children.length,1);
 assert.match(x.el('status5').querySelector('span').textContent,/4 s geleden/);
 x.events['cv-state']();
 assert.equal(x.text(),'Status onbekend');
 x.context.api=api;
 await x.refresh({background:true});
 assert.match(x.text(),/Neemt op/);
 assert.equal(field.value,'unfinished');
 assert.equal(x.writes.length,0);
});

test('a late read or network rejection never replaces a newer group update',async()=>{
 const x=live();await x.refresh();
 const slow=Promise.withResolvers();
 let count=0;
 x.context.api=()=>{count++;return slow.promise};
 const checks=Array.from({length:6},()=>x.refresh({background:true}));
 x.el('liveUrl').value='next';
 x.context.post=async()=>({...x.summary,names:[...x.summary.names,'next'],channels:[...x.summary.channels,{name:'next',state:'waiting'}],added:['next'],duplicates:[]});
 await x.start({});
 slow.reject(Error('previous failed'));
 await Promise.all(checks);
 assert.equal(count,1);
 assert.equal(x.el('channels5').children.length,2);
 assert.match(x.el('liveCount52').textContent,/2 gevolgd/);
});

test('authentication denial stops background attempts while allowing a manual retry',async()=>{
 const x=live();
 const api=x.context.api;
 let attempts=0;
 x.context.api=async()=>{attempts++;throw Object.assign(Error('forbidden'),{request:{status:403}})};
 await x.refresh({background:true});
 x.advance(120000);
 await x.refresh({background:true});
 assert.equal(attempts,1);
 assert.match(x.el('status5').children[0],/Geen toegang/);
 x.context.api=api;
 await x.el('status5').querySelector('button').onclick();
 assert.equal(x.reads.length,1);
});
