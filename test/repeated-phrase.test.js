'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {repeated}=require('../lib/repeated-phrase');
const {alignStory}=require('../lib/alignment');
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
