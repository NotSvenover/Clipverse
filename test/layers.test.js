const test=require('node:test');
const assert=require('node:assert/strict');
const {options,compose,usesSource,legacyTiming}=require('../lib/layers');
const {studioOptions}=require('../lib/editor');
const {span,gain,box,opacity,bars,limits,sourceTime,sourceLength}=require('../public/layers');
const {styleSettings}=require('../public/finish');
const replay={kind:'replay',id:'replay1',at:.25,duration:.5,seek:0};
const sound={kind:'sound',id:'bed1',assetId:'audio1',cleared:true,credit:' My audio ',at:.1,duration:.3};
const clip={sourceId:'original',start:2,end:4,outputRatio:'original'};
const info={duration:4,audio:true,width:240,height:160};
test('timeline bars divide at cuts, use playback speed, respect the visible window and avoid overlaps',()=>{
 const item={...replay,at:.5,duration:1};
 const doc={layers:[item,{...sound,at:.75,duration:.25}],speed:2,segments:[{start:10,end:12},{start:20,end:24}]};
 assert.deepEqual(bars(doc,11.25,20.5).map(({start,end,lane})=>[start,end,lane]),[[11.25,12,0],[11.5,12,1],[20,20.5,0]]);
 assert.deepEqual(bars(doc,13,16),[]);
});
test('moving scenes changes source ruler positions without moving a layer in output time',()=>{
 const order=require('../public/cut-order');
 const segments=order.move([{start:4,end:7},{start:12,end:14}],1,-1);
 const row={...replay,at:.75,duration:.65};
 const doc={segments,layers:[row],speed:2};
 assert.deepEqual(bars(doc,0,20).map(p=>[p.start,p.end]),[[4,4.8],[13.5,14]]);
 assert.equal(order.sourceAt(segments,row.at*doc.speed),13.5);
 assert.equal(order.position(segments,4.5).elapsed/doc.speed,1.25);
});
const source={file:__filename,media:info};
test('older automatic cutaways can move, shorten and reset without stretching or changing source',()=>{
 const suggested={file:'stored',at:.4,length:1.6,sourceLength:1.2};
 const update=options({cutawayStart:1,cutawayLimit:.3,hideGroupShot:true});
 assert.deepEqual(legacyTiming({...clip,...update},suggested),{file:'stored',at:1,length:.3,sourceLength:.3});
 assert.equal(legacyTiming({...clip,cutawayStart:2.1},suggested),undefined);
 assert.equal(legacyTiming({...clip,cutawayLimit:2.3},suggested).length,1.6);
 assert.equal(legacyTiming(clip,suggested),suggested);
 assert.throws(()=>options({cutawayStart:'1'}));
 assert.deepEqual(options({cutawayStart:null,cutawayLimit:null,hideGroupShot:false},update),
  {cutawayStart:null,cutawayLimit:null,hideGroupShot:false});
});
test('preserve a project referenced as an insert, even if it is temporarily disabled',()=>{
 assert.equal(usesSource({layers:[{...sound,kind:'insert',enabled:false}]},sound.assetId),true);
 assert.equal(usesSource({layers:[sound,replay]},sound.assetId),false);
 assert.equal(usesSource({},'old'),false);
});
const filter=['-vf','scale=240:160,ass=test.ass'];
test('style profiles cannot move media, rights, locks or editorial timing to another project',()=>{
 const style={contrast:1.04,captionFont:'Arial'};
 const doc={...style,layers:[sound],sourceAudio:{mute:true},locks:{title:true},stageTrack:{points:[.5]},frameLayers:{},
  titleMode:'off',titleDecision:'manual',noteText:'private',review:'approved',hook:'hook',titleEnd:1,segments:[]};
 const other={layers:[replay],locks:{audio:true}};
 assert.deepEqual(styleSettings(doc),style);
 assert.deepEqual({...other,...styleSettings(doc)},{...other,...style});
 assert.equal(doc.layers[0],sound);
});
function compile(c,get,extra=[],formats=[],warnings=[]){
 return compose({...clip,...c},info,filter,extra,formats,get,warnings);
}
test('only replays have an independent source clock, with no change to legacy layer timing',()=>{
 const legacy=options({layers:[replay]}).layers[0];
 assert.ok(!Object.hasOwn(legacy,'rate'));
 assert.equal(sourceTime(legacy,.4),.4);
 for(const rate of [.5,.75,1,1.25,1.5,2]){
  const [row]=options({layers:[{...replay,rate,seek:.6}]}).layers;
  assert.equal(row.rate,rate);
  assert.equal(sourceTime(row,-.1),.6);
  assert.equal(sourceTime(row,.4),+(.6+.4*rate).toFixed(5));
  assert.equal(sourceLength(row),.5*rate);
  assert.deepEqual(bars({layers:[row],speed:2,segments:[{start:10,end:12}]},10,12)
   .map(p=>[p.start,p.end]),[[10.5,11.5]]);
 }
 for(const rate of [0,-1,.3,2.1,NaN,Infinity,'0.5',null])
  assert.throws(()=>options({layers:[{...replay,rate}]}),/snelheid/);
 for(const kind of ['sound','insert']){
  const row={...sound,kind,seek:.1,rate:.5};
  assert.equal(sourceTime(row,.2),.3);
  assert.equal(sourceLength(row),.3);
  assert.deepEqual(options({layers:[row]}),options({layers:[{...sound,kind,seek:.1}]}));
 }
});
test('replay validation measures consumed source time while audio and video end on the output clock',()=>{
 const extra=[];
 const slow={...replay,seek:3.75,rate:.5,mute:false};
 const graph=compile({layers:[slow]},()=>source,extra)('anull')[1];
 assert.deepEqual(extra.slice(0,4),['-ss','3.75','-t','0.25']);
 assert.match(graph,/atempo=0\.5,atrim=duration=0\.5/);
 assert.match(graph,/gte\(round\(t\*100000\),25000\).*lt\(round\(t\*100000\),75000\)/);
 assert.throws(()=>compile({layers:[{...slow,seek:3.76}]},()=>source),/te kort/);
 assert.throws(()=>compile({layers:[{...slow,seek:3.1,rate:2}]},()=>source),/te kort/);
 const fast=[];
 compile({layers:[{...slow,seek:3,rate:2}]},()=>source,fast);
 assert.deepEqual(fast.slice(0,4),['-ss','3','-t','1']);
});
test('legacy drafts keep their default audio path, new layers persist, reset and clone independently',()=>{
 assert.deepEqual(options({},{}),{});
 assert.deepEqual(compile({},null)('anull'),[...filter,'-af','anull']);
 const old=studioOptions({layers:[replay,sound],sourceAudio:{mute:true}},clip);
 assert.equal(old.layers[0].mute,true);
 assert.equal(old.layers[1].credit,'My audio');
 assert.equal(old.layers[1].mute,false);
 const edited=studioOptions({contrast:1.04},old);
 assert.deepEqual(edited.layers,old.layers);
 edited.layers[0].seek=1;
 assert.equal(old.layers[0].seek,0);
 assert.equal(edited.sourceAudio.mute,true);
 assert.deepEqual(options({layers:[],sourceAudio:null},old),{layers:[],sourceAudio:null});
});
test('untrusted paths and filter text never enter the render graph',()=>{
 for(const bad of [{...sound,assetId:'../sound'},{...sound,credit:' '},{...sound,cleared:'true'},
  {...replay,at:NaN},{...replay,seek:'3'},{...replay,volume:2},{...replay,enabled:'false'},
  {...replay,size:Infinity},{...replay,duration:0},{...replay,kind:'effect',style:'dim;movie=bad'},
  {...replay,kind:'transition',style:'constructor'}]){
  assert.throws(()=>options({layers:[bad]}));
 }
 assert.throws(()=>options({sourceAudio:{fadeIn:-1}}));
 assert.throws(()=>options({layers:[replay,replay]}));
 assert.throws(()=>options({layers:Array.from({length:limits.inputs+1},(_,i)=>({...replay,id:'r'+i}))}));
 assert.throws(()=>options({layers:Array.from({length:limits.layers+1},(_,i)=>({...replay,id:'r'+i,enabled:false}))}));
 const extra=[];
 compile({layers:[{...replay,assetId:'other',file:'http://example.test/'}]},(id,kind)=>{
  assert.deepEqual([id,kind],['original','source']);return source;
 },extra);
 assert.equal(extra.at(-1),__filename);
 assert.throws(()=>compile({layers:[replay]},()=>({...source,file:'https://example.test'})),/lokaal/);
 assert.throws(()=>compile({layers:[replay]},()=>({...source,trashedAt:'x'})),/lokaal/);
 assert.throws(()=>compile({layers:[{...replay,seek:3.9}]},()=>source),/te kort/);
});
test('replays, effects, transitions and audio keep their own output times, before subtitles',()=>{
 const extra=['-i','automatic.mp4','-i','icon.rgba'],formats=[undefined,undefined,'rawvideo'];
 const layers=[replay,{kind:'effect',id:'gray',style:'gray',at:.35,duration:.25},
  {kind:'transition',id:'dip',style:'black',at:1,duration:.4},sound];
 const composition=compile({layers},(id,kind)=>kind==='music'?{file:__filename,duration:.35}:source,extra,formats);
 const first=composition('loudnorm=I=-16'),retry=composition('anull');
 assert.match(first[1],/\[3:v:0\].*overlay=.*gte\(round\(t\*100000\),25000\).*lt\(round\(t\*100000\),75000\).*hue=s=0.*fade=t=out.*fade=t=in.*ass=test/);
 assert.match(first[1],/\[4:a:0\].*adelay=4800S:all=1.*amix=.*duration=first:normalize=0/);
 assert.equal(retry[1],first[1].replace('loudnorm=I=-16','anull'));
 assert.equal(extra.filter(x=>x==='-i').length,4);
 assert.equal(formats[2],'rawvideo');
 assert.match(formats[4],/wav/);
 assert.deepEqual(first.slice(2),['-map','[out]','-map','[mix]']);
});
test('shortening a clip preserves hidden media, emits a warning and avoids loading unavailable files',()=>{
 const warnings=[],get=()=>assert.fail('hidden and out of range sources are not loaded');
 const rows=[{...replay,enabled:false},{...sound,at:2},{...sound,id:'muted',mute:true}];
 compile({layers:rows},get,[],[],warnings)('anull');
 assert.equal(warnings.length,1);
 assert.equal(rows[1].at,2);
 const shortened=span({...sound,at:1.8,fadeOut:.3},2);
 assert.equal(shortened.duration,.2);
 assert.equal(shortened.fadeOut,.2);
 assert.ok(Math.abs(gain(shortened,1.9)-.5)<.001);
 assert.equal(gain(shortened,2),0);
});
test('visual preview geometry, fades and half-open transitions',()=>{
 assert.deepEqual(box({size:.5,x:1,y:.5},1080,1920,1920,1080),{x:540,y:808,w:540,h:304});
 const dip={style:'white',at:0,duration:1};
 assert.deepEqual([0,.25,.5,.75,1].map(t=>opacity(dip,t)),[0,.5,1,.5,0]);
 assert.equal(opacity({...dip,style:'in'},0),1);
 assert.equal(opacity({...dip,style:'out'},.5),.5);
 assert.equal(gain({at:0,duration:1,fadeIn:.25},.125),.5);
});
test('source gain and fades are separate from insert timing and preview volume',()=>{
 const c={sourceAudio:{volume:.4,offset:.2,fadeIn:.2,fadeOut:.2}};
 assert.match(compile(c)('anull')[1],/volume=0.4,afade=t=in:d=0.2,afade=t=out:st=1.6:d=0.2,adelay=9600S:all=1/);
 c.sourceAudio.offset=-.2;
 assert.match(compile(c)('anull')[1],/atrim=start=0.2,asetpts=PTS-STARTPTS/);
 c.sourceAudio.mute=true;
 assert.match(compile(c)('anull')[1],/anullsrc/);
});

test('archive dialogue inserts soften only audio at hard camera cuts',()=>{
 const item={...sound,kind:'insert',size:1,at:0,volume:.22,mute:false,editorial_reason:'archive_dialogue'};
 const graph=compile({layers:[item]},()=>source)('anull')[1];
 assert.match(graph,/afade=t=in:d=0.008,afade=t=out:st=0.282:d=0.018/);
 assert.doesNotMatch(graph,/fade=alpha/);
 const custom=compile({layers:[{...item,fadeOut:.12}]},()=>source)('anull')[1];
 assert.match(custom,/fade=alpha=1:t=out/);
});
test('spoken full-frame opening and original answers keep relative levels through normalization',()=>{
 const plan=require('../lib/finishing').audioPlan(clip,true);
 const build=change=>compile({layers:[{...sound,kind:'insert',size:1,at:0,volume:.22,mute:false,...change}]},()=>source);
 const graph=build({})(plan.filter)[1];
 assert.match(graph,/volume=0\.22.*amix=.*loudnorm=.*aresample=48000,alimiter=/);
 assert.equal(graph.split('loudnorm=').length,2);
 assert.ok(!build({})(plan.fallback)[1].includes('loudnorm='));
 for(const change of [{size:.55},{at:.1}])assert.match(build(change)(plan.filter)[1],/loudnorm=.*amix=/);
});
test('AAC headroom is applied once at the final gain and does not normalize opted-out source audio',()=>{
 const {audioPlan,limiter}=require('../lib/finishing');
 const plan=audioPlan(clip,true);
 assert.match(plan.filter,/TP=-2:/);
 assert.ok(plan.filter.endsWith('aresample=48000,'+limiter));
 assert.deepEqual(plan.codec,['-c:a','aac','-b:a','256k','-ar','48000']);
 assert.equal(plan.fallback.includes('loudnorm'),false);
 assert.equal(audioPlan({...clip,preset:'original',normalizeAudio:false},true).filter,'anull');
 const single=compile({sourceAudio:{volume:.8}})(plan.filter)[1];
 assert.ok(single.includes('volume=0.8')&&single.endsWith(limiter+'[voice]'));
 assert.equal(single.split('alimiter=').length,2);
 const mix=compile({layers:[sound]},()=>({file:__filename,duration:.35}))(plan.filter)[1];
 assert.ok(mix.endsWith(limiter+'[mix]'));
 assert.equal(mix.split('alimiter=').length,2);
});
