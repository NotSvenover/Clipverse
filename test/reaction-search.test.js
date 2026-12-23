const test=require('node:test');
const assert=require('node:assert/strict');
const {windowOfAction}=require('../lib/reaction-search');
const {intent,discover}=require('../lib/reaction-beats');
const {select}=require('../lib/comedy-four');
const seq=(...lines)=>lines.map((text,i)=>({text,start:i*2,end:i*2+1.9}));
test('a topic on its own does not trigger a reaction',()=>{
 assert.equal(discover(seq('I love cookies.','Me too.','Great.'),12).length,0);
 const prank=seq('Pick a card.','Have you broken your camera?','Ace of hearts.','Hello?');
 assert.equal(discover(prank.slice(0,3),15).length,0);
 const [p]=select({id:'s',media:{duration:16}},prank,[],[]);
 assert.equal(intent(p).theme,'vanish');
 assert.equal(intent(p).after,4);
 assert.deepEqual(select({id:'s',media:{duration:16}},prank,[],[p]),[]);
});
test('a fake limp needs both context and a reaction',()=>{
 const rows=seq('Someone stopped right there.','Did he see the parking sign?','I had to start limping.','That was close!');
 assert.equal(discover(rows,15)[0].reference.theme,'limp');
 assert.deepEqual(discover(rows.filter((_,i)=>i!==1),15),[]);
});
test('avoid static and excessively short images',()=>{
 const video=Buffer.alloc(48*32*20);
 assert.equal(windowOfAction(video),undefined);
 for(let i=8;i<20;i+=2)video.fill(255,48*32*i,48*32*(i+1));
 assert.ok(windowOfAction(video).seek>0);
 assert.equal(windowOfAction(video.subarray(48*32*17)),undefined);
});
test('avoid a second reference over an existing callback',()=>{
 assert.equal(intent({kind:'Referentiegrap',dialogueContrast:true}),undefined);
});

test('CLAUGH reveals only spoken words and keeps the lower line yellow',()=>{
 const {captionsFor}=require('../lib/short-captions');
 const words=['TAKE','A','CARD'].map((text,i)=>({text,start:i*.3,end:(i+1)*.3}));
 const clip={start:0,end:2,captionStyle:'claugh',captionSize:100,accent:'FFF400',emphasis:true,captions:[{start:0,end:.9,text:'TAKE A CARD',words}]};
 const {preview,ass}=captionsFor(clip);
 assert.match(ass,/Style: Caption,Arial Black/);
 assert.equal(preview.length,3);
 assert.doesNotMatch(preview[0].text,/CARD/);
 assert.ok(preview[2].text.includes('\\N{\\1c&H00F4FF&}CARD'));
 assert.match(captionsFor(clip,{at:0,length:1,web:true}).preview[2].text,/540,1310/);
 assert.equal(captionsFor({...clip,hideCaptions:true}).preview.length,0);
});
test('extending a web reaction preserves the original source window and clip end',t=>{
 const {placement}=require('../lib/cutaways');
 t.mock.method(require('../lib/reaction-search'),'resolve',()=> 'test.mp4');
 const clip={start:0,end:9,layout:'blur',captions:[{start:1,end:2}],cutaway:{id:'tenor:test',after:1,length:1.375,seek:0}};
 assert.equal(placement(clip).length,1.375);
 const insert=placement({...clip,cutawayExtra:1.16});
 assert.equal(insert.sourceLength,1.375);
 assert.equal(insert.length,2.535);
 assert.equal(placement({...clip,cutawayExtra:1.16,end:4}).length,1.16);
});
