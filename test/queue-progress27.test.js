'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {attempt}=require('../lib/analysis-clock');
const {annotate}=require('../lib/queue-state');
const ui=require('../public/queue');
const epoch=Date.parse('2026-03-04T10:00:00Z');
const iso=n=>new Date(n).toISOString();
const context={time:n=>Math.floor(n)+'s',when:iso,esc:String,clips:new Map(),sources:new Map(),
 exported:()=>false};
function example(options={}){
 let time=epoch;
 const job={id:'a',sourceId:'src',type:'analyze',status:'running',created:iso(time),events:[],clipIds:[],...options};
 const timer=attempt(job,()=>time);
 job.started??=iso(time);
 const enter=(offset,total=765)=>{
  timer.enter(offset,total,150,240);
  job.totalAnalysisSeconds=total;
  job.stage='Beeld en audio';
  job.updated=iso(time);
  job.events.push({time:job.updated,stage:job.stage,detail:'Video'});
 };
 function block(offset,ms,changes={}){
  const total=changes.total??765;
  enter(offset,total);
  time+=ms;
  const point=job.checkpoint??={blocks:0,workMs:0,transcriptEnd:0,transcriptCount:0};
  point.workMs+=ms;
  point.blocks++;
  point.offset=job.analysisSeconds=offset+240>=total?total:offset+150;
  job.analysisPercent=Math.round(100*point.offset/total);
  timer.saved({offset,total,workMs:ms,span:240,stride:150,visualReuse:89,speechReuse:74,deferredRender:true,...changes});
 }
 return {job,enter,block,now:()=>time,advance:ms=>{time+=ms},
  card:(overrides={},ctx={})=>ui.card({...job,...overrides},{...context,...ctx},time)};
}
test('full archive jobs name their broadcast slice, regular files keep their name',()=>{
 const f=example();f.enter(0);
 const s={name:'creator-12345-550.mp4',creator:'Creator',radar:{mode:'full',scan:{start:700,end:1000}}};
 const context={sources:new Map([['src',s]])};
 const card=f.card({archiveVersion:'v'},context);
 assert.match(card,/Deelanalyse met extra beeld/);
 assert.match(card,/Creator · 700s – 1000s/);
 assert.doesNotMatch(card,/creator-12345-550/);
 assert.match(f.card({},context),/creator-12345-550/);
});
function warm(){
 const f=example();
 f.block(0,200000);
 f.block(150,90000);
 f.block(300,100000);
 return f;
}
test('estimate needs two comparable interior reads and charges only unseen footage including a partial tail',()=>{
 const f=example();
 f.block(0,200000);
 assert.equal(f.job.analysisEtaSeconds,undefined);
 f.block(150,90000);
 assert.equal(f.job.analysisEtaSeconds,undefined);
 f.block(300,100000);
 assert.equal(f.job.analysisEtaSeconds,143);
 assert.equal(f.job.checkpoint.offset,450);
 assert.equal(f.job.analysisTotalSeconds,533);
 f.block(450,105000);
 assert.equal(f.job.analysisEtaSeconds,50);
 f.block(600,150000);
 assert.equal(f.job.analysisEtaSeconds,0);
 assert.equal(f.job.analysisClock.workMs,645000);
 assert.equal(f.job.analysisTotalSeconds,645);
 assert.equal(f.job.checkpoint.offset,765);
 assert.equal(f.job.analysisClock.block,5);
 assert.equal(f.job.analysisClock.blocks,5);
});
test('cold, inconsistent, unusually fast, render-inclusive and differently cached reads yield no ETA',()=>{
 for(const [ms,change] of [[100000,{visualReuse:0}],[100000,{visualReuse:239}],[100000,{speechReuse:0}],
  [100000,{deferredRender:false}],[200000,{}],[30,{}],[100000,{speechReuse:NaN}]]){
  const f=example();f.block(0,100000);f.block(150,90000);f.block(300,ms,change);f.enter(450);
  assert.equal(f.job.analysisEtaSeconds,undefined);
  assert.doesNotMatch(f.card(),/schatting/);
 }
});
test('a short wait is excluded, stale samples and repeated work lose their estimate',()=>{
 for(const [wait,offset] of [[45000,450],[300000,450],[0,300],[-1,450]]){
  const f=warm();f.advance(wait);f.enter(offset);
  assert.equal(f.job.analysisClock.workMs,390000);
  assert.equal(f.job.analysisEtaSeconds,wait===45000?143:undefined);
 }
});
test('stage and running clocks advance without a poll write or transferring source read time to a checkpoint',()=>{
 const f=warm();f.advance(60000);f.enter(450);f.advance(20000);
 const position={seconds:599,total:765,at:f.now()};
 const html=f.card({readPosition:position});
 assert.match(html,/Blok 4 van 5/);
 assert.match(html,/Beeld tot 599s van 765s/);
 assert.match(html,/Opgeslagen tot 450s van 765s/);
 assert.match(html,/59% van de analyse opgeslagen/);
 assert.match(html,/20s in deze stap/);
 assert.match(html,/410s gewerkt/);
 assert.match(html,/130s voor analyse, zonder wachten en montage/);
 assert.equal(f.job.analysisEtaSeconds,143);
 for(const opts of [{pauseRequested:true},{waitingForWorker:true},{status:'cancelled'},{status:'failed'}]){
  assert.doesNotMatch(f.card(opts),/schatting/);
 }
 assert.doesNotMatch(f.card({},{stale:true}),/schatting/);
 assert.doesNotMatch(f.card({},{cancelling:new Set(['a'])}),/schatting/);
 f.advance(125000);
 assert.doesNotMatch(f.card(),/schatting/);
 f.advance(155000);
 assert.match(f.card(),/300s geen nieuwe voortgang/);
 assert.doesNotMatch(f.card({readPosition:{...position,at:f.now()}}),/geen nieuwe voortgang/);
});
test('waiting, paused, resumed and storage holds use distinct clocks and never claim a stall',()=>{
 const f=warm(),queuedAt=iso(f.now());
 function queued(paused,changedAt){
  const job=structuredClone(f.job),task={id:job.id,queuedAt};
  annotate([job],[task],new Map([['a',{paused,changedAt}]]),paused?[]:[task],()=>true);
  return f.card(job);
 }
 f.advance(60000);
 const pause=iso(f.now());f.advance(300000);
 const paused=queued(true,pause);
 assert.match(paused,/300s gepauzeerd/);
 assert.match(paused,/390s gewerkt/);
 assert.match(paused,/Blok 4 van 5/);
 assert.match(paused,/Opgeslagen tot 450s/);
 assert.match(paused,/data-order="resume"/);
 assert.doesNotMatch(paused,/in de wacht|geen nieuwe voortgang|schatting/);
 const resume=iso(f.now());f.advance(12000);
 const waiting=queued(false,resume);
 assert.match(waiting,/12s in de wacht/);
 assert.match(waiting,/Pauzeren/);
 assert.match(waiting,/Plek 1/);
 assert.doesNotMatch(waiting,/gepauzeerd|geen nieuwe voortgang|schatting/i);
 const storage=f.card({stage:'Opslagpauze',events:[{stage:'Opslagpauze',time:pause}]});
 assert.match(storage,/Wacht op opslagruimte/);
 assert.match(storage,/312s gepauzeerd/);
 assert.match(storage,/Blok 4 van 5/);
 assert.doesNotMatch(storage,/data-order|geen nieuwe voortgang|schatting/);
});
test('restart keeps the resume point, resets active work, and cannot reuse other attempts for rendering',()=>{
 const f=example({started:iso(epoch-7200000),analysisEtaSeconds:300,renderStarted:epoch-6000000,renderEtaSeconds:180,
  checkpoint:{offset:600,blocks:4,workMs:432000,transcriptEnd:675,transcriptCount:24}});
 assert.equal(f.job.renderStarted,undefined);
 assert.equal(f.job.renderEtaSeconds,undefined);
 assert.equal(f.job.analysisEtaSeconds,undefined);
 f.enter(600);f.advance(40000);
 assert.match(f.card(),/40s gewerkt/);
 assert.doesNotMatch(f.card(),/data-order=/);
 assert.match(f.card(),/data-cancel=/);
 assert.match(f.card({status:'cancelled',updated:iso(f.now())}),/40s voor deze poging/);
 assert.match(f.card({status:'cancelled',updated:iso(f.now())}),/Hervatten vanaf 600s/);
 assert.doesNotMatch(f.card({stage:'Video-editor',clipIds:['c'],highlights:3,
  renderStarted:f.now()-10000,renderEtaSeconds:99}),/schatting/);
});
test('a missing or conflicting source, busy source and malformed checkpoint do not promise resume',()=>{
 const f=warm();
 for(const problem of ['changed','missing','busy','checkpoint']){
  const job={...structuredClone(f.job),analysisSource:'src:digest',status:'failed'};
  const jobs=[job];
  if(problem==='busy')jobs.push({...job,id:'other',status:'running'});
  if(problem==='checkpoint')job.checkpoint.offset=451;
  annotate(jobs,[],new Map(),[],()=>true);
  const source={id:'src',sha256:problem==='changed'?'other':'digest',missing:problem==='missing'};
  const html=f.card(job,{sources:new Map([['src',source]])});
  assert.doesNotMatch(html,/data-retry|Hervatten vanaf/);
  assert.match(html,/Bron bekijken|Bron koppelen|Er loopt al een taak/);
 }
});
test('partial source progress cannot round up to a completed pass',()=>{
 const f=example();f.enter(90000,90100);
 assert.doesNotMatch(f.card({analysisPercent:100,checkpoint:{offset:90000}}),/100%|value="100"/);
});
test('rendering uses its own clock and drops estimates once their interval has elapsed',()=>{
 const f=warm();f.enter(600);
 const render={stage:'Video-editor',clipIds:['first'],highlights:3,
  renderStarted:f.now()-100000,renderEtaSeconds:180};
 assert.match(f.card(render),/170s voor renderen/);
 assert.doesNotMatch(f.card(render),/voor analyse|Pauze na dit blok/);
 f.advance(170000);
 assert.equal(ui.progress({...f.job,...render},f.now()).eta,null);
 assert.doesNotMatch(f.card(render),/schatting/);
});
test('a pause requested while the worker is still busy starts at actual release',()=>{
 const f=warm(),task={id:'a',queuedAt:iso(f.now())};
 const order=new Map([['a',{paused:true,changedAt:iso(f.now()-45000)}]]);
 annotate([f.job],[task],order,[],()=>true);
 f.advance(10000);
 assert.equal(f.job.pausedAt,task.queuedAt);
 assert.match(f.card(),/10s gepauzeerd/);
 assert.doesNotMatch(f.card(),/55s gepauzeerd/);
});
