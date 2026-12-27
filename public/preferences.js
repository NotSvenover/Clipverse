// A slow save must never replace a newer edit, even in the same control.
(()=>{
 'use strict';
 const form=$('#resourceForm'),button=form.querySelector('button.primary'),status=$('#prefStatus');
 const fields=[...form.querySelectorAll('[name]')];
 const read=field=>field.type==='checkbox'?field.checked:field.type==='number'?field.valueAsNumber:field.value;
 const values=()=>Object.fromEntries(fields.map(field=>[field.name,read(field)]));
 let saved,saving=false;
 function say(kind,text){
  status.dataset.state=kind;
  if(status.textContent!==text)status.textContent=text;
 }
 function changed(input){
  return Object.fromEntries(Object.entries(input).filter(([name,value])=>value!==saved[name]));
 }
 function describe(){
  if(!saved)return;
  if(Object.keys(changed(values())).length)say('dirty','Wijzigingen nog niet opgeslagen');
  else say('saved','Opgeslagen');
 }
 // A poll updates untouched controls. A save is compared with the submitted
 // values so even an edit back to the original value survives a late response.
 function merge(settings,before=saved){
  for(const field of fields){
   const value=settings[field.name];
   if(value==null||read(field)===value||before&&read(field)!==before[field.name])continue;
   if(field.type==='checkbox')field.checked=value;
   else field.value=value;
  }
  saved=settings;
 }
 function sync(){
  if(!state?.settings||saving)return;
  form.elements.cpuThreads.max=state.hardware.threads;
  merge(state.settings);
  if(status.textContent&&!Object.keys(changed(values())).length)say('saved','Opgeslagen');
 }
 window.addEventListener('cv-state',sync);
 sync();
 form.oninput=()=>{if(status.dataset.state!=='busy')describe()};
 form.onsubmit=async event=>{
  event.preventDefault();
  if(!saved||saving)return;
  const submitted=values(),changes=changed(submitted);
  if(!Object.keys(changes).length){describe();return}
  const restore=document.activeElement===button;
  saving=true;button.disabled=true;
  say('busy','Bezig met opslaan…');
  try{
   // Untouched runtime limits must not replace preferences saved on a PC
   // with more available processors. The endpoint merges partial updates.
   const result=await api('/api/settings',{method:'PUT',headers:{'Content-Type':'application/json'},
    body:JSON.stringify(changes),signal:AbortSignal.timeout(10000)});
   merge(result,submitted);
   describe();
   await refresh().catch(()=>{}); // A confirmed save stands if the next status read fails.
  }catch(problem){
   // The server may have applied the write before the reply was lost.
   // Treat sent fields as unconfirmed until a new snapshot arrives.
   saved={...saved};
   for(const name of Object.keys(changes))delete saved[name];
   say('error',problem.request?.status>=400?'Opslaan mislukt. Controleer je keuzes en probeer opnieuw.':
    'Geen bevestiging. Controleer je keuzes en sla opnieuw op.');
  }finally{
   saving=false;button.disabled=false;
   if(restore&&document.activeElement===document.body)button.focus({preventScroll:true});
  }
 };
})();
