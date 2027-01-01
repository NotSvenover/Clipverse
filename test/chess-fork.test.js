'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {square,cutClock,validate,bulge}=require('../scripts/chess-fork.cjs');
const plan={"board":[772,772,414,184],"face":[540,418,1380,662],"cuts":[[147.55,149.05],[151.65,154.02],[154.57,165.23],[166.04,167.29],[175.86,177.62],[179.22,180.8]],"turn":159.92,"take":163.31,"escape":166.57,"mate":176.99,"knight":"b6","targets":["d5","d7"],"check":"f7","king":"g7","finish":"h7"};

test('fork clock counts only the included parts up to the reply',()=>{
 validate(plan);
 assert.equal(cutClock(plan.cuts,0),0);
 assert.equal(cutClock(plan.cuts,151.6),1.5);
 assert.ok(Math.abs(cutClock(plan.cuts,plan.take)-12.61)<.001);
 assert.ok(Math.abs(cutClock(plan.cuts,181)-19.12)<.001);
 assert.throws(()=>validate({...plan,take:170}));
 assert.throws(()=>validate({...plan,cuts:[[145,173],[172,182]]}));
});
test('black perspective keeps the king at the bottom left after escape',()=>{
 assert.deepEqual(square('h8'),[67.5,1012.5]);
 assert.deepEqual(square('b6'),[877.5,742.5]);
 assert.throws(()=>square('h9'));
 assert.throws(()=>validate({...plan,face:[1550,662,540,418]}));
});
test('camera bulge is local and can be switched off',()=>{
 const pixels=Buffer.from(Array.from({length:64*64*4},(_,i)=>i%256));
 const output=new Uint8ClampedArray(pixels.length);
 bulge(pixels,output,64,64,0,32,32);
 assert.deepEqual(Buffer.from(output),pixels);
 bulge(pixels,output,64,64,.8,32,32);
 assert.deepEqual(Buffer.from(output.subarray(0,48)),pixels.subarray(0,48));
 assert.notEqual(output[4*(64*32+22)],pixels[4*(64*32+22)]);
});
test('continuous face effect tracks the mouth and holds its position outside the keys',()=>{
 const {mouthAt}=require('../scripts/chess-fork.cjs');
 const mouthTrack=[[148,190,170],[152,290,130]], tracked={...plan,mouthTrack,mouthStrength:1};
 validate(tracked);
 assert.deepEqual(mouthAt(mouthTrack,147),[190,170]);
 assert.deepEqual(mouthAt(mouthTrack,150),[240,150]);
 assert.deepEqual(mouthAt(mouthTrack,156),[290,130]);
 assert.throws(()=>validate({...tracked,mouthTrack:mouthTrack.slice().reverse()}));
 assert.throws(()=>validate({...tracked,mouthStrength:1.5}));
 assert.throws(()=>validate({...tracked,mouthTrack:[[150,540,418]]}));
 const pixels=Buffer.from(Array.from({length:64*64*4},(_,i)=>i%256));
 const normal=new Uint8ClampedArray(pixels.length),strong=new Uint8ClampedArray(pixels.length);
 bulge(pixels,normal,64,64,1,32,32);
 bulge(pixels,strong,64,64,1,32,32,true);
 const left=4*(64*32+22);
 assert.ok(strong[left]>normal[left]);
 assert.equal(strong[left+3],pixels[left+3]);
});
