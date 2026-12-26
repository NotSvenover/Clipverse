'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {scan}=require('../lib/narrative');
const {screenLayout}=require('../lib/short-video');
const {compose}=require('../lib/source-comedy');
const {captionsFor}=require('../lib/short-captions');
const landscape={width:1920,height:1080};
const generate=(prompt,problem)=>scan([prompt,'You can do this.',problem,'Oh my god!','Switch it back.','That is all, thank you.','Next question.']
 .map((text,i)=>({text,start:3+i*2,end:4.5+i*2,language:'en'})),20)[0];

test('the requested change, not the later objection, decides whether the screen carries the story',()=>{
 const video=generate('Assistant, can you put this message on screen?','The text is too big.');
 const song=generate('Assistant, can you play this song?','Turn down the screen, that is too loud.');
 assert.ok(video&&song);
 assert.equal(video.narrative.preserveScreen,true);
 assert.equal(screenLayout(song,landscape),undefined);
 assert.equal(screenLayout({},landscape),undefined);
});
test('screen evidence stays intact, below-screen lettering is readable, and framing stays editable',async()=>{
 const p=generate('Assistant, can you put this message on screen?','The text is too big.');
 const s={media:landscape,id:'test',creator:'Source'};
 const clip=await compose(s,{...p,captions:[{start:4,end:5,text:'Ready?',manual:true}]});
 const {layout,hostCamera,shared,trimFooter,captionBottom}=clip;
 assert.deepEqual({layout,hostCamera,shared,trimFooter},{layout:'blur',hostCamera:null,shared:{x:0,w:1},trimFooter:0});
 assert.equal(clip.captionStyle,'claugh');
 const bottom=960+540/(landscape.width/landscape.height);
 const pos=1920-captionBottom;
 assert.ok(pos>bottom+100&&pos+110<=1920-385);
 assert.ok(captionsFor(clip).preview.some(p=>p.text.includes('\\pos(540,'+pos+')')));
 assert.equal(screenLayout({...p,captionBottom:646},landscape).captionBottom,646);
 for(const lock of [{locks:{layout:true}},{frameLayers:{}}])assert.equal(screenLayout({...p,...lock},landscape),undefined);
 for(const m of [{width:1080,height:1920},{width:640,height:640},{},null])assert.equal(screenLayout(p,m),undefined);
 assert.ok(screenLayout(p,{width:960,height:720,sar:4/3}).captionBottom===captionBottom);
});
test('a cancelled composition does not emit a screen draft',async()=>{
 const p=generate('Assistant, can you put this message on screen?','The text is too big.');
 await assert.rejects(compose({media:landscape},p,AbortSignal.abort()),{name:'AbortError'});
});
