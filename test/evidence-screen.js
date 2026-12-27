'use strict';
const fs=require('node:fs');
const vm=require('node:vm');

// Exercise the real local forms with synthetic counters, without a platform account.
class Element {
 constructor(tag){this.tag=tag;this.children=[];this.value='';this.isConnected=true}
 append(n){n.parentElement=this;this.children.push(n)}
 replaceChildren(...nodes){this.children=[];nodes.forEach(n=>this.append(n))}
 setAttribute(k,v){this[k]=v}
 showModal(){}
 close(){this.parentElement.children=this.parentElement.children.filter(n=>n!==this)}
 remove(){this.close()}
 get walk(){return this.children.flatMap(n=>[n,...n.walk])}
 get elements(){return this.walk.filter(n=>n.name)}
 get valueAsNumber(){return Number(this.value)}
 get text(){return this.walk.map(n=>n.textContent).filter(Boolean).join('\n')}
 querySelector(tag){return this.walk.find(n=>n.tag===tag)}
 click(name){return this.walk.find(n=>n.tag==='button'&&n.textContent===name).onclick()}
}
const clip={clipId:'demo',revision:4,stamp:'local-test',title:'Montage',seconds:8};
async function screen(posts=[],platform='Instagram Reels'){
 const root=new Element('div'),tabs=new Element('div'),window={},writes=[],reads=[];
 const document={body:new Element('body'),createElement:n=>new Element(n),getElementById:id=>id==='evPlatforms'?tabs:null};
 const html=fs.readFileSync(require.resolve('../public/index.html'),'utf8').split('id="evPlatforms"')[1].split('</div>')[0];
 for(const [,value,textContent] of html.matchAll(/<button[^>]*value="(\w+)"[^>]*>([^<]+)<\/button>/g))tabs.append(Object.assign(new Element('button'),{value,textContent}));
 const data={clips:[clip],posts,reviews:[],metrics:[],growth:[],cohorts:[]};
 const context=vm.createContext({
  window,document,URL,
  api:async route=>{
   reads.push(route);
   if(route==='/api/evidence')return data;
   if(route==='/api/goals')return [{platform:'instagram',title:'Legacy',followers:888,views:999}];
   return {};
  },
  post:async(route,body)=>{writes.push({route,body:JSON.parse(JSON.stringify(body))});return {}},
  FormData:class{constructor(f){return f.elements.filter(n=>!n.disabled).map(n=>[n.name,n.value||n.children[0]?.value||''])}}
 });
 for(const file of ['goals','evidence'])vm.runInContext(fs.readFileSync(require.resolve('../public/'+file+'.js'),'utf8'),context);
 await window.cvEvidence.mount(root);
 tabs.click(platform);
 const form=()=>document.body.querySelector('form');
 const field=name=>form().elements.find(n=>n.name===name);
 const enter=(name,value)=>{const el=field(name);el.value=value;el.oninput?.();el.onchange?.({target:el})};
 const save=async()=>{
  await form().onsubmit({preventDefault(){}});
  await new Promise(resolve=>setImmediate(resolve)); // async refresh after a successful local save
 };
 return {root,tabs,window,writes,reads,body:document.body,field,enter,save};
}
module.exports={screen,clip};
