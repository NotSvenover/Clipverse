'use strict';
(()=>{
 const names={archive:'Archiefbeeld',split:'Gesplitst beeld',focus:'Telefoon in beeld',wide:'Overzicht',reaction:'Reactie'};
 const phone=shot=>shot.kind==='split'||shot.kind==='focus';
 const validName=value=>typeof value==='string'&&value.length<=18&&(!value.trim()||/^\p{L}[\p{L}\d -]*$/u.test(value.trim()));

 // The plan (including all media references and times) belongs to the source
 // record. The editor may only toggle existing shots and edit the name.
 function options(plan,input,previous){
  if(plan?.version!==1||!Array.isArray(plan.shots)||plan.shots.length>24||
    plan.shots.some(s=>typeof s?.kind!=='string'||!Object.hasOwn(names,s.kind)||!Number.isFinite(s.at)||s.at<0||!Number.isFinite(s.duration)||s.duration<=0))return;
  const flag=key=>typeof input?.[key]==='boolean'?input[key]:previous?.[key]!==false;
  const validIds=ids=>Array.isArray(ids)&&ids.length<=24&&ids.every(i=>Number.isInteger(i)&&i>=0&&i<plan.shots.length);
  const ids=[input?.disabledShots,previous?.disabledShots,[]].find(validIds);
  return {enabled:flag('enabled'),phone:flag('phone'),archive:flag('archive'),badge:flag('badge'),
   disabledShots:[...new Set(ids)].sort((a,b)=>a-b),name:[input?.name,previous?.name,''].find(validName).trim()};
 }
 function create(editor){
  const tag=(type,text='')=>{
   const el=document.createElement(type);el.textContent=text;return el;
  };
  const root=tag('section'),detail=tag('details'),notice=tag('small'),list=tag('div');
  root.id='dialogueControls';root.setAttribute('aria-label','Telefoonmontage');
  notice.setAttribute('role','status');
  detail.append(tag('summary','Shots en naam aanpassen'));
  function change(update){
   const plan=editor.currentClip()?.dialoguePlan;
   if(!plan||!editor.activeDraft()||editor.activeDraft().locks?.inserts)return;
   editor.editDoc(doc=>{
    const next=options(plan,doc.dialogueOptions);
    if(!next)return;
    update(next);doc.dialogueOptions=next;
   });
  }
  function toggle(parent,text,key){
   const row=tag('label'),input=tag('input');
   input.type='checkbox';input.dataset.dialogue=key;
   input.onchange=()=>change(next=>{
    if(typeof key==='number'){
     const ids=new Set(next.disabledShots);
     if(input.checked)ids.delete(key);else ids.add(key);
     next.disabledShots=[...ids].sort((a,b)=>a-b);
    }else next[key]=input.checked;
   });
   row.className='inline';row.append(input,text);parent.append(row);
   return input;
  }
  const master=toggle(root,'Automatische telefoonmontage','enabled');
  const mobile=toggle(detail,'Telefoonshots','phone'),archive=toggle(detail,'Archiefbeelden','archive');
  const badge=toggle(detail,'Naam in beeld','badge'),label=tag('label','Naam'),name=tag('input');
  name.type='text';name.maxLength=18;name.autocomplete='off';
  name.onchange=()=>{
   if(validName(name.value)){
    name.value=name.value.trim();
    change(next=>{next.name=name.value});
   }
   else{
    name.value=editor.activeDraft()?.dialogueOptions?.name||'';
    notice.textContent='Naam niet gewijzigd. Begin met een letter en gebruik alleen letters, cijfers, spaties en streepjes.';
   }
  };
  label.append(name);detail.append(label,list);
  root.append(notice,detail);
  let key,checks=[];
  function paint(){
   const clip=editor.currentClip(),doc=editor.activeDraft(),plan=clip?.dialoguePlan;
   const value=options(plan,doc?.dialogueOptions);
   root.hidden=!value||!doc;
   if(root.hidden){
    key=null;name.value='';name.placeholder='';list.replaceChildren();checks=[];return;
   }
   const signature=JSON.stringify([clip.id,plan.shots.map(s=>[s.kind,s.at,s.duration,s.label])]);
   if(signature!==key){
    key=signature;detail.open=false;list.replaceChildren();
    checks=plan.shots.map((shot,i)=>{
     const seconds=t=>t.toFixed(2).replace(/0$/,'').replace('.',',');
     const range=seconds(shot.at)+'–'+seconds(shot.at+shot.duration)+' s';
     return toggle(list,range+' · '+(shot.label||names[shot.kind]),i);
    });
   }
   const locked=!!doc.locks?.inserts;
   const reason=value.enabled&&DialogueLayout.reason({...clip,...doc,...window.cvCut.bounds(doc.segments)});
   master.checked=value.enabled;master.disabled=locked;
   notice.textContent=reason||(!value.enabled?'Automatische shots en naam staan uit.':'Bekijk de telefoonmontage met Rendercontrole.');
   if(locked)notice.textContent+=' Ontgrendel de tussenbeelden bij Versies om dit aan te passen.';
   detail.hidden=!value.enabled||!!reason;
   mobile.parentElement.hidden=!plan.shots.some(phone);
   archive.parentElement.hidden=!plan.shots.some(s=>s.kind==='archive');
   badge.parentElement.hidden=!plan.badge;
   for(const input of [mobile,archive,badge]){
    input.checked=value[input.dataset.dialogue];input.disabled=locked;
   }
   label.hidden=!plan.badge||!value.badge;
   if(!plan.badge)detail.firstElementChild.textContent='Shots aanpassen';
   else detail.firstElementChild.textContent=plan.shots.length?'Shots en naam aanpassen':'Naam aanpassen';
   name.placeholder=plan.badge?.name||'Automatisch';name.value=value.name;name.disabled=locked;
   checks.forEach((input,i)=>{
    const shot=plan.shots[i];
    const active=phone(shot)?value.phone:shot.kind!=='archive'||value.archive;
    input.disabled=locked||!active;
    input.checked=active&&!value.disabledShots.includes(i);
   });
  }
  window.addEventListener('cv-editor-paint',paint);
  paint();
  return root;
 }
 if(typeof module==='object')module.exports={options};
 else window.DialogueControls={options,create};
})();
