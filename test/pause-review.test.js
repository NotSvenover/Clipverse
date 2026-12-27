'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {review,register,energies}=require('../lib/pause-review');
const media=require('../lib/media');

const source={id:'src',file:'synthetic.mp4',media:{duration:20,audio:true,streams:{audioCount:1}}};
function line(start,text){
 const words=text.split(' '),step=1/words.length;
 return {text,start,end:start+1,quality:1,timing:'duration',
  words:words.map((text,i)=>({text,start:start+i*step,end:start+(i+1)*step}))};
}
function example(){
 return {id:'draft',sourceId:'src',revision:7,start:0,end:20,
  segments:[{start:10,end:20},{start:0,end:9}],
  captions:[line(1,'Welkom terug.'),line(5,'Dit is het.'),line(11,'Ready now!'),line(15,'Next round.')]};
}
const firstOnly=()=>({...example(),captions:example().captions.slice(2)});
function quiet(file,{a,b,from,to}){
 assert.equal(file,source.file);
 return Array.from({length:to-from},(_,i)=>(i+from<a*100||i+from>=b*100) ? .02 : 0);
}
const chosen=async (clip,read=quiet)=> (await review(clip,source,null,read)).proposals;

test('only between finished turns, in edit order with breathing room and no mutation',async()=>{
 const clip=example(),original=structuredClone(clip);
 assert.deepEqual(await chosen(clip),[{part:0,start:12.3,end:14.7},{part:1,start:2.3,end:4.7}]);
 assert.deepEqual(clip,original);
 clip.captions.reverse();
 assert.deepEqual(await chosen(clip),await chosen(original));
});

test('reject a question, unfinished clause, delayed continuation and held reactions before decoding',async()=>{
 for(const [a,b] of [['Was that you?','I think so.'],['Almost','Done.'],['What?!','Next.'],['Dit is het...','Nu!'],
  ['All clear.','Because it is.'],['Dit was het.','Maar toen...'],['Ready.','That means trouble.'],
  ['Did you win.','I did.'],['All I want to.','Play again.'],['Kun je dat.','Ja.'],['Ik denk dat als.','Hij komt.'],
  ['Oh.','My.'],['My!','Gosh!'],['Oh my!','Gosh.'],['Oh…','My...'],['Ready.','[crowd cheering]']]){
  const clip={...example(),captions:[line(11,a),line(15,b)]};
  assert.deepEqual(await chosen(clip,()=>assert.fail(a+' '+b)),[]);
 }
 const whole={...example(),captions:[line(10,'Here we go!'),line(13,'Oh'),line(16,'my'),line(19,'gosh!')]};
 assert.deepEqual(await chosen(whole),[{part:0,start:11.3,end:12.7}]);
});

test('aligned English CTC words with or without a score require independent local acoustic evidence',async()=>{
 function aligned(scored){
  const clip=firstOnly();
  for(const row of clip.captions){
   row.timing='aligned';row.language='en';
   if(scored)row.quality=.85;else delete row.quality;
  }
  return clip;
 }
 for(const scored of [true,false]){
  assert.deepEqual(await chosen(aligned(scored)),[{part:0,start:12.3,end:14.7}]);
  // Sound elsewhere in the cue, but none within the adjacent spoken word.
  assert.deepEqual(await chosen(aligned(scored),(f,g)=>quiet(f,g).fill(0,40,90)),[]);
  assert.deepEqual(await chosen(aligned(scored),(f,g)=>quiet(f,g).fill(0,390,440)),[]);
  for(const change of [
   c=>{c.captions[1].quality=.79},c=>{c.captions[1].quality=null},
   c=>{c.captions[1].words[0].confidence=.4},c=>{c.captions[1].words[0].estimated=true},
   c=>{c.captions[0].words[1].start=11.4999},c=>{c.captions[0].words[0].start=10.999},
   c=>{c.captions[0].words[0].end=11.02},c=>{c.locks={audio:true}},c=>{c.peak=14.95}
  ]){
   const clip=aligned(scored);change(clip);
   assert.deepEqual(await chosen(clip,()=>assert.fail(change.toString())),[]);
  }
 }
 const missing=aligned(false);
 delete missing.captions[0].language;
 assert.deepEqual(await chosen(missing),[]);
 const single=aligned(false);
 single.captions[0]={text:'Ready.',start:11,end:12,language:'en',timing:'aligned',words:[{text:'Ready.',start:11,end:12}]};
 assert.deepEqual(await chosen(single),[]);
 const shortBurst=(file,g)=>quiet(file,g).fill(0,40,86);
 assert.deepEqual(await chosen(aligned(false),shortBurst),[]);
 assert.equal((await chosen(aligned(true),shortBurst)).length,1);
 const duration=firstOnly();delete duration.captions[0].quality;
 assert.deepEqual(await chosen(duration),[]);
});

test('unmeasured or ambiguous edits abstain without reading the media',async()=>{
 const invalid=[
  c=>{c.locks={captions:true}},c=>{c.locks={output:true}},c=>{c.speed=1.5},
  c=>{c.sourceAudio={offset:.01}},c=>{c.layers=[{kind:'text'}]},c=>{c.layers=[{kind:'sound'}]},
  c=>{c.layers=[{kind:'transition'}]},c=>{c.cutaway={}},c=>{c.stageTrack={}},c=>{c.tracking={}},
  c=>{c.hook='A title';c.titleStart=1},c=>{c.editorial={}},c=>{c.sensitive=true},
  c=>{c.captions[1].words[0].start=14},c=>{c.captions[0].words=[]},
  c=>{c.captions[1].words[0].text='Different'},c=>{c.captions[1].words[0].checkText=true},
  c=>{c.captions[1].words[0].estimated=true},c=>{c.captions[0].timing='estimated'},
  c=>{c.captions[0].quality=2},c=>{c.captions[1].words[0].manual=true},c=>{c.captions[1].gapAfter={}},
  c=>{c.captions[0].privacyReview=true},c=>{c.captions[0].words.at(-1).end=11.6},
  c=>{c.captions[0].quality=.65},c=>{c.captions[0].manual=true},c=>{c.captions[0].laugh=true},
  c=>{c.captions[1].speaker=c.captions[0].speaker='same'},c=>{c.peak=13},
  c=>{c.captions.push(line(11.9,'Interruption.'))},c=>{c.captions[1].start=NaN},
  c=>{c.frameLayers={shots:[{start:13,end:17}]}},
  c=>{c.segments=[{start:10,end:12.5},{start:12.5,end:20},{start:0,end:9}]},
  c=>{c.segments=[{start:10,end:12.5},{start:14,end:20},{start:0,end:9}]},
  c=>{c.segments=Array.from({length:24},(_,i)=>({start:i/2,end:i===23?20:(i+1)/2}))}
 ];
 for(const change of invalid){
  const clip=firstOnly();change(clip);
  assert.deepEqual(await chosen(clip,()=>assert.fail(change.toString())),[],change.toString());
 }
 for(const media of [{duration:20,audio:false},{duration:20,audio:true,streams:{audioCount:2}},{duration:12,audio:true}]){
  assert.deepEqual((await review(firstOnly(),{...source,media},null,()=>assert.fail())).proposals,[]);
 }
});

test('10 ms max-channel RMS detects a single cheer including opposite polarity or one-sided channels',async()=>{
 for(const [left,right] of [[.11,-.11],[0,.04],[.06,0],[.008,0]]){
  const checked=await chosen(firstOnly(),(file,g)=>{
   const values=quiet(file,g),data=Buffer.alloc(values.length*160*8);
   for(let i=0;i<values.length*160;i++){
    const tick=Math.floor(i/160),voice=Math.sqrt(values[tick]);
    data.writeFloatLE(tick===200?left:voice,i*8);
    data.writeFloatLE(tick===200?right:-voice,i*8+4);
   }
   const power=energies(data,2);
   assert.ok(Math.abs(power[200]-Math.max(left**2,right**2))<1e-8);
   return power;
  });
  assert.deepEqual(checked,[]);
 }
});

test('quiet speech, missing audio, absent anchors or insufficient quiet fail closed',async()=>{
 for(const change of [v=>v.fill(0),v=>v.fill(0,0,90),v=>v.fill(0,390),v=>v.fill(.00002,150,320),
  v=>v.fill(NaN,150,151),v=>v.fill(.02,90,121),v=>v.fill(.02,359,390),v=>v.pop()]){
  assert.deepEqual(await chosen(firstOnly(),(file,g)=>{const v=quiet(file,g);change(v);return v}),[]);
 }
 assert.deepEqual(await chosen(firstOnly(),()=>undefined),[]);
 assert.deepEqual(await chosen(firstOnly(),(file,g)=>{
  const v=quiet(file,g);v.fill(.02,90,109);v.fill(.02,378,390);return v;
 }),[{part:0,start:12.49,end:14.58}]);
});

test('bounded PCM decoder does not pad holes, downmix channels or accept a truncated clock',async t=>{
 let discontinuity=false;
 const run=t.mock.method(media,'run',async(args,onLine,maxBytes,cwd,signal)=>{
  assert.deepEqual(args.slice(args.indexOf('-map'),args.indexOf('-map')+2),['-map','0:a:0']);
  assert.ok(!args.includes('-ac'));assert.equal(maxBytes,480*160*8);
  assert.equal(signal.aborted,false);
  const values=quiet(source.file,{a:12,b:15,from:1110,to:1590}),data=Buffer.alloc(maxBytes);
  for(let i=0;i<values.length*160;i++)data.writeFloatLE(Math.sqrt(values[Math.floor(i/160)]),i*8);
  const frame=pts=>'[Parsed_ashowinfo_2 @ 0] n:0 pts:'+pts+' pts_time:0 fmt:flt channels:2 chlayout:stereo rate:16000 nb_samples:38400';
  return {data,log:frame(0)+'\n'+frame(discontinuity?39800:38400)};
 });
 const signal=new AbortController().signal;
 assert.equal((await review(firstOnly(),source,signal)).proposals.length,1);
 discontinuity=true;
 assert.equal((await review(firstOnly(),source,signal)).proposals.length,0);
 assert.equal(run.mock.callCount(),2);
});

test('aborted reviews stop between windows and large batches stay bounded',async()=>{
 const clip={...example(),start:0,end:40,segments:[{start:0,end:40}],captions:Array.from({length:13},(_,i)=>line(i*3,'Next round.'))};
 const input={...source,media:{...source.media,duration:40}},controller=new AbortController();
 const result=await review(clip,input,controller.signal,quiet);
 assert.equal(result.proposals.length,8);assert.equal(result.limited,true);
 let calls=0;
 await assert.rejects(review(clip,input,controller.signal,()=>{calls++;controller.abort()}),{name:'AbortError'});
 assert.equal(calls,1);
});

test('route rechecks live clip and source, never returns paths or trusts proposed ranges from request body',async()=>{
 for(const change of ['stale','wrong-type','newer','trashed','moved','removed','offline','ok']){
  let handler,output,count=0;
  let clip={...firstOnly(),locks:{captions:true}},latest=source;
  register({post(path,action){assert.equal(path,'/api/clips/:id/pause-review');handler=action}},{
   get:(_id,kind)=>kind==='source'?latest:clip,
   enqueue:async fn=>{
    count++;
    if(change==='offline')throw Error('private:/path');
    const result=await fn();
    if(change==='newer')clip={...clip,revision:8};
    if(change==='trashed')clip={...clip,trashedAt:Date.now()};
    if(change==='moved')latest={...latest,file:'private:/path'};
    if(change==='removed')latest=undefined;
    return result;
   }
  });
  let status=200;
  const response={set(){},on(){},status(code){status=code;return this},json(x){output=x}};
  const revision=change==='stale'?6:change==='wrong-type'?'7':7;
  await handler({params:{id:'draft'},body:{revision,start:5,end:6,file:'private:/path'}},response);
  assert.equal(count,['stale','wrong-type'].includes(change)?0:1);
  assert.equal(status,change==='ok'?200:change==='offline'?422:409,change);
  assert.doesNotMatch(JSON.stringify(output),/private|\.mp4/);
  if(change==='ok')assert.deepEqual(output.proposals,[]);
 }
});
