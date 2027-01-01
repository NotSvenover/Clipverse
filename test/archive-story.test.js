'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {identity}=require('../lib/archive-file');
const {version}=require('../lib/archive');
const {discover,narration,original,context,closing,visible}=require('../lib/archive-story');
const {crossing,read}=require('../lib/archive-timer');
const {service}=require('../lib/archive-story-job');

function line(start,text){
 const words=text.split(' ').map((text,i)=>({text,start:start+i*.25,end:start+(i+1)*.25}));
 return {start,end:words.at(-1).end,text,words,quality:.95};
}
function example(){
 const records=[],catalog=[];
 function add(id,creator,date,rows,title){
  const job={id:'j'+id,sourceId:id,status:'done',analysisSeconds:100,archiveVersion:version,radarAudit:{},
   options:{selection:'auto',preset:'viral-streamer'},checkpoint:{transcriptCount:rows.length}};
  const scan={start:5,end:95};
  const source={id,creator,platform:'Twitch',file:__filename,sha256:id,media:{width:1920,height:1080,duration:100,audio:true},
   transcript:rows,transcriptJobId:job.id,radar:{vod:id,streamId:id,date,scan,start:5,end:95,mediaEnd:100,origin:0,version,
   identity:identity(fs.statSync(__filename),id)}};
  records.push(source,job);
  catalog.push({vod:id,streamId:id,title,login:creator,date,entries:[{sourceId:id,jobId:job.id,version,sha256:id,scan}]});
  return source;
 }
 const date='2026-12-31T12:00:00Z';
 const rows=[line(30,"I'll tell you what the weirdest part was."),line(33,'You said I saw the red door open'),
  line(35,'and as you said it the timer hit 12 hours.')];
 const a=add('111','lacy',date,rows,'Ron talks about the challenge');
 const b=add('222','stableronaldo',date,rows.map(q=>line(q.start+1,q.text)),'Challenge ends');
 const c=add('333','stableronaldo','2026-12-30T12:00:00Z',[line(52,'I saw the red door open right now!')],'Challenge begins');
 const jobs=[];
 const store={all:kind=>kind==='archive-search'?catalog:kind==='job'?jobs:[],get:id=>records.find(q=>q.id===id),
  newJob:j=>{jobs.push(j);return j},schedule:()=>{}};
 return {a,b,c,store,jobs,rows,catalog};
}
test('either camera or the older archive may finish last, with the same unique edit',()=>{
 const {a,b,c,store,jobs}=example(),serviceInstance=service(store);
 for(const id of [a.id,b.id,c.id]){
  const found=discover(id,store);
  assert.equal(found.length,1);
  assert.equal(found[0].story.hour,12);
  assert.equal(found[0].seek,found[0].story.start+1);
  serviceInstance.queue(id);
 }
 assert.equal(jobs.length,1);
 assert.equal(jobs[0].sourceId,c.id);
 assert.deepEqual(jobs[0].archiveStory.hashes,['111','222','333']);
});
test('refuses ambiguous speech, privacy, skipped scans, weak clocks and unrelated creators',()=>{
 for(const change of [
  x=>x.a.transcript[1].words[4].estimated=true,x=>x.c.transcript[0].private=true,
  x=>x.b.radar.muted=[{start:34,end:38}],x=>x.a.transcript[0].text='Random interruption.',
  x=>x.a.transcript[2]=line(35,'and the timer hit zero.'),
  x=>x.catalog[0].title='A challenge',x=>x.c.media.height=360,
  x=>x.store.get('j222').status='running',x=>x.store.get('j111').options.reducedMotion=true,
  x=>x.c.radar.identity.size++,x=>x.b.transcript[2]=line(37,'and as you said it the timer hit 12 hours.'),
  x=>{x.c.transcript.push(line(62,x.c.transcript[0].text));x.store.get('j333').checkpoint.transcriptCount++}
 ]){
  const x=example();change(x);
  assert.deepEqual(discover('111',x.store),[],String(change));
 }
});
test('the setup can include an interruption, a loose shared phrase is not proof',()=>{
 const {rows}=example();
 rows.splice(1,0,line(32,'What?'));
 const [s]=narration(rows);
 assert.equal(s.lead.start,30);
 assert.equal(s.spoken[0].text,'You');
 assert.deepEqual(original([line(50,'I saw the other side open.')],s.quote),[]);
});
test('duration exchange requires the actual reply, shared question and total challenge duration',()=>{
 const {store}=example();
 const [p]=discover('111',store);
 p.event.a.title='48 hours inside';
 p.base.rows.unshift(line(8,'How long was I in there?'),line(10,'48 hours.'));
 p.camera.rows.unshift(line(9,'How long was I in there?'));
 assert.deepEqual(context(p).map(q=>q.id),['question','duration']);
 p.base.rows[1]=line(10,'12 hours.');
 assert.equal(context(p),undefined);
 p.base.rows[1]=line(10,'48 hours.');
 p.camera.rows[0].start+=3;
 assert.equal(context(p),undefined);
});
test('the ending returns to the reaction without dragging in a new subject',()=>{
 const {store}=example(),[p]=discover('111',store);
 const t=p.story.end+.1;
 p.base.rows.push(line(t,'No way!'),line(t+.6,'That timing was crazy.'),line(t+1.7,'Someone open the door.'));
 const reaction=closing(p);
 assert.equal(reaction.rows.length,2);
 assert.ok(reaction.end<t+1.7);
 reaction.rows[1].private=true;
 assert.equal(visible(p.base,reaction.start,reaction.end,true),false);
 assert.equal(closing(p),undefined);
});
test('the elapsed hour must actually advance on screen with stable geometry',()=>{
 const samples=Array.from({length:18},(_,i)=>({x:88,y:87,h:53,period:86,value:43199+Math.floor(i/6)}));
 assert.equal(crossing(samples,12).index,6);
 assert.equal(crossing(samples,24),undefined);
 assert.equal(crossing([...samples].reverse(),12),undefined);
 assert.equal(crossing(samples.slice(0,8),12),undefined);
 assert.equal(crossing([...samples,...samples],12),undefined);
 assert.equal(crossing(samples.map((q,i)=>({...q,x:i<6?122:88})),12),undefined);
 assert.equal(read(Buffer.alloc(384*270,255)),undefined);
});
