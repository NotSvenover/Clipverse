'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {candidates,present,shelf}=require('../lib/live-review');
const camera={x:.01,y:.4,w:.25,h:.4,cx:.15,cy:.6};
const inset={x:.32,y:0,w:.34,h:1};
function pick(t=0,score=80){
 return {start:10+t,end:32+t,peak:22+t,score,
  screenReaction:{anchor:10.15+t,response:22+t,camera,inset:null,screen:'portrait'}};
}
const scan=(picks,options)=>candidates({lines:[],duration:80,from:0,picks,...options});

test('a screen response keeps the original build-up and payoff even without dialogue',()=>{
 const p=pick();
 const [hint]=scan([p],{from:22});
 assert.deepEqual(hint,{start:10,end:32,peak:22,rank:80,screenReaction:p.screenReaction,
  reason:'Mogelijke reactie op het schermbeeld',quote:'',quoteStatus:'check'});
 const lines=[{start:19,end:21,text:'My brother gave me his bicycle.'},{start:22,end:24,text:'No way, it still works!'}];
 assert.deepEqual(scan([p],{lines,hits:[{time:22,score:1}]}),[hint]);
});

test('incomplete measurements, stale peaks, flagged picks and commercial intervals cannot create a card',()=>{
 const p=pick();
 const bad=[{score:49},{score:Infinity},{private:true},{blocked:true},{sensitive:true},{privacyReview:{}},
  {unresolved:true},{start:-1},{end:81},{end:22},{peak:NaN},{screenReaction:true}];
 for(const change of [{anchor:9},{anchor:22},{response:25},{camera:null},{camera:{...camera,x:-1}},
   {camera:{...camera,y:NaN}},{inset:{...inset,w:1}},{sensitive:true}]){
  bad.push({screenReaction:{...p.screenReaction,...change}});
 }
 for(const change of bad)assert.deepEqual(scan([{...p,...change}]),[],JSON.stringify(change));
 for(const options of [{from:22.1},{breaks:[{confirmed:true,start:30,end:33}]},
  {transcript:[{start:8,end:11,text:'Commercial break'}]},{transcript:[{start:30,end:36,blocked:true}]}]){
  assert.deepEqual(scan([p],options),[]);
 }
 assert.equal(scan([p],{breaks:[{confirmed:true,start:32,end:33}]}).length,1);
});

test('raw cue privacy applies across the cut and detector strings never become card data',()=>{
 const p=pick();
 p.screenReaction={...p.screenReaction,inset,screen:'inset',camera:{...camera,note:'secret'},explanation:'secret'};
 const [hint]=scan([p]);
 assert.deepEqual(hint.screenReaction,{...pick().screenReaction,inset,screen:'inset'});
 const transcript=[{start:8,end:10,text:'The delivery code is'},{start:10,end:11,text:'one two three four'}];
 for(const warning of [scan([p],{transcript})[0],present(hint,{transcript})]){
  assert.equal(warning.sensitive,true);
  assert.equal(warning.privacyReview.kind,'code');
  assert.equal(warning.screenReaction,undefined);
  assert.equal(warning.quote,'');
  assert.doesNotMatch(JSON.stringify(warning),/one two|secret/);
 }
});

function fixture(){
 const records=new Map(),drafts=[];
 const save=(kind,row)=>records.set(row.id,{kind,row});
 const all=kind=>[...records.values()].filter(r=>r.kind===kind).map(r=>r.row);
 const get=(id,kind)=>all(kind).find(r=>r.id===id);
 const db={exec(){},prepare:()=>({run:(kind,id)=>records.delete(id)})};
 const createDraft=(...args)=>{drafts.push(args);return {id:'draft'}};
 const store=shelf({db,save,get,all,createDraft});
 function collect(id,start,picks,captureId='stream'){
  const source={id,creator:'Example',file:__filename,media:{duration:80},liveWindow:{start,captureId}};
  store.collect(source,scan(picks));
 }
 return {store,drafts,collect,all,get,save};
}

test('deduplication uses capture time and keeps different changes inside overlapping cuts',()=>{
 const {store,collect,all,save}=fixture();
 collect('first',100,[pick(),pick(.6,85),pick(4)]);
 const [a,b]=all('live-review');
 assert.deepEqual(all('live-review').map(r=>r.position),[122.6,126]);
 store.choose(a.id,'dismiss');
 collect('next',106,[pick(-6),pick(-2)]);
 assert.deepEqual(all('live-review'),[b]);
 save('clip',{id:'rendered',captureId:'stream',liveStart:150,liveEnd:172,export:{}});
 collect('third',140,[pick()]);
 assert.deepEqual(all('live-review'),[b]);
 collect('unrelated',106,[pick(-6)],'different stream');
 assert.equal(all('live-review').length,2);
});

test('only an unchanged, non-sensitive manual keep passes measured placement to the draft',()=>{
 for(const mode of ['original','privacy','suggestion']){
  const {store,collect,all,get,drafts}=fixture();
  collect('first',100,[pick()]);
  const [item]=all('live-review');
  if(mode==='privacy')get('first','source').sensitive=true;
  const suggestion=mode==='suggestion'?{start:10,end:40,peak:22}:undefined;
  assert.equal(store.choose(item.id,'keep',suggestion).draftId,'draft');
  assert.deepEqual(drafts[0][7],mode==='original'?pick().screenReaction:undefined);
  assert.equal(!!drafts[0][6],mode==='privacy');
 }
});

test('screen cards keep the whole measured interval within the recording',()=>{
 const {store,all,drafts}=fixture();
 const source={id:'long',creator:'Example',file:__filename,media:{duration:210},liveWindow:{start:0,captureId:'stream'}};
 const p={...pick(),end:205};
 store.collect(source,scan([p],{duration:210}));
 assert.equal(store.choose(all('live-review')[0].id,'keep').draftId,'draft');
 assert.deepEqual(drafts[0].slice(1,3),[10,205]);
 assert.deepEqual(scan([p],{duration:204}),[]);
});
