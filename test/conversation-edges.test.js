'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {index}=require('../lib/conversation-edges');
const {scan}=require('../lib/narrative');
const {tracker}=require('../lib/selection-trace');
function line(start,text,d=1.6){
 const tokens=text.split(' '),step=d/tokens.length;
 return {text,start,end:start+d,timing:'aligned',language:'en',quality:.96,
  words:tokens.map((text,i)=>({text,start:start+i*step,end:start+(i+.85)*step}))};
}
function sample(){
 return ['The first one is velvet.','Yeah, what’s the other?','It is denim.','Oh my, that changes everything!',
  'The prize is already gone.','Why would I ever do that?','Wait, what’s so funny?',
  'I think you are finally','exhausted.','Yeah, I am exhausted.','A stranger joined us.'].map((t,i)=>line(i*2,t));
}
const byPeak=(rows,opts={})=>scan(rows,25,{sequenceRows:rows,...opts}).find(p=>p.peak===4);
const tail=rows=>index(rows,()=>false).answer(rows,5,rows.length-1);
const prior=rows=>index(rows,()=>false).origin(rows,1);

test('the first option and the confirmed explanation remain in the measured clip',()=>{
 const rows=sample(),copy=structuredClone(rows);
 const p=byPeak(rows,{offset:180});
 assert.ok(p);
 assert.equal(p.start,0);
 assert.ok(Math.abs(p.end-19.9)<1e-6);
 assert.equal(p.viewerEvidence.context,rows[0].text);
 assert.equal(p.viewerEvidence.curiosity,rows[1].text);
 assert.equal(p.replyEvidence,rows[9].text);
 assert.equal(p.narrative.leadLimit,0);
 assert.deepEqual(p.narrative.dependencies,{priorChoice:true,reply:true});
 for(const [role,onset] of [['lead',0],['setup',2],['turn',4],['response',6],['callback',14],['closing',18]]){
  assert.ok(p.narrative.beats.some(b=>b.role===role&&b.start===onset+180),role);
 }
 assert.equal(p.checkBeforeUse,true);
 assert.deepEqual(rows,copy);
});
test('a summary without original timings never forces new edges in preview or humor mode',()=>{
 const p=byPeak(sample(),{sequenceRows:undefined});
 assert.ok(p.start>1.5&&p.end<12.1);
 assert.equal(p.narrative.dependencies,undefined);
});
test('an unresolved other requires a new lead and a trace reason with no raw speech',()=>{
 const rows=sample(),job={};rows[0]=line(0,'The package is waiting.');
 assert.equal(byPeak(rows,{trace:tracker(job)}),undefined);
 assert.ok(job.selectionTrace.events.some(e=>e.reason==='missing_context'&&e.status==='deferred'));
 assert.doesNotMatch(JSON.stringify(job.selectionTrace),/waiting|velvet|denim|other/);
 assert.equal(byPeak(rows.slice(1)),undefined);
 for(const s of ['One is that.','The first is mine.','The first one is it.','One is the other.']){
  const lines=sample();lines[0]=line(0,s);assert.equal(prior(lines),-1,s);
 }
});
test('an explicit option in a different topic, an unsafe turn or a guessed word cannot establish context',()=>{
 for(const delta of [{manual:true},{sensitive:true},{loopAdjusted:true},{blocked:true},{repetitionDetected:true},{timing:'estimated'},
  {sparse:true},{uncertainSpeech:true},{language:'nl'},{quality:.72},{quality:NaN},{chapterEnd:true},{privacyReview:true}]){
  const rows=sample();Object.assign(rows[0],delta);assert.equal(prior(rows),-1,JSON.stringify(delta));
 }
 const rows=sample();rows[0].words[1].estimated=true;
 assert.equal(prior(rows),-1);
 rows[0]=line(0,'Next round, one is scarlet.');assert.equal(prior(rows),-1);
 rows[0]=line(0,'One is scarlet.',.4);assert.equal(prior(rows),-1);
 rows[0]=line(0,'The first one is velvet.');
 rows[1].chapterStart=true;assert.equal(prior(rows),-1);
});
test('a filtered-out row in the raw clock is never bridged, even when it lasts less than a second',()=>{
 const rows=sample(),hidden={...line(1.7,'Details.',.2),sensitive:true};
 assert.equal(byPeak(rows,{sequenceRows:[...rows,hidden]}),undefined);
 const p=byPeak(rows,{sequenceRows:[...rows,{...line(17.65,'Details.',.2),blocked:true}]});
 assert.equal(p.narrative.dependencies.reply,false);
 assert.ok(p.end<=12);
});
test('confirmation and contradiction are both valid replies, without inferring which occurred',()=>{
 const rows=sample();
 rows[7]=line(14,'You look furious.');rows[7].speaker='a';
 rows[8]=line(16,'No, I am not furious.');rows[8].speaker='b';
 assert.deepEqual(tail(rows),{last:8,answer:7});
 rows[8].speaker='a';assert.equal(tail(rows),undefined);
 rows[8]=line(16,'No, I feel fantastic.');assert.equal(tail(rows),undefined);
 rows[8]=line(16,'I feel furious?');assert.equal(tail(rows),undefined);
 rows[8]=line(16,'I feel furious, but');assert.equal(tail(rows),undefined);
});
test('a distinct new question, a mere echo, an unrelated answer and a partial reply cannot extend the cut',()=>{
 for(const [index,text] of [[6,'What about tomorrow?'],[7,'I think we might be'],[8,'just going right.'],
  [9,'Exhausted.'],[9,'I am going right now.'],[9,'I am really very tired.']]){
  const rows=sample();rows[index]=line(index*2,text);assert.equal(tail(rows),undefined,text);
 }
 const rows=sample();assert.equal(tail(rows.slice(0,9)),undefined);
 assert.equal(index(rows,()=>false).answer(rows,5,8),undefined);
 rows[5]=line(10,'An ordinary closing statement.');assert.equal(tail(rows),undefined);
});
test('no change crosses a chapter, a topic switch, an omitted word or a protected interval',()=>{
 for(const j of [5,6,7,8,9]){
  for(const key of ['privacyReview','blocked','manual','sensitive','uncertainSpeech']){
   const rows=sample();rows[j][key]=true;assert.equal(tail(rows),undefined);
  }
  const lines=sample();lines[j].words[0].manual=true;assert.equal(tail(lines),undefined);
  assert.equal(index(sample(),r=>r.start===j*2).answer(sample(),5,10),undefined);
 }
 for(const i of [6,7,8,9]){
  const rows=sample();rows[i].chapterStart=true;assert.equal(tail(rows),undefined);
 }
 const rows=sample();rows[7]=line(14,'By the way, you are finally');assert.equal(tail(rows),undefined);
 rows[7]=line(14,'I think you are finally');rows[8].words[0].start+=3;assert.equal(tail(rows),undefined);
});
test('a reply may directly answer the closing question and does not need a bridge question',()=>{
 const rows=sample();rows[6]=line(12,'You are nervous.');rows[7]=line(14,'I was nervous!');
 assert.deepEqual(tail(rows),{last:7,answer:6});
 rows[7]=line(14,'I was nervous about it.',3);
 assert.equal(tail(rows),undefined);
});
test('unresolved live edges are deferred until the response and hold are available',()=>{
 const rows=sample().slice(0,10),job={};
 assert.ok(!scan(rows,20,{openEnd:true,trace:tracker(job),sequenceRows:rows}).some(p=>p.peak===4));
 assert.ok(job.selectionTrace.events.some(e=>e.reason==='awaiting_tail'));
});

test('a shared day or topic is not an admission of the same state',()=>{
 for(const [claim,reply] of [
  ['You look happy today.','I am furious today.'],
  ['You are worried about the finals.','I am excited for the finals.'],
  ['You sound angry.','I am exhausted because you sound angry.'],
  ['You are probably excited.','I am probably nervous.'],
  ['You look so ready today.','I am bro, I am confident today.']
 ]){
  const rows=sample();rows[6]=line(12,claim);rows[7]=line(14,reply);
  assert.equal(tail(rows),undefined,claim+' / '+reply);
 }
 const rows=sample();rows[6]=line(12,'You are so shocked.');rows[7]=line(14,'I am bro, I am shocked by that.');
 assert.deepEqual(tail(rows),{last:7,answer:6});
});
test('a hidden source turn can overlap multiple visible rows or be just inside the hold',()=>{
 const rows=sample().map(r=>line(r.start+1,r.text));
 const malformed=[null,{start:1,end:NaN}];
 for(const input of [...malformed.map(x=>[...rows,x]),{length:1}]){
  assert.deepEqual(scan(rows,25,{sequenceRows:input}).filter(p=>p.peak===5),[]);
 }
 const hidden={...line(0,'Omitted.',5),sensitive:true};
 const quick=line(.65,'Yes.',.12);
 const check=raw=>scan(rows,25,{sequenceRows:[...rows,...raw]}).find(p=>p.peak===5);
 assert.equal(check([hidden,quick]),undefined);
 const p=check([{...hidden,end:.96},{...hidden,start:20.67,end:20.9}]);
 assert.equal(p.start,.96);
 assert.equal(p.end,20.67);
 assert.ok(p.narrative.dependencies.reply);
});

function compared(){
 const rows=[line(0,"finishing up But we don't know what the",2),line(2,'other options sound like.',1.2)];
 // A brief new turn occurs halfway through the first recogniser cue.
 rows[0].words[1].end=.33;
 return [...rows,...sample().map((c,j)=>line(3.2+j*2,c.text))];
}
const preceding=(rows,i=2,choice=true)=>index(rows,()=>false).premise(rows,i,choice);
test('a measured mid-cue question can supply the missing premise without the previous sentence',()=>{
 const rows=compared(),copy=structuredClone(rows);
 const result=scan(rows,28,{sequenceRows:rows,offset:90}).filter(p=>p.peak===7.2);
 assert.equal(result.length,1);
 const p=result[0];
 assert.equal(p.start,.4);
 assert.equal(p.viewerEvidence.context,"But we don't know what the other options sound like. The first one is velvet.");
 assert.equal(p.narrative.beats[0].start,90.5);
 assert.equal(p.narrative.tight.start,93.2);
 assert.equal(p.narrative.tight.end,p.end+90);
 assert.equal(p.narrative.leadLimit,0);
 assert.equal(p.checkBeforeUse,true);
 assert.deepEqual(rows,copy);
});
test('a choice prompt may also be one complete question without a prefixed filler',()=>{
 for(const t of ['What do the other choices cost?','Do you know what the other one looks like?']){
  const rows=[line(1,t),line(3,'The first one is velvet.'),line(5,'What is the other?')];
  assert.equal(preceding(rows,1).text,t);
  assert.equal(preceding(rows,1,false),undefined);
 }
});
test('a missing breath, guessed word, hidden speaker, topic boundary or unrelated comparison cannot add a lead',()=>{
 for(const change of [r=>r[0].words[1].end=.49,r=>r[0].words[4].checkText=true,r=>r[1].words[1].manual=true,
  r=>r[0].sensitive=true,r=>r[1].chapterStart=true,r=>r[1].chapterEnd=true,r=>r[0].privacyReview=true,
  r=>r[1].timing='estimated',r=>{r[0].speaker=1;r[1].speaker=2;},r=>r[1]=line(2,'other team sounds like.',1.2),
  r=>r[0]=line(0,'The sponsors asked about the',2)]){
  const rows=compared();change(rows);assert.equal(preceding(rows),undefined,String(change));
 }
 const rows=compared(),raw=[...rows,line(1.7,'Hidden.',.2)];
 assert.equal(index(raw,()=>false).premise(rows,2,true),undefined);
});
test('a split naming question retains the attempted name only with measured, same-turn evidence',()=>{
 const rows=[line(1,'Is that a synthesizer?'),line(2.7,'Uh, what is it called again?')];
 const left=structuredClone(rows);
 left[0].words[0].checkText=true;
 assert.equal(preceding(left,1,false).text,rows[0].text);
 for(const change of [r=>r[0].words.at(-1).checkText=true,r=>r[1].words[1].checkText=true,
  r=>r[0].language='nl',r=>{r[0].speaker='a';r[1].speaker='b';},r=>r[1].chapterStart=true,
  r=>r[0]=line(1,'Is this ready?'),r=>r[1]=line(4,'Um what is this called?'),
  r=>r[1]=line(2.7,'What is it called?'),r=>r[1]=line(2.7,'Um how much does it cost?')]){
  const trial=structuredClone(rows);change(trial);
  assert.equal(preceding(trial,1,false),undefined,String(change));
 }
});

function choiceRows(){
 return [line(0,'Your turn.'),line(2,"I'll choose a door."),line(4,'What does it say?'),line(6,'Trade a ticket.'),
  line(8,'Who will you choose?'),line(10,'I am thinking.'),line(12,'Give me a second.'),
  line(14,'Pick that camera.',1),line(17,'Wait a minute.',.6),line(18,'That camera?',.75),
  line(19,'You wanted the camera, right?',1.6),line(21,'Why would you do that?',2),line(24,'Next round!')];
}
test('a later echo plus a distinct preference can resolve a named decision without an earlier spelling',()=>{
 const rows=choiceRows(),snapshot=structuredClone(rows);
 const [p]=scan(rows,28,{sequenceRows:rows,offset:16});
 assert.ok(p); assert.equal(p.peak,14);
 assert.equal(p.narrative.beats.find(x=>x.role==='decision').start,30);
 assert.ok(p.narrative.warnings.some(w=>w.includes('later herhaald')));
 assert.ok(p.end>=23&&p.end<=24);
 assert.deepEqual(rows,snapshot);
 assert.ok(!scan(rows,28).some(p=>p.peak===14));
});
test('a question alone, a chant, guessed or blocked words and contradictory objects cannot confirm a choice',()=>{
 for(const edit of [
  a=>a[9]=line(18,'That camera!',.75),a=>a[10]=line(19,'That camera?'),
  a=>a[9]=line(18,'That backpack?',.75),a=>a[8]=line(17,'No, not that.',.6),
  a=>a[10]=line(19,'You wanted the jacket, right?'),a=>a[7].manual=true,
  a=>a[8].chapterEnd=true,a=>a[9].words[1].estimated=true,a=>a[10].privacyReview=true,
  a=>a[8].sparse=true,a=>a[8].start=14.9,a=>a[7]=line(14,'Choose that thing.',1),
  a=>a[7]=line(14,'Take that camera?',1),a=>a[8]=line(17.6,'Wait.',.3)
 ]){
  const rows=choiceRows();edit(rows);
  const proof=index(rows,()=>false);
  assert.ok(!proof.confirmedChoice(rows,7,11),String(edit));
 }
 const short=choiceRows(),hidden=short.slice();hidden.splice(8,0,line(16,'Next player!',.65));
 assert.ok(!index(hidden,()=>false).confirmedChoice(short,7,11));
});
function handoff(){
 return [line(0,'Going for a free turn?',1),line(1.1,'Good luck!',.6),line(2,'Make it a surprise.',1),
  line(5,'You chose a box.'),line(7,'A camera.',1),line(8,'No camera in there!',1),
  line(10,'I lost mine.',1),line(12,'Let me get this one.',1),line(13,'Yeah, man.',.6),
  line(14.8,'Good work.',1),line(16,'Next round.')];
}
test('retain a linked attempt and a short answer without consuming the next turn',()=>{
 const rows=handoff(),levels=Array(20).fill(.08);
 const [p]=scan(rows,20,{sequenceRows:rows,levels});
 assert.equal(p.start,0);
 assert.equal(p.end,14.8);
 assert.ok(p.narrative.beats.some(b=>b.role==='audio-gap'));
 assert.ok(p.narrative.warnings.some(w=>w.includes('antwoord')));
 const [quiet]=scan(rows,20,{sequenceRows:rows});
 assert.ok(quiet.end>=13.6&&quiet.end<14.8);
 assert.ok(!quiet.narrative.beats.some(b=>b.role==='audio-gap'));
});
test('a filler, unrelated dialogue and an omitted boundary never extend the attempt or reply',()=>{
 const original=handoff(),edges=index(original,()=>false);
 assert.equal(edges.strategy(original,2),0);
 assert.ok(edges.acknowledgement(original,8));
 for(const update of [a=>a[8].blocked=true,a=>a[8].manual=true,a=>a[7].speaker=a[8].speaker=3,
  a=>a[8]=line(13,'Yeah, a new topic.',.6),a=>a[8]=line(13,'Yeah, man?',.6),
  a=>a[7]=line(12,'I need it.',1),a=>a[8]=line(13.75,'No, man.',.6)]){
  const rows=handoff();update(rows);
  assert.ok(!index(rows,()=>false).acknowledgement(rows,8));
 }
 const blocked=handoff();blocked[1].chapterStart=true;
 assert.equal(index(blocked,()=>false).strategy(blocked,2),undefined);
});
test('unlisted source speech caps the padding after a brief acknowledgement',()=>{
 const rows=handoff(),source=rows.slice();
 source.splice(9,0,{...line(13.71,'Do not include this.',.45),privacyReview:true});
 const [p]=scan(rows,20,{sequenceRows:source,levels:Array(20).fill(.07)});
 assert.equal(p.end,13.71);
 assert.ok(!p.narrative.beats.some(b=>b.role==='audio-gap'));
});
