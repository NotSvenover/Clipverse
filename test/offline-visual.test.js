'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {enabled,scan,supported}=require('../lib/offline-visual');
const {visualFeatures}=require('../lib/media');
const offline=require('../lib/offline-selection');
const {qualify}=require('../lib/viewer-check');
const {shortlist}=require('../lib/reference-timing');
const {duplicate}=require('../lib/highlights');
const {tracker}=require('../lib/selection-trace');
const line=(start,end,text)=>({start,end,text});
const quiz=()=>[line(1,3,'Name a US state.'),line(4,6,"I'm going with North Dakota.")];
const area=64*36;
function signal(variant='stable'){
 const frames=Buffer.alloc(20*area),levels=Array(20).fill(.001);
 levels[1]=levels[4]=levels[5]=.025;
 for(let i=0;i<frames.length;i++){
  const second=Math.floor(i/area),x=i%64;
  const a=x<32?40:140;
  const before=second<8||variant==='flash'&&second>=9||variant==='return'&&second>=10;
  const after=({blank:0,flat:110,exposure:a+60,contrast:a*1.6,static:a})[variant]??200-a;
  frames[i]=before?a:after;
 }
 return {frames,motion:visualFeatures(frames),levels};
}

test('silent result enters the actual offline ranking, keeps the full image and survives a VOD checkpoint',()=>{
 const data=signal(),rows=quiz(),job={id:'j'},source={id:'s'},offset=300;
 const found=scan(rows,20,{...data,offset});
 assert.equal(found.length,1);
 const p=found[0];
 assert.deepEqual([p.start,p.peak,p.end],[.85,8,11]);
 assert.equal(p.replyEvidence,undefined);
 assert.ok(p.checkBeforeUse&&p.narrative.preserveScreen);
 assert.deepEqual(p.narrative.beats.at(-1),{role:'visual-change',start:308,end:311});
 assert.deepEqual(p.captions,quiz());
 const proposed=tracker(job,offset).propose(p);
 const shift=r=>({...r,start:r.start+offset,end:r.end+offset});
 const incoming=qualify({...shift(proposed),peak:p.peak+offset,captions:rows.map(shift)});
 const blocks=new Map();
 offline.stage((_,block)=>blocks.set(block.id,JSON.parse(JSON.stringify(block))),job,source,offset,rows.map(shift),[incoming],[]);
 const {picks}=offline.collect(id=>blocks.get(id),job,source,offset,150);
 const ranked=offline.ranked([...picks,...picks],tracker(job),()=>false,{storyMix:true});
 assert.equal(shortlist(ranked,duplicate,{offline:true}).length,1);
 assert.equal(ranked[0].peak,308);
 assert.equal(shortlist(ranked,duplicate,{offline:true,minimum:80}).length,0);
 assert.equal(offline.ranked(picks,tracker(job),()=>true).length,0);
});

test('Dutch question, choice and delayed reaction include the complete explanation and stop before the new round',()=>{
 const rows=[line(1,3,'Welke deur kies je?'),line(4,6,'Ik kies de linker.'),line(10,11,'Hoe dan?'),
  line(11.5,13,'Ik dacht dat het rechts was.'),line(13.3,15,'Volgende ronde.')];
 const data=signal();
 data.levels[10]=data.levels[12]=.03;
 const [p]=scan(rows,20,data);
 assert.equal(p.replyEvidence,'Hoe dan?');
 assert.equal(p.end,13.3);
 assert.deepEqual(p.narrative.beats.map(b=>b.role),['setup','choice','visual-change','response','closing']);
 assert.deepEqual(p.captions,rows.slice(0,4));
 rows[3].text='Ik dacht dat het rechts was maar';
 assert.deepEqual(scan(rows,20,data),[]);
});

test('a visual request needs a genuine response in the absence of a choice',()=>{
 const rows=[line(4,6,'Show me the other side.')],data=signal();
 assert.deepEqual(scan(rows,20,data),[]);
 rows.push(line(10,12,'What did you just do?'));
 assert.deepEqual(scan(rows,20,data),[]);
 data.levels[11]=.03;
 assert.equal(scan(rows,20,data)[0].end,12.55);
 rows[1].text='We are going on a trip.';
 assert.deepEqual(scan(rows,20,data),[]);
});

test('a flash cannot re-enter through an existing visual gap with a spoken reaction',()=>{
 const rows=[line(1,3,'Watch this.'),line(11,13,'How did you do that?')];
 for(const variant of ['stable','flash','return','exposure','contrast','blank']){
  const data={...signal(variant),offset:300};
  const [p]=require('../lib/narrative').scan(rows,20,{...data,episodes:true});
  assert.ok(p,variant);
  assert.equal(supported(p,data),variant==='stable',variant);
  assert.equal(supported(p,{...data,frames:null}),false);
  assert.equal(supported({...p,narrative:{...p.narrative,sequence:'impact'}},data),true);
 }
 assert.equal(supported({narrative:{beats:[{role:'turn'}]}},{}),true);
});

test('flashes, blank frames, lighting, missing samples, missing speech and noise cannot stand in for the outcome',()=>{
 for(const variant of ['flash','return','blank','flat','exposure','contrast','static']){
  assert.deepEqual(scan(quiz(),20,signal(variant)),[],variant);
 }
 for(const mutate of [
  x=>delete x.frames,x=>x.frames=x.frames.subarray(0,10*area),x=>x.motion[7]=NaN,x=>x.motion[9]=undefined,
  x=>x.levels[9]=NaN,x=>x.levels[9]=.10,x=>x.levels.fill(0),x=>x.levels.length=9,
  x=>x.frames.fill(65,0,8*area),x=>x.frames.fill(0,8*area)
 ]){
  const data=signal();mutate(data);
  assert.deepEqual(scan(quiz(),20,data),[]);
 }
});

test('reject ads, private text, cut words, unsupported choices and guarded boundaries',()=>{
 const data=signal();
 for(const change of [
  r=>r[1].manual=true,r=>r[1].chapterStart=true,r=>r[0].chapterEnd=true,r=>r[1].sensitive=true,
  r=>r[1].words=[{text:'guess',privacyReview:true}],r=>r[1].loopAdjusted=true,r=>r[1].quality=.1,
  r=>r[1].text='I think my password is on the screen.',r=>r[1].text='I think the code is four six nine two.',
  r=>r[1].text='I think we are sponsored by a company.',r=>r[1].text='I think the answer is',
  r=>r[1].text='Moving on, I think it is New York.',r=>r[1].text='My favorite food is toast.',
  r=>r.splice(0,1),r=>r.push(line(7,8,'Another phrase.')),r=>r.unshift(line(0,1.3,'An opening sentence.')),
  r=>r.push(line(11.25,12.5,'Our sponsor today is a toy company.')),r=>r[1].text='I think.'
 ]){
  const rows=quiz();change(rows);
  assert.deepEqual(scan(rows,20,data),[],String(change));
 }
 assert.deepEqual(scan(quiz(),20,{...data,offset:300,breaks:[{start:307,end:309,confirmed:true}]}),[]);
 assert.equal(scan(quiz(),20,{...data,offset:300,breaks:[{start:301,end:307,confirmed:false,reason:'Mogelijk wachtbeeld'}]}).length,1);
 const trimmed={...data,motion:data.motion.slice(0,11),frames:data.frames.subarray(0,area*11),openEnd:true};
 assert.deepEqual(scan(quiz(),11,trimmed),[]);
});

function head(){
 const frames=Buffer.alloc(20*area,75),levels=Array(20).fill(.001);
 levels[5]=.02;
 const samples=Array.from({length:20},(_,i)=>{
  const x=i<8?26:i===8?29:32;
  for(let y=13;y<23;y++)frames.fill(220,i*area+y*64+x-5,i*area+y*64+x+5);
  return {faces:[{x:x/64,y:.5,w:10/64,h:10/36,score:.95}]};
 });
 return {frames,levels,samples,motion:visualFeatures(frames)};
}
test('a quiet local movement after speech requires both independent pixel changes and sustained face tracks',()=>{
 const rows=[line(4,6,'Heb je echt zijn fiets meegenomen?')];
 const [p]=scan(rows,20,head());
 assert.equal(p.peak,8);
 assert.equal(p.end,11);
 assert.ok(p.turnEvidence.includes('beweging'));
 assert.deepEqual(scan([line(4,6,'It was nice to see you.')],20,head()),[]);
 for(const mutate of [
  x=>delete x.samples,x=>x.samples[9].faces=[],x=>x.samples[9].faces[0].score=.1,
  x=>x.samples[10]=x.samples[7],x=>x.frames.fill(100),x=>x.frames.fill(0,area*8,area*9),
  x=>x.samples.forEach(s=>s.faces[0].y=.1),x=>x.samples[8].faces.push({...x.samples[8].faces[0]})
 ]){
  const data=head();mutate(data);data.motion=visualFeatures(data.frames);
  assert.deepEqual(scan(rows,20,data),[],String(mutate));
 }
});

test('only normal offline automatic edits are eligible regardless of speech language',()=>{
 const options={selection:'auto',asr:true};
 for(const language of ['auto','en','nl'])assert.ok(enabled({},{},{...options,language}));
 for(const source of [{temporary:true},{private:true},{liveWindow:{}},{radar:{}},{sensitive:true},{privacyReview:{}}]){
  assert.ok(!enabled(source,{},options));
 }
 for(const opt of [{fastLive:true},{humorOnly:true},{asr:false},{selection:'1'}])assert.ok(!enabled({},{},{...options,...opt}));
 assert.ok(!enabled({},{privacyReview:true},options));
});
