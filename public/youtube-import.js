'use strict';
(()=>{
 const state=document.getElementById('state'),connect=document.getElementById('connect'),disconnect=document.getElementById('disconnect');
 async function execute(action){
  connect.disabled=disconnect.disabled=true;
  try{
   const res=await fetch('/api/vidiq/'+action,action==='status'?{cache:'no-store'}:{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({allowImports:action==='connect'})
   });
   const result=await res.json();
   if(!res.ok)throw Error(result.error||'Koppelen mislukt.');
   if(action==='connect'){
    const url=new URL(result.url);
    if(url.origin!=='https://mcp.vidiq.com'||url.pathname!=='/mcp/authorize')throw Error('Ongeldig aanmeldadres.');
    location.assign(url.href);return;
   }
   connect.hidden=!!result.connected;disconnect.hidden=!result.connected;
   state.textContent=result.connected?'Actief. Je kunt nu een YouTube-link in Clipverse plakken.':'De extra downloadroute staat uit.';
  }catch(error){state.textContent=error.message}
  finally{connect.disabled=disconnect.disabled=false}
 }
 if(location.origin!=='http://127.0.0.1:3212'||window.chrome?.webview||window.top!==window){
  state.textContent='Open http://127.0.0.1:3212/youtube-import.html in Edge of Chrome op deze pc.';
  connect.hidden=false;connect.textContent='Link kopiëren';
  connect.onclick=async()=>{await navigator.clipboard.writeText('http://127.0.0.1:3212/youtube-import.html');connect.textContent='Gekopieerd'};
  return;
 }
 connect.onclick=()=>execute('connect');
 disconnect.onclick=()=>execute('disconnect');
 execute('status');
})();
