(()=>{
 const form=$('#obsConnection'),status=$('#obsStatus'),replay=$('#obsReplay');
 const connect=form.querySelector('button'),password=form.elements.password;
 let socket;
 const sha256=async text=>btoa(String.fromCharCode(...new Uint8Array(
  await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text)))));
 form.onsubmit=event=>{
  event.preventDefault();
  if(socket){socket.close();return;}
  let secret=password.value;
  password.value='';
  if(!secret){status.textContent='Vul het wachtwoord van de lokale OBS WebSocket in.';return;}
  let ws;
  try{ws=new WebSocket('ws://127.0.0.1:4455','obswebsocket.json')}
  catch{secret='';status.textContent='OBS WebSocket is niet bereikbaar vanuit deze studio.';return;}
  socket=ws;
  let connected=false,reason='Controleer OBS WebSocket op lokale poort 4455 en het ingestelde wachtwoord.';
  status.textContent='Verbinding met OBS controleren…';
  connect.textContent='Verbinding sluiten';
  const timer=setTimeout(()=>{reason='OBS antwoordde niet binnen acht seconden.';ws.close()},8000);
  ws.onmessage=async event=>{
   try{
    const {op,d}=JSON.parse(event.data);
    if(op===0){
     const {salt,challenge}=d.authentication||{};
     if(!salt||!challenge){reason='Schakel wachtwoordbeveiliging in bij OBS WebSocket.';ws.close();return;}
     const authentication=await sha256(await sha256(secret+salt)+challenge);
     secret='';
     if(ws.readyState===WebSocket.OPEN)ws.send(JSON.stringify({op:1,d:{rpcVersion:1,authentication,eventSubscriptions:64}}));
    }
    if(op===2){
     clearTimeout(timer);
     connected=true;status.textContent='Verbonden met OBS. Wacht op een opgeslagen replay.';
    }
    if(op===5&&connected&&d.eventType==='ReplayBufferSaved'&&typeof d.eventData?.savedReplayPath==='string'){
     replay.textContent='Opgeslagen door OBS: '+d.eventData.savedReplayPath.split(/[\\/]/).at(-1);
     $('#obsImport').hidden=false;
    }
   }catch{reason='Onverwacht antwoord van OBS WebSocket.';ws.close();}
  };
  ws.onclose=()=>{
   clearTimeout(timer);secret='';socket=null;
   status.textContent=connected?'OBS-verbinding gesloten. Je kunt opnieuw verbinden.':reason;
   connect.textContent='Verbinden';
  };
 };
 $('#obsImport').onclick=()=>window.addOwnClip(null,true);
})();
