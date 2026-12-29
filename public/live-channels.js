(()=>{
 'use strict';
 const el=id=>document.getElementById(id);
 function durationLabel(seconds){
  const n=Math.round(seconds),h=Math.floor(n/3600),m=Math.floor(n/60)%60,s=n%60;
  return [h&&h+' u',m&&m+' min',s&&s+' s'].filter(Boolean).join(' ')||'0 s';
 }
 function scanStatus(c,m=c){
  const details=[];
  const state=c.state??c.status,gaps=m.connectionGaps;
  const captured=m.capturedSeconds;
  if(Number.isFinite(captured)&&captured>0)details.push(durationLabel(captured)+' beeld ontvangen');
  if(gaps?.count>0&&gaps.seconds>0){
   details.push('Opname eerder '+gaps.count+'× onderbroken (ca. '+durationLabel(gaps.seconds)+')');
   if(gaps.sourceSeconds>0)details.push('Sprong in de brontijd van '+durationLabel(gaps.sourceSeconds));
   if((gaps.sourceSeconds||0)<gaps.seconds)details.push('Beeldverlies bij opnieuw verbinden onbekend');
  }
  if(state==='offline'||state==='upcoming')return details;
  const lag=Number.isFinite(captured)&&Number.isFinite(m.analyzedSeconds)?captured-m.analyzedSeconds:c.lag??m.analysisLagSeconds;
  if(state==='live'&&Number.isFinite(lag))details.push('Analyse '+Math.max(0,Math.round(lag))+' s achter');
  const backlog=Math.round(m.deferredSeconds??c.backlog??0);
  const recovered=Math.round(m.recoveredSeconds??c.recovered??0);
  const missed=Math.round(m.missedSeconds??c.skipped??m.skippedSeconds??0)-backlog;
  if(backlog>0){
   const resume={gaming:'na gamemodus',eco:'na spaarstand',analysis:'zodra de analyseplek vrij is',pressure:'zodra je pc ruimte heeft'};
   const when=resume[m.deferredReason??c.deferredReason];
   details.push(backlog+' s bewaard · '+(when?'analyse '+when:'wacht op analyse'));
  }
  if(missed>0)details.push(missed+' s niet geanalyseerd');
  if(recovered>0)details.push(recovered+' s ingehaald');
  return details;
 }
 const field=el('liveUrl'),duration=el('minutes'),custom=el('customMinutes'),note=el('channelNote5');
 const endpoint='/api/live-five',draft='clipverse.live.draft';
 const words={offline:'Offline',upcoming:'Gepland · wacht tot de uitzending begint',waiting:'Wacht op opnameplek · limiet bereikt',connecting:'Verbinden',live:'Neemt op',error:'Controle mislukt · probeert opnieuw',reconnecting:'Opnieuw verbinden',paused:'Gepauzeerd',stopping:'Stopt',failed:'Opname mislukt',checking:'Controleren'};
 let group,version=0,submitting=false,previousOptions=null,displayedRun=null,displayedUntil=0,reviewTiming=false;
 let reading,lastGood=null,failures=0,retryAt=0,ageTimer,recoveredUntil=0;
 const observed=new Map();
 const errors={CLIPVERSE_ACCESS:'Geen toegang tot deze stream',CLIPVERSE_TIMEOUT:'Bron reageert te laat',CLIPVERSE_RATE:'Te veel controles bij de bron',CLIPVERSE_NETWORK:'Verbinding mislukt'};
 const active=()=>group?.until>Date.now();
 function groupTiming(){
  if(!group||failures||Date.now()-lastGood>20000)return {unknown:true};
  if(!active())return {};
  const end=group.untilShutdown?'tot je de studio afsluit of de pc uitgaat':'tot '+new Date(group.until).toLocaleString('nl-NL',{dateStyle:'short',timeStyle:'short'});
  return {end,run:group.run,until:group.until};
 }
 function requestedDuration(){
  if(duration.value==='session')return 'tot je de studio afsluit of de pc uitgaat';
  if(duration.value==='')return 'tot handmatig stoppen';
  const minutes=duration.value==='custom'?Number(custom.value):Number(duration.value);
  return minutes===1?'1 minuut':minutes+' minuten';
 }
 const tokens=()=>field.value.trim().split(/[\s,;]+/).filter(Boolean);
 const isYoutube=()=>/^(?:https?:\/\/)?(?:(?:www|m)\.)?(?:youtube\.com|youtu\.be)\//i.test(field.value.trim());
 const vod=()=>/^(?:https?:\/\/)?(?:(?:www|m)\.)?twitch\.tv\/videos\/\d+\/?(?:[?#]\S*)?$/i.test(field.value.trim());
 const link=value=>/^https?:\/\//i.test(value)?value:'https://'+value;
 function save(){
  try{
   if(field.value.trim())sessionStorage.setItem(draft,JSON.stringify([field.value,duration.value,custom.value]));
   else sessionStorage.removeItem(draft);
  }catch{}
 }
 function choice(){
  const recording=vod(),youtube=isYoutube(),adding=active()&&!youtube&&!recording;
  const timing=groupTiming();
  if(displayedRun&&!adding&&!recording&&!youtube&&field.value.trim())reviewTiming=true;
  displayedRun=adding?group.run:null;
  displayedUntil=adding?group.until:0;
  duration.querySelector('[value="session"]').disabled=youtube;
  if(youtube&&duration.value==='session')duration.value='240';
  duration.disabled=duration.parentElement.hidden=recording||adding;
  custom.disabled=el('customDuration').hidden=duration.disabled||duration.value!=='custom';
  el('start5').textContent=recording?'Opname openen':adding?'Toevoegen aan groep':'Volgen';
  el('channelHint5').textContent=recording?'Deze link is een opname. Kies welk deel je wilt analyseren.':
   !youtube&&timing.unknown?'De groepsduur wordt voor het toevoegen gecontroleerd.':
   adding?'De huidige groep loopt '+timing.end+'. De gekozen duur ('+requestedDuration()+') geldt alleen voor een nieuwe sessie. De groepsinstellingen blijven gelijk.':
   youtube?'Je volgt deze YouTube-link apart van de Twitch-groep.':
   duration.value==='session'?'De groep loopt door bij een update. Bij afsluiten van de studio of de pc stopt de groep.':
   duration.value===''?'Eén kanaal blijft op je volglijst staan tot je het stopt.':'Scheid Twitch-namen met een komma of plak één YouTube-link.';
 }
 function open(){
  el('groupFields52').hidden=false;
  el('openChannel5').setAttribute('aria-expanded','true');
  field.focus();
 }
 function prefill(value,minutes,options){
  location.hash='live';
  reviewTiming=false;
  note.textContent='';
  previousOptions=options||null;
  field.value=Array.isArray(value)?value.join(', '):value;
  if(minutes!==undefined){
   duration.value=minutes==null?'':String(minutes);
   if(minutes!=null&&!duration.value){duration.value='custom';custom.value=String(minutes)}
  }
  choice();save();requestAnimationFrame(open);
 }
 function append(values){
  if(!Array.isArray(values)||!values.length){note.textContent='Geen kanalen gevonden.';return}
  field.value=[...new Set([...tokens(),...values])].join(', ');
  previousOptions=null;note.textContent='';choice();save();open();
 }
 // A successful summary is not evidence that the video is still advancing.
 // Older servers only expose the cumulative length, so compare two readings.
 function withEvidence(channel,monitor,now){
  if(channel.state!=='live')return channel;
  const pending={...channel,state:'checking',reason:'Opname nog niet bevestigd'};
  if(!monitor?.active||monitor.status!=='live')return pending;
  if(monitor.detail?.startsWith('Opname klaar.'))return {...pending,reason:'Laatste clips monteren'};
  const old=observed.get(monitor.id);
  const same=old&&old.capture===monitor.captureId&&old.started===monitor.startedAt&&old.statusAt===monitor.updated;
  const advanced=same&&monitor.capturedSeconds>old?.seconds;
  const at=monitor.lastSegmentAt??(advanced?now:same?old?.at:null);
  observed.set(monitor.id,{capture:monitor.captureId,started:monitor.startedAt,statusAt:monitor.updated,seconds:monitor.capturedSeconds,at});
  const age=now-at;
  // Fast captures use 10 s segments and standard ones 30 s. Allow two
  // intervals and an extra status round trip before withdrawing the label.
  const maxAge=monitor.options?.fastLive?30000:70000;
  if(Number.isFinite(at)&&age>=0&&age<=maxAge)return channel;
  return Number.isFinite(at)?{...pending,reason:'Geen recent beeld bevestigd'}:pending;
 }
 // History, individual sessions and group aliases use the same physical
 // monitor. Keep the rendered measurements in the card's refresh key.
 function monitorView(channel,monitor,now=Date.now()){
  // The group and studio snapshots can arrive in either order. An older
  // alias must never display evidence from a different broadcast.
  const broadcast=monitor?.meta?.broadcastId;
  if(channel.shared&&channel.broadcastId&&broadcast&&String(channel.broadcastId)!==String(broadcast))
   return {...channel,state:'checking',reason:'Gedeelde uitzending controleren',scans:null,processing:null,measurements:[]};
  const row=withEvidence(channel,monitor,now);
  return {...row,scans:monitor?.scans??row.scans,processing:monitor?.processing||row.processing,
   measurements:scanStatus(row,monitor)};
 }
 function render(s){
  group=s;
  const on=active(),manual=s.manual||[],channels=on?s.channels:[];
  const monitors=new Map((typeof state!=='undefined'&&state?.monitors||[]).map(m=>[m.id,m]));
  const now=Date.now();
  for(const id of observed.keys())if(monitors.get(id)?.status!=='live')observed.delete(id);
  const rows=[...channels,...manual].map(c=>monitorView(c,monitors.get(c.monitorId),now));
  const recording=new Set(rows.filter(c=>c.state==='live').map(c=>c.monitorId)).size;
  const waiting=rows.filter(c=>c.state==='waiting').length;
  const total=channels.length+manual.length;
  const pending=recording<s.recording;
  const report=total+' gevolgd · '+recording+(pending?(recording===1?' opname':' opnames')+' bevestigd · controle loopt':' in opname')+(waiting?' · '+waiting+' wachten':'');
  el('liveCount52').textContent=report;
  if(el('liveHomeCount'))el('liveHomeCount').textContent=total?report:'Kies je streamers';
  el('liveShortcut')?.classList.toggle('watching',recording>0);
  el('previous5').hidden=on||!s.names.length;
  el('previous5').textContent=s.run===undefined?'Suggesties':'Vorige groep';
  el('stop5').hidden=!on;
  const restored=now<recoveredUntil?'Livestatus hersteld. ':'';
  const timing=on?(s.untilShutdown?'Actief tot je de studio of pc afsluit':'Groep tot '+new Date(s.until).toLocaleString('nl-NL',{dateStyle:'short',timeStyle:'short'}))+' · ':'';
  el('status5').textContent=restored+(!total?'Geen kanalen gevolgd. ':'')+timing+'Maximaal '+s.limit+' gelijktijdige opnames';
  choice();
  const network=s.network;
  el('liveNetwork5').hidden=!network;
  if(network){
   const mode=el('liveGaming5');
   mode.setAttribute('aria-pressed',String(network.gamingMode));
   mode.textContent=network.gamingMode?'Gamemodus aan':'Gamemodus uit';
   const mbps=n=>Number.isFinite(n)?n.toLocaleString('nl-NL',{maximumFractionDigits:1})+' Mbps':'–';
   el('liveBandwidth5').textContent='Media ontvangen ≈ '+mbps(network.receiveMbps)+' · limiet '+mbps(network.limitMbps)+(network.reason?' · '+network.reason:'');
  }
  const box=el('channels5'),focused=document.activeElement?.dataset?.removeChannel;
  const key=JSON.stringify([s.run,rows]);
  if(box.dataset.key===key)return s;
  const cards=rows.map(c=>{
   const card=document.createElement('article'),name=document.createElement('strong'),status=document.createElement('span');
   card.className='channel52';card.dataset.state=c.state||'checking';card.dataset.name=c.name;card.tabIndex=-1;
   name.textContent=c.name;
   const details=[c.state==='waiting'&&c.waitReason?'Wacht op opnameplek · '+c.waitReason:words[c.state]||'Controleren'];
   if(c.state==='error'&&c.retryAt){
    details[0]=errors[c.failure]||'Controle mislukt';
    details.push(c.retryAt>Date.now()?'opnieuw vanaf '+new Date(c.retryAt).toLocaleTimeString('nl-NL',{timeStyle:'short'}):'wacht op nieuwe controle');
   }
   if(c.shared)details.push('gedeelde uitzending');
   else if(c.manual)details.push('losse sessie');
   if(c.processing)details.push(c.processing);
   if(c.scans)details.push(c.scans+' scans');
   if(c.reason)details.push(c.reason);
   details.push(...c.measurements);
   status.textContent=details.join(' · ');card.append(name,status);
   const button=document.createElement('button');button.type='button';
   if(c.url&&c.state==='waiting'){
    button.textContent='Uit wachtrij';
    button.onclick=async()=>{
     button.disabled=true;
     try{await post('/api/monitors/'+c.monitorId+'/stop',{});await refresh({afterWrite:true});note.textContent='Sessie gestopt.'}
     catch(e){note.textContent=e.message}
     finally{button.disabled=false}
    };
   }else if(c.url){
    button.textContent='Sessies bekijken';
    button.onclick=()=>{el('liveHistory5').open=true;el('liveHistory5').scrollIntoView()};
   }else{
    button.dataset.removeChannel=c.name;
    button.textContent=c.manual?'Uit groep · losse sessie blijft':'Uit groep';
    button.setAttribute('aria-label',c.name+' uit groep halen');
    button.onclick=()=>change(button,{remove:true,names:[c.name],run:s.run});
   }
   card.append(button);return card;
  });
  box.replaceChildren(...cards);box.dataset.key=key;
  if(focused)cards.find(card=>card.dataset.name===focused)?.querySelector('button').focus({preventScroll:true});
  return s;
 }
 function accept(s){
  window.clearInterval?.(ageTimer);
  if(group&&field.value.trim()&&!isYoutube()&&!vod()&&
     (displayedRun!==(s.until>Date.now()?s.run:null)||displayedUntil!==(s.until>Date.now()?s.until:0)))reviewTiming=true;
  lastGood=Date.now();
  if(failures)recoveredUntil=lastGood+12000;
  failures=0;retryAt=0;
  return render(s);
 }
 function stale(problem){
  const status=problem.request?.status;
  failures++;
  const wait=window.clipQueue?.delay(failures,status);
  retryAt=wait===null?Infinity:Date.now()+(wait??8000);
  el('liveCount52').textContent='Opnamestatus onbekend';
  if(el('liveHomeCount'))el('liveHomeCount').textContent='Livestatus onbekend';
  el('liveShortcut')?.classList.toggle('watching',false);
  el('liveNetwork5').hidden=true;
  const box=el('channels5');
  delete box.dataset.key;
  for(const card of box.children){
   if(card.dataset.stale)continue;
   card.dataset.stale='true';
   card.dataset.state='checking';
   const label=card.querySelector('span'),previous=document.createElement('small');
   previous.textContent='Laatst bekend · '+label.textContent.replace(/^Neemt op\b/,'Opname bevestigd');
   label.textContent='Status onbekend';
   label.append(document.createElement('br'),previous);
  }
  const message=el('status5'),age=document.createElement('span'),retry=document.createElement('button');
  age.setAttribute('aria-live','off');
  retry.type='button';retry.textContent='Opnieuw controleren';
  retry.onclick=async()=>{
   retry.disabled=true;
   try{await refresh()}catch(e){if(!e.liveRead)error(e)}
   finally{retry.disabled=false}
  };
  const reason=[401,403].includes(status)?'Geen toegang tot de livestatus.':'Livestatus tijdelijk niet bereikbaar.';
  function showAge(){
   age.textContent=lastGood==null?'Nog geen status ontvangen.':'Laatste controle '+Math.max(0,Math.floor((Date.now()-lastGood)/1000))+' s geleden.';
  }
  window.clearInterval?.(ageTimer);showAge();
  if(lastGood!=null)ageTimer=window.setInterval?.(showAge,1000);
  const expanded=message.querySelector('details')?.open;
  message.replaceChildren(reason+' ',age,' ',retry);
  if(problem.request&&window.clipQueue){
   const details=document.createElement('details'),summary=document.createElement('summary');
   details.open=!!expanded;
   summary.textContent='Verbindingsgegevens';
   details.append(summary,window.clipQueue.diagnostic(problem.request));message.append(details);
  }
 }
 // A response can be valid JSON and still omit a counter or a channel.
 // Do not discard the last usable snapshot until all membership agrees.
 function validSnapshot(s){
  const named=value=>typeof value==='string'&&value.trim().length>0;
  return Array.isArray(s?.channels)&&Array.isArray(s.names)&&s.names.length===s.channels.length&&
   Number.isSafeInteger(s.recording)&&s.recording>=0&&Number.isSafeInteger(s.limit)&&s.limit>=0&&
   Number.isFinite(s.until)&&s.until>=0&&new Set(s.names).size===s.names.length&&
   s.names.every((name,i)=>named(name)&&s.channels[i]?.name===name)&&
   (s.manual==null||Array.isArray(s.manual)&&s.manual.every(row=>named(row?.name)));
 }
 async function read(){
  const current=++version;
  let s;
  try{
   s=await api(endpoint,{cache:'no-store',signal:globalThis.AbortSignal?.timeout(7000)});
   if(!validSnapshot(s))
    throw Error('Livestatus is onvolledig.');
  }catch(problem){
   if(current!==version)return group;
   problem.liveRead=true;stale(problem);throw problem;
  }
  return current===version?accept(s):group;
 }
 async function refresh({background=false,afterWrite=false}={}){
  if(background&&Date.now()<retryAt)return null;
  if(afterWrite&&reading){++version;await reading.catch(()=>{});}
  if(!reading)reading=read().finally(()=>{reading=null});
  try{return await reading}
  catch(e){if(background&&e.liveRead)return null;throw e}
 }
 async function update(body){
  const s=await post(endpoint,body);
  ++version;
  if(!validSnapshot(s)){
   const problem=Error('Onvolledige bevestiging. Controleer de groep voordat je het opnieuw probeert.');
   stale(problem);
   throw problem;
  }
  return accept(s);
 }
 async function change(button,body){
  button.disabled=true;
  try{await update(body);note.textContent=body.stop?'Groep gestopt.':'Kanaal uit de groep gehaald.'}
  catch(e){note.textContent=e.message}
  finally{button.disabled=false}
 }
 function duplicate(name){
  note.textContent='Je volgt '+name+' al. ';
  const jump=document.createElement('button');jump.type='button';jump.textContent='Ga naar kanaal';
  jump.onclick=()=>Array.from(el('channels5').children).find(card=>card.dataset.name===name)?.focus();
  note.append(jump);
 }
 async function start(options){
  if(submitting)return;
  submitting=true;
  note.textContent='Controleren…';
  const original=field.value,value=original.trim(),names=tokens(),youtube=isYoutube(),selected=duration.value;
  const expectedRun=displayedRun,expectedUntil=displayedUntil;
  const unknown=groupTiming().unknown;
  const minutes=selected==='custom'?Number(custom.value):Number(selected)||null;
  try{
   if(vod()){
    if(window.archivePicker?.prefill){
     await window.archivePicker.prefill(link(value));
     note.textContent='Opname geopend bij Twitch-archief.';
    }else{
     if(el('url').value&&el('url').value!==link(value))throw Error('Er staat al een andere link bij Clip maken. Rond die eerst af of wis de link.');
     location.hash='create';el('url').value=link(value);el('url').dispatchEvent(new Event('input'));
     note.textContent='Opname geopend bij Clip maken.';
    }
   }else{
    if(unknown)await refresh();
    if(!youtube&&(reviewTiming||unknown&&active()||expectedRun!==(active()?group.run:null)||expectedUntil!==(active()?group.until:0))){
     reviewTiming=false;
     choice();
     note.textContent='Controleer de actuele groepsduur en klik opnieuw om te bevestigen.';
     return;
    }
    if(youtube||(!active()&&selected==='')){
     if(names.length!==1)throw Error('Voeg één kanaal tegelijk toe of kies een vaste groepsduur.');
     const url=youtube||value.includes('/')?link(value):'https://www.twitch.tv/'+value.replace(/^@/,'');
     if(!youtube&&!/^(?:https?:\/\/)?(?:(?:www|m)\.)?twitch\.tv\/[a-z0-9_]{2,25}(?:\/(?:videos|about|schedule))?\/?(?:[?#]\S*)?$/i.test(url))throw Error('Gebruik een Twitch-kanaal of YouTube-link.');
     const monitor=await post('/api/monitors',{...(previousOptions||options),url,minutes});
     note.textContent=monitor.status==='waiting'?monitor.detail:'Losse sessie toegevoegd.';
     await refresh({afterWrite:true}).catch(()=>{note.textContent='Sessie toegevoegd. De status wordt straks vernieuwd.'});
    }else{
     const s=await update(active()?{add:true,run:group.run,names}:{names,minutes,untilShutdown:selected==='session',options:previousOptions});
     if(s.duplicates?.length&&!s.added.length)duplicate(s.duplicates[0]);
     else note.textContent=s.added?s.added.length+' toegevoegd.'+(s.duplicates.length?' Al gevolgd: '+s.duplicates.join(', '):''):'Groep gestart.';
    }
   }
   if(field.value===original){field.value='';previousOptions=null;reviewTiming=false;choice();save()}
  }catch(e){
   // A failed duration check happens before any submission. Keep its outcome
   // distinct from a write whose confirmation was lost.
   note.textContent=e.liveRead?'Nog niet toegevoegd. Controleer de duur en probeer opnieuw.':e.message;
   throw e;
  }
  finally{submitting=false}
 }
 field.oninput=()=>{previousOptions=null;if(!field.value.trim())reviewTiming=false;choice();save()};
 duration.onchange=()=>{choice();save()};
 custom.oninput=save;
 el('openChannel5').onclick=open;
 el('pick5').onclick=()=>{try{append(JSON.parse(localStorage.getItem('cv.twitch.channels')||'[]'))}catch{note.textContent='Favorieten konden niet worden gelezen.'}};
 el('previous5').onclick=()=>append(group?.names);
 el('liveGaming5').onclick=async()=>{
  const button=el('liveGaming5');
  button.disabled=true;
  try{
   const gamingMode=!group.network.gamingMode;
   await api('/api/settings',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({gamingMode})});
   await refresh({afterWrite:true});
  }catch(e){note.textContent=e.message}
  finally{button.disabled=false}
 };
 el('stop5').onclick=()=>change(el('stop5'),{stop:true,run:group.run});
 try{
  const saved=JSON.parse(sessionStorage.getItem(draft));
  if(Array.isArray(saved))[field.value,duration.value,custom.value]=saved;
 }catch{}
 choice();
 window.addEventListener?.('cv-state',()=>{
  if(group&&!failures&&Date.now()-lastGood<=20000)render(group);
 });
 document.addEventListener?.('visibilitychange',()=>{
  if(document.hidden||lastGood==null||Date.now()-lastGood<=20000)return;
  if(!failures)stale(Error('Verouderde status'));
  if(retryAt!==Infinity)refresh().catch(e=>{if(!e.liveRead)error(e)});
 });
 window.addEventListener?.('online',()=>{
  if(failures&&retryAt!==Infinity&&!document.hidden)refresh().catch(e=>{if(!e.liveRead)error(e)});
 });
 window.liveChannels={refresh,start,prefill,groupTiming,scanStatus,monitorView};
})();
