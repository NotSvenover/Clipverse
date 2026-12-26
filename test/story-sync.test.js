'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {locate,alignStory}=require('../lib/alignment');
const alphabet="....|ETAONIHSRDLUMWCFGYPBVK'XJQZ";
const cue=(text,start=0,end=2)=>({start,end,text,timing:'estimated',language:'en'});
function speech(text){
 const f=new Float32Array(150*32);
 for(let i=0;i<150;i++)f[i*32]=9;
 for(const [i,t] of [...text].entries())f[(7+i*3)*32+alphabet.indexOf(t)]=25;
 return f;
}
test('English numbers use the spoken sound and retain the original printed token',()=>{
 for(const [text,letters] of [['0','ZERO'],['3!','THREE'],['12','TWELVE'],['18','EIGHTEEN'],['30,','THIRTY'],['40','FORTY'],['42','FORTYTWO'],['99.','NINETYNINE']]){
  const words=locate(cue('Wait '+text+' seconds.'),speech('WAIT'+letters+'SECONDS'),0);
  assert.deepEqual(words.map(w=>w.text),['Wait',text,'seconds.']);
  assert.ok(words[1].start>=words[0].end&&words[1].end<=words[2].start);
 }
});
test('a confident sentence cannot stand in for an unsupported number or ambiguous notation',()=>{
 for(const t of ['30','8','2026','05','1.5','2:0','@30','$30','10%','4x']){
  assert.equal(locate(cue('Wait '+t+' seconds please.'),speech('WAITSECONDSPLEASE'),0),undefined);
 }
});
test('calendar years use the heard reading and one on-screen clock',()=>{
 for(const heard of ['TWENTY|FOURTEEN','TWO|THOUSAND|AND|FOURTEEN','TWO|THOUSAND|FOURTEEN']){
  const words=locate(cue('In 2014, we left.',0,2.9),speech('IN|'+heard+'|WE|LEFT'),0);
  assert.deepEqual(words.map(w=>w.text),['In','2014,','we','left.']);
  assert.ok(words[0].end<=words[1].start&&words[1].end<=words[2].start);
  assert.equal(words[1].start,.32);
 }
});
test('a different year or an account number cannot silently become yellow',()=>{
 const scores=speech('IN|TWENTY|FIFTEEN|WE|LEFT');
 for(const text of ['In 2014, we left.','Code 2015, we left.','In $2015, we left.'])
  assert.equal(locate(cue(text),scores,0),undefined);
 assert.equal(locate(cue('In 2014, we left.'),speech('IN|WE|LEFT'),0),undefined);
});
const audio=new Float32Array(16000*6);
const rows=[cue('Not yet.'),cue('Now stop.',2,4)];
const match=async lines=>lines.map((c,i)=>({...c,timing:'aligned',words:i?
 [{text:'Now',start:2.33,end:2.6},{text:'stop.',start:3.98,end:4.15}]:
 [{text:'Not',start:1,end:1.75},{text:'yet.',start:1.85,end:2.38}]}));
test('a coarse row can end later when the following measured onset leaves time',async()=>{
 const [a,b]=await alignStory(rows,audio,0,undefined,false,match);
 assert.equal(a.end,2.33);
 assert.equal(a.words[1].end,b.words[0].start);
 assert.equal(b.start,2.33);
 assert.equal(b.end,4.15);
 assert.equal(rows[0].end,2);
 assert.equal(rows[0].words,undefined);
});
test('do not move a measured boundary or claim timing when evidence is missing',async()=>{
 const exact={...rows[1],timing:'aligned',words:[{text:'Now',start:2,end:2.3},{text:'stop.',start:2.4,end:2.7}]};
 const skip=async records=>records;
 const pair=[rows[0],exact];
 assert.deepEqual(await alignStory(pair,audio,0,undefined,false,skip),pair);
 assert.deepEqual(await alignStory(rows,audio,0,undefined,false,skip),rows);
 const separate=rows.map(c=>({...c,manual:true}));
 assert.equal(await alignStory(separate,audio,0,undefined,false,skip),separate);
 await assert.rejects(alignStory(rows,audio,0,AbortSignal.abort(),false,match),{name:'AbortError'});
});

test('a clipped greeting before a screen command can start at the address if there is true quiet',()=>{
 const {refine}=require('../lib/narrative');
 const samples=new Float32Array(9*16000).fill(.25);
 samples.fill(0,.27*16000,.51*16000);
 const candidate={start:4,end:13,peak:8,narrative:{preserveScreen:true,beats:[{start:4,end:7,role:'setup'}]}};
 const line={...cue('Hey, assistant, show my browser.',4,7),timing:'aligned',
  words:['Hey,','assistant,','show','my','browser.'].map((text,i)=>({text,start:4+.5*i,end:4+.5*i+.2}))};
 const last=cue('Thank you.',11,12);
 const cut=refine(candidate,[line,last],samples);
 assert.equal(cut.candidate.start,4.43);
 assert.equal(cut.captions[0].text,'assistant, show my browser.');
 assert.equal(cut.captions[0].words[0].start,4.5);
 assert.equal(cut.candidate.narrative.beats[0].start,4.43);
 assert.equal(line.words.length,5);
 for(const change of [{manual:true},{timing:'estimated'},{chapterStart:true},{words:[{...line.words[0],text:'Stop!'},...line.words.slice(1)]}]){
  assert.equal(refine(candidate,[{...line,...change},last],samples).candidate,candidate);
 }
 assert.equal(refine(candidate,[line,last],new Float32Array(9*16000).fill(.25)).candidate,candidate);
});
test('a short last syllable can linger in silence, never into another word or over a manual boundary',()=>{
 const {captionsFor,claughCaptions}=require('../lib/short-captions');
 const syllable=(start,end,text)=>({text,start,end,words:[{text,start,end}],timing:'aligned'});
 const basis={...claughCaptions,preset:'viral-streamer',layout:'blur',start:0,end:2};
 const first=syllable(.8,.87,'Wait.');
 const render=captions=>captionsFor({...basis,captions}).preview.filter(e=>e.style==='Caption');
 assert.equal(render([first]).at(-1).to,1.09);
 assert.equal(render([{...first,manual:true}]).at(-1).to,.87);
 const both=render([first,syllable(.96,1.15,'Go.')]);
 assert.equal(both.filter(r=>r.text.includes('WAIT.')).at(-1).to,.96);
 assert.equal(both.find(r=>r.text.includes('GO.')).from,.96);
 assert.ok(both.filter(r=>r.from<.96).every(r=>!r.text.includes('GO.')));
});

test('punctuation is a hard break for automatic CLAUGH captions even when a question wraps',()=>{
 const {captionsFor,claughCaptions}=require('../lib/short-captions');
 const text='Did you see how it landed? Try again.';
 const words=text.split(' ').map((text,i)=>({text,start:i*.3,end:(i+1)*.3}));
 const clip={...claughCaptions,start:0,end:3,preset:'viral-streamer',layout:'blur'};
 function captions(line=words){
  return captionsFor({...clip,captions:[{start:0,end:2.5,text,timing:'aligned',words:line}]}).preview.map(e=>e.text.replace(/\{[^}]*\}/g,'').replace(/\\N/g,' '));
 }
 const result=captions();
 assert.ok(result.includes('TRY AGAIN.'));
 assert.ok(result.every(x=>!x.includes('? TRY')));
 const shorter=words.filter((_,i)=>i!==1).map(w=>({...w}));
 const other=captionsFor({...clip,captions:[{start:0,end:2.5,text:shorter.map(w=>w.text).join(' '),timing:'aligned',words:shorter}]}).preview;
 assert.ok(other.every(e=>!e.text.includes('LANDED? TRY')));
});
