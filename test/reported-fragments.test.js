'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const report=require('../lib/reported-story');
const {segment}=require('../lib/duration-transcript');

// Use the recognizer's actual cue splitter. Sentence boundaries, pauses and
// the display word limit need not coincide with an editorial beat.
const script=[
 'Leila Wong restored a theatre.',
 'And inside that theatre, she opened a small workshop for the local ballet company.',
 'A landlord kicked them out of the studio where they had been building props.',
 'So they bought a studio with room for their workshop.',
 'Our landlords hated us.', 'What changed?', 'We have no landlords.',
 'The next day began early.'
];
function rows(text=script){
 const words=text.join(' ').split(' ').map((text,i)=>({text,start:i*.3,end:i*.3+.24}));
 return segment(words,words.length*.3);
}
const replace=(i,text)=>rows(script.with(i,text));
test('a causal pair split by punctuation and display limits reunites only for selection',()=>{
 const input=rows(),original=structuredClone(input);
 const [pick,...others]=report.scan(input,{offset:120});
 assert.equal(others.length,0);
 assert.ok(pick);
 assert.equal(pick.start,input[0].start);
 assert.equal(pick.end,input.at(-2).end);
 assert.equal(pick.peak,input.at(-2).start);
 assert.equal(pick.viewerEvidence.context,script.slice(0,2).join(' '));
 assert.deepEqual(pick.narrative.report.link,['landlord']);
 const beats=pick.narrative.beats;
 assert.deepEqual(beats.map(b=>b.role),['setup','stakes','turn','question','response']);
 assert.equal(beats[1].start,input.find(r=>r.text.startsWith('A landlord')).start+120);
 assert.equal(beats[1].end,input.at(-5).end+120);
 assert.equal(beats.at(-1).end,input.at(-2).end+120);
 report.plan([pick],()=>input);
 assert.equal(pick.segments,undefined);
 assert.deepEqual(input,original);
});
test('one long grammatical sentence also works across display rows',()=>{
 const story=[script[0],'A landlord kicked them out of their old theatre after a dispute, so they purchased another theatre.',...script.slice(4)];
 const input=rows(story);
 const [pick]=report.scan(input);
 assert.equal(pick.start,0);
 assert.equal(pick.end,input.at(-2).end);
 assert.deepEqual(pick.narrative.report.link,['landlord']);
});
test('separate topics, narrators, sections or a disconnected lead cannot supply the cause',()=>{
 for(const [index,text] of [
  [3,'So they bought a truck to take tools to the workshop.'],
  [3,'So another company took over the studio and sold it.'],
  [3,'Meanwhile they used the studio to record an album.'],
  [2,'Their old supplier refused to sell them the studio.'],
  [0,'Leila Wong opened a hotel.']
 ])assert.deepEqual(report.scan(replace(index,text)),[],text);
 for(const patch of [{chapterStart:true},{chapterEnd:true},{manual:true},{blocked:true},{quality:.1},{language:'nl'}]){
  const input=rows();
  Object.assign(input.find(r=>r.text.startsWith('building')),patch);
  assert.deepEqual(report.scan(input),[],JSON.stringify(patch));
 }
 const input=rows();
 input.find(r=>r.text.startsWith('A landlord')).speaker='a';
 input.find(r=>r.text.startsWith('So they')).speaker='b';
 assert.deepEqual(report.scan(input),[]);
});
test('a pause in the cause, before the consequence or before the reply breaks the story',()=>{
 for(const marker of ['building','So they','Our landlords','We have']){
  const input=rows();
  const from=input.findIndex(r=>r.text.startsWith(marker));
  assert.ok(from>0);
  for(const row of input.slice(from)){
   row.start+=1.3;row.end+=1.3;
   for(const word of row.words){word.start+=1.3;word.end+=1.3}
  }
  assert.deepEqual(report.scan(input),[],marker);
 }
 // Display margins can hide a longer gap between the actual words.
 for(const marker of ['So they','Our landlords','We have']){
  const padded=rows(),from=padded.findIndex(r=>r.text.startsWith(marker));
  for(const row of padded.slice(from)){
   row.start+=1;row.end+=1;
   for(const word of row.words){word.start+=1;word.end+=1}
  }
  padded[from].start-=.18;
  assert.deepEqual(report.scan(padded),[],marker);
 }
});
test('no inferred ending, incomplete reply, repeated clause or correction',()=>{
 for(const input of [
  rows(script.slice(0,6)),rows([...script.slice(0,6),'We have no landlords because']),
  replace(6,'Not anymore.'),replace(7,'Except that was not true.'),replace(7,'We have no landlords!'),
  replace(3,'So they were kicked out of the studio where they had been building props.'),
  rows([...script.slice(0,3),script[2],...script.slice(3)]),
  rows([...script.slice(0,4),script[3],...script.slice(4)])
 ])assert.deepEqual(report.scan(input),[]);
 for(const flag of ['loopAdjusted','repetitionDetected']){
  const input=rows();
  input.find(r=>r.text.startsWith('building'))[flag]=true;
  assert.deepEqual(report.scan(input),[]);
 }
});
