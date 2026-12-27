(()=>{
 const el=id=>document.getElementById(id);
 let config;
 let reviewOffset=0,reviewRequest=0,reviewRead,reviewStale=false;
 function reviewLabel(item){
  const prefix=item.missing?'De bronvideo ontbreekt. ':'';
  if(item.sensitive||item.privacyReview)return prefix+'Controleer de opname op privégegevens voordat je dit fragment gebruikt.';
  const label=item.quoteStatus==='manual'?'Bewerkte tekst':item.quoteStatus==='automatic'?'Automatisch herkend':'';
  return prefix+[item.reason,label&&item.quote?label+' “'+item.quote+'”':'Controleer de woorden in de opname'].filter(Boolean).join(' · ');
 }
 function reviews(changed=false){
  if(reviewRead){
   if(!changed&&reviewRead.offset===reviewOffset)return reviewRead.promise;
   // A write or page change needs one fresh snapshot after the pending read.
   ++reviewRequest;
   return reviewRead.promise.then(()=>reviews());
  }
  const promise=readReviews().finally(()=>{reviewRead=null});
  reviewRead={promise,offset:reviewOffset};
  return promise;
 }
 async function readReviews(){
  const shelf=el('reviewShelf'),list=el('reviewCards');
  if(!shelf||el('live').hidden)return;
  const request=++reviewRequest;
  let page;
  try{
   page=await api('/api/live-review?limit=12&offset='+reviewOffset,{cache:'no-store',signal:AbortSignal.timeout(7000)});
   if(!Array.isArray(page?.items)||!Number.isInteger(page.total)||page.total<page.offset+page.items.length||
      !Number.isInteger(page.offset)||page.offset<0||!Number.isFinite(page.bytes)||
      (page.total>0&&!page.items.length)||page.items.some(item=>!item?.id))throw Error('Onvolledige lijst');
  }catch(problem){
   if(request!==reviewRequest||el('live').hidden)return;
   reviewStale=true;
   let note=el('reviewRead5');
   if(!note){
    note=document.createElement('p');note.id='reviewRead5';note.setAttribute('role','status');
    list.before(note);
   }
   shelf.hidden=false;
   note.textContent=([401,403].includes(problem.request?.status)?'Geen toegang tot live-momenten.':'Live-momenten tijdelijk niet bereikbaar.')+
    (list.children.length?' Je ziet de laatst bekende lijst.':'');
   return;
  }
  if(request!==reviewRequest||el('live').hidden)return;
  const recovered=reviewStale;
  reviewStale=false;
  const note=el('reviewRead5');
  if(note){
   if(recovered)note.textContent=page.total?'Live-momenten bijgewerkt.':'Live-momenten bijgewerkt. Geen momenten gevonden.';
   else note.remove();
  }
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
  shelf.hidden=!total&&!recovered;
  // Refresh review warnings even while a player is open. Never reload its source.
  for(const item of items){
   const reason=el(item.id)?.querySelector('p');
   if(reason&&reason.textContent!==reviewLabel(item))reason.textContent=reviewLabel(item);
  }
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
   reason.textContent=reviewLabel(item);
   video.controls=true;video.preload='none';video.playsInline=true;
   video.setAttribute('aria-label',label.textContent);
   if(!item.missing)video.src='/api/sources/'+item.sourceId+'/video#t='+item.start+','+item.end;
   else video.hidden=keep.hidden=true;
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
     card.remove();reviews(true).catch(error);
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
 window.addEventListener('online',()=>{if(reviewStale&&!document.hidden)reviews().catch(error)});
 async function live(){
  reviews().catch(error);
  const s=await window.liveChannels.refresh({background:true}),on=s?.until>Date.now();
  if(!s)return;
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
  rows('metrics5',data.results.map(x=>[x.title||x.video,x.platform,x.hour+' u'+(x.restriction?' · melding in geschiedenis':''),x.error||[x.views+' views',(x.likes??'–')+' likes',(x.comments??'–')+' reacties',(x.saves??'–')+' bewaard',(x.shares??'–')+' × gedeeld (totaal)'].join(' · ')].join(' · ')),'Nog geen meetmomenten. Een streepje betekent dat een getal ontbreekt.');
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
 // A background read must not leave the global action warning stuck on Live.
 // Keep any user-facing save result intact while this report is unavailable.
 const unavailable='Overzicht tijdelijk niet bereikbaar.';
 let reportRead,reportStale=false;
 function refresh(){
  if(reportRead)return reportRead;
  reportRead=api('/api/five',{cache:'no-store',signal:AbortSignal.timeout(7000)}).then(data=>{
   render(data);
   reportStale=false;
   for(const id of ['trendStatus','metricNote5'])if(el(id).textContent===unavailable)el(id).textContent='';
  },()=>{
   reportStale=true;
   for(const id of ['trendStatus','metricNote5'])if(!el(id).textContent)el(id).textContent=unavailable;
  }).catch(error).finally(()=>{reportRead=null});
  return reportRead;
 }
 window.addEventListener('online',()=>{if(reportStale&&!document.hidden)refresh()});
 refresh();live().catch(error);
 setInterval(()=>{if(!document.hidden){live().catch(error)}},8000);
 setInterval(()=>{if(!document.hidden)refresh()},60000);
})();
