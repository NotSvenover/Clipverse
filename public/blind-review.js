(()=>{
 'use strict';
 const outcomes={A:'Versie A',B:'Versie B',tie:'Even goed',neither:'Geen van beide'};
 const impressions={A:'Versie A',B:'Versie B',both:'Beide',neither:'Geen van beide'};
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
 function pauseOthers(v){
  document.querySelectorAll('video,audio').forEach(other=>{if(other!==v&&!other.paused)other.pause()});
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
  if(r.firstImpression)node(parent,'p','Eerste indruk · '+impressions[r.firstImpression.choice],'brResult');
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
  v.onplay=()=>pauseOthers(v);
  v.onended=v.onpause=v.ontimeupdate=v.onerror=track;
  v.src=url;
  return {v,section,read(){track();return {...checked,missing:absent.value,meaningChanged:altered.value}}};
 }
 function openingTrial(box,form,players,data){
  if(data.openingUnavailable){box.remove();return ()=>{}}
  const dialog=form.closest('dialog'),videos=players.map(p=>p.v);
  const heading=dialog.querySelector('h2'),original=heading.textContent;
  const copy=node(box,'div'),head=node(copy,'h3','Eerste indruk');
  const hint=node(copy,'p','Bekijk eerst twee korte openingen. Je kiest pas na beide.');
  const progress=node(box,'progress',null,'brProgress');
  progress.setAttribute('aria-label','Afspeeltijd van de opening');
  progress.value=0;
  const actions=node(box,'div',null,'brActions');
  const watched=[false,false],listeners=new AbortController();
  const listen=(target,type,fn)=>target.addEventListener(type,fn,{signal:listeners.signal});
  let step=0,active,frame,closed=false,locking=false,limit=0;
  const live=()=>!closed&&dialog.open&&form.isConnected;
  function button(text,run,primary=false){
   const b=node(actions,'button',text,primary?'evPrimary':'');
   b.type='button';b.onclick=run;
   return b;
  }
  function stop(){
   cancelAnimationFrame(frame);
   if(active)active.pause();
   active=null;
   heading.textContent=original;
   form.classList.remove('brViewing');
   for(const p of players)p.section.classList.remove('brShowing');
  }
  function notify(choice){
   return post('/api/blind-review/opening',{token:data.token,choice,watched});
  }
  function finish(message='',rewind=false){
   if(closed)return;
   closed=true;
   listeners.abort();stop();
   form.classList.remove('brGuided');
   for(const v of videos){
    v.controls=true;v.removeAttribute('poster');
    if(rewind&&v.readyState>=1)v.currentTime=0;
   }
   if(!message){box.remove();return}
   box.className='brResult';
   box.textContent=message;
   box.tabIndex=-1;box.focus({preventScroll:true});
  }
  function skip(){
   if(!live()||locking)return;
   const guided=form.classList.contains('brGuided');
   finish('',guided);
   notify('skip').catch(()=>{}); // Full review remains available if this session expires.
   if(guided)form.querySelector('select').focus();
  }
  async function lock(choice){
   if(!live()||locking||step!==2||!watched.every(Boolean))return;
   locking=true;
   for(const b of actions.children)b.disabled=true;
   try{
    await notify(choice);
    if(live())finish('Eerste indruk gekozen. Je ziet je keuze na het bewaren.',true);
   }catch(problem){
    if(live())finish(problem.message,true);
   }
  }
  function prompt(){
   actions.replaceChildren();
   if(step===2){
    head.textContent='Bij welke kijk je verder?';
    hint.textContent='Deze keuze staat los van je oordeel over de hele montage.';
    actions.classList.add('brChoices');
    for(const [id,title] of Object.entries(impressions))button(title,()=>lock(id));
   }else{
    head.textContent=step?'Nu de tweede opening':'Eerste indruk · optioneel';
    if(step)hint.textContent='Dezelfde tijd als bij A. Daarna maak je je keuze.';
    const start=button('Bekijk opening '+labels[step],play,true);
    start.disabled=!limit;
   }
   button('Overslaan',skip).className='brSkip';
   if(step)actions.firstElementChild.focus({preventScroll:true});
  }
  function metadata(){
   if(!live()||active||step)return;
   const value=Math.min(3,...videos.map(v=>v.duration/2));
   if(!Number.isFinite(value)||value<=0)return;
   limit=value;
   hint.textContent='Twee keer '+Number(value.toFixed(1)).toLocaleString('nl-NL')+' seconden. Daarna kies je bij welke je verder kijkt.';
   actions.firstElementChild.disabled=false;
  }
  function tick(){
   cancelAnimationFrame(frame);
   const v=active;
   if(!live()||!v)return;
   if(v.seeking||v.playbackRate!==1||v.currentTime>limit+.12){skip();return}
   progress.value=v.currentTime;
   if(v.currentTime>=limit-.008){
    v.pause();
    const slack=Math.min(.12,limit*.15);
    if(!v.played.length||v.played.start(0)>slack||v.played.end(0)<limit-slack){skip();return}
    watched[step++]=true;
    stop();prompt();return;
   }
   if(!v.paused)frame=requestAnimationFrame(tick);
  }
  function resume(v){
   pauseOthers(v);
   v.play().catch(()=>{if(live()&&active===v)skip()});
  }
  function play(){
   if(!live()||active||!limit||step>=2)return;
   // A demuxer can advance to the first displayable frame before play.
   // Explicit playback and seeks are checked separately via media events.
   if(videos.some((v,i)=>!v.paused||v.seeking||v.currentTime>(watched[i]?limit+.12:Math.min(.12,limit*.15)))){skip();return}
   const v=videos[step];
   active=v;heading.textContent='Opening '+labels[step]+' · '+(step+1)+' van 2';
   progress.max=limit;progress.value=0;
   form.classList.add('brGuided','brViewing');
   players[step].section.classList.add('brShowing');
   dialog.scrollTop=0;
   actions.replaceChildren();
   const toggle=button('Pauzeren',()=>{if(v.paused)resume(v);else v.pause()},true);
   button('Overslaan',skip).className='brSkip';
   toggle.focus({preventScroll:true});
   v.controls=false;
   resume(v);
  }
  prompt();
  for(const v of videos){
   // A neutral poster prevents metadata preloading from revealing frame one.
   v.poster='data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="9" height="16"><rect width="9" height="16" fill="#101019"/></svg>');
   listen(v,'loadedmetadata',metadata);
   listen(v,'play',()=>{
    if(!live())return;
    if(v!==active){skip();return}
    actions.firstElementChild.textContent='Pauzeren';
    tick();
   });
   listen(v,'pause',()=>{
    if(live()&&v===active){cancelAnimationFrame(frame);actions.firstElementChild.textContent='Verder kijken'}
   });
   listen(v,'timeupdate',()=>{if(v===active)tick();else if(v.currentTime>limit+.12)skip()});
   for(const event of ['seeking','ratechange','error'])listen(v,event,skip);
  }
  metadata();
  listen(document,'visibilitychange',()=>{if(document.hidden)active?.pause()});
  return ()=>{
   if(!closed&&!locking&&(step||active))notify('skip').catch(()=>{});
   closed=true;listeners.abort();stop();
  };
 }
 function form(parent,data,clips){
  parent.replaceChildren();
  const form=node(parent,'form');
  const trial=node(form,'div',null,'brOpening');
  trial.id='brOpening';
  node(form,'p','Bekijk van beide versies de eerste en laatste drie seconden. A en B zijn geloot. Namen en scores blijven verborgen, tekst in de video blijft zichtbaar.');
  const fields=node(form,'div',null,'evGrid');
  const dimension=select(fields,'Wat vergelijk je?',focus);
  const seen=select(fields,'Kende je dit moment al?',{yes:'Ja',no:'Nee',unknown:'Onzeker'});
  node(form,'p','Vergelijk bij voorkeur één verschil per keer. Let op wat er op het spel staat, wat verandert en waarom de reactie volgt.');
  const pair=node(form,'div',null,'brPair');
  const players=data.urls.map((url,i)=>player(pair,url,i));
  const dispose=openingTrial(trial,form,players,data);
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
   if(submit.disabled||form.classList.contains('brGuided'))return;
   const checks=players.map(p=>p.read());
   if(checks.some(c=>!c.opening||!c.ending)){
    msg.textContent='Bekijk eerst het begin en het einde van A en B.';return;
   }
   submit.disabled=true;msg.textContent='Oordeel bewaren…';
   try{
    const result=await post('/api/blind-review/save',{token:data.token,checks,sameEvent:same.checked,dimension:dimension.value,seenBefore:seen.value,outcome:outcome.value,note:note.value});
    if(parent.isConnected){dispose();summary(parent,result,clips)}
   }catch(problem){msg.textContent=problem.message;submit.disabled=false}
  };
  return dispose;
 }
 async function open(clips){
  if(activeDialog)return;
  const d=activeDialog=node(document.body,'dialog',null,'cvEvidence evDialog cvBlind');
  d.setAttribute('aria-label','Blind vergelijken');
  const bar=node(d,'div',null,'evBar');
  node(bar,'h2','Blind vergelijken');
  const close=node(bar,'button','Sluiten');close.type='button';close.onclick=()=>d.close();
  const content=node(d,'div','Exports controleren…');
  let dispose;
  d.onclose=()=>{
   dispose?.();
   d.querySelectorAll('video').forEach(v=>{v.pause();v.removeAttribute('src');v.load()});
   d.remove();activeDialog=null;
  };
  d.showModal();
  try{
   const data=await post('/api/blind-review/start',{clips:clips.map(({id,revision})=>({id,revision}))});
   if(!d.open)return;
   if(data.review)summary(content,data,clips);
   else dispose=form(content,data,clips);
  }catch(problem){content.textContent=problem.message}
 }
 window.cvBlindReview={sync,open};
})();
