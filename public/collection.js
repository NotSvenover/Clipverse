// Home and Mijn clips share a single card and preview.
(()=>{
 'use strict';
 function recording(src){
  const label=String(src?.title||src?.name||'').trim();
  // Never expose a local folder, a network share or a signed URL on a card.
  return /[a-z][\w+.-]*:\/\//i.test(label)?'':label.split(/[\\/]/).pop().trim();
 }
 const title=(clip,src)=>clip.title||clip.hook||recording(src)||'Naamloze clip';
 function sourceLabel(src,ready){
  const {width,height,fps}=src?.media||{};
  const pixels=Math.min(width,height);
  if(!(pixels>0&&Number.isInteger(pixels)))return '';
  return 'Bron '+pixels+'p'+(fps>0?' · '+Math.round(fps)+' fps':'')+(!ready&&src.fullHD===false?' · alleen proefmontage':'');
 }
 const titleKey=clip=>title(clip).trim().toLowerCase();
 const duplicateLabel='Vergelijkbaar verhaal al gebruikt';
 const skipHelp='Al gebruikt? Sla dit moment over zonder andere verhalen lager te beoordelen.';
 function momentChoice(clip){
  const f=clip.editorialFeedback,ref=f?.momentReview;
  if(ref&&(ref.revision!==clip.revision||ref.artifact!==(clip.export?.artifact??'')))return;
  return f?.momentVerdict;
 }
 const recover=src=>'<button data-replace="'+esc(src.id)+'">'+(src.sha256?'Bron koppelen':'Apart importeren')+'</button>';
 const playable=clip=>exported(clip)?'video':clip.preview?.file&&clip.preview.revision===clip.revision?'proof':'source';
 // Pin even the absence of an artifact on older MP4s. A later render gets
 // its own identity without necessarily incrementing the edit revision.
 const url=(clip,kind)=>clipUrl(clip,kind)+(kind==='thumbnail'?'':'?v='+encodeURIComponent(clip.revision))+
  (kind==='video'||kind==='thumbnail'?'&artifact='+encodeURIComponent(clip.export?.artifact??''):'');
 function duration(clip){
  const seconds=(exported(clip)&&clip.export.media?.duration)||(playable(clip)==='proof'&&clip.preview.media?.duration)||durationOf(clip)/(clip.speed||1);
  return Number.isFinite(seconds)?time(Math.round(seconds)).replace(/^00:0?/,''):'—';
 }
 function destination(clip){
  return clip.exportMissing?'Bestand zoeken':exported(clip)?'Bestandslocatie':'Exportinstellingen';
 }
 function receiptFor(clip){
  return clip.export?.delivery?.clipId===clip.id?clip.export.delivery:null;
 }
 function fileReference(clip){
  if(!clip.export||clip.export.revision!==clip.revision)return '';
  const receipt=receiptFor(clip);
  return ' data-revision="'+esc(clip.revision)+'" data-artifact="'+esc(clip.export.artifact??'')+'"'+
   (receipt?.token?' data-receipt="'+esc(receipt.token)+'"':'');
 }
 function infoButtons(clip,pending){
  const id=esc(clip.id),ref=fileReference(clip);
  const receipt=exported(clip)&&receiptFor(clip);
  const location=receipt?.desktop==='verified'&&receipt.location?
   '<p class="cvPath" title="'+esc(receipt.filename)+'">Opgeslagen in '+esc(receipt.location)+'</p>':
   receipt?.desktop==='failed'?'<p class="cvIssue">Kopiëren is mislukt. De MP4 staat in Mijn clips.</p>':'';
  return location+'<div class="cvDest">'+(pending?'<button data-queue-task="'+esc(pending.id)+'">Bekijk voortgang →</button>':'')+
    (exported(clip)?'<button data-reveal="'+id+'"'+ref+'>Toon in map</button>':'')+
    '<button data-delivery="'+id+'"'+ref+'>'+destination(clip)+'</button></div>';
 }
 function details(clip,src,pending){
  const id=esc(clip.id), ready=exported(clip),original=safeUrl(src?.attributionUrl||src?.originalUrl||src?.url);
  const warnings=[...new Set([...(clip.warnings||[]),...(ready?clip.export.warnings||[]:[])])];
  const feedback=momentChoice(clip);
  const vote=[['keep','Sterk moment'],['reject','Afwijzen'],['duplicate',duplicateLabel],['clear','Wissen']].map(([value,label])=>
   '<button data-judge="'+id+'" data-revision="'+esc(clip.revision)+'" data-vote="'+value+'" aria-pressed="'+(feedback===value)+'">'+label+'</button>').join('');
  const shortcuts=Object.entries({hook:'Titel',layout:'Herkadreren',timing:'Knippen',captionStyle:'Ondertitelstijl'}).map(([field,label])=>
   '<button data-edit="'+id+'" data-focus="'+field+'">'+label+'</button>').join('');
  const lineage=clip.recutOf||clip.duplicateOf||clip.parentClipId;
  const suggestions=clip.captions?.find(part=>part.text?.length>=8)?.text||src?.name||clip.title;
  const youtube=clip.platformEdit==='youtube';
  const hashtags=(youtube?'#Shorts':'#TikTok')+(clip.layout==='split'?' #Gaming':'')+(src?.platform==='Twitch'?' #Twitch':'');
  const media=ready?clip.export.media:null;
  return `<details data-key="actions"><summary>Meer opties</summary>
    ${window.clipLibrary.labels(clip.id)}
    <div class="actions">
     <button data-rename="${id}">Hernoemen</button><button data-duplicate="${id}">Dupliceren</button>
     ${src&&!src.missing?'<button aria-haspopup="dialog" data-youtube-copy="'+id+'" data-revision="'+esc(clip.revision)+'">YouTube-kopie</button>':''}
     ${clip.preset==='viral-streamer'&&!clip.storyEdit&&!clip.layers?.length&&!clip.segments?.length&&!clip.monitorId&&src&&!src.missing&&!pending?'<button data-story-copy="'+id+'" data-revision="'+esc(clip.revision)+'">Maak verhaalmontage als kopie</button>':''}
     ${clip.autoGenerated&&clip.revision===1&&clip.review==='pending'&&!clip.protected&&!clip.favorite&&!clip.manual&&clip.storyEdit?.chapter==='sequence'&&!clip.storyEdit.visual&&['lost-milestone','reluctant-rating','solo-vs-team'].includes(clip.storyEdit.kind)&&clip.frameLayers?.origin==='blur'&&src?.radar?.scan&&!src.missing&&ready&&!pending&&!state.clips.some(c=>c.recutOf===clip.id&&c.storyEdit)?'<button data-story-copy="'+id+'" data-split-screen="1" data-revision="'+esc(clip.revision)+'">Facecam apart zetten als kopie</button>':''}
     ${clip.sourceComedy&&!clip.shortEnding?'<button data-recut="'+id+'">'+(clip.recutOf?'Korter einde als kopie':'Opnieuw monteren als kopie')+'</button>':''}
     ${lineage?'<button data-origin-clip="'+esc(lineage)+'">Eerdere montage</button>':''}
     ${src?'<button data-collection-source="'+esc(src.id)+'">Bron bekijken</button>':''}
     ${original?'<a href="'+original+'" target="_blank" rel="noreferrer">Open origineel ↗</a>':''}
    </div>
    <details data-key="focus"><summary>Direct aanpassen</summary><div class="actions">${shortcuts}<button data-wmclip="${id}">Watermerk</button></div></details>
    <details data-key="why"><summary>${clip.directDraft?'Montagegegevens':'Waarom geselecteerd?'}</summary>
     <p>${esc(when(clip.created))} · ${clip.monitorId?'Vanaf opname':'Bronpositie'} ${time(clip.liveStart??clip.start)}</p>
     ${media?.width&&media?.height?'<p>'+esc(media.width)+' × '+esc(media.height)+' · '+esc(clip.export.layout)+'</p>':''}
     ${clip.score==null?'':'<p>Selectiescore '+esc(clip.score)+'/100</p>'}
     <p>${esc(clip.explanation||clip.comedyReason||'')}</p>
     ${clip.selection5?'<p>Opening '+esc(clip.selection5.opening)+' · gesprekswaarde '+esc(clip.selection5.conversation)+(clip.selection5.preference?' · eigen voorkeur '+esc(clip.selection5.preference):'')+'</p>':''}
     ${ready?'<p>Open de video om het moment, de montage en de titel apart te beoordelen.</p>':'<p>'+skipHelp+'</p><div class="actions">'+vote+'</div>'}
     ${clip.reviewVersion===4?'<p>Wending op '+time(clip.peak-clip.start)+' · '+esc(clip.turnEvidence)+'</p>'+(clip.preference?'<p>Je eerdere beoordeling · '+esc(clip.preference)+' punten</p>':''):
      clip.components?reasons(clip)+'<dl><dt>Audioverandering</dt><dd>'+esc(clip.components.audioChange??'—')+'</dd><dt>Beeldverandering</dt><dd>'+esc(clip.components.visualChange)+'</dd><dt>Transcriptgelijkenis</dt><dd>'+esc(clip.components.semanticSimilarity??'—')+'</dd></dl>':''}
     <p>Titelvoorstel voor YouTube · ${esc(clip.title)}</p>${youtube?'':'<p>Titelvoorstel voor TikTok · '+esc(clip.title?.slice(0,75))+'</p>'}
     <p>${esc(suggestions)} ${hashtags}</p>
     ${warnings.length?'<p class="cvIssue">'+esc(warnings.join(' '))+'</p>':''}
    </details>
    <div class="actions">
     ${ready?'<button data-library-check="'+id+'">Export controleren</button><a download href="'+esc(window.clipDelivery?.downloadUrl(clip)||clipUrl(clip,'download'))+'">Download MP4</a><button data-rate="'+id+'">Cijfers</button>':''}
     <button data-library-review="${id}">Clip beoordelen</button>
     ${!pending&&src&&!src.missing?'<button data-export="'+id+'" data-revision="'+esc(clip.revision)+'">'+(ready?'Opnieuw exporteren':'MP4 exporteren')+'</button>':''}
     <button data-prepare="${id}">Plaatsing voorbereiden</button>
     <button data-trash="${id}">Naar prullenbak</button>
    </div>
   </details>`;
 }
 function editLabel(clip){
  if(clip.revision!==1||clip.preset!=='viral-streamer')return '';
  const plan=clip.storyEdit;
  if(plan?.cuts)return plan.extra?'Verhaalmontage met extra bronbeeld':'Verhaalmontage';
  if(plan?.version===2)return clip.layers?.some(r=>r.enabled&&r.headline)?'Intro uit de bron · controleer de timing':
   plan.extra?'Extra context uit de bron':'Zonder extra titel · eigen bijdrage nog controleren';
  if(plan)return 'Tekst toegevoegd · bekijk of het verhaal genoeg toevoegt';
  if(clip.autoGenerated&&!clip.layers?.length&&!clip.segments?.length&&!clip.narrative?.report)return 'Basisclip · eigen bijdrage nog controleren';
  return '';
 }
 function card(clip,compact=false,pending,ambiguous){
  const src=source(clip.sourceId),id=esc(clip.id),ready=exported(clip),name=esc(title(clip,src));
  const context=ambiguous?[recording(src),when(src?.created)].filter(Boolean).join(' · '):'';
  const label=context?name+' · Bron '+esc(context):name;
  const creator=src?.creator||src?.owner,platform=src?.originPlatform||src?.platform||'Lokaal';
  const quality=sourceLabel(src,ready);
  const kind=playable(clip),available=kind!=='source'||(src&&!src.missing);
  const issue=clip.exportMissing?'MP4 ontbreekt':!src||src.missing?'Bron ontbreekt':clip.breakReview||
   ready&&(clip.checkBeforeUse||clip.storyEdit?.kind==='chat-advice')&&reviewNote(clip)||
   clip.checkBeforeUse&&'Controleer dit moment'||ready&&clip.export.needsReview&&'Controleer de export';
  const poster=ready&&clip.export.thumbnail?esc(url(clip,'thumbnail')):src?.localThumbnail?'/api/sources/'+esc(src.id)+'/thumbnail':safeUrl(src?.thumbnail);
  const image=ready&&poster?'<video playsinline preload="none" poster="'+poster+'" src="'+esc(url(clip,'video'))+'" aria-hidden="true"></video>':
    poster?'<img loading="lazy" referrerpolicy="no-referrer" alt="" src="'+poster+'">':'';
  const play=available?'data-library-play="'+id+'" aria-label="Afspelen · '+label+'"':src?'data-replace="'+esc(src.id)+'"':'data-delivery="'+id+'"';
  return `<article class="cvCard" data-clip="${id}">
   <button class="cvThumb clip" ${play}>
    <span class="cvFallback" aria-hidden="true">${esc((creator||platform).slice(0,2).toUpperCase())}</span>${image}
    <span class="cvKind">${pending?pending.type==='preview'?'Voorbeeld maken':pending.status==='queued'?'In de wachtrij':'MP4 maken':ready?src?.fullHD===false?'Proefmontage':'Geëxporteerd':'Concept'}</span><time>${duration(clip)}</time>
    <span class="cvWatch">${available?'<svg width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M5 3l11 7-11 7z"/></svg> Afspelen':src&&!src.sha256?'Apart importeren':'Bestand zoeken'}</span>
   </button>
   <h3 title="${name}">${name}</h3>
   <p class="cvBy">${esc([creator,platform,quality].filter(Boolean).join(' · '))}${context?'<span class="cvRecording" title="'+esc(context)+'">Bron · '+esc(context)+'</span>':''}</p>
   ${ready&&editLabel(clip)?'<p class="cvBy">'+esc(editLabel(clip))+'</p>':''}
   ${!compact&&clip.momentSummary?'<p class="cvBy cvMoment">'+esc(clip.momentSummary)+'</p>':''}
   ${!compact&&clip.autoGenerated&&clip.revision===1&&clip.openingHint?'<p class="cvBy">'+esc(clip.openingHint)+'</p>':''}
   ${momentChoice(clip)==='duplicate'?'<p class="cvBy">Overgeslagen · vergelijkbaar verhaal al gebruikt</p>':''}
   ${issue?'<p class="cvIssue">'+esc(issue)+'</p>':''}
   ${compact?'':`<div class="cvCardActions">
     ${src?.missing?recover(src):'<button data-edit="'+id+'">Bewerken</button>'}
     <button data-favorite="${id}" aria-label="Favoriet · ${label}" title="Favoriet" aria-pressed="${!!clip.favorite}">${clip.favorite?'★':'☆'}</button>
     <label><input type="checkbox" data-select="${id}" aria-label="Selecteer · ${label}"> Kies</label>
    </div>
    ${infoButtons(clip,pending)}
    ${details(clip,src,pending)}`}
   </article>`;
 }
 // Preserve unchanged cards, keyboard focus and disclosures across status polls.
 function render(host,clips,compact,empty){
  const active=new Map();
  for(const job of state?.jobs||[]){
   if(['preview','export'].includes(job.type)&&['running','queued'].includes(job.status)){
    for(const id of job.clipIds||[])active.set(id,job);
   }
  }
  if(!host)return;
  if(!clips.length){
   if(host.rendered!==empty){host.innerHTML=empty;host.rendered=empty;}
   return;
  }
  host.rendered=null;
  // Keep the distinction when search, pagination or a source filter hides the other card.
  const seen=new Set(),duplicates=new Set();
  for(const clip of state.clips){
   const key=titleKey(clip);
   if(seen.has(key))duplicates.add(key);
   seen.add(key);
  }
  const ids=new Set(clips.map(c=>c.id)),existing=new Map();
  for(const node of [...host.children]){
   if(ids.has(node.dataset.clip))existing.set(node.dataset.clip,node);
   else node.remove();
  }
  clips.forEach((clip,index)=>{
   let node=existing.get(clip.id);
   const html=card(clip,compact,active.get(clip.id),duplicates.has(titleKey(clip)));
   if(node?.rendered!==html){
    const template=document.createElement('template');template.innerHTML=html;
    const next=template.content.firstElementChild;
    next.rendered=html;
    if(node){
     for(const open of node.querySelectorAll('details[open]'))next.querySelector('[data-key="'+open.dataset.key+'"]').open=true;
     const focus=node.contains(document.activeElement)?[...node.querySelectorAll('button,summary,input,a')].indexOf(document.activeElement):-1;
     node.replaceWith(next);
     if(focus>=0)next.querySelectorAll('button,summary,input,a')[focus]?.focus({preventScroll:true});
    }
    node=next;
   }
   if(host.children[index]!==node)host.insertBefore(node,host.children[index]||null);
  });
 }
 const dialog=$('#collectionPlayer');
 // The same player opens from Home, where the library view is hidden.
 document.body.append(dialog);
 let playback;
 function close(){
  if(!playback)return;
  const {video,frame}=playback;
  playback=null;
  cancelAnimationFrame(frame);
  delete video.dataset.loadId;
  video.onerror=null;video.pause();video.removeAttribute('src');video.load();
  dialog.replaceChildren();
 }
 function sourcePreview(session,clip,src,status){
  const video=session.video,cuts=clip.segments?.length?clip.segments:[{start:clip.start,end:clip.end}];
  let index=0,ended=false;
  const tick=()=>{
   if(session!==playback||video.paused)return;
   if(!video.seeking&&video.currentTime>=cuts[index].end){
    if(index===cuts.length-1){ended=true;video.pause();return;}
    video.currentTime=cuts[++index].start;
   }
   session.frame=requestAnimationFrame(tick);
  };
  video.onplay=()=>{
   if(ended){index=0;ended=false;video.currentTime=cuts[0].start;}
   cancelAnimationFrame(session.frame);tick();
  };
  video.onseeked=()=>{
   if(session!==playback)return;
   const found=cuts.findIndex(c=>video.currentTime>=c.start-.01&&video.currentTime<c.end);
   if(found>=0){index=found;ended=false;}
   else if(!ended)video.currentTime=cuts[index].start;
  };
  video.onloadedmetadata=()=>{
   if(playback!==session)return;
   video.playbackRate=clip.speed||1;
   video.currentTime=cuts[0].start;
  };
  playSource(video,src,status);
 }
 function token(clip){return {id:clip.id,revision:clip.revision,artifact:clip.export?.artifact??null};}
 function moveInSeries(delta){
  if(!playback||![-1,1].includes(delta))return;
  const {series,clip}=playback;
  const index=series.findIndex(item=>item.id===clip);
  const next=series[index+delta];
  if(index<0||!next)return;
  const found=state.clips.find(c=>c.id===next.id);
  if(!found||!exported(found)||found.revision!==next.revision||
   (found.export?.artifact??null)!==next.artifact||!window.clipLibrary.rememberResult(next.id)){
   dialog.querySelector('[role=status]').textContent='De selectie is gewijzigd. Sluit de speler en kies de clip opnieuw.';
   return;
  }
  preview(found,series);
 }

 function updateReview(){
  const session=playback;
  if(!session?.expected)return;
  const current=state.clips.find(c=>c.id===session.clip);
  const star=dialog.querySelector('[data-review-favorite]');
  if(current&&!star.disabled)star.setAttribute('aria-pressed',String(!!current.favorite));
  if(current&&exported(current)&&session.expected.revision===current.revision&&
     session.expected.artifact===(current.export.artifact??'')&&session.expected.receipt===receiptFor(current)?.token){
   if(!session.voting)showVotes(current.editorialFeedback,session);
   return;
  }
  session.changed=true;
  for(const button of dialog.querySelectorAll('[data-opinion],[data-review-seek]'))button.disabled=true;
  star.disabled=true;
  dialog.querySelector('[data-library-check]').disabled=true;
  const download=dialog.querySelector('.reviewDownload');
  download.removeAttribute('href');
  download.hidden=true;
  session.status.textContent='Deze MP4 is gewijzigd of ontbreekt. Sluit de speler en kies de clip opnieuw.';
 }
 window.addEventListener('cv-state',updateReview);
 // Only look up the download name. The plan reads settings without hashing
 // the video, and can differ from a collision-numbered copy on the desktop.
 async function prepareDownload(session,clip){
  const download=dialog.querySelector('.reviewDownload');
  const label=download.querySelector('small');
  try{
   const info=await post('/api/delivery/'+encodeURIComponent(clip.id)+'/plan',session.expected,AbortSignal.timeout(7000));
   if(session!==playback||session.changed)return;
   if(info.id!==clip.id||info.revision!==clip.revision||!info.name)throw Error('Bestandsnaam onbekend');
   label.textContent=info.name;
   const saved=dialog.querySelector('.reviewSaved bdi');
   if(saved&&saved.textContent!==info.name)saved.closest('.reviewSaved').classList.add('differentName');
   download.href=window.clipDelivery.downloadUrl(clip);
   download.removeAttribute('aria-disabled');
  }catch{
   if(session!==playback||session.changed)return;
   download.hidden=true;
   session.status.textContent='Download niet beschikbaar. Controleer de bestandslocatie.';
  }
 }
 async function favorite(session,button){
  if(button.disabled)return;
  button.disabled=true;
  try{
   const clip=await post('/api/clips/'+encodeURIComponent(session.clip)+'/favorite',{});
   if(playback===session)button.setAttribute('aria-pressed',String(!!clip.favorite));
   await refresh();
  }catch{
   if(session===playback)session.status.textContent='Kijk in Mijn clips of je favoriet is bewaard.';
  }finally{button.disabled=!!session.changed}
 }
 // Only seek against the actual exported interval. A split, a new revision
 // or an inserted shot can make the original source clock ambiguous.
 function reviewMarks(clip){
  const exp=clip.export,part=exp?.sourceSegments?.[0],beats=clip.narrative?.beats;
  if(!clip.narrative?.episode||!Array.isArray(beats)||exp?.revision!==clip.revision||
    exp?.sourceSegments?.length!==1||clip.cutaway||clip.segments?.length||clip.inserts?.length||
    !(exp.speed>0&&Number.isFinite(exp.speed))||part?.start!==clip.start||part?.end!==clip.end||
    !(Math.abs((clip.end-clip.start)/exp.speed-exp.media?.duration)<.12))return [];
  const turn=beats.find(b=>b.role==='turn'),reply=beats.find(b=>b.role==='response');
  if(!(turn?.start>clip.start&&turn.end>turn.start&&turn.end<=reply?.start&&reply.end>reply.start&&reply.end<=clip.end))return [];
  const cue=t=>Math.max(0,(t-clip.start)/exp.speed-.7);
  const mid=cue(turn.start),end=cue(reply.start);
  const marks=[['Begin',0]];
  if(mid>1&&end-mid>2)marks.push(['Keerpunt',mid]);
  if(end>1)marks.push(['Reactie',end]);
  return marks.length>1?marks:[];
 }
 function reviewNote(clip){
  // The old automatic browser edit put the webcam in the gameplay plane.
  // Copies and later edits can retain the story label after adding a screen.
  const frame=clip.frameLayers;
  if(clip.storyEdit?.kind==='chat-advice'&&clip.storyEdit.visual==='webcam'&&clip.autoGenerated&&
     clip.revision===1&&clip.review==='pending'&&!clip.manual&&!clip.recutOf&&!clip.duplicateOf&&!clip.parentClipId&&
     clip.layout==='blur'&&frame?.layout==='blur'&&frame.camera?.hidden&&frame.gameplay?.hidden===false&&
     !frame.shots?.length&&!clip.layers?.some(l=>l.enabled!==false&&['insert','replay','comparison','detail'].includes(l.kind)))
   return 'Alleen de webcam is zichtbaar. Voeg het relevante schermdeel toe zonder privégegevens.';
  if(!clip.narrative?.episode)return '';
  const risks=clip.export?.warnings||[];
  if(risks.some(s=>/afgesneden facecam|cameraranden/i.test(s)))return 'Controleer de uitsnede van de camera';
  if(risks.some(s=>/spraakeinde/i.test(s)))return 'Beluister het einde van de laatste zin';
  return clip.narrative.warnings?.[0]||'Controleer de reactie';
 }
 function opinions(clip){
  const rows=[['moment','Moment'],['edit','Montage']];
  if(clip.hookEnabled!==false&&/[\p{L}\p{N}]/u.test(clip.hook||''))rows.push(['title','Titel']);
  return '<details class="cvOpinions"><summary>Wat vond je ervan?</summary>'+
    '<p>'+skipHelp+' Klik nog eens om je keuze te wissen.</p>'+
    rows.map(([dimension,label])=>'<div class="cvVoteLine" role="group" aria-label="'+label+'"><strong>'+label+'</strong>'+
     [['keep','Goed'],['reject','Afwijzen'],...(dimension==='moment'?[['duplicate',duplicateLabel]]:[])].map(([value,text])=>'<button data-opinion="'+dimension+'" data-choice="'+value+
      '" aria-pressed="false" aria-label="'+label+' · '+text+'">'+text+'</button>').join('')+'</div>').join('')+
    '<p aria-live="polite" data-opinion-status></p></details>';
 }
 function showVotes(feedback,session){
  for(const button of dialog.querySelectorAll('[data-opinion]')){
   const d=button.dataset.opinion,ref=feedback?.[d+'Review'];
   const active=!ref||(ref.revision===session.expected.revision&&ref.artifact===session.expected.artifact);
   const value=feedback?.[d+'Verdict'];
   button.setAttribute('aria-pressed',String(active&&(value==='rejected'?'reject':value)===button.dataset.choice));
  }
 }
 async function saveOpinion(session,button){
  if(session.changed||session.voting)return;
  session.voting=true;
  const dimension=button.dataset.opinion;
  const verdict=button.getAttribute('aria-pressed')==='true'?'clear':button.dataset.choice;
  const status=dialog.querySelector('[data-opinion-status]');
  const buttons=dialog.querySelectorAll('[data-opinion]');
  for(const item of buttons)item.disabled=true;
  try{
   const {revision,artifact}=session.expected;
   const result=await post('/api/five/feedback',{id:session.clip,dimension,verdict,revision,artifact});
   if(session===playback&&!session.changed){
    showVotes(result.feedback,session);
    status.textContent=verdict==='duplicate'?'Overgeslagen. Dit telt niet als afwijzing.':
     verdict==='clear'?'Keuze gewist.':verdict==='keep'||!session.offline?'Bewaard.':({
     moment:'Dit moment wordt bij een nieuwe analyse overgeslagen.',
     edit:'Bij dit moment laat ik de extra effecten voortaan weg.',
     title:'Deze titel wordt bij dit moment niet herhaald.'
    })[dimension];
   }
   await refresh();
  }catch(error){status.textContent=error.message||'Opslaan mislukt.'}
  finally{
   session.voting=false;
   for(const item of buttons)item.disabled=!!session.changed;
  }
 }
 function inspectionPanel(clip){
  const check=clip.export?.inspection;
  if(!check||check.revision!==clip.revision)return '';
  const issues=check.issues||[],count=issues.length;
  const caption=count?count+(count===1?' aandachtspunt':' aandachtspunten'):check.status==='partial'?'Deels gemeten':'Metingen bekijken';
  return '<details class="cvInspect"><summary>MP4-controle <span>'+caption+'</span></summary>'+
    issues.map(r=>'<p class="cvInspectionIssue">'+(Number.isFinite(r.at)?'<button data-review-seek="'+Math.max(0,r.at-1)+'">'+
    r.at.toFixed(1).replace('.',',')+' s</button> ':'')+esc(r.message)+'</p>').join('')+
    (check.subtitles?.listen?.length>1?'<p>'+check.subtitles.listen.slice(1).filter(Number.isFinite).map(t=>
     '<button data-review-seek="'+Math.max(0,t-1)+'" aria-label="Spraak beluisteren op '+t+' seconden">'+
     t.toFixed(1).replace('.',',')+' s</button>').join(' ')+'</p>':'')+
    ['video','audio','subtitles','cuts'].map(key=>check[key]?.summary?'<p>'+esc(check[key].summary)+'</p>':'').join('')+
    '<p>Deze steekproef kan fouten missen. Beoordeel zelf of het verhaal klopt.</p></details>';
 }
 function reviewActions(clip,src){
  const id=esc(clip.id),receipt=receiptFor(clip),file=receipt?.desktop==='verified'&&receipt.filename;
  const ref=fileReference(clip);
  return `<div class="actions">
   <button data-review-favorite="${id}" aria-pressed="${!!clip.favorite}"><svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="m12 2.5 3 6.3 7 1-5 5 .9 7-5.9-3.4-5.9 3.4.9-7-5-5 7-1z"/></svg>Favoriet</button>
   ${src?.missing?recover(src):'<button data-edit="'+id+'">Bewerken</button>'}
   <a class="reviewDownload" download aria-disabled="true">
     <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/></svg>
     <span>Download MP4<small>Bestandsnaam ophalen…</small></span>
   </a>
   <div class="reviewSaved">
    <button data-reveal="${id}"${ref}>Toon in map</button>${file?'<span>Opgeslagen als <bdi>'+esc(file)+'</bdi></span>':''}
   </div>
   ${opinions(clip)}
   ${inspectionPanel(clip)}
   <details class="reviewMore"><summary>Meer opties</summary>
    ${reviewMarks(clip).map(([label,at])=>'<button data-review-seek="'+at+'">'+label+'</button>').join('')}
    <button data-delivery="${id}"${ref}>Bestandslocatie</button>
    <button data-library-check="${id}">Export controleren</button>
   </details>
  </div>`;
 }
 function preview(clip,series=[]){
  const kind=playable(clip),src=source(clip.sourceId),id=esc(clip.id);
  close();
  const ready=kind==='video';
  const quality=sourceLabel(src,ready);
  dialog.classList.toggle('reviewReady',ready);
  dialog.innerHTML=`<div class="heading"><h2 id="collectionName">${esc(title(clip,src))}</h2><button data-library-close>Sluiten</button></div>
   <video controls playsinline></video>
   <p class="reviewKind">${kind==='source'?'Bronfragment · zonder tekst of effecten':kind==='proof'?'Controlepreview · concept':src?.fullHD===false?'Proefmontage':'Geëxporteerd'} · ${duration(clip)}${quality?' · '+esc(quality):''}
   ${ready&&editLabel(clip)?' · '+esc(editLabel(clip))+(clip.storyEdit?.reason?' · '+esc(clip.storyEdit.reason):''):''}</p>
   <p role="status"></p>${ready?reviewActions(clip,src):`<div class="actions">
    ${src?.missing?recover(src):'<button class="primary" data-edit="'+id+'">Bewerken</button>'}
    <button data-delivery="${id}"${fileReference(clip)}>${destination(clip)}</button>
   </div>`}`;
  const video=dialog.querySelector('video'),status=dialog.querySelector('[role=status]');
  const session=playback={video,status,clip:clip.id,series,offline:clip.preset==='viral-streamer'&&!clip.monitorId&&!clip.protected};
  if(ready){
   session.expected={revision:clip.revision,artifact:clip.export.artifact??'',receipt:receiptFor(clip)?.token};
   showVotes(clip.editorialFeedback,session);
   for(const section of dialog.querySelectorAll('details')){
    section.ontoggle=()=>{
     if(!section.open||playback!==session||window.innerWidth>820)return;
     for(const other of dialog.querySelectorAll('details[open]'))if(other!==section)other.open=false;
     const panel=section.closest('.actions');
     panel.scrollTop+=section.getBoundingClientRect().top-panel.getBoundingClientRect().top;
    };
   }
   for(const button of dialog.querySelectorAll('[data-review-seek]')){
    button.onclick=()=>{
     if(playback!==session||session.changed)return;
     if(window.innerWidth<=820){
      for(const section of dialog.querySelectorAll('details[open]'))section.open=false;
      dialog.scrollTop=0;
     }
     video.currentTime=Number(button.dataset.reviewSeek);
     video.play().catch(()=>{if(playback===session)status.textContent='Druk op afspelen om de video te starten.'});
    };
   }
   void prepareDownload(session,clip);
  }
  const index=series.findIndex(item=>item.id===clip.id);
  if(index>=0&&series.length>1){
   const bar=document.createElement('div');
   bar.className='reviewNav';
   bar.innerHTML='<button data-review-step="-1" '+(index===0?'disabled':'')+'>Vorige</button>'+
    '<span aria-live="polite">'+(index+1)+' van '+series.length+'</span>'+
    '<button data-review-step="1" '+(index===series.length-1?'disabled':'')+'>Volgende</button>';
   video.after(bar);
  }
  if(!dialog.open)dialog.showModal();
  else{
   dialog.scrollTop=0;
   const name=dialog.querySelector('#collectionName');name.tabIndex=-1;
   name.focus({preventScroll:true});
  }
  if(kind==='source')sourcePreview(session,clip,src,status);
  else{
   video.onerror=()=>{status.textContent='Voorbeeld niet beschikbaar. Controleer het bestand of open de editor.'};
   video.src=url(clip,kind);
  }
  video.play().catch(()=>{if(session===playback&&!status.textContent)status.textContent='Druk op afspelen om de video te starten.'});
 }
 dialog.oncancel=()=>{if(playback)playback.restore=true;};
 dialog.onclose=()=>{
  if(dialog.open)return;
  const id=playback?.restore&&playback?.series?.length&&playback.clip;
  close();
  if(id&&location.hash==='#library'&&!document.querySelector('dialog[open]')){
   const card=[...document.querySelectorAll('#clips [data-clip]')].find(e=>e.dataset.clip===id);
   if(card){
    card.querySelector('.cvThumb')?.focus({preventScroll:true});
    card.querySelector('.cvThumb')?.scrollIntoView({block:'nearest'});
   }
  }
 };
 window.addEventListener('hashchange',()=>{if(dialog.open)dialog.close();});
 document.addEventListener('click',event=>{
  const button=event.target.closest('button');
  if(!button)return;
  const d=button.dataset;
  if(dialog.contains(button)){
   if(d.reviewSeek!==undefined)return;
   if(d.opinion&&playback){void saveOpinion(playback,button);return;}
   if(d.reviewFavorite&&playback){void favorite(playback,button);return;}
   if(d.reviewStep){moveInSeries(Number(d.reviewStep));return;}
   if(button.hasAttribute('data-library-close')&&playback)playback.restore=true;
   dialog.close();
  }
  if(d.libraryPlay){
   const clip=state?.clips.find(c=>c.id===d.libraryPlay);
   if(clip)preview(clip,button.closest('#clips')?window.clipLibrary.reviewList().map(token):[]);
  }
  if(d.libraryCheck)window.cvPreflight.open(d.libraryCheck);
  if(d.libraryReview)window.cvEvidence.review(d.libraryReview);
  if(d.collectionSource)window.clipLibrary.open({view:'sources',sourceId:d.collectionSource});
  if(d.originClip)window.clipLibrary.open({clipIds:[d.originClip]});
 });
 window.cvCollection={render,playable,duration,recording,reviewMarks,reviewNote};
})();
