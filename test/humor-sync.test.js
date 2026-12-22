const test=require('node:test');
const assert=require('node:assert/strict');
const {locate,align}=require('../lib/alignment');
const {captionsFor}=require('../lib/short-captions');
const {evidence,windows}=require('../lib/comedy');
const cue={text:'Go on',start:4,end:7,language:'en',timing:'estimated'};
test('CTC respects a pause, repeated letters and absolute source time',()=>{
 const frames=new Float32Array(150*32);
 for(let i=0;i<150;i++)frames[32*i]=10;
 for(const [i,t] of [[12,21],[16,8],[111,8],[119,9]])frames[i*32+t]=30;
 const words=locate(cue,frames,4);
 assert.equal(words[0].start,4.24);
 assert.ok(words[0].end<5&&words[1].start>=6.2);
 assert.equal(locate({...cue,text:'unrelated language'},frames,4),undefined);
 assert.equal(locate({...cue,text:'100'},frames,4),undefined);
});
test('manual edits, native timestamps and non-English text are left alone',async()=>{
 const cues=[{...cue,manual:true},{...cue,language:'nl'},{...cue,timing:'aligned'}];
 assert.equal(await align(cues,new Float32Array(48000),4),cues);
});
test('the first highlighted word cannot expose the next line or the punchline',()=>{
 const clip={preset:'viral-streamer',layout:'camera',titleStyle:'gold',hook:'Go on',emphasis:true,start:4,end:8,
 captions:[{...cue,words:[{text:'Go',start:4.2,end:4.6},{text:'on',start:6.2,end:6.5}]}]};
 const events=captionsFor(clip).preview;
 const captions=events.filter(e=>e.style==='Caption');
 assert.equal(captions.length,2);
 assert.equal(captions[1].from,2.2);
 assert.ok(captions[0].to<=.81);
 assert.doesNotMatch(captions[0].text,/on/);
 assert.equal(events.find(e=>e.style==='Headline').to,4);
});
test('excitement, questions, isolated noise and a laugh before speech do not qualify',()=>{
 const candidate={peak:5,start:0,end:12,score:99,components:{responseSignal:true,audioChange:90}};
 const speech=[{start:2,end:4,text:'Why are you laughing?'}];
 const hits=[{time:5,score:.6},{time:5.48,score:.14}];
 for(const sounds of [[],hits.slice(0,1),hits.map(h=>({...h,score:.15})),hits.map(h=>({...h,time:h.time-4}))])
  assert.equal(evidence(candidate,speech,sounds),null);
 assert.ok(evidence(candidate,speech,hits));
 assert.equal(evidence(candidate,[{...speech[0],text:'Be sure to unsubscribe and dislike the video.'}],hits),null);
 assert.equal(evidence({...candidate,unresolved:true},speech,hits),null);
 assert.equal(evidence(candidate,[],hits),null);
 assert.equal(windows(hits,25).length,1);
});
test('a comeback needs both a reply and an independent signal',()=>{
 const lines=[{start:0,end:2,text:'What do you think?'},{start:3,end:5,text:'You look like a fish.'},{start:5.1,end:7,text:'No way!'}];
 const c={start:0,end:8,peak:4};
 assert.equal(evidence(c,lines,[]),null);
 assert.ok(evidence({...c,components:{sharing:80}},lines,[]));
});
