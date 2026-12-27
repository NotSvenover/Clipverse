(()=>{
 'use strict';
 const stamp=t=>{
  const ms=Math.round(1000*t);
  return [Math.floor(ms/3600000),Math.floor(ms/60000)%60,Math.floor(ms/1000)%60].map(n=>String(n).padStart(2,'0')).join(':')+
   '.'+String(ms%1000).padStart(3,'0');
 };
 // Match in the source clock, even after a user has trimmed, extended or
 // split the draft. Frames outside matched material have no reference.
 function referenceAt(t,spans){
  const span=spans.find(({selected:s})=>t>=s.start&&t<s.end);
  if(!span)return null;
  const {start,end,selected:s}=span;
  return start+(t-s.start)*(end-start)/(s.end-s.start);
 }
 function timeline(clip,source){
  const {spans,source:original}=clip.remake;
  if(clip.sourceId===original.id)return spans;
  // Live-context copies have a different file clock. Keep evidence in the
  // original clock and move only the playback mapping.
  if(!clip.extendedFrom||!Number.isFinite(source?.liveWindow?.start))return [];
  const shift=original.origin-source.liveWindow.start;
  return spans.map(s=>({...s,selected:{...s.selected,start:s.selected.start+shift,end:s.selected.end+shift}}));
 }
 function missingReason(span){
  if(span.unverified?.reason==='no-local-anchor'){
   const ms=Math.round(1000*(span.end-span.start));
   return 'Dit stukje van '+ms+' ms is niet bevestigd. Het herkende geluid valt erbuiten. Vergelijk met een langer fragment of kies een andere opname.';
  }
  return 'Geen betrouwbare overeenkomst. Controleer het zoekgebied of kies een andere opname.';
 }
 function driftNote(option){
  const n=option.soundDriftMs;
  return Number.isSafeInteger(n)&&n>0?'De timing van het geluid varieert hier '+n+' ms. Beluister het begin én het einde van dit deel.':'';
 }
 function choices(sources){
  return sources.filter(s=>s.media&&!s.missing&&!s.temporary&&!s.mineHidden&&!s.trashedAt);
 }
 if(typeof module==='object'){module.exports={stamp,referenceAt,timeline,missingReason,driftNote,choices};return;}
 const modal=document.createElement('dialog');
 modal.id='cvRemake';
 modal.setAttribute('aria-labelledby','remakeHeading');
 modal.innerHTML=`<div class="rmHead"><h2 id="remakeHeading">Maak eigen versie</h2>
  <button type="button" class="rmClose">Sluiten</button></div><div class="rmContent"></div>
  <p class="rmStatus" role="status"></p>`;
 document.body.append(modal);
 const find=q=>modal.querySelector(q);
 const body=find('.rmContent'),status=find('.rmStatus');
 const editor=window.cvEditor;
 let session,stopPreview;
 // Keep only local video IDs while this page is open. Never carry consent between comparisons.
 let pair={};
 function reset(){
  stopPreview?.();stopPreview=null;
  session?.abort();session=new AbortController();
  for(const node of body.querySelectorAll('video')){
   node.dataset.loadId='';node.onerror=null;node.onloadedmetadata=null;
   node.pause();node.removeAttribute('src');node.load();
  }
  body.replaceChildren();status.textContent='';modal.scrollTop=0;
  return session.signal;
 }
 function show(title){
  find('h2').textContent=title;
  if(!modal.open)modal.showModal();
  return reset();
 }
 modal.addEventListener('close',reset);
 find('.rmClose').onclick=()=>modal.close();
 const rowLabel=(t,u)=>stamp(t)+' – '+stamp(u);
 const controls=`<input type="range" class="rmSeek" aria-label="Positie in de vergelijking" min="0" max="1" value="0" step="0.01">
  <div class="rmBar"><button type="button" class="rmPlay">Afspelen</button>
  <button type="button" class="rmLarge">Volledig scherm</button><output></output></div>`;
 const refPanel=`<figure><figcaption>Voorbeeld · stil</figcaption><video class="rmReference" playsinline muted preload="metadata"></video></figure>`;
 const credit=asset=>`<p><b>${esc(asset.credit)}</b> · ${asset.url?`<a href="${esc(asset.url)}" target="_blank" rel="noopener noreferrer">Bronlink</a>`:esc(asset.name)}
  <br>${esc(asset.permission)}${asset.originMethod==='entered'?`<br>Ingevulde begintijd · ${stamp(asset.origin)}`:''}</p>`;
 function loadVideo(node,asset){
  const item=source(asset.id);
  if(!item||item.missing){status.textContent='Een bron ontbreekt. Koppel het originele bestand opnieuw.';return;}
  playSource(node,item,status);
 }
 const showError=problem=>{status.textContent=problem.message;status.scrollIntoView({block:'nearest'});};
 function inputPart(role,label,help,sourceId=''){
  const rows=choices(state.sources);
  const selected=rows.find(s=>s.id===sourceId);
  return `<fieldset data-role="${role}"><legend>${label}</legend>
   <label>Lokaal bestand<select name="id"><option value="">Kies een opgeslagen video</option>
    ${rows.map(s=>`<option value="${esc(s.id)}" ${selected===s?'selected':''}>${esc(s.name)} · ${stamp(s.media.duration)}</option>`).join('')}</select></label>
   <details><summary>Of kies een bestand vanaf je computer</summary>
    <label>Video<input type="file" name="video" accept="video/*"></label></details>
   ${role==='reference'?`<label>TikTok-link (optioneel)<input type="url" name="url" placeholder="https://www.tiktok.com/…"></label>
    <small>De link zoekt alleen in je eigen bestanden.</small>`:
    `<label>Zoek vanaf seconde (optioneel)<input type="number" min="0" step="any" name="from" placeholder="Automatisch"></label>
    <small>Maximaal 5 minuten per keer. Bij lange opnames helpt een begintijd.</small>
    <details><summary>Bronlink en tijd in de uitzending</summary>
    <label>Oorspronkelijke opname<input type="url" name="url" placeholder="Twitch, YouTube of Kick"></label>
    <label>Begin van dit bestand in de uitzending (seconden)<input type="number" min="0" step="any" name="origin" placeholder="Bijvoorbeeld 3600"></label>
    <small>Alleen voor de bronvermelding. De vergelijking gebruikt de tijd in je bestand.</small></details>`}
   <label>Bronvermelding<input name="credit" required maxlength="160" placeholder="Maker of rechthebbende" value="${esc(selected?.creator)}"></label>
   <label>Bewijs van toestemming<input name="permission" required maxlength="500" placeholder="Bijv. eigen opname of licentie en datum"></label>
   <label class="rmCheck"><input name="authorized" type="checkbox" required>${help}</label>
  </fieldset>`;
 }
 async function resolveAsset(field,signal){
  const val=name=>field.querySelector('[name="'+name+'"]');
  const data={id:val('id').value,credit:val('credit').value.trim(),permission:val('permission').value.trim(),
   authorized:val('authorized').checked,url:val('url')?.value.trim()||''};
  if(Number.isFinite(val('origin')?.valueAsNumber))data.origin=val('origin').valueAsNumber;
  const file=val('video').files[0];
  if(file){
   status.textContent='Lokaal opslaan · '+file.name;
   const form=new FormData();
   form.append('video',file);form.append('reuse','yes');
   // Comparing a reference does not authorize editing it.
   if(field.dataset.role==='source')form.append('authorized','yes');
   const result=await api('/api/sources',{method:'POST',body:form,signal});
   data.id=result.id;
   val('id').add(new Option(file.name,result.id,true,true));val('video').value='';
  }
  return data;
 }
 async function picker(sourceId){
  const signal=show('Maak eigen versie');
  if(!state){
   try{await freshState();}catch(e){if(!signal.aborted)showError(e);return;}
   if(signal.aborted)return;
  }
  if(signal.aborted)return;
  if(sourceId)pair={source:sourceId};
  const resuming=!sourceId&&Object.values(pair).some(id=>id&&choices(state.sources).some(s=>s.id===id));
  body.innerHTML=`<p>Zoek dezelfde scène in een originele opname. Alleen die opname komt in je concept.</p>
   ${resuming?'<div class="rmBar rmLast"><span>Je eerdere videokeuze staat klaar.</span><button type="button" class="rmClear">Wis keuze</button></div>':''}
   <div class="rmRecent"></div><form><div class="rmPair">
   ${inputPart('reference','1 · Voorbeeld','Ik mag dit voorbeeld lokaal bewaren en vergelijken.',pair.reference)}
   ${inputPart('source','2 · Originele opname','Ik mag dit beeld en het geluid lokaal bewaren en bewerken.',pair.source)}
   </div><button class="primary" type="submit">Zoek dezelfde scène</button></form>`;
  if(resuming)find('.rmClear').onclick=()=>{
   pair={};
   picker();
   find('select')?.focus();
  };
  for(const field of body.querySelectorAll('fieldset')){
   const select=field.querySelector('select'),file=field.querySelector('[type=file]');
   pair[field.dataset.role]=select.value;
   const clear=()=>{
    pair[field.dataset.role]=select.value;
    find('.rmLast')?.remove();
    const from=field.querySelector('[name=from]');
    if(from)from.value='';
    field.querySelector('[name=credit]').value=source(select.value)?.creator||'';
    field.querySelector('[name=authorized]').checked=false;
    field.querySelector('[name=permission]').value='';
    field.querySelector('[name=url]').value='';
    const origin=field.querySelector('[name=origin]');
    if(origin)origin.value='';
   };
   select.onchange=()=>{file.value='';clear();};
   file.onchange=()=>{if(file.files.length){select.value='';clear();}};
  }
  const form=find('form');
  form.onsubmit=async event=>{
   event.preventDefault();
   const fields=[...form.querySelectorAll('fieldset')],button=find('[type=submit]');
   if(fields.some(f=>!f.querySelector('select').value&&!f.querySelector('[type=file]').files.length&&
     !(f.dataset.role==='reference'&&f.querySelector('[name=url]')?.value))){
    status.textContent='Kies een voorbeeld en de originele opname.';return;
   }
   button.disabled=true;fields.forEach(f=>{f.disabled=true;});
   try{
    const reference=await resolveAsset(fields[0],signal),source=await resolveAsset(fields[1],signal);
    const from=find('[name=from]').valueAsNumber;
    status.textContent='Geluid, beeld en beschikbare tekst vergelijken…';
    const report=await post('/api/remake/match',{reference,source,from:Number.isFinite(from)?from:null},signal);
    if(!signal.aborted)await freshState();
    if(!signal.aborted){pair={};review(report);}
   }catch(e){if(!signal.aborted)showError(e);}
   finally{button.disabled=false;fields.forEach(f=>{f.disabled=false;});}
  };
  try{
   const list=await api('/api/remake/recent',{signal});
   if(signal.aborted||!list.length)return;
   find('.rmRecent').innerHTML=`<details><summary>Eerdere vergelijkingen (${list.length})</summary>
    ${list.map((r,i)=>`<button type="button" data-report="${i}">${esc(r.reference.name)} · ${esc(r.source.name)} · ${esc(when(r.created))}</button>`).join('')}</details>`;
   find('.rmRecent').onclick=e=>{const b=e.target.closest('button[data-report]');if(b)review(list[+b.dataset.report]);};
  }catch(e){if(!signal.aborted)status.textContent='Eerdere vergelijkingen tijdelijk niet beschikbaar.';}
 }
 function playback(original,reference,position){
  let frame=0,ended=false;
  reference.muted=true;
  const button=find('.rmPlay'),output=find('output');
  const pause=()=>{original.pause();reference.pause();button.textContent='Afspelen';cancelAnimationFrame(frame);};
  const tick=()=>{
   if(ended)return;
   cancelAnimationFrame(frame);
   const at=position(original.currentTime);
   if(at===undefined){pause();return;}
   reference.style.visibility=at===null?'hidden':'visible';
   output.textContent=at===null?'Buiten het voorbeeld':stamp(at);
   if(at===null)reference.pause();
   else if(reference.readyState>=1){
    const drift=at-reference.currentTime;
    if(Math.abs(drift)>(original.paused ? .003 : .12)&&!reference.seeking)reference.currentTime=at;
    // Let the muted comparison settle after a cut without a fresh seek for
    // every decoded frame. The original, audible track keeps its own speed.
    const correction=original.paused?0:Math.min(.08,Math.max(-.08,drift*1.5));
    const rate=Math.max(.1,original.playbackRate+correction);
    if(Math.abs(rate-reference.playbackRate)>.015)reference.playbackRate=rate;
    if(!original.paused&&reference.paused&&!reference.ended)reference.play().catch(()=>{
     if(!original.paused&&!ended){pause();status.textContent='Het voorbeeld kan niet worden afgespeeld.';}
    });
   }
   if(!original.paused)frame=requestAnimationFrame(tick);
  };
  const seek=at=>{pause();original.currentTime=at;tick();};
  const play=async()=>{
   if(!original.paused)return pause();
   try{await original.play();if(!ended&&!original.paused){button.textContent='Pauzeren';tick();}}
   catch(e){if(!ended)showError(e);}
  };
  original.addEventListener('pause',pause);
  original.addEventListener('seeked',tick);
  original.addEventListener('loadeddata',tick);
  reference.onloadedmetadata=()=>{reference.playbackRate=original.playbackRate;tick();};
  button.onclick=play;
  find('.rmLarge').onclick=()=>find('.rmWatch').requestFullscreen?.().catch(showError);
  stopPreview=()=>{
   ended=true;pause();original.removeEventListener('pause',pause);original.removeEventListener('seeked',tick);
   original.removeEventListener('loadeddata',tick);reference.onerror=null;reference.onloadedmetadata=null;
  };
  return {seek,play,tick,button};
 }
 function choiceLabel(option,origin){
  const labels={dialogue:'tekst',sound:'geluid',image:'beeld'};
  const kinds=option.evidence.map(e=>labels[e.kind]).join(' + ');
  return rowLabel(option.start+origin,option.end+origin)+' · '+kinds+' · '+(option.confidence==='strong'?'sterk':'controleren');
 }
 function review(report){
  const signal=show('Controleer de gevonden scène');
  const {spans,source:src,reference,window:range,context,marks,inspection}=report;
  const blocked=spans.some(span=>!span.choices.length);
  const roles={setup:'Aanleiding',choice:'Keuze',stakes:'Inzet',turn:'Wending',response:'Reactie',closing:'Slot',
   question:'Vraag',decision:'Besluit','speaker-change':'Andere spreker','visual-change':'Beeldwisseling',attempt:'Poging'};
  const kinds={image:'beeld',sound:'geluid',dialogue:'tekst'};
  const conflict=spans.find(s=>s.conflict)?.conflict;
  const describe=c=>kinds[c.kind]+' op '+stamp(c.at+src.origin);
  body.innerHTML=`<div class="rmWatch"><div class="rmPair">${refPanel}
   <figure><figcaption>Originele opname · met geluid</figcaption><video class="rmOriginal" playsinline preload="metadata"></video></figure></div>
   ${controls}</div><details><summary>Bronnen en toestemming</summary>
   <div class="rmPair">${credit(reference)}${credit(src)}</div></details>
   <p>Controleer de aanleiding, de wending en het laatste antwoord. Let op wat er tijdens een stilte in beeld gebeurt.</p>
   ${context.speakers.length?`<p>Sprekers in de tekst · ${esc(context.speakers.join(', '))}</p>`:''}
   ${context.beats.length?`<p>Vermoedelijke momenten in het voorbeeld · ${context.beats.map(b=>
    esc(roles[b.role]||b.role)+' '+stamp(b.start)).join(' · ')}</p>`:''}
   ${conflict?`<p class="rmWarn">Tegenstrijdige aanwijzingen bij ${stamp(conflict.at)}. Gevonden ${describe(conflict.first)} en ${describe(conflict.other)}. Kies een andere opname.</p>`:''}
   ${marks.length?`<p class="rmWarn">Beeldcontrole vanaf ${stamp((inspection||range).start+src.origin)} · ${esc(marks.join(' '))}</p>`:''}
   <form>${spans.map((span,i)=>`<fieldset data-span="${i}"><legend>Deel ${i+1} · voorbeeld ${rowLabel(span.start,span.end)}</legend>
    ${span.choices.length?`<div class="rmCandidate"><label>Bronpositie${span.choices.length>1?' · meerdere mogelijkheden':''}
     <select>${span.choices.map((option,n)=>`<option value="${n}">${esc(choiceLabel(option,src.origin))}</option>`).join('')}</select></label>
     <button type="button">Bekijk dit deel</button></div><small class="rmEvidence"></small>
     <label class="rmNote">Waaraan herken je dit moment?<input maxlength="250"></label>
     <label class="rmCheck"><input type="checkbox" required>Ik herken dit deel in de originele opname.</label>`:
     '<p class="rmWarn">'+esc(missingReason(span))+'</p>'}
   </fieldset>`).join('')}
   ${blocked?'<p class="rmWarn">Er ontbreken delen. Het concept kan nog niet worden gemaakt.</p>':
    `${marks.length?'<label>Wat zag je bij de gemelde tijden?<input required maxlength="500" name="overlayReview"></label>':''}
    <label>Wat voeg je zelf toe?<textarea required maxlength="500" name="contribution" placeholder="Welke context, uitleg of reactie maakt dit je eigen verhaal?"></textarea></label>
    <label class="rmCheck"><input type="checkbox" required name="clean">Alle delen komen uit schoon origineel beeld, zonder ingebakken ondertitels, vreemde logo’s of zichtbare reparaties.</label>
    <button class="primary" type="submit">Open lokaal concept</button>`}
   <button type="button" class="rmRetry">Opnieuw vergelijken</button></form>`;
  const ref=find('.rmReference'),video=find('.rmOriginal');
  loadVideo(ref,reference);loadVideo(video,src);
  const rows=[...body.querySelectorAll('[data-span]')];
  const seek=find('.rmSeek');
  let current=spans.findIndex(s=>s.choices.length);
  const option=i=>spans[i]?.choices[Number(rows[i].querySelector('select')?.value)];
  const player=playback(video,ref,t=>{
   const s=option(current);
   if(!s)return undefined;
   seek.max=s.end-s.start;seek.value=Math.max(0,t-s.start);
   if(t>=s.end)return undefined;
   const span=spans[current];
   return span.start+Math.max(0,t-s.start)*(span.end-span.start)/(s.end-s.start);
  });
  seek.oninput=()=>player.seek(option(current).start+Number(seek.value));
  if(current<0){player.button.disabled=true;seek.disabled=true;video.controls=true;ref.controls=true;}
  else {
   video.onloadedmetadata=()=>player.seek(option(current).start);
   if(video.readyState>=1)player.seek(option(current).start);
  }
  player.button.onclick=()=>{
   const s=option(current);
   if(s&&video.currentTime>=s.end)player.seek(s.start);
   return player.play();
  };
  rows.forEach((row,i)=>{
   const span=spans[i],select=row.querySelector('select');
   if(!select)return;
   function render(){
    const selected=option(i),note=row.querySelector('.rmNote'),input=note.querySelector('input');
    input.required=span.choices.length>1||selected.confidence!=='strong';
    note.hidden=!input.required;input.value='';
    row.querySelector('[type=checkbox]').checked=false;
    const quote=selected.evidence.find(e=>e.quote)?.quote;
    const evidence=['In het bestand '+rowLabel(selected.start,selected.end)];
    if(quote)evidence.push('“'+quote+'”');
    const picture=selected.evidence.find(e=>e.method==='active-picture');
    const drift=driftNote(selected);
    if(drift)evidence.push(drift);
    if(picture)evidence.push(picture.count+' van '+picture.checked+' beeldmomenten komen overeen');
    if(picture&&Math.abs(selected.start-span.start-picture.offset)>.04)
     evidence.push('Controleer de synchronisatie. Beeld en geluid wijzen op ongeveer '+
      Math.round(Math.abs(selected.start-span.start-picture.offset)*1000)+' ms verschil.');
    if(span.boundaryReview){
     const edge=span.boundaryReview;
     evidence.push('Controleer de knip bij '+stamp(edge.at)+' in het voorbeeld. Tussen '+stamp(edge.from)+' en '+
      stamp(edge.to)+' passen '+edge.matched+' van '+edge.checked+' beelden bij het geluid.');
    }
    row.querySelector('.rmEvidence').textContent=evidence.join(' · ');
   }
   const jump=()=>{current=i;player.seek(option(i).start);};
   select.onchange=()=>{render();jump();};
   row.querySelector('button').onclick=()=>{jump();player.play();};
   render();
  });
  find('.rmRetry').onclick=()=>picker(src.id);
  find('form').onsubmit=async event=>{
   event.preventDefault();if(blocked)return;
   const button=find('[type=submit]');button.disabled=true;
   try{
    const decisions=rows.map(row=>({choice:+row.querySelector('select').value,note:row.querySelector('.rmNote input').value,
     confirmed:row.querySelector('[type=checkbox]').checked}));
    const data={reportId:report.id,decisions,clean:find('[name=clean]').checked,contribution:find('textarea').value,
     overlayReview:find('[name=overlayReview]')?.value};
    status.textContent='Lokaal concept opslaan…';
    const created=await post('/api/remake/draft',data,signal);
    await freshState();
    if(signal.aborted)return;
    if(!state.clips.some(c=>c.id===created.id))throw Error('Het concept is niet beschikbaar. Controleer je bibliotheek.');
    modal.close();studioOpen(created.id);
   }catch(e){if(!signal.aborted)showError(e);}
   finally{button.disabled=false;}
  };
 }
 function compare(){
  const clip=editor.currentClip(),doc=editor.activeDraft(),remake=clip?.remake;
  if(!remake||!doc)return;
  show('Vergelijk je eigen versie');
  const {reference,source:src}=remake;
  const spans=timeline(clip,source(clip.sourceId));
  if(!spans.length){status.textContent='Deze bron heeft een andere tijdlijn. Open het oorspronkelijke concept.';return;}
  body.innerHTML=`<div class="rmWatch"><div class="rmTriple">${refPanel}
   <figure><figcaption>Je montage · direct voorbeeld</figcaption><canvas width="540" height="960"></canvas></figure>
   <figure><figcaption>Originele opname</figcaption><canvas class="rmRaw"></canvas></figure>
   </div>${controls}</div><p>Je hoort de originele opname. De controlepreview in de editor toont de gerenderde lagen en het uiteindelijke geluid.</p>
   <details><summary>Overeenkomsten en rechten</summary><div class="rmPair">${credit(reference)}${credit(src)}</div>
   ${remake.spans.map((span,i)=>`<button type="button" data-jump="${i}">${esc(choiceLabel(span.selected,src.origin))}</button>`).join('')}
   <p>Je bijdrage · ${esc(remake.contribution)}</p></details>`;
  const ref=find('video'),raw=find('.rmRaw'),edited=find('canvas');
  loadVideo(ref,reference);
  const video=editor.video;
  video.pause();
  const start=doc.segments[0].start;
  document.querySelector('#previewModes button[data-mode="edit"]')?.click();
  editor.seek(start);ref.playbackRate=video.playbackRate;
  const seek=find('.rmSeek');
  seek.max=durationOf(doc);
  const player=playback(video,ref,t=>{
   seek.value=elapsedAt(t,doc.segments);
   if(video.readyState>=2){
    if(raw.width!==540){raw.width=540;raw.height=Math.round(540*video.videoHeight/video.videoWidth);}
    if(video.paused)editor.drawFrame();
    raw.getContext('2d').drawImage(video,0,0,raw.width,raw.height);
    edited.getContext('2d').drawImage(editor.canvas,0,0,540,960);
   }
   return referenceAt(t,spans);
  });
  seek.oninput=()=>player.seek(sourceAt(Number(seek.value),doc.segments));
  player.button.onclick=()=>{
   if(video.currentTime>=doc.segments.at(-1).end)player.seek(start);
   player.play();
  };
  body.querySelectorAll('[data-jump]').forEach(button=>{
   button.onclick=()=>player.seek(spans[Number(button.dataset.jump)].selected.start);
  });
  player.tick();
 }
 document.addEventListener('click',event=>{
  const button=event.target.closest('[data-remake]');
  if(button)picker(button.dataset.sourceId);
 });
 const toolbar=document.querySelector('#previewModes');
 if(toolbar&&editor){
  const button=document.createElement('button');
  button.type='button';button.textContent='Vergelijk met voorbeeld';
  button.onclick=compare;toolbar.append(button);
  const update=()=>{button.hidden=!editor.currentClip()?.remake;};
  window.addEventListener('cv-editor-paint',update);
  window.addEventListener('cv-state',update);
  update();
 }
})();
