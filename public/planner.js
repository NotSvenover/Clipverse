(()=>{
const box=$('#publishDialog'),T=PlanTime;
const send=(a,b={})=>post('/api/publishing/'+a,b);
const names={youtube:'YouTube',tiktok:'TikTok'};
const labels={account:'Account',route:'Bestemming',mode:'Moment',local:'Europe/Amsterdam',offset:'UTC-offset',language:'Publiekstaal',title:'Titel',description:'Beschrijving',hashtags:'Hashtags',tags:'Zoektags, gescheiden door komma’s',category:'Categorie-ID',playlist:'Playlist (zelf toevoegen)',match:'Playlist bij trefwoord',cover:'Omslagvoorstel in seconden',privacy:'Zichtbaarheid',kids:'Speciaal voor kinderen',paid:'Betaalde promotie',synthetic:'Realistisch gewijzigde of synthetische inhoud',audit:'Niet-private uploads toegestaan voor dit API-project',hook:'Opening',caption:'Bijschrift',interactions:'Interacties (zelf instellen)'};
const yn={yes:'Ja',no:'Nee'};
const choices={language:{nl:'Nederlands',en:'Engels'},mode:{now:'Nu plaatsen',later:'Inplannen'},privacy:{private:'Privé',public:'Openbaar',unlisted:'Verborgen'},kids:yn,paid:yn,synthetic:yn,audit:yn};
const stamp=ms=>new Intl.DateTimeFormat('nl-NL',{timeZone:T.zone,dateStyle:'medium',timeStyle:'long'}).format(ms);
const thumb=id=>'<img alt="" width="44" height="70" src="/api/clips/'+encodeURIComponent(id)+'/thumbnail">';
const button=(a,title,data='')=>'<button type="button" data-action="'+a+'" data-arg="'+esc(data)+'">'+esc(title)+'</button>';
const note=s=>{if($('#planNote'))$('#planNote').textContent=s};
let items=[],jobs=[],drafts=[],current,session=0,review,calendar=false,month=T.local(Date.now()).slice(0,7);
let pending=Promise.resolve();
function body(x){return {id:x.id,p:x.p,d:x.d,version:x.version,key:x.key,locks:x.locks}}
function save(x){
 const copy=structuredClone(body(x));
 pending=pending.then(async()=>{
  const r=await send('planSave',{...copy,version:x.version});x.version=r.version;
 }).catch(e=>{x.failed=e.message;note(e.message)});
 return pending;
}
function invalidate(){
 review=null;
 $('#planReview')?.replaceChildren();
}
function shell(){
 if(!box.open)box.showModal();
 box.innerHTML='<div class="actions">'+button('close','Sluiten')+button('list','Lijst')+button('calendar','Kalender')+(items.length?button('edit','Concepten'):'')+'</div><h2>Publicatieplanner</h2><p>Europe/Amsterdam · Houd pc en CLIPVERSE actief voor lokale herinneringen en TikTok-inboxlevering gedurende de gekozen minuut. YouTube voert een bevestigde planning zelf uit.</p><strong role="status" id="planNote"></strong><div id="planPanel"></div>';
}
async function load(){
 await pending;
 ({jobs,drafts}=await send('planList'));
}
const used=()=>[...jobs.filter(j=>j.at&&!j.retryable).map(j=>T.local(j.at)),...drafts.filter(r=>!items.some(i=>i.id===r.clip)).map(r=>r.d.local)];
function details(d){
 return Object.entries(d).filter(([,v])=>v).map(([k,v])=>esc(labels[k]||k)+' · '+esc(choices[k]?.[v]||({upload:'API-overdracht',reminder:'Lokale herinnering'})[v]||v)).join('\n');
}
function card(j){
 const remote=j.remote&&j.platform==='youtube'&&j.at&&!j.running&&!/^(Geannuleerd|Gepubliceerd)/.test(j.status);
 return '<article data-job="'+esc(j.id)+'">'+thumb(j.clip)+' <b>'+esc(names[j.platform])+' · '+esc(j.name)+'</b><p>'+esc(j.title||j.settings?.title||j.clip)+' · r'+j.revision+'</p>'+stamp(j.at||Date.parse(j.created))+'<p>'+esc(j.status)+(j.running?' '+j.percent+'%':'')+'</p>'+
 (j.link?'<a target="_blank" rel="noreferrer" href="'+safeUrl(j.link)+'">Video openen</a> ':'')+
 (j.settings?'<details><summary>Gegevens</summary><pre>'+details(j.settings)+'</pre>'+esc(j.hash)+'</details>':'')+
 (j.remote&&!j.running?button('check','Status controleren'):'')+
 (j.waiting||j.running||remote?button('cancel',j.running?'Overdracht stoppen':'Annuleren'):'')+
 (j.waiting||remote?button('move','Verzetten'):'')+button('open',j.retryable?'Opnieuw beoordelen':'Concept openen',j.clip)+'</article>';
}
async function list(){
 invalidate();shell();await load();
 const records=jobs.sort((a,b)=>(a.at||Date.parse(a.created))-(b.at||Date.parse(b.created)));
 let html='';
 if(calendar){
  const first=new Date(month+'-01T00:00Z');
  html=button('prev','←')+' '+month+' '+button('next','→')+'<div class="planGrid">'+['Ma','Di','Wo','Do','Vr','Za','Zo'].map(s=>'<b>'+s+'</b>').join('')+'<div></div>'.repeat((first.getUTCDay()+6)%7);
  for(let n=1;n<=new Date(Date.UTC(first.getUTCFullYear(),first.getUTCMonth()+1,0)).getUTCDate();n++){
   const day=month+'-'+String(n).padStart(2,'0');
   html+='<div>'+n+records.filter(j=>T.local(j.at||Date.parse(j.created)).startsWith(day)).map(card).join('')+'</div>';
  }
  html+='</div>';
 }else html=records.map(card).join('')||'<p>Nog geen opdrachten.</p>';
 $('#planPanel').innerHTML=html+'<h3>Opgeslagen concepten</h3>'+drafts.map(r=>button('open',names[r.p]+' · '+(r.d.title||r.d.hook||r.clip)+' · '+(r.d.local||''),r.clip)).join('');
}
function offsets(d){
 const opts=T.options(d.local);
 return Object.fromEntries(opts.map(ms=>[ms,'UTC+'+(Date.parse(d.local+'Z')-ms)/3600000]));
}
function field(x,k,opts=choices[k]){
 const v=x.d[k]||'';
 const input=opts?'<select name="'+k+'"><option value="">Nog kiezen</option>'+Object.entries(opts).map(([key,title])=>'<option value="'+esc(key)+'" '+(key===v?'selected':'')+'>'+esc(title)+'</option>').join('')+'</select>':
 ['local','cover'].includes(k)?'<input name="'+k+'" type="'+(k==='local'?'datetime-local':'number')+'" step="'+(k==='local'?60:.01)+'" value="'+esc(v)+'">':'<textarea rows="2" name="'+k+'">'+esc(v)+'</textarea>';
 return '<div class="planField"><label>'+labels[k]+input+'</label><small data-origin="'+k+'">'+(x.locks[k]?'Zelf aangepast':!v?'Keuze nodig':x.pref?.[k]===v?'Accountvoorkeur':'Voorgesteld')+'</small>'+(Object.hasOwn(x.values,k)?button('regen','Opnieuw voorstellen',k):'')+'</div>';
}
function edit(){
 invalidate();shell();
 const x=current,g=x.p==='youtube',d=x.d,u=x.accounts[x.p].profile,m=x.media;
 const fields=ks=>ks.map(k=>field(x,k)).join('');
 const route={reminder:'Lokale herinnering'};
 if(u)route.upload=g?'YouTube-upload':'Afronden in TikTok';
 const slots=JSON.parse(localStorage.getItem('cv-week')||'null')||{days:[1,2,3,4,5,6,0],times:['19:00']};
 $('#planPanel').innerHTML='<div class="planSplit"><div><div class="actions">'+items.map((y,i)=>button('pick',names[y.p]+' · '+(y.title||y.id)+(y===x?' ✓':''),i)).join('')+'</div>'+
 '<video controls preload="metadata" poster="/api/clips/'+encodeURIComponent(x.id)+'/thumbnail" src="/api/clips/'+encodeURIComponent(x.id)+'/video?v='+x.key+'"></video>'+
 '<p>Revisie '+x.revision+' · '+m.width+' × '+m.height+' · '+m.duration.toFixed(2)+' s · '+(m.height>=m.width&&m.duration<=180?'Shorts-formaat, indeling niet gegarandeerd':'Buiten Shorts-formaat')+'</p><h3>'+names[x.p]+'-voorbeeld</h3><pre id="copyPreview"></pre><p id="limits"></p>'+button('copy','Tekst kopiëren')+' <a download href="/api/clips/'+encodeURIComponent(x.id)+'/download">MP4 downloaden</a> · <a target="_blank" rel="noreferrer" href="https://www.'+x.p+'.com/upload">Zelf uploaden</a>'+
 '<details><summary>Wekelijkse tijdsloten</summary>'+['Zo','Ma','Di','Wo','Do','Vr','Za'].map((day,i)=>'<label class="inline"><input type="checkbox" class="weekDay" value="'+i+'" '+(slots.days.includes(i)?'checked':'')+'>'+day+'</label>').join('')+'<label>Aantal per dag<input id="dailyCount" type="number" min="1" max="24" value="'+slots.times.length+'"></label><div id="weekTimes">'+slots.times.map(t=>'<input type="time" value="'+esc(t)+'">').join('')+'</div>'+button('slots','Tijden verdelen')+'</details></div>'+
 '<div><h3>'+names[x.p]+' · '+esc(x.title)+'</h3><p>'+(x.missing?'Geen transcript. Controleer de tekst extra goed. ':'Citaten blijven in de brontaal. ')+(u?esc(x.accounts[x.p].status):'Koppel via Instellingen → Accounts voor API-overdracht.')+'</p>'+
 '<form id="planForm">'+field(x,'route',route)+field(x,'account',u?{[u.id]:u.name+' '+(u.handle||u.id)}:{})+fields(['mode','local'])+'<div id="offsets">'+field(x,'offset',offsets(d))+'</div>'+button('sync','Moment ook voor ander platform')+
 (g?fields(['language','title','description','hashtags','tags','category','match','playlist','privacy','kids','paid','synthetic','audit'])+'<p>Inplannen uploadt direct privé en maakt de video op het gekozen tijdstip openbaar. Playlist en omslag zelf toepassen. Geen melding aan abonnees.</p>':
 fields(['language','hook','caption','hashtags'])+field(x,'privacy',{private:'Alleen ik',friends:'Vrienden',public:'Iedereen'})+fields(['interactions'])+'<p>Alleen de MP4 gaat naar de inbox. Tekst, zichtbaarheid, interacties, doelgroep en verklaringen zelf invullen in TikTok.</p>')+
 field(x,'cover')+button('frame','Bekijk omslag')+'<p>Omslag is alleen een suggestie.</p>'+button('regen','Alle ontgrendelde velden opnieuw voorstellen')+(u?button('pref','Bewaar taal, categorie, playlistregel, zichtbaarheid en interacties voor dit account'):'')+
 '</form>'+button('save','Concept opslaan')+button('review','Dit item controleren')+'<div id="planReview"></div></div></div>';
 $('#dailyCount').onchange=e=>{
  const wrap=$('#weekTimes'),n=Math.max(1,Math.min(24,Math.floor(+e.target.value)));
  while(wrap.children.length>n)wrap.lastChild.remove();
  while(wrap.children.length<n)wrap.insertAdjacentHTML('beforeend','<input type="time">');
 };
 $('#planForm').onsubmit=e=>e.preventDefault();
 $('#planForm').oninput=e=>{
  const k=e.target.name;if(!k)return;
  invalidate();d[k]=e.target.value;x.locks[k]=true;
  box.querySelector('[data-origin="'+k+'"]').textContent='Zelf aangepast';
  if(k==='local'){d.offset='';$('#offsets').innerHTML=field(x,'offset',offsets(d))}
  if(k==='route'&&d.route==='reminder'){d.account='';$('#planForm').elements.account.value=''}
  preview();save(x);note('Gewijzigd · opnieuw controleren');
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
async function open(ids){
 ids=[...new Set([ids].flat())];
 if(!ids.length)return error(Error('Selecteer eerst een geëxporteerde clip.'));
 const token=++session;items=[];invalidate();shell();note('Lokale voorstellen voorbereiden…');
 await load();
 const slots=T.slots(ids,[0,1,2,3,4,5,6],['19:00'],used());
 const missed=[];
 for(const id of ids){
  let r;try{r=await send('preview',{id})}catch(e){missed.push(e.message);continue}
  if(token!==session)return;
  for(const p of Object.keys(names)){
   const {old,values,pref,missing}=r.plans[p],same=old?.key===r.key;
   const locks=old?.locks||{};
   const d={...values,local:slots.get(id)};
   for(const [k,v] of Object.entries(old?.d||{}))if(same||locks[k]&&!['kids','paid','synthetic','audit','mode','route','account'].includes(k))d[k]=v;
   if(!old&&r.draft)for(const k of ['title','caption','description','hashtags'])if(k in d&&r.draft[k]){d[k]=r.draft[k];locks[k]=true}
   const x={...r,id,p,values,pref,missing,locks,d,version:old?.version||0,variant:0};
   items.push(x);if(!same)await save(x);
  }
 }
 if(token!==session)return;
 if(items.length){current=items[0];edit()}
 note(missed.join(' ')||current?.failed||'');
}
window.openPublication=ids=>open(ids).catch(e=>note(e.message));
box.onclose=()=>{session++;invalidate();box.replaceChildren()};
$('#planner').onclick=()=>{items=[];list().catch(e=>note(e.message))};
document.addEventListener('click',e=>{
 const b=e.target.closest('[data-publish]');
 if(b){e.preventDefault();window.openPublication(b.dataset.publish)}
});

