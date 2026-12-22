(()=>{
 const saved='cv.twitch.channels', picked=new Set(), files=new Set();
 const channel=url=>/^(?:https?:\/\/(?:www\.)?twitch\.tv\/|@)?([a-z0-9_]{2,25})\/?(?:\?.*)?$/i.exec(String(url||'').trim())?.[1].toLowerCase();
 let favorites=new Set(), busy=false;
 try{favorites=new Set(JSON.parse(localStorage.getItem(saved)||'[]').map(channel).filter(Boolean))}catch{}
 const note=t=>$('#batchMessage').textContent=t;
 const persist=()=>{try{localStorage.setItem(saved,JSON.stringify([...favorites]))}catch{note('Favorieten kunnen alleen deze sessie worden bewaard.')}};
 const row=(id,set,text,extra='')=>`<div class="batchItem"><label><input type="checkbox" data-pick="${esc(id)}" ${set.has(id)?'checked':''} ${busy?'disabled':''}><span>${esc(text)}</span></label>${extra}</div>`;
 const sideKey=n=>'cv.camera.'+n;
 const side=n=>{try{return localStorage.getItem(sideKey(n))||'auto'}catch{return 'auto'}};
 const lock=n=>'<select aria-label="Hoofdcamera '+n+'" data-side="'+n+'">'+['auto','left','right'].map((v,i)=>'<option value="'+v+'" '+(side(n)===v?'selected':'')+'>'+['Auto','Links','Rechts'][i]+'</option>').join('')+'</select>';
 const status=t=>$('#radarStatus').textContent=t;
 let scanning=false,timer;
 async function scan(names,latestOnly=false){
  if(scanning)return;
  if(!names.length||names.length>6){$('#batchPicker').open=true;return status('Vink 1 tot 6 favorieten aan.')}
  scanning=true;$('#radarGo').disabled=true;status('Archieven doorzoeken en momenten vergelijken…');
  try{
   await post('/api/radar',{names,latestOnly,range:$('#radarLength').value,count:Number($('#radarCount').value),sides:Object.fromEntries(names.map(n=>[n,side(n)]))});
   status('De analyse en montage gebeuren lokaal.');
  }catch(e){status(e.message)}
  finally{scanning=false;$('#radarGo').disabled=false}
 }
 $('#radarStop').onclick=async()=>{try{await post('/api/radar/stop',{});status('Ophalen gestopt. Gestarte analyses blijven in de wachtrij.')}catch(e){status(e.message)}};
 $('#radarGo').onclick=()=>scan([...picked]);
 $('#radarAuto').onchange=e=>{
  clearInterval(timer);
  if(!e.target.checked)return status('Automatische controle uit.');
  if(!picked.size||picked.size>6){e.target.checked=false;return status('Kies eerst 1 tot 6 favorieten.')}
  timer=setInterval(()=>{if(picked.size&&!state.jobs.some(j=>active(j.status)))scan([...picked],true)},3600000);
  status('Uurcontrole actief voor aangevinkte favorieten. Sluit de studio om te stoppen.');
 };
 $('#ytLookup').onsubmit=async e=>{
  e.preventDefault();const out=$('#ytReplays');out.textContent='Opnames ophalen…';
  try{
   const rows=await post('/api/radar/youtube',{handle:e.target.querySelector('input').value.trim()});
   out.innerHTML=rows.map(r=>'<div class="batchItem"><span>'+esc(r.title)+' · '+Math.ceil(r.duration/60)+' min</span><button data-replay="'+esc(r.url)+'">Analyseer opname</button></div>').join('')||'Geen nieuwe opnames.';
  }catch(err){out.textContent=err.message}
 };
 $('#ytReplays').onclick=async e=>{
  const b=e.target;if(!b.dataset.replay)return;
  b.disabled=true;
  try{await post('/api/urls/generate',{url:b.dataset.replay,preset:'viral-streamer',range:'15-30',selection:'3',asr:true});b.textContent='In wachtrij'}
  catch(err){status(err.message);b.disabled=false}
 };
 $('#batchResults').addEventListener('click',async e=>{
  const b=e.target;if(!b.dataset.rate)return;
  const labels=['Weergaven','Volledig bekeken (%)','Reacties'];
  const values=[];for(const label of labels){const value=prompt(label);if(!value?.trim())return;values.push(Number(value.replace(',','.')))}
  try{await post('/api/radar/feedback',{id:b.dataset.rate,views:values[0],completion:values[1],comments:values[2]});status('Cijfers opgeslagen voor volgende selecties.')}
  catch(err){status(err.message)}
 });
 let maxResults=24;
 $('#moreResults').onclick=()=>{maxResults+=24;draw()};
 $('#radarList').onclick=e=>{
  const button=e.target.closest('button[data-channel]');if(!button)return;
  $('#radarFilter').dataset.name=button.dataset.channel;
  $('#radarReview').checked=true;draw();
  $('#batchResults').scrollIntoView({block:'center'});
 };
 $('#radarFilter').onclick=()=>{delete $('#radarFilter').dataset.name;draw()};
 function draw(){
  const running=new Map(state.monitors.filter(m=>active(m.status)&&channel(m.url)).map(m=>[channel(m.url),m]));
  const jobs=new Set(state.jobs.filter(j=>active(j.status)).map(j=>j.sourceId));
  for(const name of running.keys())picked.delete(name);
  const recordings=state.sources.filter(s=>!s.liveWindow&&!s.missing&&!s.temporary&&!s.trashedAt);
  for(const id of files)if(jobs.has(id)||!recordings.some(s=>s.id===id))files.delete(id);
  update('#batchLive',[...new Set([...running.keys(),...favorites])].map(name=>{
   const m=running.get(name);
   return m?`<div class="batchItem">${esc(name)} · ${esc(m.status)}<button data-stop="${esc(m.id)}">Stop</button></div>`:row(name,picked,name,`${lock(name)}<button data-forget="${name}" aria-label="Vergeet ${name}">×</button>`);
  }).join('')||'<p>Voeg je eerste Twitch-kanaal toe.</p>');
  const q=$('#batchSearch').value.toLowerCase();
  const counts=new Map();
  for(const c of state.clips)if(!c.trashedAt)counts.set(c.sourceId,(counts.get(c.sourceId)||0)+1);
  update('#batchSources',recordings.filter(s=>s.name.toLowerCase().includes(q)).map(s=>jobs.has(s.id)?`<p>${esc(s.name)} · bezig</p>`:row(s.id,files,s.name,`<small>${counts.get(s.id)||0} clips</small>`)).join('')||'<p>Geen opnames gevonden.</p>');
  $('#batchPicker summary').textContent='Streamers en opnames kiezen · '+picked.size+' streamers · '+files.size+' opnames';
  const n=files.size+picked.size;
  $('#batchRun').disabled=busy||!n;
  $('#batchRun').textContent=busy?'Inplannen…':n?'Start selectie ('+n+')':'Start selectie';
  const radar=state.radar;
  $('#radarStop').hidden=!radar?.active;
  $('#radarGo').disabled=!!radar?.active||scanning;
  if(radar?.results?.length)$('#radarProgress').textContent=(radar.stopped?'Gestopt · ':radar.active?'Bezig · ':'Opgehaald · ')+radar.results.map(r=>r.name+' '+(r.error||(r.total?r.jobs.length+'/'+r.total:'zoeken…'))).join('  /  ');
  const ids=new Map(recordings.filter(s=>s.radar).map(s=>[s.id,s]));
  const audits=new Map();
  for(const job of state.jobs)if(job.radarAudit&&!audits.has(job.sourceId))audits.set(job.sourceId,job.radarAudit);
  const recent=new Map();
  for(const s of ids.values()){
   if(!recent.has(s.creator))recent.set(s.creator,{vod:s.radar.vod,found:0,rejected:0,waiting:0,good:0,review:0});
   const item=recent.get(s.creator);
   if(item.vod!==s.radar.vod)continue;
   item.found++;
   if(jobs.has(s.id))item.waiting++;
   else if(!counts.has(s.id)&&audits.get(s.id)?.matched===0)item.rejected++;
  }
  for(const c of state.clips){
   const s=ids.get(c.sourceId),row=recent.get(s?.creator);
   if(!s||!row||row.vod!==s.radar.vod||!exported(c)||c.trashedAt)continue;
   if(c.checkBeforeUse)row.review++;else row.good++;
  }
  update('#radarList',[...recent].slice(0,12).map(([name,item])=>`<button data-channel="${esc(name)}"><b>${esc(name)}</b> ${item.good} geselecteerd · ${item.review} controleren${item.rejected?' · '+item.rejected+' zonder passend moment':''}${item.waiting?' · '+item.waiting+' in analyse':''}</button>`).join(''));
  const selected=$('#radarFilter').dataset.name;
  $('#radarFilter').hidden=!selected;
  $('#radarFilter').textContent=selected+' ×';
  const days=Number($('#batchPeriod').value), shown=[];
  for(const c of state.clips.filter(c=>exported(c)&&(!selected||ids.get(c.sourceId)?.creator===selected)&&(!c.checkBeforeUse||$('#radarReview').checked)&&!c.trashedAt&&(!days||Date.now()-Date.parse(c.created)<=days*86400000)).sort((a,b)=>b.score-a.score)){
   if(shown.some(x=>x.sourceId===c.sourceId&&x.start<c.end&&c.start<x.end||c.quoteKey&&c.quoteKey.length>20&&x.quoteKey===c.quoteKey))continue;
   shown.push(c);if(shown.length>maxResults)break;
  }
  $('#moreResults').hidden=shown.length<=maxResults;
  update('#batchResults',shown.slice(0,maxResults).map(c=>`<article class="panel"><video controls playsinline preload="none" poster="${clipUrl(c,'thumbnail')}" src="${clipUrl(c,'video')}?v=${c.revision}"></video><div><small>${esc(source(c.sourceId)?.creator||source(c.sourceId)?.name||'Clip')} · ${Math.round(c.end-c.start)} s</small><h3>${esc(c.hook||c.title)}</h3><p>${c.checkBeforeUse?'Twijfelgeval · ':''}Score ${Math.round(c.score||0)} · ${(c.export?.warnings?.length||c.warnings?.length)?'Controleer montage':'Klaar voor review'}</p><button data-edit="${esc(c.id)}">Bewerken</button> <a href="${clipUrl(c,'download')}">MP4</a>${c.radar?'<button data-rate="'+esc(c.id)+'">Cijfers</button>':''}</div></article>`).join('')||'<p>Geen selecties in deze periode. Vink ook twijfelgevallen aan om alle concepten te zien.</p>');
 }
 $('#batchAdd').onsubmit=e=>{
  e.preventDefault();const input=e.target.querySelector('input'),name=channel(input.value);
  if(!name)return note('Gebruik een Twitch-naam of een kanaallink.');
  favorites.add(name);picked.add(name);input.value='';note('');persist();draw();
 };
 $('#batch').addEventListener('change',e=>{
  if(e.target.dataset.side){try{localStorage.setItem(sideKey(e.target.dataset.side),e.target.value)}catch{status('Camerakeuze kon niet worden opgeslagen.')}}
  const id=e.target.dataset.pick;
  if(id){const set=e.target.closest('#batchLive')?picked:files;e.target.checked?set.add(id):set.delete(id)}
  draw();
 });
 $('#batchSearch').oninput=draw;
 $('#batchLive').onclick=e=>{const name=e.target.dataset.forget;if(name){favorites.delete(name);picked.delete(name);persist();draw()}};
 $('#batchRun').onclick=async()=>{
  if(busy)return;
  const opts={preset:$('#batchPreset').value,range:$('#batchRange').value,language:'auto',asr:true,style:'bold'};
  const minutes=Number($('#batchMinutes').value),selection=$('#batchCount').value;
  busy=true;draw();note('Bronnen toevoegen…');
  const errors=[];let ok=0;
  try{
   for(const [key,live] of [...Array.from(picked,k=>[k,true]),...Array.from(files,k=>[k,false])]){
    try{
     if(live)await post('/api/monitors',{...opts,url:'https://www.twitch.tv/'+key,watchlist:false,minutes,selection:'1'});
     else await post('/api/sources/'+key+'/analyze',{...opts,selection});
     (live?picked:files).delete(key);ok++;
    }catch(error){errors.push((live?key:source(key)?.name)+' · '+error.message)}
   }
  }finally{busy=false;draw();note(['Gestart voor '+ok+' bronnen.',...errors].join(' '))}
 };
 window.addEventListener('cv-state',()=>{if(location.hash==='#batch')draw()});
 window.addEventListener('hashchange',()=>{if(location.hash==='#batch'&&state?.sources)draw()});
})();