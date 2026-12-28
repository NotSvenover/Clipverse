'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {captionsFor,editCaption,montageCaptions,spellingChecks}=require('../lib/short-captions');
const {presetSettings}=require('../lib/short-presets');
const {splitWords,segment}=require('../lib/duration-transcript');

const split={...presetSettings('viral-streamer'),preset:'viral-streamer',layout:'camera',hookEnabled:false};
const active=event=>Array.from(event.text.matchAll(/\{\\1c&H00F4FF&\}([^{}]+)\{\\1c\}/g),m=>m[1]);
const speech=[
 {speaker:'A',start:12,end:12.44,text:'Wait here',timing:'aligned',words:[
  {text:'Wait',start:12.024,end:12.162},{text:'here',start:12.249,end:12.397}]},
 {speaker:'B',start:12.41,end:12.83,text:'Right now',timing:'aligned',words:[
  {text:'Right',start:12.415,end:12.59,checkText:true},{text:'now',start:12.614,end:12.773}]}
];
const scene={...split,start:12,end:12.9,captions:speech};

test('Fractional word edges never colour the pause, another speaker or an uncertain word in preview or ASS',()=>{
 const {preview,ass}=captionsFor(scene);
 const events=ass.split('\n').filter(line=>line.startsWith('Dialogue:'));
 assert.equal(events.length,preview.length);
 const stamp=t=>'0:00:0'+t.toFixed(2);
 for(const [i,event] of preview.entries()){
  assert.equal(events[i],'Dialogue: 0,'+stamp(event.from)+','+stamp(event.to)+',Caption,,0,0,0,,'+event.text);
  assert.equal(event.text.replace(/\{[^}]*\}/g,''),event.from<.41?'WAIT\\NHERE':'RIGHT\\NNOW');
  assert.ok(!i||preview[i-1].to<=event.from);
 }
 assert.deepEqual(preview.filter(e=>active(e).length).map(e=>[e.from,e.to,...active(e)]),
  [[.03,.16,'WAIT'],[.25,.39,'HERE'],[.62,.77,'NOW']]);
 for(const t of [.024,.162,.248,.397,.41,.42,.55,.613,.773]){
  const at=preview.find(e=>e.from<=t&&t<e.to);
  assert.ok(at,'missing caption at '+t);
  assert.doesNotMatch(at.text,/\\1c/);
 }
});

test('Recognition flags survive a rearranged cut and only a checked spelling regains its own accent',()=>{
 const tokens=['Take','this','one'].map((text,i)=>({sub:'▁'+text,step:2*i,length:2,p:i===1?.2:.98}));
 const [row]=segment(splitWords(tokens,1),1);
 const segments=[{start:12,end:13},{start:0,end:1}];
 const captions=[row,...speech],original=structuredClone(captions);
 assert.deepEqual(spellingChecks(captions,segments),[{i:2,j:0,part:0,start:12.415},{i:0,j:1,part:1,start:.16}]);
 const render=rows=>captionsFor({...split,start:0,end:2,captions:montageCaptions({segments,captions:rows})});
 const {preview,warnings}=render(captions);
 assert.ok(warnings.some(w=>w.includes('Twijfelwoorden')));
 assert.deepEqual(preview.flatMap(active),['WAIT','HERE','NOW','TAKE','ONE']);
 const corrected=editCaption(row,'checkText',false,1);
 const next=render([corrected,...speech]).preview;
 assert.deepEqual(next.flatMap(active),['WAIT','HERE','NOW','TAKE','THIS','ONE']);
 assert.deepEqual(next.map(e=>[e.from,e.to]),preview.map(e=>[e.from,e.to]));
 assert.deepEqual(captions,original);
});

test('The split keeps white speech on the seam without a bar, including silent and doubtful frames',async t=>{
 const fs=require('node:fs/promises'),path=require('node:path');
 const media=require('../lib/media');
 const {subtitleClock}=require('../lib/finishing');
 const dir=path.join(__dirname,'..','test-output','speech-'+require('node:crypto').randomUUID());
 const previous=process.env.CLIPVERSE_TEST_RUN;
 process.env.CLIPVERSE_TEST_RUN=path.basename(dir);
 t.after(async()=>{
  if(previous===undefined)delete process.env.CLIPVERSE_TEST_RUN;
  else process.env.CLIPVERSE_TEST_RUN=previous;
  await fs.rm(dir,{recursive:true,force:true});
 });
 await fs.mkdir(dir,{recursive:true});
 const {preview,ass}=captionsFor(scene);
 assert.ok(preview.every(e=>e.text.includes('\\pos(540,768)')));
 const style=ass.split('\n').find(line=>line.startsWith('Style: Caption,')).split(',');
 assert.equal(style[3],'&H00FFFFFF');
 assert.equal(style[15],'1'); // outline, no opaque background
 await fs.writeFile(path.join(dir,'speech.ass'),ass);
 const filter=subtitleClock('ass=speech.ass','ass=speech.ass',{outputFps:60});
 const {data}=await media.run(['-filter_threads','1','-f','lavfi','-i','color=gray:s=270x480:r=60:d=0.9',
  '-vf',filter+',crop=270:80:0:152,format=rgb24','-threads','1','-f','rawvideo','pipe:1'],undefined,undefined,dir,undefined,true);
 const pixels=270*80;
 assert.equal(data.length,54*pixels*3);
 for(let i=0;i<54;i++){
  let white=0,yellow=0;
  for(let n=0;n<pixels;n++){
   const j=(i*pixels+n)*3;
   if(data[j]>170&&data[j+1]>170){
    if(data[j+2]>170)white++;
    if(data[j+2]<80)yellow++;
   }
   if(n%270<24||n%270>245)assert.ok(data[j]>100&&data[j]<150);
  }
  const time=i/60;
  assert.equal(yellow>12,(time>=.03&&time<.16)||(time>=.25&&time<.39)||(time>=.62&&time<.77),'frame '+i);
  assert.ok(white>30,'missing white group at frame '+i);
 }
});
