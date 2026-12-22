(()=>{
 const saved='cv.twitch.channels', picked=new Set(), files=new Set();
 const channel=url=>/^(?:https?:\/\/(?:www\.)?twitch\.tv\/|@)?([a-z0-9_]{2,25})\/?(?:\?.*)?$/i.exec(String(url||'').trim())?.[1].toLowerCase();
 let favorites=new Set(), busy=false;
 try{favorites=new Set(JSON.parse(localStorage.getItem(saved)||'[]').map(channel).filter(Boolean))}catch{}
 const note=t=>$('#batchMessage').textContent=t;
 const persist=()=>{try{localStorage.setItem(saved,JSON.stringify([...favorites]))}catch{note('Favorieten kunnen alleen deze sessie worden bewaard.')}};
 const row=(id,set,text,extra='')=>`<div class="batchItem"><label><input type="checkbox" data-pick="${esc(id)}" ${set.has(id)?'checked':''} ${busy?'disabled':''}><span>${esc(text)}</span></label>${extra}</div>`;
 function draw(){
  const running=new Map(state.monitors.filter(m=>active(m.status)&&channel(m.url)).map(m=>[channel(m.url),m]));
  const jobs=new Set(state.jobs.filter(j=>active(j.status)).map(j=>j.sourceId));
  for(const name of running.keys())picked.delete(name);
  const recordings=state.sources.filter(s=>!s.liveWindow&&!s.missing&&!s.temporary&&!s.trashedAt);
  for(const id of files)if(jobs.has(id)||!recordings.some(s=>s.id===id))files.delete(id);
  update('#batchLive',[...new Set([...running.keys(),...favorites])].map(name=>{
   const m=running.get(name);
   return m?`<div class="batchItem">${esc(name)} · ${esc(m.status)}<button data-stop="${esc(m.id)}">Stop</button></div>`:row(name,picked,name,`<button data-forget="${name}" aria-label="Vergeet ${name}">×</button>`);
  }).join('')||'<p>Voeg je eerste Twitch-kanaal toe.</p>');
  const q=$('#batchSearch').value.toLowerCase();
  const counts=new Map();
  for(const c of state.clips)if(!c.trashedAt)counts.set(c.sourceId,(counts.get(c.sourceId)||0)+1);
  update('#batchSources',recordings.filter(s=>s.name.toLowerCase().includes(q)).map(s=>jobs.has(s.id)?`<p>${esc(s.name)} · bezig</p>`:row(s.id,files,s.name,`<small>${counts.get(s.id)||0} clips</small>`)).join('')||'<p>Geen opnames gevonden.</p>');
  const n=files.size+picked.size;
  $('#batchRun').disabled=busy||!n;
  $('#batchRun').textContent=busy?'Inplannen…':n?'Start selectie ('+n+')':'Start selectie';
  const days=Number($('#batchPeriod').value), shown=[];
  for(const c of state.clips.filter(c=>exported(c)&&!c.trashedAt&&(!days||Date.now()-Date.parse(c.created)<=days*86400000)).sort((a,b)=>b.score-a.score)){
   if(shown.some(x=>x.sourceId===c.sourceId&&x.start<c.end&&c.start<x.end||c.quoteKey&&c.quoteKey.length>20&&x.quoteKey===c.quoteKey))continue;
   shown.push(c);if(shown.length===24)break;
  }
  update('#batchResults',shown.map(c=>`<article class="panel"><img loading="lazy" src="${clipUrl(c,'thumbnail')}" alt=""><div><small>${esc(source(c.sourceId)?.name||'Clip')} · ${Math.round(c.end-c.start)} s</small><h3>${esc(c.hook||c.title)}</h3><p>Score ${Math.round(c.score||0)} · ${c.warnings?.length?'Controleer montage':'Klaar voor review'}</p><button data-edit="${esc(c.id)}">Bekijk en bewerk</button> <a href="${clipUrl(c,'download')}">MP4</a></div></article>`).join('')||'<p>Nog geen montages in deze periode.</p>');
 }
 $('#batchAdd').onsubmit=e=>{
  e.preventDefault();const input=e.target.querySelector('input'),name=channel(input.value);
  if(!name)return note('Gebruik een Twitch-naam of een kanaallink.');
  favorites.add(name);picked.add(name);input.value='';note('');persist();draw();
 };
 $('#batch').addEventListener('change',e=>{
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