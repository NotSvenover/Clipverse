(()=>{
 const root=$('#calendar'), T=PlanTime;
 const tiktok='https://www.tiktok.com/tiktokstudio/content',youtube='https://studio.youtube.com/';
 const labels={vidiq:'Gepland via vidIQ',uploaded:'Geüpload · tijd controleren',draft:'Concept · niet ingepland',studio:'Gepland in Studio',screenshot:'Gepland volgens screenshot',completed:'Verzonden',failed:'Mislukt',cancelled:'Geannuleerd'};
 const link=(url,label)=>'<a target="_blank" rel="noopener noreferrer" href="'+esc(url)+'">'+label+' ↗</a>';
 const studio=r=>r.platform==='TikTok'?tiktok:/^[\w-]{11}$/.test(r.videoId)?youtube+'video/'+r.videoId+'/edit':youtube;
 const local=r=>T.local(Date.parse(r.at));
 let data,filter='',day='',past=false,localRows=[];
 const modal=document.createElement('dialog');
 modal.onclose=()=>{if(!modal.open)modal.replaceChildren()};
 modal.id='calendarEdit';document.body.append(modal);
 async function load(){
  try{
   data=await api('/api/calendar');
   localRows=await post('/api/publishing/planList',{}).then(({jobs,drafts})=>[
    ...jobs.filter(j=>j.at).map(j=>({at:new Date(j.at).toISOString(),name:j.title||j.name,platform:j.platform,clip:j.clip,state:j.status})),
    ...drafts.filter(d=>T.options(d.d.local).length).map(d=>({at:new Date(T.options(d.d.local)[0]).toISOString(),name:d.d.title||d.d.caption,platform:d.p,clip:d.clip,state:'Concept'}))
   ]).catch(()=>null);
   render();
  }catch(e){root.textContent='Kalender niet geladen. '+e.message+' Herstart Clipverse na lopende taken.'}
 }
 function card(r){
  const c=r.edit?.changes;
  const status=Date.parse(r.at)<=Date.now()&&['vidiq','studio','screenshot','uploaded'].includes(r.status)?'Tijd verstreken · controle nodig':labels[r.status]||r.state||'Controle nodig';
  return '<article class="calCard" data-state="'+esc(r.status||'local')+'"><time>'+local(r).slice(11)+'</time>'+
   (r.clip?'<img loading="lazy" alt="" src="/api/clips/'+encodeURIComponent(r.clip)+'/thumbnail">':'')+
   '<div><small>'+esc(status)+'</small><strong>'+esc(r.name||'Lokale montage')+'</strong><p>'+esc(r.title||r.text)+'</p>'+
   (c?'<b>Voorstel · '+(c.action==='cancel'?'annuleren':local(c).replace('T',' '))+(r.edit.source!==data.checkedAt?' · opnieuw controleren':'')+'</b>':'')+
   '<div class="actions">'+(r.id?'<button data-cal-row="'+esc(r.id)+'">Bekijken en wijzigen</button>'+link(studio(r),'Studio'):'<button data-local>Lokale planner</button>')+'</div></div></article>';
 }
 function render(){
  const rows=[...data.rows,...(localRows||[]).map(r=>({...r,platform:r.platform==='youtube'?'YouTube':'TikTok'}))].sort((a,b)=>Date.parse(a.at)-Date.parse(b.at));
  const days=[...new Set(rows.filter(r=>past||day||local(r).slice(0,10)>=T.local(Date.now()).slice(0,10)).map(r=>local(r).slice(0,10)))];
  const platforms=['TikTok','YouTube'];
  root.innerHTML='<header><div><h1>Publicatiekalender</h1><p>Amsterdam · Laatste import '+(data.checkedAt?T.local(Date.parse(data.checkedAt)).replace('T',' '):'nog geen')+'</p></div><div class="actions">'+link(tiktok,'TikTok Studio')+link(youtube,'YouTube Studio')+'<button data-local>Lokale planner</button></div></header>'+
   '<div class="actions"><input aria-label="Datum" type="date" value="'+day+'"><button data-cal-all>Vanaf vandaag</button><button data-past>Ook eerdere dagen</button><select aria-label="Platform">'+['',...platforms].map(p=>'<option value="'+p+'" '+(filter===p?'selected':'')+'>'+(p||'Beide platforms')+'</option>').join('')+'</select><button data-read>Lokale gegevens herladen</button><button data-copy class="primary">'+(data.rows.some(r=>r.edit?.changes)?'Opdracht voor wijzigingen kopiëren':'Opdracht voor synchronisatie kopiëren')+'</button></div>'+
   '<p>Vraag Codex om de Studio- en vidIQ-status te verversen. Wijzigingen hier zijn lokale voorstellen. De oorspronkelijke planning blijft actief.</p>'+
   (!localRows?'<p>Lokale taken konden niet worden gelezen.</p>':'')+
   (days.filter(d=>!day||day===d).map(d=>{
    const list=rows.filter(r=>local(r).startsWith(d)&&(!filter||filter===r.platform));
    if(!list.length)return '';
    return '<h2>'+new Date(d+'T12:00Z').toLocaleDateString('nl-NL',{weekday:'long',day:'numeric',month:'long',year:'numeric',timeZone:T.zone})+'</h2><div class="calGrid">'+platforms.filter(p=>!filter||filter===p).map(p=>{
     const items=list.filter(r=>r.platform===p);
     return '<div><h3>'+p+(p==='YouTube'?' Shorts':'')+' · '+items.length+'</h3>'+(p==='TikTok'&&data.tiktokTrial?.[d]?'<p>Dagtest · '+data.tiktokTrial[d].count+' van 3 in de import · '+data.tiktokTrial[d].available+' vrij volgens import. Nacht tot 06.00 telt apart.</p>':p==='YouTube'&&data.trial?.[d]?'<p>Dagtest · '+data.trial[d].count+' van 2 in de import · '+data.trial[d].available+' vrij volgens import. Nacht tot 06.00 telt apart.</p>':'')+(items.map(card).join('')||'<p>Geen items</p>')+'</div>';
    }).join('')+'</div>';
   }).join('')||'<p>Geen items voor deze selectie.</p>');
  root.querySelectorAll('img').forEach(img=>{img.onerror=()=>{img.hidden=true};if(img.complete&&!img.naturalWidth)img.hidden=true});
  root.querySelector('input').onchange=e=>{day=e.target.value;render()};
  root.querySelector('select').onchange=e=>{filter=e.target.value;render()};
 }
 function edit(r){
  const yt=r.platform==='YouTube',changes=r.edit?.changes,v=changes?.action==='change'?changes:r;
  const input=(key,label,max)=>'<label>'+label+'<input name="'+key+'" maxlength="'+max+'" value="'+esc(v[key])+'"></label>';
  modal.innerHTML='<form><div class="actions"><h2>'+esc(r.name)+'</h2><button type="button" data-close>Sluiten</button></div>'+
   '<p>'+r.platform+' · '+local(r).replace('T',' ')+' · '+esc(labels[r.status])+'</p>'+
   link(studio(r),'Open in Studio')+' <button type="button" data-text>Tekst kopiëren</button> '+(r.clip?'<video aria-label="Lokale montage" controls preload="none" poster="/api/clips/'+encodeURIComponent(r.clip)+'/thumbnail" src="/api/clips/'+encodeURIComponent(r.clip)+'/last-export"></video>':'')+
   '<p>Een voorstel wijzigt de actieve publicatie niet. Vraag Codex om het te verwerken of wijzig de planning rechtstreeks in Studio. Bij vidIQ blijft de planning daar actief.</p>'+
   (r.partial?'<p>Niet alle velden zijn bekend. Controleer ontbrekende gegevens in Studio.</p>':'')+
   '<label>Moment in Amsterdam<input name="local" type="datetime-local" required value="'+local(v)+'"></label><label hidden>Wintertijd<select name="offset"></select></label>'+
   (yt?input('title','Titel',100)+input('tags','Zoektags, gescheiden door komma’s',500)+input('category','Categorie-ID',3):'')+
   '<label>'+(yt?'Beschrijving':'Bijschrift en hashtags')+'<textarea name="text" rows="5" maxlength="'+(yt?5000:2200)+'">'+esc(v.text)+'</textarea></label>'+
   '<label>Zichtbaarheid<select name="privacy"><option value="public">Openbaar</option><option value="private">Privé</option>'+(yt?'<option value="unlisted">Verborgen</option>':'')+'</select></label>'+
   (yt?'':'<label><input type="checkbox" name="comments" '+(v.comments?'checked':'')+'> Reacties toestaan'+(v.comments===undefined?' · nog onbekend':'')+'</label>')+
   '<label>Actie<select name="action"><option value="change">Aanpassen</option><option value="cancel">Annulering voorstellen</option></select></label>'+
   '<div class="actions"><button class="primary">Voorstel opslaan</button>'+(changes?'<button type="button" data-reset>Voorstel verwijderen</button>':'')+'</div><p role="status"></p></form>';
  const f=modal.querySelector('form'),el=f.elements;
  el.privacy.value=v.privacy;el.action.value=changes?.action||'change';
  function offsets(){
   const times=T.options(el.local.value);
   el.offset.parentElement.hidden=times.length!==2;
   el.offset.innerHTML=times.map((ms,i)=>'<option value="'+ms+'">'+(i?'UTC+1':'UTC+2')+'</option>').join('');
   if(times.includes(Date.parse(v.at)))el.offset.value=Date.parse(v.at);
  }
  offsets();el.local.onchange=offsets;
  modal.querySelector('[data-text]').onclick=async e=>{
   const value=[el.title?.value,el.text.value,el.tags?.value].filter(Boolean).join('\n\n');
   try{await navigator.clipboard.writeText(value);e.target.textContent='Gekopieerd'}catch{window.prompt('Kopieer deze tekst',value)}
  };
  modal.querySelector('[data-close]').onclick=()=>modal.close();
  async function save(action){
   try{
    r.edit=await post('/api/calendar/edit',{...Object.fromEntries(new FormData(f)),comments:!!el.comments?.checked,action,id:r.id,version:r.edit?.version||0,checkedAt:data.checkedAt});
    modal.close();render();
   }catch(e){f.querySelector('[role=status]').textContent=e.message}
  }
  f.onsubmit=e=>{e.preventDefault();save(el.action.value)};
  if(changes)modal.querySelector('[data-reset]').onclick=()=>save('reset');
  modal.showModal();
 }
 root.onclick=e=>{
  const d=e.target.dataset;
  if('copy' in d){
   const pending=data.rows.filter(r=>r.edit?.changes).map(r=>r.platform+' · '+r.name+' ('+r.id+')');
   const message=pending.length?'Controleer mijn opgeslagen Clipverse-voorstellen en toon de wijzigingen voor akkoord. '+pending.join(' / '):'Ververs de Clipverse-kalender met mijn actuele TikTok- en YouTube-planning. Wijzig geen publicaties.';
   Promise.resolve().then(()=>navigator.clipboard.writeText(message)).then(()=>{e.target.textContent='Gekopieerd · plak in Codex'},()=>{window.prompt('Kopieer naar Codex',message)});
  }
  if(d.calRow)edit(data.rows.find(r=>r.id===d.calRow));
  if('local' in d)$('#planner').click();
  if('read' in d)load();
  if('past' in d){day='';past=true;render()}
  if('calAll' in d){day='';past=false;render()}
 };
 document.querySelector('#showCalendar')?.addEventListener('click',()=>{location.hash='calendar'});
 document.addEventListener('visibilitychange',()=>{if(!document.hidden&&location.hash==='#calendar'&&!modal.open)load()});
 const visit=()=>{if(location.hash==='#calendar')load()};
 window.addEventListener('hashchange',visit);visit();
})();
