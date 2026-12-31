const test=require('node:test');
const assert=require('node:assert/strict');
const {captionsFor,claughCaptions,editCaption,estimateCaption,montageCaptions}=require('../lib/short-captions');
test('listen stays in the retained source segment when the story jumps back and forth',()=>{
 const {auditionWindow}=require('../lib/short-captions');
 const parts=[{start:0,end:12},{start:687,end:696},{start:12,end:16}];
 const before=JSON.stringify(parts);
 assert.deepEqual(auditionWindow({start:687.2,end:687.8},parts),{start:687,end:688.25,focus:687.2,partial:false});
 assert.deepEqual(auditionWindow({start:11.9,end:12.3},parts),{start:11.9-.55,end:12,focus:11.9,partial:true});
 assert.equal(auditionWindow({start:12,end:13},parts).start,12);
 for(const cue of [null,{}, {start:13,end:12}, {start:40,end:40.1}, {start:16,end:17}, {start:NaN,end:1}])
  assert.equal(auditionWindow(cue,parts),undefined);
 assert.equal(JSON.stringify(parts),before);
});
const sentence='Take a card';
const words=sentence.split(' ').map((text,i)=>({text,start:i/2,end:(i+1)/2}));
const cue={start:0,end:1.5,text:sentence,words};
// Existing projects retain the original reveal. New projects use focus.
const clip={...claughCaptions,captionFlow:'reveal',start:0,end:2,captions:[cue]};
const plain=text=>text.replace(/\{[^}]*\}/g,'').replace(/\\N/g,' ');

test('one spoken word in yellow, invisible future words reserve the final two rows',()=>{
 const {preview,ass}=captionsFor(clip);
 assert.equal(preview.length,3);
 assert.match(ass,/Style: Caption,Arial Black,.*,-1,0,0,0,82,/);
 preview.forEach(({text,reserve='',from,to},i)=>{
  assert.ok(ass.includes(text+(reserve?'{\\alpha&HFF&}'+reserve:'')));
  assert.ok(text.includes('\\pos(540,1196)'));
  assert.equal(plain(text+reserve),sentence.toUpperCase());
  assert.equal(plain(text),words.slice(0,i+1).map(w=>w.text.toUpperCase()).join(' '));
  assert.deepEqual([from,to],[words[i].start,words[i].end]);
  assert.deepEqual([...text.matchAll(/\{\\1c&H00F4FF&\}([^{}]+)/g)].map(m=>m[1]),[words[i].text.toUpperCase()]);
 });
});

test('short pauses remove the highlight, long pauses hide the caption even after one word',()=>{
 const gap=editCaption(cue,'end',.4,0);
 const events=captionsFor({...clip,captions:[gap]}).preview;
 assert.equal(events[1].from,.4);
 assert.equal(events[1].to,.5);
 assert.doesNotMatch(events[1].text,/\\1c/);
 const paused=editCaption(cue,'end',.15,0);
 const quiet=captionsFor({...clip,captions:[paused]}).preview;
 assert.equal(quiet[0].to,.15);
 assert.equal(quiet[1].from,.5);
 assert.equal(plain(quiet[1].text),'A');
});

test('one speed conversion covers partial words, reordered shots, flags and untimed rows',()=>{
 const cuts={segments:[{start:80,end:81},{start:5,end:6},{start:9,end:11}],captions:[
  {text:'last',start:10,end:11},
  {text:'A B C',manual:true,start:4,end:7,words:[
   {text:'A',start:4.7,end:5.1},{text:'B',start:5.2,end:5.7,estimated:true},{text:'C',start:5.8,end:6.1}]},
  {text:'First',start:80,end:81,words:[{text:'First',start:80.1,end:80.9,checkText:true}]}]};
 const before=structuredClone(cuts);
 const normal=montageCaptions(cuts);
 assert.deepEqual(normal.map(c=>c.text),['First','B','last']);
 for(const speed of [.5,1.25,2]){
  const scale=x=>({...x,start:x.start/speed,end:x.end/speed});
  assert.deepEqual(montageCaptions(cuts,speed),normal.map(c=>({...scale(c),words:c.words?.map(scale)})));
 }
 assert.deepEqual(cuts,before);
});

test('editing one word preserves its neighbours, sync and manual flag across montage cuts',()=>{
 const changed=editCaption(cue,'text','ticket',2);
 const timed=editCaption(changed,'start',1.08,2);
 assert.equal(timed.text,'Take a ticket');
 assert.equal(timed.words[2].start,1.08);
 assert.deepEqual(timed.words.slice(0,2),words.slice(0,2));
 assert.equal(cue.words[2].text,'card');
 const captions=montageCaptions({segments:[{start:.5,end:1.5}],captions:[timed]});
 assert.equal(captions[0].manual,true);
 const last=captionsFor({...clip,captions}).preview.at(-1);
 assert.equal(last.from,.58);
 assert.equal(plain(last.text),'A TICKET');
 assert.equal(editCaption(cue,'start',.49,1),null);
 assert.equal(editCaption(cue,'end',1.51,2),null);
 assert.equal(editCaption(cue,'end',NaN,2),null);
 assert.equal(editCaption(cue,'text','two words',1),null);
});

test('spelling fixes preserve times, cue resizing scales word times and structural changes lose stale alignment',()=>{
 const fixed=editCaption(cue,'text','Take a cart!');
 assert.deepEqual(fixed.words[2],{...words[2],text:'cart!'});
 assert.deepEqual(editCaption(fixed,'end',3).words.map(w=>[w.start,w.end]),[[0,1],[1,2],[2,3]]);
 assert.equal(editCaption(fixed,'text','Different sentence').words,undefined);
 assert.equal(editCaption(fixed,'text','Three different words').words,undefined);
 assert.deepEqual(editCaption(cue,'text','Take card card').words,[words[0],{...words[1],text:'card'},words[2]]);
 assert.deepEqual(editCaption(fixed,'text','The cart').words,[
  {text:'The',start:0,end:1,estimated:true},{...words[2],text:'cart'}
 ]);
 assert.equal(editCaption(fixed,'start',2),null);
});

test('deletions and insertions leave anchors intact and never steal a neighbour’s time',()=>{
 const marked=editCaption(cue,'emphasis',false,2);
 const shorter=editCaption(marked,'text','Take card');
 assert.deepEqual(shorter.words,[words[0],{...words[2],emphasis:false}]);
 const revised=editCaption(shorter,'text','Take this red card');
 assert.deepEqual(revised.words,[words[0],{text:'this',start:.5,end:.75,estimated:true},
  {text:'red',start:.75,end:1,estimated:true},{...words[2],emphasis:false}]);
 assert.match(captionsFor({...clip,captions:[revised]}).warnings.join(' '),/geschatte/);
 const crowded=editCaption({...cue,timing:'aligned'},'text','Take a red card');
 assert.equal(crowded.words,undefined);
 assert.equal(crowded.timing,undefined);
 assert.match(captionsFor({...clip,captions:[crowded]}).warnings.join(' '),/segmenttijdcodes/);
});

test('visual group breaks and word overrides take precedence over group and clip defaults',()=>{
 const grouped=editCaption(cue,'wordsPerGroup',2);
 const events=item=>captionsFor({...clip,captions:[item]}).preview;
 assert.deepEqual(events(grouped).map(c=>plain(c.text)),['TAKE','TAKE A','CARD']);
 const split=editCaption(cue,'breakBefore',true,1);
 assert.deepEqual(events(split).map(c=>plain(c.text)),['TAKE','A','A CARD']);
 const muted=editCaption(split,'emphasis',false);
 const marked=editCaption(muted,'emphasis',true,2);
 const accents=item=>events(item).map(c=>c.text.includes('\\1c&H'));
 assert.deepEqual(accents(marked),[false,false,true]);
 assert.deepEqual(accents(editCaption(marked,'emphasis',undefined,2)),[false,false,false]);
 assert.deepEqual(accents(editCaption(cue,'emphasis',false,1)),[true,false,true]);
 assert.equal(editCaption(cue,'wordsPerGroup',9),null);
 assert.equal(editCaption(cue,'breakBefore',true,0),null);
 assert.equal(editCaption(cue,'speaker','x'.repeat(49)),null);
 assert.equal(editCaption(cue,'emphasis','yes'),null);
 assert.equal(editCaption(cue,'text','x'.repeat(2001)),null);
});

test('manual word and speaker edits survive a SQLite revision reload with identical ASS and preview',t=>{
 const {DatabaseSync}=require('node:sqlite');
 const {repository}=require('../lib/versions');
 const db=new DatabaseSync(':memory:');
 t.after(()=>db.close());
 db.exec('CREATE TABLE records(id TEXT PRIMARY KEY,kind TEXT NOT NULL,body TEXT NOT NULL)');
 const get=id=>JSON.parse(db.prepare('SELECT body FROM records WHERE id=?').get(id).body);
 const original={...clip,id:'caption',sourceId:'recording',revision:1};
 db.prepare("INSERT INTO records VALUES(?,'clip',?)").run(original.id,JSON.stringify(original));
 let row=editCaption(cue,'speaker','  Dana  ');
 for(const change of [['wordsPerGroup',3],['text','ticket',2],['start',1.05,2],['breakBefore',true,2],['emphasis',false,1]])row=editCaption(row,...change);
 const edited={...original,revision:2,captions:[row]};
 assert.equal(repository(db,get).commit(original,edited),true);
 const reopened=repository(db,get).load(get(original.id),2);
 assert.equal(reopened.captions[0].speaker,'Dana');
 assert.deepEqual(reopened.captions,[row]);
 assert.deepEqual(captionsFor(reopened),captionsFor(edited));
 assert.doesNotMatch(captionsFor(reopened).ass,/Dana/i);
 assert.deepEqual(repository(db,get).load(edited,1).captions,[cue]);
});

test('manual cues opt into editable estimates without overwriting existing alignment',()=>{
 assert.equal(estimateCaption(cue),null);
 const estimated=estimateCaption({text:sentence,start:0,end:1.5});
 assert.equal(estimated.timing,'estimated');
 assert.equal(estimated.manual,true);
 assert.deepEqual(estimated.words,words);
 assert.match(captionsFor({...clip,captions:[estimated]}).warnings.join(' '),/geschatte/);
 assert.equal(estimateCaption({text:'a '.repeat(101),start:0,end:15}),null);
});

test('libass keeps the first spoken word still and the second line invisible until spoken',async t=>{
 const fs=require('node:fs/promises');
 const path=require('node:path');
 const {randomUUID}=require('node:crypto');
 const media=require('../lib/media');
 const directory=path.join(__dirname,'..','test-output','caption-'+randomUUID());
 const previous=process.env.CLIPVERSE_TEST_RUN;
 process.env.CLIPVERSE_TEST_RUN=path.basename(directory);
 t.after(async()=>{
  if(previous===undefined)delete process.env.CLIPVERSE_TEST_RUN;
  else process.env.CLIPVERSE_TEST_RUN=previous;
  await fs.rm(directory,{recursive:true,force:true});
 });
 await fs.mkdir(directory,{recursive:true});
 await fs.writeFile(path.join(directory,'words.ass'),captionsFor(clip).ass);
 const {data}=await media.run(['-filter_threads','1','-f','lavfi','-i','color=black:s=540x960:r=2:d=1.5',
   '-vf','ass=words.ass,format=rgb24','-threads','1','-f','rawvideo','pipe:1'],undefined,undefined,directory,undefined,true);
 const firstWord=[],bottom=[];
 for(let i=0;i<3;i++){
  const mask=[];
  let lower=0;
  for(let y=530;y<660;y++)for(let x=120;x<420;x++){
   if(data[((i*960+y)*540+x)*3]<140)continue;
   if(y>=598)lower++;
   else if(x<270)mask.push(y*540+x);
  }
  firstWord.push(mask);bottom.push(lower);
 }
 assert.ok(firstWord[0].length>100);
 assert.deepEqual(bottom.slice(0,2),[0,0]);
 assert.ok(bottom[2]>100);
 for(const mask of firstWord.slice(1)){
  assert.ok(Math.abs(mask[0]-firstWord[0][0])<2);
  assert.ok(Math.abs(mask.length-firstWord[0].length)<20);
 }
});

test('new CLAUGH captions keep the group still and change only the spoken word, never a future or previous word',()=>{
 const {preview,ass}=captionsFor({...clip,...claughCaptions});
 assert.equal(claughCaptions.captionFlow,'focus');
 assert.equal(claughCaptions.color,'FFFFFF');
 assert.equal(claughCaptions.accent,'FFF400');
 assert.equal(preview.length,3);
 assert.ok(!ass.includes('\\alpha&HFF&'));
 for(const [i,event] of preview.entries()){
  assert.equal(plain(event.text),'TAKE A CARD');
  assert.equal(event.reserve,undefined);
  assert.deepEqual([event.from,event.to],[i/2,(i+1)/2]);
  assert.ok(ass.includes(event.text));
  assert.deepEqual([...event.text.matchAll(/\{\\1c&H00F4FF&\}([^{}]+)\{\\1c\}/g)].map(m=>m[1]),[words[i].text.toUpperCase()]);
 }
 const saved={...clip};delete saved.captionFlow;
 assert.deepEqual(captionsFor(saved).preview,captionsFor(clip).preview);
});

test('colored words never start early at a fractional onset, even across a pause',()=>{
 const spoken=[{text:'Look',start:5.104,end:5.27},{text:'at',start:5.377,end:5.5},{text:'this',start:5.5,end:5.778}];
 const caption={start:5,end:5.9,text:'Look at this',words:spoken,timing:'aligned'};
 const {preview}=captionsFor({...claughCaptions,start:5,end:6,captions:[caption]});
 assert.ok(preview.every(e=>plain(e.text)==='LOOK AT THIS'));
 assert.equal(preview[0].text.includes('\\1c'),false);
 const colored=preview.filter(e=>e.text.includes('\\1c'));
 assert.deepEqual(colored.map(e=>e.from),[.11,.38,.50]);
 assert.equal(colored[0].to,.27);
 assert.ok(preview.some(e=>e.from===.27&&e.to===.38&&!e.text.includes('\\1c')));
 assert.ok(preview.every((e,i)=>e.to>e.from&&(!i||preview[i-1].to<=e.from)));
 assert.equal(preview.at(-1).text.includes('\\1c'),false);
});

test('unsupported guesses stay white, correcting a single word enables that word only',()=>{
 const raw=estimateCaption({start:0,end:1.5,text:sentence});
 const render=c=>captionsFor({...clip,...claughCaptions,captions:[c]});
 const result=render(raw);
 assert.equal(plain(result.preview[0].text),'TAKE A CARD');
 assert.ok(result.preview.every(e=>!e.text.includes('\\1c')));
 assert.match(result.warnings.join(' '),/blijven wit/);
 const revised=editCaption(raw,'start',.54,1);
 assert.equal(render(revised).preview.filter(e=>e.text.includes('\\1c')).length,1);
 assert.equal(render(revised).preview.find(e=>e.text.includes('\\1c')).from,.54);
 const mixed={...cue,words:words.map((w,i)=>({...w,estimated:i===1}))};
 const actions=render(mixed).preview.filter(e=>e.text.includes('\\1c'));
 assert.deepEqual(actions.map(e=>e.from),[0,1]);
 assert.equal(render({...cue,words:undefined}).preview[0].text.includes('\\1c'),false);
});

test('focus respects per-word emphasis, color and explicit phrase boundaries',()=>{
 const separate=editCaption(cue,'breakBefore',true,1);
 const manual=editCaption(separate,'emphasis',false,2);
 const {preview}=captionsFor({...clip,...claughCaptions,accent:'00FF11',captions:[manual]});
 assert.deepEqual(preview.map(e=>plain(e.text)),['TAKE','A CARD','A CARD']);
 assert.deepEqual(preview.map(e=>e.text.includes('11FF00')),[true,true,false]);
 const {studioOptions}=require('../lib/editor');
 assert.equal(studioOptions({captionFlow:'focus'},clip).captionFlow,'focus');
 assert.equal(studioOptions({captionFlow:'other'},clip).captionFlow,'reveal');
 assert.equal(require('../lib/versions').snapshot({...clip,captionFlow:'focus'}).captionFlow,'focus');
});

test('Focus keeps a doubtful spelling white between measured words without moving its neighbours',()=>{
 const row={...cue,timing:'aligned',speaker:'A',words:words.map((w,i)=>({...w,checkText:i===1}))};
 const doc={...clip,...claughCaptions,captions:[row]};
 const original=JSON.stringify(doc),{preview,warnings}=captionsFor(doc);
 const at=(a,t)=>a.find(e=>e.from<=t&&t<e.to&&e.style==='Caption');
 assert.equal(claughCaptions.captionCheckText,true);
 assert.match(at(preview,.25).text,/1c&H\w+&\}TAKE/);
 assert.equal(plain(at(preview,.75).text),'TAKE A CARD');
 assert.doesNotMatch(at(preview,.75).text,/\\1c/);
 assert.match(at(preview,1).text,/1c&H\w+&\}CARD/);
 assert.ok(warnings.some(w=>w.includes('Twijfelwoorden')));
 assert.equal(JSON.stringify(doc),original);
 for(const changed of [editCaption(row,'checkText',false,1),editCaption(row,'text','my',1)]){
  const next=captionsFor({...doc,captions:[changed]}).preview;
  assert.match(at(next,.75).text,/1c&H\w+&\}(?:A|MY)/);
  assert.equal(at(next,.25).to,at(preview,.25).to);
  assert.match(at(next,.25).text,/1c&H\w+&\}TAKE/);
  assert.equal(at(next,1).from,1);
 }
});

test('Confidence control is opt-in for existing edits and independent of unresolved timing',()=>{
 const row={...cue,words:words.map(w=>({...w,checkText:true}))};
 const doc={...clip,captionFlow:'focus',captions:[row]};
 delete doc.captionCheckText;
 const colored=c=>captionsFor(c).preview.filter(x=>x.text.includes('\\1c')).length;
 assert.equal(colored(doc),3);
 assert.equal(colored({...doc,captionCheckText:true}),0);
 const option=require('../lib/editor').studioOptions;
 const stored=require('../lib/versions').snapshot({...doc,captionCheckText:true});
 assert.equal(option({},stored).captionCheckText,true);
 assert.equal(option({},doc).captionCheckText,false);
 assert.equal(option({captionCheckText:false},stored).captionCheckText,false);
 const estimated=editCaption({...row,timing:'estimated'},'checkText',false,0);
 assert.equal(colored({...doc,captionCheckText:true,captions:[estimated]}),0);
 assert.deepEqual(captionsFor({...doc,captionFlow:'reveal',captionCheckText:true}).preview,
  captionsFor({...doc,captionFlow:'reveal',captionCheckText:false}).preview);
});

test('A rapid speaker change with overlapping cues does not carry a previous highlight into the reaction',()=>{
 const first={...cue,speaker:'A'};
 const reaction={start:1.21,end:2,speaker:'B',text:'No way',words:[
  {text:'No',start:1.21,end:1.6,checkText:true},{text:'way',start:1.65,end:1.98}]};
 const {preview,warnings}=captionsFor({...clip,...claughCaptions,captions:[first,reaction]});
 assert.ok(warnings.some(w=>w.includes('Overlappende')));
 const current=t=>preview.filter(e=>e.style==='Caption'&&e.from<=t&&t<e.to);
 assert.equal(current(1.35).length,1);
 assert.equal(plain(current(1.35)[0].text),'NO WAY');
 assert.doesNotMatch(current(1.35)[0].text,/\\1c/);
 assert.match(current(1.7)[0].text,/1c&H\w+&\}WAY/);
 assert.ok(preview.every(e=>(e.text.match(/\\1c&H/g)||[]).length<=1));
});
