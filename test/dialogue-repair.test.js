'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {recover}=require('../lib/dialogue-repair');
function line(start,text){
 const words=text.split(' ').map((text,i)=>({text,start:start+i*.2,end:start+(i+1)*.2}));
 return {start,end:words.at(-1).end,words,text,timing:'duration',quality:.9,language:'en'};
}
function example(){
 const rows=[line(1,'Is your friend'),line(1.6,'Is your friend the referee?')];
 rows[1].words[0].checkText=true;
 return rows;
}
function infer(heard){
 return async([probe],samples,offset,signal,single,inspect)=>{
  const alphabet="....|ETAONIHSRDLUMWCFGYPBVK'XJQZ";
  const data=new Float32Array(heard.length*64);
  for(const [i,c] of [...heard].entries())data[i*64+alphabet.indexOf(c)]=1;
  inspect(probe,line(1.42,probe.text).words,data,probe.start,alphabet);
 };
}
const evidence=infer('IS|YOUR|FRIEND|THE|REFEREE');
test('the recognizer alone cannot remove the first half of a repeated question',async()=>{
 const rows=example();
 for(const path of ['IS|YOUR|FRIEND|IS|YOUR|FRIEND|THE|REFEREE','IS|YOUR|IS|YOUR|FRIEND|THE|REFEREE','OH|IS|YOUR|FRIEND|THE|REFEREE','']){
  assert.equal(await recover(rows,null,0,null,infer(path)),rows);
 }
 const repaired=await recover(rows,null,0,null,evidence);
 assert.equal(repaired.length,1);assert.equal(repaired[0].text,rows[1].text);
 assert.equal(repaired[0].start,1.42);assert.equal(repaired[0].end,rows[1].end);
 assert.equal(repaired[0].timing,'aligned');assert.deepEqual(rows,example());
});
test('retains the original cues for different speakers, real repeated speech, chapters and manual words',async()=>{
 for(const patch of [{manual:true},{repetitionDetected:true},{timing:'aligned'},{speaker:2},{chapterStart:true},{quality:.6}]){
  const rows=example();Object.assign(rows[0],patch);
  assert.equal(await recover(rows,null,0,null,evidence),rows);
 }
 const rows=example();delete rows[1].words[0].checkText;
 assert.equal(await recover(rows,null,0,null,evidence),rows);
 const typed=example();typed[0].words[0].manual=true;
 assert.equal(await recover(typed,null,0,null,evidence),typed);
});
test('optional alignment errors keep the old clock and cancellation propagates',async()=>{
 const rows=example();
 const fail=async()=>{throw Error('not available')};
 assert.equal(await recover(rows,null,0,null,fail),rows);
 await assert.rejects(recover(rows,null,0,AbortSignal.abort(),fail),{name:'AbortError'});
});
