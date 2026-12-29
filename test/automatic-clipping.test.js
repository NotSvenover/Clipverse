const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const {captionsFor}=require('../lib/short-captions');
const {inspect,duplicate,signals}=require('../lib/highlights');
const {detect}=require('../lib/interruptions');
const {detectLanguage,estimateWords,decodeSpeech,audible}=require('../lib/speech');
const media=require('../lib/media');

const fast='Kijk daar gaat hij meteen langs iedereen en wint de finale!';
const words=fast.split(' ').map((text,i)=>({text,start:1+i*.14,end:1+i*.14+.125}));
const clip={id:'nederlands',revision:1,start:0,end:7,outputRatio:'9:16',layout:'blur',
 captionProfile:'dynamic',captionSize:62,emphasis:true,accent:'FFDE38',captions:[
  {start:words[0].start,end:words.at(-1).end,text:fast,words},
  {start:3.1,end:6.5,text:'Wacht. Wauw!',words:[
   {start:3.1,end:3.55,text:'Wacht.'},{start:6.05,end:6.5,text:'Wauw!'}
  ]}
 ]};

test('Snelle en schaarse Nederlandse spraak krijgt dezelfde cues in preview en ASS',()=>{
 const {preview,ass}=captionsFor(clip);
 assert.match(ass,/Style: Caption,Arial,76,&H00FFFFFF.*?,1,0,0,2,/);
 assert.match(ass,/CaptionShadow.*blur4/);
 assert.match(ass,/t\(0,120,/);
 assert.equal(preview.some(cue=>cue.from<5&&cue.to>4),false);
 for(const {text,start,end} of words){
  const cue=preview.find(cue=>cue.from<=start+.005&&cue.to>=end-.005&&cue.text.includes('&H38DEFF&}'+text+'{'));
  assert.ok(cue,text);
  assert.ok(ass.includes(cue.text));
  assert.ok(cue.text.split('\\N').length<=2);
 }
 const reduced=captionsFor({...clip,reducedMotion:true,accent:'ABCDEF'});
 assert.doesNotMatch(reduced.ass,/t\(0,120,/);
 assert.match(reduced.ass,/EFCDAB/);
 assert.deepEqual(reduced.preview.map(({from,to})=>[from,to]),preview.map(({from,to})=>[from,to]));
});

test('Lange Nederlandse segmenten zonder woordtijdcodes blijven zichtbaar',()=>{
 const result=captionsFor({...clip,captions:[{start:.2,end:6.8,text:fast+' '+fast}]});
 assert.ok(result.preview.length>2);
 assert.ok(result.preview.every(cue=>cue.text.split('\\N').length<=2));
 assert.doesNotMatch(result.ass,/1c&H38DEFF/);
 assert.match(result.warnings.join(' '),/segmenttijdcodes/);
});

test('Geschatte timing houdt een hoorbare Nederlandse pauze tussen woorden',()=>{
 const samples=new Float32Array(16000*4);
 samples.fill(.05,3200,9600);
 samples.fill(.05,48000,54400);
 const segment={start:0,end:4,text:'Wacht. Wauw!'};
 const words=estimateWords(segment,samples);
 assert.deepEqual(words,[{text:'Wacht.',start:.2,end:.6},{text:'Wauw!',start:3,end:3.4}]);
 const {preview,warnings}=captionsFor({...clip,captions:[{...segment,words,timing:'estimated'}]});
 assert.equal(preview.some(cue=>cue.from<2&&cue.to>1),false);
 assert.match(warnings.join(' '),/geschatte/);
});

test('Nederlandse taal uit Whisper-token met expliciete starttoken en lokale audio',async()=>{
 const model={config:{vocab_size:8},generation_config:{lang_to_id:{'<|en|>':3,'<|nl|>':4},decoder_start_token_id:2},
  generate:async options=>{
   assert.deepEqual([...options.decoder_input_ids.data],[2n]);
   assert.deepEqual(options.suppress_tokens,[0,1,2,5,6,7]);
   assert.equal(options.max_new_tokens,1);
   return {data:[2n,4n]};
  }};
 const samples=new Float32Array(16000*4);
 samples.fill(.1,16000*3);
 assert.equal(await detectLanguage({model,processor:async audio=>{
  assert.equal(audio.length,32000);
  return {input_features:{}};
 }},samples),'nl');
});

test('constant tones skip recognition but a changed final frame and partial speech survive',async()=>{
 const signal=Float32Array.from({length:16000},(_,i)=>i%100<50?.02:-.02);
 let calls=0;
 const decode=async()=>{calls++;return {segments:[],confidence:1}};
 await decodeSpeech(signal,'en',{decode});
 assert.equal(calls,0);
 signal.fill(.04,14400);
 await decodeSpeech(signal,'en',{decode});
 assert.equal(calls,1);
 const tail=new Float32Array(321);
 tail[320]=.002;
 assert.equal(audible(tail),true);
 assert.equal(audible(tail,0,.02),false);
});

test('Hype combineert relatieve audio, beweging, opbouw, reactie en chat, met reclamefilter',()=>{
 const segments=[{start:22,end:26,text:'Gaat hij het op tijd halen?'},{start:26,end:30,text:'Daar haalt hij de finish!'},
  {start:30,end:34,text:'Het publiek juicht voor de winnaar.'}];
 const levels=Array(65).fill(.025),visuals=Array(65).fill(.003),chat=Array(65).fill(2);
 levels[28]=.09;visuals[28]=.065;chat[29]=22;
 const input={segments,levels,visuals,frames:[],semantics:[],duration:65,target:30,range:'auto',
  threshold:25,offset:0,startLimit:28,endLimit:28,...signals({chat})};
 const [pick]=inspect(input);
 assert.ok(pick.start<=22&&pick.end>=34);
 assert.ok(pick.components.audioChange>60&&pick.components.sharing>50);
 assert.ok(duplicate(pick,{...pick,start:pick.start+1}));
 const ad=detect({segments:[{start:28,end:33,text:'Deze video is gesponsord door Onze Winkel.'}],duration:65});
 assert.deepEqual(inspect({...input,excluded:ad.filter(x=>x.confirmed)}),[]);
 levels.fill(.18,25,36);
 assert.deepEqual(inspect({...input,audience:[],hasChat:false}),[]);
});

test('FFmpeg rendert het Nederlandse captionvoorbeeld naar een decodeerbare verticale MP4',async()=>{
 await fs.mkdir(path.resolve('test-output'),{recursive:true});
 const dir=await fs.mkdtemp(path.resolve('test-output','automatische-clips-'));
 const input=path.join(dir,'bron.mp4');
 await media.run(['-y','-f','lavfi','-i','testsrc2=s=320x180:r=24','-t','7','-c:v','libx264',input],undefined,undefined,undefined,undefined,true);
 await media.render(input,clip,dir);
 const output=path.join(dir,'clip-nederlands-1.mp4');
 const info=await media.probe(output);
 assert.deepEqual([info.width,info.height],[1080,1920]);
 await media.run(['-v','error','-xerror','-i',output,'-f','null','-']);
 console.log('Voorbeeld: '+output);
});
