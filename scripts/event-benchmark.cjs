'use strict';
// Research only. No studio startup, media, user identifiers or model calls.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {createHash}=require('node:crypto');

const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const key=s=>typeof s==='string'&&s.trim().length>0;
const ordered=xs=>xs.every((x,i)=>Number.isFinite(x)&&(!i||xs[i-1]<=x));
function interval(range,duration){
 assert.ok(Array.isArray(range)&&range.length===2&&ordered([0,...range,duration])&&range[0]<range[1],'invalid interval');
}
function unique(ids,label){
 assert.ok(ids.every(key)&&new Set(ids).size===ids.length,'missing or duplicate '+label);
}
function catalog(windows){
 assert.ok(Array.isArray(windows)&&windows.length,'empty catalog');
 unique(windows.map(w=>w.id),'window');
 unique(windows.flatMap(w=>w.events.map(e=>e.id)),'event');
 unique(windows.map(w=>w.fingerprint),'passage fingerprint');
 const recordings=new Map(),origins=new Map();
 for(const w of windows){
  assert.ok(key(w.creator)&&key(w.recording)&&key(w.source)&&Number.isFinite(w.offset)&&w.offset>=0);
  assert.ok(Number.isFinite(w.seconds)&&w.seconds>0&&Array.isArray(w.controls));
  assert.ok(!origins.has(w.source)||origins.get(w.source)===w.recording,'inconsistent recording');
  origins.set(w.source,w.recording);
  const seen=recordings.get(w.recording)||[];
  for(const a of seen){
   assert.equal(a.creator,w.creator,'recording has multiple creator identities');
   assert.ok(a.offset+a.seconds<=w.offset||w.offset+w.seconds<=a.offset,'overlapping windows');
  }
  seen.push(w);recordings.set(w.recording,seen);
  for(const e of w.events){
   assert.ok(['major','secondary'].includes(e.priority));
   interval(e.range,w.seconds);
   assert.ok(ordered([e.range[0],e.cue,e.action,e.payoff,e.lastResponse,e.range[1]]),'bad anchor sequence');
   for(const [i,band] of [e.startBand,e.stopBand].entries()){
    assert.ok(Array.isArray(band)&&band.length===2&&ordered([0,band[0],e.range[i],band[1],w.seconds]),'invalid edit band');
   }
  }
  let end=0;
  for(const c of w.controls){
   interval(c,w.seconds);
   assert.ok(c[0]>=end,'overlapping controls');end=c[1];
   assert.ok(!w.events.some(e=>e.range[0]<c[1]&&c[0]<e.range[1]),'control contains event');
  }
 }
 return windows;
}
// The exposure list includes alternate edits, discarded examples and technical reserves.
// Upstream supplies canonical creator and recording IDs, never display labels alone.
function independent(design,holdout,exposed=[]){
 assert.ok(holdout.length,'no independent windows');
 catalog(design);catalog(holdout);
 const seen=[...design,...exposed];
 const identity=(field,value)=>field==='creator'&&key(value)?value.normalize('NFKC').toLowerCase().replace(/^@/,'').replace(/[\s._-]+/g,''):value;
 for(const field of ['creator','recording','source','fingerprint','id']){
  const used=new Set(seen.map(w=>identity(field,w[field])).filter(key));
  for(const w of holdout)assert.ok(!used.has(identity(field,w[field])),'exposed '+field);
 }
 for(const w of holdout)assert.ok(key(identity('creator',w.creator)),'missing creator');
 const prior=new Set(seen.flatMap(w=>(w.events||[]).map(e=>e.id)));
 for(const w of holdout){
  assert.ok(w.unseen===true&&w.original===true&&w.screened===true,'unverified holdout');
  for(const e of w.events)assert.ok(!prior.has(e.id),'exposed event');
 }
 assert.ok(holdout.some(w=>w.events.length),'positive event required');
 assert.ok(holdout.some(negative),'full negative control required');
}
function negative(w){
 return !w.events.length&&w.controls.length>0&&w.controls.at(-1)[1]===w.seconds&&
  w.controls.every((c,i)=>c[0]===(i?w.controls[i-1][1]:0));
}
// Never give a discontinuous recap credit for an intact event across a cut.
function spans(pick,duration){
 assert.ok(pick&&typeof pick==='object');
 const parts=pick.segments??[[pick.start,pick.end]];
 assert.ok(Array.isArray(parts)&&parts.length);
 const ranges=[];
 for(const pair of parts){
  interval(pair,duration);
  if(ranges.at(-1)?.[1]===pair[0])ranges.at(-1)[1]=pair[1];
  else ranges.push([...pair]);
 }
 return ranges;
}
const covers=([a,b],e)=>a<=e.cue&&b>=e.lastResponse;
const aligned=([a,b],e)=>covers([a,b],e)&&a>=e.startBand[0]&&a<=e.startBand[1]&&b>=e.stopBand[0]&&b<=e.stopBand[1];
function evaluate(windows,runs){
 catalog(windows);
 unique(runs.map(r=>r.id),'run');
 const byId=new Map(runs.map(r=>[r.id,r]));
 assert.equal(runs.length,windows.length,'missing run');
 const totals={expectedEvents:windows.reduce((n,w)=>n+w.events.length,0),expectedControls:windows.reduce((n,w)=>n+w.controls.length,0)};
 const events=[],errors=[],controls=[],negativeWindows=[];
 let missingTraces=0,proposals=0,repeatedOnly=0,top=0,raw=0;
 for(const w of windows){
  const r=byId.get(w.id);
  assert.ok(r&&r.fingerprint===w.fingerprint,'unmatched input');
  if(r.status!=='done'){errors.push(w.id);continue}
  assert.ok(Array.isArray(r.picks));
  raw+=r.picks.length;
  const picks=r.picks.slice(0,3).map(p=>spans(p,w.seconds));
  top+=picks.length;
  if(r.proposals!=null)assert.ok(r.proposals.every(p=>!('segments' in p)),'trace must use source intervals');
  const candidates=r.proposals?.flatMap(p=>spans(p,w.seconds));
  if(!candidates)missingTraces++;
  else proposals+=r.proposals.length;
  const matched=new Set();
  for(const parts of picks){
   const hits=w.events.filter(e=>parts.some(p=>covers(p,e)));
   if(hits.length&&hits.every(e=>matched.has(e.id)))repeatedOnly++;
   for(const e of hits)matched.add(e.id);
  }
  for(const range of w.controls){
   const centred=picks.some(parts=>parts.some(([a,b])=>
    (a+b)/2>=range[0]&&(a+b)/2<range[1]));
   controls.push({window:w.id,range,centred});
  }
  if(negative(w))negativeWindows.push({window:w.id,selected:picks.length>0});
  for(const e of w.events){
   const full=candidates?.filter(p=>covers(p,e));
   // Pick the tightest enclosing proposal for diagnosis, never as a recommendation.
   const closest=full?.reduce((a,p)=>!a||p[1]-p[0]<a[1]-a[0]?p:a,null);
   const tightest=closest?{
    start:closest[0],end:closest[1],
    earlyBy:Math.max(0,e.startBand[0]-closest[0]),lateBy:Math.max(0,closest[1]-e.stopBand[1]),
    reasons:[...new Set(r.proposals.filter(p=>p.start===closest[0]&&p.end===closest[1]&&key(p.reason)).map(p=>p.reason))]
   }:null;
   const oneSide=candidates?.filter(([a,b])=>a<=e.action&&b>=e.payoff);
   events.push({id:e.id,creator:w.creator,priority:e.priority,tightest,
    proposed:full?full.length>0:null,alignedProposal:full?full.some(p=>aligned(p,e)):null,
    loss:!candidates?'trace missing':full.length?null:!oneSide.length?'middle missing':
     oneSide.some(([a])=>a<=e.cue)?oneSide.some(([,b])=>b>=e.lastResponse)?'split':'ending missing':
     oneSide.some(([,b])=>b>=e.lastResponse)?'setup missing':'both ends missing',
    selected:matched.has(e.id),alignedPick:picks.some(ps=>ps.length===1&&aligned(ps[0],e))});
  }
 }
 return {windows:windows.length,...totals,errors,missingTraces,proposals,raw,top,repeatedOnly,negativeWindows,controls,events};
}
module.exports={hash,catalog,independent,evaluate};
if(require.main===module){
 const [manifest,lock,run]=process.argv.slice(2);
 const bytes=fs.readFileSync(manifest);
 assert.equal(hash(bytes),lock,'the frozen manifest changed');
 const input=JSON.parse(bytes);
 assert.ok(['design','holdout'].includes(input.mode),'unknown evaluation mode');
 if(input.mode==='holdout'){
  assert.ok(Array.isArray(input.exposed),'declare prior exposure including reserve and paired material');
  independent(input.design,input.windows,input.exposed);
 }
 const result=evaluate(input.windows,JSON.parse(fs.readFileSync(run,'utf8')));
 console.log(JSON.stringify(result,null,2));
 if(result.errors.length)process.exitCode=2;
}
