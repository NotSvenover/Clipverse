(()=>{
 'use strict';
 const editor=window.cvEditor;
 const heading=document.querySelector('#edit .timeline .heading');
 if(!heading||!editor)return;
 const row=document.createElement('div'),label=document.createElement('small'),button=document.createElement('button');
 row.className='actions';
 row.hidden=true;
 label.setAttribute('role','status');
 button.type='button';
 button.textContent='Kopie met langere bron';
 button.title='Je knippen en ondertitels blijven staan. Je bepaalt zelf waar de montage eindigt.';
 row.append(label,button);
 heading.after(row);

 const path=clip=>'/api/live-context/'+encodeURIComponent(clip.sourceId);
 let lastId,timer,pending=false,sequence=0;
 function schedule(){
  clearTimeout(timer);
  timer=setTimeout(()=>check(true),12000);
 }
 function seconds(n){return Math.floor(n)+' s'}
 // The recorder's position is independent of the current trim. A short gap
 // can fall entirely inside one second. Never display it as e.g. 4–4 s.
 function gapText(gap){
  const at=t=>String(Math.round(t*1000)/1000).replace('.',',')+' s';
  if(gap.end<=0)return at(gap.end-gap.start)+' vóór de start';
  if(gap.start<0)return at(-gap.start)+' vóór de start en de eerste '+at(gap.end);
  return at(gap.start)+'–'+at(gap.end)+' vanaf opnamestart';
 }
 function describe(info){
  const status={pending:'Opname loopt nog',partial:'Opname onvolledig',complete:'Opname compleet',unavailable:'Geen extra opname beschikbaar'};
  const parts=[status[info.status]];
  if(info.status!=='unavailable')parts.push(seconds(info.before)+' ervoor',seconds(info.after)+' erna');
  if(info.gaps?.length){
   const gaps=info.gaps.map(gapText);
   parts.push((info.status==='pending'?'Nog niet beschikbaar':'Ontbreekt in de opname')+' · '+gaps.join(', '));
  }
  return parts.join(' · ');
 }
 async function check(force=false){
  const clip=editor.currentClip();
  if(pending){
   row.hidden=clip?.id!==lastId||location.hash!=='#edit';
   return;
  }
  if(!clip||location.hash!=='#edit'||document.hidden||!source(clip.sourceId)?.liveWindow){
   clearTimeout(timer);sequence++;lastId=null;row.hidden=true;return;
  }
  if(!force&&lastId===clip.id)return;
  clearTimeout(timer);
  const request=++sequence;
  if(lastId!==clip.id){
   lastId=clip.id;
   row.hidden=false;button.hidden=true;
   label.textContent='Opname controleren…';
  }
  try{
   const info=await api(path(clip)+(Number.isFinite(clip.peak)?'?peak='+clip.peak:''));
   if(request!==sequence)return;
   label.textContent=describe(info);
   button.hidden=!info.canExtend;
   if(info.status==='pending')schedule();
  }catch{
   if(request!==sequence)return;
   label.textContent='Opname tijdelijk niet bereikbaar. We proberen het opnieuw.';
   button.hidden=true;schedule();
  }
 }
 button.onclick=async()=>{
  const entry=current,clip=editor.currentClip();
  if(pending||!entry||!clip||entry.id!==lastId)return;
  pending=true;sequence++;clearTimeout(timer);
  button.disabled=true;
  label.textContent='Montage bewaren…';
  let message,created=false;
  try{
   if(!await editor.saveDraft())throw Error('Bewaar eerst je concept of los het opslagconflict op.');
   if(entry!==current||location.hash!=='#edit')return;
   const revision=entry.revision;
   label.textContent='Langere bron samenstellen…';
   const result=await post(path(clip),{clipId:clip.id,revision});
   created=true;
   await refresh();
   if(!state.clips.some(c=>c.id===result.clipId))await refresh();
   if(entry!==current||location.hash!=='#edit'||entry.dirty||entry.pending||entry.revision!==revision||entry.conflict||
     !state.clips.some(c=>c.id===result.clipId)){
    message='De kopie staat bij Montages. Je huidige concept blijft open.';
    return;
   }
   studioOpen(result.clipId);
  }catch(problem){message=created?'Kopie gemaakt. Vernieuw Montages om de kopie te openen.':problem.message}
  finally{
   pending=false;button.disabled=false;
   if(entry===current&&message&&location.hash==='#edit'){
    label.textContent=message;
    button.hidden=created;
    schedule();
   }else check(true);
  }
 };
 window.addEventListener('cv-editor-paint',()=>check());
 window.addEventListener('hashchange',()=>check());
 document.addEventListener('visibilitychange',()=>check());
 check();
})();
