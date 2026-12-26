'use strict';
(()=>{
 const editor=window.cvEditor;
 if(!editor)return;
 const node=(name,cls,value)=>{
  const e=document.createElement(name);
  if(cls)e.className=cls;
  if(value!==undefined)e.textContent=value;
  return e;
 };
 const btn=(text,action,cls='')=>{
  const e=node('button',cls,text);e.type='button';e.onclick=action;return e;
 };
 const clock=t=>Math.floor(t/60)+':'+String(Math.floor(t%60)).padStart(2,'0');
 const shell=node('dialog','mcDialog');
 shell.id='montageDialog';shell.setAttribute('aria-labelledby','mcTitle');
 const close=btn('Sluiten',()=>shell.close(),'mcClose'),head=node('header','mcHeader');
 const title=node('h2','', 'Bekijk je montage');title.id='mcTitle';
 const body=node('div','mcBody');
 head.append(title,close);shell.append(head,body);document.body.append(shell);
 shell.addEventListener('keydown',e=>e.stopPropagation());
 let current=null;
 function stop(){
  if(!current)return;
  clearTimeout(current.timer);
  current.controller.abort();current=null;
  for(const video of body.querySelectorAll('video')){video.pause();video.removeAttribute('src');video.load();}
  body.replaceChildren();
 }
 shell.addEventListener('close',()=>{if(!shell.open)stop();});
 window.addEventListener('hashchange',()=>{if(shell.open&&location.hash!=='#edit')shell.close();});
 function details(session,data){
  const base=session.url+'/'+data.key+'/';
  const display=node('div','mcDisplay'),tabs=node('div','mcTabs'),pane=node('div','mcPlayer'),player=session.early||node('video','mcVideo');
  const wasPlaying=!player.paused;
  const note=node('p','mcNote'),marks=node('aside','mcList'),message=node('p','mcMessage');
  message.setAttribute('role','status');
  player.setAttribute('aria-label','Montage bekijken');player.playsInline=true;player.controls=true;player.preload='auto';
  player.onerror=()=>{if(session===current)message.textContent='Deze versie kan niet worden geladen. Sluit het venster en start opnieuw.';};
  tabs.setAttribute('role','group');tabs.setAttribute('aria-label','Weergave');
  const platform=({tiktok:'TikTok',shorts:'Shorts',reels:'Reels'})[data.platform]||'TikTok';
  const sequence=data.sequence||[],speed=data.speed||1;
  let mode=session.early?'montage':undefined,activeTime=0;
  const sourceAt=t=>{
   const part=sequence.findLast(s=>s.at<=t)??sequence[0];
   return part?Math.min(part.end,Math.max(part.start,part.start+(t-part.at)*speed)):null;
  };
  const timeInEdit=()=>{
   if(mode!=='bron')return player.currentTime;
   const source=player.currentTime+data.offset;
   const part=sequence.find(s=>source>=s.start&&source<s.end);
   return part?part.at+(source-part.start)/speed:activeTime;
  };
  function show(next,t,play=false){
   const same=next===mode;
   if(t===undefined)t=timeInEdit();
   if(next==='opening')t=0;
   activeTime=t;
   const target=next==='bron'?Math.max(0,sourceAt(t)-data.offset):t;
   for(const button of tabs.children)button.setAttribute('aria-pressed',String(button.dataset.view===next));
   const hint=next==='opening'?'De lijnen schatten de vrije ruimte op '+platform+'. Ze staan alleen in dit voorbeeld.':
    next==='bron'?'Bronfragment met waar mogelijk drie seconden extra aan beide kanten.':
    data.audio?'Je kijkt naar een controlekopie. Exporteer vanuit de editor voor de hoogste kwaliteit.':'Deze montage bevat geen geluidsspoor.';
   note.textContent=hint;
   mode=next;
   const ready=()=>{
    player.onloadedmetadata=null;
    player.currentTime=Math.max(0,Math.min(target,player.duration||0));
    if(play)player.play().catch(()=>{});
   };
   player.pause();
   if(same&&player.readyState)ready();
   else{player.onloadedmetadata=ready;if(!same)player.src=base+next+'.mp4';}
  }
  for(const [key,text] of [['montage','Montage'],['bron','Origineel'],['opening','Telefoon']]){
   if(key==='bron'&&!data.compare)continue;
   const b=btn(text,()=>show(key));b.dataset.view=key;tabs.append(b);
  }
  const jump=(t,active)=>{
   show('montage',t,true);
   for(const b of marks.querySelectorAll('.mcMark'))b.setAttribute('aria-pressed',String(b===active));
  };
  const items=node('div','mcMarks');
  function mark(m){
   const label=m.name+(m.end?' · '+(m.end-m.t).toFixed(1).replace('.',',')+' s':'');
   const b=btn('',()=>jump(m.kind==='end'?m.t:Math.max(0,m.t-.65),b),'mcMark');
   b.dataset.kind=m.kind;b.append(node('span','mcDot'),node('span','mcLabel',label),node('span','mcTime',clock(m.t)));
   items.append(b);
  }
  mark({name:'Begin',kind:'start',t:0});
  for(const m of data.marks.filter(m=>m.kind!=='end'))mark(m);
  const last=data.marks.find(m=>m.kind==='end');
  if(last&&last.t>0)mark(last);
  const editHere=btn('Bewerk op dit punt',()=>{
   const at=mode==='bron'?player.currentTime+data.offset:sourceAt(player.currentTime);
   if(!Number.isFinite(at))return;
   if(!editor.matches?.(session.id,session.revision)){
    message.textContent='De montage is gewijzigd. Sluit de controle en open de nieuwste versie.';return;
   }
   player.pause();shell.close();
   window.cvWorkbench?.select('cut');editor.seek(at);
  },'primary mcSeek');
  editHere.disabled=!sequence.length;
  const zip=node('a','mcZip','Download bewerkbaar project');
  zip.download='Clipverse-montage-v'+session.revision+'.zip';zip.href=base+'project.zip';
  const learn=node('details','mcMore');
  learn.append(node('summary','','Wat zit er in het project?'),node('p','',data.compare?
   'Bekijk bron en montage naast elkaar in vergelijk.html. In OpenFilm kun je de knippen en snelheid aanpassen. Wijzig titels, geluid en uitsnede in Clipverse.':
   'OpenFilm bevat de controlekopie met markeringen. Wijzig titels, knippen en geluid in Clipverse.'),zip);
  const bar=node('div','mcListTitle');
  bar.append(node('h3','','Terugkijken'),node('span','mcTime',clock(data.seconds)));
  const instruction=node('p','mcCopy','Tik op een moment. Klopt de aanloop en zie je de hele reactie?');
  const pauses=data.marks.filter(m=>m.kind==='pause').length;
  if(pauses)instruction.append(' Stiltes blijven bewaard.');
  marks.append(bar,instruction,items,editHere,learn,message);
  if(data.hint)message.textContent=data.hint;
  pane.append(player);display.append(tabs,pane,note);
  body.className='mcBody mcReady';
  body.replaceChildren(display,marks);
  show('montage',session.early?.currentTime||0,wasPlaying);
 }
 function failure(s,info){
  if(current!==s)return;
  const text=node('p','mcMessage',info);
  text.setAttribute('role','alert');
  body.className='mcBody mcPending';
  body.replaceChildren(text,btn('Opnieuw controleren',()=>open(s.id),'primary'));
 }
 async function open(id){
  if(!id||editor.currentClip()?.id!==id)return;
  stop();
  const s={id,controller:new AbortController(),url:'/api/clips/'+encodeURIComponent(id)+'/montagecheck'};
  current=s;
  editor.video.pause();document.getElementById('renderVideo')?.pause();
  const stage=node('h3','','Concept opslaan…'),progress=node('progress'),pct=node('span','mcTime'),busy=node('div','mcStatus');
  busy.setAttribute('role','status');busy.append(stage,pct);
  progress.max=100;progress.setAttribute('aria-label','Montage controleren');
  const cancel=btn('Controle stoppen',async()=>{
   if(current!==s||!s.job)return;
   cancel.disabled=true;
   try{await post('/api/jobs/'+s.job+'/cancel',{});}catch{if(s===current)cancel.disabled=false;}
  });
  cancel.hidden=true;
  const hint=node('p','mcCopy','Je kunt dit venster sluiten. De controle gaat verder in de wachtrij.');
  body.className='mcBody mcPending';body.replaceChildren(busy,progress,hint,cancel);
  if(!shell.open)shell.showModal();
  const live=()=>s===current&&shell.open;
  async function handle(data){
   if(!live())return;
   if(data.status==='failed'||data.status==='cancelled')return failure(s,data.error||'Controle gestopt. Je montage is bewaard.');
   if(data.key){details(s,data);void refresh().catch(()=>{});return;}
   if(!data.jobId)return failure(s,'Geen bevestiging ontvangen. Probeer het opnieuw.');
   s.job=data.jobId;cancel.hidden=false;
   if(data.renderKey&&!s.early){
    const pane=node('div','mcPlayer'),early=node('video','mcVideo');
    s.early=early;early.playsInline=true;early.controls=true;early.preload='auto';
    early.setAttribute('aria-label','Je montage tijdens de controle');
    early.src=s.url+'/'+data.renderKey+'/render.mp4';
    hint.textContent='Je kunt de montage alvast bekijken. De controle gaat ook door als je dit venster sluit.';
    body.classList.add('mcEarly');pane.append(early);body.prepend(pane);
   }
   stage.textContent=data.status==='queued'?'Wachten op een vrije plek…':data.stage+'…';
   if(data.progress>0){progress.value=data.progress;pct.textContent=data.progress+'%';}
   s.timer=setTimeout(async()=>{
    if(!live())return;
    try{await handle(await api(s.url+'?revision='+s.revision+'&job='+s.job,{signal:s.controller.signal}));}
    catch(e){if(live())failure(s,e.message);}
   },document.hidden?3000:1000);
  }
  try{
   if(!await editor.saveDraft())return failure(s,'Je concept kon niet worden opgeslagen. Controleer je wijzigingen.');
   if(!live()||editor.currentClip()?.id!==id)return;
   s.revision=editor.currentClip().revision;
   if(!editor.matches(id,s.revision))return failure(s,'Er staat een andere versie open. Controleer je wijzigingen.');
   await handle(await post(s.url,{revision:s.revision},s.controller.signal));
  }catch(e){if(live())failure(s,e.message);}
 }
 window.cvMontage={open};
})();
