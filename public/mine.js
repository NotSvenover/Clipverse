(()=>{
 const dialog=$('#addClip'), sample=$('#clipSample'), note=$('#clipNote'), choices=$('#clipChoices');
 const field=$('#clipLink'), file=$('#clipFile'), form=$('#checkClip');
 const origin=s=>s.attributionUrl||s.originalUrl||s.url;
 const original=s=>safeUrl(origin(s))?'<a target="_blank" rel="noopener noreferrer" href="'+safeUrl(origin(s))+'">Origineel openen ↗</a>':'';
 const video=id=>'/api/sources/'+id+'/video';
 const name=s=>esc(s.title||s.name||s.url);
 const info=s=>esc([s.originPlatform||s.platform,s.creator,(s.media?.duration??s.duration)?time(s.media?.duration??s.duration):''].filter(Boolean).join(' · '));
 const download=s=>'<a download href="/api/sources/'+s.id+'/download">Downloaden</a>';
 window.downloadSource=s=>{
  const box=document.createElement('div');box.innerHTML=download(s);box.firstChild.click();
 };
 function key(url){
  if(!safeUrl(url))return '';
  let u;try{u=new URL(url)}catch{return ''}
  if(u.hostname==='youtu.be')return 'yt:'+u.pathname.slice(1);
  if(u.hostname.endsWith('.tiktok.com')&&u.pathname.includes('/video/'))return 'tt:'+u.pathname.split('/').filter(Boolean).pop();
  return u.hostname.endsWith('youtube.com')?'yt:'+(u.searchParams.get('v')||u.pathname.split('/').pop()):url;
 }
 function actions(s,mine=false){
  const latest=state.clips.find(c=>c.sourceId===s.id&&c.directDraft);
  const mp4=latest&&exported(latest)?'<a download href="/api/clips/'+latest.id+'/download">Bewerkte MP4 downloaden</a>':'';
  return '<div class="actions">'+directButtons(s.id)+'<button class="primary" data-place-source="'+s.id+'">Plaatsen</button>'+download(s)+(mine?'':mp4)+'<button data-wmsource="'+s.id+'">Watermerk</button></div>';
 }
 window.renderMine=()=>{render(false);render(true)};
 let removed=false;
 $('#mineBin').onclick=()=>{removed=!removed;$('#mineBin').textContent=removed?'Terug naar Mijn clips':'Prullenbak';render(true)};
 function render(mine){
  const urls=new Set(), entries=[];
  const normalize=v=>v.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
  const field=$(mine?'#mineSearch':'#clipSearch');
  const query=normalize(field.value.trim());
  const words=query.split(/\s+/);
  const filter=mine?'':$('#mineAvailability').value;
  function card(s,html){
   if(mine&&(s.media||s.mineId)){
    if(Boolean(s.mineHidden)!==removed)return;
    const controls=(!removed&&s.media&&!s.missing?'<button data-auto-source="'+esc(s.id)+'">Automatisch clips maken</button>':'')+'<button data-hide-source="'+esc(s.mineId||s.id)+'">'+(removed?'Terugzetten':'Naar prullenbak')+'</button>'+(removed?'<button data-erase-mine="'+esc(s.mineId||s.id)+'">Definitief verwijderen</button>':'');
    html=html.replace('</article>',controls+'</article>');
   }
   if(filter&&filter!==(s.media?(s.missing?'missing':'local'):'link'))return;
   const text=normalize([s.title,s.name,s.creator,s.owner,s.platform,origin(s)].join(' '));
   if(words.every(w=>text.includes(w)))entries.push({rank:query?(normalize(s.title||s.name||'').startsWith(query)?3:text.includes(query)?2:1):0,at:Date.parse(s.savedAt||s.created)||0,html});
  }
  state.sources.filter(s=>s.media&&!s.liveWindow).forEach(s=>{
   if(!filter&&!s.missing&&!s.watermarkParent){
    const id=key(origin(s));
    if(mine&&id&&urls.has(id)&&!s.attributionUrl)return;
    if(id)urls.add(id);
   }
   const thumb=s.localThumbnail?'/api/sources/'+s.id+'/thumbnail':thumbnail(s);
   card(s,'<article class="panel">'+(thumb?'<img loading="lazy" alt="" src="'+esc(thumb)+'">':!s.missing?'<video muted preload="metadata" playsinline src="'+video(s.id)+'#t=0.1"></video>':'')+'<small>'+when(s.created)+' - '+info(s)+'</small><h3>'+name(s)+'</h3>'+original(s)+
    '<p>Toestemming: '+(s.authorization==='user-confirmed'||s.authorized===true?'Bevestigd door gebruiker':'Niet vastgelegd')+'</p>'+
    (s.missing?'<p>Lokaal bestand ontbreekt. Opgeslagen montages blijven behouden.</p><button data-replace="'+s.id+'">Bestand opnieuw koppelen</button>':
    '<p>'+(s.watermarkParent?'Watermerkkopie':'Lokaal beschikbaar')+'</p><button data-watchsource="'+s.id+'">Voorbeeld</button>'+actions(s,mine))+'</article>');
  });
  (state.savedLinks||[]).forEach((s,i)=>{
   const id=key(s.url);if(urls.has(id))return;urls.add(id);
   card(s,
   '<article class="panel"><small>Alleen link · '+when(s.savedAt)+' '+info(s)+'</small><h3>'+name(s)+'</h3>'+original(s)+' <button data-linkpreview="'+i+'">Voorbeeld openen</button></article>');});
  if(mine)for(const c of (removed?state.trash:state.clips.filter(exported))){
   const src=source(c.sourceId);
   if(removed){
    card({...src,media:null,title:c.title||c.hook,created:c.trashedAt},'<article class="panel"><small>Montage</small><h3>'+esc(c.title||c.hook||'Montage')+'</h3><button data-restore="'+esc(c.id)+'">Terugzetten</button><button data-purge="'+esc(c.id)+'">Definitief verwijderen</button></article>');
    continue;
   }
   card({...src,media:null,name:src?.name,title:c.title||c.hook,created:c.created},'<article class="panel"><video controls playsinline preload="none" poster="'+clipUrl(c,'thumbnail')+'" src="'+clipUrl(c,'video')+'?v='+c.revision+'"></video><small>Montage · '+when(c.created)+'</small><h3>'+esc(c.title||c.hook||'Montage')+'</h3><div class="actions"><button data-edit="'+c.id+'">Bewerken</button><a download href="'+clipUrl(c,'download')+'">Downloaden</a><button data-trash="'+c.id+'">Naar prullenbak</button></div></article>');
  }
  const sort=mine?$('#mineSort').value:'new';
  update(mine?'#mineList':'#librarySources',entries.sort((a,b)=>sort==='old'?a.at-b.at:(sort==='rank'?b.rank-a.rank:0)||b.at-a.at).map(e=>e.html).join('')||(mine&&removed?'<p>Geen verwijderde items gevonden.</p>':field.value?'<p>Geen bronnen gevonden. Wis je zoekopdracht.</p>':'<p>Voeg een video toe of sla een link uit Viral clips op.</p>'));
 };
 $('#mineSearch').oninput=$('#mineSort').onchange=()=>render(true);
 $('#mineAvailability').onchange=()=>window.renderMine();
 let blob,item,replacement,busy=false;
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
  sample.innerHTML='<h3>'+name(s)+'</h3><p>Alleen link · '+info(s)+'</p><p>Toestemming: Niet vastgelegd</p>'+original(s);
  const twitch=/^https:\/\/clips\.twitch\.tv\/embed\?clip=[\w-]+$/.test(s.preview);
  const copy=state?.sources?.find(src=>src.media&&!src.missing&&!src.watermarkParent&&key(origin(src))===key(s.url));
  if(copy){
   const player=document.createElement('video');player.controls=true;player.playsInline=true;
   sample.innerHTML='<h3>'+name(copy)+'</h3><p>Lokaal beschikbaar · '+info(copy)+'</p>'+original(s);
   sample.append(player);playSource(player,copy,note);
  }else if(twitch||/^https:\/\/www\.(youtube-nocookie\.com\/embed\/[\w-]{11}|tiktok\.com\/player\/v1\/\d+)$/.test(s.preview)){
   const frame=document.createElement('iframe');
   frame.src=twitch?s.preview+'&parent='+encodeURIComponent(location.hostname)+'&autoplay=false':s.preview;
   frame.title='Platformvoorbeeld';
   if(s.platform==='TikTok'){
    const embed=document.createElement('button');embed.type='button';embed.textContent='TikTok-speler openen';
    embed.onclick=()=>embed.replaceWith(frame);
    const watch=document.createElement('button');watch.type='button';watch.textContent='Video ophalen en hier kijken';
    watch.onclick=()=>run(async()=>{const result=await window.obtainVideo(s.url,note);if(result)local(result)},watch);
    sample.append(watch,embed)
   }else sample.append(frame);
  }
  if(!copy)note.textContent=(s.notes||[]).join(' ');
  choices.innerHTML='<button class="primary">Eigen bestand koppelen</button><button>Link opslaan</button>';
  choices.firstChild.onclick=()=>file.click();
  if(['YouTube','TikTok'].includes(s.platform)){
   const button=document.createElement('button');button.textContent='Downloaden';
   choices.insertBefore(button,choices.lastChild);
   button.onclick=()=>run(async()=>{
    if(copy)return window.downloadSource(copy);
    const result=await window.obtainVideo(s.url,note);
    if(result){local(result);window.downloadSource(result)}
   },button);
  }
  choices.lastChild.onclick=event=>{
   const button=event.currentTarget;
   return run(async()=>{
    note.textContent='Link opslaan…';await post('/api/discovery/save',{url:s.url,referenceOnly:true});await freshState();
    note.textContent='Link opgeslagen in Mijn clips. Er is nog geen lokale kopie aangemaakt.';
    button.textContent='Link opslaan';
   },button);
  };
 }
 window.addOwnClip=(s,pick=false)=>{
  reset();item=null;replacement=null;field.value='';file.value='';form.hidden=false;$('#clipDrop').hidden=false;
  dialog.showModal();
  if(s)platform(s);
  if(pick)file.click();
 };
 window.relinkClipSource=id=>{
  window.addOwnClip();
  replacement=id;
  note.textContent='Kies het oorspronkelijke bestand om je montages opnieuw te openen.';
  file.click();
 };
 dialog.oncancel=e=>{if(busy)e.preventDefault()};
 dialog.onclose=reset;
 $('#leaveClip').onclick=()=>dialog.close();
 field.oninput=()=>{reset();item=null;replacement=null;file.value=''};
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
   if((item||replacement)&&!confirm('Bevestig dat je dit bestand mag opslaan en bewerken.'))return;
   if(replacement)body.set('replace',replacement);
   if(item)body.set('origin',item.url);
   if(item||replacement)body.set('authorized','yes');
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
  if(d.eraseMine){
   const id=d.eraseMine,src=source(id);
   const versions=[...state.clips,...state.trash].filter(c=>c.sourceId===id).map(c=>c.id+'@'+c.revision).sort();
   const label=b.closest('article').querySelector('h3').textContent;
   if(!confirm((src?'De lokale video en alle bijbehorende montages ('+versions.length+'), inclusief exports en concepten':'Deze opgeslagen link')+' definitief verwijderen?\n\n'+label+'\n\nDit kan niet ongedaan worden gemaakt.'))return;
   b.disabled=true;
   post('/api/mine/purge',{id,confirm:id,versions}).then(freshState).then(()=>window.renderMine()).catch(err=>alert(err.message)).finally(()=>b.disabled=false);
   return;
  }
  if(d.hideSource||d.autoSource){
   b.disabled=true;
   (async()=>{
    if(d.autoSource){await post('/api/sources/'+d.autoSource+'/analyze',options());location.hash='queue'}
    else await post('/api/mine/visibility',{id:d.hideSource,hidden:!removed});
    await freshState();window.renderMine();
   })().catch(err=>alert(err.message)).finally(()=>b.disabled=false);
  }
  if('addclip' in d)window.addOwnClip();
  if(d.linkpreview)window.addOwnClip(state.savedLinks[d.linkpreview]);
  if(d.watchsource){window.addOwnClip();local(source(d.watchsource))}
  if(d.replace)window.relinkClipSource(d.replace);
  if(d.wmsource||d.direct&&dialog.contains(b))dialog.close();
  if(d.wmsource)window.openWatermarkSource(d.wmsource);
 });
 if(state)window.renderMine();
})();
