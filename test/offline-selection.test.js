'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const offline=require('../lib/offline-selection');
const {shortlist}=require('../lib/reference-timing');
const {tracker}=require('../lib/selection-trace');
const {duplicate}=require('../lib/highlights');
const picks=n=>Array.from({length:n},(_,i)=>({start:i*8,end:i*8+7,peak:i*8+4,score:i?65:99}));
test('no cap per source, no relative score cliff and no ten-second penalty for distinct scenes',()=>{
 const list=picks(235);
 list.push({...list[3],score:80},{...list[4],score:57},{start:3000,end:3020,peak:3012,score:57});
 const best=shortlist(list,duplicate,{offline:true});
 assert.equal(best.length,235);
 assert.deepEqual(best.slice(0,2).map(p=>p.score),[99,80]);
 assert.equal(shortlist(list,duplicate,{offline:true,minimum:73}).length,2);
 assert.equal(shortlist(list,duplicate).length,1);
 assert.equal(shortlist([{score:57}],duplicate,{offline:true,minimum:0}).length,0);
});
test('window checkpoints are replaced on retry, only load for the same source, and release picks after completion',()=>{
 const db=new Map(),save=(kind,row)=>db.set(row.id,structuredClone(row)),get=id=>structuredClone(db.get(id));
 const job={id:'a'},source={id:'b'},trace=tracker(job);
 const items=picks(72).map(p=>trace.propose(p));
 const cues=[{start:0,end:2,text:'The first answer.'}];
 offline.stage(save,job,source,0,cues,items.slice(0,21),[{inset:{w:.5}}]);
 offline.stage(save,job,source,0,cues,items.slice(0,22),[]);
 offline.stage(save,job,source,150,[],items.slice(22,42),[{}, {inset:{w:.2}}]);
 offline.stage(save,job,source,300,[],items.slice(42),[]);
 offline.stage(save,job,{id:'wrong'},450,[],items,[]);
 const {pending,rows,picks:all,insets}=offline.collect(get,job,source,450,150);
 assert.deepEqual(rows,cues);
 assert.equal(all.length,72);
 assert.deepEqual([...insets],[151]);
 assert.equal(offline.ranked([...all,all[0]],trace,p=>p.peak===12).length,71);
 assert.equal(offline.collect(get,job,source,150,150).picks.length,42);
 offline.clear(get,save,job,source,pending);
 const final=offline.collect(get,job,source,450,150);
 assert.deepEqual(final.rows,cues);
 assert.equal(final.picks.length,0);
 assert.equal(get('a-transcript-450').pendingPicks.length,72);
});
function wager(){
 const words=['If you win the marble race, I pay the bill.',
  ...Array.from({length:145},(_,i)=>'The marble reaches checkpoint '+(i+1)+'.'),
  'You won the marble race!','No way!','Because the final marble','rolled right past the finish line.','Next round.','Oh my God!'];
 return words.map((text,i)=>({text,start:50+i*1.5,end:50+i*1.5+1.4,language:'en',quality:.9}));
}
const join=(rows,opts={})=>offline.joinStories(rows,{duration:600,margin:45,stride:150,threshold:25,insets:new Set(),
 blocked:()=>false,trace:tracker({}),...opts});
test('recover a 225 s event straddling a window without redownloading or shortening its final reaction',()=>{
 const rows=wager();
 const original=structuredClone(rows);
 const result=join(rows.concat(rows.slice(70,80)).reverse());
 assert.equal(result.length,1);
 const [p]=result;
 assert.ok(p.start<50&&p.end===275&&p.end-p.start>220);
 assert.match(p.captions.at(-1).text,/finish line/);
 assert.equal(p.captions.length,150);
 assert.deepEqual(rows,original);
 assert.equal(join(rows,{anchor:{start:0,end:p.peak}}).length,0);
 assert.equal(join(rows,{anchor:{start:p.peak,end:p.peak+1}}).length,1);
 assert.equal(join(rows,{used:result}).length,0);
});
test('cross-window recovery cannot bypass quality, topic, interruption, privacy or inset checks',()=>{
 const rows=wager();
 for(const opts of [{threshold:100},{insets:new Set([90])},{blocked:()=>true},{stride:300}])
  assert.deepEqual(join(rows,opts),[]);
 for(const patch of [{manual:true},{privacyReview:true},{blocked:true},{text:'Next round.'},
   {text:'Please subscribe.'},{repetitionDetected:true},{loopAdjusted:true}]){
  const copy=structuredClone(rows);
  Object.assign(copy[80],patch);
  assert.deepEqual(join(copy),[],JSON.stringify(patch));
 }
 assert.deepEqual(join(rows.slice(0,146)),[]);
 assert.deepEqual(join([]),[]);
});
