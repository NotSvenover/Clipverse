'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const {captionsFor,claughCaptions}=require('../lib/short-captions');
const {decorate}=require('../lib/dialogue-captions');

const words=['Are','you','there?'].map((text,i)=>({text,start:i,end:i+1}));
const cue={start:0,end:3,text:'Are you there?',words};
const script=(options={})=>captionsFor({...claughCaptions,captionSize:93,captionBottom:612,
 start:0,end:3,captions:[cue],...options}).ass;
const captions=ass=>ass.split('\n').filter(line=>line.startsWith('Dialogue: 0,'));
const badgeRows=ass=>ass.split('\n').filter(line=>line.includes(',Caption,Call,'));
const shot=(kind,at=0,duration=3)=>({kind,at,duration});

test('only the vertical anchor follows the shot. Focus colour, punctuation and timing are preserved',()=>{
 const ass=script({captionBottom:0});
 for(const kind of ['split','archive','wide','reaction','focus']){
  const y=['split','archive'].includes(kind)?936:1308;
  const result=decorate(ass,{shots:[shot(kind)]});
  assert.equal(result,ass.replaceAll('540,1196','540,'+y));
  assert.equal(captions(result).length,3);
  assert.match(result,/\{\\1c&H00F4FF&\}THERE\?\{\\1c\}/);
 }
});

test('a word spanning a layout cut covers each output tick once even across minute rollover',()=>{
 const ass=script({end:61,captions:[{start:59.5,end:61,text:'Wait!',words:[{text:'Wait!',start:59.5,end:61}]}]});
 const shots=[shot('wide',60.5,.5),shot('split',60,.5),shot('archive',59.85,.15),shot('focus',0,59.85)];
 const rows=captions(decorate(ass,{shots}));
 assert.deepEqual(rows.map(row=>row.split(',').slice(1,3)),[
  ['0:00:59.50','0:00:59.85'],['0:00:59.85','0:01:00.50'],['0:01:00.50','0:01:01.00']]);
 assert.deepEqual(rows.map(row=>row.match(/\\pos\(540,(\d+)/)[1]),['1308','936','1308']);
 assert.ok(rows.every(row=>row.endsWith('{\\1c&H00F4FF&}WAIT!{\\1c}')));
});

test('a brief white hold at a cut stays with its word, and a narrow eleven-letter group can grow',()=>{
 const ass=script({captions:[{start:.3,end:.5,text:'Interesting',timing:'aligned',
  words:[{text:'Interesting',start:.3,end:.5}]}]});
 const shots=[{...shot('split',0,.53),emphasis:true},shot('wide',.53,1)];
 const rows=captions(decorate(ass,{shots}));
 assert.match(rows.at(-1),/0:00:00\.50,0:00:00\.64,.*\\pos\(540,936\)\\fs111\\blur0\.7\}INTERESTING$/);
 assert.equal(rows.length,captions(ass).length);
});

test('emphasis enlarges a short group without rewriting words or changing manual work',()=>{
 const shots=[{...shot('focus'),emphasis:true}];
 const ass=script({captionFlow:'reveal'});
 assert.equal(decorate(ass,{shots}),ass.replaceAll('\\fs93','\\fs111'));
 for(const options of [{captionSize:74},{captionFont:'Verdana'},{captionX:460},{captionBottom:720},
    {captions:[{...cue,words:undefined,text:'WWWWWWWWWWW'}]}]){
  const source=script(options);
  assert.equal(decorate(source,{shots}),source);
 }
 const custom=script({color:'FFBBAA',accent:'FF0055',captions:[{...cue,manual:true,emphasis:false}]});
 const plan={manualCaptions:true,shots:[{...shot('split'),emphasis:true}]};
 assert.equal(decorate(custom,plan),custom);
 assert.ok(decorate(custom,{...plan,badge:{at:0,duration:1}}).startsWith(custom+'\nDialogue: 3,'));
});

test('handset ends at the absolute pickup tick, then the named five-bar pulse ends with the badge',()=>{
 const plan={badge:{at:58.06,duration:3.34,name:'Alex',connectedAt:60.13}};
 const ass=script({hideCaptions:true})+'\n';
 const result=decorate(ass,plan),rows=badgeRows(result);
 assert.equal(rows.filter(row=>row.includes('\\frz-9')).length,3);
 assert.equal(rows.filter(row=>row.includes('\\fscy42')).length,5);
 assert.match(rows[2],/^Dialogue: 3,0:00:59\.44,0:01:00\.13,/);
 assert.match(rows[3],/^Dialogue: 3,0:00:58\.06,0:01:00\.13,.*\}Calling Alex$/);
 assert.match(rows[4],/^Dialogue: 3,0:01:00\.13,0:01:01\.40,.*\}Alex$/);
 assert.ok(rows.slice(5).every(row=>row.includes(',0:01:00.13,0:01:01.40,')));
 assert.equal(decorate(result,plan),result);
});

test('no invented identity, unsafe tags, phone numbers or fabricated pickup',()=>{
 const ass=script();
 for(const name of [undefined,{},' ','55512345678','A'.repeat(100),'Ada{\\p1}','Sam\nDialogue: 2','A\\Nname','A\u202eB']){
  const rows=badgeRows(decorate(ass,{badge:{at:.5,duration:1,name}}));
  assert.equal(rows.length,3);
  assert.match(rows.at(-1),/\}Calling$/);
  assert.ok(rows.every(row=>!row.includes('\\fscy42')));
 }
 const unnamed=badgeRows(decorate(ass,{badge:{at:.5,duration:1,connectedAt:.95}}));
 assert.equal(unnamed.length,7);
 assert.match(unnamed[1],/\}Calling$/);
 assert.match(unnamed[4],/\\pos\(540,326\)/);
 assert.equal(unnamed.filter(row=>!row.includes('\\p1')).length,1);
});

test('invalid plans and conflicting placements are inert, including an occupied title strip',()=>{
 const ass=script().replaceAll('\n','\r\n');
 for(const plan of [null,{}, {shots:[null,shot('other'),shot('split',NaN)]},
    {shots:[shot('split'),shot('wide')]},{badge:{at:0,duration:Infinity}},{badge:{at:-1,duration:5}}]){
  assert.equal(decorate(ass,plan),ass);
 }
 const title=ass+'\r\nDialogue: 5,0:00:00.30,0:00:02.00,Explanation,,0,0,0,,{\\an5\\pos(540,335)\\fs82}Question';
 assert.equal(decorate(title,{badge:{at:0,duration:1}}),title);
 assert.ok(decorate(title,{badge:{at:2,duration:1}}).startsWith(title+'\r\nDialogue: 3,'));
});

test('libass keeps the green vectors clear of a wide name and both labels inside the portrait margins',async t=>{
 const dir=path.join(__dirname,'..','test-output','dialogue-'+randomUUID());
 const previous=process.env.CLIPVERSE_TEST_RUN;
 process.env.CLIPVERSE_TEST_RUN=path.basename(dir);
 t.after(async()=>{
  if(previous===undefined)delete process.env.CLIPVERSE_TEST_RUN;
  else process.env.CLIPVERSE_TEST_RUN=previous;
  await fs.rm(dir,{recursive:true,force:true});
 });
 await fs.mkdir(dir,{recursive:true});
 const ass=decorate(script({hideCaptions:true}),{badge:{at:0,duration:2,name:'WWWWWWWWWW',connectedAt:1}});
 await fs.writeFile(path.join(dir,'dialogue.ass'),ass);
 const {data}=await require('../lib/media').run(['-filter_threads','1','-f','lavfi','-i','color=black:s=1080x1920:r=2:d=2',
  '-vf','ass=dialogue.ass,crop=1080:200:0:220,format=rgb24','-threads','1','-f','rawvideo','pipe:1'],undefined,undefined,dir,undefined,true);
 const stride=1080*200*3;
 assert.equal(data.length,4*stride);
 for(const frame of [1,3]){
  let left=1080,right=0,icon=0,label=1080;
  for(let i=0;i<stride;i+=3){
   const offset=frame*stride+i,x=i/3%1080;
   if(data[offset+1]<180)continue;
   if(data[offset]<160){left=Math.min(left,x);icon=Math.max(icon,x);}
   if(data[offset]>200){label=Math.min(label,x);right=Math.max(right,x);}
  }
  assert.ok(left>=84&&left<icon&&icon+5<label&&label<right&&right<908,JSON.stringify({frame,left,icon,label,right}));
 }
});
