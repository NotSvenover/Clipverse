(()=>{
 'use strict';
 const outcomes={A:'Versie A',B:'Versie B',tie:'Even goed',neither:'Geen van beide'};
 const focus={context:'Aanloop en reactie',title:'Titel',framing:'Kadrering',captions:'Ondertitels',insert:'Tussenbeeld',pace:'Tempo',overall:'Hele montage'};
 const missing={none:'Niets',setup:'Aanloop of uitleg',reaction:'Einde of reactie',both:'Aanloop én einde',other:'Iets anders',unclear:'Onzeker'};
 const options={yes:'Ja',no:'Nee',unclear:'Onzeker'};
 const labels=['A','B'];
 let activeDialog;
 function node(parent,tag,text,cls){
  const n=document.createElement(tag);parent.append(n);
  if(text)n.textContent=text;
  if(cls)n.className=cls;
  return n;
 }
 function select(parent,label,choices){
  const el=node(node(parent,'label',label),'select');
  el.required=true;
  node(el,'option','Maak een keuze').value='';
  for(const [key,value] of Object.entries(choices))node(el,'option',value).value=key;
  return el;
 }
 function sync(button,clips){
  button.disabled=clips.length!==2||!clips.every(exported);
  button.title=button.disabled?'Selecteer twee actuele exports van hetzelfde moment.':'Vergelijk twee versies zonder namen.';
 }
 function summary(parent,data,clips){
  parent.querySelectorAll('video').forEach(v=>v.pause());
  parent.replaceChildren();
  const r=data.review;
  const h=node(parent,'h3','Lokaal oordeel · '+outcomes[r.outcome]);
  h.tabIndex=-1;h.focus();
  node(parent,'p',focus[r.dimension]+' · '+new Date(r.at).toLocaleString('nl-NL'));
  r.ids.forEach((id,i)=>{
   const c=clips.find(c=>c.id===id),obs=r.observations[i];
   node(parent,'strong',labels[i]+' · '+(c?.title||c?.hook||'Naamloze clip')+' · versie '+c?.revision);
   node(parent,'p','Ontbreekt · '+missing[obs.missing]+' · Betekenis veranderd? '+options[obs.meaningChanged]);
  });
  if(r.note)node(parent,'p',r.note);
  node(parent,'p','Lokale steekproef · '+data.pairs+' versieparen uit '+data.sources+' opnamen. Meerdere paren kunnen hetzelfde moment tonen. Dit zijn persoonlijke voorkeuren. Ze bewijzen geen oorzaak of effect op bereik.','evAdvice');
  node(parent,'p','De proef vraagt om 7 duidelijke verbeteringen in 10 verschillende gebeurtenissen, zonder betekenisfouten, gemiste belangrijke momenten of dubbele clips. Deze vergelijking toetst dat niet zelfstandig.');
 }
 function player(parent,url,i){
  const section=node(parent,'section'),name='Versie '+labels[i];
  node(section,'h3',name);
  const v=node(section,'video');
  v.controls=true;v.playsInline=true;v.preload='metadata';v.controlsList?.add('nodownload');
  v.setAttribute('aria-label',name);
  v.disablePictureInPicture=true;
  const status=node(section,'p','Bekijk het begin en einde.','brState');
  const absent=select(section,'Wat ontbreekt er in '+labels[i]+'?',missing);
  const altered=select(section,'Verandert de betekenis in '+labels[i]+'?',options);
  const checked={opening:false,ending:false};
  function track(){
   const duration=v.duration,length=Math.min(3,duration/2);
   checked.opening=false;checked.ending=false;
   if(v.error){status.textContent='Deze versie is niet meer afspeelbaar. Open de vergelijking opnieuw.';return}
   if(!Number.isFinite(duration)||duration<=0)return;
   const slack=Math.min(.12,length*.15);
   for(let j=0;j<v.played.length;j++){
    const start=v.played.start(j),end=v.played.end(j);
    if(start<=slack&&end>=length-slack)checked.opening=true;
    if(start<=duration-length+slack&&end>=duration-slack)checked.ending=true;
   }
   status.textContent=checked.opening&&checked.ending?'Begin en einde bekeken':checked.opening?'Bekijk ook het einde.':checked.ending?'Bekijk ook het begin.':'Bekijk het begin en einde.';
   status.classList.toggle('brDone',checked.opening&&checked.ending);
  }
  v.onplay=()=>document.querySelectorAll('video,audio').forEach(other=>{if(other!==v&&!other.paused)other.pause()});
  v.onended=v.onpause=v.ontimeupdate=v.onerror=track;
  v.src=url;
  return ()=>{track();return {...checked,missing:absent.value,meaningChanged:altered.value}};
 }
 function form(parent,data,clips){
  parent.replaceChildren();
  const form=node(parent,'form');
  node(form,'p','Bekijk beide versies. Controleer de eerste en laatste drie seconden. De volgorde is geloot. Namen en scores blijven verborgen, tekst in de video blijft zichtbaar.');
  const fields=node(form,'div',null,'evGrid');
  const dimension=select(fields,'Wat vergelijk je?',focus);
  const seen=select(fields,'Kende je dit moment al?',{yes:'Ja',no:'Nee',unknown:'Onzeker'});
  node(form,'p','Vergelijk bij voorkeur één verschil per keer. Let op wat er op het spel staat, wat verandert en waarom de reactie volgt.');
  const pair=node(form,'div',null,'brPair');
  const read=data.urls.map((url,i)=>player(pair,url,i));
  const confirm=node(form,'label',null,'brCheck');
  const same=node(confirm,'input');same.type='checkbox';same.required=true;
  node(confirm,'span','Beide clips tonen dezelfde gebeurtenis.');
  const outcome=select(form,'Welke versie werkt beter?',outcomes);
  const note=node(node(form,'label','Wat viel op? (optioneel)'),'textarea');note.maxLength=500;
  node(form,'p','Eén lokaal oordeel per versiepaar. Je keuze verandert geen aanbevelingen en wordt nergens gepubliceerd.');
  const msg=node(form,'p',null,'evAlert');msg.setAttribute('role','alert');
  const submit=node(form,'button','Oordeel lokaal bewaren','evPrimary');submit.type='submit';
  form.onsubmit=async e=>{
   e.preventDefault();
   if(submit.disabled)return;
   const checks=read.map(fn=>fn());
   if(checks.some(c=>!c.opening||!c.ending)){
    msg.textContent='Bekijk eerst het begin en het einde van A en B.';return;
   }
   submit.disabled=true;msg.textContent='Oordeel bewaren…';
   try{
    const result=await post('/api/blind-review/save',{token:data.token,checks,sameEvent:same.checked,dimension:dimension.value,seenBefore:seen.value,outcome:outcome.value,note:note.value});
    if(parent.isConnected)summary(parent,result,clips);
   }catch(problem){msg.textContent=problem.message;submit.disabled=false}
  };
 }
 async function open(clips){
  if(activeDialog)return;
  const d=activeDialog=node(document.body,'dialog',null,'cvEvidence evDialog cvBlind');
  d.setAttribute('aria-label','Blind vergelijken');
  const bar=node(d,'div',null,'evBar');
  node(bar,'h2','Blind vergelijken');
  const close=node(bar,'button','Sluiten');close.type='button';close.onclick=()=>d.close();
  const content=node(d,'div','Exports controleren…');
  d.onclose=()=>{
   d.querySelectorAll('video').forEach(v=>{v.pause();v.removeAttribute('src');v.load()});
   d.remove();activeDialog=null;
  };
  d.showModal();
  try{
   const data=await post('/api/blind-review/start',{clips:clips.map(({id,revision})=>({id,revision}))});
   if(!d.open)return;
   if(data.review)summary(content,data,clips);
   else form(content,data,clips);
  }catch(problem){content.textContent=problem.message}
 }
 window.cvBlindReview={sync,open};
})();
