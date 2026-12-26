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
 let reviewOffset=0,reviewRequest=0;
 async function reviews(){
  const shelf=el('reviewShelf'),list=el('reviewCards');
  if(!shelf||el('live').hidden)return;
  const request=++reviewRequest;
  const page=await api('/api/live-review?limit=12&offset='+reviewOffset);
  if(request!==reviewRequest||el('live').hidden)return;
  let nav=el('reviewPages');
  if(!nav){
   nav=document.createElement('div');nav.id='reviewPages';
   const summary=document.createElement('p'),prev=document.createElement('button'),next=document.createElement('button');
   summary.setAttribute('role','status');
   prev.textContent='Vorige';next.textContent='Volgende';prev.type=next.type='button';
   function turn(step){
    for(const video of list.querySelectorAll('video'))video.pause();
    reviewOffset+=step;reviews().catch(error);
   }
   prev.onclick=()=>turn(-12);next.onclick=()=>turn(12);
   nav.append(summary,prev,next);list.before(nav);
  }
  const {items,total,offset,bytes,warning}=page;
  const [summary,prev,next]=nav.children;
  reviewOffset=offset;
  prev.hidden=next.hidden=total<=12;
  prev.disabled=offset===0;next.disabled=offset+items.length>=total;
  summary.textContent=(total>12?(offset+1)+'–'+(offset+items.length)+' van ':'')+total+
   (total===1?' moment':' momenten')+' · Beste eerst · '+Math.ceil(bytes/1024**2)+' MiB aan bronvideo'+(warning?' · '+warning:'');
  shelf.hidden=!total;
  // Do not move the active player in the DOM during polling.
  if(list.querySelector(':disabled')||[...list.querySelectorAll('video')].some(v=>!v.paused))return;
  for(const node of [...list.children])if(!items.some(r=>r.id===node.id&&String(r.missing)===node.dataset.missing))node.remove();
  for(const [index,item] of items.entries()){
   let card=el(item.id);
   if(card){
    if(card!==list.children[index])list.insertBefore(card,list.children[index]);
    continue;
   }
   card=document.createElement('article');
   const label=document.createElement('strong'),video=document.createElement('video');
   const reason=document.createElement('p'),keep=document.createElement('button'),skip=document.createElement('button');
   card.id=item.id;card.dataset.missing=String(item.missing);
   label.textContent=item.channel+' · '+Math.round(item.end-item.start)+' s';
   reason.textContent=item.reason+' · '+item.quote;
   video.controls=true;video.preload='none';video.playsInline=true;
   video.setAttribute('aria-label',label.textContent);
   if(!item.missing)video.src='/api/sources/'+item.sourceId+'/video#t='+item.start+','+item.end;
   else{video.hidden=keep.hidden=true;reason.textContent='De bronvideo ontbreekt. '+reason.textContent}
   video.onplay=()=>{
    for(const other of list.querySelectorAll('video'))if(other!==video)other.pause();
    if(video.currentTime<item.start||video.currentTime>=item.end-.1)video.currentTime=item.start;
   };
   video.ontimeupdate=()=>{if(video.currentTime>=item.end)video.pause()};
   keep.textContent='Bewaar en bewerk';keep.className='primary';skip.textContent='Overslaan';
   async function choose(action){
    keep.disabled=skip.disabled=true;video.pause();
    try{
     const result=await post('/api/live-review/'+item.id+'/'+action,{});
     card.remove();reviews().catch(error);
     if(result.warning)error(new Error(result.warning));
     if(action==='keep'){
      await freshState();studioOpen(result.draftId);
     }
    }catch(e){keep.disabled=skip.disabled=false;error(e)}
   }
   keep.onclick=()=>choose('keep');skip.onclick=()=>choose('dismiss');
   card.append(label,video,reason,keep,skip);list.insertBefore(card,list.children[index]||null);
  }
 }
 window.addEventListener('hashchange',()=>setTimeout(()=>reviews().catch(error),50));
 async function live(){
  reviews().catch(error);
  const s=await window.liveChannels.refresh({background:true}),on=s?.until>Date.now();
  const clips=(state?.clips||[]).filter(c=>c.fastLive&&exported(c)&&Date.now()-Date.parse(c.created)<24*3600000);
  const show=items=>{
   if(window.clipLibrary?.open)window.clipLibrary.open({clipIds:items.map(c=>c.id)});
   else location.hash='library';
  };
  const badge=el('fresh5');
  const unseen=clips.filter(c=>Date.parse(c.created)>Number(sessionStorage.getItem('seen5')||0));
  badge.hidden=!unseen.length;
  badge.textContent=unseen.length+' nieuwe liveclip'+(unseen.length===1?'':'s')+' bekijken →';
  badge.onclick=()=>{show(unseen);sessionStorage.setItem('seen5',String(Math.max(...unseen.map(c=>Date.parse(c.created)))));badge.hidden=true};
  for(const id of ['fastClips','ready5']){
   const box=el(id),key=JSON.stringify(clips.map(c=>[c.id,c.revision]))+on;
   if(!box)continue;
   if(box.dataset.key===key)continue;
   box.dataset.key=key;
   box.textContent=clips.length?'':on?'De groep is actief. Nieuwe concepten verschijnen hier.':'Nog geen snelle liveclips van de afgelopen 24 uur.';
   if(clips.length){
    const button=document.createElement('button');button.type='button';
    button.textContent='Bekijk '+clips.length+' liveclip'+(clips.length===1?'':'s')+' van de afgelopen 24 uur →';
    button.onclick=()=>show(clips);box.append(button);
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
