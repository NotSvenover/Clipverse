(()=>{
 const dialog=$('#addClip'), sample=$('#clipSample'), note=$('#clipNote'), choices=$('#clipChoices');
 const field=$('#clipLink'), file=$('#clipFile'), form=$('#checkClip');
 const origin=s=>s.attributionUrl||s.originalUrl||s.url;
 const original=s=>safeUrl(origin(s))?'<a target="_blank" rel="noopener noreferrer" href="'+safeUrl(origin(s))+'">Origineel openen ↗</a>':'';
 const video=id=>'/api/sources/'+id+'/video';
 const name=s=>esc(s.title||s.name||s.url);
 const info=s=>esc([s.platform,s.creator,(s.media?.duration??s.duration)?time(s.media?.duration??s.duration):''].filter(Boolean).join(' · '));
 const download=s=>'<a download="'+esc((s.name||'video').replace(/\.(mp4|mov|webm)$/i,''))+({ 'video/x-msvideo':'.avi','video/webm':'.webm','video/quicktime':'.mov','video/x-matroska':'.mkv'}[s.media.format]||'.mp4')+'" href="'+video(s.id)+'">Downloaden · origineel</a>';
 window.downloadSource=s=>{
  const box=document.createElement('div');box.innerHTML=download(s);box.firstChild.click();
 };
 function key(url){
  if(!safeUrl(url))return '';
  let u;try{u=new URL(url)}catch{return ''}
  return u.hostname.endsWith('youtube.com')?'yt:'+(u.searchParams.get('v')||u.pathname.split('/').pop()):url;
 }
 function actions(s){
  const latest=state.clips.find(c=>c.sourceId===s.id&&c.directDraft);
  const mp4=latest&&exported(latest)?'<a download href="/api/clips/'+latest.id+'/download">Bewerkte MP4 downloaden</a>':'';
  return '<div class="actions">'+directButtons(s.id)+'<button class="primary" data-place-source="'+s.id+'">Plaatsen</button>'+download(s)+mp4+'<button data-wmsource="'+s.id+'">Watermerk</button></div>';
 }
 window.renderMine=()=>{
  const urls=new Set(), entries=[];
  const normalize=v=>v.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
  const words=normalize($('#clipSearch').value.trim()).split(/\s+/);
  function card(s,html){
   const text=normalize([s.title,s.name,s.creator,s.owner,s.platform,origin(s)].join(' '));
   if(words.every(w=>text.includes(w)))entries.push({at:Date.parse(s.savedAt||s.created)||0,html});
  }
  state.sources.filter(s=>s.media&&!s.liveWindow).forEach(s=>{
   if(!s.missing&&!s.watermarkParent)urls.add(key(origin(s)));
   card(s,'<article class="panel"><small>'+when(s.created)+' - '+info(s)+'</small><h3>'+name(s)+'</h3>'+original(s)+
    (s.missing?'<p>Bronbestand ontbreekt.</p><button data-replace="'+s.id+'">Opnieuw importeren</button>':
    '<p>'+(s.watermarkParent?'Watermerkkopie':'Lokaal beschikbaar')+'</p><button data-watchsource="'+s.id+'">Voorbeeld</button>'+actions(s))+'</article>');
  });
  (state.savedLinks||[]).forEach((s,i)=>!urls.has(key(s.url))&&card(s,
   '<article class="panel"><small>Alleen link · '+when(s.savedAt)+' '+info(s)+'</small><h3>'+name(s)+'</h3>'+original(s)+' <button data-linkpreview="'+i+'">Voorbeeld en import</button><button data-place-link="'+i+'">Plaatsen</button></article>'));
  update('#mine',entries.sort((a,b)=>b.at-a.at).map(e=>e.html).join('')||($('#clipSearch').value?'<p>Geen bronnen gevonden. Wis je zoekopdracht.</p>':'<p>Voeg een video toe of sla een link uit Viral clips op.</p>'));
 };
 let blob,item,busy=false;
 function reset(){
  sample.replaceChildren();choices.replaceChildren();note.textContent='';
  if(blob)URL.revokeObjectURL(blob);
  blob=null;
 }
 function local(s){
  reset();form.hidden=true;$('#clipDrop').hidden=true;
  sample.innerHTML='<h3>'+name(s)+'</h3>'+info(s)+' '+original(s)+'<video controls playsinline></video>';
  note.textContent='Opgeslagen in Mijn clips.';
  playSource(sample.querySelector('video'),s,note);
  choices.innerHTML=actions(s);
 }
 async function run(work,retry){
  if(busy)return;
  busy=true;
  const controls=[...dialog.querySelectorAll('input,button')];
  controls.forEach(b=>b.disabled=true);
  try{await work()}catch(e){
   note.textContent=e.message;
   if(retry?.isConnected)retry.textContent='Opnieuw proberen';
  }finally{busy=false;controls.forEach(b=>b.disabled=false)}
 }
 function platform(s){
  reset();item=s;field.value=s.url;
  sample.innerHTML='<h3>'+name(s)+'</h3>Platformvoorbeeld · '+info(s)+' '+original(s);
  if(/^https:\/\/www\.(youtube-nocookie\.com\/embed\/[\w-]{11}|tiktok\.com\/player\/v1\/\d+)$/.test(s.preview)){
   const frame=document.createElement('iframe');frame.src=s.preview;frame.title='Platformvoorbeeld';sample.append(frame);
  }
  note.textContent=(s.notes||[]).join(' ');
  choices.innerHTML='<button class="primary">Opslaan in Mijn clips</button><button>Alleen link opslaan</button>';
  choices.firstChild.onclick=event=>run(async()=>{
   if(!confirm('Mag je deze video downloaden en bewerken?'))return;
   const id=await window.importViral(s.url,note,'save');
   local(source(id));
  },event.currentTarget);
  choices.lastChild.onclick=event=>{
   const button=event.currentTarget;
   return run(async()=>{
    note.textContent='Link opslaan…';await post('/api/discovery/save',{url:s.url});await freshState();
    note.textContent='Link opgeslagen in Mijn clips. Er is nog geen lokale kopie aangemaakt.';
    button.textContent='Alleen link opslaan';
   },button);
  };
 }
 window.addOwnClip=(s,pick=false)=>{
  reset();item=null;field.value='';file.value='';form.hidden=false;$('#clipDrop').hidden=false;
  dialog.showModal();
  if(s)platform(s);
  if(pick)file.click();
 };
 dialog.oncancel=e=>{if(busy)e.preventDefault()};
 dialog.onclose=reset;
 $('#leaveClip').onclick=()=>dialog.close();
 field.oninput=()=>{reset();item=null;file.value=''};
 $('#clipPaste').onclick=async()=>{
  try{field.value=await navigator.clipboard.readText();field.oninput();form.requestSubmit()}
  catch{field.focus();note.textContent='Plak met Ctrl+V.'}
 };
 form.onsubmit=e=>{
  e.preventDefault();return run(async()=>{
   field.oninput();note.textContent='Link controleren…';
   platform(await post('/api/discovery/inspect',{url:field.value}));
  });
 };
 function choose(f){
  if(!f||busy)return;
  reset();blob=URL.createObjectURL(f);
  sample.innerHTML='<h3>'+esc(f.name)+'</h3>'+(item?'Bij bronlink '+original(item):'')+'<video controls playsinline></video>';
  const player=sample.querySelector('video');
  player.onerror=()=>{if(!busy&&player.isConnected)note.textContent='Geen browservoorbeeld. Na opslag kan de studio een afspeelkopie maken.'};
  player.src=blob;
  choices.innerHTML='<button class="primary">Opslaan in Mijn clips</button>';
  choices.firstChild.onclick=event=>run(async()=>{
   const body=new FormData();body.set('video',f);body.set('reuse','yes');
   if(item)body.set('origin',item.url);
   note.textContent='Bestand controleren en opslaan…';
   const result=await api('/api/sources',{method:'POST',body});
   await freshState();local(source(result.id));
  },event.currentTarget);
 }
 file.onchange=()=>choose(file.files[0]);
 dialog.ondragover=e=>e.preventDefault();
 dialog.ondrop=e=>{e.preventDefault();if(!form.hidden)choose(e.dataTransfer.files[0])};
 document.addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b)return;
  const d=b.dataset;
  if('addclip' in d)window.addOwnClip();
  if(d.linkpreview)window.addOwnClip(state.savedLinks[d.linkpreview]);
  if(d.watchsource){window.addOwnClip();local(source(d.watchsource))}
  if(d.replace){
   const s=source(d.replace);
   window.addOwnClip(origin(s)?{...s,url:origin(s)}:null);
  }
  if(d.wmsource||d.direct&&dialog.contains(b))dialog.close();
  if(d.wmsource)window.openWatermarkSource(d.wmsource);
 });
 if(state)window.renderMine();
})();
