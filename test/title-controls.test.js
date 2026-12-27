'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const title=require('../public/title-controls');
const {studioOptions}=require('../lib/editor');
const {captionsFor,safeZone,contextTopFor,titleBelowTabsY}=require('../lib/short-captions');
const {recommend}=require('../lib/scene-hook');
const base={
 titleStyle:'vault',titlePlacement:'overlay',titleTint:'claugh',titleY:330,
 layout:'fit',inputMedia:{width:1920,height:1080},start:12,end:27,
 hook:'A gift in a box',hookEnabled:true,hookAccent:'box',
 captions:[{start:14,end:16,text:'Pick the smaller one.'}]
};
const text=clip=>captionsFor(clip).preview.filter(c=>c.titleBox);
const noTitle={enabled:false,skip:true,code:'context',hook:'',hookAccent:'',reason:'De opening vertelt genoeg.'};
const suggested={enabled:true,skip:false,code:'stakes',hook:'Is this the right box?',hookAccent:'box',reason:'De vraag blijft open.'};

test('Legacy visibility survives save. With and without title keep the same editable text',()=>{
 for(const enabled of [true,false]){
  const saved=studioOptions({},{...base,hookEnabled:enabled});
  assert.equal(saved.titleMode,enabled?'on':'off');
  assert.equal(saved.hook,base.hook);
  assert.equal(saved.hookEnabled,enabled);
  const toggled=studioOptions({titleMode:enabled?'off':'on'},saved);
  assert.equal(toggled.hookEnabled,!enabled);
  assert.equal(toggled.hook,base.hook);
  assert.equal(text({...base,...toggled}).length,enabled?0:1);
 }
});
test('Auto uses a decision and reason. A manual title and lock survive changes to the cut',()=>{
 const clip={...base,locks:{camera:true,captions:true}};
 assert.equal(title.apply(clip,noTitle),true);
 assert.equal(clip.titleMode,'auto');
 assert.equal(clip.hookEnabled,false);
 assert.equal(clip.hook,'');
 assert.deepEqual(studioOptions(clip,{}).titleDecision,noTitle);
 assert.equal(title.apply(clip,suggested),true);
 assert.equal(clip.hook,suggested.hook);
 assert.equal(clip.hookEnabled,true);
 const saved=studioOptions({titleMode:'on',hook:'My own text'},clip);
 assert.equal(studioOptions({speed:1.2},saved).hook,'My own text');
 const locked={...saved,locks:{title:true}};
 const before=structuredClone(locked);
 assert.equal(title.apply(locked,noTitle),false);
 title.preset(locked,{titleY:999,titleStyle:'gold'});
 assert.deepEqual(locked,before);
});
test('A malformed recommendation never discards the original title',()=>{
 for(const result of [null,{},'no',false,{...suggested,reason:null},{...suggested,hook:' '},{...suggested,hook:'x'.repeat(91)}]){
  const clip=structuredClone(base);
  assert.equal(title.apply(clip,result),false);
  assert.deepEqual(clip,base);
 }
});
test('A style preset respects each protected edit group and leaves unlocked controls editable',()=>{
 const values={hook:'New',hookEnabled:false,titleScale:.6,cropX:.8,gameZoom:1.75,layout:'blur',gameTop:true,
  accent:'FFFF00',captionX:405,denoise:true,speed:1.4,hideCutaway:true,outputSize:720};
 const locks={title:true,camera:true,gameplay:true,layout:true,captions:true,audio:true,timeline:true,inserts:true,output:true};
 const doc={...base,locks};
 title.preset(doc,values);
 assert.deepEqual(doc,{...base,locks});
 doc.locks.audio=false;
 title.preset(doc,values);
 assert.deepEqual(doc,{...base,locks,denoise:true});
});
test('Only the first and last retained source edges define the title request',()=>{
 const segments=[{start:12,end:14},{start:20,end:24}];
 const {start,end,speed}=title.request({...base,segments,speed:1.5});
 assert.deepEqual({start,end,speed},{start:12,end:24,speed:1.5});
 assert.equal(recommend({captions:[]}).enabled,false);
});
test('Auto recomputes synchronously over retained scenes and adjusted output time',()=>{
 const selected={...base,segments:[{start:12,end:15},{start:19,end:26}],
  captions:[
   {start:12,end:14,text:'Pick a card.'},
   {start:16,end:17,text:'Moving on to our next round.'},
   {start:19,end:21,text:'Shuffle the deck.'},
   {start:22,end:24,text:'That’s my card!'}
  ]};
 const clip={narrative:{beats:[{start:12,end:15},{start:16,end:17},{start:22,end:25}]}};
 const after=structuredClone(selected);
 after.titleMode='auto';
 const choice=title.review(after,clip);
 assert.equal(choice.enabled,true);
 assert.equal(choice.hook,'Can they find the chosen card?');
 assert.equal(title.review({...after,speed:.5},clip).code,'opening');
 assert.equal(title.review({...after,segments:[{start:12,end:26}]},clip).code,'review');
 assert.equal(title.review(after,{uncertainSpeech:true}).code,'review');
 assert.equal(title.apply(after,choice),true);
 const later=structuredClone(after);
 later.segments[1].end=21.5;
 assert.equal(title.recut(after,later,clip),true);
 assert.equal(later.hookEnabled,false);
 assert.equal(later.titleDecision.code,'payoff');
 assert.deepEqual(later.captions,after.captions);
 const restored={...later,segments:after.segments};
 assert.equal(title.recut(later,restored,clip),true);
 assert.equal(restored.hook,choice.hook);
 assert.equal(restored.titleMode,'auto');
 assert.equal(title.recut(restored,{...restored,titleY:421},clip),false);
 for(const change of [{titleMode:'on'},{titleMode:'off'},{locks:{title:true}}]){
  const manual={...restored,...change,segments:later.segments};
  assert.equal(title.recut(restored,manual,clip),false);
  assert.equal(manual.hook,choice.hook);
 }
});
test('Appearance reset is isolated from title choice, captions, audio, framing and edits',()=>{
 const doc={...base,titleMode:'off',hookEnabled:false,locks:{captions:true},gameTop:true,
  titleStart:2,titleEnd:5,titleColor:'ABCDEF',titleFont:'Georgia',titleOutline:0,
  titleEmojiScale:.85,titleX:310,layers:[{name:'Audio'}],segments:[{start:12,end:26}]};
 const initial=structuredClone(doc);
 title.resetStyle(doc);
 for(const key of ['titleMode','hook','hookEnabled','gameTop','locks','layout','captions','layers','segments'])
  assert.deepEqual(doc[key],initial[key]);
 for(const [key,value] of Object.entries(title.defaults))assert.equal(doc[key],value);
});
test('On-screen title has independent font, colors, outline, manual wrap and output clock',()=>{
 const edits={titleMode:'on',titleStart:1.25,titleEnd:4.7,titleFont:'Georgia',
  titleManualBreak:2,titleColor:'1245a6',titleAccentColor:'1122aa',titleX:406,
  titleManualPosition:true,titleY:300,titleOutline:0};
 const clip={...base,...studioOptions(edits,base)};
 const rows=text(clip);
 assert.deepEqual(rows.map(c=>c.text.replace(/\{[^}]*\}/g,'')),['A gift','in a box']);
 assert.ok(rows.every(c=>c.from===1.25&&c.to===4.7&&c.text.includes('\\fnGeorgia')&&c.text.includes('\\bord0')));
 assert.equal(rows[0].titleBox.x,406);
 assert.equal(rows[0].titleBox.y,300);
 assert.ok(rows[0].text.includes('A64512'));
 assert.ok(rows[1].text.includes('AA2211&}box'));
 assert.ok(captionsFor(clip).ass.includes('Dialogue: 2,0:00:01.25,0:00:04.70,Headline'));
 const speech=c=>captionsFor(c).preview.filter(c=>c.style==='Caption');
 assert.deepEqual(speech(clip),speech({...clip,...title.defaults}));
});
test('Title timing respects trims. A start past the last frame produces a visible diagnostic',()=>{
 const short={...base,end:14,titleStart:1.5,titleEnd:8};
 assert.equal(text(short)[0].to,2);
 const outside={...short,titleStart:4};
 assert.deepEqual(text(outside),[]);
 assert.ok(captionsFor(outside).warnings.some(w=>w.includes('buiten de montage')));
});
test('Manual placement overrides landscape alignment, even at automatic preset positions',()=>{
 assert.equal(text(base)[0].titleBox.y,656);
 for(const titleY of [300,330,768]){
  const row=text({...base,titleY,titleManualPosition:true})[0];
  assert.equal(row.titleBox.y,titleY);
 }
});
test('Below For You measures the whole visible CLAUGH title on demand, leaving saved anchors alone',()=>{
 const art={'😭':{rgba:'stub'},'😂':{rgba:'stub'}};
 for(const safeZone of ['tiktok','shorts'])for(const safeInset of [0,45,120])
 for(const hook of ['Wait?! 😭😂','They all know Kai?! 😂 😭','An unusually long sentence to test both lines with small letters']){
  const clip={...base,hook,safeZone,safeInset,titleY:300,titleManualPosition:true,titleOutline:12,
   titleEmojiScale:1.35,titleEmojiY:-40};
  const before=structuredClone(clip);
  const titleY=titleBelowTabsY(clip,[],art);
  assert.deepEqual(clip,before);
  const rows=captionsFor({...clip,titleY},null,art).preview;
  const tops=rows.map(c=>c.titleBox?.top??(c.style==='TitleEmoji'?c.y-c.size/2:Infinity));
  assert.ok(Math.min(...tops)>=contextTopFor(clip)+4,hook);
  assert.equal(captionsFor(clip,null,art).preview.find(c=>c.titleBox).titleBox.y,300);
 }
 assert.ok(titleBelowTabsY({...base,hook:'Wait?'})<titleBelowTabsY({...base,hook:'They all know Kai?!',titleManualBreak:3}));
 assert.equal(titleBelowTabsY({...base,hook:''}),300);
 assert.equal(titleBelowTabsY({...base,titleStyle:'gold'}),300);
 assert.equal(text(base)[0].titleBox.y,656);
});
test('Below For You avoids simultaneous notes and subtitles without reserving unrelated times',()=>{
 const clip={...base,captionStyle:'claugh',titleStart:1,titleEnd:3,hook:'A gift in a box'};
 const y=titleBelowTabsY(clip);
 const layer={style:'Explanation',from:2,to:4,contextBounds:{top:320,bottom:449,left:210,right:940}};
 const caption={style:'Caption',from:2,to:4,text:'{\\pos(540,505)\\fs80}Look'};
 assert.equal(titleBelowTabsY(clip,[{...layer,from:3}]),y);
 assert.equal(titleBelowTabsY(clip,[{...layer,contextBounds:{...layer.contextBounds,right:115}}]),y);
 const titleY=titleBelowTabsY(clip,[caption,layer]);
 assert.ok(text({...clip,titleY,titleManualPosition:true})[0].titleBox.top>557);
});
test('raised or enlarged artwork warns when it can cover the first line but leaves the chosen position intact',()=>{
 const art={'😭':{rgba:'stub'},'😂':{rgba:'stub'}};
 const cue={...base,hook:'They all know Kai?! 😭😂',titleFont:'Verdana',titleScale:.89,titleOutline:10,
  safeInset:45,titleEmojiScale:1.35,titleEmojiY:-40};
 const check=patch=>captionsFor({...cue,...patch},null,art);
 const out=check({});
 assert.match(out.titleWarnings.join(' '),/bovenste titelregel/);
 assert.ok(out.titleWarnings.every(w=>out.warnings.includes(w)));
 const icon=o=>o.preview.find(c=>c.style==='TitleEmoji');
 assert.equal(icon(out).y,icon(check({titleEmojiY:0})).y-40);
 for(const titleFont of ['TikTok Sans Black','Arial Black','Verdana','Georgia']){
  for(const hook of ['They all know Kai?! 😭😂','Ron and Lacy let AI play GeoGuessr 😂','Wait?! 😭']){
   assert.doesNotMatch(check({titleFont,hook,safeInset:0,titleScale:1,titleOutline:4,titleEmojiScale:1,titleEmojiY:0}).titleWarnings.join(' '),/bovenste titelregel/);
  }
 }
 for(const patch of [{hook:'Wait?! 😭'},{hook:'Kai?!'},{titleEmojiY:40},{hookEnabled:false}])
  assert.doesNotMatch(check(patch).titleWarnings.join(' '),/bovenste titelregel/);
});
test('paired title faces leave space for the descender in play while preserving the upper picture edge',()=>{
 const art={'😭':{rgba:'stub'},'😂':{rgba:'stub'}};
 const hook='Ron and Lacy let AI play GeoGuessr 😂';
 const single=captionsFor({...base,hook},null,art).preview;
 const pair=captionsFor({...base,hook:hook+'😭'},null,art).preview;
 const [first,second]=pair.filter(c=>c.titleBox).map(c=>c.titleBox);
 const icons=pair.filter(c=>c.style==='TitleEmoji');
 assert.equal(icons.length,2);
 assert.ok(icons.every(c=>c.y-c.size/2>first.bottom));
 assert.equal((first.top+second.bottom)/2,656);
 assert.equal(single.find(c=>c.style==='TitleEmoji').y,700);
 const distant=captionsFor({...base,hook:'They all know Kai?! 😭😂'},null,art).preview;
 assert.equal(distant.find(c=>c.style==='TitleEmoji').y,700);
});
test('Safety hints match the rendered title interval and visible caption rows',()=>{
 const clip={...base,titleY:1100,titleManualPosition:true,captionStyle:'claugh',captionSize:100,
  captions:[{start:12,end:14,text:'Two spoken words.',manual:true}]};
 const overlap=captionsFor(clip);
 assert.match(overlap.titleWarnings.join(' '),/overlappen/);
 assert.ok(overlap.titleWarnings.every(w=>overlap.warnings.includes(w)));
 assert.doesNotMatch(captionsFor({...clip,titleStart:2.1}).titleWarnings.join(' '),/overlappen/);
 assert.match(captionsFor({...clip,titleY:120}).titleWarnings.join(' '),/veilige zone/);
 assert.deepEqual(captionsFor({...clip,hookEnabled:false}).titleWarnings,[]);
});
test('A matching automatic title keeps approved trailing artwork without system fallback',()=>{
 const original={...base,hook:suggested.hook+' 😭😂',hookAccent:'right'};
 title.apply(original,suggested);
 assert.equal(original.hook,suggested.hook+' 😭😂');
 assert.equal(original.hookAccent,'right');
 assert.equal(studioOptions(original,{}).hook,original.hook);
 const out=captionsFor({...base,hook:'Not 😭 at the end 😂'},null,{});
 assert.doesNotMatch(out.ass,/😭|😂/u);
 assert.match(out.titleWarnings.join(' '),/achteraan/);
 assert.match(out.titleWarnings.join(' '),/ontbreekt/);
});
test('Manual colors and font names cannot insert subtitle tags',()=>{
 const clip={...base,...studioOptions({titleFont:'Arial\\pos(1,1)',titleColor:'#FF0000',titleAccentColor:'1122ff\\bord99',
  titleOutline:99,titleManualBreak:-3,titleEmojiScale:10,titleX:-1},base)};
 assert.equal(clip.titleFont,'TikTok Sans Black');
 assert.equal(clip.titleOutline,12);
 assert.equal(clip.titleAccentColor,null);
 assert.equal(clip.titleManualBreak,0);
 assert.equal(clip.titleEmojiScale,1.35);
 assert.equal(clip.titleX,0);
 assert.doesNotMatch(captionsFor(clip).ass,/\\pos\(1,1\)|\\bord99/);
});
test('Text and both emoji share timing, stay inside side margins, and keep the active font',()=>{
 const art={'😭':{rgba:'stub'},'😂':{rgba:'stub'}};
 for(const titleFont of ['TikTok Sans Black','Arial Black','Verdana','Georgia'])
 for(const titleX of [0,540,1080])for(const safeZoneName of ['tiktok','shorts']){
  const clip={...base,titleFont,titleX,safeZone:safeZoneName,safeInset:45,titleStart:1.5,titleEnd:3.75,
   hook:'A longer sentence with an emoji pair 😭😂',titleEmojiScale:1.35,titleEmojiX:80,titleEmojiY:-32};
  const rows=captionsFor(clip,null,art).preview;
  const zone=safeZone(clip);
  const icons=rows.filter(c=>c.style==='TitleEmoji'),lines=rows.filter(c=>c.titleBox);
  assert.equal(icons.length,2);
  assert.ok(icons[0].x+icons[0].size<icons[1].x);
  assert.ok(lines.every(c=>c.text.includes('\\fn'+titleFont)));
  assert.ok(lines.every(c=>c.titleBox.left>=zone.left-1&&c.titleBox.right<=1080-zone.right+1));
  assert.ok(icons.every(c=>c.x>=zone.left&&c.x+c.size<=1080-zone.right));
  assert.ok([...lines,...icons].every(c=>c.from===1.5&&c.to===3.75));
 }
});
test('Six synthetic libass frames keep the chosen colors and measured position inside the active interval',async t=>{
 const fs=require('node:fs/promises'),path=require('node:path');
 const media=require('../lib/media');
 const root=path.resolve(__dirname,'..','test-output');
 const run='title-'+require('node:crypto').randomUUID(),directory=path.join(root,run);
 const previous=process.env.CLIPVERSE_TEST_RUN;
 await fs.mkdir(directory,{recursive:true});
 process.env.CLIPVERSE_TEST_RUN=run;
 t.after(async()=>{
  if(previous===undefined)delete process.env.CLIPVERSE_TEST_RUN;
  else process.env.CLIPVERSE_TEST_RUN=previous;
  if(path.dirname(directory)===root&&path.basename(directory)===run)await fs.rm(directory,{recursive:true,force:true});
 });
 const fonts=['TikTok Sans Black','Arial Black','Verdana','Georgia'];
 const frames=fonts.map((titleFont,i)=>captionsFor({...base,captions:[],titleX:450,titleY:420,titleManualPosition:true,
  titleColor:'FFFFFF',titleAccentColor:'FD6655',hook:'A bright box',titleFont,titleStart:(i+1)/2,titleEnd:(i+2)/2}));
 const ass=frames[0].ass.split('Dialogue: ')[0]+frames.flatMap(f=>f.ass.split('\n').filter(l=>l.startsWith('Dialogue: '))).join('\n');
 await fs.writeFile(path.join(directory,'title.ass'),ass);
 const {data}=await media.run(['-filter_threads','1','-f','lavfi','-i','color=black:s=540x960:r=2:d=3',
  '-vf',"ass=title.ass:fontsdir='../../public/fonts',format=rgb24",'-threads','1','-f','rawvideo','pipe:1'],
  undefined,undefined,directory,undefined,true);
 const length=540*960*3;
 assert.equal(data.length,length*6);
 for(let i=0;i<6;i++){
  let left=540,right=0,top=960,bottom=0,white=0,accent=0;
  for(let n=0;n<length;n+=3){
   const j=i*length+n;
   if(data[j]<160)continue;
   const x=n/3%540,y=Math.floor(n/3/540);
   left=Math.min(x,left);right=Math.max(x,right);top=Math.min(y,top);bottom=Math.max(y,bottom);
   if(data[j+1]>180&&data[j+2]>180)white++;
   if(data[j]-data[j+1]>60)accent++;
  }
  if(i===0||i===5){assert.equal(white+accent,0);continue}
  const box=frames[i-1].preview[0].titleBox;
  assert.ok(white>100&&accent>50,fonts[i-1]+' should show both colors');
  assert.ok(left>=box.left/2-2&&right<=box.right/2+2,fonts[i-1]+' should fit the preview width');
  assert.ok(top>=box.top/2-2&&bottom<=box.bottom/2+2,fonts[i-1]+' should fit the preview height');
  assert.ok(Math.abs((left+right)/2-225)<8&&Math.abs((top+bottom)/2-210)<8,fonts[i-1]+' should stay centered');
 }
});

test('legacy import can add a first title without reviving hidden or rejected suggestions',()=>{
 const empty={...base,directDraft:true,hook:'',hookEnabled:false,titleMode:'auto'};
 const typed={hook:'An actual title'};
 assert.equal(studioOptions(typed,empty).hookEnabled,true);
 for(const blocked of [{titleMode:'off'},{locks:{title:true}},{directDraft:false},{titleDecision:{enabled:false,code:'skip',reason:'Clear from speech'}}]){
  assert.equal(studioOptions(typed,{...empty,...blocked}).hookEnabled,false);
 }
 for(const explicit of [{hookEnabled:false},{titleMode:'auto'},{titleMode:'off'},{hook:' '}])assert.equal(studioOptions({...typed,...explicit},empty).hookEnabled,false);
});
