const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const {randomUUID,createHash} = require('node:crypto');
const {setTimeout:pause} = require('node:timers/promises');
process.env.CLIPVERSE_TEST_RUN = 'cinematic-' + randomUUID();
const dir = path.resolve('test-output',process.env.CLIPVERSE_TEST_RUN);
const media = require('../lib/media');
const {measureMusic,prepare} = require('../lib/cinematic');
const {createServer,db} = require('../server');

async function until(check, timeout = 90000) {
  const end = Date.now()+timeout;
  do {
    const value = await check();
    if (value) return value;
    await pause(250);
  } while (Date.now()<end);
  throw Error('Test wachtte te lang.');
}

async function run() {
  const source = path.join(dir,'source.mp4'), track = path.join(dir,'track.wav');
  const colors = ['navy','white','black','gold','purple','lime','maroon','teal'];
  const video = colors.map((color,i)=>'drawbox=c='+color+':t=fill:enable=\'between(t,'+
    (i===0?0:15+(i-1)*1.8)+','+(i===0?15:15+i*1.8)+')\'').join(',');
  await media.run(['-y','-f','lavfi','-i','color=navy:s=694x576:r=30',
    '-f','lavfi','-i',"aevalsrc='0.25*sin(2*PI*440*t)*lt(t,7)':s=48000",
    '-vf',video,'-t','27.6','-c:v','libx264','-c:a','aac',source],undefined,undefined,undefined,undefined,true);
  await media.run(['-y','-f','lavfi','-i',"aevalsrc='sin(2*PI*95*t)*0.8*lt(mod(t,0.5),0.06)':s=48000",
    '-t','32','-c:a','pcm_s16le',track],undefined,undefined,undefined,undefined,true);
  assert.equal(measureMusic(Buffer.alloc(16000)).beats.length,0);
  const bounded = prepare({media:{duration:6}}, {shots:[
    {start:0,end:1,phase:'beat'}, {start:2,end:3,phase:'beat'}
  ],snap:true}, {duration:6,beats:[.8,1.05]});
  assert.equal(bounded.snapped,1);
  assert.equal(bounded.shots[0].end,.8,'beatsnapping houdt het gekozen broneinde aan');
  const server = createServer().listen(0,'127.0.0.1');
  await new Promise(resolve=>server.once('listening',resolve));
  const base='http://127.0.0.1:'+server.address().port;
  const request = async (route, options) => {
    const response = await fetch(base+route,options);
    if (!response.ok) throw Error(route+' '+response.status+' '+await response.text());
    return response;
  };
  const get = async route => (await request(route)).json();
  const post = async (route,body) => (await request(route,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})).json();
  const upload = async (route,field,file) => {
    const form = new FormData();
    form.set(field,await require('node:fs').openAsBlob(file),path.basename(file));
    return (await request(route,{method:'POST',body:form})).json();
  };
  try {
    const {id:sourceId} = await upload('/api/sources','video',source);
    const music = await upload('/api/cinematic/music','music',track);
    assert.ok(music.beats.length>=50);
    assert.ok(music.beats.every(at=>Math.abs(at*2-Math.round(at*2))<.06));
    assert.equal(music.peaks.length,360);
    assert.ok((await request('/api/cinematic/music/'+music.id)).headers.get('content-type').includes('wav'));
    const draft = await post('/api/cinematic/suggest',{sourceId,musicId:music.id,start:0,end:27.5});
    assert.ok(draft.shots.length>=6, JSON.stringify(draft));
    assert.equal(draft.shots[0].phase,'dialogue');
    assert.equal(draft.shots[1].phase,'reaction');
    const clean = await post('/api/cinematic/suggest',{sourceId,start:0,end:8});
    assert.equal(clean.shots.length,1);
    const short = await post('/api/cinematic/suggest',{sourceId,start:0,end:.4});
    assert.equal(short.shots[0].end,.4);
    async function render(body) {
      const queued=await post('/api/cinematic/renders',{sourceId,...body});
      const result=await until(async()=>{
        const job=(await get('/api/cinematic/renders')).find(item=>item.id===queued.id);
        if (job?.status==='failed') throw Error(job.error);
        return job?.status==='done'&&job;
      });
      const endpoint='/api/cinematic/renders/'+queued.id;
      const preview=Buffer.from(await (await request(endpoint+'/video')).arrayBuffer());
      const download=Buffer.from(await (await request(endpoint+'/download')).arrayBuffer());
      assert.ok(preview.equals(download));
      const output=path.join(dir,body.ratio+'.mp4');
      await fs.writeFile(output,download);
      assert.equal((await media.run(['-v','error','-i',output,'-f','null','-'])).log,'');
      return {job:result,output};
    }
    const cut = await render({...clean,ratio:'original',grade:0});
    assert.equal(cut.job.result.width,694);
    assert.equal(cut.job.result.height,576);
    assert.ok(Math.abs(cut.job.result.duration-8)<.1);
    const captions=[{start:.2,end:1,text:'Dit is het'},{start:1.2,end:2,text:'Kun je zien'},
      {start:2.2,end:3,text:'Hoe het werkt'},{start:3.2,end:5,text:'Shit zeg'}];
    const {job,output} = await render({musicId:music.id,shots:draft.shots,drop:16,snap:true,
      ratio:'vertical',impact:true,duck:true,mask:true,captions});
    assert.equal(job.result.width,1080);
    assert.equal(job.result.height,1920);
    assert.equal(job.plan.dropAt,14.7);
    assert.ok(job.plan.shots[2].start>=15,'het eerste beatshot begint op een beeldwissel');
    assert.ok(job.plan.snapped>0);
    assert.ok(job.plan.warnings.length===0);
    const audio = async (file,from,t) => (await media.run(['-ss',String(from),'-i',file,'-t',String(t),'-vn',
      '-ac','1','-ar','8000','-f','s16le','pipe:1'])).data;
    assert.ok((await audio(output,0,1)).some(byte=>byte!==0));
    assert.ok((await audio(output,15,1)).some(byte=>byte!==0));
    const bass = data => {
      let sine=0, cosine=0;
      for(let i=0;i<data.length/2;i++){
        const angle=i*2*Math.PI*95/8000, sample=data.readInt16LE(i*2);
        sine+=sample*Math.sin(angle);
        cosine+=sample*Math.cos(angle);
      }
      return Math.hypot(sine,cosine);
    };
    assert.ok(bass(await audio(output,2,1))<.7*bass(await audio(output,15,1)),
      'de muziek wordt hoorbaar gedempt onder luide bronaudio');
    const frame = async at => (await media.run(['-ss',String(at),'-i',output,'-frames:v','1',
      '-vf','scale=270:480','-pix_fmt','rgb24','-f','rawvideo','-an','pipe:1'])).data;
    const captionFrame=await frame(.6), blankFrame=await frame(1.05);
    const beforeDrop=await frame(14.55), onDrop=await frame(14.78);
    const center=3*(240*270+110);
    assert.ok(Math.abs(beforeDrop[center]-onDrop[center])>80,'zichtbare beeldsnede bij de drop');
    const white = data => {
      let count=0;
      for(let pixel=270*220;pixel<270*260;pixel++){
        if(data[pixel*3]>210&&data[pixel*3+1]>210&&data[pixel*3+2]>210)count++;
      }
      return count;
    };
    assert.ok(white(captionFrame)>white(blankFrame)+8,'witte ondertitel is zichtbaar op de juiste tijd');
    for (const [name,at] of [['dialogue',.6],['reaction',11],['drop',14.75],['montage',18.4]]) {
      await media.run(['-y','-ss',String(at),'-i',output,'-frames:v','1','-vf','scale=270:480',path.join(dir,name+'.png')]);
    }
    const originalHash = createHash('sha256').update(await fs.readFile(source)).digest('hex');
    assert.equal((await get('/api/state')).sources[0].sha256,originalHash);
    console.log(JSON.stringify({dir,sourceId,musicId:music.id,beats:music.beats.length,shots:job.plan.shots.length,
      snapped:job.plan.snapped,drop:job.plan.dropAt,result:job.result,clean:cut.job.result},null,2));
    const dom=process.argv.find(arg=>arg.startsWith('--dom='));
    if(dom)await checkUI(base,sourceId,music.id,dom.slice(6));
  } finally {
    server.closeAllConnections();
    await new Promise(resolve=>server.close(resolve));
    db.close();
  }
}

async function checkUI(base, sourceId, musicId, dependency) {
  const {parseHTML}=require(path.resolve(dependency));
  const {createContext,runInContext}=require('node:vm');
  const {document,window}=parseHTML(await (await fetch(base)).text());
  Object.defineProperty(Object.getPrototypeOf(document.querySelector('select')),'value',{
    get(){return (this.querySelector('option[selected]')||this.querySelector('option'))?.value??'';},
    set(value){for(const option of this.querySelectorAll('option'))option.toggleAttribute('selected',option.value===String(value));}
  });
  const form=document.querySelector('#resourceForm');
  Object.defineProperty(form,'elements',{value:Object.fromEntries([...form.querySelectorAll('[name]')].map(e=>[e.name,e]))});
  Object.defineProperty(Object.getPrototypeOf(document.querySelector('input')),'valueAsNumber',{
    get(){return this.value===''?NaN:Number(this.value);}
  });
  for(const element of document.querySelectorAll('audio,video'))Object.assign(element,{
    currentTime:0,pause(){},load(){},async play(){}
  });
  document.querySelector('#cinWave').getContext=()=>({fillRect(){}});
  const context=createContext({window,document,URL,AbortController,Event:window.Event,console,
    location:{hash:'#cinematic',href:base+'/#cinematic'},fetch:(route,options)=>fetch(base+route,options),
    setTimeout,clearTimeout,setInterval:()=>0});
  for(const file of ['app.js','cinematic.js']){
    runInContext(await (await fetch(base+'/'+file)).text(),context,{filename:file});
  }
  const evaluate=expression=>runInContext(expression,context);
  await evaluate('refresh()');
  await until(()=>document.querySelector('#cinMusic option[value="'+musicId+'"]'));
  const $=id=>document.getElementById('cin'+id);
  const event={preventDefault(){}};
  assert.equal($('Source').value,sourceId);
  assert.equal(document.querySelector('#cinematic').hidden,false);
  $('Music').value=musicId;
  $('Music').onchange();
  $('Drop').value='16';
  $('Drop').onchange({target:$('Drop')});
  $('SnapDrop').onclick();
  assert.ok(+$('Drop').value>15.9);
  await $('Suggest').onclick(event);
  assert.ok($('Shots').children.length>=6,$('Status').textContent);
  const originalCount=$('Shots').children.length;
  const action=(index,name)=>{
    const target=$('Shots').children[index].querySelector('[data-shot="'+name+'"]');
    return $('Shots').onclick({target,preventDefault(){}});
  };
  await action(2,'repeat');
  assert.equal($('Shots').children.length,originalCount+1,$('Status').textContent);
  await action(2,'down');
  $('Start').value='18';
  $('End').value='19.5';
  await action(2,'replace');
  assert.equal($('Shots').children[2].querySelector('[data-field=start]').value,'18');
  await action(2,'remove');
  assert.equal($('Shots').children.length,originalCount);
  $('Ratio').value='original';
  const previousPreview=$('After').getAttribute('src');
  await $('Render').onclick(event);
  await until(async()=>{
    await evaluate('refresh()');
    const preview=$('After').getAttribute('src');
    return !$('Download').hidden && preview && preview!==previousPreview;
  });
  assert.match($('Result').textContent,/694 × 576/);
  assert.ok((await fetch(base+$('Download').getAttribute('href'))).ok);
  await $('Load').onclick(event);
  assert.equal($('Shots').children.length,originalCount);
  console.log('DOM-interface: bron, golfvorm, marker, shots voorstellen/bewerken, renderen, downloaden en heropenen geslaagd.');
}

run().catch(error=>{console.error(error);process.exitCode=1;});
