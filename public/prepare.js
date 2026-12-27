(()=>{
 const dialog=document.createElement('dialog');
 dialog.setAttribute('aria-label','Plaatsen voorbereiden');
 document.body.append(dialog);
 let ticket=0;
 window.prepareClip=async({item,id,clipId})=>{
  if(dialog.open)return;
  const token=++ticket;
  const active=()=>dialog.open&&ticket===token;
  $('#addClip')?.close();
  dialog.innerHTML='<h2>Plaatsen voorbereiden</h2><p>Je controleert straks de MP4, accounts, tekst en planning. Elke bestemming vraagt apart je goedkeuring.</p><p role="status">Lokale bestanden controleren…</p><div></div><button>Sluiten</button>';
  const note=dialog.querySelector('[role=status]');
  dialog.querySelector('button').onclick=()=>dialog.close();
  dialog.showModal();
  try{
   await freshState();
   if(!active())return;
   if(item){
    id=state.sources.find(s=>s.media&&!s.missing&&!s.watermarkParent&&!s.retained&&[s.url,s.originalUrl,s.attributionUrl].includes(item.url))?.id;
    if(!id){
     if(!confirm('Mag je deze clip lokaal importeren en bewerken?'))return dialog.close();
     note.textContent='Bron importeren…';
     id=await window.importViral(item.url,note,'save');
    }
   }
   if(!active())return;
   const lookup=()=>state.clips.find(c=>clipId?c.id===clipId:c.sourceId===id&&c.directDraft);
   let clip=lookup();
   if(!clip&&!clipId){
    const src=source(id);
    if(!src?.media||src.missing)throw Error('Bron ontbreekt. Kies een eigen bestand.');
    if(src.media.duration>180){
     dialog.close();await quickOpen(id);return;
    }
    clipId=(await post('/api/sources/'+id+'/draft',{})).id;
    await freshState();clip=lookup();
   }
   if(!active())return;
   if(!clip)throw Error('Montage niet meer beschikbaar.');
   const editor=window.cvEditor;
   if(editor?.currentClip()?.id===clip.id){
    if(!await editor.saveDraft())throw Error('Sla de montage eerst op en los eventuele versieconflicten op.');
    clipId=clip.id;await freshState();clip=lookup();
    if(!active())return;
    if(!clip)throw Error('Montage niet meer beschikbaar.');
   }
   if(!exported(clip)){
    const revision=clip.revision;
    clipId=clip.id;
    const job=state.jobs.find(j=>j.type==='export'&&j.clipIds?.includes(clipId)&&['running','queued'].includes(j.status))||await post('/api/clips/'+clipId+'/export',{revision});
    while(active()){
     note.textContent='Lokale MP4 maken… Je kunt dit venster sluiten. De export blijft in de wachtrij.';
     await freshState();
     const task=state.jobs.find(j=>j.id===job.id);
     clip=lookup();
     if(!task||clip?.revision!==revision)throw Error('Controleer de actuele montage in de bibliotheek.');
     if(task.status==='done'&&exported(clip))break;
     if(!['queued','running'].includes(task.status))throw Error(task.error||'Export gestopt. Controleer de wachtrij.');
     await new Promise(resolve=>setTimeout(resolve,1200));
    }
   }
   if(active()){dialog.close();window.openPublication(clip.id)}
  }catch(e){
   if(!active())return;
   note.textContent=e.message;
   if(item){
    const retry=document.createElement('button');retry.textContent='Voorbeeld of eigen bestand kiezen';
    retry.onclick=()=>{dialog.close();window.addOwnClip(item)};
    dialog.querySelector('div').append(retry);
   }
  }
 };
 document.addEventListener('click',event=>{
  const b=event.target.closest('[data-prepare],[data-place-source],[data-place-link]');
  if(!b)return;
  const {prepare,placeSource,placeLink}=b.dataset;
  window.prepareClip({clipId:prepare,id:placeSource,item:state.savedLinks?.[placeLink]});
 });
})();
