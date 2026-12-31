'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {splitWords,transcript,segment}=require('../lib/duration-transcript');
const {timedWords,editCaption,spellingChecks,captionsFor,claughCaptions}=require('../lib/short-captions');
const {canAlign,refineWords}=require('../lib/alignment');
const {synchronize}=require('../lib/speech-parts');
const token=(sub,step,length=1,p=.97)=>({sub,step,length,p});
const spell=(...symbols)=>symbols.map((sub,i)=>token(sub,i));

test('only independently heard edge pairs may close a long pause around estimated words',()=>{
 const origin=13450,alphabet="....|ETAONIHSRDLUMWCFGYPBVK'XJQZ";
 const scores=new Float32Array(105*32);
 for(let i=0;i<105;i++)scores[i*32]=9;
 const spans=['So','how','do','this?'].map((text,i)=>{
  const at=[21,34,49,64][i],start=origin+at*.02;
  for(const [k,ch] of [...text.toUpperCase().replace('?','')+'|'].entries())scores[(at+k)*32+alphabet.indexOf(ch)]=25;
  return {text,start,end:start+.16};
 });
 const cue={start:origin,end:origin+2.1,language:'en',timing:'duration',words:spans.map((w,i)=>
  i===0||i===3?{text:w.text,start:origin+(i?1.68:.02),end:origin+(i?1.9:.3),estimated:true}:w)};
 const check=(row=cue,proposed=spans,logits=scores)=>refineWords(row,proposed,logits,origin);
 assert.deepEqual(check(),spans);
 assert.equal(cue.words[0].estimated,true);
 assert.equal(refineWords(cue,spans),undefined);
 assert.equal(check({...cue,beforeCut:origin+.2}),undefined);
 assert.equal(check({...cue,spokenUntil:origin+1.6}),undefined);
 assert.equal(canAlign({...cue,manual:true}),false);
 for(const change of [{estimated:false},{checkText:true},{start:origin+1.92}]){
  assert.equal(check({...cue,words:cue.words.with(3,{...cue.words[3],...change})}),undefined);
 }
 assert.equal(check(cue,spans.with(3,{...spans[3],estimated:true})),undefined);
 assert.equal(check(cue,spans.with(1,{...spans[1],start:origin+.77})),undefined);
 assert.equal(check(cue,spans.with(2,{...spans[2],start:origin+.6})),undefined);
 for(const t of [21,34,49,64]){
  const uncertain=scores.slice(),wrong=scores.slice();
  uncertain[t*32]=24.9;
  wrong[t*32+alphabet.indexOf('Z')]=35;
  assert.equal(check(cue,spans,uncertain),undefined);
  assert.equal(check(cue,spans,wrong),undefined);
 }
});

test('preserves a separate SentencePiece break, apostrophes, decimals and isolated price sign',()=>{
 const words=splitWords(spell('▁they',"'",'re','▁say','ing','▁','$','1','2',',','0','0','0','.','5','0','.','<|en|>'),3);
 assert.deepEqual(words.map(w=>w.text),["they're",'saying','$12,000.50.']);
 assert.equal(words[2].start,.56);
 assert.equal(words[2].end,1.28);
 assert.ok(timedWords(segment(words,3)[0]));
});
test('a trailing punctuation prediction after silence cannot turn the spoken word yellow again',()=>{
 const words=splitWords([token('▁W',1,4),token('ow',5,4),token('.',23,4,.02)],2.5);
 assert.deepEqual(words,[{text:'Wow.',start:.08,end:.72}]);
 const clip={...claughCaptions,hookEnabled:false,layout:'blur',preset:'viral-streamer',outputRatio:'9:16',
  start:0,end:2.5,captions:segment(words,2.5)};
 const {preview}=captionsFor(clip);
 assert.ok(preview.some(v=>v.to<=.72&&v.text.includes('00F4FF')));
 assert.ok(!preview.some(v=>v.to>.72&&v.text.includes('00F4FF')));
});
test('native timestamps stay nonoverlapping, short pauses are shared and a same-frame split is approximate',()=>{
 const words=splitWords([token('▁OK',0,0),token('▁then',0,2),token('.',3),token('▁Another',4,4)],.55);
 assert.deepEqual(words.slice(0,2).map(w=>[w.start,w.end,w.estimated]),[[0,.08,true],[.08,.16,true]]);
 assert.deepEqual(words[2],{text:'Another',start:.32,end:.55});
 const cues=segment(words,.55);
 assert.equal(cues.length,2);
 assert.equal(cues[0].end,cues[1].start);
 assert.ok(cues.every(c=>timedWords(c)));
 assert.throws(()=>splitWords([token('▁x',2),token('▁y',1)],1),/tijdcode/);
 assert.throws(()=>splitWords([token('▁bad',0,9)],1),/tijdcode/);
 assert.throws(()=>splitWords([token('▁bad',0,1,NaN)],1),/tijdcode/);
});
test('currency in a numbered ratio is prompted for review and never silently deleted',()=>{
 const words=splitWords(spell('▁$94','▁out','▁of','▁$99,','▁then','▁$500.'),3);
 assert.deepEqual(words.filter(w=>w.checkText).map(w=>w.text),['$94','$99,']);
 const cue=segment(words,3)[0];
 const corrected=editCaption(cue,'text','94 out of 99, then $500.');
 assert.ok(corrected.words.every(w=>!w.checkText));
 assert.equal(corrected.words[3].start,words[3].start);
 assert.equal(words[3].checkText,true);
});
test('weak subwords and unsupported audio are distinct from a measured onset',()=>{
 const raw=[token('▁h',1),token('ype',2,1,.34),token('▁boosters',3,2),token('▁here',5,2)];
 const signal=new Float32Array(16000);
 assert.deepEqual(transcript(raw,signal),{confidence:0,segments:[],needsRetry:true});
 signal.fill(.02,0,6400);
 const {segments,confidence}=transcript(raw,signal);
 assert.ok(confidence>0&&confidence<.8);
 const [row]=segments;
 assert.equal(row.timing,'duration');
 assert.equal(row.words[0].checkText,true);
 assert.equal(row.words[1].checkText,undefined);
 assert.equal(row.words[2].estimated,true);
 const fixed=editCaption(row,'text','height',0);
 assert.equal(fixed.words[0].checkText,undefined);
 assert.equal(fixed.words[0].start,row.words[0].start);
 assert.equal(fixed.words[2].estimated,true);
 assert.equal(row.words[0].checkText,true);
 const confirmed=editCaption(row,'checkText',false,0);
 assert.equal(confirmed.words[0].checkText,undefined);
 assert.equal(confirmed.manual,undefined);
 assert.equal(editCaption(confirmed,'checkText',false,0),null);
 assert.equal(editCaption(row,'checkText',true,1),null);
 assert.equal(editCaption(row,'checkText',false),null);
});
test('the review jump respects omitted material, cuts and the current montage order',()=>{
 const cues=[1,3,7].map(start=>({start,end:start+.5,text:'Word.',words:[{text:'Word.',start,end:start+.5,checkText:true}]}));
 const review=spellingChecks(cues,[{start:6,end:7.2},{start:1,end:3}]);
 assert.deepEqual(review.map(x=>x.i),[2,0]);
 assert.deepEqual(spellingChecks([{...cues[0],text:'Other.'}],[{start:0,end:5}]),[]);
});
test('acoustic refinement requires same-order words and bounded onset displacement, preserving spelling flags',async()=>{
 const row=segment(splitWords([token('▁Home',2,3,.44),token('▁now',6,2)],1),1)[0];
 const spans=[{text:'Home',start:.14,end:.41},{text:'now',start:.45,end:.58}];
 assert.equal(canAlign(row),true);
 assert.equal(canAlign({...row,manual:true}),false);
 assert.equal(canAlign({...row,language:'nl'}),false);
 assert.equal(refineWords(row,[...spans].reverse()),undefined);
 assert.equal(refineWords(row,spans.slice(1)),undefined);
 assert.equal(refineWords(row,[spans[0],{...spans[1],start:.82}]),undefined);
 assert.equal(refineWords(row,spans)[0].checkText,true);
 assert.equal(spans[0].checkText,undefined);
 const result=await synchronize([row],[{start:0,end:1}],async list=>list.map(c=>({...c,timing:'aligned',words:refineWords(c,spans)})),[]);
 assert.equal(result[0].timing,'aligned');
 assert.equal(result[0].words[0].checkText,true);
 assert.equal(row.timing,'duration');
});
