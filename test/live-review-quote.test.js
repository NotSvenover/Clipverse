'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {candidates,present,shelf}=require('../lib/live-review');

function line(start,end,text,extras={}){
 const terms=text.split(' '),at=i=>start+(end-start)*i/terms.length;
 const words=terms.map((text,i)=>({text,start:at(i),end:at(i+1)}));
 return {start,end,text,timing:'duration',words,quality:.9,...extras};
}
const setup=line(1,6,'The museum just hung my landscape in the hallway.');
const reply=line(6,10,'No way, the whole painting is upside down!');
const input={lines:[setup,reply],duration:20,from:6};
const card=Object.freeze({sourceId:'one',start:.65,end:10.35,peak:6,rank:45,
 reason:'Verraste reactie',quote:setup.text});
const source=transcript=>({id:'one',transcript});

test('a shared cue boundary belongs to the new speaker in fresh and saved reviews',()=>{
 const [hint]=candidates(input),legacy=present(card,source(input.lines));
 for(const item of [hint,legacy]){
  assert.equal(item.quote,reply.text);
  assert.equal(item.quoteStatus,'automatic');
  assert.equal(item.reason,card.reason);
 }
 assert.equal(card.quote,setup.text);
 assert.deepEqual(present(legacy,source(input.lines)),legacy);
 const edited={...reply,manual:true};
 const manual=present(card,source([setup,edited]));
 assert.equal(manual.quoteStatus,'manual');
 assert.equal(manual.quote,reply.text);
});

test('an estimated live pass can score highly without proving the words or the reaction',()=>{
 const lines=input.lines.map(l=>({...l,timing:'estimated',quality:1}));
 const [hint]=candidates({...input,lines,breaks:[{confirmed:true,start:14,end:20}]});
 for(const item of [hint,present(card,source(lines))]){
  assert.equal(item.quote,'');
  assert.equal(item.quoteStatus,'check');
  assert.equal(item.reason,'Reactie controleren');
  for(const key of ['start','end','peak','rank'])assert.equal(item[key],card[key]);
 }
 assert.deepEqual(candidates({...input,lines,breaks:[{confirmed:true,start:8,end:12}]}),[]);
 const [sound]=candidates({...input,lines,hits:[{time:6,score:.8}]});
 assert.equal(sound.reason,'Mogelijk gelach');
 assert.equal(sound.quoteStatus,'check');
 assert.equal(sound.quote,'');
});

test('a gap, competing voices or an unavailable transcript never reuse a stale quotation',()=>{
 const absent={...reply,start:7};
 for(const s of [undefined,{},source([]),{...source(input.lines),id:'other'},
   source([setup,absent]),source([setup,{...reply,start:5.9},reply]),
   source([setup,{...reply,end:13}]),source([null,{text:'Unplaced words'}])]){
  const result=present(card,s);
  assert.equal(result.quoteStatus,'check');
  assert.equal(result.quote,'');
 }
});

test('low quality, unchecked words and damaged timecodes need listening even on the right line',()=>{
 const patched=change=>reply.words.map((word,i)=>i===1?{...word,...change}:word);
 for(const patch of [{quality:.3},{quality:null},{quality:undefined},{timing:undefined},
   {words:undefined},{words:patched({estimated:true})},{words:patched({checkText:true})},
   {words:patched({text:'different'})},{words:patched({start:0})},
   {loopAdjusted:true},{repetitionDetected:true},{blocked:true},
   {manual:true,timing:'estimated'},{timing:'aligned'}]){
  const result=present(card,source([setup,{...reply,...patch}]));
  assert.equal(result.quoteStatus,'check',JSON.stringify(patch));
  assert.equal(result.quote,'');
 }
});

test('a recovered pending hint is checked before it is saved, without rewriting the transcript',()=>{
 const writes=[];
 const db={exec:()=>{}};
 const store=shelf({db,all:()=>[],save:(kind,row)=>writes.push({kind,row})});
 const transcript=[setup,{...reply,timing:'estimated'}];
 const s={...source(transcript),creator:'Example',file:__filename,liveWindow:{start:10,captureId:'capture'}};
 store.collect(s,[card]);
 const review=writes.find(entry=>entry.kind==='live-review').row;
 assert.equal(review.position,16);
 assert.equal(review.quoteStatus,'check');
 assert.equal(review.quote,'');
 assert.equal(s.transcript,transcript);
 assert.equal(s.transcript[1].text,reply.text);
});

test('a clean reaction cannot expose a code split across the edge of a review',()=>{
 const lines=[line(.1,.8,'What is the delivery code?'),line(1,1.5,'one two'),
  line(1.5,2,'three four'),line(2,6,setup.text),reply];
 const [fresh]=candidates({...input,lines});
 const legacy=present(card,source(lines));
 const stale=present({...card,quote:'My delivery code is one two three four.'});
 for(const item of [fresh,legacy,present(legacy),stale]){
  assert.equal(item.sensitive,true);
  assert.equal(item.privacyReview.kind,'code');
  assert.equal(item.quoteStatus,'check');
  assert.equal(item.quote,'');
  assert.doesNotMatch(JSON.stringify(item),/one two|three four|painting/);
 }
});

test('a disclosure label outside the cut can belong to a word inside it, but a disjoint risk stays out',()=>{
 const parts=[line(.1,.3,'What is the delivery code?'),line(.3,.5,'one two'),
  line(.5,1,'three four'),setup,reply];
 const crossing=present(card,source(parts));
 assert.equal(crossing.privacyReview.kind,'code');
 assert.equal(crossing.quote,'');
 const [fresh]=candidates({...input,transcript:parts});
 assert.equal(fresh.start,card.start);
 assert.equal(fresh.privacyReview.kind,'code');
 assert.equal(fresh.quote,'');
 const disjoint=present({...card,start:1},source(parts));
 assert.equal(disjoint.quote,reply.text);
 assert.equal(disjoint.sensitive,undefined);
 assert.equal(present({...card,missing:true},source(input.lines)).quote,'');
});
