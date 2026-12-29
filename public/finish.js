(()=>{
 // Local profiles may predate the current editor. Keep timing, media, rights
 // declarations and per-project locks out of both new and saved styles.
 function styleSettings(doc={}){
  const {segments,captions,hook,hookAccent,review,speed,layers,sourceAudio,locks,frameLayers,stageTrack,
   titleDecision,titleMode,titleStart,titleEnd,noteText,noteAt,cutawayExtra,hideCutaway,cutawayStart,cutawayLimit,hideGroupShot,
   dialoguePlan,dialogueOptions,...settings}=doc;
  return settings;
 }
 if(typeof module!=='undefined'&&module.exports){module.exports={styleSettings};return;}
 async function usage(){
  if(document.hidden||document.querySelector('#settings').hidden)return;
  const meter=document.querySelector('#measuredUsage');
  try{
   const r=await fetch('/api/hardware',{cache:'no-store',signal:AbortSignal.timeout(7000)});
   if(!r.ok)throw Error('Hardwaremeting niet beschikbaar.');
   const v=await r.json();
   meter.textContent='CPU '+(v.cpu??'—')+'% · '+(v.name?v.name+' '+(v.load??'—')+'% · VRAM '+(v.used??'—')+' / '+(v.total??'—')+' MiB':'GPU-meting niet beschikbaar');
  }catch{meter.textContent='Hardwaremeting niet beschikbaar.'}
 }
 window.clipQueue.pollVisible(usage,5000,{visible:()=>!document.querySelector('#settings').hidden});
 const e=window.cvEditor,root=document.createElement('div');
 if(!e)return;
 const by=id=>root.querySelector('#'+id);
 for(const [id,title] of [['original','Original'],['high-energy','High Energy']]){
  const list=document.querySelector('#preset');
  if(!list.querySelector('[value="'+id+'"]'))list.add(new Option(title,id));
 }
 const duration=document.querySelector('#duration');
 duration.onchange=()=>{
  const field=document.querySelector('#customClipSeconds');
  field.disabled=document.querySelector('#customSeconds').hidden=duration.value!=='custom';
  field.required=!field.disabled;
 };
 duration.onchange();
 const count=document.querySelector('#selection');
 for(let i=2;i<=30;i++){
  if([...count.options].some(o=>o.value===String(i)))continue;
  count.add(new Option('Top '+i,i),[...count.options].find(o=>Number(o.value)>i||o.value==='all')||null);
 }
 for(const s of [10,20,120,150,180])if(![...duration.options].some(o=>o.value===String(s)))duration.add(new Option(s,s));
 const upload=document.querySelector('#import');
 upload.addEventListener('dragover',ev=>{ev.preventDefault();upload.classList.add('dropping')});
 upload.addEventListener('dragleave',()=>upload.classList.remove('dropping'));
 upload.addEventListener('drop',()=>upload.classList.remove('dropping'));
 const sample=document.querySelector('#sampleClip'),player=document.querySelector('#samplePlayer'),notice=document.querySelector('#sampleStatus');
 let sampleUrl,controller;
 function clearSample(){
  controller?.abort();controller=null;
  player.pause();player.hidden=true;player.removeAttribute('src');
  if(sampleUrl)URL.revokeObjectURL(sampleUrl);
  sampleUrl=null;notice.textContent='';
 }
 function refreshSamples(){
  const old=sample.value,clips=state?.clips||[];
  if(sample.dataset.ids===JSON.stringify(clips.map(c=>[c.id,c.revision,c.title])))return;
  sample.dataset.ids=JSON.stringify(clips.map(c=>[c.id,c.revision,c.title]));
  sample.replaceChildren(...clips.map(c=>new Option(c.title||c.id,c.id)));
  if(clips.some(c=>c.id===old))sample.value=old;
  else if(old)clearSample();
  if(!clips.length)notice.textContent='Maak eerst een clip om stijlen te bekijken.';
 }
 sample.onchange=clearSample;
 window.addEventListener('cv-state',refreshSamples);refreshSamples();
 window.addEventListener('hashchange',()=>{if(location.hash!=='#templates')clearSample()});
 async function demo(id,label){
  clearSample();
  if(!sample.value){notice.textContent='Maak eerst een clip.';return}
  const job=controller=new AbortController();
  notice.textContent='Proefmontage aangevraagd · '+label;
  try{
   const r=await fetch('/api/clips/'+sample.value+'/style-preview',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({preset:id}),signal:job.signal});
   if(!r.ok)throw Error((await r.json().catch(()=>({}))).error||'Proefmontage mislukt.');
   const blob=await r.blob();if(job.signal.aborted)return;
   player.src=sampleUrl=URL.createObjectURL(blob);player.hidden=false;notice.textContent=label;
   await player.play().catch(()=>{});
  }catch(err){if(!job.signal.aborted)notice.textContent=err.message}
 }
 api('/api/short-presets').then(data=>{
  for(const [id,p] of Object.entries(data)){
   const btn=document.createElement('button'),title=document.createElement('strong');
   title.textContent=p.label;btn.append(title,document.createElement('br'),p.description);
   btn.onclick=()=>{document.querySelector('#preset').value=id;updateStyle();location.hash='create';document.querySelector('#linkForm details').open=true};
   const group=document.createElement('article'),play=document.createElement('button');
   play.textContent='▶ Bekijk '+p.label;play.onclick=()=>demo(id,p.label);
   group.append(btn,play);document.querySelector('#stylesList').append(group);
  }
 }).catch(error);
 const defaults={speed:1,outputRatio:'9:16',outputSize:1080,outputFps:0,bitrate:0,contrast:1,brightness:0,saturation:1};
 root.innerHTML='<details><summary>Export en kleur</summary><div id="outputControls"></div><small>9:16 voor Shorts, Reels en TikTok. Andere formaten tonen het volledige beeld, eventueel met randen. Bronformaat behoudt de bronresolutie. Gebruik Rendercontrole voor het exacte resultaat.</small></details>'+
 '<details><summary>Eigen stijl en referenties</summary><label>Profielnaam<input id="profileName" maxlength="60"></label><button type="button" id="saveStyle">Huidige stijl bewaren</button><label>Referenties · eerste 120 s per bestand<input id="references" type="file" accept="video/*" multiple></label><button type="button" id="measure">Meten en bewaren</button><select aria-label="Opgeslagen profiel" id="profiles"></select><p id="measurement"></p><label>Intensiteit kleur<input id="strength" type="range" min="0" max="100" value="65"></label><label class="inline"><input type="checkbox" id="matchRatio">Ook gedeeld standaardformaat van referenties gebruiken</label><button type="button" id="applyStyle">Profiel toepassen</button><p role="status" id="styleMessage"></p></details>'+
 '<details id="montageAssistant"><summary>Montageassistent · vaste opdrachten</summary><input id="command" aria-label="Montageopdracht" placeholder="Verwijder de eerste 3 seconden"><small>Ook mogelijk · gebruik [profielnaam], maak filmisch (cinematic), maak precies 30 seconden, kleinere ondertitels, podcast, high energy, spreker volgen, stiltes controleren.</small><button type="button" id="suggest">Voorstel</button><p role="status" id="proposal"></p>'+
 '<div id="pauseReview" hidden><div id="pauseTrials" hidden><button type="button" id="pauseBefore" aria-label="Beluister de hele pauze">Voor</button> <button type="button" id="pauseAfter" aria-label="Beluister de kortere pauze">Na</button> <button type="button" id="pauseSkip">Overslaan</button></div><button type="button" id="pauseClear">Voorstel wissen</button></div>'+
 '<button type="button" disabled id="accept">Toepassen</button><button type="button" id="undoCommand">Ongedaan maken</button></details>'+
 '<details id="copySheet"><summary>Tekst onder je post</summary><label>Platform<select id="copyPlatform"><option value="tiktok">TikTok</option><option value="youtube">YouTube Shorts</option></select></label><button type="button" id="copyIdeas">Tekst voorstellen</button><div id="copyVariants"></div><label>Je tekst<textarea id="ideas" rows="5"></textarea></label><button type="button" disabled id="copyText">Tekst kopiëren</button><small role="status" id="copied">Kladblok per clip, zolang de studio open is.</small></details>';
 document.querySelector('#studioSettings').append(root);
 const controls={};
 for(const [key,name,values] of [
  ['speed','Montagesnelheid ×',[.5,.75,1,1.25,1.5,1.75,2]],['outputRatio','Beeldverhouding',['9:16','16:9','4:5','1:1','4:3','original']],
  ['outputSize','Korte zijde · pixels',[720,1080,1440,2160]],['outputFps','Beelden per seconde',[0,24,25,30,50,60]],
  ['bitrate','Bitratelimiet · Mbit/s',[0,4,8,12,20,40,60,80]],
  ['brightness','Helderheid',[-.25,.25,.01]],['contrast','Contrast',[.5,1.5,.01]],['saturation','Verzadiging',[0,2,.01]]]){
  const l=document.createElement('label'),range=values.length===3,c=controls[key]=document.createElement(range?'input':'select');
  l.textContent=name;c.id='finish-'+key;
  if(range){
   Object.assign(c,{type:'range',min:values[0],max:values[1],step:values[2]});
   c.oninput=()=>{window.cvPreviewLayout?.previewColor(e.activeDraft(),key,+c.value);e.drawFrame()};
   c.onblur=()=>{window.cvPreviewLayout?.previewColor();e.drawFrame()};
  }
  else for(const v of values)c.add(new Option(v==='original'?'Bronformaat':v||'Automatisch',v));
  c.onchange=()=>{
   if(range)window.cvPreviewLayout?.previewColor();
   if(key==='speed'&&durationOf(e.activeDraft())/+c.value>cvCut.editLimit(e.currentClip())+1e-8){
    paint();error(Error('De montage wordt te lang op deze snelheid. Kort de montage in of kies een hogere snelheid.'));return;
   }
   e.editDoc(d=>d[key]=key==='outputRatio'?c.value:+c.value);
  };
  l.append(c);by('outputControls').append(l);
 }
 let pause;
 function clearProposal(message=''){
  pause?.controller.abort();pause=undefined;
  e.pausePreview.stop();
  by('pauseReview').hidden=by('pauseTrials').hidden=true;
  by('accept').disabled=true;by('accept').onclick=null;by('accept').textContent='Toepassen';
  by('proposal').textContent=message;
 }
 const paint=()=>{
  const doc=e.activeDraft();if(!doc)return;
  for(const [k,c] of Object.entries(controls))c.value=doc[k]??defaults[k];
  controls.outputSize.disabled=doc.outputRatio==='original';
  clearProposal();
 };
 window.addEventListener('cv-editor-paint',paint);paint();
 const saved=()=>JSON.parse(localStorage.getItem('cv.profiles.1')||'[]');
 const profiles=by('profiles'),msg=by('styleMessage');
 profiles.onchange=()=>{by('measurement').textContent=saved()[profiles.selectedIndex]?.summary||''};
 function refresh(){profiles.replaceChildren(...saved().map(p=>new Option(p.name)));profiles.onchange()}
 refresh();
 function save(name,p){
  if(!name)throw Error('Geef het profiel een naam.');
  localStorage.setItem('cv.profiles.1',JSON.stringify([{name,...p},...saved().filter(x=>x.name!==name)]));
  refresh();msg.textContent='Bewaard in deze browser.';
 }
 by('saveStyle').onclick=()=>{
  try{
   const settings=styleSettings(e.activeDraft());
   save(by('profileName').value.trim(),{settings,summary:'Eigen montage-, kleur- en uitvoerinstellingen'});
  }catch(err){msg.textContent=err.message}
 };
 by('measure').onclick=async()=>{
  const files=[...by('references').files],name=by('profileName').value.trim(),samples=[];
  if(!name||!files.length){msg.textContent='Kies een naam en minstens één video.';return}
  by('measure').disabled=true;
  try{
   for(const file of files){
    msg.textContent='Meten · '+file.name;
    const body=new FormData();body.append('video',file);
    const r=await fetch('/api/reference',{method:'POST',body}),data=await r.json();
    if(!r.ok)throw Error(data.error);
    samples.push(data);
   }
   const avg=k=>samples.reduce((sum,s)=>sum+s[k],0)/samples.length;
   const clamp=(n,m)=>Math.max(-m,Math.min(m,n));
   save(name,{samples,settings:{brightness:clamp((avg('mean')-125)/510,.15),contrast:1+clamp((avg('contrast')-55)/160,.3),saturation:1+clamp((avg('chroma')-40)/120,.45)},
    summary:samples.map(s=>s.width+'×'+s.height+' · '+s.cuts.length+' vermoedelijke wisselingen · '+s.shotSeconds.toFixed(1)+' s/shot · beeldverschil '+s.change.toFixed(1)).join(' / ')+' · Geschatte kleurcorrectie en optioneel gedeeld formaat. De meting gebruikt geen referentiemedia in de uitvoer.'});
  }catch(err){msg.textContent=err.message}finally{by('measure').disabled=false}
 };
 by('applyStyle').onclick=()=>{
  const p=saved()[profiles.selectedIndex];if(!p){msg.textContent='Bewaar eerst een profiel.';return}
  const settings=styleSettings(p.settings);
  if(p.samples&&by('matchRatio').checked){
   const ratio=p.samples[0]?.aspect;
   if(!ratio||!p.samples.every(s=>s.aspect===ratio)){msg.textContent='Geen gedeeld standaardformaat. Schakel formaatmatching uit.';return}
   settings.outputRatio=ratio;
   if(ratio!=='9:16'&&!window.cvVersions?.isProtected(e.activeDraft(),'outputRatio'))settings.layout='fit';
  }
  for(const k of ['brightness','contrast','saturation'])settings[k]=defaults[k]+((settings[k]??defaults[k])-defaults[k])*by('strength').value/100;
  const draft=e.activeDraft();if(!draft)return;
  const keepRatio=settings.outputRatio&&settings.outputRatio!==draft.outputRatio&&window.cvVersions?.isProtected(draft,'outputRatio');
  e.editDoc(d=>cvTitles.preset(d,settings));
  msg.textContent=keepRatio?'De beeldverhouding blijft gelijk vanwege je bescherming bij Versies.':'Profiel toegepast op het concept.';
 };
 const stale='De montage is gewijzigd. Vraag een nieuw voorstel aan.';
 function fresh(job){
  if(!job||pause!==job)return false;
  const clip=e.currentClip(),doc=e.activeDraft();
  if(clip?.id===job.id&&doc===job.doc&&JSON.stringify(doc)===job.snapshot&&
     (job.revision===undefined||e.matches(job.id,job.revision)))return true;
  clearProposal(stale);
  return false;
 }
 function showPause(job){
  if(!fresh(job))return;
  e.pausePreview.stop();
  const hit=job.proposals[job.index];
  if(!hit){clearProposal('De pauzes zijn overgeslagen. De montage blijft gelijk.');return}
  const part=job.doc.segments[hit.part];
  if(!part||!Number.isInteger(hit.part)||!Number.isFinite(hit.start)||!Number.isFinite(hit.end)||
     hit.start<=part.start||hit.end>=part.end||hit.end-hit.start<=.85){
   clearProposal('Dit voorstel past niet in de montage.');return;
  }
  const seconds=t=>t.toFixed(2).replace('.',',');
  by('proposal').textContent='Pauze '+(job.index+1)+' van '+job.proposals.length+' · deel '+(hit.part+1)+
   ' · bron '+seconds(hit.start)+'–'+seconds(hit.end)+' s. Beluister voor en na. Blijft de reactie intact als je '+
   seconds(hit.end-hit.start)+' seconde weghaalt?'+(job.limited?' De eerste acht pauzes zijn onderzocht.':'');
  by('pauseTrials').hidden=false;
  by('accept').textContent='Deze pauze inkorten';by('accept').disabled=false;
  by('accept').onclick=()=>{
   if(!fresh(job)||job.proposals[job.index]!==hit)return;
   const next=structuredClone(e.activeDraft());
   next.segments.splice(hit.part,1,{start:part.start,end:hit.start},{start:hit.end,end:part.end});
   const {start,end}=cvCut.bounds(job.doc.segments);
   if(!cvCut.validated(next.segments,start,end,e.currentClip(),next.speed??1)){
    clearProposal('Deze knip past niet op de tijdlijn.');return;
   }
   clearProposal();
   e.commit(next,undefined,{keepTitle:true});
   if(e.activeDraft()===next){
    by('proposal').textContent='Deze pauze is ingekort. De bron is behouden.';
    by('undoCommand').focus({preventScroll:true});
   }
  };
 }
 async function requestPause(){
  const clip=e.currentClip(),doc=e.activeDraft();
  if(!clip||!doc)return;
  if(!e.pausePreview.ready()){clearProposal('Kies Bewerkt en wacht tot de video geladen is.');return}
  e.video.pause();
  const job=pause={id:clip.id,doc,snapshot:JSON.stringify(doc),controller:new AbortController(),index:0};
  by('pauseReview').hidden=false;
  by('proposal').textContent='Ik controleer het brongeluid tussen de zinnen…';
  try{
   const saved=await e.saveDraft();
   if(!fresh(job))return;
   job.revision=e.currentClip().revision;
   if(!saved||!Number.isSafeInteger(job.revision)||!e.matches(job.id,job.revision)){
    clearProposal('Controleer eerst of de montage is opgeslagen.');return;
   }
   const result=await post('/api/clips/'+job.id+'/pause-review',{revision:job.revision},job.controller.signal);
   if(!fresh(job))return;
   if(result.id!==job.id||result.revision!==job.revision||!Array.isArray(result.proposals)){clearProposal(stale);return}
   if(!result.proposals.length){clearProposal(result.message||'Geen duidelijke pauze gevonden.');return}
   job.proposals=result.proposals;job.limited=result.limited;showPause(job);
  }catch(problem){
   if(pause===job)clearProposal(problem.message||'Het brongeluid kon niet worden gecontroleerd.');
  }
 }
 for(const [id,after] of [['pauseBefore',false],['pauseAfter',true]]){
  const button=by(id);
  button.onclick=()=>{if(fresh(pause)&&pause.proposals)e.pausePreview.play(pause.proposals[pause.index],button,after)};
 }
 by('pauseSkip').onclick=()=>{
  if(fresh(pause)&&pause.proposals){pause.index++;showPause(pause)}
 };
 by('pauseClear').onclick=()=>{clearProposal();by('command').focus()};
 window.addEventListener('cv-state',()=>{if(pause)fresh(pause)});
 for(const event of ['cv-editor-seek','hashchange']){
  window.addEventListener(event,()=>{if(pause)clearProposal()});
 }
 by('montageAssistant').ontoggle=()=>{if(!by('montageAssistant').open&&pause)clearProposal()};
 by('montageAssistant').onkeydown=event=>{
  if(event.key==='Escape'&&pause){event.preventDefault();by('pauseClear').click()}
  if(event.key==='Enter'&&event.target===by('command')&&!event.isComposing){event.preventDefault();by('suggest').click()}
 };
 by('suggest').onclick=()=>{
  clearProposal();
  const q=by('command').value.trim().toLowerCase(),draft=e.activeDraft(),d=structuredClone(draft);
  const number=Number(q.match(/\d+(?:[.,]\d+)?/)?.[0]?.replace(',','.')),skip=/eerste|first/.test(q);
  const desc=by('proposal');by('accept').disabled=true;
  if(!q||/^(niet|geen|don't)\b/.test(q)){desc.textContent='Geef één opdracht.';return}
  const profile=saved().find(p=>q==='gebruik '+p.name.toLowerCase()||q==='use '+p.name.toLowerCase());
  if(profile){cvTitles.preset(d,styleSettings(profile.settings));desc.textContent='Gebruik opgeslagen instellingen van '+profile.name+'.'}
  else if(/\b(?:stiltes?|silences?)\b/.test(q)){
   if(/^(?:(?:verwijder|knip|controleer|zoek|remove|trim|check|find)\s+)?(?:(?:de|alle|the|all)\s+)?(?:stiltes?|silences?)(?:\s+(?:tussen ondertitels|controleren|inkorten|verwijderen|weghalen|weg))?[.!?]?$/.test(q))void requestPause();
   else desc.textContent='Typ “stiltes” voor een luisterproef per pauze.';
   return;
  }
  else if(/rood|red highlight/.test(q)){d.accent='FF3434';d.emphasis=true;desc.textContent='Gesproken woorden rood markeren waar woordtijdcodes bestaan.'}
  else if(/kleiner|smaller/.test(q)){d.captionSize=Math.max(38,(d.captionSize||76)-10);desc.textContent='Ondertitels naar '+d.captionSize+' px.'}
  else if(number>0&&/sec|second/.test(q)){
   let left=number*(d.speed??1);const result=[];
   for(const {start,end} of d.segments){
    const take=Math.min(end-start,left);
    if(skip?end-start>take:take>0)result.push(skip?{start:start+take,end}:{start,end:start+take});
    left-=take;
   }
   if(left>.001||!result.length||result.some(s=>s.end-s.start<.04)){desc.textContent='Deze duur past niet in de montage.';return}
   d.segments=result;desc.textContent=(skip?'Verwijder de eerste ':'Behoud de eerste ')+number+' seconden.';
  }else{
   const id=/cinema|filmisch/.test(q)?'cinema':/clean viral/.test(q)?'clean':/funny/.test(q)?'funny':/original|origineel/.test(q)?'original':/viral streamer/.test(q)?'viral-streamer':/podcast/.test(q)?'podcast':/high.energy/.test(q)?'high-energy':/spreker|speaker/.test(q)?'speaker':'';
   if(id==='cinema'){
    cvTitles.preset(d,{brightness:-.065,contrast:1.16,saturation:.82,captionSize:46,captionOutline:3,accent:'EF3434',emphasis:true,wordsPerGroup:2});
    desc.textContent='Donkerder beeld, meer contrast en korte ondertitels met rood accent. Voor muziek en shots gebruik je Cinematic Beat Edit.';
   }else if(!id||!studioPresets[id]){desc.textContent='Opdracht niet herkend. Probeer een van de voorbeelden.';return}
   else {cvTitles.preset(d,{...studioPresets[id].settings,preset:id});desc.textContent='Pas '+studioPresets[id].label+' toe.';}
  }
  if(Object.keys(d).some(key=>window.cvVersions?.isProtected?.(draft,key)&&JSON.stringify(d[key])!==JSON.stringify(draft[key]))){
   desc.textContent='Ontgrendel eerst het onderdeel dat je wilt aanpassen.';return;
  }
  if(JSON.stringify(d)===JSON.stringify(draft)){desc.textContent='Geen wijziging mogelijk.';return}
  by('accept').disabled=false;by('accept').onclick=()=>{if(e.activeDraft()===draft)e.commit(d)};
 };
 by('command').oninput=()=>clearProposal();
 by('undoCommand').onclick=()=>e.restoreHistory('undo');
 // This scratchpad never saves a social draft. Keep manual alternatives
 // separate by clip and platform, even when the editor changes underneath it.
 const scratch=new Map();
 const sheet=by('copySheet'),copyField=id=>sheet.querySelector('#'+id);
 const textBox=copyField('ideas'),status=copyField('copied'),variants=copyField('copyVariants');
 let visibleKey,visibleDraft;
 function refreshCopy(){
  const item=e.currentClip(),doc=e.activeDraft(),platform=copyField('copyPlatform').value;
  const key=item?.id+'-'+platform;
  if(key===visibleKey&&doc===visibleDraft)return;
  visibleKey=key;visibleDraft=doc;
  variants.replaceChildren();
  textBox.value=scratch.get(key)||'';
  copyField('copyText').disabled=!textBox.value.trim();
  status.textContent=scratch.has(key)?'Je eigen tekst is bewaard. Controleer of hij nog past.':'Kladblok per clip, zolang de studio open is.';
  copyField('copyIdeas').disabled=!doc;
 }
 window.addEventListener('cv-editor-paint',refreshCopy);
 copyField('copyPlatform').onchange=refreshCopy;
 sheet.ontoggle=refreshCopy;
 refreshCopy();
 textBox.oninput=()=>{
  scratch.set(visibleKey,textBox.value);
  copyField('copyText').disabled=!textBox.value.trim();
  variants.replaceChildren();
  status.textContent='Je eigen tekst blijft hier staan zolang de studio open is.';
 };
 copyField('copyIdeas').onclick=()=>{
  refreshCopy();
  const item=e.currentClip(),doc=e.activeDraft(),p=copyField('copyPlatform').value;
  const y=p==='youtube',src=source(item?.sourceId);
  const {options,values,review}=cvPublication.propose(doc,{creator:src?.creator,name:src?.name,originalUrl:src?.originalUrl});
  const tags=cvPublication.hashtags(p,values.hashtags);
  const currentKey=visibleKey;
  function show(text,btn){
   if(currentKey!==visibleKey||doc!==e.activeDraft())return refreshCopy();
   textBox.value=text;
   for(const node of variants.children)node.setAttribute('aria-pressed',String(node===btn));
   copyField('copyText').disabled=!text;
   status.textContent='Controleer de woorden en de bron. Er wordt niets geplaatst.';
  }
  variants.replaceChildren();
  const manual=scratch.has(currentKey);
  const add=(name,text,example)=>{
   const b=document.createElement('button');
   b.type='button';
   if(example){
    const small=document.createElement('small');small.textContent=name;
    b.append(small,document.createTextNode(example));
   }else b.textContent=name;
   b.setAttribute('aria-pressed',String(textBox.value===text));b.onclick=()=>show(text,b);
   variants.append(b);
  };
  if(manual)add('Je eigen tekst',scratch.get(currentKey));
  options[p].forEach(({text,label},i)=>{
   const full=[text,y&&values.description,tags].filter(Boolean).join(y?'\n\n':'\n');
   if(!i&&!manual)show(full);
   if(options[p].length>1||manual)add(label,full,text);
  });
  if(!options[p].length)variants.replaceChildren();
  if(!options[p].length)status.textContent=review?'Controleer de clip op bedreigingen of privégegevens voordat je tekst schrijft.':'Te weinig context in dit fragment. Schrijf zelf wat je ziet.';
  else if(manual)status.textContent='Bekijk een voorstel of ga terug naar je eigen tekst.';
 };
 copyField('copyText').onclick=async()=>{
  const text=textBox.value;
  if(!text.trim())return;
  try{await navigator.clipboard.writeText(text);status.textContent='Gekopieerd.'}
  catch{textBox.select();status.textContent='Gebruik Ctrl+C.'}
 };
})();

// Keep old Night Shift project files available inside the studio. Load only on
// demand. Retain the user's edits in each timeline until the studio is closed.
(function(){
 if(typeof document==='undefined')return;
 const box=document.querySelector('#motionProject');
 const stage=document.querySelector('#motionStage');
 const open=document.querySelector('#openMotion');
 const close=document.querySelector('#closeMotion');
 if(!box||!open||!stage||!close)return;
 function pause(){
  for(const frame of stage.children)frame.contentDocument?.querySelector('audio')?.pause();
 }
 function version(original){
  pause();
  const id=original?'motionOriginal':'motionLatest';
  let frame=document.getElementById(id);
  if(!frame){
   frame=document.createElement('iframe');
   frame.id=id;
   frame.title=original?'Night Shift · oude tijdlijn':'Night Shift · nieuwe tijdlijn';
   frame.onload=()=>{
    const doc=frame.contentDocument;
    const back=doc.querySelector('header a'),toggle=doc.querySelector('#version');
    if(back)back.hidden=true;
    if(toggle)toggle.onclick=e=>{e.preventDefault();version(!original)};
   };
   frame.src='/motion/index.html'+(original?'?original':'');
   stage.append(frame);
  }
  for(const item of stage.children)item.hidden=item!==frame;
 }
 open.onclick=()=>{
  document.querySelector('#samplePlayer')?.pause();
  if(!stage.childElementCount)version(false);
  box.showModal();
  close.focus();
 };
 close.onclick=()=>box.close();
 box.addEventListener('close',pause);
 window.addEventListener('hashchange',()=>{if(box.open&&location.hash!=='#templates')box.close()});
})();
