'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {match,envelope,matchLocal}=require('../lib/remake-match');
const {register,sample,searchWindow,captionWarnings}=require('../lib/remake');
const {referenceAt,stamp,timeline}=require('../public/remake');
const {corroborate,compact,cornerWarnings}=require('../lib/remake-visual');
const {montageCaptions}=require('../lib/short-captions');
const {durationOf,withMontage}=require('../lib/editor');
const media=require('../lib/media');
function noise(seconds,seed=940){
 const samples=Array.from({length:Math.round(seconds*25)},()=>4+3*((seed=seed*48271%2147483647)/2147483647));
 return samples;
}
const near=(x,y,tolerance=.09)=>assert.ok(Math.abs(x-y)<=tolerance,x+' should be within '+tolerance+' of '+y);
function slice(levels,start,end){
 return levels.slice(Math.round(start*25),Math.round(end*25));
}
// Synthetic regression clocks only. These contain no original audio, likeness,
// endorsement or rights record. Use an unseen three-cut case as well.
for(const [title,origin,edits] of [
 ['GeoGuessr v3',0,[[5.48,16.15],[48.95,67.47]]],
 ['T018',4070,[[4081.92,4093.82],[4099.63,4113.73]]],
 ['T034',16600,[[16601.70,16618.40],[16621.92,16624.86]]],
 ['unseen three-span',121.8,[[122.2,125.8],[141.2,160.8],[163.2,168.4]]]
]){
 test(title+' · independent source spans survive discarded waits and gain changes',()=>{
  const source=noise(75),levels=edits.flatMap(([a,b])=>slice(source,a-origin,b-origin)).map(level=>level-.62);
  const spans=match({duration:levels.length/25,levels},{duration:75,start:origin,levels:source});
  assert.equal(spans.length,edits.length);
  for(const [i,span] of spans.entries()){
   assert.equal(span.choices.length,1);
   const [choice]=span.choices;
   near(choice.start,edits[i][0]);
   near(choice.end,edits[i][1]);
   assert.equal(choice.evidence[0].kind,'sound');
  }
 });
}
test('constant scenes, digital silence and missing dialogue produce a blocked interval',()=>{
 const flat={duration:4,levels:envelope(Buffer.alloc(4*16000)),frames:Buffer.alloc(4*4*48,128)};
 assert.deepEqual(match(flat,flat),[{start:0,end:4,choices:[]}]);
 const levels=noise(20);
 const parts=match({duration:16,levels:[...levels.slice(0,125),...noise(6,23),...levels.slice(375)]},{duration:20,levels});
 assert.ok(parts.some(p=>!p.choices.length&&p.start<6&&p.end>10));
});
test('repeated events and repeated words retain separate review candidates',()=>{
 const ref=noise(4);
 const spans=match({duration:4,levels:ref},{duration:12,levels:[...ref,...noise(4,1),...ref]});
 assert.deepEqual(spans[0].choices.map(c=>c.start),[0,8]);
 assert.ok(spans[0].choices.every(c=>c.confidence==='review'));
 const line={start:0,end:3,text:'Can you show the last card?'};
 const repeated=match({duration:3,lines:[line]},{duration:13,lines:[line,{...line,start:10,end:13}]});
 assert.deepEqual(repeated[0].choices.map(c=>c.start),[0,10]);
 assert.equal(repeated[0].choices[0].confidence,'review');
 assert.equal(repeated[0].choices[0].evidence[0].kind,'dialogue');
});
test('moving images supply independent evidence in a silent source',()=>{
 const frames=Uint8Array.from(noise(100).map(v=>(v-4)*64));
 const result=match({duration:5,frames:frames.subarray(8*48,28*48)},{duration:13,frames});
 assert.equal(result.length,1);
 assert.equal(result[0].choices[0].start,2);
 assert.equal(result[0].choices[0].evidence[0].kind,'image');
});
test('conflicting source clocks do not silently substitute audio or imagery',async()=>{
 const frames=Uint8Array.from(noise(100).map(v=>(v-4)*64)),levels=noise(13);
 const original={duration:13,frames,levels,start:130};
 const guide={duration:5,frames:frames.subarray(8*48,28*48),levels:slice(levels,6,11)};
 const report=match(guide,original);
 assert.equal(report.length,1);
 assert.deepEqual(report[0].choices,[]);
 assert.equal(report[0].conflict.first.at,136);
 assert.equal(report[0].conflict.other.at,132);
 const controller=new AbortController();
 const pending=matchLocal(guide,original,controller.signal);
 controller.abort();
 await assert.rejects(pending,{name:'AbortError'});
});
test('changing caption-like strokes trigger a review warning without altering pixels',()=>{
 const data=Buffer.alloc(270*480*8,38);
 function draw(frame,x){
  for(let y=300;y<312;y++)for(let n=0;n<12;n++){
   const offset=(frame*480+y)*270+x+n*10;
   data.fill(240,offset,offset+4);
  }
 }
 draw(0,40);draw(1,40);
 assert.deepEqual(captionWarnings(data,.5),[]);
 draw(3,62);
 const before=Buffer.from(data);
 assert.match(captionWarnings(data,.5)[0],/ingebakken tekst.*1.5 s/);
 assert.deepEqual(data,before);
});
test('expanded live footage moves playback only, keeps original evidence and gaps',()=>{
 const spans=[{start:0,end:4,selected:{start:10,end:14}},{start:4,end:9,selected:{start:18,end:23}}];
 const clip={sourceId:'copy',extendedFrom:{clipId:'old'},remake:{source:{id:'initial',origin:120},spans}};
 const parts=timeline(clip,{liveWindow:{start:80}});
 assert.equal(referenceAt(50,parts),0);
 assert.equal(referenceAt(56,parts),null);
 assert.equal(referenceAt(58,parts),4);
 assert.equal(referenceAt(62,parts),8);
 assert.equal(spans[0].selected.start,10);
 assert.deepEqual(timeline(clip,{}),[]);
});
test('unverified inserts keep their exact length and never inherit surrounding picture matches',()=>{
 const {missingReason,driftNote}=require('../public/remake');
 const {source,guide,spans}=portraitTrial('original');
 spans[1].unverified={reason:'no-local-anchor'};
 assert.equal(corroborate(spans,guide,source).length,3);
 assert.deepEqual(spans[1].choices,[]);
 const hint=missingReason({...spans[1],start:13.44,end:13.48});
 assert.match(hint,/40 ms/);
 assert.match(hint,/geluid valt erbuiten/);
 assert.match(missingReason({}),/zoekgebied/);
 assert.match(driftNote({soundDriftMs:360}),/360 ms.*begin.*einde/);
 for(const value of [0,null,'240',-120,undefined])assert.equal(driftNote({soundDriftMs:value}),'');
});
function portraitTrial(mode){
 const src=Buffer.alloc(64*48*20*12),ref=Buffer.alloc(64*48*11*4);
 for(let f=0;f<240;f++)for(let y=0;y<48;y++)for(let x=0;x<64;x++){
  const phase=mode==='freeze'?0:f;
  src[f*3072+y*64+x]=125+46*Math.sin(x*.31+phase*.6)+41*Math.cos(y*.28-phase*.38);
 }
 for(let f=0;f<44;f++){
  if(mode==='insert'&&f>=16&&f<28)continue;
  const sourceFrame=f*3+1+12*(f<24?2:8);
  for(let y=0;y<26;y++)for(let x=0;x<64;x++){
   const sx=14+Math.floor(x*36/64),sy=2+Math.floor(y*46/26);
   ref[f*3072+(y+11)*64+x]=src[sourceFrame*3072+sy*64+sx];
  }
 }
 const levels=noise(20),reference=[...slice(levels,2,8),...slice(levels,14,19)];
 if(mode==='audio')reference.splice(100,75,...noise(3,2));
 const guide={start:0,duration:11,aspect:9/16,spatial:ref,spatialRate:4,levels:reference};
 const source={start:0,duration:20,aspect:16/9,spatial:src,spatialRate:12,levels};
 const candidate=(start,end)=>({start,end,evidence:[{kind:'sound',count:6}],confidence:'strong'});
 const spans=[{start:0,end:4,choices:[candidate(2,6)]},{start:4,end:7,choices:[]},{start:7,end:11,choices:[candidate(15,19)]}];
 return {source,guide,spans};
}
test('a pause in a portrait edit needs agreement from moving pixels and independently aligned audio',()=>{
 const {source,guide,spans}=portraitTrial('original');
 const before=Buffer.from(source.spatial);
 const parts=corroborate(spans,guide,source);
 assert.equal(parts.length,2);
 assert.equal(parts[0].end,6);
 assert.equal(parts[0].choices[0].end,8);
 assert.equal(parts[1].choices[0].start,14);
 assert.equal(parts[0].choices[0].confidence,'review');
 assert.equal(parts[0].boundaryReview.checked,12);
 assert.ok(parts[0].boundaryReview.matched>=9);
 assert.equal(compact(source.spatial,12).length,20*4*48);
 assert.deepEqual(source.spatial,before);
});
test('silence cannot fill in frozen, inserted or uncorrelated footage',()=>{
 for(const mode of ['freeze','insert','audio']){
  const {source,guide,spans}=portraitTrial(mode);
  const parts=corroborate(spans,guide,source);
  assert.equal(parts.length,3,mode);
  assert.deepEqual(parts[1].choices,[]);
 }
});
test('a live counter is flagged for review only within the selected footage',()=>{
 const spatial=Buffer.alloc(64*48*12*8,20);
 const original={start:50,spatial,spatialRate:12};
 for(let f=0;f<4*12;f++){
  const p=f*3072+8*64+56;
  spatial.fill(196,p,p+8);
  spatial.fill(191,p+64,p+72);
  if(f%12===0)spatial.fill(130,p-128,p-120);
 }
 assert.match(cornerWarnings(original,{start:50,duration:4})[0],/rechtsboven/);
 assert.deepEqual(cornerWarnings(original,{start:54,duration:4}),[]);
});
test('long sources may use a unique local cue, ambiguous clocks require a manual window',()=>{
 const ref=[{text:'Where is the last card?',start:0,end:4}],lines=[{...ref[0],start:3400,end:3404}];
 assert.deepEqual(searchWindow(null,4000,ref,lines),{start:3390,duration:300});
 assert.throws(()=>searchWindow(null,4000,ref,[...ref,...lines]),/Meerdere/);
 assert.throws(()=>searchWindow(-1,4000,ref,lines),/begintijd/);
 assert.throws(()=>searchWindow(null,4000,[],[]),/starttijd/);
 assert.deepEqual(searchWindow(3990,4000,ref,lines),{start:3990,duration:10});
});
function temp(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'cv-remake-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 return dir;
}
const url='https://www.tiktok.com/@local_example/video/1234567890123456789';
function fixture(t,opts={}){
 const dir=temp(t),store=new Map(),api=new Map(),reads=[];
 const save=(kind,item)=>store.set(kind+':'+item.id,structuredClone(item));
 const get=(id,kind)=>structuredClone(store.get(kind+':'+id));
 const all=kind=>Array.from(store.keys()).filter(key=>key.startsWith(kind+':')).map(k=>structuredClone(store.get(k)));
 const levels=noise(25);
 for(const [id,duration] of [['ref',8],['src',25]]){
  const file=path.join(dir,id);
  fs.writeFileSync(file,id);
  const transcript=id==='ref'?[{start:2,end:3,text:'Not the original line.'}]:
   [{start:1,end:3,text:'Original source only.'},{start:8,end:11,text:'Omitted gap.'},
    {start:18,end:19,text:'Keep the last reply.',words:[{text:'Keep',start:18,end:18.3}]}];
  save('source',{id,file,media:{duration,audio:true,width:1280,height:720},name:id,sha256:id,transcript,
   ...(id==='ref'?{attributionUrl:url}:{radar:{offset:102,start:2}})});
 }
 const app={post:(key,handler)=>api.set(key,handler),get:(key,handler)=>api.set(key,handler)};
 register(app,{save,get,all,enqueue:fn=>fn(),localLines:()=>[],read:async s=>{
  reads.push(s.id);
  return {levels:s.id==='src'?levels:[...slice(levels,1,5),...slice(levels,16,20)]};
 },inspect:async()=>['Controleer links.'],...opts});
 const body={source:{id:'src',authorized:true,permission:'My recording',credit:'Original creator'},
  reference:{url,authorized:true,permission:'Review only',credit:'Example creator'}};
 async function request(route,data=body){
  let answer;
  const res={once(){},status(){return this;},json(item){answer=structuredClone(item);}};
  await api.get('/api/remake/'+route)({body:data},res);
  return answer;
 }
 const draft=report=>({reportId:report.id,clean:true,overlayReview:'Checked against the original.',
  contribution:'Explain why the reaction is significant.',
  decisions:report.spans.map(()=>({choice:0,confirmed:true}))});
 return {dir,request,save,get,all,reads,body,draft};
}
test('local link resolver, source clock, rights, edit decision list, attribution, idempotency',async t=>{
 const {request,reads,get,all,draft}=fixture(t);
 const report=await request('match');
 assert.deepEqual(reads,['ref','src']);
 assert.equal(report.source.origin,100);
 assert.equal(report.reference.url,url);
 assert.equal(report.reference.scope,'local-comparison');
 assert.equal(report.source.scope,'local-edit-with-original-audio');
 assert.equal(report.source.permission,'My recording');
 assert.equal(report.reference.permission,'Review only');
 assert.equal(report.spans.length,2);
 assert.equal((await request('recent')).length,1);
 assert.equal(all('clip').length,0);
 // originMethod may legitimately be the string "file". Never expose the
 // source file property or the path itself, even under a different key.
 assert.doesNotMatch(JSON.stringify(report),/"file"\s*:/);
 for(const source of all('source'))assert.ok(!JSON.stringify(report).includes(JSON.stringify(source.file)));
 const body=draft(report);
 const result=await request('draft',body);
 assert.deepEqual(await request('draft',body),result);
 assert.equal(all('clip').length,1);
 assert.equal(all('submission').length,0);
 assert.equal(all('source').length,2);
 assert.equal((await request('recent')).length,0);
 const clip=get(result.id,'clip');
 assert.equal(clip.sourceId,'src');
 assert.equal(clip.remake.reference.id,'ref');
 assert.equal(clip.remake.source.credit,'Original creator');
 assert.equal(clip.remake.reference.credit,'Example creator');
 assert.equal(clip.remake.spans.length,2);
 assert.equal(clip.review,'pending');
 assert.equal(clip.export,null);
 assert.equal(clip.normalizeAudio,false);
 assert.equal(clip.eraseSubtitles,false);
 assert.equal(clip.hookEnabled,false);
 assert.equal(clip.captionStyle,'claugh');
 assert.deepEqual(clip.layers,[]);
 assert.equal(durationOf(clip),8);
 assert.deepEqual(montageCaptions(clip).map(c=>c.text),['Original source only.','Keep the last reply.']);
 near(montageCaptions(clip)[1].words[0].start,6);
 near(referenceAt(18,clip.remake.spans),6);
 assert.equal(referenceAt(7,clip.remake.spans),null);
 assert.equal(stamp(4081.92),'01:08:01.920');
});
test('an unrelated URL, missing authorization or attribution and repaired originals block sampling',async t=>{
 const {request,reads,body,save,get}=fixture(t);
 for(const role of ['reference','source']){
  for(const [key,value] of [['authorized',false],['credit','  '],['permission','']]){
   await assert.rejects(request('match',{...body,[role]:{...body[role],[key]:value}}),/Bevestig|Vul/);
  }
 }
 await assert.rejects(request('match',{...body,reference:{...body.reference,url:'https://example.com'}}),/TikTok/);
 await assert.rejects(request('match',{...body,reference:{...body.reference,url:url+'4'}}),/loka/);
 await assert.rejects(request('match',{...body,reference:{...body.reference,id:'ref',url:url+'4'}}),/hoort/);
 const src=get('src','source');
 for(const flag of ['watermarkParent','burnedCaptions','watermark','eraseSubtitles']){
  save('source',{...src,[flag]:true});
  await assert.rejects(request('match'),/schoon/);
 }
 save('source',{...src,sha256:'ref'});
 await assert.rejects(request('match'),/apart/);
 assert.deepEqual(reads,[]);
});
test('recorded clock wins over conflicting input and legacy files are inspected before choosing a search window',async t=>{
 let refresh;
 const {request,body,get,save}=fixture(t,{inspectSourceTracks:async s=>refresh(s)});
 const src=get('src','source');
 save('source',{...src,media:{...src.media,duration:4100}});
 refresh=s=>{if(s.id==='src'){s.media.duration=25;save('source',s);}};
 const locator='https://www.twitch.tv/videos/123456789';
 const withClock=origin=>({...body,source:{...body.source,url:locator,origin}});
 await assert.rejects(request('match',withClock(4010)),/starttijd/);
 const report=await request('match',withClock(100));
 assert.equal(report.window.duration,25);
 assert.equal(report.source.signature.duration,25);
 assert.equal(report.source.url,locator);
 assert.equal(report.source.originMethod,'recorded');
 save('source',{...src,radar:null});
 const entered=await request('match',withClock(4010));
 assert.equal(entered.source.origin,4010);
 assert.equal(entered.source.originMethod,'entered');
 assert.deepEqual(entered.spans,report.spans);
});
test('review does not trust substituted client offsets, missing confirmations or stale files',async t=>{
 const {request,get,all,draft}=fixture(t);
 const report=await request('match'),body=draft(report);
 for(const change of [{clean:false},{decisions:[]},{contribution:' '},{overlayReview:''},
  {decisions:[{choice:4,confirmed:true,start:12,end:16},body.decisions[1]]},
  {decisions:[{choice:0,confirmed:false},body.decisions[1]]}]){
  await assert.rejects(request('draft',{...body,...change}));
 }
 fs.appendFileSync(get('src','source').file,'changed');
 await assert.rejects(request('draft',body),/gewijzigd/);
 assert.equal(all('clip').length,0);
});
test('unmatched evidence blocks drafting, ambiguous evidence requires a reviewed choice and note',async t=>{
 const a=fixture(t,{read:async()=>({levels:[]})});
 const missing=await a.request('match');
 await assert.rejects(a.request('draft',a.draft(missing)),/overeenkomst/);
 const ref=noise(8,7);
 const b=fixture(t,{read:async s=>({levels:s.id==='ref'?ref:[...ref,...noise(9,24),...ref]})});
 const report=await b.request('match'),body=b.draft(report);
 await assert.rejects(b.request('draft',body),/herkent/);
 body.decisions[0]={choice:1,confirmed:true,note:'Matched the final hand movement.'};
 const clip=b.get((await b.request('draft',body)).id,'clip');
 assert.equal(clip.start,17);
 assert.equal(clip.remake.spans[0].alternatives,2);
});
test('small generated MP4 matches two edits and can render a source-only sequence',async t=>{
 const dir=temp(t),file=path.join(dir,'source.mp4'),cut=path.join(dir,'reference.mp4');
 // Irregular nonmusical noise pulses make false offsets easy to detect.
 const audio=Buffer.alloc(12*16000);
 let seed=3814;
 for(const [i,gain] of noise(12,178).entries())for(let j=0;j<320;j++){
  const n=((seed=seed*48271%2147483647)/2147483647)*2-1;
  audio.writeInt16LE(Math.floor(n*Math.exp(gain)*20),2*(i*320+j));
 }
 const raw=path.join(dir,'noise.raw');fs.writeFileSync(raw,audio);
 await media.run(['-f','lavfi','-i','testsrc2=s=128x72:r=25:d=12','-f','s16le','-ar','8000','-ac','1','-i',raw,
  '-c:v','libx264','-threads','1','-c:a','aac','-ar','44100',file],undefined,undefined,dir,undefined,true);
 const src={file,media:await media.probe(file)};
 const original={start:1,end:11,segments:[{start:1,end:4},{start:8,end:11}],captions:[]};
 await withMontage(original,src,dir,undefined,(_,s)=>fs.copyFileSync(s.file,cut));
 const ref={file:cut,media:await media.probe(cut)};
 const {save,get,request,draft}=fixture(t,{read:sample,inspect:undefined});
 save('source',{...src,id:'src',name:'Original footage'});
 save('source',{...ref,id:'ref',name:'Local example',attributionUrl:url});
 const report=await request('match'),spans=report.spans;
 assert.equal(spans.length,2,JSON.stringify(spans));
 assert.ok(!report.marks.some(message=>message.includes('niet beschikbaar')));
 const created=await request('draft',draft(report));
 const clip=get(created.id,'clip');
 assert.equal(clip.sourceId,'src');
 assert.deepEqual(clip.captions,[]);
 for(const [i,part] of clip.segments.entries()){
  near(part.start,original.segments[i].start,.18);
  near(part.end,original.segments[i].end,.18);
 }
 await withMontage(clip,src,dir,undefined,(_,s)=>near(s.media.duration,6,.22));
});

test('the bin hides either asset from lookup, review and reuse until restored',async t=>{
 const {request,save,draft,body,all,reads}=fixture(t);
 const setHidden=(id,hidden)=>save('mine-visibility',{id:'mine:'+id,hidden});
 const report=await request('match');
 for(const id of ['ref','src']){
  const n=reads.length;
  setHidden(id,true);
  assert.deepEqual(await request('recent'),[]);
  await assert.rejects(request('match'),/prullenbak/);
  await assert.rejects(request('match',{...body,reference:{...body.reference,id:'ref'}}),/prullenbak/);
  await assert.rejects(request('draft',draft(report)),/prullenbak/);
  assert.equal(reads.length,n);
  assert.equal(all('clip').length,0);
  setHidden(id,false);
  assert.deepEqual(await request('recent'),[report]);
 }
 const result=await request('draft',draft(report));
 setHidden('ref',true);
 assert.deepEqual(await request('draft',draft(report)),result);
 assert.equal(all('clip').length,1);
});
test('moving an asset to the bin before dispatch or while reading cannot create a stale comparison',async t=>{
 for(const phase of ['queued','reading']){
  const hide=()=>ctx.save('mine-visibility',{id:'mine:src',hidden:true});
  const ctx=fixture(t,phase==='queued'?{enqueue:fn=>{hide();return fn()}}:{inspect:async()=>{hide();return []}});
  await assert.rejects(ctx.request('match'),/prullenbak/);
  assert.equal(ctx.all('remake-review').length,0);
  if(phase==='queued')assert.deepEqual(ctx.reads,[]);
  ctx.save('mine-visibility',{id:'mine:src',hidden:false});
 }
});

test('saved picker options exclude discarded, incomplete and temporary media without losing originals',()=>{
 const {choices}=require('../public/remake');
 const video={id:'video',media:{duration:6}};
 const rows=[video,{id:'no-media'},...['mineHidden','missing','temporary','trashedAt'].map(flag=>({...video,id:flag,[flag]:true}))];
 const before=structuredClone(rows);
 assert.deepEqual(choices(rows),[video]);
 assert.deepEqual(rows,before);
});
