'use strict';
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {spawn}=require('node:child_process');
const {createHash}=require('node:crypto');
const expected={
 'herk-edit-kit/scripts/build-edl-review.mjs':'0de451d81112a1b57614b67395d4285d7b5d310cb3aa03db1e01e34211f412d6',
 'OpenMontage/tools/video/silence_cutter.py':'a5276c5813a1865030d53994c3dba5f93fd58d89e550dd3bb9a1b5d49d33fdd4',
 'OpenMontage/tools/analysis/scene_detect.py':'fb9210d21fcd47cfa5e89bef2ed215a78efffd411c078673bdff1dd2bb77f9d9'
};
function locate(env=process.env){
 if(!env.LOCALAPPDATA)return null;
 const root=path.join(env.LOCALAPPDATA,'Clipverse','Tools','creative');
 const at=name=>path.join(root,name);
 const pkg=name=>at('runtime/node_modules/'+name);
 const browser=[env.ProgramFiles,env['ProgramFiles(x86)'],env.LOCALAPPDATA].filter(Boolean)
  .flatMap(base=>['Google/Chrome/Application/chrome.exe','Microsoft/Edge/Application/msedge.exe'].map(file=>path.join(base,file)))
  .find(f=>fs.existsSync(f));
 const tools={node:at('runtime/node.exe'),python:at('OpenMontage/.venv/Scripts/python.exe'),
  herk:at('herk-edit-kit/scripts/build-edl-review.mjs'),hf:pkg('hyperframes/bin/hyperframes.mjs'),
  gsap:pkg('gsap/dist/gsap.min.js'),film:pkg('openfilm/plugins/film/lib/film-doc.mjs'),
  ffmpeg:path.resolve(__dirname,'../data/tools/ffmpeg.exe'),browser,
  ffprobe:at('../client/node_modules/@ffprobe-installer/win32-x64/ffprobe.exe')};
 if(!Object.values(tools).every(file=>file&&fs.existsSync(file)))return null;
 try{
  for(const [name,version] of Object.entries({openfilm:'0.5.8',hyperframes:'0.10.72',gsap:'3.14.2'})){
   if(JSON.parse(fs.readFileSync(pkg(name+'/package.json'),'utf8')).version!==version)return null;
  }
  for(const [file,expectedHash] of Object.entries(expected)){
   if(createHash('sha256').update(fs.readFileSync(at(file))).digest('hex')!==expectedHash)return null;
  }
 }catch{return null;}
 return {root,...tools};
}
function environment(tools,env=process.env){
 const out={};
 for(const k of ['SystemRoot','WINDIR','TEMP','TMP','APPDATA','LOCALAPPDATA','USERPROFILE','PROGRAMDATA','ProgramFiles',
  'ProgramFiles(x86)','ComSpec','PATHEXT','PROCESSOR_ARCHITECTURE','NUMBER_OF_PROCESSORS','LANG','TZ']){
  if(env[k])out[k]=env[k];
 }
 return {...out,PATH:[tools.node,tools.ffmpeg,tools.ffprobe].map(f=>path.dirname(f))
   .concat(path.join(env.SystemRoot||'C:\\Windows','System32'),env.SystemRoot||'C:\\Windows').join(path.delimiter),
  DO_NOT_TRACK:'1',HYPERFRAMES_NO_UPDATE_CHECK:'1',HYPERFRAMES_NO_TELEMETRY:'1',HF_HUB_OFFLINE:'1',
  HYPERFRAMES_FFMPEG_PATH:tools.ffmpeg,HYPERFRAMES_FFPROBE_PATH:tools.ffprobe,
  PUPPETEER_EXECUTABLE_PATH:tools.browser,CHROME_PATH:tools.browser,PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD:'1',
  PUPPETEER_SKIP_DOWNLOAD:'true',OMP_NUM_THREADS:'1',OPENBLAS_NUM_THREADS:'1',OPENCV_FFMPEG_THREADS:'1',
  OPENCV_FFMPEG_CAPTURE_OPTIONS:'threads;1',PRODUCER_LOW_MEMORY_MODE:'1',PYTHONUTF8:'1'};
}
// Only call with absolute binaries from locate(). Arguments never come from request bodies.
function run(tools,stage,signal,check,label,program,args,timeout=90000){
 signal?.throwIfAborted();check();
 return new Promise((resolve,reject)=>{
  const child=spawn(program,args,{cwd:stage,env:environment(tools),windowsHide:true,stdio:['ignore','ignore','pipe']});
  let failure=null,killing=false,tail='';
  const stop=reason=>{
   if(killing||child.exitCode!==null||!child.pid)return;
   killing=true;failure=reason;
   if(process.platform!=='win32'){child.kill();return;}
   const killer=spawn(path.join(process.env.SystemRoot,'System32','taskkill.exe'),['/PID',String(child.pid),'/T','/F'],
    {windowsHide:true,stdio:'ignore'});
   killer.once('error',()=>child.kill());killer.once('close',code=>{if(code)child.kill();});
  };
  const cancel=()=>stop(signal.reason??Error('Controle geannuleerd.'));
  child.once('spawn',()=>{try{os.setPriority(child.pid,os.constants.priority.PRIORITY_BELOW_NORMAL);}catch{}});
  child.stderr.setEncoding('utf8');
  child.stderr.on('data',data=>{tail=(tail+data).slice(-2000);});
  signal?.addEventListener('abort',cancel,{once:true});
  const timer=setTimeout(()=>stop(Error(label+' reageert te lang niet. Je montage is bewaard.')),timeout);
  const poll=setInterval(()=>{try{check();}catch(e){stop(e);}},750);
  child.once('error',()=>{failure=Error(label+' kan niet worden gestart. Controleer de installatie.');});
  child.once('close',code=>{
   clearTimeout(timer);clearInterval(poll);
   signal?.removeEventListener('abort',cancel);
   if(failure||signal?.aborted)return reject(failure||signal.reason);
   if(code!==0){
    const error=Error(label+' kon de controle niet afronden. Je montage is bewaard.');
    // Local diagnostics only. Never return command output, raw paths or transcripts from the API.
    Object.defineProperty(error,'localDetail',{value:tail});reject(error);return;
   }
   resolve();
  });
 });
}
module.exports={locate,environment,run};
