const test=require('node:test');
const assert=require('node:assert/strict');
const live=require('../lib/live-five');
const {tiktok,due}=require('../lib/five');
const {features,rank,topics}=require('../lib/selection-five');
const H=3600000;
test('fast screening ignores one spike, accepts a laugh cluster or a chat peak',()=>{
 const audio=new Float32Array(160000);
 audio.fill(.6,0,4000);
 assert.equal(live.trigger(audio,[]),null);
 assert.ok(live.trigger(audio,[{score:.4,time:1},{score:.3,time:1.5}]));
 assert.ok(live.trigger(audio,[],true));
 audio.fill(.6,4000,8000);assert.ok(live.trigger(audio,[]));
 assert.throws(()=>live.channels(['not/a/channel']));
 assert.deepEqual(live.channels(['Ron','ron']),['ron']);
});
test('offline channels do not consume slots and stopping a group leaves an existing monitor alone',async()=>{
 const saved=new Map(),routes={},calls=[],monitors=new Map([['old',new AbortController()]]);
 const save=(k,x)=>saved.set(x.id,{...x,k});
 save('monitor',{id:'old',url:'https://www.twitch.tv/old',status:'offline'});
 const api=live.register({get(){},post:(p,cb)=>routes[p]=cb},{save,get:id=>saved.get(id),all:k=>[...saved.values()].filter(x=>x.k===k),inspect:async url=>({meta:{liveStatus:url.endsWith('first')?'offline':'live'}}),monitors,stopping:()=>false,limit:()=>1,optionsFor:x=>x,launch:m=>{calls.push(m);monitors.set(m.id,new AbortController());save('monitor',{...m,status:'live'})}});
 routes['/api/live-five']({body:{names:['first','second','third'],minutes:5}},{json(){}});
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(calls.length,1);assert.equal(calls[0].options.fastLive,true);
 assert.equal(api.summary().channels[2].state,'waiting');
 api.stop();assert.ok(monitors.get(calls[0].id).signal.aborted);assert.ok(!monitors.get('old').signal.aborted);
});
test('watch only matching public post, no backfilling missed observations',()=>{
 const row={platform:'TikTok',status:'studio',videoId:'12345678901234567',clip:'clip1',at:new Date(0).toISOString()};
 for(const hour of [1,6,24,72]){
  const slots=due([row,row],[],hour*H);
  assert.equal(slots.length,1);assert.equal(slots[0].hour,hour);
  assert.deepEqual(due([row],slots,hour*H),[]);
 }
 assert.deepEqual(due([row],[],15*H),[]);
 const data={__DEFAULT_SCOPE__:{'webapp.video-detail':{itemInfo:{itemStruct:{id:row.videoId,createTime:1,stats:{playCount:500,collectCount:'7'}}}}}};
 const html='<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__">'+JSON.stringify(data)+'</script>';
 assert.equal(tiktok(html,row.videoId).saves,7);
 assert.equal(tiktok(html,row.videoId).likes,null);
 assert.throws(()=>tiktok(html,'other'));
});
test('topic boost requires matching context and never rescues a missing reaction',()=>{
 const manual={terms:['card trick'],until:1000};
 const source={creator:'Test'},recent=topics([{category:'Streams',published:new Date(0).toISOString(),title:'old trend',creator:'old',views:1e6}],manual,300);
 assert.deepEqual(topics([],manual,1001),[]);
 assert.deepEqual(topics([{category:'Streams',published:new Date(0).toISOString(),title:'old trend',creator:'old',views:1e6}],null,60*H),[]);
 const item={start:0,end:10,peak:5,score:75,hook:'Card trick',captions:[{text:'uh',start:0,end:.4},{text:'Can you pick a card?',start:1.3,end:3},{text:'No way',start:5,end:7}]};
 assert.equal(rank([item],source,recent).length,0);
 const [best]=rank([{...item,replyEvidence:'No way'}],source,recent);
 assert.equal(best.selection5.topic,'card trick');
 assert.ok(best.openingTrimmed&&features(best).strong);assert.equal(best.end,10);
 assert.equal(item.start,0);
});
test('Public 24h counters never replace the verified platform-specific decision history',()=>{
 const clips=Array.from({length:6},(_,id)=>({id,kind:id<3?'a':'b'}));
 const data=clips.map(({id})=>({video:'v'+id,clip:id,platform:'tiktok',hour:24,views:500,likes:10,comments:0,saves:0,shares:id<3?10:0}));
 const history=[{video:'v0',platform:'tiktok',snapshots:[{at:'2025-01-02',eligibility:'restricted'}]}];
 const handlers={},api={get:(p,f)=>handlers[p]=f,post:()=>{}};
 const all=k=>({clip:clips,post5:data,evidence:history,growth:[]})[k]||[];
 const system=require('../lib/five').register(api,{get:()=>null,all,enabled:false,DATA:__dirname});
 const before=system.context();
 assert.deepEqual(before,{topics:[]});
 let report;
 handlers['/api/five']({},{json:x=>report=x});
 assert.equal(report.results[0].restriction,true);
 assert.equal(report.results[1].restriction,false);
 assert.equal(report.results[1].shares,10);
 assert.equal(report.results[1].organic,undefined);
 data.forEach(r=>{r.shares=100;r.likes=200});
 assert.deepEqual(system.context(),before);
 const o={kind:'a',score:85,start:0,end:10,peak:5,turnEvidence:'The deck disappeared',shareReason:'The gamble failed.',replyEvidence:'I lost the bet!',captions:[{text:'Can you pick a card?',start:0,end:3},{text:'No way',start:5,end:7}]};
 const [plain]=rank([o],{},[]);
 assert.ok(plain);
 assert.deepEqual(rank([o],{},[],{a:5})[0],plain);
 const [voted]=rank([o],{},[],{live:true,votes:[{kind:'a',sourceId:'one',editorialFeedback:{momentVerdict:'keep'}},{kind:'a',sourceId:'one',editorialFeedback:{momentVerdict:'keep'}}]});
 assert.equal(voted.selection5.preference,1);
 const [mixed]=rank([o],{},[],{live:true,votes:['keep','reject','keep'].map(momentVerdict=>({kind:'a',sourceId:'one',editorialFeedback:{momentVerdict}}))});
 assert.equal(mixed.selection5.preference,0);
});

test('live rejects everyday answers and loud sales chatter, preserves jokes and real challenges',()=>{
 const pick={start:0,end:10,peak:5,score:97,components:{responseSignal:true,audioChange:95,visualChange:80},comedyReason:'Vraag met hoorbare reactie'};
 function count(text,extra={}){
  const captions=text.map((text,i)=>({start:i*3,end:i*3+2,text}));
  return rank([{...pick,captions,...extra}],{},[],{live:true}).length;
 }
 assert.equal(count(['Can I get a selfie?','Sure.','Oh my god.'],{storyArc:true}),0);
 assert.equal(count(['Can you sign it?','Here you go.','Have a great day.']),0);
 assert.equal(count(['Can we start?','Sold it out!','What the hell?'],{liveLaugh:true}),0);
 assert.equal(count(['Can you beat me?','Try again.','You won!'],{storyArc:true}),1);
 assert.equal(count(['Take a card.','You broke your camera?','Hello?'],{turnEvidence:'camera',replyEvidence:'Hello?',shareReason:'disappeared'}),1);
 assert.equal(count(['Is that your brother?','What do you mean?','He is my dad.']),1);
});
test('session lives through managed update but ends on cold start',async()=>{
 const saved=new Map(),routes={},calls=[],monitors=new Map();
 const save=(k,x)=>saved.set(x.id,{...x,k});
 const api=live.register({get(){},post:(p,cb)=>routes[p]=cb},{save,get:id=>saved.get(id),all:k=>[...saved.values()].filter(x=>x.k===k),inspect:async()=>({meta:{liveStatus:'live'}}),monitors,stopping:()=>false,limit:()=>1,optionsFor:x=>x,launch:m=>{calls.push(m);monitors.set(m.id,new AbortController());save('monitor',{...m,status:'live'})}});
 routes['/api/live-five']({body:{names:['one'],untilShutdown:true}},{json(){}});
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(calls[0].minutes,null);
 api.startup(true);assert.equal(api.summary().untilShutdown,true);
 api.startup(false);assert.equal(api.summary().until,0);assert.ok(monitors.get(calls[0].id).signal.aborted);
});
