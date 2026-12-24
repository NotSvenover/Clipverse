(()=>{
 const el=id=>document.getElementById(id);
 let config;
 const trial=el('shortsTrial');
 async function showFeed(){
  const log=el('feedLog'),items=await api('/api/shorts-feed');
  log.replaceChildren();
  for(const item of items){
   const p=document.createElement('p'),a=document.createElement('a');
   a.href='https://studio.youtube.com/video/'+item.video+'/analytics/tab-overview';a.target='_blank';a.rel='noopener';a.textContent=item.video;
   p.append(a,' · '+new Date(item.at).toLocaleString('nl-NL')+' · '+item.shown+' keer getoond · '+(!item.shown?'Geen feedbereik gemeten':item.stayed==null?'Kijkkeuze onbekend':item.stayed+'% bleef kijken · '+Number((100-item.stayed).toFixed(2))+'% swipete weg'));log.append(p);
  }
 }
 if(trial){
  trial.parentElement.ontoggle=()=>{if(trial.parentElement.open)showFeed().catch(error)};
  trial.onsubmit=async e=>{
   e.preventDefault();
   const data=Object.fromEntries(new FormData(trial));
   data.video=data.video.trim().match(/(?:shorts\/|youtu\.be\/|video\/|[?&]v=)([\w-]{11})/)?.[1]||data.video.trim();
   try{await post('/api/shorts-feed',data);trial.reset();await showFeed()}catch(e){error(e)}
  };
 }
 const list=()=>Array.from(new Set(el('names5').value.toLowerCase().split(/[\s,]+/).filter(Boolean).map(n=>n.replace(/^@/,''))));
 async function reviews(){
  const shelf=el('reviewShelf'),list=el('reviewCards');
  if(!shelf||el('live').hidden)return;
  const items=await api('/api/live-review');
  for(const node of [...list.children])if(!items.some(r=>r.id===node.id)&&node.querySelector('video').paused)node.remove();
  for(const item of items.slice().reverse()){
   if(el(item.id))continue;
   const card=document.createElement('article'),label=document.createElement('strong'),video=document.createElement('video');
   const reason=document.createElement('p'),keep=document.createElement('button'),skip=document.createElement('button');
   card.id=item.id;
   label.textContent=item.channel+' · '+Math.round(item.end-item.start)+' s';
   reason.textContent=item.reason+' · '+item.quote;
   video.controls=true;video.preload='none';video.playsInline=true;
   video.src='/api/sources/'+item.sourceId+'/video#t='+item.start+','+item.end;
   video.onplay=()=>{if(video.currentTime<item.start||video.currentTime>=item.end-.1)video.currentTime=item.start};
   video.ontimeupdate=()=>{if(video.currentTime>=item.end)video.pause()};
   keep.textContent='Bewaar en bewerk';keep.className='primary';skip.textContent='Overslaan';
   async function choose(action){
    keep.disabled=skip.disabled=true;video.pause();
    try{
     const result=await post('/api/live-review/'+item.id+'/'+action,{});
     card.remove();shelf.hidden=!list.children.length;
     if(action==='keep'){
      const draft=await post('/api/sources/'+result.sourceId+'/draft',{start:result.start,end:result.end,fromReview:true});
      await freshState();studioOpen(draft.id);
     }
    }catch(e){keep.disabled=skip.disabled=false;error(e)}
   }
   keep.onclick=()=>choose('keep');skip.onclick=()=>choose('dismiss');
   card.append(label,video,reason,keep,skip);list.prepend(card);
  }
  shelf.hidden=!list.children.length;
 }
 window.addEventListener('hashchange',()=>setTimeout(()=>reviews().catch(error),50));
 async function live(){
  reviews().catch(error);
  const s=await api('/api/live-five'),on=s.until>Date.now();
  if(!el('groupFields52'))return;
  if(!el('names5').dataset.init||on)el('names5').value=s.names.join(', ');
  el('names5').dataset.init='1';
  for(const id of ['names5','hours5','pick5'])el(id).disabled=on;
  el('groupFields52').hidden=on;
  const count=s.channels.filter(c=>['live','waiting'].includes(c.state)).length;
  const total=s.channels.length;
  const report=on?count+' live · '+total+(total===1?' kanaal':' kanalen'):'Groep uit';
  el('liveCount52').textContent=report;
  el('liveHomeCount').textContent=on?report:'Kies je streamers';
  el('liveShortcut').classList.toggle('watching',on);
  el('stop5').hidden=!on;el('start5').hidden=on;
  el('status5').textContent=on?(s.untilShutdown?'Actief tot pc uitgaat':'Actief tot '+new Date(s.until).toLocaleTimeString('nl-NL'))+' · maximaal '+s.limit+' gelijktijdige opnames':'Groep uit. Losse monitors staan hieronder.';
  const words={offline:'offline',waiting:'wacht op plek',connecting:'verbinden',live:'live',error:'controle mislukt',reconnecting:'opnieuw verbinden',paused:'gepauzeerd'};
  el('channels5').replaceChildren(...(on?s.channels:[]).map(c=>{
   const a=document.createElement('span');a.className='channel52';a.dataset.state=c.state||'checking';
   const name=document.createElement('strong'),status=document.createElement('span');
   name.textContent=c.name;status.textContent=(words[c.state]||'controleren')+(c.scans?' · '+c.scans+' scans':'')+(Number.isFinite(c.lag)&&c.state==='live'?' · '+c.lag+' s achter':'')+(c.reason?' · '+c.reason:'')+(c.skipped&&c.state!=='offline'?' · '+c.skipped+' s gemist':'');a.append(name,status);return a;
  }));
  const clips=(state?.clips||[]).filter(c=>c.fastLive&&exported(c)&&Date.now()-Date.parse(c.created)<24*3600000).slice(0,5);
  const badge=el('fresh5');
  const unseen=clips.filter(c=>Date.parse(c.created)>Number(sessionStorage.getItem('seen5')||0));
  badge.hidden=!unseen.length;
  badge.textContent=unseen.length+' nieuwe liveclip'+(unseen.length===1?'':'s')+' bekijken →';
  badge.onclick=()=>{sessionStorage.setItem('seen5',String(Date.now()));badge.hidden=true;location.hash='batch'};
  for(const id of ['fastClips','ready5']){
   const box=el(id),key=JSON.stringify(clips.map(c=>[c.id,c.revision]))+on;
   if(box.dataset.key===key)continue;
   box.dataset.key=key;
   box.textContent=clips.length?'':on?'De groep is actief. Nieuwe concepten verschijnen hier.':'Nog geen snelle liveclips van de afgelopen 24 uur.';
   for(const c of clips){
    const button=document.createElement('button');button.className='project';
    button.textContent=when(c.created)+' · '+(c.hook||c.title)+' · '+(c.selection5?.reason||'Reactie')+' → Bekijken';
    button.dataset.edit=c.id;box.append(button);
   }
  }
 }
 function render(data){
  if(!config){
   el('gap5').value=data.terms.join('\n');el('handle5').value=data.handle;el('track5').checked=data.track;
  }
  config=data;
  const rows=(id,lines,empty)=>{const box=el(id);box.textContent=lines.length?'':empty;
   for(const s of lines){const p=document.createElement('p');p.textContent=s;box.append(p)}};
  rows('trendItems',data.topics.filter(x=>!x.manual).slice(0,6).map(x=>x.creator+' · '+x.title+' · '+x.rate+' views/u '+(x.measured?'gemeten':'geschat')),'Geen recente trends gevonden.');
  rows('metrics5',data.results.map(x=>[x.title||x.video,x.platform,x.hour+' u',x.error||[x.views+' views',(x.likes??'–')+' likes',(x.comments??'–')+' reacties',(x.saves??'–')+' bewaard',(x.organic??'–')+' gedeeld'].join(' · ')].join(' · ')),'Nog geen meetmomenten. Een streepje betekent dat een getal ontbreekt.');
 }
 function bind(id,status,fn){
  el(id).onclick=async()=>{el(id).disabled=true;
   try{await fn()}catch(e){el(status).textContent=e.message}finally{el(id).disabled=false}
  };
 }
 bind('pick5','status5',()=>{el('names5').value=JSON.parse(localStorage.getItem('cv.twitch.channels')||'[]').join(', ')});
 bind('start5','status5',async()=>{await post('/api/live-five',{names:list(),untilShutdown:el('hours5').value==='session',minutes:60*+el('hours5').value||null});await live()});
 bind('stop5','status5',async()=>{await post('/api/live-five',{stop:true});await live()});
 bind('trendReload','trendStatus',async()=>{
  el('trendStatus').textContent='Openbare bronnen controleren…';
  const feed=await api('/api/viral?refresh=auto');render(await api('/api/five'));
  el('trendStatus').textContent=feed.successful?'Trends bijgewerkt.':'Geen nieuwe gegevens, vorige meting behouden.';
 });
 for(const [button,note] of [['saveGap5','trendStatus'],['saveTrack5','metricNote5']])bind(button,note,async()=>{
  const data=await post('/api/five',{terms:el('gap5').value.split('\n').map(s=>s.trim()).filter(Boolean),handle:el('handle5').value.trim().replace(/^@/,''),track:el('track5').checked,keepTerms:button==='saveTrack5'});
  render(data);el(note).textContent='Opgeslagen.';
 });
 const refresh=()=>api('/api/five').then(render).catch(error);
 refresh();live().catch(error);
 setInterval(()=>{if(!document.hidden){live().catch(error)}},8000);
 setInterval(()=>{if(!document.hidden)refresh()},60000);
})();
