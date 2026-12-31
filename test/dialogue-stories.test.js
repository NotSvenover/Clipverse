'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const stories=require('../lib/dialogue-stories');
const pass=require('../lib/story-pass');
const {scan}=require('../lib/reveal-stories');
const context={source:{language:'en-US',media:{width:1920,height:1080,duration:900,audio:true}},
 options:{preset:'viral-streamer',range:'story',asr:true,selection:'auto',storyMix:true,language:'auto',threshold:25}};
function cue(text,i){
 const start=10+1.5*i,labels=text.split(' '),step=1.3/labels.length;
 return {text,start,end:start+1.3,language:'en',quality:.91,timing:'aligned',
  words:labels.map((text,j)=>({text,start:start+j*step,end:start+(j+1)*step-.01}))};
}
const cues=lines=>lines.map(cue);
const complaint=['Do you wanna report Naomi?','Because we mailed the parcels and told',
 'them to bring everything inside.','Actually, they received them.',"They're opening them now.",
 'Oh yes!', 'The parcels are on the sofa.','So do you still want to report Naomi?',
 "No, she's forgiven.","She's forgiven.",'I thought they never received them, but','she forgiven.'];
const scooters=['How much do those scooters cost?','They are $600-ish each.',
 'Wait, for one scooter?','Yes, yes, yes.',"I'd rather rent a scooter instead."];
const exception=['A tailor messaged me.','My coat is ready.','Next up in','My hero replied.',
 'I grew up listening','to his records.','The producer said he wants','paid for interviews.',
 "We usually don't",'pay for interviews.','But how much','would he charge?'];
const cases=[
 [complaint,'withdrawn-plan',0,8],
 [scooters,'unit-price',0,2],
 [exception,'dialogue-story',3,10]
];
function develop(rows,window,review){
 return pass.develop({...context,window,signal:new AbortController().signal,read:async()=>rows,
  blocked:()=>false,settings:{localReader:!!review},review});
}
for(const [lines,kind,first,pivot] of cases){
 test(kind+' recovers split speech and keeps exact original cues through the master pass',async()=>{
  const rows=cues(lines),before=structuredClone(rows);
  const expected={start:rows[first].start,end:rows.at(-1).end,peak:rows[pivot].start,kind};
  assert.deepEqual(stories.windows(rows),[expected]);
  const plans=[...stories.proposals(rows)];
  assert.equal(plans.length,1);
  assert.deepEqual(plans[0].parts,[[first,rows.length-1,.16]]);
  assert.equal(plans[0].beat,pivot);
  const {picks}=await develop(rows,expected);
  assert.deepEqual(picks.map(p=>p.kind),[kind]);
  if(kind==='dialogue-story')assert.equal(scan(rows,{...context,reviewed:[expected]}).length,1);
  assert.equal(picks[0].peak,expected.peak);
  assert.deepEqual(picks[0].captions,rows.slice(first));
  assert.deepEqual(rows,before);
 });
 test(kind+' never turns rough timings, a blocked cue or a chapter cut into a final edit',async()=>{
  const rows=cues(lines),i=pivot-1;
  const rough=structuredClone(rows);
  rough[i].words[0].estimated=true;
  const [window]=stories.windows(rough);
  assert.equal(window.kind,kind);
  assert.deepEqual([...stories.proposals(rough)],[]);
  assert.deepEqual((await develop(rough,window,()=>assert.fail('Unreliable words reached review'))).picks,[]);
  assert.deepEqual(stories.windows(rows,()=>true),[]);
  for(const patch of [{private:true},{blocked:true},{chapterEnd:true}]){
   const changed=rows.with(i,{...rows[i],...patch});
   assert.deepEqual(stories.windows(changed),[]);
   assert.deepEqual([...stories.proposals(changed)],[]);
  }
 });
}
test('ordinary unsplit candidates are proposed only once',()=>{
 for(const [lines,kind] of [
  [['How much do those scooters cost?','They are $600 each.',scooters[2],'Yes.',scooters[4]],'unit-price'],
  [['My hero replied.','He wants paid for interviews.',"We usually don't pay for interviews.",'But how much would he charge?'],'dialogue-story']
 ]){
  const rows=cues(lines);
  assert.deepEqual(stories.windows(rows).map(w=>w.kind),[kind]);
  assert.deepEqual(scan(rows,context).map(p=>p.kind),[kind]);
 }
});
test('reconnecting phrases cannot supply missing proof, an agreement or a change of mind',()=>{
 for(const [lines,i,text] of [
  [complaint,5,'Another story!'],[complaint,5,'Oh yes?'],[complaint,6,'The vases are on the sofa.'],
  [complaint,11,'she is not forgiven.'],[complaint,11,'he forgiven.'],
  [scooters,1,'They are $600-ish per week.'],[scooters,3,'Yes, yes, no.'],
  [scooters,3,'Yes, yes, yes?'],[scooters,4,'That sounds expensive.'],
  [exception,7,'to join us.'],[exception,9,'talk about musicians.'],[exception,11,'would he charge.']
 ]){
  const rows=cues(lines.with(i,text));
  assert.deepEqual(stories.windows(rows),[],text);
  assert.deepEqual([...stories.proposals(rows)],[],text);
 }
});
test('a different speaker, a pause or the previous subject cannot finish the question',()=>{
 const rows=cues(exception);
 for(const changed of [
  rows.map((r,i)=>({...r,speaker:i===rows.length-1?'guest':'host'})),
  rows.with(-1,{...rows.at(-1),start:rows.at(-1).start+.7}),
  cues(exception.with(3,'I listened yesterday.'))
 ])assert.deepEqual(stories.windows(changed),[]);
});
test('a repeated quote without a linked choice still needs a separate review of the master',async()=>{
 const rows=cues(['How much is a trip to the marina?','I checked the ferry prices.',
  'The ferry costs 2K-ish each.', 'The ferry is 2K for each passenger.',
  'Wait, for one passenger?', 'Yep, yep, yep!',"I'd rather sail there myself."]);
 const [window]=stories.windows(rows);
 assert.equal(window.kind,'unit-price');
 assert.equal([...stories.proposals(rows)][0].reviewOnly,true);
 assert.deepEqual((await develop(rows,window)).picks,[]);
 assert.deepEqual((await develop(rows,window,async()=>null)).picks,[]);
 const {picks}=await develop(rows,window,async(input,p)=>{
  assert.equal(input,rows);
  return {...p,kind:'dialogue-story'};
 });
 assert.deepEqual(picks.map(p=>p.kind),['dialogue-story']);
 assert.deepEqual(picks[0].captions,rows);
});
test('a less reliable second half of a quote stays subject to review',()=>{
 const rows=cues([scooters[0],'They are $600-ish','each.',...scooters.slice(2)]);
 for(const patch of [{quality:.69},{timing:'estimated'},{checkText:true},{uncertainSpeech:true}]){
  const changed=rows.with(2,{...rows[2],...patch});
  assert.deepEqual([...stories.proposals(changed)].map(p=>p.reviewOnly),[true]);
  assert.deepEqual(scan(changed,context),[]);
 }
});
test('a brief acknowledgement is still part of the safety check, including the original word data',()=>{
 for(const patch of [{private:true},{checkText:true},{cutSound:true},{text:'@hidden'}]){
  const rows=cues(complaint);
  Object.assign(rows[5].words[0],patch);
  assert.deepEqual([...stories.proposals(rows)],[]);
  assert.deepEqual(scan(rows,context),[]);
 }
});
test('split sentences cannot turn nearby private details into a public story',()=>{
 const rows=cues([...exception.slice(0,6),'My access code is','seven six three four.',...exception.slice(6)]);
 assert.deepEqual(stories.windows(rows),[]);
 assert.deepEqual(scan(rows,context),[]);
});
function interrupted(last='she forgiven.'){
 const rows=cues([...complaint.slice(0,5),"They are opening them by Emma Emma's desk.",
  'We think we and we have the parcels.',...complaint.slice(6,10),
  'Avery said they never received them, but',last]);
 for(const [i,j] of [[5,4],[5,5],[6,3],[11,0]])rows[i].words[j].checkText=true;
 return rows;
}
test('a repeated withdrawal can close on the original reaction after verified independent proof',async()=>{
 for(const rows of [interrupted(),interrupted("she's forgiven.")]){
  const before=structuredClone(rows),[window]=stories.windows(rows);
  assert.deepEqual(window,{start:rows[0].start,end:rows.at(-1).end,peak:rows[9].start,kind:'withdrawn-plan'});
  const {picks}=await develop(rows,window);
  assert.equal(picks.length,1);
  assert.equal(picks[0].kind,window.kind);
  assert.equal(picks[0].peak,window.peak);
  assert.deepEqual(picks[0].segments,[{start:rows[0].start,end:rows[4].end},{start:rows[7].start,end:rows[10].end}]);
  assert.deepEqual(picks[0].captions,[...rows.slice(0,5),...rows.slice(7,11)]);
  assert.equal(picks[0].replyEvidence,rows[10].text);
  const clip={...picks[0],autoGenerated:true,preset:'viral-streamer',layout:'blur',wideBackdrop:'ink',captionStyle:'claugh'};
  const edit=require('../lib/story-sequence').discovered(clip,context.source,clip.discovery);
  assert.deepEqual(edit.segments,picks[0].segments);
  assert.equal(edit.storyEdit.cuts,1);
  assert.equal(edit.storyEdit.turnAt,require('../public/cut-order').position(edit.segments,window.peak).elapsed);
  assert.deepEqual(rows,before);
 }
});
test('the shorter edit never hides uncertain facts, loss of proof, timing, privacy or a retraction',()=>{
 for(const change of [
  rows=>{rows[9].words[0].checkText=true;},
  rows=>{rows[11].words[3].checkText=true;},
  rows=>{rows[5].words[2].checkText=true;},
  rows=>{rows[5].words[4].estimated=true;},
  rows=>{rows[5].words[4].private=true;},
  rows=>{rows[6].words[3].cutSound=true;},
  rows=>{rows[6].locked=true;},
  rows=>{rows[6].chapterStart=true;},
  rows=>{rows[6].words[3].end=rows[6].end+1;},
  rows=>{rows[7]=cue('They are opening them.',7);},
  rows=>{rows[10]=cue("He's forgiven.",10);},
  rows=>{rows.push(cue('Just kidding!',rows.length));}
 ]){
  const rows=interrupted();
  change(rows);
  assert.deepEqual([...stories.proposals(rows)],[]);
  assert.deepEqual(scan(rows,context),[]);
 }
});
