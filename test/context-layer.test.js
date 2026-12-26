const test=require('node:test');
const assert=require('node:assert/strict');
const {options,compose}=require('../lib/layers');
const {captionsFor,contextBox,safeZone}=require('../lib/short-captions');
const {inspectTimeline}=require('../lib/preflight');
const {bars}=require('../public/layers');

const text={kind:'text',id:'explanation',at:.5,duration:.85,text:'$12,000',label:'Chat guess',tint:'ff0a35'};
const video={start:5,end:7,outputRatio:'9:16',hookEnabled:false,hideCaptions:true,captions:[]};
const doc=(...layers)=>({...video,...options({layers})});
const result=(...layers)=>captionsFor(doc(...layers));
test('one finished-clock explanation remains independent of the title, subtitles and audio',()=>{
 const draft=doc({...text,assetId:'ignored',file:'ignored',volume:.7,seek:3});
 const [layer]=draft.layers;
 assert.equal(layer.label,text.label);
 assert.equal(layer.tint,'FF0A35');
 for(const k of ['assetId','file','volume','seek'])assert.ok(!(k in layer));
 const {ass,preview,warnings}=captionsFor(draft);
 assert.deepEqual(warnings,[]);
 assert.deepEqual(preview.map(r=>[r.style,r.from,r.to]),[['Explanation',.5,1.35],['Explanation',.5,1.35]]);
 assert.match(ass,/Dialogue: 5,0:00:00\.50,0:00:01\.35,Explanation/);
 assert.ok(preview[1].text.endsWith('\\1c&H350AFF&}$12,000'));
 assert.ok(preview[0].contextBounds.top<preview[0].contextBounds.bottom);
 assert.equal(result({...text,enabled:false}).preview.length,0);
 assert.equal(result({...text,label:'',duration:3}).preview[0].to,2);
 assert.equal(result({...text,at:3}).preview.length,0);
 const warningsOut=[];
 const graph=compose(draft,{duration:7,width:320,height:180,audio:true},['-vf','scale=240:160,ass=test.ass'],[],{},()=>assert.fail('unnecessary media lookup'),warningsOut);
 assert.ok(!graph.addedAudio);
 assert.deepEqual(graph('anull').slice(-2),['-af','anull']);
 assert.deepEqual(warningsOut,[]);
});
test('text has no path or style injection and may not accidentally use a system emoji',()=>{
 for(const bad of [{text:'  '},{label:4},{text:'{\\fs200}'},{text:'line\\N2'},{text:'🎲'},
   {text:'bad\nline'},{label:'A'.repeat(41)},{text:'B'.repeat(57)},{tint:'#123456'},{tint:['000000']},{x:-1},{size:3}]){
  assert.throws(()=>doc({...text,...bad}));
 }
 assert.equal(doc({...text,text:'   ACTUAL    SCORE  '}).layers[0].text,'ACTUAL SCORE');
});
test('on-screen timing stays fixed after reordering source segments or changing speed',()=>{
 const draft={...doc(text),speed:2,segments:[{start:4,end:6},{start:1,end:3}]};
 const windows=bars(draft,0,7).map(p=>[p.start,p.end]).sort((a,b)=>a[0]-b[0]);
 assert.deepEqual(windows,[[1,1.7],[5,6]]);
 assert.equal(result({...text,at:.507,duration:.304}).preview[0].from,.51);
});
test('explanations fit the safe zone at the four corners, including horizontal exports',()=>{
 for(const outputRatio of ['16:9','4:5','1:1','9:16','original']){
  const clip={...video,outputRatio,inputMedia:{width:720,height:576,sar:16/15},safeZone:'tiktok'};
  const z=safeZone(clip);
  for(const x of [0,1])for(const y of [0,1]){
   const b=contextBox({...text,x,y,size:1,label:'W'.repeat(40),text:'W'.repeat(56)},clip);
   assert.ok(b.x>=z.left&&b.x+b.w<=1080-z.right);
   assert.ok(b.y>=z.top&&b.y+b.h<=1920-z.bottom);
   assert.ok(b.lines.every(l=>l.y>=b.y&&l.y<=b.y+b.h&&l.size>0));
  }
 }
});
test('warnings call out overlap only inside the time intersection and preserve the playback position',()=>{
 const same={...text,id:'two',at:1.04};
 const warnings=result(text,same).warnings;
 assert.match(warnings[0],/overlappen rond 1\.0 s/);
 const timeline=inspectTimeline({...doc(text,same),export:{warnings}},{duration:2,audio:true},[]);
 assert.equal(timeline.findings.find(f=>f.check==='captions').start,1);
 assert.deepEqual(result(text,{...same,at:1.35}).warnings,[]);
 assert.deepEqual(result(text,{...same,y:.65}).warnings,[]);
 assert.match(result({...text,text:'W'.repeat(56)}).warnings[0],/Kleine tekst/);
 assert.match(result({...text,text:'Jouw tekst'}).warnings[0],/voorbeeldtekst/);
 assert.deepEqual(result({...text,text:'Jouw tekst',enabled:false}).warnings,[]);
});

test('portrait location plates stay below phone navigation even at the top of an animation',()=>{
 for(const size of [.1,.45,.62,1])for(const safeInset of [0,36,120]){
  for(const [label,copy] of [['Dubai   •   Dec 2026','Jake Paul / KSI'],['Los Angeles • 2019','KSI / Logan Paul'],['','2018 / 2019']]){
   const clip={...video,safeZone:'tiktok',safeInset},card={...text,label,text:copy,size,y:0,keepClear:true};
   const box=contextBox(card,clip);
   assert.ok(box.y>=308+safeInset);
   assert.equal(box.nearTabs,false);
   const preview=captionsFor({...clip,layers:[card]}).preview;
   assert.ok(preview.length>0&&preview.every(c=>c.contextBounds.top===box.y));
   assert.ok(box.lines.every(line=>line.y-line.size*.5-line.border>308+safeInset));
  }
 }
});
test('existing manual placement stays reproducible and is flagged only for a portrait TikTok',()=>{
 const old={...text,y:0};
 assert.ok(!('keepClear' in doc(old).layers[0]));
 const resultOld=result(old);
 assert.ok(resultOld.preview[0].contextBounds.top<308);
 assert.match(resultOld.warnings[0],/TikTok-zoekbalk/);
 const kept=result({...old,keepClear:true});
 assert.deepEqual(kept.warnings,[]);
 assert.deepEqual(result({...old,keepClear:false}),resultOld);
 assert.throws(()=>doc({...old,keepClear:1}),/Kies aan of uit/);
 for(const settings of [{outputRatio:'1:1'},{safeZone:'shorts'},{safeZone:'reels'}]){
  const clip={...video,...settings};
  assert.deepEqual(contextBox(old,clip),contextBox({...old,keepClear:true},clip));
  assert.deepEqual(captionsFor({...clip,layers:[old]}).warnings,[]);
 }
});
