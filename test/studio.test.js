const test=require('node:test');
const assert=require('node:assert/strict');
const {chooseBounds}=require('../lib/highlights');
const {measureMusic}=require('../lib/cinematic');
const {filter}=require('../lib/discovery');

test('Bereik respecteert duur en volledige zinnen',()=>{
 const speech=Array.from({length:42},(_,i)=>({start:i*5,end:i*5+4,text:'Afgerond.'}));
 for(const range of ['10-15','15-30','30-60','60-90','90-180','auto']){
  const [min,max]=range==='auto'?[5,60]:range.split('-').map(Number);
  const cut=chooseBounds(99,speech,210,max,[],[],range);
  assert.ok(cut&&cut.end-cut.start>=min&&cut.end-cut.start<=max,range);
  assert.ok(!speech.some(s=>[cut.start,cut.end].some(t=>s.start<t&&t<s.end)));
 }
 assert.equal(chooseBounds(4,[],8,15,[],[],'10-15'),null);
});
test('Beatmeting geeft tempo en een energiesprong alleen bij voldoende bewijs',()=>{
 const buf=Buffer.alloc(8000*2*10);
 assert.equal(measureMusic(buf).bpm,null);
 assert.equal(measureMusic(buf).drop,null);
 for(let i=0;i<80000;i++){
  const amplitude=(i%4000<400?13000:0)+(i>=40000?6000:500);
  buf.writeInt16LE(Math.round(amplitude*Math.sin(i*.25)),2*i);
 }
 const result=measureMusic(buf);
 assert.equal(result.bpm,120);
 assert.ok(result.drop!==null&&Math.abs(result.drop-5)<.51);
});
test('Interactie en bovengrens sluiten ontbrekende metingen uit',()=>{
 const clip={platform:'TikTok',views:100,likes:10,comments:2};
 const result=filter([clip,{...clip,comments:null},{...clip,views:101}],{minEngagement:'10',maxViews:'100'});
 assert.deepEqual(result.map(x=>x.engagement),[12]);
});

test('Spreektempo vereist woordtijdcodes en rust vereist beide signalen',()=>{
 const {paceAt}=require('../lib/highlights');
 const words=Array.from({length:12},(_,i)=>({text:'ja',start:i<4?i:4+(i-4)/2,end:(i<4?i:4+(i-4)/2)+.3}));
 const speech=[{start:0,end:8,text:words.map(x=>x.text).join(' '),words}];
 assert.deepEqual(paceAt(4,speech,[],[],0,8),{before:4,after:8,quietShare:null,delta:6});
 const zero=Array(8).fill(0);
 assert.deepEqual(paceAt(4,[],zero,zero,0,8),{before:null,after:null,quietShare:100,delta:-18});
});

