
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const {spawn}=require('node:child_process');
const {openSync,closeSync}=require('node:fs');
const {setTimeout:pause}=require('node:timers/promises');
process.env.CLIPVERSE_TEST_RUN='editor-'+randomUUID();
process.env.CLIPVERSE_CPU_ONLY='1';
const dir=path.resolve('test-output',process.env.CLIPVERSE_TEST_RUN);
const media=require('../lib/media');
const {app,db}=require('../server');
let server,edge,browser,databaseClosed=false;
async function until(work){
 for(let attempt=0;attempt<240;attempt++){
  const result=await work();if(result)return result;
  await pause(250);
 }
 throw Error('Test wachtte te lang.');
}
async function run(){
 const file=path.join(dir,'source.mp4');
 await media.run(['-y','-f','lavfi','-i','testsrc2=size=480x270:rate=25','-f','lavfi','-i','sine=frequency=550','-t','8','-c:v','libx264','-c:a','aac',file],undefined,undefined,undefined,undefined,true);
 const info=await media.probe(file),sourceId=randomUUID(),id=randomUUID(),created=new Date().toISOString();
 const store=db.prepare('INSERT INTO records VALUES (?,?,?)');
 store.run(sourceId,'source',JSON.stringify({id:sourceId,file,originalUrl:'https://www.youtube.com/watch?v=FlpstXNjImY',name:'Wegwerpopname',creator:'Testmaker',media:info,created}));
 const clip={id,sourceId,start:1,end:7,peak:4,title:'Montagefixture',created,revision:1,score:80,components:{},captions:[],layout:'manual',color:'FFFFFF',captionProfile:'dynamic',preset:'viral-streamer'};
 store.run(id,'clip',JSON.stringify(clip));
 server=app.listen(0,'127.0.0.1');
 await new Promise(resolve=>server.once('listening',resolve));
 const base='http://127.0.0.1:'+server.address().port;
 const request=(route,method='GET',body)=>fetch(base+route,{method,headers:body?{'Content-Type':'application/json'}:undefined,body:body?JSON.stringify(body):undefined});
 const get=async route=>{const r=await request(route);assert.ok(r.ok,route);return r.json();};
 const post=(route,body)=>request(route,'POST',body);
 const route='/api/clips/'+id;
 console.log('Fixture en bron aangemaakt');
 for(const preset of Object.keys(require('../lib/short-presets').presets)){
  const demo=await post(route+'/style-preview',{preset});
  if(!demo.ok)throw Error(await demo.text());
  const file=path.join(dir,preset+'.mp4');
  await fs.writeFile(file,new Uint8Array(await demo.arrayBuffer()));
  const info=await media.probe(file);
  assert.ok(info.audio&&info.duration<=5.2);
  assert.equal((await get('/api/state')).clips.find(c=>c.id===id).revision,clip.revision);
 }
 console.log('Zeven proefmontages gecontroleerd zonder revisiewijziging');
 const frame=await request('/api/sources/'+sourceId+'/frame?at=2');assert.equal(frame.status,200);assert.ok((await frame.arrayBuffer()).byteLength>1000);
 const wave=await get('/api/sources/'+sourceId+'/waveform?from=0&to=8');assert.equal(wave.peaks.length,240);assert.ok(wave.peaks.some(p=>p>.05));
 const body={...clip,start:0,end:7,segments:[{start:0,end:2},{start:4,end:7}],cropX:.6,zoom:1.13,captionFont:'Arial Narrow',captionOutline:6,
  normalizeAudio:false,captions:[{start:.2,end:1.8,text:'Eerste zin'},{start:4.2,end:6,text:'Tweede zin'}]};
 const update=await request(route,'PATCH',body);assert.equal(update.status,200);assert.equal((await update.json()).revision,2);
 assert.equal((await request(route,'PATCH',body)).status,409);
 async function render(kind){
  const response=await post(route+'/'+kind,{revision:2});assert.equal(response.status,202);
  const {id:job}=await response.json();
  await until(async()=>{
   const task=(await get('/api/state')).jobs.find(j=>j.id===job);
   if(task?.status==='failed')throw Error(task.error);
   return task?.status==='done';
  });
 }
 await render('preview');
 const proof=await request(route+'/proof');assert.equal(proof.status,200);
 const proofFile=path.join(dir,'controlepreview.mp4');
 await fs.writeFile(proofFile,Buffer.from(await proof.arrayBuffer()));
 assert.equal((await request(route+'/video')).status,404);
 await render('export');
 const mp4=await request(route+'/video');assert.equal(mp4.status,200);
 const out=path.join(dir,'editor-export.mp4');
 await fs.writeFile(out,Buffer.from(await mp4.arrayBuffer()));
 const output=await media.probe(out);
 const mediaHash=async file=>(await media.run(['-i',file,'-map','0:v','-map','0:a','-f','streamhash','-'])).data.toString();
 assert.equal(await mediaHash(proofFile),await mediaHash(out));
 assert.equal(output.width,1080);assert.equal(output.height,1920);assert.ok(Math.abs(output.duration-5)<.2);assert.ok(output.audio);
 assert.equal((await media.run(['-v','error','-i',out,'-f','null','-'])).log,'');
 const exported=(await get('/api/state')).clips[0];
 const ass=await fs.readFile(path.join(dir,'api','exports','captions-'+id+'-2.ass'),'utf8');
 assert.match(ass,/0:00:02.20,0:00:04.00,Caption/);
 assert.match(ass,/Dialogue: 0,.*CaptionShadow/);
 for(const t of [1,3]){
  await media.run(['-y','-ss',String(t),'-i',out,'-frames:v','1','-vf','scale=270:480',path.join(dir,'frame-'+t+'.jpg')]);
 }
 console.log('Controlepreview en export hebben identieke gedecodeerde beeld- en audiostreams; captiontiming geverifieerd.');
 const dupResponse=await post(route+'/duplicate',{});assert.equal(dupResponse.status,201);
 const duplicate=await dupResponse.json();assert.equal(duplicate.export.revision,1);
 assert.equal((await post('/api/clips/'+duplicate.id+'/rename',{title:'Kopie hernoemd'})).status,200);
 assert.equal((await post(route+'/favorite',{})).status,200);
 const zip=await request('/api/downloads?ids='+id+','+duplicate.id);assert.equal(zip.status,200);assert.ok((await zip.arrayBuffer()).byteLength>1000);
 assert.equal((await post('/api/clips/trash',{ids:[id,duplicate.id]})).status,200);
 const trashed=await get('/api/state');assert.equal(trashed.clips.length,0);assert.equal(trashed.trash.length,2);
 assert.equal((await request(route+'/video')).status,404);
 assert.equal((await post(route+'/purge',{})).status,400);
 assert.equal((await post('/api/clips/restore',{ids:[id]})).status,200);
 assert.equal((await post('/api/clips/purge',{ids:[duplicate.id],confirm:[]})).status,400);
 assert.equal((await post('/api/clips/purge',{ids:[duplicate.id],confirm:[duplicate.id]})).status,200);
 await fs.access(file);
 const restored=(await get('/api/state')).clips[0];assert.equal(restored.export.file,exported.export.file);assert.equal(restored.favorite,true);
 const {DatabaseSync}=require('node:sqlite');
 const reopened=new DatabaseSync(path.join(dir,'api','clipverse.sqlite'),{readOnly:true});
 const persisted=JSON.parse(reopened.prepare('SELECT body FROM records WHERE id=?').get(id).body);
 assert.deepEqual(persisted.segments,body.segments);assert.equal(persisted.cropX,.6);reopened.close();
 console.log('Revisieconflict, SQLite-heropening, ZIP, favoriet, dupliceren, hernoemen, bulkprullenbak, herstel en definitieve verwijdering geslaagd');
 if(process.argv.includes('--browser'))await browserTest(base,id);
 const dom=process.argv.find(arg=>arg.startsWith('--dom='));
 if(dom)await domTest(base,id,dom.slice(6));
 await restartCheck(id);
 console.log(dir);
}
async function restartCheck(id){
 await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()));
 server=null;
 db.close();
 databaseClosed=true;
 const code="const {app,db}=require('./server');const server=app.listen(0,'127.0.0.1',()=>console.log(server.address().port));";
 const log=path.join(dir,'restart.log'),fd=openSync(log,'w');
 const child=spawn(process.execPath,['-e',code],{stdio:['ignore',fd,fd],windowsHide:true});
 closeSync(fd);
 try{
  const port=await until(async()=>(await fs.readFile(log,'utf8')).match(/^\d+$/m)?.[0]);
  const result=await (await fetch('http://127.0.0.1:'+port+'/api/state')).json();
  const clip=result.clips.find(c=>c.id===id);
  assert.ok(clip?.segments.length);assert.equal(clip.favorite,true);
  console.log('Afzonderlijk herstart serverproces leest montage en favoriet uit dezelfde wegwerpdatabase.');
 }finally{child.kill();}
}
async function browserTest(base,id){
 const exe=process.env.CLIPVERSE_TEST_BROWSER||'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
 const log=path.join(dir,'edge.log'),fd=openSync(log,'w');
 edge=spawn(exe,['--headless=new','--disable-gpu','--no-first-run','--disable-background-networking','--remote-debugging-port=0','--user-data-dir='+path.join(dir,'browser'),'about:blank'],{windowsHide:true,stdio:['ignore',fd,fd]});
 closeSync(fd);
 let startupError;
 edge.once('error',error=>{startupError=error;});
 const [port]=await until(async()=>{
  if(startupError)throw startupError;
  if(edge.exitCode!==null||edge.signalCode!==null){
   const details=(await fs.readFile(log,'utf8')).trim();
   throw Error(`Edge stopte vóór de DevTools-verbinding (${edge.exitCode??edge.signalCode}). ${details}`);
  }
  return fs.readFile(path.join(dir,'browser','DevToolsActivePort'),'utf8').then(s=>s.split('\n')).catch(()=>null);
 });
 console.log('Edge DevTools-poort '+port);
 const pages=await (await fetch('http://127.0.0.1:'+port+'/json/list')).json();
 browser=new WebSocket(pages.find(p=>p.type==='page').webSocketDebuggerUrl);
 await new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>reject(Error('Edge DevTools-verbinding kwam niet tot stand.')),8000);
  browser.addEventListener('open',()=>{clearTimeout(timer);resolve();},{once:true});
  browser.addEventListener('error',()=>{clearTimeout(timer);reject(Error('Edge DevTools-verbinding geweigerd.'));},{once:true});
 });
 console.log('Edge DevTools verbonden');
 let seq=0;
 const pending=new Map(),errors=[];
 browser.addEventListener('message',event=>{
  const msg=JSON.parse(event.data);
  if(msg.method==='Runtime.exceptionThrown')errors.push(msg.params.exceptionDetails);
  if(pending.has(msg.id)){pending.get(msg.id)(msg);pending.delete(msg.id);}
 });
 const cdp=(method,params={})=>new Promise((resolve,reject)=>{
  const id=++seq,timer=setTimeout(()=>reject(Error('Edge DevTools-timeout bij '+method)),8000);
  pending.set(id,msg=>{clearTimeout(timer);if(msg.error)reject(Error(msg.error.message));else resolve(msg.result);});
  browser.send(JSON.stringify({id,method,params}));
 });
 const evaluate=async expression=>{
  const result=await cdp('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
  if(result.exceptionDetails)throw Error(result.exceptionDetails.exception?.description||result.exceptionDetails.text);
  return result.result.value;
 };
 await cdp('Runtime.enable');
 await cdp('Emulation.setDeviceMetricsOverride',{width:1450,height:1000,deviceScaleFactor:1,mobile:false});
 await cdp('Page.navigate',{url:base+'/#edit'});
 await until(()=>evaluate("Boolean(document.querySelector('#studioList [data-edit]'))"));
 await evaluate("document.querySelector('#studioList [data-edit]').click()");
 await until(()=>evaluate("document.querySelector('#sourceVideo').readyState>=2 && document.querySelector('#filmTrack img')?.naturalWidth>0"));
 await evaluate("document.querySelector('[data-mode=source]').click(); document.querySelector('[data-mode=edit]').click(); document.querySelector('#sourceVideo').currentTime=1");
 await until(()=>evaluate("!document.querySelector('#sourceVideo').seeking"));
 await evaluate("document.querySelector('#splitEdit').click(); document.querySelector('#removeEdit').click(); document.querySelector('#undoEdit').click(); document.querySelector('#redoEdit').click();");
 await evaluate("const title=document.querySelector('[data-setting=hook]');title.value='Fixture opening';title.dispatchEvent(new Event('input',{bubbles:true}));");
 await until(()=>evaluate("document.querySelector('#saveState').textContent==='Concept opgeslagen'"));
 await cdp('Page.reload');
 await until(()=>evaluate("Boolean(document.querySelector('#studioList [data-edit]'))"));
 await evaluate("document.querySelector('#studioList [data-edit]').click()");
 assert.equal(await evaluate("document.querySelector('[data-setting=hook]').value"),'Fixture opening');
 const shot=await cdp('Page.captureScreenshot',{format:'png'});
 await fs.writeFile(path.join(dir,'editor-browser.png'),Buffer.from(shot.data,'base64'));
 await evaluate("document.querySelector('#studioList [data-all=studio]').click();document.querySelector('#studioList [data-batch=trash]').click()");
 await until(()=>evaluate("Boolean(document.querySelector('#trashList [data-restore]'))"));
 await evaluate("document.querySelector('#trashList [data-restore]').click()");
 await until(()=>evaluate("Boolean(document.querySelector('#studioList [data-edit]'))"));
 assert.deepEqual(errors,[]);
 console.log('Browserinteracties geslaagd voor previewmodi, knippen, verwijderen, undo/redo, concept na reload en bulkprullenbak/herstel.');
}
run().catch(error=>{console.error(error);process.exitCode=1;}).finally(async()=>{
 if(edge?.pid&&edge.exitCode===null){
  const closed=new Promise(resolve=>edge.once('exit',resolve))
  if(browser?.readyState===WebSocket.OPEN){
   browser.send(JSON.stringify({id:990001,method:'Browser.close'}))
   await Promise.race([closed,new Promise(resolve=>setTimeout(resolve,4000).unref())])
  }
  if(edge.exitCode===null)edge.kill()
 }
 browser?.close();server?.close();if(!databaseClosed)db.close();
});


async function domTest(base,id,dependency){
 console.log('DOM-test gestart');
 const {parseHTML}=require(path.resolve(dependency));
 const {createContext,runInContext}=require('node:vm');
 const markup=await fs.readFile(path.join('public','index.html'),'utf8');
 const {document,window}=parseHTML(markup);
 const form=document.querySelector('#resourceForm');
 Object.defineProperty(form,'elements',{value:Object.fromEntries([...form.querySelectorAll('[name]')].map(e=>[e.name,e]))});
 const select=Object.getPrototypeOf(document.querySelector('select'));
 Object.defineProperty(select,'value',{
  get(){return (this.querySelector('option[selected]')||this.querySelector('option'))?.value??'';},
  set(value){for(const option of this.querySelectorAll('option'))option.toggleAttribute('selected',option.value===String(value));}
 });
 select.add=function(option){this.append(option)};
 function Option(text,value){const opt=document.createElement('option');opt.textContent=text;opt.value=String(value);return opt}
 const storage=()=>{
  const values=new Map();
  return {get length(){return values.size;},key:i=>[...values.keys()][i],setItem:(k,v)=>values.set(k,String(v)),getItem:k=>values.get(k)??null,removeItem:k=>values.delete(k)};
 };
 const localStorage=storage(),sessionStorage=storage();
 const context=createContext({
  Option,window,document,localStorage,sessionStorage,crypto,structuredClone,URL,AbortController,Event:window.Event,
  location:new URL(base+'/#edit'),fetch:(route,options)=>fetch(base+route,options),
  queueMicrotask,setTimeout,clearTimeout,setInterval:()=>0,console,confirm:()=>true,prompt:()=>null
 });
 for(const el of document.querySelectorAll('video'))Object.assign(el,{
  currentTime:0,paused:true,duration:8,readyState:0,pause(){this.paused=true;},load(){}
 });
 for(const el of document.querySelectorAll('canvas'))el.getContext=()=>({clearRect(){},fillRect(){}});
 for(const input of document.querySelectorAll('input,textarea')){
  input.setCustomValidity=()=>{};input.reportValidity=()=>true;input.checkValidity=()=>true;
 }
 for(const file of ['public/app.js','lib/short-captions.js','public/quick.js','public/editor.js','public/finish.js']){
  const script=await fs.readFile(file,'utf8');
  runInContext(script,context,{filename:file});
 }
 const evalJS=expression=>runInContext(expression,context);
 await evalJS('refresh()');
 const click=selector=>{
  const element=document.querySelector(selector);
  assert.ok(element,selector);
  element.dispatchEvent(new window.Event('click',{bubbles:true}));
 };
 await until(()=>{if(!document.querySelector('#error').hidden)throw Error(document.querySelector('#error').textContent);return document.querySelector('#studioList [data-edit]');});
 const ingest=require('../lib/ingest'),inspect=ingest.inspect;
 const url='https://www.youtube.com/watch?v=FlpstXNjImY';
 try{
  ingest.inspect=async()=>({meta:{...ingest.recognize(url),title:'Wegwerpopname',originalUrl:url,liveStatus:'video'}});
  assert.equal(document.querySelectorAll('#primaryNav a').length,6);
  for(const name of ['create','library','edit','projects','templates','watermark','cinematic','queue','settings','insights','live','discover','home']){
   evalJS("location.hash='#"+name+"';go()");
   assert.equal(document.querySelector('#'+name).hidden,false);
  }
  document.querySelector('#url').value='Bekijk '+url+'&t=3';
  evalJS("$('#asr').value='no'");
  await evalJS("$('#linkForm').onsubmit({preventDefault(){},submitter:$('#generate')})");
  assert.ok(document.querySelector('#error').hidden,document.querySelector('#error').textContent);
  await until(async()=>{await evalJS('refresh()');return evalJS("state.jobs.some(job=>job.type==='url'&&!job.prepareOnly&&job.status==='done')");});
  assert.equal(evalJS("state.jobs.find(job=>job.type==='url').options.range"),'auto');
  await evalJS("$('#linkForm').onsubmit({preventDefault(){},submitter:$('#prepareLink')})");
  await until(async()=>{await evalJS('refresh()');return evalJS("currentClip()?.directDraft");});
  assert.equal(evalJS("state.jobs.filter(j=>j.type==='analyze').length"),0);
  assert.equal(evalJS("state.jobs.find(j=>j.prepareOnly).status"),'done');
 }finally{ingest.inspect=inspect;}
 assert.equal(evalJS('currentClip().end'),evalJS('srcInfo().duration'));
 await evalJS('quickOpen(currentClip().sourceId)');
 assert.equal(document.querySelector('#prepare').hidden,false);
 const directId=evalJS('currentClip().id');
 assert.equal((await fetch(base+'/api/clips/'+directId,{method:'DELETE'})).status,200);
 await evalJS('refresh()');
 assert.equal(document.querySelector('#originName').textContent,'Wegwerpopname');
 assert.match(document.querySelector('#originVideo').src,/sources.*video/);
 click('[data-preset=speaker]');
 assert.equal(evalJS('options().preset'),'speaker');
 click('[data-preset=context]');
 assert.equal(evalJS('options().preset'),'context');
 evalJS("$('#styleChoice').value='minimal';updateStyle()");
 assert.ok(document.querySelector('#sampleText').classList.contains('compact'));
 evalJS("$('#asr').value='no';$('#duration').value='15'");
 await evalJS("$('#createSet').onclick({preventDefault(){}})");
 await until(async()=>{await evalJS('refresh()');return evalJS("state.jobs.some(j=>j.type==='analyze'&&j.status==='done')");});
 assert.equal(evalJS("state.jobs.find(j=>j.type==='analyze').options.style"),'minimal');
 evalJS("state.clips[0].analysisJobId=state.jobs.find(j=>j.type==='analyze').id;renderCollections()");
 assert.ok(document.querySelector('#sets video'));
 assert.ok(document.querySelector('#sets [data-focus=hook]'));
 evalJS(`{
  const saved=state;
  try{
   const clip=state.clips[0];
   const jobs=['set-4','set-3','set-2','set-1'].map(id=>({id,sourceId:clip.sourceId,created:clip.created}));
   state={...state,jobs,clips:jobs.map(job=>({...clip,id:job.id,analysisJobId:job.id}))};
   renderCollections();
  }finally{state=saved;}
 }`);
 assert.deepEqual([...document.querySelector('#sets').children].map(set=>set.dataset.job),['set-4','set-3','set-2','set-1']);
 evalJS('renderCollections()');
 console.log('DOM-bron, montagekeuze, ondertitelstijl, generatie en clipkaart geslaagd');
 click('#studioList [data-edit]');
 assert.equal(document.querySelector('#studioTitle').textContent,'Montagefixture');
 console.log('DOM-clip geopend');
 const previous=evalJS("JSON.stringify(activeDraft())");
 document.querySelector('#command').value='Maak filmisch';
 click('#suggest');click('#accept');
 assert.equal(evalJS('activeDraft().wordsPerGroup'),2);
 click('#undoCommand');
 evalJS("$('#finish-speed').value='1.5';$('#finish-speed').onchange()");
 assert.equal(evalJS('activeDraft().speed'),1.5);click('#undoEdit');
 document.querySelector('#command').value='Verwijder de eerste 1 seconden';
 click('#suggest');click('#accept');
 assert.notEqual(evalJS("JSON.stringify(activeDraft())"),previous);
 click('#undoCommand');assert.equal(evalJS("JSON.stringify(activeDraft())"),previous);
 evalJS("$('#finish-outputRatio').value='1:1';$('#finish-outputRatio').onchange()");
 assert.equal(evalJS('activeDraft().outputRatio'),'1:1');click('#undoEdit');
 click('[data-mode=source]');
 assert.equal(document.querySelector('#previewStage').dataset.mode,'source');
 click('[data-mode=edit]');
 assert.equal(document.querySelector('#previewStage').dataset.mode,'edit');
 const video=document.querySelector('#sourceVideo');video.currentTime=1;
 click('#splitEdit');assert.equal(evalJS('activeDraft().segments.length'),3);
 click('#removeEdit');assert.equal(evalJS('activeDraft().segments.length'),2);
 click('#undoEdit');assert.equal(evalJS('activeDraft().segments.length'),3);
 click('#redoEdit');assert.equal(evalJS('activeDraft().segments.length'),2);
 const timeline=document.querySelector('#timelineTracks');
 timeline.getBoundingClientRect=()=>({left:0,width:800});timeline.setPointerCapture=()=>{};
 const trim=timeline.querySelector('[data-edge=start][data-part="0"]');
 timeline.onpointerdown({target:trim,button:0,pointerId:1,clientX:0});
 timeline.onpointermove({clientX:50});timeline.onpointerup();
 assert.equal(evalJS('activeDraft().segments[0].start'),.5);
 const sentence=document.querySelector('#captionList textarea');
 sentence.setCustomValidity=()=>{};sentence.reportValidity=()=>true;sentence.value='Bewerkte zin';
 sentence.dispatchEvent(new window.Event('input',{bubbles:true}));
 const hook=document.querySelector('[data-setting=hook]');hook.value='Fixture opening';
 hook.dispatchEvent(new window.Event('input',{bubbles:true}));
 await until(()=>{const status=document.querySelector('#saveState').textContent;if(status.includes('HTTP')||status.includes('Ongeldig'))throw Error(status);return status==='Concept opgeslagen';});
 const current=(await (await fetch(base+'/api/state')).json()).clips.find(c=>c.id===id);
 assert.equal(current.hook,'Fixture opening');assert.equal(current.segments[0].start,.5);assert.equal(current.captions[0].text,'Bewerkte zin');
 const copyResponse=await fetch(base+'/api/clips/'+id+'/duplicate',{method:'POST'});
 assert.equal(copyResponse.status,201);
 const copy=await copyResponse.json();
 evalJS('state.clips.push('+JSON.stringify(copy)+'); refreshBrowser()');
 click('#studioList [data-edit="'+copy.id+'"]');
 click('#studioList [data-edit="'+id+'"]');
 assert.equal(document.querySelector('[data-setting=hook]').value,'Fixture opening');
 assert.equal(evalJS('activeDraft().segments[0].start'),.5);
 const trashResponse=await fetch(base+'/api/clips/'+copy.id,{method:'DELETE'});
 assert.equal(trashResponse.status,200);
 await evalJS('refresh()');
 click('#studioList [data-all=studio]');
 assert.equal(document.querySelectorAll('#studioList [data-collection][checked]').length,1);
 click('#studioList [data-batch=trash]');
 const restore='#trashList [data-restore="'+id+'"]';
 await until(()=>document.querySelector(restore));
 click(restore);
 await until(()=>document.querySelector('#studioList [data-edit="'+id+'"]'));
 console.log('DOM-interacties geslaagd voor clipkeuze, previewmodi, segmenten, undo/redo, concept opslaan en bulkprullenbak/herstel.');

 const unavailable='https://www.youtube.com/watch?v=unavailable';
 try{
  ingest.inspect=async()=>{throw Error('Video unavailable');};
  evalJS("location.hash='#home';go()");
  document.querySelector('#url').value=unavailable;
  await evalJS("$('#linkForm').onsubmit({preventDefault(){}})");
  await until(async()=>{await evalJS('refresh()');return !document.querySelector('#recovery').hidden;});
  assert.equal(document.querySelector('#recovery a').href,unavailable);

  const upload=document.querySelector('#import');
  let resets=0;
  upload.reset=()=>{resets++;};
  let payload=new FormData();
  payload.set('video',new Blob(['ongeldig']),'fallback.mp4');
  context.FormData=function(){return payload;};
  await evalJS("$('#import').onsubmit({target:$('#import'),preventDefault(){}})");
  assert.equal(document.querySelector('#error').hidden,false);
  assert.equal(document.querySelector('#recovery').hidden,false);
  assert.equal(resets,1);

  payload=new FormData();
  payload.set('video',await require('node:fs').openAsBlob(path.join(dir,'source.mp4')),'fallback.mp4');
  await evalJS("$('#import').onsubmit({target:$('#import'),preventDefault(){}})");
  assert.equal(document.querySelector('#error').hidden,true);
  assert.equal(document.querySelector('#recovery').hidden,true);
  assert.equal(resets,2);
  assert.equal(evalJS("currentClip().end"),8);
  assert.equal(evalJS("location.hash"),'#edit');
  console.log('Onbeschikbare platformvideo, foutieve upload, opnieuw kiezen en volledig lokaal concept geslaagd.');
 }finally{ingest.inspect=inspect;}
}

