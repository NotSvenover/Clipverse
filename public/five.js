(()=>{
 const el=id=>document.getElementById(id);
 let config;
 let reviewOffset=0,reviewRequest=0,reviewRead,reviewStale=false;
 const privateReview=item=>!!(item.sensitive||item.privacyReview);
 const hasQuote=item=>['manual','automatic'].includes(item.quoteStatus)&&typeof item.quote==='string'&&!!item.quote.trim();
 function reviewLabel(item){
  if(item.missing)return 'De bronvideo ontbreekt.';
  if(privateReview(item))return 'Controleer de opname op privégegevens.';
  if(hasQuote(item))return (item.quoteStatus==='manual'?'Bewerkte tekst':'Automatisch herkend')+' · “'+item.quote+'”';
  const hint=['Mogelijk gelach','Beeldwissel'].includes(item.reason)?item.reason+' · ':'';
  return hint+'Controleer de woorden in de opname.';
 }

 // A poster is optional. Only the server can opt a local, reviewed moment in.
 // An aborted request still owns the slot until its promise has settled.
 let posterTask;
 const visibleCovers=new Set();
 const canShowPoster=item=>item.posterAvailable===true&&!item.missing&&!privateReview(item)&&hasQuote(item);
 function posterIdle(){
  if(!state||document.hidden||reviewStale||el('live').hidden||el('reviewShelf').hidden||
     el('queueNotice')?.hidden===false||el('liveGaming5')?.getAttribute('aria-pressed')==='true')return false;
  if((state.network?.gamingMode??state.settings?.gamingMode)!==false||state.settings?.gamingMode||state.radar?.active||
     !Array.isArray(state.jobs)||!Array.isArray(state.monitors))return false;
  return !state.jobs.some(job=>['queued','running'].includes(job.status))&&!state.monitors.some(m=>m.processing)&&
   !el('reviewCards').querySelector('[aria-busy=true]')&&[...el('reviewCards').querySelectorAll('video')].every(video=>video.paused);
 }
 function visibleCover(cover){
  return visibleCovers.has(cover)&&cover.isConnected&&!cover.hidden&&cover.allowed;
 }
 async function loadPoster(task){
  const {cover,abort}=task;
  try{
   const url='/api/live-review/'+encodeURIComponent(cover.closest('article').id)+'/poster';
   const response=await fetch(url,{signal:AbortSignal.any([abort.signal,AbortSignal.timeout(7000)]),
    mode:'same-origin',redirect:'error',cache:'no-store',priority:'low'});
   if(response.status!==200||response.headers.get('content-type')?.split(';')[0]!=='image/jpeg')return;
   const picture=await response.blob();
   if(!picture.size||picture.size>256*1024||abort.signal.aborted||!visibleCover(cover)||!posterIdle())return;
   const poster=cover.querySelector('img');
   poster.src=URL.createObjectURL(picture);
   poster.hidden=false;
   cover.classList.add('withPoster');
  }catch{/* The play button works without an image, including while offline. */}
  finally{
   if(!abort.signal.aborted)cover.attempted=true;
   posterTask=null;posters();
  }
 }
 function posters(){
  if(!posterTask&&!visibleCovers.size)return;
  const idle=posterIdle();
  if(posterTask){
   if(!idle||!visibleCover(posterTask.cover))posterTask.abort.abort();
   return;
  }
  if(!idle)return;
  for(const cover of visibleCovers){
   if(!visibleCover(cover)||cover.attempted)continue;
   posterTask={cover,abort:new AbortController()};
   void loadPoster(posterTask);return;
  }
 }
 const observer=typeof IntersectionObserver==='function'?new IntersectionObserver(entries=>{
  for(const {target,isIntersecting,intersectionRatio} of entries){
   if(isIntersecting&&intersectionRatio>=.1&&target.isConnected)visibleCovers.add(target);
   else visibleCovers.delete(target);
  }
  posters();
 },{threshold:.1}):null;
 function clearPoster(cover){
  const poster=cover.querySelector('img');
  if(poster.hasAttribute('src')){URL.revokeObjectURL(poster.src);poster.removeAttribute('src');}
  poster.hidden=true;
  cover.classList.remove('withPoster');
 }
 window.addEventListener('cv-state',posters);
 document.addEventListener('visibilitychange',posters);
 window.addEventListener('hashchange',posters);
 const mode=el('liveGaming5');
 if(mode)new MutationObserver(posters).observe(mode,{attributes:true,attributeFilter:['aria-pressed']});

 function reviewPlayer(video,list){
  const stage=video.parentElement,cover=stage.querySelector('.reviewPlay'),note=stage.querySelector('[role=status]');
  const cue=cover.querySelector('span'),poster=cover.querySelector('img');
  let cuts=[],frame;
  poster.onerror=()=>clearPoster(cover);
  function message(text){
   note.textContent=text;note.hidden=!text;
  }
  function failed(){
   cover.hidden=false;cue.textContent='Opnieuw afspelen';
   video.tabIndex=-1;
   message('Video niet beschikbaar.');
  }
  cover.onclick=()=>{
   if(video.error)video.load();
   video.play().catch(e=>{if(e.name!=='AbortError')failed()});
  };
  const handle=()=>{
   if(video.seeking||video.paused)return;
   const t=video.currentTime;
   const segment=cuts.find(c=>t<c.end);
   if(!segment){video.pause();return}
   if(t<segment.start-.01)video.currentTime=segment.start;
  };
  const cancel=()=>{
   if(frame!=null)video.cancelVideoFrameCallback?.(frame);
   frame=null;
  };
  function monitor(){
   frame=null;
   handle();
   if(!video.paused&&video.requestVideoFrameCallback)frame=video.requestVideoFrameCallback(monitor);
  }
  video.onplay=()=>{
   for(const other of list.querySelectorAll('video'))if(other!==video)other.pause();
   if(video.currentTime<cuts[0].start||video.currentTime>=cuts.at(-1).end-.05)video.currentTime=cuts[0].start;
   message('Video laden…');posters();
   cancel();monitor();
  };
  video.onplaying=()=>{
   if(video.paused)return;
   const focused=document.activeElement===cover;
   cover.hidden=true;video.removeAttribute('tabindex');message('');
   if(focused)video.focus({preventScroll:true});
  };
  video.onwaiting=()=>{if(!video.paused)message('Video laden…')};
  video.onerror=failed;
  video.ontimeupdate=handle;
  video.onpause=()=>{cancel();if(!video.error)message('');posters()};
  return {
   reset(item,parts,name){
    video.pause();cancel();message('');
    cuts=parts||[item];
    if(item.missing){
     video.removeAttribute('src');video.load();
     return;
    }
    cue.textContent='Afspelen';
    cover.hidden=false;video.tabIndex=-1;
    cover.setAttribute('aria-label','Afspelen · '+name);
    video.setAttribute('aria-label',name);
    video.src='/api/sources/'+encodeURIComponent(item.sourceId)+'/video#t='+cuts[0].start+','+cuts.at(-1).end;
   },
   allowPoster(available){
    if(cover.allowed===available)return;
    cover.allowed=available;
    if(available){cover.attempted=false;observer?.observe(cover);}
    else{
     observer?.unobserve(cover);visibleCovers.delete(cover);clearPoster(cover);
     if(posterTask?.cover===cover)posterTask.abort.abort();
    }
   },
   dispose(){
    this.allowPoster(false);cancel();
    video.onerror=video.onpause=video.onplaying=video.onwaiting=null;
    video.pause();video.removeAttribute('src');video.load();
   }
  };
 }
 function reviewActions(card,item,label,video,keep,skip,list){
  const control=card.querySelector('.reviewContext'),status=card.querySelector('.reviewStatus');
  const version=card.querySelector('.reviewVersion'),reason=card.querySelector('.reviewReason');
  const player=reviewPlayer(video,list);
  const route='/api/live-review/'+encodeURIComponent(item.id)+'/';
  let request=null,suggestion=null,alternate=false,committing=false,privateWarning=privateReview(item);
  function say(message){
   status.textContent=message;
   status.hidden=!message;
  }
  function show(use){
   alternate=use;
   player.allowPoster(!use&&!privateWarning&&canShowPoster(item));
   const length=use?suggestion.duration:item.end-item.start;
   label.textContent=item.channel+' · '+Math.round(length)+' s';
   version.textContent=use?'Met afloop':'Origineel';
   card.classList.toggle('hasEnding',use);
   keep.textContent=use?'Bewaar met afloop':'Bewaar en bewerk';
   control.textContent=suggestion?(use?'Bekijk origineel':'Bekijk met afloop'):'Zoek de afloop';
   control.title=suggestion?control.textContent:'Luister lokaal nog eens naar de hele opname';
   player.reset(item,use?suggestion.segments:null,label.textContent+' · '+version.textContent);
   if(suggestion)say(use?(suggestion.segments.length>1?suggestion.segments.length+' stukken uit de opname.':'Luister of de reactie aansluit.'):'');
  }
  function stop(){
   request?.abort();request=null;
   if(!committing)card.removeAttribute('aria-busy');
   control.textContent='Zoek de afloop';
   control.title='Luister lokaal nog eens naar de hele opname';
   posters();
  }
  card.discardReview=()=>{player.dispose();stop()};
  card.hidePoster=()=>player.allowPoster(false);
  card.updateReview=next=>{
   // A previous response may have been in flight when inspect flagged a risk.
   const newWarning=!privateWarning&&privateReview(next);
   privateWarning ||= newWarning;
   const changed=['sourceId','start','end','peak'].some(key=>item[key]!==next[key])||
    !!item.missing!==!!next.missing||
    !!suggestion?.reviewVersion&&suggestion.reviewVersion!==next.reviewVersion;
   item=next;
   if(changed||newWarning){
    // The same review ID can refer to a revised cut. Revoke its still and
    // ticket before stopping the old preview and binding the new source.
    player.allowPoster(false);
    if(request)stop();
    suggestion=null;
    control.hidden=privateWarning||!!next.missing;
    show(false);
    say(changed&&!control.hidden?'Fragment bijgewerkt. Je bekijkt het origineel.':'');
   }else player.allowPoster(!alternate&&!privateWarning&&canShowPoster(next));
   if(privateWarning||next.missing)control.hidden=true;
   video.parentElement.hidden=keep.hidden=!!next.missing;
   card.dataset.missing=String(next.missing);
   const text=reviewLabel(privateWarning?{...next,sensitive:true}:next);
   if(reason.textContent!==text)reason.textContent=text;
  };
  show(false);
  card.updateReview(item);
  control.onclick=async()=>{
   if(committing||control.hidden)return;
   if(request){
    stop();say('Zoeken gestopt. Je bekijkt het origineel.');
    return;
   }
   if(suggestion){show(!alternate);return}
   const lookup=request=new AbortController();
   card.setAttribute('aria-busy','true');posters();
   control.textContent='Stop controle';control.title='Stop het zoeken naar de afloop';
   say('Afloop zoeken… Je bekijkt het origineel.');
   try{
    const reply=await post(route+'inspect',{},lookup.signal);
    if(request!==lookup||!card.isConnected)return;
    if(reply.status==='suggested'&&reply.ticket&&Number.isFinite(reply.duration)&&reply.duration>0&&
       Array.isArray(reply.segments)&&reply.segments.length&&reply.segments.every(part=>
        Number.isFinite(part?.start)&&part.start>=0&&Number.isFinite(part.end)&&part.end>part.start)){
     suggestion=reply;show(true);
     // A page read that predates the answer cannot invalidate its new version.
     if(reviewRead)reviews(true).catch(error);
    }else if(reply.status==='privacy'){
     card.updateReview({...item,sensitive:true});
     reviews(true).catch(error);
    }else if(reply.status==='unchanged'){
     control.hidden=true;
     say('Geen duidelijker einde gevonden. Je kunt zelf verlengen in de editor.');
    }else throw Error('Onvolledig voorstel');
   }catch{
    if(request!==lookup)return;
    control.textContent='Probeer opnieuw';
    say('Zoeken mislukt. Je bekijkt het origineel.');
   }finally{
    if(request===lookup){request=null;card.removeAttribute('aria-busy');control.title=control.textContent;posters();}
   }
  };
  async function choose(action){
   if(committing)return;
   committing=true;card.setAttribute('aria-busy','true');posters();
   if(request)stop();
   keep.disabled=skip.disabled=control.disabled=true;video.pause();
   say(action==='keep'?'Concept bewaren…':'Moment overslaan…');
   const body=alternate&&action==='keep'?{ticket:suggestion.ticket}:{};
   try{
    const result=await post(route+action,body);
    card.discardReview();card.remove();reviews(true).catch(error);
    if(result.warning)error(new Error(result.warning));
    if(action==='keep'){
     await freshState();studioOpen(result.draftId);
    }
   }catch(e){
    if(e.request?.status===409&&alternate){
     suggestion=null;show(false);say('Voorstel verlopen. Je bekijkt het origineel. Zoek de afloop opnieuw.');
    }else say(action==='keep'?'Bewaren mislukt. Controleer Mijn clips.':'Overslaan mislukt. Probeer opnieuw.');
    committing=keep.disabled=skip.disabled=control.disabled=false;
    card.removeAttribute('aria-busy');posters();error(e);
   }
  }
  keep.onclick=()=>choose('keep');skip.onclick=()=>choose('dismiss');
 }
 function reviewCard(item,list){
  const card=document.createElement('article');
  card.id=item.id;card.dataset.missing=String(item.missing);
  card.innerHTML='<div class="reviewHeader"><strong></strong><span class="reviewVersion"></span></div>'+
   '<div class="reviewStage"><video controls playsinline preload="none"></video>'+
    '<button type="button" class="reviewPlay"><img alt="" hidden><span>Afspelen</span></button>'+
    '<span class="reviewMedia" role="status" hidden></span></div>'+
   '<p class="reviewReason"></p><button type="button" class="reviewContext">Zoek de afloop</button>'+
   '<p class="reviewStatus" role="status" hidden></p>'+
   '<div class="reviewKeep"><button type="button" class="primary">Bewaar en bewerk</button>'+
   '<button type="button" class="reviewSkip">Overslaan</button></div>';
  reviewActions(card,item,card.querySelector('strong'),card.querySelector('video'),
   card.querySelector('.primary'),card.querySelector('.reviewSkip'),list);
  return card;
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
   reviewStale=true;posters();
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
    if(posterTask)posterTask.abort.abort();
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
   (total===1?' moment':' momenten · Beste eerst')+' · '+Math.ceil(bytes/1024**2)+' MiB'+(warning?' · '+warning:'');
  shelf.hidden=!total&&!recovered;
  // Only a changed cut or a new privacy warning interrupts explicit playback.
  for(const item of items)el(item.id)?.updateReview?.(item);
  for(const node of list.children)if(!items.some(r=>r.id===node.id))node.hidePoster?.();
  // Do not move the active player in the DOM during polling.
  if(list.querySelector(':disabled')||[...list.querySelectorAll('video')].some(v=>!v.paused))return;
  for(const node of [...list.children])if(!items.some(r=>r.id===node.id)){
   node.discardReview?.();node.remove();
  }
  for(const [index,item] of items.entries()){
   let card=el(item.id);
   if(card){
    if(card!==list.children[index])list.insertBefore(card,list.children[index]);
    continue;
   }
   card=reviewCard(item,list);
   list.insertBefore(card,list.children[index]||null);
  }
  posters();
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
