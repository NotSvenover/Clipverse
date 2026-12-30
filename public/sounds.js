'use strict';
(()=>{
 const desk=document.getElementById('soundDesk');
 const votes={good:'Goed',maybe:'Twijfel',bad:'Niks voor mij'};
 const audio=new Audio();
 let items=[],ratings={},current,queue=[],timer,busy=false;
 const el=(tag,parent,text,cls)=>{
  const e=document.createElement(tag);if(cls)e.className=cls;
  if(text)e.textContent=text;parent.append(e);return e;
 };
 function button(parent,text,action,cls){
  const b=el('button',parent,text,cls);b.type='button';b.onclick=action;return b;
 }
 const bar=el('div',desk,'','sdBar');
 const all=button(bar,'Alles afspelen',()=>current?stop():play(filtered(),true),'primary');
 const filters=el('div',bar,'','sdFilters');
 function select(label,values){
  const s=el('select',filters);s.setAttribute('aria-label',label);
  for(const [key,value] of Object.entries(values))s.add(new Option(value,key));
  s.onchange=()=>{stop();paint()};return s;
 }
 const search=el('input',filters);search.type='search';search.placeholder='Zoek naam of nummer';
 search.setAttribute('aria-label',search.placeholder);
 search.oninput=()=>{stop();paint()};
 const group=select('Categorie',{'':'Alle categorieën'});
 const status=select('Beoordeling',{'':'Alle effecten',new:'Nog te beoordelen',...votes});
 const counter=el('small',bar);
 const info=el('p',desk,'','sdInfo');info.setAttribute('role','status');
 const list=el('div',desk,'','sdList');
 const filtered=()=>items.filter(x=>[x.name,x.group,x.id,x.artist,x.hint].some(v=>v.toLowerCase().includes(search.value.trim().toLowerCase()))&&(!group.value||x.group===group.value)&&
  (!status.value||(ratings[x.id]||'new')===status.value));
 function progress(){
  counter.textContent=items.filter(x=>ratings[x.id]).length+' van '+items.length+' beoordeeld';
  all.textContent=current?'Stoppen':group.value||status.value||search.value?'Selectie afspelen':'Alles afspelen';
  all.disabled=!current&&!filtered().length;
 }
 function mark(){
  for(const row of list.querySelectorAll('article')){
   const active=row.dataset.id===current?.id;
   if(!active&&!row.classList.contains('playing'))continue;
   row.classList.toggle('playing',active);
   row.querySelector('.sdPlay').textContent=active?'Ⅱ':'▶';
   row.querySelector('.sdPlay').setAttribute('aria-pressed',String(active));
  }
  progress();
 }
 function stop(){
  clearTimeout(timer);audio.onended=audio.onerror=null;audio.pause();
  current=null;queue=[];info.textContent='';mark();
 }
 function play(rows,follow=false){
  stop();if(!rows.length||location.hash!=='#sounds')return;
  const [item,...rest]=rows;current=item;queue=rest;
  const fail=()=>{if(current===item){stop();info.textContent='Afspelen mislukt. Probeer het geluid opnieuw.'}};
  audio.src='/api/sounds/'+item.id+'/audio';audio.volume=.72;
  audio.onended=()=>{timer=setTimeout(()=>play(queue,follow),rest.length?650:150)};
  audio.onerror=fail;
  info.textContent='Nu te horen · '+item.id.slice(1)+'  '+item.name;
  mark();
  if(follow)list.querySelector('.playing')?.scrollIntoView({block:'nearest'});
  audio.play().catch(fail);
 }
 async function rate(item,key,row){
  if(row.ariaBusy==='true')return;
  row.ariaBusy='true';
  try{
   const rating=ratings[item.id]===key?null:key;
   const reply=await post('/api/sounds/'+item.id+'/rating',{rating});
   ratings[item.id]=reply.rating;
   if(status.value){stop();paint()}else{highlight(item,row);progress()}
  }catch{stop();info.textContent='Keuze niet opgeslagen. Probeer het opnieuw.'}
  finally{row.ariaBusy='false'}
 }
 function highlight(item,row){
  for(const b of row.querySelectorAll('[data-vote]'))b.setAttribute('aria-pressed',String(ratings[item.id]===b.dataset.vote));
 }
 function paint(){
  list.replaceChildren();progress();
  for(const item of filtered()){
   const row=el('article',list);row.dataset.id=item.id;
   const heading=el('div',row,'','sdTop');
   const b=button(heading,'▶',()=>current===item?stop():play([item]),'sdPlay');
   b.setAttribute('aria-label','Beluister '+item.name);
   const desc=el('div',heading);
   el('small',desc,item.id.slice(1)+'   /   '+item.group);
   el('h2',desc,item.name);
   el('small',heading,(item.ms/1000).toLocaleString('nl-NL',{maximumFractionDigits:2})+' s','sdTime');
   const wave=el('div',row,'','sdWave');wave.setAttribute('aria-hidden','true');
   for(const v of item.bars)el('i',wave).style.height=Math.max(7,Math.sqrt(v)*10)+'%';
   el('p',row,item.hint);
   const actions=el('div',row,'','sdVotes');
   for(const [key,label] of Object.entries(votes)){
    const choice=button(actions,label,()=>rate(item,key,row));
    choice.dataset.vote=key;
   }
   highlight(item,row);
   if(item.source){
    const credit=el('a',row,item.artist+' ↗');
    credit.href=item.source;credit.rel='noopener noreferrer';credit.target='_blank';
   }else el('small',row,item.artist+' · lokaal','sdLocal');
  }
  if(!list.children.length)el('p',list,items.length?'Geen effecten in deze selectie.':'Geen lokale effecten gevonden.');
 }
 async function visit(){
  if(location.hash!=='#sounds'){stop();return}
  if(busy)return;
  busy=true;
  try{
   const data=await api('/api/sounds');
   if(!items.length)for(const value of new Set(data.items.map(x=>x.group)))group.add(new Option(value,value));
   items=data.items;ratings=data.ratings;info.textContent='';paint();
  }catch{info.textContent='De geluiden konden niet worden geladen. Open Geluidseffecten opnieuw.'}
  finally{busy=false}
 }
 addEventListener('hashchange',visit);addEventListener('pagehide',stop);visit();
})();
