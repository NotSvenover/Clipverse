'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const d=require('../lib/dialogue-director');
const layout=require('../public/dialogue-layout');
const video=require('../lib/dialogue-video');
function conversation(){
 const cues=[
  [0,1.5,'What happened in the final?'],[2,3.8,'Let me call Alex.'],
  [5.4,6.1,'Hello!'],[7,7.8,'Is the team'],[7.8,10,'Is the team going to play?'],
  [10,11,'Yes!'],[12,13,'When will it happen?'],[13,14,'Three weeks.'],
  [15,16,'Bye!'],[16.5,18,'Did Alex just confirm it?']
 ];
 return {layout:'blur',preset:'viral-streamer',start:40,end:58,captionStyle:'claugh',captions:cues.map(([a,b,text])=>({start:40+a,end:40+b,text}))};
}
const source={media:{width:1920,height:1080,audio:true}};
function track(){
 return Array.from({length:48},(_,i)=>({at:5.8+i/5,x:i<25?.68:.55,y:.51,w:i<25?.08:.18,h:.4,confidence:.9}));
}
const planFor=clip=>d.build(clip,track(),[]);
test('call detection needs a complete exchange and an offline landscape input',()=>{
 const c=conversation();
 assert.ok(d.eligible(c,source));
 assert.equal(d.eligible({...c,layout:'viral',storyEdit:{visual:'call'}},source),false);
 for(const k of ['sensitive','manual','privacyReview','liveWindow','monitorId','frameLayers','uncertainSpeech','locked','editorial'])
  assert.equal(d.eligible({...c,[k]:true},source),false,k);
 assert.equal(d.eligible(c,{...source,temporary:true}),false);
 assert.equal(d.eligible(c,{media:{...source.media,width:640}}),false);
 for(const cue of [1,2,8])assert.equal(d.eligible({...c,captions:c.captions.filter((_,i)=>i!==cue)},source),false);
 assert.equal(d.build(c,[],[]),undefined);
 assert.equal(d.build(c,track().map(p=>({...p,confidence:.2})),[]),undefined);
});
test('a short glare during a repeated question does not break the two-person picture',()=>{
 const c=conversation(),points=track().filter((_,i)=>i<11||i>13);
 const plan=d.build(c,points,[]);
 assert.equal(plan.badge.name,'Alex');
 const split=plan.shots.find(s=>s.kind==='split');
 assert.equal(split.at,7);
 assert.ok(split.duration>=3);
 assert.equal(plan.shots.find(s=>s.emphasis).kind,'focus');
 assert.equal(plan.shots.at(-1).kind,'reaction');
 for(const fps of [23.976,29.97,30,59.94]){
  const frames=video.frames(plan.shots,fps);
  assert.equal(frames.reduce((sum,s)=>sum+s.last-s.first,0),Math.round(18*fps));
 }
 assert.equal(d.groups(points.map((p,i)=>i<11?p:{...p,x:.25})).length,2);
});
test('a brief loss of tracking cannot flash an unrelated full frame',()=>{
 const points=track().map((p,i)=>i>=32?{...p,x:.82}:p);
 const plan=d.build(conversation(),points,[]);
 assert.equal(plan.shots.some(s=>s.duration<.24),false);
 assert.equal(video.frames(plan.shots,30).at(-1).last,540);
});
test('does not infer identity from a casual mention or a pronoun',()=>{
 const c=conversation();c.captions[1].text='Let me call him.';c.captions.pop();
 assert.equal(planFor(c).badge.name,'');
});
test('controls invalidate only the planned edit when a cut or layout changes',async()=>{
 const c=conversation();c.dialoguePlan=planFor(c);
 assert.equal(layout.reason({...c,start:1,end:19}),'');
 for(const change of [{end:57},{speed:1.5},{dialogueOptions:{enabled:false}},{layout:'camera'},
  {sensitive:true},{cutaway:{}},{frameLayers:{layout:'blur'}},{hookEnabled:true,hook:'Title'}])
  assert.equal(await d.resolve({...c,...change}),undefined);
 const resolved=await d.resolve({...c,dialogueOptions:{phone:false,name:'',disabledShots:[0]}});
 assert.equal(resolved.badge.name,'');assert.ok(resolved.shots[0].original);
 assert.ok(!resolved.shots.some(s=>['split','focus'].includes(s.kind)));
 assert.ok(c.dialoguePlan.shots.some(s=>s.kind==='focus'));
});
test('revoked footage never resolves from a document path, never replaces the audio',async()=>{
 const c=conversation();
 c.dialoguePlan=d.build(c,track(),[{at:0,duration:1.5,id:'local-test',label:'Example',file:'untrusted.mp4'}]);
 assert.ok(!JSON.stringify(c.dialoguePlan).includes('untrusted'));
 const safe=await d.resolve(c);
 assert.equal(safe.warnings.length,1);assert.ok(safe.shots[0].original);
 const extra=[];
 const graph=video.graph(safe,source.media,'','caption.ass',extra);
 assert.equal(extra.length,0);
 assert.ok(graph.includes('vstack=inputs=2:shortest=1'));
 assert.ok(graph.endsWith('ass=caption.ass[out]'));
 assert.ok(!graph.includes(':a]'));
});
test('only an uncertain vocative in the pickup is hidden in the render, without changing source text',()=>{
 const {presentation}=require('../lib/dialogue-captions');
 const plan={badge:{name:'Alex',connectedAt:3.4}};
 const cue={text:"JD, what's up?",start:43.4,end:45,timing:'duration',
  words:[{text:'JD,',checkText:true,start:43.45,end:43.8},{text:"what's",start:44,end:44.45},{text:'up?',start:44.45,end:44.85}]};
 const c={start:40,captions:[cue],captionCheckText:true};
 const shown=presentation(c,plan).captions[0];
 assert.equal(shown.text,"what's up?");assert.equal(shown.start,44);
 assert.deepEqual(shown.words,cue.words.slice(1));assert.equal(cue.words.length,3);
 for(const other of [{manualCaptions:true},{badge:{name:'Alex',connectedAt:2}},{badge:{name:'JD',connectedAt:3.4}}])
  assert.equal(presentation(c,{...plan,...other}),c);
 for(const change of [{manual:true},{timing:'aligned'},{words:cue.words.map(w=>({...w,checkText:false}))},
   {text:'JD, did you?',words:cue.words.map((w,i)=>({...w,text:['JD,','did','you?'][i]}))}]){
  const copy={...c,captions:[{...cue,...change}]};assert.equal(presentation(copy,plan),copy);
 }
});
test('a verified crop is a separate, picture-only input and graph values stay numeric',()=>{
 const c=conversation(),plan=planFor(c);
 const extra=[];
 const asset={file:'approved.mp4',seek:3,duration:2,crop:{w:800,h:600,x:120,y:20},mute:true};
 plan.shots[0]={...plan.shots[0],kind:'archive',asset};
 const graph=video.graph(plan,source.media,'','cap.ass',extra);
 assert.equal(extra.at(-1),'approved.mp4');
 assert.ok(graph.includes('[1:v]crop=800:600:120:20'));assert.ok(!graph.includes('approved.mp4'));
 assert.ok(!graph.includes('[1:a'));
 plan.shots[1].keys=[[0,'bad',.2]];
 assert.throws(()=>video.graph(plan,source.media,'','cap.ass',[]),/volgpunt/);
 assert.throws(()=>video.frames([{at:2,duration:1}],30),/sluiten niet op elkaar aan/);
});
