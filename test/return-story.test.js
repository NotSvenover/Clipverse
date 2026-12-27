'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {scan}=require('../lib/return-story'),narrative=require('../lib/narrative');
const {privacyRisks,markPrivacy,protectQuote}=require('../lib/privacy-cues');
const live=require('../lib/live-review');

function cue(start,end,text){
 const pieces=text.split(' '),step=(end-start-.05)/pieces.length;
 return {text,start,end,language:'en',quality:.91,timing:'duration',
  words:pieces.map((text,i)=>({text,start:start+i*step,end:start+(i+1)*step}))};
}
const scene=()=>[
 cue(.1,1.3,'Great weather today.'),
 cue(1.5,4.2,'We were making a movie with my old camera.'),
 cue(4.3,7.1,'The camera started making a strange noise.'),
 cue(7.5,9.7,'We spent twenty minutes adjusting the focus.'),
 cue(10.2,12.3,'We thought it was finally fixed.'),
 cue(12.8,14.4,'Then we hit record.'),
 cue(14.5,16.7,'All of a sudden.'),
 cue(19,22,'The same noise came back again.'),
 cue(22,25,'I heard it for another ten minutes.'),
 cue(25.2,28,'So the director had to change the whole scene.'),
 cue(28,29.3,'Because nobody could hear'),
 cue(29.3,30.5,'our two actors.'),
 cue(31,35.8,'Next question from chat.')
];
const change=(rows,i,replace)=>{
 const {start,end}=rows[i];
 rows[i]=cue(start,end,replace);
 return rows;
};
test('recurring problem with no audience, shout or speaker switch keeps the silence, cause and complete answer',()=>{
 const rows=scene(),copy=structuredClone(rows);
 const selected=scan(rows,36,{offset:150});
 assert.equal(selected.length,1);
 const [p]=selected;
 assert.equal(p.peak,19);assert(p.start>1.3&&p.start<=1.5&&p.end>=30.5&&p.end<31);
 assert.equal(p.checkBeforeUse,true);
 assert.deepEqual(p.narrative.beats.map(b=>b.role),['setup','turn','response','closing']);
 assert.deepEqual(p.narrative.gaps,[{start:166.7,end:169,kind:'unknown'}]);
 assert.equal(p.narrative.beats[1].start,169);
 assert.deepEqual(rows,copy);
 assert.deepEqual(narrative.scan(rows,36,{offset:150,sequenceRows:rows}).filter(x=>x.narrative?.sequence==='reported-return'),selected);
 assert(!narrative.scan(rows,36).some(x=>x.narrative?.sequence==='reported-return'));
});
test('same subject can return after an apparent departure with no question or joke',()=>{
 const rows=scene();
 change(rows,1,'I was carrying our food past the fountain.');
 change(rows,2,'A seagull swooped down on my sandwich.');
 change(rows,3,'I hid the bag for a few minutes.');
 change(rows,4,'Eventually they left.');
 change(rows,7,'The same seagull is on my sandwich.');
 change(rows,8,'They were coming back every ten minutes.');
 change(rows,9,'So my friend opened his spare umbrella.');
 change(rows,10,'Because the seagull started');
 change(rows,11,'diving towards us.');
 assert.equal(scan(rows,36).length,1);
});
test('topic switches, advertisements, false alarms, speculation and an incomplete ending stay out',()=>{
 for(const [i,t] of [
  [5,'Next round.'],[6,'Our sponsor.'],[6,'Use my promo code.'],
  [7,'It never came back again.'],[7,'Maybe it came back.'],[7,'A different person enters the room.'],
  [7,'Would it come back again?'],[7,'I came back home.'],[7,'I made that up.'],
  [4,'I saw a yellow flower.'],[11,'the actors and']
 ])assert.equal(scan(change(scene(),i,t),36).length,0,t);
 const counter=change(scene(),7,'We kept using the same camera.');
 change(counter,8,'They never came back again.');
 assert.equal(scan(counter,36).length,0);
 const rows=scene();assert.equal(scan(rows.slice(0,9),36).length,0);
 assert.equal(scan(rows.slice(0,-1),30.6,{openEnd:true}).length,0);
 assert.equal(scan(rows,36,{blocked:r=>r.start===16||r.start===14.5}).length,0);
 assert.equal(scan(rows,36,{offset:-1}).length,0);
});
test('no automatic bridges across chapters, disconnected rows, unsafe audio or manual edits',()=>{
 for(const patch of [{chapterStart:true},{chapterEnd:true},{manual:true},{repetitionDetected:true},{timing:'estimated'},{quality:.4},{words:[]},{words:'bad'},{words:[null]},{words:[{text:'Wait',manual:true}]},{sensitive:true},{text:''},{end:14},{start:NaN}]){
  const rows=scene();Object.assign(rows[6],patch);assert.equal(scan(rows,36).length,0,JSON.stringify(patch));
 }
 assert.equal(scan(change(scene(),6,'Contact my phone number.'),36).length,0);
 const jump=scene();jump[7].start=21;assert(!scan(jump,36,{live:true}).length);
});
test('real-time phrases may only prompt review, honour the new region, known breaks and overlapping peaks',()=>{
 const rows=scene().map(({start,end,text})=>({start,end,text,timing:'estimated'}));
 const args={lines:rows,from:10,duration:36,hits:[{time:19,score:.7}]};
 assert.equal(scan(rows,36).length,0);
 const hints=live.candidates(args);
 assert.equal(hints.length,1);assert(hints[0].start<2&&hints[0].end>=30.5);
 assert.equal(hints[0].reason,'Verhaal met een terugkeer');assert.equal(hints[0].quote,'');
 assert.equal(live.candidates({...args,from:20}).length,0);
 assert.equal(live.candidates({...args,breaks:[{start:15,end:18,confirmed:true}]}).length,0);
});
test('private home discovery can cross cues without stating an address or disclosing the story on a card',()=>{
 const rows=scene();change(rows,2,"Someone found my parents' house");change(rows,3,'online after twenty minutes of looking.');
 change(rows,7,'The same camera came back again.');
 assert.equal(privacyRisks(rows)[0].kind,'flagged');
 const [p]=scan(rows,36);
 assert(!JSON.stringify(p).includes('camera'));assert(!JSON.stringify(p).includes('parents'));
 const [card]=live.candidates({lines:rows,duration:36,from:0});
 assert.equal(card.sensitive,true);assert.equal(card.quote,'');
 const clip={...p,autoGenerated:true,title:'Possible private location'};
 markPrivacy(clip,rows);
 assert.equal(clip.sensitive,true);assert.equal(clip.hookEnabled,false);
 assert.equal(protectQuote({start:0,end:1,quote:'Safe'},rows).quote,'Safe');
 assert.equal(privacyRisks([{text:'Ze hebben mijn huis online gevonden.'}]).length,1);
 assert.equal(privacyRisks([{text:'My friend found his family home online.'}]).length,1);
 for(const text of ['He bought his house online.','I found a house online.','Our home was quiet after school.','They played a game online.','I will bring it back.']){
  assert.deepEqual(privacyRisks([{text}]),[],text);
 }
});
