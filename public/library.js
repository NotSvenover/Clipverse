(()=>{
 const key='clipverse.library.v1',navKey='clipverse.navigation.collapsed';
 let records={},editing=[],busy=false;
 function load(){
  try{records=JSON.parse(localStorage.getItem(key)||'{}')||{};}
  catch{error(Error('De lokale clipindeling kan niet worden gelezen.'));}
 }
 load();
 function collapse(value){
  document.body.classList.toggle('compactNav',value);
  $('#primaryNav').hidden=value;
  const btn=$('#navToggle');
  btn.setAttribute('aria-expanded',String(!value));
  btn.title=value?'Navigatie uitklappen':'Navigatie inklappen';
  btn.setAttribute('aria-label',btn.title);
 }
 try{collapse(localStorage.getItem(navKey)==='1');}catch{}
 $('#navToggle').onclick=()=>{
  const value=!$('#primaryNav').hidden;
  collapse(value);
  try{localStorage.setItem(navKey,value?'1':'0');}catch{}
 };
 const split=value=>[...new Set(value.split(',').map(s=>s.trim().toLocaleLowerCase()).filter(Boolean))];
 const values=(id,field)=>Array.isArray(records[id]?.[field])?records[id][field]:[];
 const visible=()=>state?filtered(state.clips,'#clipFilters',true):[];
 const chosen=()=>visible().filter(c=>selected.has(c.id));
 function redraw(){if(state){renderCollections();refreshBrowser();}}
 window.addEventListener('storage',e=>{if(e.key===key){load();redraw();}});
 const normalize=value=>value.normalize('NFD').replace(/\p{M}/gu,'').toLocaleLowerCase('nl');
 $('#clipSearch').placeholder='Titel, bron, maker, platform, tag of collectie';
 const round=$('#roundFilter');
 let roundJobs=new Map();
 round.onchange=redraw;
 $('#latestRound').onclick=()=>{
  $('#clearFilters').click();
  round.selectedIndex=1;
  redraw();
  location.hash='library';
 };
 $('#reviewRound').onclick=()=>$('#planSelection').click();
 function matches(c){
  if(round.value&&roundJobs.get(c.analysisJobId)!==round.value)return false;
  const search=normalize($('#clipSearch').value.trim()),tag=$('#clipTag').value,collection=$('#clipCollection').value;
  const tags=values(c.id,'tags'),collections=values(c.id,'collections');
  if((tag&&!tags.includes(tag))||(collection&&!collections.includes(collection)))return false;
  if(!search)return true;
  const src=source(c.sourceId);
  const text=normalize([c.title,c.hook,...(c.categories||[]),src?.name,src?.creator,src?.owner,src?.platform,...tags.map(t=>'#'+t),...collections].join(' '));
  return search.split(/\s+/).every(word=>text.includes(word));
 }
 function labels(id){
  const chips=[...values(id,'collections'),...values(id,'tags').map(t=>'#'+t)];
  return '<div class="clipLabels">'+chips.map(t=>'<span>'+esc(t)+'</span>').join('')+'<button data-label-id="'+esc(id)+'">+ Indelen</button></div>';
 }
 const undo=document.createElement('button');
 undo.type='button';undo.hidden=true;
 $('#showTrash').after(undo);
 let previous=new Set(),recent=[];
 function syncTrash(clips,trash){
  const moved=trash.filter(c=>previous.has(c.id)).map(c=>c.id);
  previous=new Set(clips.map(c=>c.id));
  recent=moved.length?moved:recent.filter(id=>trash.some(c=>c.id===id));
  undo.hidden=!recent.length;
  undo.textContent='Verplaatsing naar prullenbak ongedaan maken ('+recent.length+')';
 }
 undo.onclick=async()=>{
  if(!recent.length||undo.disabled)return;
  undo.disabled=true;
  try{
   const ids=recent;
   await post('/api/clips/restore',{ids});
   if(recent===ids){recent=[];undo.hidden=true;}
   await refresh();
  }catch(problem){error(problem);}
  finally{undo.disabled=false;}
 };
 function sync(){
  const clips=state.clips;
  syncTrash(clips,state.trash||[]);
  const rounds=new Map(),oldRound=round.value;
  roundJobs=new Map();
  for(const job of state.jobs||[]){
   if(!job.roundId)continue;
   roundJobs.set(job.id,job.roundId);
   if(!rounds.has(job.roundId))rounds.set(job.roundId,job.created);
  }
  update('#roundFilter','<option value="">Alle clips</option>'+[...rounds].map(([id,date])=>'<option value="'+esc(id)+'">'+esc(when(date))+'</option>').join(''));
  if(rounds.has(oldRound))round.value=oldRound;
  $('#latestRound').hidden=!rounds.size;
  for(const [field,selector,title] of [['collections','#clipCollection','Alle collecties'],['tags','#clipTag','Alle tags']]){
   const names=[...new Set(clips.flatMap(c=>values(c.id,field)))].sort((a,b)=>a.localeCompare(b,'nl'));
   const select=$(selector),old=select.value;
   update(selector,'<option value="">'+title+'</option>'+names.map(n=>'<option>'+esc(n)+'</option>').join(''));
   if(names.includes(old))select.value=old;
  }
  $('#showTrash').textContent='Prullenbak ('+(state.trash?.length||0)+')';
  $('#onlyStars').setAttribute('aria-pressed',String($('#clipFilters [name=status]').value==='favorite'));
  const ready=clips.filter(exported),scores=clips.map(c=>c.score).filter(Number.isFinite);
  const metrics=[['Clips',clips.length],['Favorieten',clips.filter(c=>c.favorite).length],['Actuele MP4’s',ready.length],['Totale clipduur',time(clips.reduce((s,c)=>s+(durationOf(c)||0),0))]];
  const platforms=Map.groupBy(clips,c=>source(c.sourceId)?.platform||'Lokaal');
  update('#libraryStats','<div class="stats">'+metrics.map(([k,v])=>'<div class="stat"><strong>'+v+'</strong><span>'+k+'</span></div>').join('')+'</div><section class="panel"><h2>Clips per platform</h2>'+
   ([...platforms].map(([name,group])=>'<label>'+esc(name)+' · '+group.length+'<progress max="'+clips.length+'" value="'+group.length+'"></progress></label>').join('')||'<p>Nog geen clips.</p>')+
   '</section><section class="panel"><h2>Gemiddelde selectiescore</h2><strong>'+(scores.length?(scores.reduce((a,b)=>a+b,0)/scores.length).toLocaleString('nl',{maximumFractionDigits:1})+' / 100':'—')+'</strong><p>Redactionele schatting op basis van '+scores.length+' clips. Kijkcijfers zijn hierin niet meegenomen.</p></section>');
 }
 function counts(clips){
  const picked=clips.filter(c=>selected.has(c.id));
  const jobs=(state.jobs||[]).filter(j=>round.value&&j.roundId===round.value);
  const pending=jobs.filter(j=>active(j.status)).length;
  const failed=jobs.filter(j=>j.status==='failed').length;
  const ready=state.clips.filter(c=>roundJobs.get(c.analysisJobId)===round.value&&exported(c)).length;
  $('#reviewRound').hidden=!round.value||!picked.length;
  $('#reviewRound').disabled=!picked.every(exported);
  $('#roundCount').textContent=round.value?ready+' klaar · '+picked.length+' gekozen (doel 4–6)'+(pending?' · '+pending+(pending===1?' opname bezig':' opnames bezig'):ready<10?' · Voeg meer bronnen toe via YouTube Radar':'')+(failed?' · '+failed+' mislukt, zie Wachtrij':''):'';
  $('#clipCount').textContent=clips.length+' van '+state.clips.length+' clips · '+picked.length+' geselecteerd in beeld';
  $('#bulkLabels').disabled=!picked.length;
  $('#bulkStars').disabled=busy||!picked.length;
  $('#bulkStars').textContent=picked.length&&picked.every(c=>c.favorite)?'Uit favorieten halen':'Selectie favoriet maken';
  const n=(picked.length?picked:clips).filter(exported).length;
  $('#downloadAll').textContent=(picked.length?'Download selectie':'Download zichtbare MP4’s')+' ('+n+')';
  $('#downloadAll').disabled=!n;
  document.querySelectorAll('[data-select]').forEach(box=>box.checked=selected.has(box.dataset.select));
 }
 window.clipLibrary={matches,labels,sync,counts,downloadIds(){
  const picked=chosen();
  return (picked.length?picked:visible()).filter(exported).map(c=>c.id);
 }};
 $('#clipSearch').oninput=redraw;
 $('#resetSearch').onclick=()=>{$('#clipSearch').value='';redraw()};
 $('#organizeFilters').oninput=redraw;
 $('#onlyStars').onclick=()=>{
  const status=$('#clipFilters [name=status]');
  status.value=status.value==='favorite'?'':'favorite';redraw();
 };
 $('#clearFilters').onclick=()=>{
  round.value='';
  $('#clipSearch').value='';
  document.querySelectorAll('#organizeFilters input,#clipFilters input').forEach(el=>el.value='');
  document.querySelectorAll('#organizeFilters select,#clipFilters select').forEach(el=>el.selectedIndex=0);
  redraw();
 };
 $('#showTrash').onclick=()=>{const el=$('#recycle');el.open=true;el.scrollIntoView();el.querySelector('summary').focus();};
 function edit(ids){
  if(!ids.length)return;
  editing=ids;
  const single=ids.length===1;
  $('#labelTitle').textContent=single?'Clip indelen':ids.length+' clips indelen';
  $('#labelOperation').hidden=single;
  $('#labelMode').value='add';
  $('#tagNames').value=single?values(ids[0],'tags').join(', '):'';
  $('#collectionNames').value=single?values(ids[0],'collections').join(', '):'';
  $('#labelDialog').showModal();
 }
 $('#planSelection').onclick=()=>window.openPublication(chosen().map(c=>c.id));
 $('#bulkLabels').onclick=()=>edit(chosen().map(c=>c.id));
 document.addEventListener('click',e=>{if(e.target.dataset.labelId)edit([e.target.dataset.labelId]);});
 $('#cancelLabels').onclick=()=>$('#labelDialog').close();
 $('#labelForm').onsubmit=e=>{
  e.preventDefault();
  const next={...records};
  for(const id of editing){
   next[id]={};
   for(const [field,input] of [['tags','#tagNames'],['collections','#collectionNames']]){
    const names=split($(input).value),old=values(id,field);
    next[id][field]=editing.length===1?names:$('#labelMode').value==='add'?[...new Set([...old,...names])]:old.filter(n=>!names.includes(n));
   }
  }
  try{localStorage.setItem(key,JSON.stringify(next));records=next;}
  catch{alert('De indeling kon niet worden opgeslagen. Controleer je browseropslag.');return;}
  $('#labelDialog').close();redraw();
 };
 $('#bulkStars').onclick=async()=>{
  const clips=chosen(),remove=clips.every(c=>c.favorite);
  busy=true;counts(visible());
  try{for(const clip of clips)if(Boolean(clip.favorite)===remove)await post('/api/clips/'+clip.id+'/favorite',{});}
  catch(problem){error(problem);}
  finally{busy=false;await refresh().catch(error);counts(visible());}
 };
 let preview;
 function stop(){
  if(!preview)return;
  const {video,muted,position,timer}=preview;
  preview=null;clearTimeout(timer);
  if(muted!==undefined){video.pause();video.muted=muted;video.currentTime=position;}
 }
 document.addEventListener('pointerover',e=>{
  const video=e.target;
  if(e.pointerType!=='mouse'||!video.matches('.clip video')||!video.paused||window.matchMedia('(prefers-reduced-motion: reduce)').matches)return;
  stop();
  preview={video,timer:setTimeout(()=>{
   if(!video.isConnected||!video.paused)return stop();
   preview.muted=video.muted;preview.position=video.currentTime;
   video.muted=true;
   const activePreview=preview;
   video.play().catch(()=>{if(preview===activePreview)stop();});
  },300)};
 });
 document.addEventListener('pointerout',e=>{if(preview?.video===e.target)stop();});
 document.addEventListener('pointerdown',stop,true);
 document.addEventListener('visibilitychange',()=>{if(document.hidden)stop();});
 document.addEventListener('keydown',e=>{if(e.key==='Escape'||e.target===preview?.video)stop();},true);
 new MutationObserver(()=>{if(preview&&!preview.video.isConnected)stop();})
  .observe(document.body,{childList:true,subtree:true});
 window.addEventListener('hashchange',stop);
 window.addEventListener('blur',stop);
 if(state)redraw();
})();
