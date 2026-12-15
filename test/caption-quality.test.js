const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const {assessTranscript,decodeSpeech}=require('../lib/speech');
const {captionsFor}=require('../lib/short-captions');
const media=require('../lib/media');

test('stille passages en corrupte tijdcodes leiden tot lokale herkansing',async()=>{
 const audio=new Float32Array(32000);
 audio.fill(.03,16000);
 const silence={text:'verzonnen',timestamp:[0,.9]};
 const speech={text:'dit gaat snel',timestamp:[1,1.35]};
 const invalid={text:'ongeldig',timestamp:[1.5,4]};
 const calls=[];
 const cues=await decodeSpeech(audio,'auto',{
  detect:async()=> 'nl',
  decode:async(samples,language,retry)=>{
   calls.push([language,retry]);
   return assessTranscript(retry?[speech]:[silence,speech,invalid],samples,true);
  }
 });
 assert.deepEqual(calls,[['nl',false],['nl',true]]);
 assert.equal(cues[0].text,'dit gaat snel');
 assert.equal(cues[0].start,1);
 assert.equal(cues[0].language,'nl');
 assert.deepEqual(await decodeSpeech(new Float32Array(32000),'en',{}),[]);
 const tone=Float32Array.from({length:32000},(_,i)=>.1*Math.sin(i*2*Math.PI*440/16000));
 assert.deepEqual(await decodeSpeech(tone,'en',{}),[]);
});

test('een korte klik in stilte draagt geen caption',()=>{
 const audio=new Float32Array(2*16000);
 audio.fill(.3,8000,8016);
 const result=assessTranscript([{text:'dit werd nooit gezegd',timestamp:[0,1.5]}],audio,true);
 assert.deepEqual(result.segments,[]);
 assert.equal(result.confidence,0);
});

test('openingshook staat boven het volledige beeld en is uitschakelbaar in echte MP4',async t=>{
 const previous=process.env.CLIPVERSE_TEST_RUN;
 t.after(()=>{
  if(previous===undefined)delete process.env.CLIPVERSE_TEST_RUN;
  else process.env.CLIPVERSE_TEST_RUN=previous;
 });
 process.env.CLIPVERSE_TEST_RUN='headline-'+randomUUID();
 const dir=media.scratchDirectory();
 await fs.mkdir(dir,{recursive:true});
 const source=path.join(dir,'source.mp4');
 await media.run(['-f','lavfi','-i','color=blue:s=360x640:r=8:d=2','-vf',
  "drawbox=x=0:y=0:w=24:h=640:c=red:t=fill,negate=enable='gte(t,1)'",source],undefined,undefined,undefined,undefined,true);
 const clip={id:'headline',revision:1,layout:'headline',start:0,end:2,hook:'Bekijk deze snelle wending',
  hookAccent:'snelle',captions:[{start:.2,end:1.9,text:'De bron blijft zichtbaar.',manual:true}]};
 const design=captionsFor(clip);
 assert.match(design.ass,/Headline/);
 assert.ok(design.preview.some(cue=>cue.style==='Headline'&&cue.text.includes('38DEFF')));
 assert.ok(!captionsFor({...clip,hookEnabled:false}).preview.some(cue=>cue.style==='Headline'));
 const render=async options=>{
  const {output}=await media.render(source,options,dir);
  const file=path.join(dir,output);
  const info=await media.verifyDownload(file);
  assert.equal(info.width,1080);
  assert.equal(info.height,1920);
  return (await media.run(['-i',file,'-vf','fps=1','-pix_fmt','rgb24','-f','rawvideo','pipe:1'])).data;
 };
 const enabled=await render(clip),disabled=await render({...clip,revision:2,hookEnabled:false});
 const pixel=(data,x,y,n=0)=>((n*1920+y)*1080+x)*3;
 const white=(data,start,end)=>{
  let count=0;
  for(let i=pixel(data,0,start);i<pixel(data,0,end);i+=3){
   if(data[i]>215&&data[i+1]>215&&data[i+2]>215)count++;
  }
  return count;
 };
 assert.ok(white(enabled,220,475)>500);
 assert.ok(white(disabled,220,475)<20);
 assert.ok(white(enabled,1400,1540)>250);
 assert.ok(enabled[pixel(enabled,272,960)]>160);
 for(const y of [100,1830]){
  assert.ok(Math.abs(enabled[pixel(enabled,540,y)]-enabled[pixel(enabled,540,y,1)])>60);
 }
});
test('automatische taalkeuze gebruikt ieder venster en behoudt de bronseconden',async()=>{
 const audio=new Float32Array(26*16000);
 audio.fill(.03,0,22*16000);
 audio.fill(.05,24*16000);
 const calls=[];
 const cues=await decodeSpeech(audio,'auto',{
  detect:async samples=>samples.some(sample=>sample>.04)?'en':'nl',
  decode:async(samples,language,retry)=>{
   calls.push([language,retry]);
   const start=samples.findIndex(sample=>sample>.001)/16000;
   return assessTranscript([{text:language==='nl'?'duidelijk Nederlands':'clear English',timestamp:[start,start+.5]}],samples,true);
  }
 });
 assert.deepEqual(calls,[['nl',false],['en',false]]);
 assert.deepEqual(cues.map(cue=>[cue.language,cue.text,cue.start]),[
  ['nl','duidelijk Nederlands',0],['en','clear English',24]
 ]);
});
