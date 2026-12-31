(()=>{
const box=$('#publishDialog'),T=PlanTime;
const send=(a,b={})=>post('/api/publishing/'+a,b);
const names={youtube:'YouTube',tiktok:'TikTok'};
const uploadPages={youtube:'https://www.youtube.com/upload',tiktok:'https://www.tiktok.com/upload'};
const labels={account:'Account',route:'Bestemming',mode:'Moment',local:'Europe/Amsterdam',offset:'UTC-offset',language:'Publiekstaal',title:'Titel',description:'Beschrijving',hashtags:'Hashtags',tags:'Zoektags, gescheiden door komma’s',category:'Categorie-ID',playlist:'Playlist (zelf toevoegen)',match:'Playlist bij trefwoord',cover:'Omslagvoorstel in seconden',privacy:'Zichtbaarheid',kids:'Speciaal voor kinderen',paid:'Betaalde promotie',synthetic:'AI-gebruik volgens YouTube (controleer ook muziek)',audit:'Niet-private uploads toegestaan voor dit API-project',hook:'Extra openingszin (optioneel)',caption:'Bijschrift',interactions:'Interacties (zelf instellen)'};
const yn={yes:'Ja',no:'Nee'};
const choices={language:{nl:'Nederlands',en:'Engels'},mode:{now:'Nu plaatsen',later:'Inplannen'},privacy:{private:'Privé',public:'Openbaar',unlisted:'Verborgen'},kids:yn,paid:yn,synthetic:yn,audit:yn};
const stamp=ms=>new Intl.DateTimeFormat('nl-NL',{timeZone:T.zone,dateStyle:'medium',timeStyle:'long'}).format(ms);
const thumb=id=>'<img alt="" width="44" height="70" src="/api/clips/'+encodeURIComponent(id)+'/thumbnail">';
const button=(a,title,data='')=>'<button type="button" data-action="'+a+'" data-arg="'+esc(data)+'">'+esc(title)+'</button>';
const note=s=>{if($('#planNote'))$('#planNote').textContent=s};
let items=[],jobs=[],drafts=[],tiktokTimes=[],current,session=0,review;
let pending=Promise.resolve();
function body(x){return {id:x.id,p:x.p,d:x.d,version:x.version,key:x.key,locks:x.locks}}
function save(x){
 const copy=structuredClone(body(x));
 pending=pending.then(async()=>{
  const r=await send('planSave',{...copy,version:x.version});x.version=r.version;x.unsaved=false;x.failed=null;
  if(current===x)$('#planProposal')?.remove();
 }).catch(e=>{x.failed=e.message;note(e.message)});
 return pending;
}
function invalidate(){
 review=null;
 $('#planReview')?.replaceChildren();
}
function shell(){
 if(!box.open)box.showModal();
 box.innerHTML='<div class="actions">'+button('close','Sluiten')+button('list','Alle lokale taken')+button('calendar','Kalender')+(items.length?button('edit','Concepten'):'')+'</div><h2>Lokale taken en concepten</h2><p>Europe/Amsterdam · Houd pc en CLIPVERSE actief voor lokale herinneringen en TikTok-inboxlevering gedurende de gekozen minuut. YouTube voert een bevestigde planning zelf uit.</p><strong role="status" id="planNote"></strong><div id="planPanel"></div>';
}
async function load(){
 await pending;
 ({jobs,drafts,tiktokTimes=[]}=await send('planList'));
}
const weekKey=p=>p==='tiktok'?'cv-week-tiktok':'cv-week';
const weekPlan=p=>JSON.parse(localStorage.getItem(weekKey(p))||'null')||{days:[1,2,3,4,5,6,0],times:p==='tiktok'?T.tiktok.times:['19:00']};
function ttSlots(ids,days,times,locked=[]){
 const selected=new Set(ids);
 const other=drafts.filter(r=>r.p==='tiktok'&&!selected.has(r.clip)&&r.d.local).map(r=>r.d.local);
 const reserved=[...new Set([...tiktokTimes,...other.concat(locked).flatMap(T.options)])];
 return T.slots(ids,days,times,[],Date.now(),reserved);
}
const used=()=>[...jobs.filter(j=>j.at&&!j.retryable).map(j=>T.local(j.at)),...drafts.filter(r=>!items.some(i=>i.id===r.clip)).map(r=>r.d.local)];
function details(d){
 const display={...d};if(d.mode==='now'){delete display.local;delete display.offset}else if(d.offset)display.offset=offsets(d)[d.offset]||'';
 return Object.entries(display).filter(([,v])=>v).map(([k,v])=>esc(labels[k]||k)+' · '+esc(choices[k]?.[v]||({upload:'API-overdracht',reminder:'Lokale herinnering'})[v]||v)).join('\n');
}
function card(j){
 const remote=j.remote&&j.platform==='youtube'&&j.at&&!j.running&&!/^(Geannuleerd|Gepubliceerd)/.test(j.status);
 const delivery={uploaded:'Upload voltooid',inbox:'Naar inbox verzonden',completed:'Plaatsing gemeld · openbare zichtbaarheid onbekend',published:'Openbare publicatie bevestigd'}[j.delivery];
 return '<article data-job="'+esc(j.id)+'">'+thumb(j.clip)+' <b>'+esc(names[j.platform])+' · '+esc(j.name)+'</b><p>'+esc(j.title||j.settings?.title||j.clip)+' · r'+j.revision+'</p>'+stamp(j.at||Date.parse(j.created))+'<p>'+esc(j.status)+(j.running?' '+j.percent+'%':'')+'</p>'+
 (j.publicationIssue?'<p class="cv-quality-notice">'+esc(j.publicationIssue)+'</p>':'')+
 (delivery&&delivery!==j.status?'<p>'+esc(delivery)+'</p>':'')+
 (j.reminder&&!j.waiting&&!j.seen&&!j.retryable?button('seen','Herinnering afhandelen'):'')+
 (j.observed&&Date.parse(j.observed)!==j.at?'<p>Platform meldt '+esc(j.observed)+'</p>':'')+
 (j.link?'<a target="_blank" rel="noreferrer" href="'+safeUrl(j.link)+'">Video openen</a> ':'')+
 (j.settings?'<details><summary>Gegevens</summary><pre>'+details(j.settings)+'</pre>'+esc(j.hash)+'</details>':'')+
 (j.remote&&!j.running?button('check','Status controleren'):'')+
 (j.waiting||j.running||remote?button('cancel',j.running?'Overdracht stoppen':'Annuleren'):'')+
 (j.waiting||remote?button('move','Verzetten'):'')+button('open',j.retryable?'Opnieuw beoordelen':'Concept openen',j.clip)+'</article>';
}
async function list(jobId){
 ++session;
 invalidate();shell();const panel=$('#planPanel');await load();
 if(panel!==$('#planPanel'))return;
 const records=jobs.filter(j=>!jobId||j.id===jobId).sort((a,b)=>(a.at||Date.parse(a.created))-(b.at||Date.parse(b.created)));
 const html=records.map(card).join('')||(jobId?'<p>Deze taak bestaat niet meer. Herlaad de kalender.</p>':'<p>Nog geen opdrachten.</p>');
 panel.innerHTML=jobId?html:html+'<h3>Opgeslagen concepten</h3>'+drafts.map(r=>button('open-'+r.p,names[r.p]+' · '+(r.d.title||r.d.caption||r.d.hook||r.clip)+' · '+(r.d.local||''),r.clip)).join('');
 if(records.some(j=>j.running||j.waiting||j.status==='Gepland bij YouTube'||j.status.startsWith('TikTok verwerkt')||j.status.startsWith('Upload voltooid'))){
  setTimeout(()=>{if(panel===$('#planPanel')&&!panel.querySelector('details[open]'))list(jobId).catch(e=>note(e.message))},records.some(j=>j.running)?2000:30000);
 }
}
function offsets(d){
 const opts=T.options(d.local);
 return Object.fromEntries(opts.map(ms=>[ms,'UTC+'+(Date.parse(d.local+'Z')-ms)/3600000]));
}
function field(x,k,opts=choices[k]){
 const v=x.d[k]||'';
 if(k==='offset'&&Object.keys(opts).length!==2)return '<p>'+esc(Object.values(opts)[0]||'Kies een geldige tijd')+'</p>';
 const input=opts?'<select name="'+k+'"><option value="">Nog kiezen</option>'+Object.entries(opts).map(([key,title])=>'<option value="'+esc(key)+'" '+(key===v?'selected':'')+'>'+esc(title)+'</option>').join('')+'</select>':
 ['local','cover'].includes(k)?'<input name="'+k+'" type="'+(k==='local'?'datetime-local':'number')+'" step="'+(k==='local'?60:.01)+'" value="'+esc(v)+'">':'<textarea rows="2" name="'+k+'">'+esc(v)+'</textarea>';
 return '<div class="planField"><label>'+labels[k]+input+'</label><small data-origin="'+k+'">'+(x.locks[k]?'Zelf aangepast':!v?k==='hook'?'Mag leeg blijven':'Keuze nodig':x.pref?.[k]===v?'Accountvoorkeur':'Voorgesteld')+'</small>'+(k!=='hook'&&Object.hasOwn(x.values,k)?button('regen','Opnieuw voorstellen',k):'')+'</div>';
}
function alternatives(x){
 const list=x.options||[];
 if(!list.length)return '';
 return '<details class="otherPostText"><summary>'+(x.p==='youtube'?'Titelvoorstellen':'Bijschriften')+
  ' · '+list.length+'</summary><small>Alleen kopiëren. Je concept en planning blijven staan.</small>'+
  list.map((item,i)=>'<div class="planField"><small>'+esc(item.label)+'</small><p>'+esc(item.text)+'</p>'+
   button('copyVariant','Kopieer deze '+(x.p==='youtube'?'titel':'zin'),String(i))+'</div>').join('')+'</details>';
}
function edit(){
 const previousVideo=box.querySelector('video[data-clip]');
 invalidate();shell();
 const x=current,g=x.p==='youtube',d=x.d,u=x.accounts[x.p].profile,m=x.media;
 const fields=ks=>ks.map(k=>field(x,k)).join('');
 const route={reminder:'Lokale herinnering'};
 const account=x.accounts[x.p],ready=u&&account.approved&&account.required?.every(scope=>account.granted?.includes(scope));
 if(ready&&!x.publicationIssue)route.upload=g?'YouTube-upload':'Verzenden naar TikTok-inbox';
 const slots=weekPlan(x.p);
 $('#planPanel').innerHTML=(g?'':'<p>TikTok · Maximaal vier per dag met minimaal drie uur ertussen. Gebruik eigen beelden of voeg je eigen verhaal en analyse toe. Alleen nieuwe ondertitels of een andere uitsnede kunnen nog steeds als hergebruik gelden.</p>')+'<div class="planSplit"><div><div class="actions">'+items.map((y,i)=>button('pick',names[y.p]+' · '+(y.title||y.id)+(y===x?' ✓':''),i)).join('')+'</div>'+
 (x.publicationIssue?'<p class="cv-quality-notice">'+esc(x.publicationIssue)+'</p>':'')+
 '<video data-clip="'+esc(x.key)+'" controls preload="metadata" poster="/api/clips/'+encodeURIComponent(x.id)+'/thumbnail" src="/api/clips/'+encodeURIComponent(x.id)+'/video?v='+x.key+'"></video>'+
 '<p>Revisie '+x.revision+' · '+m.width+' × '+m.height+' · '+m.duration.toFixed(2)+' s'+'</p><h3>'+names[x.p]+'-voorbeeld</h3><pre id="copyPreview"></pre><p id="limits"></p>'+button('copy','Tekst kopiëren')+' <a download href="/api/clips/'+encodeURIComponent(x.id)+'/download">'+
 (x.publicationIssue?'Proefmontage downloaden</a>':'MP4 downloaden</a> · <a target="_blank" rel="noreferrer" href="'+uploadPages[x.p]+'">Zelf uploaden</a>')+alternatives(x)+
 '<details><summary>Wekelijkse tijdsloten</summary>'+['Zo','Ma','Di','Wo','Do','Vr','Za'].map((day,i)=>'<label class="inline"><input type="checkbox" class="weekDay" value="'+i+'" '+(slots.days.includes(i)?'checked':'')+'>'+day+'</label>').join('')+'<label>Aantal per dag<input id="dailyCount" type="number" min="1" max="'+(g?24:T.tiktok.max)+'" value="'+slots.times.length+'"></label><div id="weekTimes">'+slots.times.map(t=>'<input type="time" value="'+esc(t)+'">').join('')+'</div>'+button('slots','Tijden verdelen')+'</details></div>'+
 '<div><h3>'+names[x.p]+' · '+esc(x.title)+'</h3><p>'+(x.reviewText?'Controleer de montage op privégegevens of bedreigingen. ':x.missing?'Te weinig context voor een voorstel. Vul zelf een passende tekst in. ':'Citaten blijven in de brontaal. ')+(u?esc(account.status):esc(account.status||'Geen account')+'. Koppel via Instellingen → Accounts voor API-overdracht.')+'</p>'+
 (x.unsaved?'<p id="planProposal">Voorstel · nog niet opgeslagen. Kies Concept opslaan om dit voorstel te bewaren.</p>':'')+
 (jobs.some(j=>j.clip===x.id&&j.platform===x.p&&j.waiting)?'<p>Dit platform heeft een wachtende opdracht. Bij een wijziging vervalt die opdracht. Velden worden automatisch opgeslagen zodra je ze aanpast.</p>':'')+
 (jobs.some(j=>j.clip===x.id&&j.platform===x.p)?'<details><summary>Overdrachten voor dit platform</summary>'+jobs.filter(j=>j.clip===x.id&&j.platform===x.p).map(card).join('')+'</details>':'')+
 (!ready?'<p>'+(g?'Koppel je YouTube-kanaal.':'Registreer je TikTok-app, stel de omleidings-URL in en vraag toegang tot video.upload. Zonder toegang kun je zelf uploaden of een herinnering kiezen.')+'</p>'+button('setup','Accounts instellen'):'')+
 '<form id="planForm">'+field(x,'route',route)+field(x,'account',u?{[u.id]:u.name+' '+(u.handle||u.id)}:{})+fields(['mode','local'])+'<div id="offsets">'+field(x,'offset',offsets(d))+'</div>'+button('sync','Moment ook voor ander platform')+(items.length>2?button('batch','Account, route en voorkeuren naar andere '+names[x.p]+'-concepten'):'')+
 (g?fields(['language','title','description','hashtags','tags','category','match','playlist','privacy','kids','paid','synthetic','audit'])+
 '<p>YouTube gebruikt je titel, beschrijving, hashtags, zichtbaarheid, doelgroep en verklaringen. Stel reacties en playlist in YouTube Studio in. Voor planning met planningsrechten wordt de video direct privé geüpload en later openbaar.</p>':
 fields(['language','hook','caption','hashtags'])+field(x,'privacy',{private:'Alleen ik',friends:'Vrienden',public:'Iedereen'})+fields(['interactions'])+
 '<p>TikTok ontvangt alleen de MP4. Open de inboxmelding in TikTok, controleer de video en plaats die daar zelf. Kopieer desgewenst de tekst. Kies in TikTok de cover, zichtbaarheid, doelgroep, reacties, Duet, Stitch en verklaringen over commerciële of AI-inhoud. Een gekozen tijd plant uitsluitend de inboxlevering of een lokale herinnering.</p>')+
 field(x,'cover')+button('frame','Bekijk omslag')+(g?button('cover','Omslag downloaden'):'')+
 '<div class="planCover" role="status" aria-live="polite"></div>'+
 '<p>'+(g?'Pas de gedownloade omslag na verwerking toe in YouTube Studio, als je kanaal aangepaste miniaturen ondersteunt.':'Gebruik het omslagvoorstel als referentie bij het kiezen in TikTok.')+'</p>'+
 button('regen','Nieuwe tekst voor ongewijzigde velden')+(u?button('pref',g?'YouTube-voorkeuren bewaren':'TikTok-voorkeuren bewaren'):'')+
 '</form>'+button('save','Concept opslaan')+button('review','Dit item controleren')+'<div id="planReview"></div></div></div>';
 if(previousVideo?.dataset.clip===x.key)box.querySelector('video').replaceWith(previousVideo);
 $('#dailyCount').onchange=e=>{
  const wrap=$('#weekTimes'),n=Math.max(1,Math.min(g?24:T.tiktok.max,Math.floor(+e.target.value)));
  while(wrap.children.length>n)wrap.lastChild.remove();
  while(wrap.children.length<n)wrap.insertAdjacentHTML('beforeend','<input type="time">');
 };
 $('#planForm').onsubmit=e=>e.preventDefault();
 $('#planForm').oninput=e=>{
  const k=e.target.name;if(!k)return;
  invalidate();d[k]=e.target.value;x.locks[k]=true;
  if(k==='cover')box.querySelector('.planCover').replaceChildren();
  box.querySelector('[data-origin="'+k+'"]').textContent='Zelf aangepast';
  if(k==='local'){d.offset='';$('#offsets').innerHTML=field(x,'offset',offsets(d))}
  if(k==='route'&&d.route==='reminder'){d.account='';$('#planForm [name=account]').selectedIndex=0}
  preview();save(x);note('Gewijzigd · opnieuw controleren. Lokale wachttaken vervallen. Een bevestigde YouTube-planning blijft actief.');
  if(k==='language')box.querySelector('[data-action=regen][data-arg=""]').click();
 };
 preview();
}
function preview(){
 const {d,p}=current,g=p==='youtube';
 const text=g?[d.title,d.description,d.hashtags]:[d.hook,d.caption,d.hashtags];
 $('#copyPreview').textContent=text.filter(Boolean).join(g?'\n\n':'\n');
 let info=g?[...d.title].length+'/100 titel · '+new TextEncoder().encode(text.slice(1).filter(Boolean).join('\n\n')).length+'/5000 bytes · '+d.tags.length+'/500 zoektags':$('#copyPreview').textContent.length+'/2200 tekens';
 if(d.mode==='later')try{info+=' · '+stamp(T.resolve(d.local,d.offset))}catch(e){info+=' · '+e.message}
 $('#limits').textContent=info;
}
async function open(ids,platform,draftId){
 ids=[...new Set([ids].flat())];
 if(!ids.length)return error(Error('Selecteer eerst een geëxporteerde clip.'));
 const token=++session;items=[];invalidate();shell();note('Lokale voorstellen voorbereiden…');
 await load();
 if(token!==session)return;
 if(draftId&&!drafts.some(r=>r.id===draftId&&r.clip===ids[0]&&r.p===platform))return note('Dit concept bestaat niet meer. Herlaad de kalender.');
 const week=weekPlan('youtube'),tt=weekPlan('tiktok');
 const fixed=drafts.filter(r=>r.p==='tiktok'&&ids.includes(r.clip)&&r.d.local);
 const ttProposals=ttSlots(ids.filter(id=>!fixed.some(r=>r.clip===id)),tt.days,tt.times);
 const slots=T.slots(ids,week?.days||[0,1,2,3,4,5,6],week?.times||['19:00'],used());
 const missed=[];
 for(const id of ids){
  let r;try{r=await send('preview',{id,readOnly:true})}catch(e){missed.push(e.message);continue}
  if(token!==session)return;
  for(const p of Object.keys(names)){
   const {old,values,pref,missing,options}=r.plans[p],same=old?.key===r.key;
   const locks={...old?.locks};
   const d={...values,local:p==='tiktok'?ttProposals.get(id)||old?.d.local:slots.get(id)};
   for(const [k,v] of Object.entries(old?.d||{}))if(same||locks[k]&&!['kids','paid','synthetic','audit','mode','route','account'].includes(k))d[k]=v;
   if(same&&d.account&&d.account!==r.accounts[p].profile?.id){
    d.account='';d.route='';d.audit='';d.privacy='';missed.push('Account gewijzigd. Kies bestemming en zichtbaarheid opnieuw.');
   }
   if(!old&&r.draft)for(const k of ['title','caption','description','hashtags'])if(k in d&&r.draft[k]){d[k]=r.draft[k];locks[k]=true}
   const x={...r,id,p,values,pref,missing,options,reviewText:r.plans[p].review,locks,d,version:old?.version||0,variant:0};
   x.unsaved=!same||JSON.stringify(d)!==JSON.stringify(old.d);
   items.push(x);
  }
 }
 if(token!==session)return;
 if(items.length){current=items.find(x=>x.p===platform)||items[0];edit()}
 note(missed.join(' ')||current?.failed||'');
}
window.openPublication=ids=>open(ids).catch(e=>note(e.message));
box.onclose=()=>{session++;invalidate();box.replaceChildren()};
window.openLocalPlan=({jobId,draftId,clip,platform}={})=>{
 items=[];current=null;
 return (draftId?open(clip,platform,draftId):list(jobId)).catch(e=>note(e.message));
};
async function alerts(){
 const rows=await post('/api/publishing/planAlerts',{},AbortSignal.timeout(10000));
 const btn=$('#planAlert');btn.hidden=!rows.length;
 btn.textContent=rows.length+' herinnering(en) · '+rows.map(j=>names[j.platform]+' '+j.title).join(', ');
 btn.onclick=()=>window.openLocalPlan();
}
const reminders=window.clipQueue?.pollVisible?.(alerts,15000);
document.addEventListener('click',e=>{
 const b=e.target.closest('[data-publish]');
 if(b){e.preventDefault();window.openPublication(b.dataset.publish)}
});

box.onclick=async e=>{
 const b=e.target.closest('[data-action]');if(!b||b.disabled)return;
 const {action:a,arg}=b.dataset,x=current;
 const j=jobs.find(v=>v.id===b.closest('[data-job]')?.dataset.job);
 b.disabled=true;
 try{
  if(a==='setup'){await pending;if(x.failed)return;box.close();location.hash='settings';requestAnimationFrame(()=>{if($('#connections').hidden)document.querySelector('[aria-controls="connections"]').click();$('#connections').scrollIntoView({block:'nearest'})});return}
  if(a==='close')return box.close();
  if(a==='calendar'){box.close();location.hash='#calendar';return}
  if(a==='list'){await list();return}
  if(a==='open'||a.startsWith('open-')){
   await open(arg,j?.platform||a.slice(5));return;
  }
  if(a==='seen'){await send('planSeen',{jobId:j.id});await list();await (reminders?reminders.afterWrite():alerts());return}
  if(a==='check'){await send('planCheck',{jobId:j.id});await list();return}
  if(a==='cancel'||a==='move'){
   if(a==='move'&&!j.waiting){
    const local=prompt('Nieuw tijdstip Europe/Amsterdam (JJJJ-MM-DDTuu:mm)',T.local(j.at));
    if(!local)return;
    const opts=T.options(local);
    const offset=opts.length===2?opts[Number(prompt('1 voor UTC+2, 2 voor UTC+1'))-1]:opts[0];
    const at=T.resolve(local,offset);
    if(confirm('YouTube · '+j.name+' · '+j.account+' · '+j.title+' · r'+j.revision+'\n'+j.hash+'\n'+details(j.settings)+'\nVerzetten van '+stamp(j.at)+' naar '+stamp(at)+'?')){
     await send('planMove',{jobId:j.id,previous:j.at,hash:j.hash,local,offset,confirm:true});await list();
    }
   }else if(confirm(j.waiting?'Lokale opdracht annuleren? Bij verzetten moet je opnieuw goedkeuren.':j.running?'Overdracht stoppen? Controleer daarna of de dienst de video al heeft ontvangen.':'YouTube-planning annuleren en video privé laten? Controleer de bevestiging.')){
    await send('planCancel',{jobId:j.id});
    if(a==='move')await open(j.clip,j.platform);else await list();
   }
   return;
  }
  if(a==='pick')current=items[Number(arg)];
  if(a==='pick'||a==='edit')return edit();
  if(a==='copyVariant'){
   const v=x.options?.[Number(arg)];
   if(v){await navigator.clipboard.writeText(v.text);note('Gekopieerd. Je concept is ongewijzigd.')}
   return;
  }
  if(a==='copy'){await navigator.clipboard.writeText($('#copyPreview').textContent);note('Tekst gekopieerd.')}
  if(a==='frame'||a==='cover'){
   const at=Number(x.d.cover),video=box.querySelector('video'),target=box.querySelector('.planCover');
   const label=document.createElement('span');
   const stillCurrent=()=>current===x&&box.open&&target.contains(label)&&box.contains(target)&&box.contains(video);
   target.replaceChildren(label);
   try{
    if(!String(x.d.cover??'').trim()||!Number.isFinite(at)||at<0||at>=x.media.duration)throw Error('Kies een tijd binnen de clip.');
    label.textContent='Omslag laden…';
    video.pause();
    if(video.seeking||video.readyState<2||Math.abs(video.currentTime-at)>.001){
     await new Promise((resolve,reject)=>{
      const watch=new AbortController();
      const finish=err=>{
       clearTimeout(timer);
       watch.abort();
       if(err)reject(err);else resolve();
      };
      const failed=()=>finish(Error('Omslag niet geladen. Probeer het opnieuw.'));
      const timer=setTimeout(failed,5000);
      const ready=()=>{if(!video.seeking&&video.readyState>=2)finish()};
      video.addEventListener('seeked',ready,{signal:watch.signal});
      video.addEventListener('loadeddata',ready,{signal:watch.signal});
      video.addEventListener('error',failed,{signal:watch.signal});
      video.currentTime=at;
      ready();
     });
    }
    if(!stillCurrent())return;
    if(!video.videoWidth||Math.abs(video.currentTime-at)>.001)throw Error('Het beeld is veranderd. Kies de omslag opnieuw.');
    const canvas=document.createElement('canvas');
    canvas.width=video.videoWidth;canvas.height=video.videoHeight;
    canvas.getContext('2d').drawImage(video,0,0);
    const text='Omslag voor '+names[x.p]+' op '+at.toLocaleString('nl-NL',{maximumFractionDigits:3})+' s';
    label.textContent=text;
    canvas.setAttribute('role','img');
    canvas.setAttribute('aria-label',text);
    target.append(canvas);
    if(a==='frame')target.scrollIntoView({block:'nearest'});
    else{
     const link=document.createElement('a');
     link.download='clipverse-omslag.jpg';link.href=canvas.toDataURL('image/jpeg',.9);
     link.click();
    }
   }catch(error){
    if(stillCurrent()){
     label.textContent=error.message;
     target.scrollIntoView({block:'nearest'});
    }
   }
   return;
  }
  if(a==='pref'){
   await send('planPref',{...body(x),account:x.accounts[x.p].profile.id});note('Voorkeuren bewaard voor nieuwe voorstellen.');
  }
  if(a==='save'){await save(x);note(x.failed||'Concept opgeslagen.')}
  if(a==='regen'){
   invalidate();
   const r=await send('preview',{id:x.id,variant:++x.variant,language:x.d.language});
   if(x!==current||r.key!==x.key)throw Error('Open de actuele export opnieuw.');
   const result=r.plans[x.p],v=result.values;
   x.options=result.options;x.missing=result.missing;x.reviewText=result.review;
   const writing=['title','description','caption','tags','hashtags'];
   let changed=false;
   for(const k of Object.keys(v)){
    if(arg?k!==arg:!writing.includes(k)||x.locks[k])continue;
    if(v[k]===''||v[k]===x.d[k])continue;
    delete x.locks[k];x.d[k]=v[k];changed=true;
   }
   if(changed)save(x);
   edit();
   if(!changed)note('Geen ander voorstel. Je tekst blijft staan.');
  }
  if(a==='batch'){
   const keys=['account','route','category','interactions','privacy'];
   const other=items.filter(y=>y!==x&&y.p===x.p);
   if(confirm('Toepassen op '+other.length+' concepten? Zelf aangepaste velden blijven staan. Gewijzigde lokale opdrachten vereisen nieuwe goedkeuring.')){
    for(const y of other){
     for(const k of keys)if(!y.locks[k]&&x.d[k]){y.d[k]=x.d[k];y.locks[k]=true}
     await save(y);
    }
    note('Controleer elke bestemming afzonderlijk.');
   }
  }
  if(a==='sync'){
   const y=items.find(y=>y.id===x.id&&y.p!==x.p);
   if(confirm('Moment van '+names[y.p]+' vervangen?')){
    for(const k of ['mode','local','offset']){y.d[k]=x.d[k]||'';y.locks[k]=true}
    await save(y);note('Moment overgenomen. Controleer beide bestemmingen afzonderlijk.');
   }
  }
  if(a==='slots'){
   const days=[...box.querySelectorAll('.weekDay:checked')].map(el=>Number(el.value));
   const times=[...box.querySelectorAll('#weekTimes input')].map(el=>el.value);
   if(!days.length||times.includes('')||new Set(times).size!==times.length)throw Error('Kies dagen en unieke tijden.');
   const targets=items.filter(y=>y.p===x.p&&!y.locks.local&&!y.locks.mode);
   const locked=items.filter(y=>y.p===x.p&&!targets.includes(y)).map(y=>y.d.local);
   const ids=targets.map(y=>y.id);
   const slots=x.p==='tiktok'?ttSlots(ids,days,times,locked):T.slots(ids,days,times,used().concat(locked));
   if(!targets.length)throw Error('Alle momenten zijn handmatig ingesteld.');
   if(confirm('Alleen concepten aanpassen? Handmatige momenten blijven staan.\n'+targets.map(y=>[y.title,names[y.p],y.d.account||'Nog kiezen',slots.get(y.id)].join(' · ')).join('\n'))){
    localStorage.setItem(weekKey(x.p),JSON.stringify({days,times}));
    for(const y of targets){y.d.mode='later';y.d.local=slots.get(y.id);y.d.offset='';save(y)}
    edit();
   }
  }
  if(a==='review'){
   if(x.publicationIssue&&x.d.route!=='reminder')throw Error(x.publicationIssue);
   invalidate();await pending;if(x.failed)throw Error(x.failed);
   if(x.unsaved)throw Error('Kies eerst Concept opslaan om dit voorstel te controleren.');
   const snapshot=JSON.stringify(body(x));
   const r=await send('planReview',body(x));
   if(current!==x||snapshot!==JSON.stringify(body(x))||!$('#planReview'))return;
   review={...r,snapshot};
   const action=x.d.route==='reminder'?'Herinnering opslaan':x.p==='youtube'?'Nu uploaden'+(r.at?' en inplannen':''):r.at?'Inboxlevering inplannen':'Naar inbox sturen';
   $('#planReview').innerHTML='<fieldset><h3>'+names[x.p]+' · '+esc(r.name)+' · '+esc(r.account)+'</h3><b>'+esc(x.title)+' · revisie '+x.revision+'</b><p>SHA-256 '+esc(r.hash)+'</p><pre>'+details(x.d)+'</pre><p>'+(r.at?stamp(r.at):'Nu')+' · Europe/Amsterdam</p><label class="inline"><input id="planConsent" type="checkbox">Ik heb de rechten en keur dit specifieke item en deze instellingen goed.</label>'+button('confirm',action)+'</fieldset>';
   $('#planReview').scrollIntoView();
  }
  if(a==='confirm'){
   if(!review||!$('#planConsent').checked||review.snapshot!==JSON.stringify(body(x)))throw Error('Controleer en bevestig dit item.');
   const ticket=review.ticket;invalidate();
   await send('planConfirm',{...body(x),ticket,confirm:true});await list();
  }
 }catch(err){note((j?names[j.platform]+': ':x?names[x.p]+': ':'')+err.message)}finally{b.disabled=false}
};
})();
