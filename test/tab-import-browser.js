'use strict';
// A synthetic tab, never the user's desktop. Edge performs the actual WebM
// encode. The studio indexes it, probes both tracks and persists the source.
const {chromium}=require(process.env.CV_PLAYWRIGHT||'../test-output/ui-tools/node_modules/playwright-core');
const assert=require('node:assert/strict');
process.env.CLIPVERSE_TEST_RUN='record-'+require('node:crypto').randomUUID();
process.env.CLIPVERSE_CPU_ONLY='1';
const {createServer,db}=require('../server');
const server=createServer().listen(0,'127.0.0.1');
let browser;
(async()=>{
 browser=await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true,args:['--disable-gpu','--disable-background-networking']});
 const page=await browser.newPage();
 page.setDefaultTimeout(7500);
 const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 const base='http://127.0.0.1:'+server.address().port;
 const sources=async()=>(await (await fetch(base+'/api/state')).json()).sources;
 await page.goto(base+'/tab-import.html');
 assert(await page.isDisabled('#pick'));
 await page.evaluate(()=>{
  let count=0;
  navigator.mediaDevices.getDisplayMedia=async options=>{
   if(options.systemAudio!=='exclude')throw Error('System audio requested');
   const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
   canvas.width=320;canvas.height=180;
   setInterval(()=>{ctx.fillStyle='red';ctx.fillRect(0,0,320,180);ctx.clearRect(Date.now()%300,0,10,180)},60);
   const stream=canvas.captureStream(15),surface=++count===1?'monitor':'browser';
   stream.getVideoTracks()[0].getSettings=()=>({displaySurface:surface});
   if(count!==2){
    const audio=new AudioContext(),osc=audio.createOscillator(),out=audio.createMediaStreamDestination();
    osc.connect(out);osc.start();stream.addTrack(out.stream.getAudioTracks()[0]);
   }
   window.currentStream=stream;return stream;
  };
 });
 await page.check('#consent');
 for(const message of ['Kies alleen','Geen geluidsspoor']){
  await page.click('#pick');
  assert((await page.innerText('#message')).startsWith(message));
  assert(await page.evaluate(()=>!window.currentStream.active));
 }
 await page.click('#pick');await page.click('#start');await page.click('#cancel');
 await page.waitForSelector('#pick:visible');
 assert.equal((await sources()).length,0);
 await page.click('#pick');await page.click('#start');
 await page.waitForTimeout(2400);
 let analysis;
 await page.route('**/api/sources/*/analyze',route=>{
  analysis=route.request().postDataJSON();return route.fulfill({json:{id:'fixture'}});
 });
 await page.click('#stop');
 try{await page.waitForSelector('#queue:visible')}catch(error){console.log(await page.innerText('#message'));throw error}
 const result=await sources();
 assert.equal(result.length,1);assert.equal(result[0].media.audio,true);
 assert(result[0].media.duration>1.5);
 assert.equal(analysis.preset,'viral-streamer');
 assert.equal(await page.evaluate(()=>window.currentStream.active),false);
 assert.deepEqual(errors,[]);
 console.log('Edge tab simulation OK. Indexed duration:',result[0].media.duration,'s, audio present. Analysis request verified.');
})().catch(e=>{console.error(e);process.exitCode=1}).finally(async()=>{await browser?.close();server.close();db.close()});
