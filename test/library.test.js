const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const script=require('node:fs').readFileSync(require.resolve('../public/library.js'),'utf8');

function library(){
 const elements={},listeners={},requests=[];
 const $=key=>elements[key]??={value:'',classList:{toggle(){}},setAttribute(){},after(button){this.next=button;}};
 const document={
  body:{classList:{toggle(){}}},createElement:()=>({}),querySelectorAll:()=>[],
  addEventListener:(name,fn)=>listeners[name]=fn
 };
 let timer,changed;
 const context={
  $,document,selected:new Set(),state:null,window:{addEventListener(){},matchMedia:()=>({matches:false})},
  source:()=>({creator:'José',platform:'Twitch'}),localStorage:{getItem:()=>null},
  MutationObserver:class{constructor(fn){changed=fn;}observe(){}},
  setTimeout:fn=>{timer=fn;},clearTimeout:()=>{timer=null;},
  when:String,active:s=>s==="running",update(){},exported:c=>c.ready,time:String,durationOf:()=>0,esc:String,
  filtered:clips=>clips.filter(c=>context.window.clipLibrary.matches(c)),
  post:async(path,body)=>requests.push([path,body]),refresh:async()=>{},error:e=>{throw e;}
 };
 vm.runInNewContext(script,context);
 context.state={clips:[{id:'a',title:'Café',ready:true},{id:'b',title:'Finale',ready:true}],trash:[{id:'old'}]};
 return {...context,context,api:context.window.clipLibrary,listeners,requests,tick:()=>timer?.(),changed};
}
test('the same master clip is discoverable via the search video and its own Twitch recording',()=>{
 const {api,$}=library();
 const sources=new Map([['hd',{title:'Original'}],['ref',{title:'YouTube challenge'}]]);
 const c={id:'copy',sourceId:'hd',sourceMatch:{referenceId:'ref'}};
 for(const id of ['hd','ref','other']){
  $('#projectClipPicker').value=id;
  assert.equal(api.predicate(sources)(c),id!=='other');
 }
 $('#projectClipPicker').value='';
 $('#clipSearch').value='challenge';
 assert.equal(api.predicate(sources)(c),true);
 sources.get('ref').mineHidden=true;
 assert.equal(api.predicate(sources)(c),false);
 assert.equal(c.sourceId,'hd');
});
test('Alleen een lege bibliotheek met beschikbare bronvideo’s biedt doorgaan aan',()=>{
 const {$,api,state,context,window,listeners,requests}=library();
 context.location={get hash(){return '#library'},set hash(value){assert.equal(value,'library')}};
 context.renderCollections=api.render;
 let empty,opened;
 window.cvCollection={render(host,items,compact,notice){empty=notice}};
 window.renderMine=options=>{opened=options};
 state.clips=[];state.trash=[];
 const video={id:'video',name:'Privétitel',media:{duration:23}};
 const render=(options={})=>{api.open(options);return empty};
 assert.match(render(),/Kies een video/);
 for(const extra of [{mineHidden:true},{missing:true},{temporary:true},{liveWindow:true},{radar:true},
  {trashedAt:'2026'},{media:null},{media:{duration:0}},{media:{duration:Infinity}}]){
  state.sources=[{...video,...extra}];
  assert.doesNotMatch(render(),/data-open-sources|Privétitel/);
 }
 state.sources.push(video);
 assert.match(render(),/data-open-sources/);
 assert.doesNotMatch(empty,/Privétitel/);
 assert.match(render({view:'favorites'}),/geen favorieten/);
 assert.match(render({view:'drafts'}),/Geen concepten/);
 assert.match(render({view:'exports'}),/Geen actuele MP4/);
 for(const selection of [{clipIds:[]},{sourceId:'video'},{jobId:'job'},{roundId:'round'}])
  assert.match(render(selection),/Deze selectie/);
 render();
 $('#clipSearch').value='onbekend';api.render();
 assert.match(empty,/Wis de filters/);
 $('#clipSearch').value='';api.render();
 listeners.click({target:{closest:selector=>selector==='#clips [data-open-sources]'}});
 assert.equal(opened.trash,false);
 assert.equal(opened.sourceId,undefined);
 assert.deepEqual(requests,[]);
});
test('Herstel beperkt zich tot de laatste verplaatsing en slaat al herstelde clips over',async()=>{
 const {$,api,state,requests}=library(),undo=$('#showTrash').next;
 api.sync();assert.equal(undo.hidden,true);
 state.trash.push(...state.clips.splice(0));api.sync();
 assert.match(undo.textContent,/\(2\)/);
 state.clips.push(state.trash.pop());api.sync();
 await undo.onclick();
 assert.deepEqual(JSON.parse(JSON.stringify(requests)),[['/api/clips/restore',{ids:['a']}]]);
 assert.equal(undo.hidden,true);
});
test('Accentloze zoekwoorden combineren met selectie en bulkfavorieten',async()=>{
 const {$,api,state,selected,requests}=library();
 selected.add('a');selected.add('b');
 $('#clipSearch').value='TWITCH cafe jose';
 assert.deepEqual([...api.downloadIds()],['a']);
 await $('#bulkStars').onclick();
 assert.equal(requests.length,1);
 assert.equal(requests[0][0],'/api/clips/a/favorite');
 assert.equal(state.clips.length,2);
});
test('Hoverpreview stopt bij verwijderde kaart en respecteert verminderde beweging',()=>{
 const {listeners,tick,changed,window}=library();
 const video={matches:()=>true,isConnected:true,paused:true,muted:false,currentTime:8,
  play(){this.paused=false;return Promise.resolve();},pause(){this.paused=true;}};
 const event={pointerType:'mouse',target:video};
 listeners.pointerover(event);tick();
 assert.ok(video.muted&&!video.paused);
 video.isConnected=false;video.currentTime=10;changed();
 assert.ok(!video.muted&&video.paused);
 assert.equal(video.currentTime,8);
 video.isConnected=true;window.matchMedia=()=>({matches:true});
 listeners.pointerover(event);tick();
 assert.ok(video.paused&&!video.muted);
});

test('round excludes hidden selections and counts only ready exports',()=>{
 const {$,api,state,selected}=library();
 state.jobs=[{id:'one',roundId:'new',status:'running'},{id:'two',roundId:'old'}];
 state.clips[0].analysisJobId='one';
 state.clips[1].analysisJobId='two';
 selected.add('a');selected.add('b');
 $('#roundFilter').value='new';
 api.sync();
 assert.deepEqual([...api.downloadIds()],['a']);
 api.counts(state.clips.filter(api.matches));
 assert.match($('#roundCount').textContent,/1 klaar · 1 gekozen.*1 opname bezig/);
});
