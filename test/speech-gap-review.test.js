'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {possibleOmission}=require('../lib/repeated-phrase');
const {speechGap,resolveGap,editCaption,montageCaptions}=require('../lib/short-captions');
const {inspectTimeline}=require('../lib/preflight');
const alphabet="....|ETAONIHSRDLUMWCFGYPBVK'XJQZ";
const cue={start:61,end:63,text:'We went.',language:'en',timing:'aligned',
 words:[{text:'We',start:61,end:61.25},{text:'went.',start:61.25,end:61.8}]};
const right={start:64,end:65,text:'Over there.',language:'en',timing:'aligned',
 words:[{text:'Over',start:64,end:64.3},{text:'there.',start:64.5,end:65}]};
const parts=[{start:60,end:66}];
function scores(s='LOOK|AROUND|',power=22){
 const result=new Float32Array(32*300);
 for(let i=0;i<300;i++)result[i*32]=9;
 for(const [i,t] of [...s].entries())result[(105+i*3)*32+alphabet.indexOf(t)]=power;
 return result;
}
const find=(s=scores(),c=cue,next=right)=>possibleOmission(c,next,s,60,alphabet);
const near=(a,b)=>assert.ok(Math.abs(a-b)<.001,a+' vs '+b);
const marked={...cue,gapAfter:find()};
test('surface an independently decoded phrase in a held caption tail without guessing its text',()=>{
 const gap=find();
 assert.deepEqual(Object.keys(gap),['from','to']);
 near(gap.from,1.10);near(gap.to,1.88);
 const span=speechGap([marked,right],0,parts);
 near(span.start,62.10);near(span.end,62.88);
 assert.equal(marked.end,63);
 assert.equal(marked.words.at(-1).end,61.8);
 assert.equal(marked.text,'We went.');
});
test('silent, weak, partial, already captioned and repetitive sounds do not add an alert',()=>{
 for(const s of [scores(''),scores(undefined,9.3),scores('LOOK|AROUND'),scores('CLEVERNESS|'),scores('AHHHH|AHHHH|'),
  scores('OVER|THERE|'),scores('WE|WENT|'),scores('NOT|NOW|')])assert.equal(find(s),undefined);
 for(const patch of [{manual:true},{recovered:true},{chapterEnd:true},{language:'nl'},{timing:'estimated'},
  {beforeCut:61.1},{loopAdjusted:true},{spokenRepeat:true},{repetitionDetected:true}])
  assert.equal(find(undefined,{...cue,...patch}),undefined);
 for(const patch of [{manual:true},{chapterStart:true},{start:62.6},{language:'nl'},{words:undefined}])
  assert.equal(find(undefined,cue,{...right,...patch}),undefined);
});
test('reviewing the suspected gap cannot overwrite an existing word or insert into a cut',()=>{
 const rows=[marked,right],snapshot=structuredClone(rows);
 for(const segments of [[],[{start:60,end:62.6},{start:62.8,end:66}],[{start:62,end:66}]]){
  assert.equal(speechGap(rows,0,segments),undefined);
  assert.equal(resolveGap(rows,0,segments,'No'),undefined);
 }
 assert.equal(speechGap([...rows,{start:62.4,end:62.7,manual:true}],0,parts),undefined);
 assert.equal(speechGap([{...marked,gapAfter:{from:'1.2',to:1.9}}],0,parts),undefined);
 assert.equal(speechGap([{...marked,gapAfter:{from:.4,to:1.9}}],0,parts),undefined);
 assert.equal(speechGap([editCaption(marked,'start',60.6),right],0,parts),undefined);
 assert.equal(resolveGap(rows,0,parts,'  '),undefined);
 const dismissed=resolveGap(rows,0,parts,null);
 assert.deepEqual(dismissed,[cue,right]);
 const edited=resolveGap(rows,0,parts,'  Over here!  ');
 assert.equal(edited.length,3);
 assert.deepEqual(edited[0].words,cue.words);
 assert.equal(edited[0].end,edited[1].start);
 assert.ok(edited[0].end>cue.words.at(-1).end);
 assert.equal(edited[1].text,'Over here!');
 assert.ok(edited[1].manual&&!edited[1].words);
 assert.equal(edited[2],right);
 assert.equal(speechGap(edited,0,parts),undefined);
 assert.deepEqual(rows,snapshot);
});
test('preflight locates the recording evidence on a reordered export at playback speed',()=>{
 const segments=[{start:80,end:84},...parts];
 const clip={captions:[marked,right],export:{sourceSegments:segments,speed:2},speed:1};
 const inspect=c=>inspectTimeline({...clip,...c},{audio:true,duration:5},[]).findings.filter(f=>f.check==='captions');
 const actual=inspect({});
 assert.equal(actual.length,1);
 near(actual[0].start,3.05);near(actual[0].end,3.44);
 assert.deepEqual(inspect({hideCaptions:true}),[]);
 assert.deepEqual(inspect({captions:resolveGap(clip.captions,0,segments,null)}),[]);
 const moved=montageCaptions({captions:clip.captions,segments});
 const span=speechGap(moved,0,[{start:0,end:10}]);
 near(span.start,6.1);near(span.end,6.88);
});
