(()=>{
 const saved='cv.twitch.channels', picked=new Set(), files=new Set();
 const channel=url=>/^(?:https?:\/\/(?:www\.)?twitch\.tv\/|@)?([a-z0-9_]{2,25})\/?(?:\?.*)?$/i.exec(String(url||'').trim())?.[1].toLowerCase();
 let favorites=new Set(), busy=false;
 try{favorites=new Set(JSON.parse(localStorage.getItem(saved)||'[]').map(channel).filter(Boolean))}catch{}
 const note=t=>$('#batchMessage').textContent=t;
 const persist=()=>{try{localStorage.setItem(saved,JSON.stringify([...favorites]))}catch{note('Favorieten kunnen alleen deze sessie worden bewaard.')}};
 const row=(id,set,text,extra='')=>`<div class="batchItem"><label><input type="checkbox" data-pick="${esc(id)}" ${set.has(id)?'checked':''} ${busy?'disabled':''}><span>${esc(text)}</span></label>${extra}</div>`;
 const sideKey=n=>'cv.camera.'+n;
 const side=n=>{try{return localStorage.getItem(sideKey(n))||'auto'}catch{return 'auto'}};
 const lock=n=>'<select aria-label="Hoofdcamera '+n+'" data-side="'+n+'">'+['auto','left','right'].map((v,i)=>'<option value="'+v+'" '+(side(n)===v?'selected':'')+'>'+['Auto','Links','Rechts'][i]+'</option>').join('')+'</select>';
 const status=t=>$('#radarStatus').textContent=t;
 let scanning=false,hourly,choices=[],lookup=0,lookupGap='',historyKey='',updates=0;
 const value=id=>String($('#archive'+id).value).trim();
 function options(){
  return {source:value('Source'),date:value('Date'),from:value('Start'),to:value('End'),mode:value('Mode'),quality:value('Quality'),
   marks:$('#archiveMarksPanel').hidden?'':value('Marks')};
 }
 function reset(){
  choices=[];lookup++;lookupGap='';
  $('#archiveOptions').hidden=true;
  $('#archivePreview').disabled=false;
  $('#archiveDay').hidden=/^\d+$|twitch\.tv\/videos\/\d+/i.test(value('Source'));
  const marked=!value('End')&&(!!value('Start')||/[?#&]t=\d/.test(value('Source')));
  $('#archiveMarksPanel').hidden=value('Mode')!=='quick'||marked;
  const scope=marked?'Rond dit tijdstip zoekt Clipverse tot 2½ minuut ervoor en erna.':
   value('End')?'Clipverse doorzoekt het gekozen tijdvak.':'Clipverse doorzoekt de hele opname, van begin tot eind.';
  const hint={quick:marked?scope:'Steekproef aan het begin, in het midden en aan het einde, plus beschikbare aanwijzingen.',
   full:scope+' Dit kan veel tijd, dataverkeer en opslag kosten.',
   gaps:'Alleen ontbrekende of mislukte analyses. Lopende taken blijven staan.'};
  $('#archiveHint').textContent=hint[value('Mode')]+(marked?'':' Een tijdstip in de link of alleen een begintijd selecteert tot 2½ minuut ervoor en erna.');
  $('#radarGo').hidden=!!value('Source');
  $('#radarGo').textContent='Analyseer favorieten';
  status('');
 }
 function prefill(link,mode='full',range){
  location.hash='batch';
  $('#archiveSource').value=link;
  $('#archiveMode').value=mode;
  $('#archiveDate').value='';
  $('#archiveMarks').value='';
  $('#archiveStart').value=range?.start??'';
  $('#archiveEnd').value=range?.end??'';
  reset();
  requestAnimationFrame(()=>{$('#archiveSource').focus();$('#archiveLookup').scrollIntoView({block:'center'})});
 }
 window.archivePicker={prefill,showGaps};
 const clock=n=>[Math.floor(n/3600),Math.floor(n/60)%60,Math.floor(n)%60].map(s=>String(s).padStart(2,'0')).join(':');
 const span=x=>clock(x.start)+'–'+clock(x.end);
 const spans=xs=>xs?.length?xs.map(span).join(', '):'geen';
 const stamp=date=>date?new Date(date).toLocaleString('nl-NL',{timeZone:'Europe/Amsterdam',dateStyle:'short',timeStyle:'short'}):'Datum onbekend';
 const mb=n=>n>=1000?(n/1000).toFixed(1).replace('.',',')+' GB':Math.round(n)+' MB';
 function estimate(){
  const row=choices[Number(value('Choice'))];
  $('#radarGo').hidden=!row||!!row.error||!!row.liveGap&&row.estimate?.windows===0;
  if(!row||row.error){$('#archiveEstimate').textContent=row?.error||'';return}
  const cost=row.estimate;
  if(!cost)return;
  const windows=cost.windows+(cost.windows===1?' tijdvak':' tijdvakken');
  $('#archiveEstimate').textContent=span(row.range)+' · '+windows+' · bij 2 Mbit/s circa '+mb(cost.transferMB)+' ophalen en '+mb(cost.storageMB)+' bewaren, inclusief overlappende context. '+(row.mode==='quick'?'Extra aanwijzingen kunnen meer data kosten. ':'')+(value('Quality')==='edit'?'Hogere kwaliteit kan veel meer ruimte vragen. ':'')+(row.muted?.length?'Mogelijk gedempt geluid op '+spans(row.muted)+'.':'');
  $('#radarGo').textContent=row.liveGap?'Analyseer dit stuk':row.mode==='gaps'?'Hervat analyse':'Start analyse';
 }
 for(const id of ['Source','Date','Start','End','Mode','Marks'])$('#archive'+id).addEventListener('input',reset);
 $('#archiveChoice').onchange=estimate;
 $('#archiveQuality').onchange=estimate;
 $('#archiveLookup').onsubmit=async e=>{
  e.preventDefault();reset();
  if(!value('Source'))return status('Vul een Twitch-kanaal of opnamelink in. Je kunt ook favorieten kiezen.');
  const token=lookup;
  $('#archivePreview').disabled=true;status('Opnames zoeken…');
  try{
   const list=await post('/api/radar/preview',options());
   if(token!==lookup)return;
   choices=list;
   $('#archiveChoice').innerHTML=list.map((r,i)=>'<option value="'+i+'">'+esc(r.name+' · '+stamp(r.date)+' · '+clock(r.duration)+' · '+(r.title||r.vod))+'</option>').join('');
   $('#archiveOptions').hidden=false;
   estimate();status('Kies een opname en start de analyse. Er wordt niets geplaatst.');
  }catch(err){if(token===lookup)status(err.message+' Je kunt ook een eigen opname toevoegen.')}
  finally{if(token===lookup)$('#archivePreview').disabled=false}
 };
 $('#archiveFavorites').onclick=()=>{
  $('#archiveSource').value='';reset();$('#batchPicker').open=true;$('#batchAdd input').focus();
 };
 reset();
 async function scan(names,latestOnly=false,request={}){
  if(scanning)return;
  if(!request.source&&(!names.length||names.length>6)){$('#batchPicker').open=true;return status('Vink 1 tot 6 favorieten aan.')}
  scanning=true;$('#radarGo').disabled=true;status('Archieven doorzoeken en momenten vergelijken…');
  try{
   await post('/api/radar',{names,...request,latestOnly,humorOnly:$('#humorOnly').value==='funny',storyMix:$('#humorOnly').value==='mixed',range:$('#radarLength').value,count:$('#radarCount').value==='auto'?'auto':Number($('#radarCount').value),sides:Object.fromEntries(names.map(n=>[n,side(n)]))});
   historyKey='';
   missedKey='';
   if(request.liveGap&&request.liveGap===lookupGap)reset();
   status('De analyse en montage gebeuren lokaal.');
  }catch(e){status(e.message)}
  finally{scanning=false;$('#radarGo').disabled=false}
 }
 $('#radarStop').onclick=async()=>{try{await post('/api/radar/stop',{});status('Ophalen gestopt. Gestarte analyses blijven in de wachtrij.')}catch(e){status(e.message)}};
 $('#radarGo').onclick=()=>{
  const row=choices[Number(value('Choice'))];
  if(!value('Source')){
   const {date,mode,from,to,quality,marks}=options();
   return scan([...picked],false,{date,mode,from,to,quality,marks});
  }
  if(!row||row.error)return $('#archiveLookup').requestSubmit();
  const request={...options(),source:row.vod};
  if(row.liveGap){
   if(row.estimate.windows===0)return;
   request.liveGap=row.liveGap;
  }
  if(row.range.mark!=null&&!request.from&&!request.to)request.from=row.range.mark;
  scan([],false,request);
 };
 // One explicit owner per studio origin. A second window must not silently
 // take over or queue a deferred start after the first window has closed.
 const hourlyBox=$('#radarAuto'),hour=3600000;
 function stopHourly(){
  const owner=hourly;
  hourly=null;hourlyBox.checked=false;
  if(owner?.timer!=null)clearInterval(owner.timer);
  owner?.release?.();
 }
 hourlyBox.onchange=()=>{
  const enable=hourlyBox.checked;
  stopHourly();
  if(!enable)return status('Automatische controle uit.');
  if(!picked.size||picked.size>6)return status('Kies eerst 1 tot 6 favorieten.');
  let locks;
  try{locks=globalThis.navigator?.locks}catch{}
  if(!locks?.request)return status('Uurcontrole niet beschikbaar in dit venster. Gebruik handmatig zoeken.');
  hourlyBox.checked=true;
  // Keep the scope selected when enabling the timer. Looking up a separate
  // VOD or a live gap later must not change every favourite's hourly run.
  const {source,mode,quality,from,to,marks}=options();
  const request=source?{mode,quality}:{mode,quality,from,to,marks};
  const owner=hourly={};
  status('Uurcontrole inschakelen…');
  function runWithLock(lock){
   if(hourly!==owner)return;
   if(!lock){stopHourly();return status('Uurcontrole is al actief in een ander venster. Wijzig de favorieten daar.')}
   let next=Date.now()+hour;
   owner.timer=setInterval(()=>{
    if(hourly!==owner||!hourlyBox.checked||document.hidden||Date.now()<next||scanning)return;
    if(!picked.size||picked.size>6||!state||state.radar?.active||state.jobs.some(j=>active(j.status)))return;
    next=Date.now()+hour;
    return scan([...picked],true,request);
   },hour);
   status('Uurcontrole actief voor 1 tot 6 aangevinkte favorieten. Verborgen vensters slaan de controle over.');
   return new Promise(resolve=>{owner.release=resolve});
  }
  const ownTimer=async()=>locks.request('clipverse.archive.hourly',{ifAvailable:true},runWithLock);
  ownTimer().catch(()=>{
   if(hourly!==owner)return;
   stopHourly();status('Uurcontrole niet beschikbaar. Gebruik handmatig zoeken.');
  });
 };
 window.addEventListener('pagehide',stopHourly);
 function library(vod){
  const ids=new Set(state.sources.filter(s=>s.radar?.vod===vod&&!s.trashedAt&&!s.missing).map(s=>s.id));
  const clipIds=state.clips.filter(c=>ids.has(c.sourceId)&&!c.trashedAt).map(c=>c.id);
  if(clipIds.length)window.clipLibrary.open({clipIds,view:'clips'});
  else if(ids.size)window.clipLibrary.open({sourceId:[...ids][0],view:'sources'});
 }
 $('#radarList').onclick=e=>{
  const button=e.target.closest('button[data-vod]');
  if(button)library(button.dataset.vod);
 };
 function comparisons(r){
  if(!r.streamId||!r.date)return '';
  const buttons=[];
  for(const c of state.clips){
   if(c.trashedAt)continue;
   const live=source(c.sourceId),origin=live?.liveWindow?.estimatedStartedAt;
   if(live?.platform!=='Twitch'||live.missing||!Number.isFinite(origin)||String(live.broadcastId)!==String(r.streamId))continue;
   const at=(origin-Date.parse(r.date))/1000+(c.peak??c.start);
   const nearby=r.windows.filter(w=>w.media.start<=at+30&&w.media.end>=at-30);
   const w=nearby.find(w=>w.core.start<=at&&w.core.end>at)||nearby[0];
   if(w)buttons.push('<button data-compare="'+esc(c.id)+'" data-source="'+esc(w.sourceId)+'">Vergelijk met live · '+clock(Math.max(0,at))+'</button>');
   else if(at>=0&&at<r.duration)buttons.push('<button data-live-at="'+Math.round(at)+'" data-vod="'+esc(r.vod)+'">Zoek rond live · circa '+clock(at)+'</button>');
  }
  return buttons.length?'<div class="archiveActions">'+buttons.join('')+'</div>':'';
 }
 const decimal=n=>n.toFixed(2).replace('.',',');
 function compareResult(box,r){
  const live=r.timing.reference.start,matched=r.eligible&&!r.conflict&&!r.diagnostic;
  const extra=r.diagnostic,review=extra?.status==='review';
  const drift=!matched&&!r.copyId&&Number.isSafeInteger(r.soundDriftMs)&&r.soundDriftMs>0?
   '<p data-archive-drift>De timing van het geluid verschilt tot '+r.soundDriftMs+' ms tussen de metingen. Controleer of een korter fragment wel gelijk loopt.</p>':'';
  const target=matched?live+r.offset:r.choices.find(s=>s.alternatives.length)?.alternatives[0]?.start??r.timing.source.start;
  const at=review?extra.liveAt:live,other=review?extra.sourceAt:target;
  const video=(name,id,from)=>'<div>'+name+' · '+decimal(from)+' s<video controls playsinline preload="metadata" aria-label="'+name+'" src="/api/sources/'+encodeURIComponent(id)+'/video#t='+Number(from)+'"></video></div>';
  const evidence=r.evidence.map(k=>({image:'beeld',sound:'geluid',dialogue:'gesprek'})[k]).join(', ');
  const hint=r.muted?'<p role="status">Het geluid is hier mogelijk gedempt. Controleer de oorspronkelijke opname.</p>':review?
   '<p data-archive-hint role="status"><b>Bekijk dit punt in beide opnames.</b> In de hele uitzending ligt het rond '+clock(extra.archiveAt)+'. '+
   (Math.abs(extra.residual)<.01?'Het tijdstip komt overeen met de opnameklok.':
    'Dat is '+decimal(Math.abs(extra.residual))+' s '+(extra.residual<0?'eerder':'later')+' dan de opnameklok aangaf.')+'</p>':
   extra?'<p>Ook bij extra controle is de plek onzeker. Vergelijk de opnames zelf.</p>':
   r.conflict?'<p>Beeld en geluid wijzen naar verschillende momenten. Je kunt dit stukje nauwkeuriger laten controleren.</p>'+
    '<button data-check-conflict>Controleer dit stukje</button>':'';
  box.innerHTML='<div class="archiveActions"><h3>Dezelfde scène?</h3><button data-close-compare>Sluiten</button></div>'+hint+drift+
   '<div class="archiveVideo">'+video('Live',r.liveId,at)+video('Archief',r.sourceId,other)+'</div>'+
   (review?'<div class="archiveActions"><button data-rewind-review>Bekijk de hele scène</button></div>':'')+
   (r.copyId?'<button data-edit="'+esc(r.copyId)+'">Open archiefconcept</button>':matched?
    '<p>Overeenkomst · '+esc(evidence)+'</p><label><input id="archiveConfirmed" type="checkbox"> Ik heb beide beelden, de tekst en synchronisatie gecontroleerd.</label><button id="archiveCopy" disabled>Bewaar als apart concept</button>':
    '<p>De hele scène is niet bevestigd. Je montage blijft ongewijzigd.</p>')+
   '<p role="status" id="archiveCopyStatus"></p>';
  const players=box.querySelectorAll('video');
  for(const video of players)video.onplay=()=>{for(const other of players)if(other!==video)other.pause()};
  box.querySelector('[data-close-compare]').onclick=()=>{box.replaceChildren();box.hidden=true};
  if(review){
   const toggle=box.querySelector('[data-rewind-review]');
   const note=box.querySelector('[data-archive-hint]'),focusText=note.innerHTML;
   let whole=false;
   toggle.onclick=()=>{
    whole=!whole;
    const times=whole?[extra.bounds.live.start,extra.bounds.source.start]:[at,other];
    players.forEach((v,i)=>{v.pause();v.currentTime=times[i];v.parentNode.firstChild.textContent=(i?'Archief':'Live')+' · '+decimal(times[i])+' s'});
    note.innerHTML=whole?'<b>Je bekijkt de hele scène.</b> De scène begint rond '+clock(extra.bounds.archive.start)+' in de uitzending.':focusText;
    toggle.textContent=whole?'Terug naar de afwijking':'Bekijk de hele scène';
   };
  }
  const message=box.querySelector('#archiveCopyStatus');
  const check=box.querySelector('[data-check-conflict]');
  if(check)check.onclick=async()=>{
   if(check.disabled)return;
   check.disabled=true;
   message.textContent='Extra beelden en geluid vergelijken…';
   try{
    const updated=await post('/api/radar/compare',{id:r.id,clipId:r.clipId,sourceId:r.sourceId,diagnostic:true});
    if(!box.contains(check))return;
    if(updated.id!==r.id||updated.sourceId!==r.sourceId||updated.liveId!==r.liveId||updated.clipId!==r.clipId||updated.eligible||!updated.diagnostic)throw Error('Vergelijk de opnames opnieuw.');
    compareResult(box,updated);
    (box.querySelector('[data-rewind-review]')||box.querySelector('[data-close-compare]'))?.focus({preventScroll:true});
   }catch(error){message.textContent=error.message;check.disabled=false}
  };
  if(!matched||r.copyId)return;
  const confirm=$('#archiveConfirmed'),copy=$('#archiveCopy');
  confirm.onchange=()=>{copy.disabled=!confirm.checked};
  copy.onclick=async()=>{
   if(!confirm.checked||copy.disabled)return;
   copy.disabled=confirm.disabled=true;
   try{
    const result=await post('/api/radar/copy',{id:r.id,confirmed:true});
    message.innerHTML='Apart concept bewaard. <button data-edit="'+esc(result.id)+'">Open in editor</button>';
   }catch(error){message.textContent=error.message;copy.disabled=confirm.disabled=false}
  };
 }
 async function compareArchive(button){
  const box=$('#archiveCompare');
  if(box.dataset.busy)return;
  box.hidden=false;box.dataset.busy='1';box.textContent='Beeld, geluid en gesprek lokaal vergelijken…';
  box.scrollIntoView({block:'center'});
  try{
   const r=await post('/api/radar/compare',{clipId:button.dataset.compare,sourceId:button.dataset.source});
   compareResult(box,r);
  }catch(error){box.textContent=error.message}
  finally{delete box.dataset.busy}
 }
 function measured({seconds:s,range,remainingMinutes:m}){
  const total=range.end-range.start;
  const percent=total>0?Math.max(0,Math.min(s.review<total?99:100,Math.floor(s.review*100/total))):0;
  const estimate=Number.isInteger(m)&&m>0?' · nog ongeveer '+[m>=60?Math.floor(m/60)+' uur':'',m%60?m%60+' min':''].filter(Boolean).join(' '):'';
  return {total,percent,estimate};
 }
 function showTotals(list){
  const html=list.filter(r=>r.mode==='full'&&r.range.start===0&&r.range.end===r.duration&&
   (r.status==='fetching'||r.seconds.pending>0)&&Number.isFinite(r.seconds.review)&&r.duration>0).map(r=>{
    const {total,percent,estimate}=measured(r);
    return '<article><header><strong>'+esc(r.name)+' · volledige Twitch-opname</strong><b>'+percent+'% beoordeeld</b></header>'+
     '<progress aria-label="Volledige opname van '+esc(r.name)+'" max="'+total+'" value="'+Math.min(total,r.seconds.review)+'"></progress>'+
     '<small>'+clock(r.seconds.review)+' van '+clock(total)+estimate+'</small></article>';
   }).join('');
  update('#homeArchive',html);
  update('#queueArchive',html);
 }
 function historyRow(r){
  const {seconds:s,range}=r,{total,percent,estimate}=measured(r);
  const heading=r.mode==='quick'?'Steekproef':r.state==='complete'?'Tijdvak beoordeeld':'Tijdvak';
  const labels={media:'Beeld bewaard',speech:'Herkende spraak',visual:'Beeldsteekproeven',review:'Momenten beoordeeld',render:'Gemonteerd',rejected:'Zonder passend moment',pending:'In analyse',failed:'Analyse mislukt',stale:'Bestand gewijzigd of weg'};
  const details=Object.entries(labels).map(([k,label])=>'<div><b>'+label+'</b> · '+clock(s[k])+(s[k]?' · '+spans(r.stages[k]):'')+'</div>').join('');
  const waiting=r.gaps.length&&r.status!=='fetching';
  const issue=r.error||(r.status==='interrupted'?'Onderbroken bij het afsluiten.':r.partial?'Een deel was niet beschikbaar.':'');
  const warning=issue?'<p class="archiveWarning">'+esc(issue)+'</p>':'';
  const ids=new Set(r.windows.map(w=>w.sourceId));
  const clips=state.clips.filter(c=>ids.has(c.sourceId)&&!c.trashedAt).length;
  const pick=ids.size?'<button data-archive-filter="'+esc(r.vod)+'">'+(clips?'Bekijk clips ('+clips+')':'Open bron')+'</button>':'';
  const resume=waiting?'<button data-resume="'+esc(r.vod)+'" data-begin="'+range.start+'" data-end="'+range.end+'">Gemiste stukken herstellen</button>':'';
  const url='https://www.twitch.tv/videos/'+encodeURIComponent(r.vod)+'?t='+Math.floor(range.mark??range.start)+'s';
  const known={limit:'Kijkersclips tijdelijk begrensd.',partial:'Een deel van de kijkersclips ontbreekt.',empty:'Geen kijkersclips gevonden.',unavailable:'Kijkersclips niet beschikbaar.'};
  return '<article class="archiveRow"><header><b>'+esc(r.name)+' · '+stamp(r.date)+'</b>'+pick+resume+'</header>'+
   '<p>'+heading+' · '+span(range)+' · '+percent+'% beoordeeld'+estimate+'</p>'+
   '<p>'+clock(s.review)+' beoordeeld · '+clock(s.pending)+' in analyse · '+clock(Math.max(0,total-s.review-s.pending))+' open</p>'+
   '<progress aria-label="Beoordeeld tijdvak" max="'+total+'" value="'+Math.min(total,s.review)+'"></progress>'+warning+
   '<details data-key="archive-'+esc(r.vod)+'"><summary>Bekijk tijdvakken en ontbrekend beeld</summary><div class="archiveDetails">'+
   '<a href="'+url+'" target="_blank" rel="noopener noreferrer">Open de oorspronkelijke opname ↗</a>'+
   '<div>Ontbrekend beeld · '+spans(r.mediaGaps)+'</div><div>Open voor analyse · '+spans(r.gaps)+'</div>'+
   '<div>Gedempt geluid · '+(r.muted==null?'onbekend':spans(r.muted))+'</div>'+
   (r.breaks?.length?'<div>Onderbrekingen · '+r.breaks.map(clock).join(', ')+'</div>':'')+
   '<div>Opgehaald · '+mb((r.bytes||0)/1e6)+' · '+esc(r.format||'kwaliteit onbekend')+' '+(known[r.anchorState]||'')+'</div>'+
   details+'</div></details>'+comparisons(r)+'</article>';
 }
 let missedKey='',missedToken=0,focusMonitor=null,missedAt=0;
 const gapLabels={
  open:'Archief nog te controleren',fetching:'Opname wordt opgehaald',
  queued:'Al in de wachtrij',running:'Archiefanalyse loopt',paused:'Gepauzeerd · hervat in Wachtrij',
  interrupted:'Archiefcontrole onderbroken',partPending:'Deel in behandeling · rest nog open',
  partial:'Archief deels nagekeken',failed:'Archiefanalyse mislukt',
  changed:'Tijdvak gewijzigd · controleer opnieuw',stale:'Archiefbestand gewijzigd of weg',
  complete:'Archief volledig nagekeken'
 };
 const canFind=item=>!['fetching','queued','running','paused','complete'].includes(item.archiveStatus);
 function archiveKey(){
  const radar=state.radar;
  return [radar?.active,radar?.stopped,radar?.results?.map(r=>[r.vod,r.jobs?.length,r.error,r.total]),
   state.jobs.filter(j=>j.archiveVersion||j.extraStories||j.callback).map(j=>[j.id,j.status]),
   state.sources.filter(s=>s.radar).map(s=>[s.id,s.missing,s.trashedAt])];
 }
 function showGaps(monitorId){
  focusMonitor=monitorId;
  location.hash='batch';
  missedKey='';
  void missedHistory();
 }
 async function missedHistory(archive=archiveKey()){
  const panel=$('#archiveMissed');
  const key=JSON.stringify([archive,state.monitors.map(m=>[m.id,m.archiveChanged]).filter(x=>x[1])]);
  // Recheck local file identity while this list is open, even if a replaced
  // file still exists at the same path and no job changed.
  if(key===missedKey&&(!panel.open||Date.now()-missedAt<30000))return;
  missedKey=key;missedAt=Date.now();
  const selected=lookupGap;
  const token=++missedToken;
  try{
   const rows=await api('/api/radar/missed');
   if(token!==missedToken)return;
   const ordered=focusMonitor?[...rows].sort((a,b)=>Number(b.monitorId===focusMonitor)-Number(a.monitorId===focusMonitor)):rows;
   panel.hidden=!rows.length&&!focusMonitor;
   const done=rows.filter(item=>item.archiveStatus==='complete').length;
   $('#archiveMissedTitle').textContent=rows.length?'Tijdvakken controleren · '+done+' van '+rows.length+' nagekeken':'Geen gemist tijdvak';
   const focused=panel.ownerDocument?.activeElement?.closest('#archiveMissedRows [data-gap]');
   update('#archiveMissedRows',ordered.map((item,index)=>{
    const seconds=Math.max(1,Math.round((item.end-item.start)/1000))+' s';
    const detail=item.reason!=='connection'?'Geen liveanalyse · '+seconds:
     item.evidence==='source'?'Sprong in de brontijd · '+seconds:
     'Verbinding onderbroken · ca. '+seconds+' · beeldverlies onbekend';
    const action=canFind(item)?'<button type="button" aria-describedby="gapInfo'+index+'" data-missed="'+esc(item.id)+'">Vind opname</button>':'';
    return '<article class="archiveRow" data-gap="'+esc(item.id)+'" tabindex="-1"><div id="gapInfo'+index+'"><b>'+esc(item.channel)+' · '+stamp(item.start)+'</b>'+
     '<small>'+detail+'</small><span>'+esc(gapLabels[item.archiveStatus]||gapLabels.open)+'</span></div>'+action+'</article>';
   }).join('')||'<p>Er zijn geen gemiste stukken met een bekende uitzending.</p>');
   if(focused&&!focused.isConnected){
    const next=[...panel.querySelectorAll('[data-gap]')].find(el=>el.dataset.gap===focused.dataset.gap);
    (next?.querySelector('button')||next||$(panel.hidden?'#archiveSource':'#archiveMissedTitle')).focus();
   }
   if(lookupGap){
    const current=rows.find(item=>item.id===lookupGap);
    if(current ? !canFind(current) : selected===lookupGap){
     reset();
     $('#archiveMissedNote').textContent='De archiefstatus is gewijzigd. De eerdere keuze is vervallen.';
    }
   }
   if(focusMonitor){
    panel.open=true;focusMonitor=null;
    requestAnimationFrame(()=>{panel.scrollIntoView({block:'center'});$('#archiveMissedTitle').focus()});
   }
  }catch(e){
   if(token!==missedToken)return;
   missedKey='';
   $('#archiveMissedTitle').textContent='Archiefstatus tijdelijk onbekend';
   update('#archiveMissedRows','<p>De controle is onderbroken. Clipverse probeert het bij de volgende update opnieuw.</p>');
   status('Gemiste stukken nog niet beschikbaar. '+e.message);
  }
 }
 $('#archiveMissedRows').onclick=async e=>{
  const button=e.target.closest('button[data-missed]');
  if(!button||button.disabled||lookupGap===button.dataset.missed&&!choices.length)return;
  const token=++lookup;
  lookupGap=button.dataset.missed;
  button.disabled=true;$('#archivePreview').disabled=false;
  const message=$('#archiveMissedNote');message.dataset.lookup=String(token);
  message.textContent='Ik zoek de uitzending en controleer de starttijd…';
  // A stale task must not be able to start while another lookup is pending.
  choices=[];$('#radarGo').hidden=true;$('#archiveOptions').hidden=true;
  try{
   const rows=await post('/api/radar/preview',{liveGap:button.dataset.missed});
   if(token!==lookup||location.hash!=='#batch')return;
   const row=rows[0];
   if(rows.length!==1||!row?.range||!row.estimate||row.liveGap!==button.dataset.missed)throw Error('Controleer de opname handmatig.');
   prefill(row.vod,'gaps',row.range);
   lookupGap=row.liveGap;
   choices=rows;
   $('#archiveChoice').innerHTML='<option value="0">'+esc(row.name+' · '+stamp(row.date)+' · '+(row.title||row.vod))+'</option>';
   $('#archiveOptions').hidden=false;
   estimate();message.textContent='';
   if(row.estimate.windows===0){
    $('#radarGo').hidden=true;
    status('Dit stuk is al doorzocht of staat in de wachtrij. Controleer het tijdstip in de opname. Er is niets opnieuw gestart.');
   }else{
    $('#radarGo').textContent='Analyseer dit stuk';
    status('Zelfde uitzending gevonden. De tijd is geschat, met tot 30 seconden extra aan beide kanten. Controleer het tijdvak voor je start.');
   }
  }catch(error){if(token===lookup)message.textContent=error.message+' Je kunt hieronder zelf een opnamelink invullen.'}
  finally{
   if(token===lookup)lookupGap='';
   button.disabled=false;
   if(message.dataset.lookup===String(token)&&message.textContent.startsWith('Ik zoek'))message.textContent='';
  }
 };
 async function history(archive){
  const relevant=new Set(state.sources.filter(s=>s.radar||s.liveWindow&&s.platform==='Twitch').map(s=>s.id));
  const token=JSON.stringify([archive,
   state.clips.filter(c=>relevant.has(c.sourceId)).map(c=>[c.id,c.revision,c.export?.revision,c.exportMissing])]);
  if(token===historyKey)return;
  historyKey=token;const at=++updates;
  try{
   const list=await api('/api/radar/coverage');
   if(at!==updates)return;
   showTotals(list);
   update('#archiveHistory',list.map(historyRow).join(''));
  }catch(err){
   if(at===updates){historyKey='';showTotals([]);status('Zoekgeschiedenis niet bereikbaar. '+err.message)}
  }
 }
 $('#archiveHistory').onclick=async e=>{
  const button=e.target.closest('button');
  if(!button)return;
  const {resume,begin,end,archiveFilter,compare,liveAt,vod}=button.dataset;
  if(liveAt){
   prefill(vod,'quick',{start:liveAt});
   status('De tijd van de liveopname is geschat. Controleer het tijdstip en zoek de opname.');
  }else if(resume){
   prefill(resume,'gaps',{start:begin,end});
   choices=[{vod:resume,mode:'gaps',range:{start:Number(begin),end:Number(end)}}];
   $('#archiveChoice').innerHTML='<option value="0">Opname '+esc(resume)+'</option>';
   $('#radarGo').hidden=false;$('#radarGo').textContent='Hervat analyse';
   status('Controleer de periode en kies Hervat analyse. Lopende taken blijven staan.');
  }else if(archiveFilter){
   library(archiveFilter);
  }else if(compare)await compareArchive(button);
 };
 function draw(){
  const running=new Map(state.monitors.filter(m=>active(m.status)&&channel(m.url)).map(m=>[channel(m.url),m]));
  const jobs=new Set(state.jobs.filter(j=>active(j.status)).map(j=>j.sourceId));
  const recordings=state.sources.filter(s=>!s.liveWindow&&!s.missing&&!s.temporary&&!s.trashedAt);
  for(const id of files)if(jobs.has(id)||!recordings.some(s=>s.id===id))files.delete(id);
  update('#batchLive',[...favorites].map(name=>{
   const watching=running.has(name)?'<a href="#live">Gevolgd</a>':'';
   return row(name,picked,name,watching+lock(name)+'<button data-forget="'+name+'" aria-label="Vergeet '+name+'">×</button>');
  }).join('')||'<p>Voeg je eerste Twitch-kanaal toe.</p>');
  const q=$('#batchSearch').value.toLowerCase();
  const counts=new Map();
  for(const c of state.clips)if(!c.trashedAt)counts.set(c.sourceId,(counts.get(c.sourceId)||0)+1);
  update('#batchSources',recordings.filter(s=>s.name.toLowerCase().includes(q)).map(s=>jobs.has(s.id)?`<p>${esc(s.name)} · bezig</p>`:row(s.id,files,s.name,`<small>${counts.get(s.id)||0} clips</small>`)).join('')||'<p>Geen opnames gevonden.</p>');
  $('#batchPicker summary').textContent='Streamers en opnames kiezen · '+picked.size+' streamers · '+files.size+' opnames';
  const n=files.size+picked.size;
  const minutes=$('#batchMinutes'),timing=window.liveChannels?.groupTiming?.();
  minutes.disabled=busy||!!timing?.end;
  if(minutes.parentElement?.firstChild){
   minutes.parentElement.firstChild.textContent=timing?.end?'Huidige groep '+timing.end+' · gekozen duur geldt alleen voor een nieuwe groep':
    timing?.unknown?'Duur nieuwe groep · controleer de eindtijd bij Live volgen':'Duur nieuwe groep';
  }
  $('#batchRun').disabled=busy||!n;
  $('#batchRun').textContent=busy?'Inplannen…':picked.size&&!files.size?'Open Live volgen ('+n+')':n?'Start selectie ('+n+')':'Start selectie';
  const radar=state.radar;
  $('#radarStop').hidden=!radar?.active;
  $('#radarGo').disabled=!!radar?.active||scanning;
  if(radar?.results?.length)$('#radarProgress').textContent=(radar.stopped?'Gestopt · ':radar.active?'Bezig · ':'Ophalen afgerond · ')+radar.results.map(r=>r.name+' '+(r.error||(r.waiting?'wacht op analyse':r.cached?'lokale bron hergebruikt':r.total?r.jobs.length+'/'+r.total+' · '+mb((r.bytes||0)/1e6):'zoeken…'))).join('  /  ');
  const archive=archiveKey();
  void history(archive);
  void missedHistory(archive);
  const ids=new Map(recordings.filter(s=>s.radar).map(s=>[s.id,s]));
  const audits=new Map();
  for(const job of state.jobs)if(job.radarAudit&&!audits.has(job.sourceId))audits.set(job.sourceId,job.radarAudit);
  const recent=new Map();
  for(const s of ids.values()){
   if(s.radar.version)continue;
   if(!recent.has(s.creator))recent.set(s.creator,{vod:s.radar.vod,found:0,rejected:0,waiting:0,good:0,review:0});
   const item=recent.get(s.creator);
   if(item.vod!==s.radar.vod)continue;
   item.found++;
   if(jobs.has(s.id))item.waiting++;
   else if(!counts.has(s.id)&&(audits.get(s.id)?.afterHumor??audits.get(s.id)?.matched)===0)item.rejected++;
  }
  for(const c of state.clips){
   const s=ids.get(c.sourceId),row=recent.get(s?.creator);
   if(!s||!row||row.vod!==s.radar.vod||!exported(c)||c.trashedAt)continue;
   if(c.checkBeforeUse)row.review++;else row.good++;
  }
  update('#radarList',[...recent].slice(0,12).map(([name,item])=>`<button data-vod="${esc(item.vod)}"><b>${esc(name)}</b> ${item.good} geselecteerd · ${item.review} controleren${item.rejected?' · '+item.rejected+' zonder passend moment':''}${item.waiting?' · '+item.waiting+' in analyse':''}</button>`).join(''));
 }
 $('#batchAdd').onsubmit=e=>{
  e.preventDefault();const input=e.target.querySelector('input'),name=channel(input.value);
  if(!name)return note('Gebruik een Twitch-naam of een kanaallink.');
  favorites.add(name);picked.add(name);input.value='';note('');persist();draw();
 };
 $('#batch').addEventListener('change',e=>{
  if(e.target.dataset.side){try{localStorage.setItem(sideKey(e.target.dataset.side),e.target.value)}catch{status('Camerakeuze kon niet worden opgeslagen.')}}
  const id=e.target.dataset.pick;
  if(id){const set=e.target.closest('#batchLive')?picked:files;e.target.checked?set.add(id):set.delete(id)}
  draw();
 });
 $('#batchSearch').oninput=draw;
 $('#batchLive').onclick=e=>{const name=e.target.dataset.forget;if(name){favorites.delete(name);picked.delete(name);persist();draw()}};
 $('#batchRun').onclick=async()=>{
  if(busy)return;
  const opts={humorOnly:$('#humorOnly').value==='funny',storyMix:$('#humorOnly').value==='mixed',preset:$('#batchPreset').value,range:$('#batchRange').value,language:'auto',asr:true,style:'bold'};
  const minutes=Number($('#batchMinutes').value),selection=$('#batchCount').value;
  busy=true;draw();note('Bronnen toevoegen…');
  const errors=[];let ok=0;
  try{
   for(const key of [...files]){
    try{
     await post('/api/sources/'+key+'/analyze',{...opts,selection});
     files.delete(key);ok++;
    }catch(error){errors.push(source(key)?.name+' · '+error.message)}
   }
   if(picked.size&&!errors.length)window.liveChannels.prefill([...picked],minutes,{...opts,selection});
  }finally{busy=false;draw();note([ok?'Gestart voor '+ok+' bronnen.':'',...errors].join(' '))}
 };
 function refresh(){
  if(!state?.sources)return;
  if(location.hash==='#batch')return draw();
  if(!['','#home','#queue'].includes(location.hash))return;
  // Share the archive read with the history view. No new polling loop.
  if(state.radar?.active&&state.radar.results?.some(r=>r.mode==='full')||
     state.jobs.some(j=>j.archiveVersion&&['queued','running','paused'].includes(j.status))){
   void history(archiveKey());
  }else if(historyKey){
   ++updates;historyKey='';showTotals([]);
  }
 }
 window.addEventListener('cv-state',refresh);
 window.addEventListener('hashchange',refresh);
})();
