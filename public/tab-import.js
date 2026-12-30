'use strict';
(()=>{
 const el=id=>document.getElementById(id);
 const say=text=>{el('message').textContent=text};
 const show=(...ids)=>{
  for(const id of ['setup','pick','start','stop','clock','cancel','preview','retry','queue','analysis'])
   el(id).hidden=!ids.includes(id);
 };
 const mime='video/webm;codecs=vp8,opus';
 if(window.top!==window||window.chrome?.webview||!navigator.mediaDevices?.getDisplayMedia||!window.MediaRecorder?.isTypeSupported(mime)){
  say('Plak deze link in Edge of Chrome op deze pc om te starten. '+location.href);
  const copy=document.createElement('button');
  copy.textContent='Link kopiëren';
  copy.onclick=async()=>{
   try{await navigator.clipboard.writeText(location.href);copy.textContent='Gekopieerd'}
   catch{copy.textContent='Selecteer de link hierboven en druk op Ctrl+C'}
  };
  el('message').after(copy);
  show();return;
 }
 el('clips').checked=!new URLSearchParams(location.search).has('prepare');
 let stream,recorder,timer,parts=[],bytes=0,source,blob,url,interrupted=false,discard=false;
 el('consent').onchange=()=>{el('pick').disabled=!el('consent').checked};
 function release(){
  clearInterval(timer);
  stream?.getTracks().forEach(track=>track.stop());
  stream=null;
  el('preview').srcObject=null;
 }
 function reset(text){
  release();parts=[];bytes=0;recorder=null;
  el('pick').disabled=!el('consent').checked;
  show('setup','pick','analysis');say(text);
 }
 async function pick(){
  if(!el('consent').checked||stream)return;
  el('pick').disabled=true;
  try{
   stream=await navigator.mediaDevices.getDisplayMedia({
    video:{displaySurface:'browser',frameRate:{ideal:30}},audio:true,
    selfBrowserSurface:'exclude',surfaceSwitching:'exclude',systemAudio:'exclude',monitorTypeSurfaces:'exclude'
   });
   const [video]=stream.getVideoTracks(),[audio]=stream.getAudioTracks();
   if(!el('consent').checked||video?.getSettings().displaySurface!=='browser')
    return reset('Kies alleen een browsertabblad. Het delen is gestopt.');
   if(!audio)return reset('Geen geluidsspoor. Kies het tabblad opnieuw met Tabbladaudio delen aan.');
   for(const track of [audio,video])track.onended=()=>{
    if(!stream)return;
    if(recorder)finish(true);
    else reset('Delen gestopt. Er is niets opgeslagen.');
   };
   el('preview').srcObject=stream;
   show('preview','start','cancel','analysis');
   say('Klopt het beeld? Start de opname en speel daarna de video af. Het voorbeeld is gedempt.');
  }catch{reset('Geen tabblad gedeeld. Er is niets opgenomen.')}
 }
 async function post(path,body,headers={}){
  const response=await fetch('/api/'+path,{method:'POST',body,headers});
  const result=await response.json();
  if(!response.ok||!result.id)throw Error(result.error||'Geen bevestiging van Clipverse.');
  return result.id;
 }
 async function save(){
  show();
  try{
   if(!source){
    say('Opname lokaal opslaan en beeld en geluid controleren…');
    const data=new FormData();
    data.set('video',blob,el('download').download);
    data.set('authorized','yes');data.set('reuse','yes');data.set('recording','tab');
    source=await post('sources',data);
    el('download').hidden=true;URL.revokeObjectURL(url);blob=null;
   }
   if(el('clips').checked){
    say('Opgeslagen. Analyse starten…');
    await post('sources/'+source+'/analyze',JSON.stringify({platform:'tiktok',preset:'viral-streamer',
     storyMix:true,range:'story',language:'auto',threshold:58,selection:'auto',asr:true,style:'bold'}),
     {'Content-Type':'application/json'});
    say('Analyse gestart. Je vindt het resultaat bij Mijn clips.');show('queue');
   }else say('Opgeslagen als lokale bron. Je kunt terug naar de studio.');
  }catch(error){
   say((source?'Opgeslagen. Controleer eerst de wachtrij. ':'Bewaar de opname voordat je dit tabblad sluit. ')+error.message);
   show('retry',...(source?['queue']:[]));
  }
 }
 function finish(incomplete=false){
  if(!recorder||recorder.state==='inactive')return;
  interrupted=incomplete;
  show();say('Opname afronden…');recorder.stop();release();
 }
 function start(){
  if(!stream||recorder)return;
  discard=interrupted=false;
  try{
   recorder=new MediaRecorder(stream,{mimeType:mime,videoBitsPerSecond:5000000});
   recorder.ondataavailable=event=>{
    if(!event.data.size||discard)return;
    parts.push(event.data);bytes+=event.data.size;
    if(bytes>=1024**3)finish(true);
   };
   recorder.onerror=()=>{interrupted=true;finish(true)};
   recorder.onstop=()=>{
    release();recorder=null;
    if(discard||!bytes)return reset(discard?'Opname geannuleerd.':'De opname bevat geen gegevens.');
    blob=new Blob(parts,{type:'video/webm'});parts=[];
    url=URL.createObjectURL(blob);
    el('download').href=url;el('download').hidden=false;
    el('download').download='Clipverse-tab-'+Date.now()+'.webm';
    if(interrupted){
     say('Opname onderbroken of 1 GiB bereikt. Controleer het bestand voor je het importeert.');
     el('retry').textContent='Deelopname importeren';show('retry','analysis');
    }else save();
   };
   recorder.start(1000);
  }catch{return reset('Opname starten mislukt. Controleer het gekozen tabblad.')}
  const since=Date.now();
  function tick(){const s=Math.floor((Date.now()-since)/1000);el('clock').textContent=Math.floor(s/60)+':'+String(s%60).padStart(2,'0')}
  tick();timer=setInterval(tick,1000);
  show('preview','stop','clock','cancel');say('Opname loopt. Speel de video af en stop hier zodra het fragment klaar is. Maximaal 1 GiB per opname.');
 }
 el('pick').onclick=pick;el('start').onclick=start;
 el('stop').onclick=()=>finish();el('retry').onclick=save;
 el('cancel').onclick=()=>{
  if(!recorder)return reset('Geen opname gemaakt.');
  discard=true;finish();
 };
 window.addEventListener('beforeunload',event=>{
  if(stream||recorder||blob){event.preventDefault();event.returnValue=true}
 });
 window.addEventListener('pagehide',()=>{release();if(url)URL.revokeObjectURL(url)});
})();
