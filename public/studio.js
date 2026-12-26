'use strict';
(()=>{
 const more=$('#moreTools'),summary=more.querySelector('summary');
 document.addEventListener('keydown',event=>{
  if(event.key==='Escape'&&more.open){
   event.preventDefault();more.open=false;summary.focus();
  }
 });
 document.addEventListener('click',event=>{
  if(!more.contains(event.target)||event.target.closest('a'))more.open=false;
 });
 document.addEventListener('focusin',event=>{
  if(!more.contains(event.target))more.open=false;
 });
 const preferences=[...document.querySelectorAll('#preferencesMenu button')];
 for(const button of preferences)button.onclick=()=>{
  for(const tab of preferences){
   tab.setAttribute('aria-pressed',String(tab===button));
   document.getElementById(tab.getAttribute('aria-controls')).hidden=tab!==button;
  }
  if(button.getAttribute('aria-controls')==='connections')$('#refreshAccounts').click();
 };
 const url=$('#url'),archive=$('#archiveLink');
 function sourceChoice(){
  const address=url.value.trim();
  archive.hidden=!/^https?:\/\/(?:www\.)?twitch\.tv\/videos\/\d+(?:\?|#|$)/i.test(address);
 }
 archive.addEventListener('click',()=>window.archivePicker.prefill(url.value.trim()));
 url.addEventListener('input',sourceChoice);
 sourceChoice();
 function view(){
  if(location.hash==='#insights')window.cvEvidence.mount($('#evidence'));
  if(!location.hash||location.hash==='#home')window.clipLibrary?.recent();
 }
 window.addEventListener('hashchange',view);
 view();
 const target=$('#quickImport');
 const dragging=e=>e.dataTransfer?.types?.includes('Files');
 target.addEventListener('dragover',e=>{if(dragging(e))target.classList.add('receiving')});
 target.addEventListener('dragleave',e=>{if(!target.contains(e.relatedTarget))target.classList.remove('receiving')});
 target.addEventListener('drop',()=>target.classList.remove('receiving'));
 const status=$('#uploadStatus');
 const importBox=$('#import');
 const reset=()=>{
  const working=status.textContent==='Importeren…';
  target.toggleAttribute('aria-busy',working);
  importBox.elements.video.disabled=working;
 };
 new MutationObserver(reset).observe(status,{childList:true});
})();
