'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {isolated,repair}=require('../lib/caption-retry');
const {cleanCues}=require('../lib/stream-review');
const {canAlign}=require('../lib/alignment');
const {bursts}=require('../lib/repeated-phrase');
const alphabet="....|ETAONIHSRDLUMWCFGYPBVK'XJQZ";
const row=(text,start,end)=>({text,start,end,timing:'duration',language:'en',quality:.9});
function fixture(){
 const captions=[
  row("You're not making six.",30,31),row('Watch this.',31,32),
  row('Go, go, go, go, go, go, go!',32,33),row('go go go go go go go go',33,34),
  row('He made it!',34,36),row('You got it.',36,37)
 ];
 const candidate={start:30,end:37,narrative:{},captions};
 const kept=cleanCues(captions),gap=isolated(candidate,kept);
 return {gap,candidate,kept,decoded:[row('Go go go go go go go go!',0,2)],audio:new Float32Array(32000)};
}
function sound(second='GOOOO|'){
 const s=new Float32Array(100*32);
 for(let i=0;i<100;i++)s[i*32]=9;
 for(const [a,text] of [[5,'GO|GOGO|'],[62,second]]){
  for(const [j,l] of [...text].entries())s[32*(a+5*j)+alphabet.indexOf(l)]=24;
 }
 return s;
}
test('only an interior, contiguous lost repetition is re-read and every neighbouring word stays intact',async()=>{
 const {gap,candidate,kept,decoded,audio}=fixture(),before=structuredClone(candidate);
 assert.deepEqual(gap,{first:2,token:'go',start:32,end:34});
 const out=await repair(gap,kept,audio,decoded,new AbortController().signal,async(token,pcm)=>{
  assert.equal(token,'go');assert.equal(pcm,audio);
  return bursts(token,sound(),0,alphabet,2);
 });
 assert.equal(out.length,kept.length+2);
 assert.deepEqual(candidate,before);
 assert.equal(out[0].text,"You're not making six.");
 assert.deepEqual(out.filter(r=>!r.repetitionDetected),kept);
 assert.equal(out[0],kept[0]);assert.equal(out.at(-1),kept.at(-1));
 for(const item of out.slice(2,4)){
  assert.equal(item.text,'Go…');assert.ok(item.start>=32&&item.end<=34);
  assert.ok(item.repetitionDetected&&item.words[0].checkText&&item.words[0].estimated);
  assert.equal(canAlign(item),false);
 }
});
test('cuts, multiple holes, translations, missing context and protected captions exclude an isolated repair',()=>{
 for(const patch of [
  c=>c.segments=[{start:30,end:37}],c=>c.locks={captions:true},c=>c.manual=true,c=>delete c.narrative,
  c=>c.captions[0].manual=true,c=>c.captions[1].words=[{manual:true}],
  c=>c.captions[2].translated=true,c=>c.captions[3].chapterEnd=true,c=>c.captions[1].sensitive=true,
  c=>c.captions[2].text='No no no no no no no!',c=>c.captions[2].language='nl',
  c=>c.captions[1].end=32.5,c=>c.captions[4].start=33.9,c=>c.captions[3].start=33.31,
  c=>c.captions.splice(0,2),c=>c.captions.splice(-2),c=>c.captions[5].text='go go go go go go go'
 ]){
  const {candidate}=fixture();patch(candidate);
  assert.equal(isolated(candidate,cleanCues(candidate.captions)),undefined,String(patch));
 }
});
test('a different utterance, missing pulse or weak evidence never fabricates repeated words',async()=>{
 const {gap,kept,decoded,audio}=fixture(),signal=new AbortController().signal;
 const weak=sound();weak[62*32+alphabet.indexOf('G')]=9.2;
 for(const samples of [weak,sound('HEY|'),sound(''),sound('GOOK|'),new Float32Array(3200)]){
  assert.equal(await repair(gap,kept,audio,decoded,signal,async token=>bursts(token,samples,0,alphabet,2)),kept);
 }
 for(const change of [{quality:.45},{text:'no no no no no no no'},{text:'go go go go go go go 7'},{language:'nl'}]){
  assert.equal(await repair(gap,kept,audio,[{...decoded[0],...change}],signal,async()=>assert.fail()),kept);
 }
 const stop=new AbortController();
 await assert.rejects(repair(gap,kept,audio,decoded,stop.signal,async()=>stop.abort()),{name:'AbortError'});
});
