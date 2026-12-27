'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {match,matchLocal}=require('../lib/remake-match');
const {reviewDraft}=require('../lib/remake');
const archive=require('../lib/archive-match');
const {version}=require('../lib/archive');

function noise(count,seed){
 return Array.from({length:count},()=>4+3*((seed=seed*48271%2147483647)/2147483647));
}
// A pair of overlapping sound windows straddles a hard cut. The first
// case has both centres outside the proposed 40 ms insert, the second
// has one exactly at its start. Duration and source ordering alone prove nothing.
function join(seed,cut,from,start=0,repeated=false){
 const source=noise(18*25,seed),jitter=noise(50,seed+154);
 const levels=source.slice(125,125+cut).concat(source.slice(300,400));
 for(let i=0;i<50;i++)source[25+i]=levels[from+i]+.5*(jitter[i]-5.5);
 if(repeated)source.splice(230,50,...source.slice(25,75));
 return match({duration:levels.length/25,levels},{start,duration:18,levels:source});
}
function review(spans){
 return reviewDraft({spans,marks:[]},{clean:true,contribution:'Reviewed edit and timing',
  decisions:spans.map(()=>({choice:0,confirmed:true,note:'Reviewed this source position'}))},
  {id:'local',name:'test',media:{duration:30,width:1920,height:1080}},[]);
}
test('a sound window outside a tiny cut is recorded as unverified, never selected or silently bridged',()=>{
 const spans=join(1,103,70);
 assert.deepEqual(spans.map(s=>[s.start,s.end,s.choices.length]),[[0,4.12,1],[4.12,4.16,0],[4.16,8.12,1]]);
 const gap=spans[1];
 assert.equal(gap.unverified.reason,'no-local-anchor');
 assert.deepEqual(gap.unverified.anchors,[3.6,4]);
 assert.equal(gap.unverified.candidates[0].start,2.32);
 assert.equal(gap.unverified.candidates[0].evidence[0].count,2);
 assert.throws(()=>review(spans),/deel 2/);
});
test('a locally anchored 40 ms choice is retained in review even in reverse source order',()=>{
 const spans=join(2,100,80);
 assert.deepEqual(spans.map(s=>[s.start,s.end,s.choices[0].start]),[[0,4,5],[4,4.04,1.8],[4.04,8,12.04]]);
 assert.equal(spans[1].choices[0].confidence,'review');
 assert.equal(spans[1].unverified,undefined);
 assert.deepEqual(review(spans).segments.map(s=>s.start),[5,1.8,12.04]);
});
test('the 40 ms boundary is independent of the excerpt origin, even for multiple sound candidates',()=>{
 for(const origin of [0,10]){
  const missing=join(1,103,70,origin,true);
  assert.deepEqual(missing[1].choices,[]);
  assert.equal(missing[1].unverified.candidates.length,2);
  assert.throws(()=>review(missing),/deel 2/);
  const supported=join(2,100,80,origin,true);
  assert.deepEqual(supported[1].choices.map(c=>c.start),[origin+1.8,origin+10]);
  assert.equal(review(supported).segments[1].start,origin+1.8);
 }
});
test('a short repeated phrase is still a choice, not a drift or unsupported join',()=>{
 const lines=['Opening words for local review','A second distinct short utterance','Final line of this scene']
  .map((text,i)=>({text,start:[0,2,2.2][i],end:[2,2.2,4.2][i]}));
 const original=[{...lines[0],start:8,end:10},{...lines[1],start:1,end:1.2},
  {...lines[1],start:11,end:11.2},{...lines[2],start:4,end:6}];
 const spans=match({duration:4.2,lines},{duration:18,lines:original});
 assert.deepEqual(spans.map(s=>s.choices.map(c=>c.start)),[[8],[1,11],[4]]);
 assert.ok(spans[1].choices.every(c=>c.confidence==='review'));
 assert.deepEqual(review(spans).remake.spans.map(s=>s.selected.start),[8,1,4]);
});

// Synthetic timing only. Resample both clocks about the start of the scene.
// The scene starts 5 s into a file whose own excerpt begins at 30 s.
function scene(delta){
 const from=5,duration=20,factor=1+delta/duration;
 const at=t=>from+(t-from)*factor,back=t=>from+(t-from)/factor;
 const levels=noise(30*25,1),frames=noise(30*4*48,12).map(v=>Math.round((v-4)*80));
 const text='Exact phrase for the original reference recording';
 const a={duration,levels:levels.slice(125,625),frames:frames.slice(960,4800),lines:[{start:3,end:6,text}]};
 const b={start:30,duration:30,lines:[{start:at(8),end:at(11),text}],
  levels:levels.map((_,i)=>{
   const t=back((i+.5)/25)*25-.5,j=Math.floor(t);
   return j<0||j>=levels.length-1?0:levels[j]+(levels[j+1]-levels[j])*(t-j);
  }),
  frames:frames.map((_,i)=>frames[48*Math.floor(back((Math.floor(i/48)+.5)/4)*4)+i%48]||0)};
 return {a,b,timing:{expected:35,reference:{start:0,duration}}};
}
test('a smooth clock change within a single apparent match is unsafe for a constant archive offset',async()=>{
 for(const delta of [-.48,-.4,-.32,.32,.4,.48]){
  const {a,b,timing}=scene(delta);
  const spans=await matchLocal(a,b,new AbortController().signal);
  assert.equal(spans.length,1);
  assert.equal(spans[0].choices.length,1);
  const result=archive.classify(spans,timing);
  assert.equal(result.eligible,false,'change '+delta);
  assert.equal(result.offset,null);
  assert.ok(result.soundSpread>.15);
  assert.equal(result.soundDriftMs,Math.round(result.soundSpread*1000));
  assert.equal(result.soundDriftMs,spans[0].choices[0].soundDriftMs);
  assert.equal(spans[0].choices[0].confidence,'review');
 }
});
test('stable and slightly resampled matches retain all three signals and the original source clock',()=>{
 for(const delta of [-.08,0,.08]){
  const {a,b,timing}=scene(delta);
  const result=archive.classify(match(a,b),timing);
  assert.equal(result.eligible,true);
  assert.equal(result.soundDriftMs,undefined);
  assert.deepEqual(result.evidence.sort(),['dialogue','image','sound']);
  assert.ok(Math.abs(result.offset-(35+delta/2))<.021);
 }
});

test('clock spread includes separate consecutive matches and rejects inconsistent evidence',()=>{
 const spans=[0,5].map(start=>({start,end:start+5,choices:[{start:start+20,end:start+25,
  confidence:'strong',evidence:['sound','image','dialogue'].map(kind=>({kind})),
  soundBounds:{min:20,max:20}}]}));
 const timing={reference:{start:10,duration:10},expected:10};
 spans[0].choices[0].soundBounds.min=19.92;
 for(const [max,expected] of [[20.07,true],[20.071,false],[20.08,false],[NaN,false],[19.9,false]]){
  spans[1].choices[0].soundBounds.max=max;
  assert.equal(archive.classify(spans,timing).eligible,expected);
 }
});

function application(){
 const {a,b}=scene(0),date='2024-01-02T21:15:00Z',streamId='123';
 const live={id:'live',file:__filename,platform:'Twitch',media:{duration:20},broadcastId:streamId,
  liveWindow:{estimatedStartedAt:Date.parse(date)+5000},transcript:a.lines};
 const vod={id:'vod',file:__filename,platform:'Twitch',media:{duration:30},transcript:b.lines,
  radar:{origin:0,mediaEnd:30,streamId,date,version}};
 const clip={sourceId:live.id,id:'clip',start:0,end:20,revision:1,layers:[{kind:'replay',seek:3,duration:2}]};
 const records=new Map(),routes=new Map();
 const save=(kind,row)=>records.set(kind+':'+row.id,structuredClone(row));
 const get=(id,kind)=>structuredClone(records.get(kind+':'+id));
 const all=kind=>[...records.keys()].filter(k=>k.startsWith(kind+':')).map(k=>structuredClone(records.get(k)));
 save('source',live);save('source',vod);save('clip',clip);
 const reads=[];
 archive.register({post:(path,handler)=>routes.set(path,handler)},
  {get,save,all,enqueue:fn=>fn(),localLines:()=>[],readMatch:async source=>{
   reads.push(source.id);
   const {levels,frames}=source.id===live.id?a:b;
   return {levels,frames};
  }});
 async function post(name,body){
  const res={code:200,once(){},status(code){this.code=code;return this},json(value){this.value=structuredClone(value)}};
  await routes.get('/api/radar/'+name)({body,is:()=>true},res);
  return res;
 }
 return {vod,clip,reads,save,get,all,compare:()=>post('compare',{clipId:clip.id,sourceId:vod.id}),
  copy:(id,confirmed=true)=>post('copy',{id,confirmed})};
}
const kind='archive-comparison';
test('missing timing proof requires fresh analysis and explicit confirmation without replacing the old report',async()=>{
 const app=application(),first=(await app.compare()).value;
 assert.equal(first.eligible,true);assert.equal(first.soundSpread,0);
 delete first.alignmentKey;delete first.soundSpread;
 app.save(kind,first);
 const old=await app.copy(first.id);
 assert.equal(old.code,400);assert.match(old.value.error,/Vergelijk de opnames opnieuw/);
 const next=(await app.compare()).value;
 assert.notEqual(next.id,first.id);assert.equal(next.eligible,true);
 assert.deepEqual(app.get(first.id,kind),first);
 assert.equal((await app.compare()).value.id,next.id);
 assert.equal(app.reads.length,4);
 assert.equal((await app.copy(first.id)).code,400);
 assert.equal((await app.copy(next.id,false)).code,400);
 const copy=await app.copy(next.id);
 assert.equal(copy.code,201);
 const draft=app.get(copy.value.id,'clip');
 assert.equal(draft.layers[0].seek,8);
 assert.deepEqual(app.get('clip','clip'),app.clip);
 const legacy=app.get(next.id,kind);
 delete legacy.alignmentKey;
 app.save(kind,legacy);
 assert.equal((await app.copy(next.id)).value.id,draft.id);
 assert.equal(app.all('clip').length,2);
});
test('changed transcript cannot authorise an older match or silently reverse a later rejection',async()=>{
 const app=application(),first=(await app.compare()).value;
 app.save('source',{...app.vod,transcript:[]});
 assert.equal((await app.copy(first.id)).code,400);
 const rejected=(await app.compare()).value;
 assert.equal(rejected.eligible,false);assert.notEqual(first.id,rejected.id);
 assert.deepEqual(app.get(first.id,kind),first);
 app.save('source',app.vod);
 assert.equal((await app.copy(first.id)).code,400);
 assert.deepEqual((await app.compare()).value,rejected);
 assert.equal((await app.copy(rejected.id)).code,400);
 assert.deepEqual(app.all('clip'),[app.clip]);
});
test('changed or missing measurements cannot be copied with an otherwise current report',async()=>{
 const app=application(),first=(await app.compare()).value;
 for(const change of [{soundSpread:undefined},{soundSpread:.48},{offset:6},{evidence:['image']},{choices:[]}]){
  app.save(kind,{...first,...change});
  const res=await app.copy(first.id);
  assert.equal(res.code,400);assert.match(res.value.error,/Vergelijk de opnames opnieuw/);
 }
 assert.deepEqual(app.all('clip'),[app.clip]);
 const next=(await app.compare()).value;
 assert.notEqual(next.id,first.id);assert.equal(next.eligible,true);
});
