const {test}=require('node:test');
const assert=require('node:assert/strict');
const {audioFeatures,visualFeatures,selectCandidates,overlap,subtitleText}=require('../lib/media');
test('Stille en constante video levert geen kunstmatige highlights',()=>{
 assert.deepEqual(selectCandidates(Array(60).fill(0),Array(60).fill(0),[],60),[]);
});
test('Piekselectie bewaart transcriptgrenzen en verwijdert overlap',()=>{
 const levels=Array(100).fill(.01);levels[30]=1;levels[31]=.8;levels[75]=1;
 const frames=Array(100).fill(0);frames[30]=.3;frames[75]=.4;
 const segments=[{start:15,end:23,text:'Setup'},{start:47,end:52,text:'Einde'}];
 const clips=selectCandidates(levels,frames,segments,100,30,20);
 assert.ok(clips.length>=2);
 for(const a of clips)for(const b of clips)if(a!==b)assert.ok(overlap(a,b)<=.35);
 assert.ok(clips.some(c=>c.start===15));
 assert.ok(clips.every(c=>c.start>=0&&c.end<=100&&c.score<=100));
});
test('Audiofeatures meten daadwerkelijke PCM energie',()=>{
 const data=new Float32Array(32000);data.fill(.5,16000);
 const {levels}=audioFeatures(Buffer.from(data.buffer));assert.deepEqual(levels,[0,.5]);
});
test('Visuele features detecteren frameverandering',()=>{
 const data=Buffer.concat([Buffer.alloc(64*36,0),Buffer.alloc(64*36,255)]);
 assert.deepEqual(visualFeatures(data),[0,1]);
});
test('Semantisch signaal kan zonder audio- of beeldpiek een kandidaat opleveren',()=>{
 const semantics=[{start:10,end:15,score:90,theme:'surprise',similarity:.55,evidence:'Een verrassende onthulling.'}];
 const clips=selectCandidates(Array(40).fill(0),Array(40).fill(0),[],40,15,20,semantics);
 assert.ok(clips.length>0);assert.equal(clips[0].components.semanticSimilarity,90);assert.equal(clips[0].components.audioChange,0);
});
test('Captions worden geknipt, getimed en ASS codes geneutraliseerd',()=>{
 const ass=subtitleText([{start:9,end:13,text:'{\\pos(0,0)}Hallo\nwereld'},{start:30,end:31,text:'buiten'}],10,12);
 assert.ok(ass.includes('0:00:00.00,0:00:02.00'));assert.ok(!ass.includes('buiten'));assert.ok(!ass.includes('{\\pos'));assert.ok(ass.includes('Hallo\\Nwereld'));
});
