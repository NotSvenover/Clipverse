(()=>{
 'use strict';
 const key='clipverse.library.v1';
 let records={},editing=[],busy=false;
 function load(){
  try{records=JSON.parse(localStorage.getItem(key)||'{}')||{};}
  catch{error(Error('De lokale clipindeling kan niet worden gelezen.'));}
 }
 load();
 const split=value=>[...new Set(value.split(',').map(s=>s.trim().toLocaleLowerCase()).filter(Boolean))];
 const values=(id,field)=>Array.isArray(records[id]?.[field])?records[id][field]:[];
 let showTools=false;
 function visible(){
  if(!state)return [];
  const clips=filtered(state.clips,'#clipFilters',true);
  // A freshly finished job has an explicit order. The library sorting controls
  // take precedence as soon as the user expands them.
  if(!scope.resultId||!scope.ids||showTools)return clips;
  const byId=new Map(clips.map(c=>[c.id,c]));
  return [...scope.ids].map(id=>byId.get(id)).filter(Boolean);
 }
 function reviewList(){
  if(!scope.resultId||!scope.ids||!isLibrary())return [];
  return visible().filter(exported);
 }
 function rememberResult(id){
  const pos=visible().findIndex(c=>c.id===id);
  if(!scope.resultId||pos<0)return false;
  anchor=id;
  if(pos>=limit){limit=page*Math.ceil((pos+1)/page);redraw();}
  return true;
 }
 function reviewStatus(items){
  const n=scope.ids.size;
  const origin=state.jobs?.find(j=>j.id===scope.resultId);
  const processing=new Set(),available=new Set(items.map(c=>c.id));
  for(const job of state.jobs||[]){
   if(!active(job.status)||!['export','preview'].includes(job.type))continue;
   for(const id of job.clipIds||[])if(available.has(id))processing.add(id);
  }
  const current=items.filter(c=>!processing.has(c.id));
  const ready=current.filter(exported).length;
  const unavailable=current.filter(c=>c.exportMissing).length;
  const drafts=items.length-processing.size-unavailable-ready;
  const finished=origin?.status==='done'&&ready===n;
  const pending=processing.size||active(origin?.status);
  const heading=finished?(n===1?'Je clip is klaar':'Je '+n+' clips zijn klaar'):pending?'Clips in bewerking':'Je resultaten';
  const src=source(items[0]?.sourceId);
  const label=items.length&&items.every(c=>c.sourceId===src?.id)?window.cvCollection.recording(src):'';
  // Match the visible selection and queue button. Removed clips are not
  // broken exports, even when their IDs remain in a historical task.
  const count=items.length+(items.length===1?' clip':' clips');
  return {heading,description:[finished&&label?'':count,processing.size?processing.size+' bezig':'',
   unavailable?unavailable+' niet beschikbaar':'',drafts?drafts+(drafts===1?' concept':' concepten'):'',label].filter(Boolean).join(' · ')};
 }
 function updateResults(){
  const root=$('#library'),tools=$('#showResultTools'),title=$('#library h1');
  const reviewing=!!(scope.resultId&&scope.ids?.size&&view==='clips');
  const compact=reviewing&&!showTools;
  root.classList.toggle('resultCompact',compact);
  tools.hidden=!reviewing;
  tools.setAttribute('aria-expanded',String(reviewing&&showTools));
  const setText=(node,text)=>{if(node.textContent!==text)node.textContent=text;};
  setText(tools,compact?'Zoeken en kiezen':'Terug naar resultaten');
  setText($('#releaseScope'),compact?'Alle clips':'Alle clips tonen');
  const items=scope.ids&&state.clips.filter(c=>scope.ids.has(c.id));
  let heading='Mijn clips',description='';
  if(compact){
   ({heading,description}=reviewStatus(items));
  }else if(scope.sourceId){
   const src=source(scope.sourceId);
   description='Bron · '+(src?.title||src?.name||'Onbekend');
  }else if(items){
   description='Gekozen groep · '+items.length+(items.length===1?' clip':' clips');
  }else if(scope.jobId)description='Resultaten van deze taak';
  setText($('#collectionScope'),description);
  setText(title,heading);
 }
 $('#showResultTools').onclick=()=>{
  if(showTools){
   const current=scope;
   reset();
   scope=current;
   redraw();
   ($('#clips [data-library-play]')||$('#library h1')).focus();
  }else{
   showTools=true;
   redraw();
   $('#clipSearch').focus();
  }
 };

 const chosen=()=>visible().filter(c=>selected.has(c.id));
 function redraw(){if(state)renderCollections();}
 window.addEventListener('storage',e=>{if(e.key===key){load();redraw();}});
 const normalize=value=>value.normalize('NFD').replace(/\p{M}/gu,'').toLocaleLowerCase('nl');
 const round=$('#roundFilter'),picker=$('#projectClipPicker');
 const page=16;
 let view='clips',limit=page,scope={},roundJobs=new Map(),roundClips=new Map(),latest;
 const aliases=['#mine','#projects'];
 const isLibrary=()=>location.hash==='#library'||aliases.includes(location.hash);
 const sessionKey='clipverse.library.return.v1';
 const fields=()=>document.querySelectorAll('#clipSearch,#collectionFilters input,#collectionFilters select,#mineSearch,#mineSort,#mineAvailability,#projectFilters input,#projectFilters select');
 const fieldKey=el=>el.id||(el.closest('#projectFilters')?'project:':'clip:')+el.name;
 let anchor,restoreFocus,savedView;
 // Only restore the view for a reload of this tab. The main navigation and
 // incoming tasks explicitly open a new collection and must win over it.
 try{
  const saved=sessionStorage.getItem(sessionKey);
  sessionStorage.removeItem(sessionKey);
  if(saved&&['#library','#edit'].includes(location.hash))savedView=JSON.parse(saved);
 }catch{}
 window.addEventListener('pagehide',()=>{
  if(!state||!(isLibrary()||location.hash==='#edit'&&(anchor||savedView?.anchor)))return;
  const {sourceId,jobId,ids,resultId}=scope;
  const snapshot=savedView??{view,limit,anchor,sourceId,jobId,resultId,showTools,ids:ids?[...ids]:null,roundId:round.value,
   selected:[...selected],expanded:!$('#collectionFilters').hidden,
   fields:Object.fromEntries([...fields()].map(el=>[fieldKey(el),el.value]))};
  try{sessionStorage.setItem(sessionKey,JSON.stringify(snapshot))}catch{}
 });
 document.addEventListener('click',event=>{
  if(isLibrary()){
   const card=event.target.closest('#clips [data-clip]');
   if(card)anchor=card.dataset.clip;
  }
 },true);
 function restoreView(){
  const saved=savedView;
  savedView=null;
  if(!saved||!['clips','drafts','exports','favorites','sources','trash'].includes(saved.view))return sync();
  const {sourceId,jobId,roundId,ids}=saved;
  scope={sourceId,jobId,roundId,resultId:saved.resultId,ids:Array.isArray(ids)?new Set(ids):null};
  view=saved.view;
  showTools=!!saved.showTools;
  if(Number.isSafeInteger(saved.limit)&&saved.limit>=page)limit=saved.limit;
  anchor=saved.anchor;restoreFocus=anchor;
  const checked=new Set(Array.isArray(saved.selected)?saved.selected:[]);
  for(const clip of state.clips)if(checked.has(clip.id))selected.add(clip.id);
  // Dynamic options for sources, rounds and labels are populated by sync().
  sync();
  for(const el of fields()){
   const value=saved.fields?.[fieldKey(el)];
   if(typeof value==='string'&&(!el.options||[...el.options].some(o=>o.value===value)))el.value=value;
  }
  $('#collectionFilters').hidden=!saved.expanded;
  $('#moreFilters').setAttribute('aria-expanded',String(!!saved.expanded));
 }
 // This is a second way to find the same clip, never an ownership change.
 const fromSource=(c,id)=>id===c.sourceId||id===c.sourceMatch?.referenceId;
 function belongs(c){
  if(scope.ids&&!scope.ids.has(c.id))return false;
  if(scope.jobId&&scope.jobId!==c.analysisJobId&&!scope.jobIds?.has(c.id))return false;
  if(scope.sourceId&&!fromSource(c,scope.sourceId))return false;
  return !round.value||c.roundId===round.value||roundJobs.get(c.analysisJobId)===round.value||roundClips.get(round.value)?.has(c.id);
 }
 function predicate(sources){
  const search=normalize($('#clipSearch').value.trim()),tag=$('#clipTag').value,collection=$('#clipCollection').value;
  const words=search.split(/\s+/),sourceId=picker.value;
  return c=>{
   if(!belongs(c))return false;
   if(view==='drafts'&&exported(c)||view==='exports'&&!exported(c)||view==='favorites'&&!c.favorite)return false;
   if(view==='sources'||view==='trash'||sourceId&&!fromSource(c,sourceId))return false;
   const tags=values(c.id,'tags'),collections=values(c.id,'collections');
   if((tag&&!tags.includes(tag))||(collection&&!collections.includes(collection)))return false;
   if(!search)return true;
   const src=sources?sources.get(c.sourceId):source(c.sourceId);
   const id=c.sourceMatch?.referenceId,ref=id&&(sources?sources.get(id):source(id));
   const origin=ref&&!ref.mineHidden&&!ref.trashedAt?[ref.title,ref.name,ref.creator,ref.platform]:[];
   const text=normalize([c.title,c.hook,...(c.categories||[]),src?.title,src?.name,src?.creator,src?.owner,src?.platform,src?.originPlatform,...origin,...tags.map(t=>'#'+t),...collections].join(' '));
   return words.every(word=>text.includes(word));
  };
 }
 const matches=c=>predicate()(c);
 function labels(id){
  const chips=[...values(id,'collections'),...values(id,'tags').map(t=>'#'+t)];
  return '<div class="clipLabels">'+chips.map(t=>'<span>'+esc(t)+'</span>').join('')+'<button data-label-id="'+esc(id)+'">+ Indelen</button></div>';
 }
 const undo=document.createElement('button');
 undo.type='button';undo.hidden=true;
 $('#showTrash').after(undo);
 let previous=new Set(),lastMoved=[];
 function syncTrash(clips,trash){
  const moved=trash.filter(c=>previous.has(c.id)).map(c=>c.id);
  previous=new Set(clips.map(c=>c.id));
  lastMoved=moved.length?moved:lastMoved.filter(id=>trash.some(c=>c.id===id));
  undo.hidden=!lastMoved.length;
  undo.textContent='Verplaatsing naar prullenbak ongedaan maken ('+lastMoved.length+')';
 }
 undo.onclick=async()=>{
  if(!lastMoved.length||undo.disabled)return;
  undo.disabled=true;
  try{
   const ids=lastMoved;
   await post('/api/clips/restore',{ids});
   if(lastMoved===ids){lastMoved=[];undo.hidden=true;}
   await refresh();
  }catch(problem){error(problem);}
  finally{undo.disabled=false;}
 };
 const stamp=new Intl.DateTimeFormat('nl-NL',{dateStyle:'medium',timeStyle:'short'});
 function stampOf(value){
  const at=Date.parse(value);
  return Number.isFinite(at)?stamp.format(at):'';
 }
 function sync(){
  const clips=state.clips;
  syncTrash(clips,state.trash||[]);
  const rounds=new Map(),oldRound=round.value||scope.roundId;
  roundJobs=new Map();roundClips=new Map();
  if(scope.jobId)scope.jobIds=new Set(state.jobs?.find(j=>j.id===scope.jobId)?.clipIds||[]);
  for(const job of state.jobs||[]){
   if(!job.roundId)continue;
   roundJobs.set(job.id,job.roundId);
   if(!rounds.has(job.roundId)){
    rounds.set(job.roundId,job.created);
    roundClips.set(job.roundId,new Set());
   }
   for(const id of job.clipIds||[])roundClips.get(job.roundId).add(id);
  }
  for(const c of clips)if(c.roundId&&!rounds.has(c.roundId))rounds.set(c.roundId,c.created);
  const recentRounds=[...rounds].sort((a,b)=>Date.parse(b[1])-Date.parse(a[1]));
  latest=recentRounds[0]?.[0];
  const pending=oldRound&&!rounds.has(oldRound)?'<option value="'+esc(oldRound)+'">Gekozen ronde</option>':'';
  update('#roundFilter','<option value="">Alle rondes</option>'+pending+recentRounds.map(([id,date],i)=>'<option value="'+esc(id)+'">Ronde '+(recentRounds.length-i)+' · '+esc(stampOf(date))+'</option>').join(''));
  if(oldRound)round.value=oldRound;
  $('#latestRound').hidden=!latest;
  const sourceIds=new Set(clips.map(c=>c.sourceId)),oldSource=picker.value;
  for(const c of clips)if(c.sourceMatch?.referenceId)sourceIds.add(c.sourceMatch.referenceId);
  const sources=(state.sources||[]).filter(s=>sourceIds.has(s.id)&&!s.mineHidden&&!s.trashedAt);
  update('#projectClipPicker','<option value="">Alle bronnen</option>'+sources.map(s=>'<option value="'+esc(s.id)+'">'+esc([s.creator||s.owner,s.title||s.name,stampOf(s.created)].filter(Boolean).join(' · '))+'</option>').join(''));
  if(sourceIds.has(oldSource))picker.value=oldSource;
  for(const [field,selector,title] of [['collections','#clipCollection','Alle collecties'],['tags','#clipTag','Alle tags']]){
   const names=[...new Set(clips.flatMap(c=>values(c.id,field)))].sort((a,b)=>a.localeCompare(b,'nl'));
   const select=$(selector),old=select.value;
   update(selector,'<option value="">'+title+'</option>'+names.map(n=>'<option>'+esc(n)+'</option>').join(''));
   if(names.includes(old))select.value=old;
  }
  const removed=(state.trash?.length||0)+(state.sources||[]).filter(s=>s.mineHidden).length+(state.savedLinks||[]).filter(s=>s.mineHidden).length;
  $('#showTrash').textContent='Prullenbak'+(removed?' ('+removed+')':'');
  if(!$('#insights').hidden)stats(clips);
 }
 function stats(clips){
  const ready=clips.filter(exported),scores=clips.map(c=>c.score).filter(Number.isFinite);
  const metrics=[['Clips',clips.length],['Favorieten',clips.filter(c=>c.favorite).length],['Actuele MP4’s',ready.length],['Totale clipduur',time(clips.reduce((s,c)=>s+(durationOf(c)||0),0))]];
  const platforms=Map.groupBy(clips,c=>source(c.sourceId)?.platform||'Lokaal');
  update('#libraryStats','<div class="stats">'+metrics.map(([k,v])=>'<div class="stat"><strong>'+v+'</strong><span>'+k+'</span></div>').join('')+'</div><section class="panel"><h2>Clips per platform</h2>'+
   ([...platforms].map(([name,group])=>'<label>'+esc(name)+' · '+group.length+'<progress max="'+clips.length+'" value="'+group.length+'"></progress></label>').join('')||'<p>Nog geen clips.</p>')+
   '</section><section class="panel"><h2>Gemiddelde selectiescore</h2><strong>'+(scores.length?(scores.reduce((a,b)=>a+b,0)/scores.length).toLocaleString('nl',{maximumFractionDigits:1})+' / 100':'—')+'</strong><p>Redactionele schatting op basis van '+scores.length+' clips. Kijkcijfers zijn hierin niet meegenomen.</p></section>');
 }
 function counts(clips){
  const picked=clips.filter(c=>selected.has(c.id));
  $('#library').classList.toggle('resultSelection',!!(scope.resultId&&picked.length));
  const jobs=(state.jobs||[]).filter(j=>round.value?j.roundId===round.value:scope.jobId===j.id);
  const pending=jobs.filter(j=>active(j.status)).length;
  const failed=jobs.filter(j=>j.status==='failed'||j.status==='interrupted').length;
  const ready=state.clips.filter(c=>belongs(c)&&exported(c)).length;
  $('#roundCount').textContent=round.value||scope.jobId?ready+' klaar · '+picked.length+' gekozen'+(pending?' · '+pending+(pending===1?' opname bezig':' opnames bezig'):'')+(failed?' · '+failed+' mislukt of onderbroken, zie Wachtrij':''):'';
  $('#clipCount').textContent=clips.length+' van '+state.clips.length+' clips'+(picked.length?' · '+picked.length+' geselecteerd':'');
  const outside=selected.size-picked.length;
  if(outside>0)$('#clipCount').textContent+=' · '+outside+' gekozen buiten deze weergave';
  $('#libraryTools').hidden=!picked.length;
  $('#chooseAll').disabled=!clips.length;
  $('#chooseAll').textContent=picked.length&&picked.length===clips.length?'Deselecteer alles':'Selecteer alles ('+clips.length+')';
  $('#planSelection').disabled=!picked.length||!picked.every(exported);
  $('#bulkLabels').disabled=!picked.length;
  window.cvBlindReview?.sync($('#blindReview'),picked);
  $('#bulkStars').disabled=busy||!picked.length;
  $('#bulkStars').textContent=picked.length&&picked.every(c=>c.favorite)?'Uit favorieten halen':'Selectie favoriet maken';
  const n=(picked.length?picked:clips).filter(exported).length;
  const drafts=picked.length?picked.length-n:0;
  $('#downloadAll').textContent='Download '+(outside>0?'zichtbare ':'')+(picked.length?'selectie':'MP4’s')+' ('+n+')';
  if(drafts)$('#downloadAll').textContent='Exporteer eerst '+drafts+(drafts===1?' concept':' concepten');
  if(n>250)$('#downloadAll').textContent='Kies maximaal 250 MP4’s';
  $('#downloadAll').disabled=!n||n>250||drafts>0;
  document.querySelectorAll('[data-select]').forEach(box=>box.checked=selected.has(box.dataset.select));
 }
 function recent(){
  if(!state||$('#home').hidden)return;
  window.cvCollection.render($('#recentClips'),state.clips.slice(0,4),true,'<p>Hier verschijnen je eerste clips en concepten.</p>');
 }
 function emptyClips(search,filtered){
  if(search||filtered&&!round.value)return '<p>Geen clips gevonden. Wis de filters of zoekopdracht.</p>';
  if(round.value||scope.ids||scope.jobId||scope.sourceId)return '<p>Deze selectie bevat nog geen zichtbare clips.</p>';
  if(view==='favorites')return '<p>Je hebt nog geen favorieten. Gebruik de ster bij een clip.</p>';
  if(view==='drafts')return '<p>Geen concepten gevonden.</p>';
  if(view==='exports')return '<p>Geen actuele MP4’s gevonden.</p>';
  if(view==='clips'&&!state.clips.length&&state.sources?.some(s=>
   s?.id&&!s.mineHidden&&!s.trashedAt&&!s.missing&&!s.temporary&&!s.liveWindow&&!s.radar&&
   Number.isFinite(s.media?.duration)&&s.media.duration>0)){
   return '<div class="cvSourceStart"><div><h2>Nog geen clips</h2><p>Kies een opgeslagen video om zelf een clip te maken.</p></div>'+
    '<button type="button" class="primary" data-open-sources>Bekijk bronvideo’s <span aria-hidden="true">→</span></button></div>';
  }
  return '<p>Hier verschijnen je clips. Kies een video om te beginnen.</p>';
 }
 function render(){
  if(!state)return;
  if(!isLibrary()){
   syncTrash(state.clips,state.trash||[]);
   latest=state.jobs?.find(j=>j.roundId)?.roundId||state.clips.find(c=>c.roundId)?.roundId;
   $('#latestRound').hidden=!latest;
   if(!$('#insights').hidden)stats(state.clips);
   return;
  }
  if(savedView)restoreView();
  else sync();
  for(const button of document.querySelectorAll('[data-library-view]'))button.setAttribute('aria-pressed',String(button.dataset.libraryView===view));
  const sources=view==='sources',trash=view==='trash';
  $('#collectionClips').hidden=sources||trash;
  $('#projects').hidden=!sources;
  $('#recycle').hidden=!trash;
  $('#collectionSelection').hidden=!(scope.sourceId||scope.ids||scope.jobId);
  updateResults();
  if(sources||trash){window.renderMine?.({trash,sourceId:scope.sourceId});return;}
  const search=$('#clipSearch').value.trim();
  $('#resetSearch').hidden=!search;
  const filtered=!!(round.value||[...document.querySelectorAll('#collectionFilters select,#collectionFilters input')].some(element=>element.tagName==='SELECT'?element.selectedIndex>0:element.value));
  $('#clearFilters').hidden=!filtered;
  const clips=visible();
  if(restoreFocus){
   const index=clips.findIndex(c=>c.id===restoreFocus);
   if(index>=limit)limit=page*Math.ceil((index+1)/page);
  }
  window.cvCollection.render($('#clips'),clips.slice(0,limit),false,clips.length?'':emptyClips(search,filtered));
  $('#moreClips').hidden=limit>=clips.length;
  counts(clips);
  if(restoreFocus){
   const id=restoreFocus;restoreFocus=null;
   const card=[...document.querySelectorAll('#clips [data-clip]')].find(el=>el.dataset.clip===id);
   if(card)requestAnimationFrame(()=>{
    if(isLibrary()&&card.isConnected){
     card.querySelector('.cvCardActions button')?.focus({preventScroll:true});
     card.scrollIntoView({block:'nearest'});
    }
   });
  }
 }
 function reset(){
  anchor=restoreFocus=savedView=null;
  scope={};
  showTools=false;
  limit=page;
  round.value='';
  $('#clipSearch').value='';
  document.querySelectorAll('#collectionFilters input').forEach(el=>el.value='');
  document.querySelectorAll('#collectionFilters select').forEach(el=>el.selectedIndex=0);
 }
 function open({view:next='clips',sourceId,roundId,jobId,clipIds,resultId}={}){
  reset();
  view=next;
  scope={sourceId,roundId,jobId,resultId,ids:Array.isArray(clipIds)?new Set(clipIds):null};
  if(resultId){
   $('#collectionFilters').hidden=true;
   $('#moreFilters').setAttribute('aria-expanded','false');
  }
  if(view==='sources')window.clearSourceFilters?.();
  location.hash='library';
  redraw();
  if(resultId){
   const arrival=scope;
   const focusResult=()=>{
    if(isLibrary()&&scope===arrival&&!$('#library').hidden&&!document.querySelector('dialog[open]')){
     const player=$('#clips [data-library-play]');
     (player||$('#library h1')).focus({preventScroll:true});
    }
   };
   if($('#library').hidden)window.addEventListener('hashchange',focusResult,{once:true});
   else focusResult();
  }else $('#library h1').focus?.();
 }
 // Post the small manifest through a native download. The browser streams the
 // attachment to disk. Only an error response becomes a document in this frame.
 let downloadFrame;
 function download(ids){
  if(!ids.length||ids.length>250)throw Error('Kies 1 tot 250 MP4’s.');
  const clips=new Map(state.clips.map(c=>[c.id,c]));
  const items=ids.map(id=>{
   const clip=clips.get(id);
   if(!clip||!exported(clip))throw Error('Een gekozen clip heeft geen actuele MP4. Controleer je selectie.');
   return {id,revision:clip.revision,artifact:clip.export.artifact??null};
  });
  if(!downloadFrame){
   downloadFrame=document.createElement('iframe');
   downloadFrame.name='cvDownloadSelection';
   downloadFrame.hidden=true;
   downloadFrame.onload=async()=>{
    const doc=downloadFrame.contentDocument;
    if(doc?.URL==='about:blank')return;
    let problem;
    try{problem=JSON.parse(doc.body.textContent).error}catch{}
    downloadFrame.remove();downloadFrame=null;
    try{await refresh()}catch{}
    error(Error(problem||'ZIP niet gedownload. Controleer je selectie en probeer opnieuw.'));
    $('#error').scrollIntoView({block:'nearest'});
   };
   document.body.append(downloadFrame);
  }
  const form=document.createElement('form'),field=document.createElement('input');
  form.hidden=true;form.action='/api/downloads';form.method='post';form.target=downloadFrame.name;
  field.name='items';field.type='hidden';field.value=JSON.stringify(items);
  form.append(field);document.body.append(form);
  try{form.submit()}finally{form.remove()}
 }
 window.clipLibrary={reviewList,rememberResult,matches,predicate,labels,sync,counts,open,render,recent,download,downloadIds(){
  const picked=chosen();
  return (picked.length?picked:visible()).filter(exported).map(c=>c.id);
 }};
 $('#latestRound').onclick=()=>open({roundId:latest});
 $('#moreClips').onclick=()=>{limit+=page;redraw()};
 $('#moreFilters').onclick=()=>{
  const filters=$('#collectionFilters');
  filters.hidden=!filters.hidden;
  $('#moreFilters').setAttribute('aria-expanded',String(!filters.hidden));
 };
 $('#releaseScope').onclick=()=>open();
 $('#clipSearch').oninput=()=>{limit=page;redraw()};
 $('#resetSearch').onclick=()=>{$('#clipSearch').value='';redraw();$('#clipSearch').focus()};
 $('#organizeFilters').oninput=()=>{limit=page;redraw()};
 $('#clearFilters').onclick=()=>{
  const group=scope,expanded=showTools;
  reset();scope={...group,roundId:''};showTools=expanded;redraw();
 };
 round.onchange=()=>{
  const current=round.value;
  if(scope.ids||scope.jobId||scope.sourceId)reset();
  scope.roundId=current;round.value=current;limit=page;
  redraw();
 };
 for(const button of document.querySelectorAll('[data-library-view]')){
  button.onclick=()=>{
   const next=button.dataset.libraryView;
   if(next==='sources'||next==='trash'||view==='sources'||view==='trash'||next==='clips'&&view==='clips')return open({view:next});
   view=next;limit=page;redraw();
  };
 }
 function route(event){
  if(isLibrary()&&event?.oldURL?.endsWith('#edit'))restoreFocus=anchor;
  if(aliases.includes(location.hash)){reset();view='sources';window.clearSourceFilters?.();}
  if(isLibrary()||location.hash==='#insights')redraw();
 }
 window.addEventListener('hashchange',route);
 if(typeof location!=='undefined'&&aliases.includes(location.hash))view='sources';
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
 $('#blindReview').onclick=()=>window.cvBlindReview.open(chosen());
 document.addEventListener('click',e=>{
  if(e.target.closest('#clips [data-open-sources]'))return open({view:'sources'});
  if(e.target.dataset.labelId)edit([e.target.dataset.labelId]);
  const link=e.target.closest('a[href="#library"]');
  if(link&&!e.defaultPrevented&&e.button===0&&!e.metaKey&&!e.ctrlKey&&!e.shiftKey&&!e.altKey){
   e.preventDefault();
   if(link.dataset.libraryReturn&&(anchor||savedView?.anchor))location.hash='library';
   else open();
  }
 });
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
  if(scope.resultId&&isLibrary())return;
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
