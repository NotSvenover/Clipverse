const test=require('node:test');
const assert=require('node:assert/strict');
const {analyse}=require('../lib/composition');
const {fitBox}=require('../public/framing');
const {chooseBounds}=require('../lib/highlights');
const {captionsFor,titleBands}=require('../lib/short-captions');
const {studioOptions}=require('../lib/editor');
const {cleanCues}=require('../lib/stream-review');
test('persistent webcam edges contain the crop without stretching the face',()=>{
 const raw=Buffer.alloc(384*216*8,200);
 for(let i=0;i<8;i++)for(let y=28;y<87;y++)raw.fill(20,(i*216+y)*384,(i*216+y)*384+81);
 const result=analyse(raw,{x:0,y:.17,w:.26,h:.33,cx:.095,cy:.33},16/9);
 assert.equal(result.busy,false);
 for(const bands of [true,false]){
  const box=fitBox(result.camera,16/9,bands);
  assert.ok(box.x>=0&&box.x+box.w<=81/384+.001);
  assert.ok(box.y>=28/216-.001&&box.y+box.h<=87/216+.001);
  assert.ok(Math.abs((.095-box.x)/box.w-.5)<.1);
  assert.ok(Math.abs(box.w*16/9/box.h-1080/(bands?676:768))<.001);
 }
});
test('persistent clutter reserves bands, a single flash does not',()=>{
 const raw=Buffer.alloc(384*216*8);
 for(let i=0;i<raw.length;i+=2)raw[i]=255;
 assert.equal(analyse(raw,null,16/9).busy,true);
 raw.fill(0,384*216);
 assert.equal(analyse(raw,null,16/9).busy,false);
});
test('gold overlay spans the whole edit, keeps the seam and responds to settings',()=>{
 const opts=studioOptions({titlePlacement:'overlay',titleY:277,titleScale:.8,gameY:1.5,zoom:4},{});
 assert.equal(opts.gameY,1);assert.equal(opts.zoom,4);
 const clip={...opts,titleStyle:'gold',hook:'How did that happen?',start:4,end:21,gameTop:true,layout:'camera',captions:[{start:6,end:7,text:'Wait!'}]};
 assert.equal(titleBands(clip),false);
 const events=captionsFor(clip).preview;
 assert.ok(events.some(e=>e.from===0&&e.to===17&&e.text.includes('540,277')&&e.text.includes('bord5')));
 assert.ok(events.some(e=>e.text.includes('540,1152')));
 assert.equal(titleBands({...clip,titlePlacement:'bands'}),true);
});
test('compact cut retains the setup and a reply that finishes late',()=>{
 const l=Array(50).fill(.05);
 const cut=s=>chooseBounds(12,s,50,45,l,l,'compact',2);
 const short=cut([]);
 assert.ok(short.end-short.start<=15&&short.start<=10&&short.end>=14);
 const story=cut([{start:6,end:9,text:'Can you win?'},{start:10,end:13,text:'Wait!'},{start:14,end:28,text:'Yes, I can.'}]);
 assert.ok(story.start<=6&&story.end>=28);
});
test('only long estimated repetitions are condensed and flagged',()=>{
 const text='I think think think think think think think I can do this.';
 const [a,b,c]=cleanCues([{text,timing:'estimated'},{text},{text:'No no no!',timing:'estimated'}]);
 assert.equal(a.text,'I think I can do this.');assert.equal(a.loopAdjusted,true);
 assert.equal(b.text,text);assert.equal(c.text,'No no no!');
});
test('a shared stage is distinct from an inset host and a passing guest',()=>{
 const {groupScene}=require('../public/framing');
 const group={faces:[{x:.18,y:.45,h:.2,score:.95},{x:.6,y:.42,h:.19,score:.92}]};
 assert.ok(groupScene(Array(10).fill(group)));
 assert.ok(!groupScene([group,...Array(9).fill({faces:group.faces.slice(0,1)})]));
});
test('story text remains white on the picture from first to last frame',()=>{
 const hook=require('../lib/radar').headline([{start:0,end:3,text:'She thinks he ate a normal chip.'}],0,5,'','');
 assert.equal(hook,'She thinks he ate a normal chip…');
 const clip={hook,start:0,end:19,captions:[],layout:'camera',titleStyle:'story',titlePlacement:'overlay'};
 const events=captionsFor(clip).preview;
 assert.equal(events.length,1);
 assert.ok(events[0].text.includes('540,330')&&events[0].text.includes('FFFFFF')&&!events[0].text.includes('18E9FF'));
 assert.equal(events[0].to,19);
 assert.equal(titleBands(clip),false);
});

test('HypeVault restores short highlighted groups after a repeated ASR word',()=>{
 const {presetSettings}=require('../lib/short-presets');
 const {timedWords}=require('../lib/short-captions');
 const cue={text:'I think think think think think think finally do a move and then I hang something.',start:0,end:6,timing:'estimated'};
 const [fixed]=cleanCues([cue],new Float32Array(96000).fill(.04));
 assert.equal(timedWords(fixed).length,11);
 assert.equal(cleanCues([fixed])[0],fixed);
 const clip={...presetSettings('viral-streamer'),layout:'camera',preset:'viral-streamer',start:0,end:6,titleStyle:'gold',hook:'Just let him play chess…'};
 for(const segment of [fixed,{...fixed,words:undefined}]){
  const focused=captionsFor({...clip,captions:[segment]}).preview.filter(e=>e.style==='Caption');
  assert.equal(focused.length,3);
  assert.ok(focused.every(event=>!event.text.includes('00F4FF')),'an estimate must never flash yellow');
  // Projects saved before the new style can still use the old reveal.
  const events=captionsFor({...clip,captionFlow:'reveal',captions:[segment]}).preview;
  const title=events.filter(e=>e.style==='Headline');
  assert.equal(title.length,1);
  assert.ok(title[0].text.includes('18E9FF')&&title[0].to===6);
  const words=events.filter(e=>e.style==='Caption');
  assert.equal(words.length,11);
  assert.ok(words.some(word=>word.text.includes('00F4FF')));
  for(const word of words){
   assert.ok(word.text.replace(/\{[^}]*\}/g,'').replace(/\\N/g,' ').split(' ').length<=4);
  }
 }
 const clean={text:'Oh, yeah, they pulled out.',start:1,end:3,timing:'estimated'};
 assert.equal(cleanCues([clean])[0],clean);
});
test('retain audible repetitions and correct only the known streamer name in direct address',()=>{
 const {repairRepetition}=require('../lib/stream-review');
 const samples=new Float32Array(32000);
 for(let i=0;i<10;i++)samples.fill(.2,i*3200,i*3200+1600);
 const cue={text:'I think think think think think think think I can do this.',start:0,end:2,timing:'estimated'};
 const fixed=repairRepetition(cue,samples);
 assert.ok(fixed.repetitionDetected);
 assert.equal(cleanCues([fixed])[0].text,cue.text);
 const name={text:'Jinxie, why?',words:[{text:'Jinxie,'},{text:'why?'}]};
 assert.equal(repairRepetition(name,samples,'Jynxzi').words[0].text,'Jynxzi,');
 assert.equal(repairRepetition(name,samples,'CaseOh'),name);
});
test('HypeVault keeps two outlined white lines around the camera seam for the entire clip',()=>{
 const settings=require('../lib/short-presets').presetSettings('viral-streamer');
 const {preview}=captionsFor({...settings,titleStyle:'story',preset:'viral-streamer',layout:'camera',hook:'He gave up a piece to make the game look real',start:0,end:61,captions:[]});
 assert.equal(preview.length,2);
 for(const [i,cue] of preview.entries()){
  assert.equal(cue.style,'Headline');
  assert.equal(cue.from,0);
  assert.equal(cue.to,61);
  assert.ok(cue.text.includes('540,'+(i?799:737)));
  assert.match(cue.text,/FFFFFF.*08080C.*bord4/);
 }
});
test('HypeVault facecam on top keeps the title on the seam and the captions over gameplay',()=>{
 const settings=require('../lib/short-presets').presetSettings('viral-streamer');
 const clip={...settings,preset:'viral-streamer',layout:'camera',hook:'Let me lock in…',start:0,end:17.9,captions:[{start:1,end:3,text:'Wait here.'}]};
 const events=captionsFor(clip).preview;
 assert.equal(studioOptions(clip,{}).titleY,768);
 assert.ok(events.some(e=>e.style==='Headline'&&e.to===17.9&&e.text.includes('540,768')));
 assert.ok(events.some(e=>e.style==='Caption'&&e.text.includes('540,1196')&&e.text.includes('WAIT')&&e.text.includes('HERE.')));
 assert.ok(captionsFor({...clip,layout:'track'}).preview.some(e=>e.style==='Headline'&&e.text.includes('540,330')));
 assert.ok(captionsFor({...clip,titleY:632}).preview.some(e=>e.text.includes('540,632')));
});
