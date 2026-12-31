const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const script=name=>fs.readFileSync(require.resolve('../public/'+name+'.js'),'utf8');
const app=script('app');
function make(){
 const nodes={},views=['clips','drafts','exports','favorites','sources','trash'].map(libraryView=>({dataset:{libraryView},setAttribute(){}}));
 const $=key=>nodes[key]??={value:'',hidden:false,children:[],classList:{toggle(){}},focus(){this.focused=true},setAttribute(){},after(button){this.next=button;}};
 const listeners={},log=[];
 const document={
  body:{},querySelector:()=>null,querySelectorAll:s=>s==='[data-library-view]'?views:[],
  createElement:()=>({}),addEventListener:(name,fn)=>listeners[name]=fn
 };
 const env={
  $,document,selected:new Set(),state:null,location:{get hash(){return this.value||'#home'},set hash(v){this.value=v.startsWith('#')?v:'#'+v}},
  window:{addEventListener(){},cvCollection:{recording:s=>s?.name,render:(element,clips,compact)=>log.push({ids:clips.map(c=>c.id),compact})}},
  MutationObserver:class{observe(){}},localStorage:{getItem:()=>null},
  source:id=>env.state.sources.find(s=>s.id===id),
  when:String,active:s=>['running','queued'].includes(s),update(){},
  time:n=>'00:00:'+String(n).padStart(2,'0'),durationOf:c=>c.end-c.start,
  renderCollections:()=>env.window.clipLibrary.render(),
  error:err=>{throw err},esc:String
 };
 vm.createContext(env);
 vm.runInContext(app.match(/^const exported=.*;$/m)[0]+'\n'+app.slice(app.indexOf('function filtered('),app.indexOf('function renderCollections(')),env);
 vm.runInContext(script('library'),env);
 env.state={
  sources:[{id:'one',creator:'Kaï',name:'Winter',created:'2026-01-01'},{id:'two',creator:'Lana',name:'Fire'}],
  jobs:[
   {id:'a',roundId:'old',created:'2026-01-02',status:'failed',clipIds:['A','B']},
   {id:'b',roundId:'new',created:'2026-01-03',status:'running',clipIds:['C']},
   {id:'c',roundId:'new',created:'2026-01-03',status:'done',clipIds:['D']}
  ],
  clips:[
   {id:'A',sourceId:'one',analysisJobId:'a',revision:2,export:{revision:1}},
   {id:'B',sourceId:'one',revision:2,export:{revision:2}},
   {id:'C',sourceId:'one',analysisJobId:'b',revision:4,exportMissing:true,export:{revision:4}},
   {id:'D',sourceId:'two',revision:2,export:{revision:2},favorite:true},
   {id:'E',sourceId:'one',analysisJobId:'b',revision:1}
  ],trash:[]
 };
 return {...env,api:env.window.clipLibrary,views,log,ids:()=>Array.from(log.at(-1).ids)};
}
test('exact scopes support empty selections, repeated source IDs and pending job outputs',()=>{
 const {api,ids,location,state}=make();
 api.open({clipIds:[]});assert.deepEqual(ids(),[]);
 api.open({clipIds:['E','B','B','unknown']});assert.deepEqual(ids(),['B','E']);
 api.open({jobId:'b'});assert.deepEqual(ids(),['C','E']);
 api.open({sourceId:'one',clipIds:['A','B','D']});assert.deepEqual(ids(),['A','B']);
 api.open({jobId:'next'});assert.deepEqual(ids(),[]);
 state.jobs.push({id:'next',clipIds:['D']});api.render();assert.deepEqual(ids(),['D']);
 assert.equal(location.hash,'#library');
});
test('round membership combines analysis and job output IDs, and never widens missing rounds',()=>{
 const {api,$,ids}=make();
 api.open({roundId:'new'});assert.deepEqual(ids(),['C','D','E']);
 assert.match($('#roundCount').textContent,/1 klaar.*1 opname bezig/);
 api.open({roundId:'old'});assert.deepEqual(ids(),['A','B']);
 assert.match($('#roundCount').textContent,/1 mislukt/);
 api.open({roundId:'unknown'});assert.deepEqual(ids(),[]);
 $('#latestRound').onclick();assert.deepEqual(ids(),['C','D','E']);
});
test('stale exports and missing files are drafts, not ready exports, even after a source job succeeded',()=>{
 const {api,ids,$,views}=make();
 api.open({view:'drafts'});assert.deepEqual(ids(),['A','C','E']);
 views[2].onclick();assert.deepEqual(ids(),['B','D']);
 views[3].onclick();assert.deepEqual(ids(),['D']);
 api.open();
 $('#clipFilters [name=status]').value='done';
 api.render();assert.deepEqual(ids(),['B','D']);
});
test('search, clear, selection and download stay within the opened group',()=>{
 const {api,ids,$,selected}=make();
 selected.add('D');selected.add('B');
 api.open({clipIds:['A','B','C']});
 $('#clipSearch').value='kai winter';api.render();
 assert.deepEqual(ids(),['A','B','C']);
 assert.deepEqual([...api.downloadIds()],['B']);
 $('#clipSearch').value='lana';api.render();
 assert.deepEqual(ids(),[]);assert.deepEqual([...api.downloadIds()],[]);
 $('#clearFilters').onclick();assert.deepEqual(ids(),['A','B','C']);
 $('#releaseScope').onclick();assert.deepEqual(ids(),['A','B','C','D','E']);
});
test('Home includes drafts beside exports and only draws four recent cards',()=>{
 const {api,log,$,ids}=make();
 api.recent();assert.deepEqual(ids(),['A','B','C','D']);assert.equal(log[0].compact,true);
 $('#home').hidden=true;api.recent();assert.equal(log.length,1);
});
test('a library refresh does not build clip cards for other views',()=>{
 const {api,log,location}=make();
 location.hash='#queue';api.render();assert.equal(log.length,0);
});
test('completed results use the returned order, isolate the group and return to normal search',()=>{
 const {api,state,ids,$}=make();
 const job={id:'done',status:'done',clipIds:['D','B','B']};
 state.jobs.unshift(job);
 api.open({resultId:job.id,clipIds:job.clipIds});
 assert.deepEqual(ids(),['D','B']);
 assert.deepEqual(Array.from(api.reviewList(),c=>c.id),['D','B']);
 assert.equal($('#library h1').textContent,'Je 2 clips zijn klaar');
 assert.equal($('#clips [data-library-play]').focused,true);
 $('#showResultTools').onclick();
 $('#clipSearch').value='Winter';api.render();
 assert.deepEqual(ids(),['B']);
 assert.equal(api.rememberResult('D'),false);
 assert.equal(api.rememberResult('B'),true);
 $('#showResultTools').onclick();
 assert.deepEqual(ids(),['D','B']);
 $('#releaseScope').onclick();
 assert.deepEqual(ids(),['A','B','C','D','E']);
 assert.equal($('#showResultTools').hidden,true);
 assert.equal($('#library h1').textContent,'Mijn clips');
 assert.equal(api.reviewList().length,0);
});
test('ready is reserved for a finished selection with current MP4s and no pending render',()=>{
 const {api,state,$}=make();
 const title=()=>$('#library h1').textContent;
 const open=ids=>api.open({resultId:'c',clipIds:ids});
 open(['D']);assert.equal(title(),'Je clip is klaar');
 for(const ids of [['A'],['B','C'],['D','gone'],['E']]){
  open(ids);
  assert.equal(title(),'Je resultaten');
 }
 open(['D','gone']);
 assert.match($('#collectionScope').textContent,/^1 clip(?: ·|$)/);
 assert.doesNotMatch($('#collectionScope').textContent,/niet beschikbaar/);
 open(['D']);
 state.jobs[2].status='running';
 api.render();assert.equal(title(),'Clips in bewerking');
 state.jobs[2].status='done';
 const pending={id:'render',type:'export',status:'queued',clipIds:['D']};
 state.jobs.push(pending);
 api.render();assert.equal(title(),'Clips in bewerking');
 pending.status='running';api.render();assert.equal(title(),'Clips in bewerking');
 pending.clipIds=['B'];api.render();assert.equal(title(),'Je clip is klaar');
 state.jobs.splice(2,1);api.render();assert.equal(title(),'Je resultaten');
});
test('reviewing the next page reveals the chosen card and avoids unrelated MP4s',()=>{
 const {api,state,ids,$}=make();
 const clips=Array.from({length:18},(_,i)=>({id:'extra'+i,sourceId:'one',revision:1,export:{revision:1}}));
 const job={id:'many',status:'done',clipIds:clips.map(c=>c.id)};
 state.jobs.unshift(job);
 state.clips.push(...clips.reverse());
 api.open({resultId:job.id,clipIds:job.clipIds});
 assert.equal(ids().length,16);
 assert.equal(api.reviewList().length,18);
 assert.equal(api.rememberResult('B'),false);
 assert.equal(api.rememberResult('extra16'),true);
 assert.deepEqual(ids(),job.clipIds);
 assert.equal($('#moreClips').hidden,true);
});
test('proofs and previews are revision specific, with speed-adjusted durations',()=>{
 const ctx={window:{addEventListener(){}},$:()=>({}),document:{body:{append(){}},addEventListener(){}},
  durationOf:c=>c.end-c.start,time:n=>'00:00:'+String(n).padStart(2,'0')};
 vm.runInNewContext(app.match(/^const exported=.*;$/m)[0]+'\n'+script('collection'),ctx);
 const {playable,duration}=ctx.window.cvCollection;
 const c={revision:3,start:2,end:22,speed:2,export:{revision:2},preview:{revision:2,file:'v2.mp4'}};
 assert.equal(playable(c),'source');assert.equal(duration(c),'0:10');
 c.preview.revision=3;assert.equal(playable(c),'proof');
 c.export={revision:3,media:{duration:8.2}};assert.equal(playable(c),'video');assert.equal(duration(c),'0:08');
 c.exportMissing=true;assert.equal(playable(c),'proof');
});
test('review markers follow export time and disappear for ambiguous timelines',()=>{
 const ctx={window:{addEventListener(){}},$:()=>({}),document:{body:{append(){}},addEventListener(){}}};
 vm.runInNewContext(script('collection'),ctx);
 const {reviewMarks,reviewNote}=ctx.window.cvCollection;
 const c={revision:1,start:100,end:120,narrative:{episode:'correction',beats:[{role:'turn',start:108,end:110},{role:'response',start:117,end:119}]},
  export:{sourceSegments:[{start:100,end:120}],revision:1,speed:2,media:{duration:10},warnings:['Wisselende of afgesneden facecam rond 0.00 s.']}};
 assert.equal(JSON.stringify(reviewMarks(c)),JSON.stringify([['Begin',0],['Keerpunt',3.3],['Reactie',7.8]]));
 assert.match(reviewNote(c),/camera/);
 for(const change of [{revision:2},{cutaway:{}},{segments:[{}]},{start:99},{export:null},{narrative:null}]){
  assert.equal(reviewMarks({...c,...change}).length,0);
 }
});
test('old automatic webcam-only browser exports show a screen hint until the edit changes',()=>{
 const ctx=make();
 ctx.document.body.append=()=>{};
 ctx.document.createElement=()=>({content:{firstElementChild:{}}});
 ctx.safeUrl=()=>'';
 vm.runInNewContext(app.match(/^const exported=.*;$/m)[0]+'\n'+script('collection'),ctx);
 const {reviewNote,render}=ctx.window.cvCollection;
 const frame={layout:'blur',camera:{hidden:true},gameplay:{hidden:false},shots:[]};
 const c={id:'old',sourceId:'one',autoGenerated:true,revision:1,review:'pending',layout:'blur',
  storyEdit:{kind:'chat-advice',visual:'webcam'},frameLayers:frame,layers:[{kind:'text',id:'story-setup'}],
  checkBeforeUse:false,export:{revision:1,media:{duration:10}}};
 const host={children:[],insertBefore(node){this.children.push(node)}};
 render(host,[c],true);
 assert.match(host.children[0].rendered,/cvIssue[^>]*>Alleen de webcam.*zonder privégegevens/);
 for(const change of [{revision:2},{manual:true},{autoGenerated:false},{review:'approved'},{recutOf:'original'},
  {duplicateOf:'original'},{storyEdit:{kind:'last-try',visual:'webcam'}},{storyEdit:{kind:'chat-advice',visual:'panels'}},
  {frameLayers:{...frame,camera:{hidden:false}}},{frameLayers:{...frame,shots:[{camera:{hidden:false}}]}},
  {layers:[{kind:'insert',enabled:true}]}]){
  assert.equal(reviewNote({...c,...change}),'');
 }
});
test('only an untouched English conversation awaiting review can be remounted as a copy',()=>{
 const ctx=make();
 ctx.document.body.append=()=>{};
 vm.runInNewContext(app.match(/^const exported=.*;$/m)[0]+'\n'+script('collection'),ctx);
 const {canRefreshCall}=ctx.window.cvCollection;
 const src={id:'one',media:{audio:true}};
 const storyEdit={chapter:'sequence',kind:'withdrawn-plan'};
 const clip={id:'original',sourceId:src.id,autoGenerated:true,revision:1,review:'pending',storyEdit,
  captions:[{language:'en'}],export:{revision:1,needsReview:true},shared:{x:0,w:1}};
 for(const kind of ['withdrawn-plan','unit-price','call-challenge','dialogue-story'])
  assert.equal(canRefreshCall({...clip,storyEdit:{...storyEdit,kind,visual:'call'}},src),true);
 const repeated={...clip,storyEdit:{...storyEdit,kind:'unit-price',visual:'call'},
  export:{revision:1,needsReview:false},canTightenCall:true};
 assert.equal(canRefreshCall(repeated,src),true);
 for(const change of [{canTightenCall:false},{canTightenCall:1},{storyEdit},{favorite:true},
  {review:'approved'},{manualCrop:true},{revision:2},{exportMissing:true},{published:true}])
  assert.equal(canRefreshCall({...repeated,...change},src),false);
 for(const change of [{revision:2},{review:'approved'},{autoGenerated:false},{exportMissing:true},
  {export:{revision:1,needsReview:false}},{export:{revision:2,needsReview:true}},
  {storyEdit:{...storyEdit,kind:'chat-advice'}},{storyEdit:{...storyEdit,chapter:'other'}},
  {manual:true},{locks:{captions:true}},{checkedSpeech:[{}]},{keepOriginalEdit:true},{directDraft:true},
  {segments:[{manual:true}]},{titleManualPosition:true},{captions:[{language:'en',protected:true}]},
  {protected:true},{favorite:true},{publishedAt:'today'},{shared:true},{sharedAt:'today'},{downloadedAt:'today'},
  {duplicateOf:'earlier'},{recutOf:'earlier'},{sourceComedy:true},{analysisPending:true},
  {captions:[{language:'nl'}]},{captions:[{language:'en',timing:'manual'}]}])
  assert.equal(canRefreshCall({...clip,...change},src),false,JSON.stringify(change));
 for(const source of [undefined,{...src,missing:true},{...src,media:{audio:false}},{...src,trashedAt:'today'}])
  assert.equal(canRefreshCall(clip,source),false);
 for(const job of [{status:'running',panelParent:clip.id},{status:'queued',clipIds:[clip.id]},{status:'paused',panelParent:clip.id}]){
  ctx.state.jobs.push(job);
  assert.equal(canRefreshCall(clip,src),false);
  ctx.state.jobs.pop();
 }
 for(const copy of [{recutOf:clip.id},{duplicateOf:clip.id},{parentClipId:clip.id}]){
  ctx.state.clips.push(copy);
  assert.equal(canRefreshCall(clip,src),false);
  ctx.state.clips.pop();
 }
 ctx.window.cvVersionEditor={hasLocalChanges:()=>true};
 assert.equal(canRefreshCall(clip,src),false);
});
test('review seeks keep the preview open, while its close action still works',()=>{
 let clicked,closed=0;
 const dialog={contains:()=>true,close:()=>closed++};
 const ctx={window:{addEventListener(){}},$:()=>dialog,document:{body:{append(){}},addEventListener:(type,fn)=>{if(type==='click')clicked=fn;}}};
 vm.runInNewContext(script('collection'),ctx);
 const click=dataset=>clicked({target:{closest:()=>({dataset,hasAttribute:()=>false})}});
 click({reviewSeek:'0'});
 click({reviewSeek:'3.3'});
 assert.equal(closed,0);
 click({libraryClose:''});
 assert.equal(closed,1);
});
