'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const pass=require('../lib/story-pass');

const words=[
 'I promised to teach my sister to drive.',
 'Did you take her out in your car?',
 'We drove into an empty parking lot.',
 'She parked on top of the ticket machine!'
];
function lines(from=10,texts=words){
 return texts.map((text,i)=>{
  const start=from+i*2,labels=text.split(' '),step=1.6/labels.length;
  return {text,start,end:start+1.6,language:'en',quality:.9,timing:'aligned',
   words:labels.map((text,k)=>({text,start:start+k*step,end:start+(k+1)*step-.01}))};
 });
}
const scene=(start=10)=>({start,peak:start+4,end:start+7.6,kind:'dialogue-story'});
function fixture(){
 const events=[];
 return {source:{id:'local',language:'en-US',file:'synthetic-input',
   media:{width:1920,height:1080,duration:900,audio:true}},
  options:{preset:'viral-streamer',range:'story',asr:true,selection:'auto',storyMix:true,language:'auto',threshold:25},
  job:{clipIds:[]},rows:lines(),picks:[],used:[],blocked:()=>false,settings:{localReader:true},
  signal:new AbortController().signal,events,event:(_,stage,description)=>events.push([stage,description])};
}
function reader(result,review=async(_,w)=>w){
 return {find:async(rows,{progress})=>{
  progress(1,1);
  return {result,stats:{state:'ready',read:1,total:1}};
 },review};
}
const develop=(rows,overrides={})=>pass.develop({...fixture(),window:scene(),
 read:async()=>rows,review:async(_,w)=>w,...overrides});

test('Only eligible long landscape recordings with audible English stories can enter the second pass',()=>{
 const {source,options}=fixture();
 assert.equal(pass.permitted({},source,options),true);
 for(const name of ['private','sensitive','privacyReview','protected','comedyBatch'])
  assert.equal(pass.permitted({[name]:true},source,options),false,name);
 for(const name of ['temporary','liveWindow','trashedAt','retained','private','sensitive','privacyReview','manual','locked'])
  assert.equal(pass.permitted({},{...source,[name]:true},options),false,name);
 for(const patch of [{audio:false},{duration:240},{width:1080,height:1920}])
  assert.equal(pass.permitted({},{...source,media:{...source.media,...patch}},options),false);
 for(const patch of [{asr:false},{selection:'all'},{language:'nl'},{storyMix:false},{fastLive:true},{humorOnly:true}])
  assert.equal(pass.permitted({},source,{...options,...patch}),false);
});

test('ready native clips go first, never a search proxy or unverified master',async()=>{
 const item=scene(),calls=[];
 const beforeRead=async()=>{calls.push('clips')};
 const read=reader([]);
 const find=read.find;
 read.find=(...args)=>{calls.push('reader');return find(...args)};
 for(const mode of ['native','proxy','reference','empty']){
  const f=fixture();
  if(mode==='proxy')f.source.media.height=360;
  if(mode==='reference')f.job.originalVod='123456';
  if(mode!=='empty')f.picks=[item];
  calls.length=0;
  await pass.search({...f,beforeRead,read});
  assert.deepEqual(calls,mode==='native'?['clips','reader']:['reader']);
 }
 const state={...fixture(),picks:[item],read};
 await assert.rejects(pass.search({...state,beforeRead:async()=>{throw Error('export failure')}}),/export failure/);
 const abort=new AbortController();
 await assert.rejects(pass.search({...state,signal:abort.signal,beforeRead:async()=>abort.abort()}),{name:'AbortError'});
});
test('Gaming and low-power modes keep deterministic story hints without invoking the reader',async()=>{
 for(const settings of [{gamingMode:true},{mode:'eco'}]){
  let calls=0;
  const state=fixture();
  const rows=lines(10,['I promise we can keep it family friendly.','We will be careful.',
   'Then I saw the score.','Are you fucking kidding me!']);
  const windows=await pass.search({...state,settings,rows,read:{find:()=>{calls++}}});
  assert.equal(calls,0);
  assert.equal(state.job.stories.state,'off');
  assert.deepEqual(windows,[{...scene(),peak:16}]);
  const checked=await develop(lines(),{settings:{...settings,localReader:true},review:async()=>{calls++}});
  assert.deepEqual(checked.picks,[]);
  assert.equal(calls,0);
 }
});

test('Malformed intervals and overlapping suggestions cannot displace an existing selection',async()=>{
 const state=fixture(),existing=scene(),newStory=scene(40);
 state.picks.push({...existing,discovery:{kind:'editorial'},captions:state.rows});
 const before=structuredClone(state.picks);
 const reviews=[];
 const result=await pass.search({...state,read:reader([existing,{...existing,start:12},
  {start:0,end:0,peak:0},{...existing,peak:Infinity},{...existing,peak:existing.end},newStory,newStory],
  async(_,w)=>{reviews.push(w);return w})});
 assert.deepEqual(result,[{...existing,kind:'editorial'},{...newStory,reviewed:true}]);
 assert.deepEqual(reviews,[newStory]);
 assert.deepEqual(state.picks,before);
 assert.equal(state.job.stories.examined,2);
 assert.equal(state.job.stories.held,0);
 assert.doesNotMatch(JSON.stringify(state.events),/sister|ticket machine/);
});

test('A blocked suggestion cannot suppress a safe overlapping alternative',async()=>{
 const state=fixture(),safe={...scene(),start:12};
 const windows=await pass.search({...state,blocked:w=>w.start<11,read:reader([scene(),safe])});
 assert.deepEqual(windows,[{...safe,reviewed:true}]);
});

test('After context is extended, a fully covered follow-up costs no extra review',async()=>{
 const state=fixture(),extended={...scene(),end:22.3},next={...scene(18.1),peak:21,end:23.1};
 const calls=[];
 const result=await pass.search({...state,read:reader([scene(),next],async(_,p)=>{
  calls.push(p);
  return p.start===10?extended:p;
 })});
 assert.deepEqual(result,[{...extended,reviewed:true}]);
 assert.equal(calls.length,1);
});

test('Neither a private cue nor a confirmed break may enter a story, even when review changes the cut',async()=>{
 const state=fixture();
 state.rows[2].words[1].sensitive=true;
 state.source.breaks=[{start:42,end:43,confirmed:true}];
 const reviews=[];
 const windows=await pass.search({...state,read:reader([scene(),scene(40),scene(70)],async(_,w)=>{
  reviews.push(w);return {...w,start:42};
 })});
 assert.deepEqual(reviews,[scene(70)]);
 assert.deepEqual(windows,[]);
 assert.equal(state.job.stories.held,1);
 const fresh=await develop(state.rows,{review:async()=>{reviews.push('unsafe')}});
 assert.deepEqual(fresh.picks,[]);
 assert.equal(reviews.length,1);
});

test('Only words rechecked on the actual master may appear in the final suggestion',async()=>{
 const rows=lines(),before=structuredClone(rows);
 const original=fixture();
 original.rows[0].text='Unrelated search-copy transcript.';
 const result=await develop(rows,{rows:original.rows});
 assert.equal(result.picks.length,1);
 const [pick]=result.picks;
 assert.equal(pick.peak,scene().peak);
 assert.deepEqual(pick.captions.map(c=>c.text),words);
 assert.doesNotMatch(JSON.stringify(pick),/Unrelated search-copy/);
 assert.deepEqual(rows,before);
 assert.deepEqual((await develop(rows,{review:async()=>scene(80)})).picks,[]);
 assert.deepEqual((await develop(rows,{used:[{...scene(),id:'previous'}]})).picks,[]);
});

test('a fresh action needs visible movement in the master, including during a later story search',async t=>{
 const state=fixture(),calls=[];
 const rows=[...lines(30,['I have to build a tunnel.']),...lines(112,['It fell apart!']),...lines(123,['Why did I try this?'])];
 const window={start:29,peak:112,end:125,kind:'physical-attempt',reference:scene(300)};
 let moving=false;
 t.mock.method(require('../lib/media'),'run',async(args,_,limit,dir,signal)=>{
  const file=args[args.indexOf('-i')+1],start=Number(args[args.indexOf('-ss')+1]),duration=Number(args[args.indexOf('-t')+1]);
  calls.push({file,start,signal});
  const data=Buffer.alloc(duration*2*2304);
  if(moving)for(let i=1;i<duration*2;i+=2)data.fill(105,i*2304+400,i*2304+900);
  return {data};
 });
 const input={...state,window,read:async()=>rows,review:assert.fail};
 assert.deepEqual((await pass.develop(input)).picks,[]);
 assert.equal(calls.length,1);
 assert.equal(calls[0].file,state.source.file);
 assert.equal(calls[0].signal,state.signal);
 assert.ok(calls[0].start<30);
 moving=true;
 const {picks}=await pass.develop(input);
 assert.equal(picks.length,1);
 assert.equal(picks[0].segments.length,5);
 assert.equal(picks[0].checkBeforeUse,true);
 moving=false;
 assert.deepEqual(await pass.extend(input,[window]),[]);
 assert.equal(calls.length,3);
});

test('A positive review cannot rescue estimated timing, invalid words or protected edits',async()=>{
 const reject=async(change,label)=>{
  const rows=lines();
  change(rows[2]);
  const result=await develop(rows);
  assert.equal(result.picks.length,0,label);
 };
 for(const property of ['estimated','checkText','cutSound','manual','locked','blocked','private','sensitive','protected','uncertain'])
  await reject(c=>c.words[0][property]=true,property);
 for(const patch of [{timing:'estimated'},{timing:'manual'},{estimated:true},{uncertain:true},{locked:true},
  {protected:true},{locks:{captions:true}},{quality:.1},{repetitionDetected:true},{loopAdjusted:true}])
  await reject(c=>Object.assign(c,patch),JSON.stringify(patch));
 await reject(c=>c.words[0].text='Different','text and words disagree');
 await reject(c=>c.words[0].start=c.end,'invalid word duration');
 await reject(c=>delete c.words,'missing words');
});

test('a matched HD take can be realigned without reusing the reference transcript',async()=>{
 const state=fixture(),initial=lines(),clear=lines(),leads=[];
 state.job.stories={};
 initial[1].words[1].estimated=true;
 const result=await pass.develop({...state,window:{...scene(),reference:scene(300)},
  read:async(s,w,t,signal,lead)=>{leads.push(lead);return lead===8?initial:clear},
  choose:(takes,w)=>{assert.deepEqual(takes,[initial,clear]);return [{rows:clear,window:w}]},
  review:async(_,w)=>w});
 assert.equal(result.picks.length,1);
 assert.deepEqual(leads,[8,17]);
 assert.equal(result.rows,clear);
 assert.deepEqual(state.job.stories.checks,{uncertain:1,recovered:1});
});

test('the repair pass cannot bypass a content veto, privacy, existing cuts or game mode',async()=>{
 for(const reason of ['editor','private','duplicate','gaming']){
  const rows=lines(),state=fixture(),leads=[];
  if(reason!=='editor')rows[1].words[0].estimated=true;
  if(reason==='private')rows[1].private=true;
  if(reason==='duplicate')state.used=[{...scene(),id:'taken'}];
  if(reason==='gaming')state.settings.gamingMode=true;
  const result=await pass.develop({...state,window:{...scene(),reference:scene(69)},
   read:async(s,w,t,signal,lead)=>{leads.push(lead);return rows},
   review:async()=>undefined,choose:()=>assert.fail()});
  assert.deepEqual(result.picks,[]);
  assert.deepEqual(leads,reason==='duplicate'?[]:[8]);
 }
});

test('A failed review preserves accepted work without claiming the rest was checked',async()=>{
 const state=fixture();
 let calls=0;
 const windows=await pass.search({...state,read:reader([scene(),scene(50),scene(90)],async(_,w)=>{
  if(++calls===2)throw Error('interrupted');
  return w;
 })});
 assert.equal(calls,2);
 assert.deepEqual(windows,[{...scene(),reviewed:true}]);
 assert.equal(state.job.stories.state,'interrupted');
 assert.equal(state.job.stories.held,2);
});

test('The original is never reread for discarded, already used or duplicate windows',async()=>{
 const state=fixture(),reads=[];
 state.job.stories={examined:4};
 state.used.push({...scene(70),id:'old'});
 state.picks.push({...scene(100),id:'selected'});
 const picks=await pass.extend({...state,blocked:p=>p.start===40,
  read:async(_,w)=>{reads.push(w.start);return lines(w.start)},review:async(_,w)=>w},
 [scene(),{...scene(),peak:13.9},scene(40),scene(70),scene(100)]);
 assert.deepEqual(reads,[10]);
 assert.equal(picks.length,2);
 assert.equal(state.job.stories.matched,2);
 state.job.clipIds.push('rendered');
 pass.finish(state.job);
 assert.equal(state.job.stories.edited,1);
 assert.equal(state.job.stories.held,3);
});

test('An interrupted listen skips that window, storage failure propagates and cancellation never appends',async()=>{
 const state=fixture();
 state.job.stories={examined:2,state:'ready'};
 await pass.extend({...state,read:async(_,w)=>{
  if(w.start===10)throw Error('audio not available');
  return lines(w.start);
 },review:async(_,w)=>w},[scene(),scene(40)]);
 assert.equal(state.job.stories.state,'interrupted');
 assert.deepEqual(state.picks.map(p=>p.peak),[44]);
 const storage=Object.assign(Error('no space'),{code:'CLIPVERSE_STORAGE'});
 await assert.rejects(pass.extend({...state,read:async()=>{throw storage}},[scene()]),e=>e===storage);
 const controller=new AbortController();
 await assert.rejects(pass.extend({...state,signal:controller.signal,read:async()=>lines(),
  review:async(_,w)=>{controller.abort(Error('cancelled'));return w}},[scene()]),/cancelled/);
 assert.deepEqual(state.picks.map(p=>p.peak),[44]);
});

test('The reread is bounded, skips silence and shifts both cue and word times to the source clock',async t=>{
 const media=require('../lib/media'),{source,signal}=fixture(),calls=[];
 let quiet=true,count=0;
 const samples=new Float32Array(32000);
 t.mock.method(media,'run',async(args,_,limit,dir,token)=>{
  calls.push({args,token});
  return {data:Buffer.alloc(1)};
 });
 t.mock.method(media,'audioFeatures',()=>({samples,levels:quiet?[0]:[.1]}));
 const transcript=lines(1),before=structuredClone(transcript);
 const transcribe=async(audio,job,language,notes,translate,token)=>{
  count++;
  assert.equal(audio,samples);
  assert.equal(language,'en');
  assert.equal(translate,false);
  assert.equal(token,signal);
  return transcript;
 };
 assert.deepEqual(await pass.listen(source,{start:20,end:400},transcribe,signal),[]);
 assert.equal(calls.length,0);
 assert.deepEqual(await pass.listen(source,scene(5),transcribe,signal),[]);
 assert.equal(count,0);
 assert.equal(calls[0].args[1],'0');
 quiet=false;
 const fresh=await pass.listen(source,scene(890),transcribe,signal);
 assert.equal(calls[1].token,signal);
 assert.deepEqual(calls[1].args.slice(0,6),['-ss','874','-i','synthetic-input','-t','26']);
 assert.equal(count,1);
 assert.equal(fresh[0].start,875);
 assert.equal(fresh[2].words[2].end,transcript[2].words[2].end+874);
 assert.deepEqual(transcript,before);
});
