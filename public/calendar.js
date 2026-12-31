(()=>{
 const root=$('#calendar'), T=PlanTime;
 const tiktok='https://www.tiktok.com/tiktokstudio/content',youtube='https://studio.youtube.com/',meta='https://business.facebook.com/latest/posts/scheduled_posts';
 const metaPublished='https://business.facebook.com/latest/posts/published_posts';
 const labels={vidiq:'Gepland via vidIQ',uploaded:'Geüpload · tijd controleren',draft:'Concept · niet ingepland',studio:'Gepland in Studio',screenshot:'Gepland volgens screenshot',completed:'Afgerond',failed:'Mislukt',cancelled:'Geannuleerd',aborted:'Afgebroken',interrupted:'Onderbroken'};
 const link=(url,label)=>'<a target="_blank" rel="noopener noreferrer" href="'+esc(url)+'">'+label+' ↗</a>';
 const displayName=p=>p==='YouTube'?'YouTube Shorts':p==='Instagram'?'Instagram Reels':p;
 function platformLink(r,detail=false){
  if(r.platform==='TikTok'&&r.provider==='buffer'&&!C.published(r))return link('https://publish.buffer.com/',detail?'Open in Buffer':'Buffer');
  if(r.platform==='Instagram'&&C.published(r))return link(metaPublished,'Meta · Gepubliceerd');
  if(r.platform==='Instagram')return link(meta,detail?'Open in Meta-planner':'Meta-planner');
  if(r.platform==='TikTok')return link(tiktok,detail?'Open in Studio':'Studio');
  if(r.platform==='YouTube')return link(/^[\w-]{11}$/.test(r.videoId)?youtube+'video/'+r.videoId+'/edit':youtube,detail?'Open in Studio':'Studio');
  return '';
 }
 function status(r){
  if(r.ambiguous)return 'Controleer de lokale koppeling';
  if(C.published(r))return 'Publicatie bevestigd';
  const past=Date.parse(r.at)<=Date.now();
  if(r.platform==='TikTok'&&r.provider==='buffer'&&r.status==='studio')return past?'Geplande tijd voorbij · controleer Buffer':'Gepland in Buffer';
  if(r.platform==='Instagram'){
   if(r.status==='studio')return past?'Geplande tijd voorbij · controleer Meta':'Gepland in Meta';
   if(r.status==='vidiq')return 'Controleer de planning in Meta';
  }
  if(past&&['vidiq','studio','screenshot','uploaded'].includes(r.status))return 'Tijd verstreken · controle nodig';
  return labels[r.status]||r.state||'Controle nodig';
 }
 function deviation(r,detail=false){
  if(!C.published(r))return '';
  const delta=C.instant(r.at)-C.instant(r.plannedAt);
  const seconds=Math.round(Math.abs(delta)/1000);
  if(!seconds)return '';
  const minutes=Math.floor(seconds/60),rest=seconds%60;
  const duration=[minutes&&minutes+' min',rest&&rest+' sec'].filter(Boolean).join(' ');
  const difference=duration+(delta>0?' later':' eerder');
  return detail?'Gepland op '+observed(r.plannedAt)+' · '+difference:difference+' dan gepland';
 }
 const local=r=>T.local(Date.parse(r.at));
 const observed=at=>new Date(at).toLocaleString('nl-NL',{timeZone:T.zone,dateStyle:'medium',timeStyle:'short'});
 const C=window.cvCalendar;
 let from=C.localDate(Date.now()),snapshot,sequence=0;
 let data,filter='',day='',past=false,monthly=false,localRows=[];
 const modal=document.createElement('dialog');
 modal.onclose=()=>{if(!modal.open){modal.querySelector('video')?.pause();modal.replaceChildren()}};
 modal.id='calendarEdit';document.body.append(modal);
 async function load(){
  const requestId=++sequence;
  if(!data)root.textContent='Planning ophalen…';
  try{
   const incoming=await api('/api/calendar');
   const own=await post('/api/publishing/planList',{}).then(({jobs,drafts})=>[
    ...jobs.filter(j=>j.at&&Number.isFinite(+j.at)).map(j=>({jobId:j.id,at:new Date(+j.at).toISOString(),name:j.title||j.name,platform:j.platform,videoId:j.platform==='youtube'?j.remote:undefined,clip:j.clip,state:'Lokale taak · '+j.status})),
    ...drafts.flatMap(d=>{
     const times=T.options(d.d.local);
     if(!times.length)return [];
     const at=times.includes(Number(d.d.offset))?Number(d.d.offset):times[0];
     return [{draftId:d.id,at:new Date(at).toISOString(),name:d.d.title||d.d.hook||d.d.caption,platform:d.p,clip:d.clip,state:'Lokaal concept · niet ingepland'}];
    })
   ]).catch(()=>null);
   if(sequence!==requestId)return;
   data=incoming;localRows=own;render();
  }catch(e){if(sequence===requestId)root.innerHTML='<p role="alert">Kalender niet geladen. '+esc(e.message)+'</p><button data-read>Opnieuw proberen</button> <button data-local>Lokale taken en concepten</button>'}
 }
 function card(r){
  const c=C.canPropose(r)&&r.edit?.changes;
  const close=snapshot.alerts.get(r);
  const changed=deviation(r);
  const actions=r.ambiguous||r.platform==='Instagram'&&!r.id?platformLink(r):
   r.id?'<button data-cal-row="'+esc(r.id)+'">Bekijk details</button>'+platformLink(r):
   r.jobId?'<button data-job-id="'+esc(r.jobId)+'">Bekijk lokale taak</button>':
   r.draftId?'<button data-draft-id="'+esc(r.draftId)+'">Open lokaal concept</button>':'';
  return '<article class="calCard" data-state="'+esc(r.status||'local')+'">'+
   '<div class="calWhen"><time datetime="'+esc(r.at)+'">'+local(r).slice(11)+'</time><small>'+esc(status(r))+'</small></div>'+
   '<div class="calDescription">'+
   (changed?'<small>'+esc(changed)+'</small>':'')+
   (!r.hasLocalCopy&&r.clip&&state?.clips?.some(clip=>clip.id===r.clip&&clip.export&&!clip.exportMissing&&!clip.trashedAt)?'<img loading="lazy" alt="" src="/api/clips/'+encodeURIComponent(r.clip)+'/thumbnail">':'')+
   '<strong>'+esc(r.name||'Lokale montage')+'</strong>'+(r.title||r.text?'<p>'+esc(r.title||r.text)+'</p>':'')+
   (close?'<small class="calAlert">'+Math.round(close.minutes)+' min na de vorige TikTok · minimaal 3 uur nodig</small>':'')+
   (c?'<b>Voorstel · '+(c.action==='cancel'?'annuleren':local(c).replace('T',' '))+(r.edit.source!==data.checkedAt?' · opnieuw controleren':'')+'</b>':'')+
   '</div><div class="actions">'+actions+'</div></article>';
 }
 function render(){
  const today=C.localDate(Date.now());
  snapshot=C.summarize([...data.rows,...(localRows||[])]);
  const platforms=C.platforms.filter(p=>!filter||filter===p);
  const items=snapshot.rows.filter(r=>platforms.includes(r.platform));
  const groups=Map.groupBy(items,r=>C.localDate(Date.parse(r.at)));
  const first=from.slice(0,7)+'-01',start=new Date(first+'T12:00Z');
  const days=[...groups.keys()].filter(d=>day?d===day:monthly?d.slice(0,7)===from.slice(0,7):past||d>=today);
  const date=(d,options)=>new Date(d+'T12:00Z').toLocaleDateString('nl-NL',{...options,timeZone:T.zone});
  const stamp=data.checkedAt&&Number.isFinite(Date.parse(data.checkedAt))?'Laatst ingelezen op '+observed(data.checkedAt):'Nog geen planning ingelezen';
  const length=monthly?new Date(Date.UTC(start.getUTCFullYear(),start.getUTCMonth()+1,0)).getUTCDate():7;
  const strip=(monthly?'<span></span>'.repeat((start.getUTCDay()+6)%7):'')+Array.from({length},(_,i)=>{
   const d=C.plus(monthly?first:from,i),list=groups.get(d)||[];
   const present=platforms.filter(p=>list.some(row=>row.platform===p));
   return '<button data-date="'+d+'" aria-label="'+date(d,{weekday:'long',day:'numeric',month:'long'})+' · '+list.length+(list.length===1?' item':' items')+(present.length?' · '+present.map(displayName).join(', '):'')+'" aria-pressed="'+(d===day)+'" '+(d===today?'aria-current="date"':'')+'>'+
    '<span>'+date(d,{weekday:'short'})+'</span><strong>'+date(d,{day:'numeric'})+'</strong>'+
    '<small>'+present.map(p=>'<i class="calDot '+p+'"></i>').join('')+'</small></button>';
  }).join('');
  const pending=data.rows.filter(r=>r.edit?.changes&&C.canPropose(r)).length;
  root.innerHTML='<header><div><h1>Kalender</h1><p>'+esc(stamp)+' · Amsterdam</p></div><div class="actions">'+link(tiktok,'TikTok Studio')+link(youtube,'YouTube Studio')+link(meta,'Meta-planner')+
   '<button data-local>Lokale taken en concepten</button></div></header>'+
   '<div class="calFilters"><div class="calTop"><button data-shift="-1" aria-label="Vorige '+(monthly?'maand':'zeven dagen')+'">‹</button><b>'+date(from,{month:'long',year:'numeric'})+'</b><button data-shift="1" aria-label="Volgende '+(monthly?'maand':'zeven dagen')+'">›</button>'+
   '<button data-month aria-pressed="'+monthly+'">Maand</button>'+
   '<input aria-label="Kies datum" type="date" value="'+day+'">'+
   '<select aria-label="Platform">'+['',...C.platforms].map(p=>'<option value="'+p+'" '+(filter===p?'selected':'')+'>'+displayName(p||'Alle platforms')+'</option>').join('')+'</select></div>'+
   '<div class="calWeek">'+strip+'</div><div class="calLegend">'+platforms.map(p=>'<span><i class="calDot '+p+'"></i>'+displayName(p)+'</span>').join('')+
   '<span class="calRange"><button data-cal-all aria-pressed="'+(!monthly&&!day&&!past)+'">Vanaf vandaag</button><button data-past aria-pressed="'+(!monthly&&!day&&past)+'">Alle dagen</button></span></div></div>'+
   '<div class="calTools"><p>TikTok · Proeftijden '+T.tiktok.times.join(' · ')+'. Voorstellen blijven lokaal. Controleer de planning in Studio of de Meta-planner.</p><div class="actions"><button data-read>Herladen</button><button data-copy>'+(pending?'Kopieer '+pending+(pending===1?' voorstel':' voorstellen'):'Kopieer vraag om update')+'</button></div></div>'+
   (!localRows?'<p>Lokale taken konden niet worden gelezen.</p>':'')+
   (snapshot.invalid?'<p role="status">'+snapshot.invalid+' items zonder geldige datum. Controleer de import.</p>':'')+
   (snapshot.unsupported?'<p role="status">Niet alle items hebben een bekend platform. Controleer de import.</p>':'')+
   (days.map(d=>{
    const list=groups.get(d),count=snapshot.byDay.get(d);
    return '<h2>'+(d===today?'Vandaag · ':'')+date(d,{weekday:'long',day:'numeric',month:'long',year:'numeric'})+'</h2><div class="calGrid">'+platforms.filter(p=>list.some(r=>r.platform===p)).map(p=>{
     const entries=list.filter(r=>r.platform===p),total=count[p];
     const note=p==='TikTok'?((total.day+total.night)+' van '+T.tiktok.max+' · nacht telt mee · minimaal 3 uur ertussen'):
      (p==='YouTube'?'Shorts-proef':p==='Instagram'?'Meta':'Import')+' · '+total.day+' overdag'+', '+total.night+' vóór 06.00.';
     return '<section data-platform="'+p+'"><h3><i class="calDot '+p+'"></i>'+displayName(p)+'</h3><p class="calMeta">'+note+'</p>'+entries.map(card).join('')+'</section>';
    }).join('')+'</div>';
   }).join('')||'<div class="calEmpty"><h2>'+(day?date(day,{weekday:'long',day:'numeric',month:'long'}):'Geen items voor deze selectie')+'</h2><p>'+(day?'Geen items op deze dag. Kies een andere datum of bekijk alle dagen.':filter==='Instagram'?'Hier verschijnen handmatig bevestigde Reels uit de Meta-planner.':'Bekijk lokale taken en concepten of controleer de planning in Studio of de Meta-planner.')+'</p></div>');
  root.querySelectorAll('img').forEach(img=>{img.onerror=()=>{img.hidden=true};if(img.complete&&!img.naturalWidth)img.hidden=true});
  root.querySelector('input').onchange=e=>{day=e.target.value;if(day)from=day;past=false;render()};
  root.querySelector('select').onchange=e=>{filter=e.target.value;render();root.querySelector('select').focus({preventScroll:true})};
 }
 function localVideo(r){
  const receipt=r.hasLocalCopy,clip=r.clip&&state?.clips?.find(c=>c.id===r.clip&&c.export&&!c.exportMissing&&!c.trashedAt);
  if(!receipt&&!clip)return '<p>Geen lokale video beschikbaar.'+(r.platform==='Instagram'?'':' Bekijk de post in Studio.')+'</p>';
  const id=encodeURIComponent(receipt?r.id:r.clip);
  const proof=r.previewProof?'?proof='+encodeURIComponent(r.previewProof):'';
  const props=receipt?'src="/api/calendar/'+id+'/preview'+proof+'"':'poster="/api/clips/'+id+'/thumbnail" src="/api/clips/'+id+'/last-export"';
  return '<div class="calViewer"><video aria-label="Lokale montage" controls playsinline preload="metadata" '+props+'></video><small data-asset>'+(
    receipt?(r.platform==='Instagram'?'Lokale kopie van deze Reel':'Lokale kopie van deze upload'):'Laatste lokale export. Deze kan afwijken van de upload.')+'</small></div>';
 }
 function edit(r){
  const yt=r.platform==='YouTube',ig=r.platform==='Instagram',editable=C.canPropose(r);
  const changes=editable&&r.edit?.changes,v=changes?.action==='change'?changes:r;
  const changed=deviation(r,true);
  const destination=ig?(C.published(r)?'Meta':'de Meta-planner'):r.platform==='TikTok'&&r.provider==='buffer'?'Buffer':'Studio';
  const privacy=r.privacy==='public'?'Openbaar':r.privacy==='private'?'Privé':yt&&r.privacy==='unlisted'?'Verborgen':'Niet vastgelegd';
  const comments=typeof r.comments==='boolean'?(r.comments?'Toegestaan':'Uitgeschakeld'):'Niet vastgelegd';
  const input=(key,label,max)=>'<label>'+label+'<input name="'+key+'" maxlength="'+max+'" value="'+esc(v[key])+'"'+(editable?'':' readonly')+'></label>';
  modal.innerHTML='<form><div class="calHeading actions"><h2>'+esc(r.name||displayName(r.platform))+'</h2><button type="button" data-close>Sluiten</button></div>'+
   '<p>'+displayName(r.platform)+' · '+observed(r.at)+' (Amsterdam) · '+esc(status(r))+'</p>'+
   (changed?'<p>'+esc(changed)+'</p>':'')+
   '<div class="actions">'+platformLink(r,true)+'<button type="button" data-text>Tekst kopiëren</button></div>'+localVideo(r)+
   (ig||!editable?'<dl class="calRecorded"><dt>Zichtbaarheid</dt><dd>'+privacy+'</dd>'+(yt?'':'<dt>Reacties</dt><dd>'+comments+'</dd>')+
    (Number.isFinite(Date.parse(r.verifiedAt))?'<dt>Gecontroleerd</dt><dd>'+observed(r.verifiedAt)+'</dd>':'')+'</dl>':'')+
   (r.partial&&!C.published(r)&&(!ig||!editable)?'<p>Controleer ontbrekende gegevens in '+destination+'.</p>':'')+
   (editable?'<p>Een voorstel blijft in Clipverse. Wijzig de planning zelf in '+destination+'.</p>'+
    '<label>Moment in Amsterdam<input name="local" type="datetime-local" required value="'+local(v)+'"></label><label hidden>Wintertijd<select name="offset"></select></label>':'')+
   (yt?input('title','Titel',100)+input('tags','Zoektags, gescheiden door komma’s',500)+input('category','Categorie-ID',3):'')+
   '<label>'+(yt?'Beschrijving':'Bijschrift en hashtags')+'<textarea name="text" rows="5" maxlength="'+(yt?5000:2200)+'"'+(editable?'':' readonly')+(ig&&v.text==null?' placeholder="Niet vastgelegd"':'')+'>'+esc(v.text)+'</textarea></label>'+
   (ig||!editable?'':'<label>Zichtbaarheid<select name="privacy"><option value="public">Openbaar</option><option value="private">Privé</option>'+(yt?'<option value="unlisted">Verborgen</option>':'')+'</select></label>')+
   (yt||ig||!editable?'':'<label><input type="checkbox" name="comments" '+(v.comments?'checked':'')+'> Reacties toestaan'+(v.comments===undefined?' · nog onbekend':'')+'</label>')+
   (editable?'<label>Actie<select name="action"><option value="change">Aanpassen</option><option value="cancel">Annulering voorstellen</option></select></label>':'')+
   '<div class="actions">'+(editable?'<button class="primary">Voorstel opslaan</button>':'')+(changes?'<button type="button" data-reset>Voorstel verwijderen</button>':'')+'</div><p role="status"></p></form>';
  const f=modal.querySelector('form'),el=f.elements;
  const player=f.querySelector('video');
  if(player){
   const viewer=player.parentElement,side=document.createElement('div'),heading=f.firstElementChild;
   side.className='calDetails';
   side.append(...[...f.children].filter(e=>e!==viewer&&e!==heading));
   f.append(side);
   player.addEventListener('error',()=>{
    player.remove();side.prepend(viewer);
    viewer.className='';
    f.querySelector('[data-asset]').textContent='De lokale video ontbreekt of is gewijzigd. Controleer de post in '+destination+'.';
   },{once:true});
  }
  if(el.privacy)el.privacy.value=v.privacy;
  if(el.action)el.action.value=changes?.action||'change';
  function offsets(){
   const times=T.options(el.local.value);
   el.offset.parentElement.hidden=times.length!==2;
   el.offset.innerHTML=times.map((ms,i)=>'<option value="'+ms+'">'+(i?'UTC+1':'UTC+2')+'</option>').join('');
   if(times.includes(Date.parse(v.at)))el.offset.value=Date.parse(v.at);
  }
  if(el.local){offsets();el.local.onchange=offsets}
  const copy=modal.querySelector('[data-text]');
  const caption=()=>[el.title?.value,el.text.value,el.tags?.value].filter(Boolean).join('\n\n');
  const updateCopy=()=>{copy.disabled=!caption().trim();copy.textContent='Tekst kopiëren'};
  f.addEventListener('input',updateCopy);updateCopy();
  copy.onclick=async()=>{
   const value=caption();
   try{await navigator.clipboard.writeText(value);copy.textContent='Gekopieerd'}catch{window.prompt('Kopieer deze tekst',value)}
  };
  modal.querySelector('[data-close]').onclick=()=>modal.close();
  async function save(action){
   try{
    const body=Object.fromEntries(new FormData(f));
    if(el.comments)body.comments=el.comments.checked;
    r.edit=await post('/api/calendar/edit',{...body,action,id:r.id,version:r.edit?.version||0,checkedAt:data.checkedAt});
    modal.close();render();
   }catch(e){f.querySelector('[role=status]').textContent=e.message}
  }
  f.onsubmit=e=>{e.preventDefault();if(editable)save(el.action.value)};
  if(changes)modal.querySelector('[data-reset]').onclick=()=>save('reset');
  modal.showModal();
 }
 root.onclick=e=>{
  const d=e.target.closest('button')?.dataset||{};
  if('copy' in d){
   const pending=data.rows.filter(r=>r.edit?.changes&&C.canPropose(r)).map(r=>r.platform+' · '+r.name+' ('+r.id+')');
   const message=pending.length?'Controleer mijn opgeslagen Clipverse-voorstellen en toon de wijzigingen voor akkoord. '+pending.join(' / '):'Ververs de Clipverse-kalender met mijn actuele planning voor TikTok, YouTube Shorts en Instagram Reels. Wijzig geen publicaties.';
   Promise.resolve().then(()=>navigator.clipboard.writeText(message)).then(()=>{e.target.textContent='Gekopieerd · plak in Codex'},()=>{window.prompt('Kopieer naar Codex',message)});
  }
  if(d.calRow)edit(data.rows.find(r=>r.id===d.calRow));
  if('local' in d)return window.openLocalPlan();
  if(d.jobId)return window.openLocalPlan({jobId:d.jobId});
  if(d.draftId){
   const row=localRows?.find(r=>r.draftId===d.draftId);
   return row?window.openLocalPlan(row):load();
  }
  if('read' in d)return load();
  if('past' in d){day='';monthly=false;past=true;render()}
  if('calAll' in d){day='';monthly=false;from=C.localDate(Date.now());past=false;render()}
  if('month' in d){monthly=!monthly;from=day||from;day='';past=false;render();root.querySelector('[data-month]').focus({preventScroll:true})}
  if(d.date){day=day===d.date?'':d.date;render();root.querySelector('[data-date="'+d.date+'"]').focus({preventScroll:true})}
  if(d.shift){
   if(monthly){
    const first=new Date(from.slice(0,7)+'-01T12:00Z');
    first.setUTCMonth(first.getUTCMonth()+Number(d.shift));
    from=first.toISOString().slice(0,10);day='';
   }else{from=C.plus(from,7*Number(d.shift));day=from}
   past=false;render();root.querySelector('[data-shift="'+d.shift+'"]').focus({preventScroll:true});
  }
 };
 document.addEventListener('visibilitychange',()=>{if(!document.hidden&&location.hash==='#calendar'&&!modal.open)load()});
 const visit=()=>{if(location.hash==='#calendar')load()};
 $('#publishDialog').addEventListener('close',()=>{if(data)visit()});
 window.addEventListener('hashchange',visit);visit();
})();
