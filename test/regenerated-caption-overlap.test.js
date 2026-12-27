'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {captionsFor,editCaption,regeneratedCaptions,spellingChecks,timedWords}=require('../lib/short-captions');

const word=(text,start,end)=>({text,start,end});
const line=(text,start,end,extra={})=>({text,start,end,...extra});
const cue=(...words)=>line(words.map(w=>w.text).join(' '),words[0].start,words.at(-1).end,{words,timing:'duration'});
const saved=line('We went',0,1,{manual:true,speaker:'Host',words:[word('We',0,.35),word('went',.35,1)]});

test('a regenerated sentence crossing a correction keeps the following timed words in the render',()=>{
 const previous=[saved,line('to the park',1,2),line('old ending',2,3)];
 const tail=[word('to',1,1.25),word('the',1.25,1.5),{...word('park.',1.5,2),checkText:true}];
 const incoming=[cue(word('We',0,.25),word('we',.25,.4),word('went',.4,1),...tail),line('Good.',2,3)];
 const inputs=structuredClone([previous,incoming]);
 const captions=regeneratedCaptions(previous,incoming);
 assert.deepEqual(captions,[saved,cue(...tail),incoming[1]]);
 assert.deepEqual([previous,incoming],inputs);
 assert.deepEqual(timedWords(captions[1]),tail);
 const {preview}=captionsFor({start:0,end:3,captions,layout:'fit',outputRatio:'9:16',preset:'context'});
 assert.ok(preview.some(e=>e.style==='Caption'&&e.from<=1.7&&e.to>1.7&&/park/i.test(e.text)));
});

test('split around every manual interval, including silence, without cutting a word or moving a boundary',()=>{
 const a=line('Correct',1,2,{manual:true}),b=line('Again',3,4,{manual:true});
 const source={...cue(word('Start',0,.6),word('crossing',.6,1.1),word('overlap',1.8,2.1),
   word('middle',2.1,2.6),word('finish',4,4.7)),timing:'aligned',gapAfter:{from:5,to:6}};
 const result=regeneratedCaptions([b,a],[source]);
 assert.deepEqual(result.map(c=>[c.text,c.start,c.end]),[
   ['Start',0,.6],['Correct',1,2],['middle',2.1,2.6],['Again',3,4],['finish',4,4.7]]);
 assert.ok(result.filter(c=>!c.manual).every(c=>timedWords(c)&&!c.gapAfter));
});

test('overlapping corrections do not duplicate fragments and untrusted word timing is never inferred',()=>{
 const a=line('A',1,2,{manual:true}),b=line('B',1.5,2.5,{manual:true});
 const row=cue(word('Start',0,.5),word('center',1,2.5),word('end',2.5,3));
 assert.deepEqual(regeneratedCaptions([b,a],[row]).map(c=>c.text),['Start','A','B','end']);
 const separate=line('Next',3,4);
 for(const unsafe of [line('Unaligned',0,3),{...row,text:'Mismatch'},{...row,timing:'estimated'},
   {...row,translated:true},{...row,words:row.words.map(w=>({...w,estimated:true}))}]){
   assert.deepEqual(regeneratedCaptions([a,b],[unsafe,separate]),[a,b,separate]);
 }
 assert.deepEqual(regeneratedCaptions([saved],[line('adjacent',1,3)]),[saved,line('adjacent',1,3)]);
});

test('never submit more caption rows than the editor can save',()=>{
 const full=Array.from({length:500},(_,i)=>line('manual',i,i+1,{manual:true}));
 assert.throws(()=>regeneratedCaptions(full,[line('more',500,501)]),/500/);
 assert.equal(full.length,500);
});

test('spelling review and accent edits address the new word index and preserve speaker and source times',()=>{
 const first={...word('before',0,.7),checkText:true};
 const masked={...word('drop',1,1.3),checkText:true};
 const last={...word('friend',1.8,2.1),checkText:true,emphasis:true,breakBefore:true};
 const incoming={...cue(first,masked,word('Hello',1.4,1.8),last),speaker:'Guest',wordsPerGroup:3,
   language:'en',sourceSpelling:'before drop Hello friend'};
 const fixed=line('Hi',.7,1.4,{manual:true,speaker:'Host'});
 const rows=regeneratedCaptions([fixed],[incoming]);
 assert.deepEqual(rows.map(c=>[c.speaker,c.start,c.end]),[['Guest',0,.7],['Host',.7,1.4],['Guest',1.4,2.1]]);
 const tail=rows[2];
 assert.equal(tail.wordsPerGroup,3);
 assert.equal(tail.sourceSpelling,undefined);
 assert.equal(tail.language,'en');
 assert.deepEqual(tail.words,[incoming.words[2],last]);
 const checks=spellingChecks(rows,[{start:1.4,end:2.1},{start:0,end:1.4}]);
 assert.deepEqual(checks,[{i:2,j:1,part:0,start:1.8},{i:0,j:0,part:1,start:0}]);
 const corrected=editCaption(tail,'checkText',false,checks[0].j);
 assert.equal(corrected.words[1].checkText,undefined);
 assert.equal(corrected.words[1].emphasis,true);
 assert.equal(corrected.words[1].breakBefore,true);
 assert.deepEqual(corrected.words[0],tail.words[0]);
 const accented=editCaption(corrected,'emphasis',false,checks[0].j);
 assert.deepEqual(accented.words,[incoming.words[2],{...corrected.words[1],emphasis:false}]);
 assert.equal(last.checkText,true);
 assert.equal(last.emphasis,true);
});

test('an unsplittable replacement cannot silently erase a neighbouring line',()=>{
 const previous=[saved,line('to the park',1,2)];
 const incoming=line('We went to the park',0,2);
 assert.throws(()=>regeneratedCaptions(previous,[incoming]),/woordtijden/);
 assert.deepEqual(regeneratedCaptions(previous,[incoming,line('home',1,2)]),[saved,line('home',1,2)]);
});
