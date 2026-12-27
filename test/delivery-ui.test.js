'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const next=()=>new Promise(resolve=>setImmediate(resolve));

async function setup(){
 const requests=[],opened=[],links=[];
 const clip={id:'a-b-c',revision:2,title:'Test <video>'};
 const current={...clip,choice:{mode:'desktop',name:'',folder:''},desktop:true,planned:'Montages › Player',
  name:'Test.mp4',defaultName:'Test.mp4',state:'draft'};
 class Element{
  constructor(tag){this.tag=tag;this.children=[];this.handlers={};this.paused=true;this.value='';this.open=false}
  append(...nodes){this.children.push(...nodes)}
  add(node){this.append(node)}
  after(node){this.next=node}
  replaceChildren(...nodes){this.children=nodes}
  setAttribute(name,val){this[name]=val}
  removeAttribute(name){delete this[name]}
  addEventListener(name,fn){this.handlers[name]=fn}
  get all(){return this.children.flatMap(n=>[n,...(n.all||[])])}
  get childElementCount(){return this.children.length}
  querySelector(tag){return this.all.find(el=>el.tag===tag)}
  showModal(){this.open=true}
  close(){this.open=false;this.handlers.close?.()}
  pause(){this.paused=true;this.onpause?.()}
  async play(){this.paused=false;this.onplay?.()}
  load(){}
  click(){if(this.tag==='a')links.push(this.href);return this.onclick?.()}
  remove(){}
 }
 const title=new Element('p'),exportButton=new Element('button'),root=new Element('body');
 const document={body:root,createElement:n=>new Element(n),addEventListener:(name,fn)=>root.addEventListener(name,fn),
  getElementById:name=>({studioExport:exportButton,studioTitle:title})[name]};
 const window={cvEditor:{currentClip:()=>clip},events:{},addEventListener(name,fn){this.events[name]=fn}};
 const env={window,document,Option:class{},location:{hash:'#edit'},refresh:async()=>{},
  studioOpen:id=>opened.push(id),readyDownload:()=>false,post:async(url,body)=>{
   const kind=url.split('/').at(-1);requests.push({kind,...body});
   if(kind==='settings'){
    current.choice={mode:body.mode,name:body.name,folder:body.folder};
    current.name=body.name+'.mp4';current.planned='Montages › '+body.folder;
   }
   if(kind==='restore')current.internal='verified';
   if(kind==='relink')current.external='verified';
   return structuredClone(current);
  }};
 vm.runInNewContext(fs.readFileSync(require.resolve('../public/delivery.js'),'utf8'),env);
 await next();
 const dialog=root.querySelector('dialog'),find=text=>dialog.all.find(el=>el.textContent===text);
 const ready=()=>Object.assign(current,{state:'ready',internal:'verified',external:'verified',canRelink:true,
  canReveal:true,location:'Montages',filename:'File.mp4',path:'Verified/File.mp4',size:1234100});
 return {env,window,current,clip,ready,requests,dialog,find,opened,links,exportButton,hint:title.next,
  open:(action,expected)=>window.clipDelivery.open(clip.id,action,expected)};
}

test('a stale queue action cannot play or reveal the new output on status refresh',async()=>{
 const x=await setup();
 x.ready();
 Object.assign(x.current,{revision:3,artifact:'new'});
 const post=x.env.post;
 x.env.post=async(url,input)=>{
  if(input.artifact==='old'){
   assert.equal(input.revision,2);
   throw Error('Export gewijzigd');
  }
  return post(url,input);
 };
 await x.open('reveal',{artifact:'old',revision:2});
 assert.ok(x.find('Export gewijzigd'));
 assert.equal(x.dialog.querySelector('video'),undefined);
 assert.ok(!x.requests.some(r=>r.kind==='reveal'));
 await x.find('Huidige versie bekijken').click();
 assert.match(x.dialog.querySelector('video').src,/video\?v=3&artifact=new$/);
 assert.ok(x.dialog.querySelector('video').paused);
});

test('Editor shows the selected folder before export, saves a draft location and never polls file bytes',async()=>{
 const x=await setup();
 assert.match(x.hint.textContent,/Opslaan in · Montages/);
 await x.window.events['cv-state']();
 await x.window.events['cv-editor-paint']();
 assert.deepEqual(x.requests.map(r=>r.kind),['plan']);
 await x.hint.click();
 assert.ok(x.find('Exportinstellingen'));
 assert.ok(!x.find('Toon in map'));
 const form=x.dialog.querySelector('form');
 const [folder,name]=form.all.filter(n=>n.tag==='input');
 folder.value='Monday';name.value='Episode.mp4';
 form.oninput();
 form.onsubmit({preventDefault(){}});
 await next();
 assert.deepEqual(x.requests.at(-2),{kind:'settings',revision:2,mode:'desktop',folder:'Monday',name:'Episode'});
 assert.match(x.hint.textContent,/Monday/);
 assert.equal(x.requests.at(-1).kind,'status');
 x.find('Terug naar de editor').click();
 assert.deepEqual(x.opened,[x.clip.id]);
});
test('A visible ready export plays, pauses, requests an exact reveal and offers a revision-bound download',async()=>{
 const x=await setup();
 x.ready();
 await x.open('play');
 assert.ok(x.find('Je clip is klaar'));
 assert.equal(x.dialog.querySelector('video').paused,false);
 await x.find('Pauzeren').click();
 assert.equal(x.dialog.querySelector('video').paused,true);
 await x.find('Toon in map').click();
 assert.deepEqual(x.requests.at(-1),{kind:'reveal',revision:2,library:false});
 const url='/api/delivery/a-b-c/download?revision=2';
 assert.equal(x.find('Download MP4').href,url);
 const event={preventDefault(){},stopImmediatePropagation(){}};
 x.exportButton.handlers.click(event);
 assert.deepEqual(x.links,[]);
 x.env.readyDownload=()=>true;
 x.exportButton.handlers.click(event);
 assert.deepEqual(x.links,[url]);
});
test('A missing external file cannot auto-open a fallback. Only explicit relink or restore is submitted.',async()=>{
 const x=await setup();
 x.ready();x.current.external='missing';
 await x.open('reveal');
 assert.equal(x.requests.at(-1).kind,'status');
 assert.ok(x.find('Toon lokale MP4'));
 const link=x.dialog.querySelector('form');
 link.querySelector('input').value='"Moved.mp4"';
 link.onsubmit({preventDefault(){}});
 await next();
 assert.deepEqual(x.requests.at(-1),{kind:'relink',revision:2,path:'Moved.mp4'});
 x.current.internal='missing';
 await x.open();
 assert.equal(x.dialog.querySelector('video'),undefined);
 await x.find('Herstel in Mijn clips').click();
 assert.ok(x.dialog.querySelector('video'));
 x.current.canReveal=false;
 await x.open('reveal');
 assert.equal(x.requests.at(-1).kind,'status');
 assert.ok(x.find('Pad kopiëren'));
 assert.ok(x.find('Download MP4'));
});
test('A failed check offers a retry and a closed dialog cannot reveal on a late response',async()=>{
 const x=await setup();
 x.ready();
 const original=x.env.post;
 x.env.post=async()=>{throw Error('Offline')};
 await x.open();
 assert.ok(x.find('Offline'));
 x.env.post=original;
 await x.find('Opnieuw proberen').click();
 assert.ok(x.find('Je clip is klaar'));
 let finish;
 x.env.post=()=>new Promise(resolve=>{finish=resolve});
 const pending=x.open('reveal');
 x.dialog.close();
 x.env.post=original;
 finish(x.current);
 await pending;
 assert.equal(x.dialog.open,false);
 assert.equal(x.requests.some(r=>r.kind==='reveal'),false);
});

test('nonempty small downloads never appear as an empty file in the result dialog',async()=>{
 for(const [size,label] of [[17,'17 B'],[1024,'1 kB'],[16896,'16,5 kB'],[1048576,'1 MB'],[undefined,'Grootte onbekend']]){
  const x=await setup();
  x.ready();x.current.size=size;
  await x.open();
  assert.ok(x.find('File.mp4 · '+label),label);
 }
});
