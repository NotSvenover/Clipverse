const test=require('node:test'),assert=require('node:assert/strict');
const {moments,decorate,align}=require('../lib/laughter');
const {captionsFor}=require('../lib/short-captions');
const cues=[{start:0,end:6,text:'An unnecessary introduction.'},{start:6,end:10,text:'Is this the right name?',timing:'estimated'}];
const hits=[{time:9,score:.28},{time:10,score:.32},{time:11,score:.62},{time:12.5,score:.18}];
test('comedy skips the preamble, preserves reaction and drops isolated sounds',()=>{
 const [p]=moments(hits,cues,18);
 assert.equal(p.start,6);assert.ok(p.end>=14);assert.deepEqual(p.captions,[cues[1]]);
 for(const events of [null,[],hits.slice(2,3),hits.map(h=>({...h,score:.18}))])assert.deepEqual(moments(events,cues,18),[]);
 assert.deepEqual(moments(hits,[{...cues[1],start:1}],18),[]);
 assert.deepEqual(moments(hits,[],18),[]);
});
test('estimated speech can use a short pause and retain valid word times',()=>{
 const pcm=new Float32Array(16000*18).fill(.14);pcm.fill(0,16000*6.2,16000*6.4);
 const [p]=moments([...hits,{time:13,score:.2}],cues,18,pcm);
 assert.ok(p.start>6.2&&p.start<6.4);assert.equal(p.captions[0].start,p.start);
 const cue={...cues[1],words:[{start:6,end:10,text:cues[1].text}]};
 assert.equal(align(cue,p.start).words[0].start,p.start);assert.equal(cue.start,6);
});
test('a neutral title stays white, a meaningful phrase or manual word can be yellow',()=>{
 const title=(hook,hookAccent)=>captionsFor({hook,hookAccent,start:0,end:10,titleStyle:'gold',layout:'camera',captions:[]}).preview.map(x=>x.text).join('');
 assert.doesNotMatch(title('What are you doing up there man?'),/18E9FF/);
 assert.match(title('Can they make top three?'),/18E9FF&\}top/);
 assert.match(title('How would you rate the chips?','chips'),/18E9FF&\}chips/);
 assert.doesNotMatch(title('Can they make top three?','-'),/18E9FF/);
});
test('emotion requires matching language and strong acoustic evidence',()=>{
 assert.equal(decorate('Are you serious?',{captions:[]}),'Are you serious?');
 const c={captions:cues,components:{laughter:.6}};
 assert.equal(decorate('What just happened?',c),'What just happened? 😂');
 assert.equal(decorate('What just happened? 😂',c),'What just happened? 😂');
 assert.equal(decorate('Can they make top three?',c),'Can they make top three?');
});
test('a longer story earns credit only when it keeps both the spoken setup and the reaction',()=>{
 const {reward}=require('../lib/laughter');
 const pool=moments(hits,cues,18);
 const p={start:1,end:20,peak:10,score:70,components:{},explanation:'Test'};
 assert.ok(reward(p,pool).score>70);
 assert.equal(reward({...p,end:12},pool).score,70);
 assert.equal(reward({...p,start:7},pool).score,70);
});
