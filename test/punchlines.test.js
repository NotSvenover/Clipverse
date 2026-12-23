const test=require('node:test');
const assert=require('node:assert/strict');
const {punchlines}=require('../lib/punchlines');
const {validatedMarkers,stableTrack,edgeCamera,select}=require('../lib/source-comedy');
const {captionsFor,titleColor}=require('../lib/short-captions');
const {studioOptions}=require('../lib/editor');
const {movieNames,situation}=require('../lib/situation');
const story=['Morgan got banned from bowling.','His response was simple.','That is like me getting kicked out of a library.','I never go there.','So who cares?','Next question.'];
test('Spoken comparison includes its context and closing tag without a laughter marker',()=>{
 const events=story.map((utf8,i)=>({tStartMs:i*2000,segs:[{utf8}]}));
 const [p]=select(events,[],{creator:'Sam',media:{duration:30}});
 assert.equal(p.kind,'Vergelijking');assert.equal(p.hook,'Sam reacts to Morgan getting banned');
 assert.equal(p.captions.at(-1).text,story[4]);assert.ok(p.end<=10);
 assert.deepEqual(select(events,[],{creator:'Sam',media:{duration:30}},()=>true),[]);
 assert.deepEqual(validatedMarkers(events,30),[]);
 assert.equal(validatedMarkers([{tStartMs:1,segs:[null]}],30),null);
});
test('Reject incomplete comparisons, promotions and isolated laughs',()=>{
 const timed=lines=>lines.map((text,i)=>({start:i*2,end:i*2+1.9,text}));
 assert.deepEqual(punchlines(timed(story.slice(0,3)),30),[]);
 assert.deepEqual(punchlines(timed(story.map(t=>t.replace('response','sponsored response'))),30),[]);
 assert.deepEqual(punchlines([{laugh:true,start:3}],30),[]);
});
test('Avoid assigning a guest reply to the channel owner',()=>{
 const captions=[{text:'Look at his cheekbones!',start:0},{text:"That's my grandma right there.",start:3}];
 assert.doesNotMatch(situation(captions,'Host').hook,/Host/);
 assert.equal(punchlines([...captions.map(c=>({...c,end:c.start+2})),{laugh:true,start:6}],20)[0].kind,'Gevat antwoord');
});
test('Fix past tense with word timings and protect manual edits',()=>{
 const text='I got catfish and left.',cue={text,words:text.split(' ').map((text,start)=>({text,start}))};
 assert.equal(movieNames([cue],'')[0].words[2].text,'catfished');
 assert.equal(movieNames([{...cue,manual:true}],'')[0].text,text);
});
test('Suppress short camera jumps but keep scene changes and avoid white footer bands',()=>{
 assert.deepEqual(stableTrack([.4,.4,.8,.8,.41,.42,.8,.8,.8,.8]).cuts,[6]);
 const host={x:0,y:.5,w:.36,h:.46},frames=Buffer.alloc(320*180*3*4);
 assert.equal(edgeCamera(host,frames,16/9),host);
 for(let i=0;i<4;i++)frames.fill(255,((i*180+160)*320+120)*3,((i*180+160)*320+175)*3);
 const box=edgeCamera(host,frames,16/9);assert.ok(box.y+box.h<160/180);
});
test('Stage framing keeps the answer and first reaction, with an adjustable title across the top edge',()=>{
 const rows=['What do you call a bee?', 'A buzzer!', 'Okay,', null, 'So I got that one.', 'Now let me explain.']
  .map((text,i)=>({start:i*2,end:i*2+.9,text,laugh:!text}));
 const [pick]=punchlines(rows,20,'Host');
 assert.equal(pick.captions.at(-1).text,'So I got that one.');
 assert.ok(pick.end<=10);
 const clip={...pick,titleStyle:'vault',titlePlacement:'stage',layout:'track',preset:'viral-streamer'};
 const titles=captionsFor(clip).preview.filter(row=>row.style==='Headline');
 const center=rows=>rows.reduce((sum,row)=>sum+Number(row.text.match(/540,(\d+)/)[1]),0)/rows.length;
 assert.equal(center(titles),348);
 assert.equal(center(captionsFor({...clip,titleY:228}).preview.filter(row=>row.style==='Headline')),228);
 const {stageTrack}=require('../lib/editor');
 const valid={points:[.35,.55],interval:.2,cuts:[1]};
 assert.deepEqual(stageTrack(valid,1),valid);
 for(const invalid of [{points:[1.2]},{interval:0},{cuts:[3]},{points:['.4']}])assert.equal(stageTrack({...valid,...invalid},1),null);
});
test('Eleven editable headline colors leave speech colors alone',()=>{
 const base={start:0,end:7,hook:'Sam lost his camera',hookAccent:'Sam,camera',titleStyle:'vault',titlePlacement:'overlay',layout:'track',preset:'viral-streamer',captions:[{start:1,end:3,text:'It was here!'}]};
 const speech=ass=>ass.split('\n').filter(l=>!l.includes('Headline')).join('\n');
 const original=captionsFor(base).ass;
 for(const titleTint of ['claugh','red','ice','coral','rose','salmon','berry','yellow','pink','mint','orange']){
  assert.equal(studioOptions({titleTint},base).titleTint,titleTint);
  const ass=captionsFor({...base,titleTint}).ass;
  assert.ok(ass.includes('&H'+titleColor(titleTint).match(/../g).reverse().join('')+'&}Sam'));
  assert.equal(speech(ass),speech(original));
 }
 assert.equal(titleColor('invalid'),'63D9FF');
});

test('Keep the action before a reversal and require the same count',()=>{
 const rows=['How did you get a kill?', 'Why reload with 12 rounds?', 'Actually 12 might not be enough.'].map((text,i)=>({text,start:5+2*i,end:7+2*i}));
 const [p]=punchlines(rows,20);
 assert.equal(p.start,2);
 assert.match(p.hook,/12/);
 assert.equal(punchlines([...rows.slice(0,2),{...rows[2],text:'Actually 14 might not be enough.'}],20).length,0);
 assert.equal(punchlines(rows,20,'Sam',()=>true).length,0);
});
test('Reject quizzes without reactions and ordinary food orders',()=>{
 const timed=lines=>lines.map((text,i)=>({text,start:2*i,end:2*i+2,...(!text?{laugh:true}:{})}));
 const q=['Capital of Spain?', 'Italy.', 'Wait, really?'];
 assert.equal(punchlines(timed(q),20).length,0);
 const [p]=punchlines(timed([...q,'']),20);
 assert.equal(p.kind,'Quiz');assert.ok(!p.hook.includes('Italy'));
 const order=['Can I get a sandwich?', 'What?', 'I meant a burger.'];
 assert.equal(punchlines(timed(order),20).length,0);
 assert.equal(punchlines(timed([...order,'Bro what?']),20)[0].kind,'Verspreking');
});
