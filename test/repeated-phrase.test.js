'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {repeated,rapid}=require('../lib/repeated-phrase');
const {alignStory,locate}=require('../lib/alignment');
const alphabet="....|ETAONIHSRDLUMWCFGYPBVK'XJQZ";
const cue={start:5,end:5.7,text:'Get up!',words:[{text:'Get',start:5.08,end:5.3},{text:'up!',start:5.32,end:5.57}],
 language:'en',timing:'estimated'};
const after={text:'Look over here.',start:6.5,end:8,language:'en',timing:'estimated'};
function utterances(second='GET|UP|'){
 const s=new Float32Array(150*32);
 for(let i=0;i<150;i++)s[i*32]=9;
 for(const [a,text] of [[4,'GET|UP|'],[42,second]]){
  for(const [j,l] of [...text].entries())s[32*(a+3*j)+alphabet.indexOf(l)]=24;
 }
 return s;
}
test('a repeated phrase must be independently present twice in the unconstrained acoustic path',()=>{
 const r=repeated(cue,after,utterances(),5,alphabet);
 assert.equal(r.text,cue.text);
 assert.equal(r.start,5.84);
 assert.equal(r.words[1].start,6.08);
 assert.ok(r.end<after.start&&r.recovered&&r.checkBeforeUse&&r.spokenRepeat);
});
test('do not complete a truncated or weak repetition, a soundalike, an existing cue or an edit',()=>{
 const weak=utterances();weak[42*32+alphabet.indexOf('G')]=9.2;
 for(const s of [weak,utterances(''),utterances('GET|UP'),utterances('GET|IT|'),utterances('GOT|UP|')])
  assert.equal(repeated(cue,after,s,5,alphabet),undefined);
 for(const patch of [{manual:true},{recovered:true},{language:'nl'},{chapterEnd:true},{text:'Again!'}])
  assert.equal(repeated({...cue,...patch},after,utterances(),5,alphabet),undefined);
 for(const patch of [{start:6.04},{text:'Get up! Please.'},{manual:true},{chapterStart:true},{start:12}])
  assert.equal(repeated(cue,{...after,...patch},utterances(),5,alphabet),undefined);
});
test('recover one editable timing row from existing logits, no second inference required',async()=>{
 let runs=0;
 const match=async (rows,samples,offset,signal,single,inspect)=>{
  runs++;
  inspect(rows[0],cue.words,utterances(),5);
  return [{...rows[0],words:cue.words,timing:'aligned'},rows[1]];
 };
 const cues=await alignStory([cue,after],new Float32Array(48000),5,undefined,false,match);
 assert.deepEqual(cues.map(c=>c.text),['Get up!','Get up!','Look over here.']);
 assert.ok(cues[1].start>cues[0].end&&cues[1].end<cues[2].start);
 assert.equal(runs,1);
});
const fast={start:5,end:7.7,text:'Go left go left go left go left. Next one.',language:'en',timing:'estimated'};
function sequence(n,weak=false,rewrite='GOLEFT'){
 const scores=new Float32Array(155*32);
 for(let i=0;i<155;i++)scores[i*32]=9;
 const input='GOLEFT'.repeat(3)+rewrite+'GOLEFT'.repeat(n-4)+'|NEXT|ONE|';
 for(const [j,l] of [...input].entries())
  scores[32*(4+2*j)+alphabet.indexOf(l)]=weak&&j===20?9.2:24;
 return scores;
}
test('recover dropped repetitions inside a rapid sentence with independent word transitions',async()=>{
 for(const n of [5,6]){
  const scores=sequence(n);
  const match=async(rows,pcm,offset,signal,single,inspect)=>{
   const words=locate(rows[0],scores,5);
   inspect(rows[0],words,scores,5);
   return [{...rows[0],words,timing:'aligned'},rows[1]];
  };
  const [out]=await alignStory([fast,{...after,start:7.8}],new Float32Array(48000),5,undefined,false,match);
  assert.ok(out.spokenRepeat&&out.checkBeforeUse);
  assert.equal(out.words.length,n*2+2);
  assert.equal(out.text,out.words.map(w=>w.text).join(' '));
  assert.equal(out.spokenUntil,undefined);
  assert.equal(out.words[2*n-1].text,'left.');
  for(let i=0;i<n;i++)assert.ok(Math.abs(out.words[i*2+1].start-(5.16+i*.24))<.021);
 }
});
test('keep the first pass when counts agree, a speaker changes words or acoustic proof is missing',()=>{
 for(const scores of [sequence(4),sequence(7),sequence(5,true),sequence(6,false,'GORIGHT'),sequence(5,false,'NOLEFT'),
                      sequence(4,false,'GOLEFTGOLESS')]){
  assert.equal(rapid(fast,locate(fast,scores,5),scores,5,alphabet,locate),undefined);
 }
 const scores=sequence(6),words=locate(fast,scores,5);
 for(const skip of [{manual:true},{timing:'native'},{beforeCut:5},{language:'nl'},{loopAdjusted:true},{repetitionDetected:true}])
  assert.equal(rapid({...fast,...skip},words,scores,5,alphabet,locate),undefined);
 assert.equal(rapid(fast,words,scores,5,alphabet,()=>undefined),undefined);
});
