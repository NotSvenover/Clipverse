(()=>{
 const saved='cv.youtube.channels';
 let favorites=new Set(),results=[],lookup=0,busy=false;
 try{favorites=new Set(JSON.parse(localStorage.getItem(saved)||'[]').filter(v=>typeof v==='string'))}catch{}
 const message=text=>$('#ytMessage').textContent=text;
 function updateAll(){
  $('#ytAll').hidden=!favorites.size||$('#ytKind').value==='live';
 }
 function channels(){
  updateAll();
  $('#ytFavorites').innerHTML=[...favorites].map(h=>'<span><button data-yt="'+esc(h)+'">'+esc(h)+'</button><button data-remove="'+esc(h)+'" aria-label="Verwijder '+esc(h)+'">×</button></span>').join('');
 }
 function persist(){
  try{localStorage.setItem(saved,JSON.stringify([...favorites]))}catch{message('Alleen deze sessie bewaard.')}
  channels();
 }
 channels();
 function reset(){
  updateAll();lookup++;results=[];$('#ytReplays').replaceChildren();$('#ytRun').disabled=true;
  const live=$('#ytKind').value==='live';
  for(const key of ['ytDepth','ytSeenLabel','ytOrderLabel','ytRun'])$('#'+key).hidden=live;
  $('#ytMinutesLabel').hidden=!live;$('#ytRun').textContent='Analyseer selectie';
  $('#ytLookup button[type=submit]').textContent=live?'Open Live volgen':'Zoeken';
  message(live?'Controleer de link en start daar het volgen.':'Zoek een kanaal of plak een videolink.');
 }
 for(const id of ['ytInput','ytKind','ytLimit','ytSeen'])$('#'+id).addEventListener('input',reset);
 $('#ytFavorites').onclick=e=>{
  const {yt,remove}=e.target.dataset;
  if(remove){favorites.delete(remove);persist()}
  if(yt){$('#ytInput').value=yt;reset()}
 };
 async function source(){
  const raw=$('#ytInput').value.trim();
  if(!raw)throw Error('Vul een kanaal in.');
  const url=/^https?:/i.test(raw)?raw:'https://www.youtube.com/@'+raw.replace(/^@/,'');
  const match=await post('/api/urls/recognize',{url});
  if(match.platform!=='YouTube')throw Error('Kies een YouTube-bron.');
  return match;
 }
 $('#ytSave').onclick=async()=>{
  try{
   const match=await source();
   if(match.kind!=='channel')throw Error('Bewaar een kanaal via @naam of een kanaallink.');
   const key=match.url.replace(/\/live$/,'').replace('https://www.youtube.com/','');
   if(favorites.size>=6&&!favorites.has(key))throw Error('Bewaar maximaal zes kanalen.');
   favorites.add(key.startsWith('@')?key:match.url);persist();
  }catch(e){message(e.message)}
 };
 $('#ytCore').onclick=()=>{
  if(busy)return;
  $('#ytInput').value='https://www.youtube.com/channel/UC6H8_DvqnEp1tYEp10GzH0g';
  $('#ytKind').value='videos';
  $('#ytSeen').checked=false;
  $('#ytLookup').requestSubmit();
 };
 function list(handle,kind){
  return post('/api/radar/youtube',{handle,kind,limit:Number($('#ytLimit').value),includeSeen:$('#ytSeen').checked});
 }
 $('#ytAll').onclick=async()=>{
  if(busy)return;
  reset();
  const token=lookup,kind=$('#ytKind').value,failed=[],found=new Map();
  if(kind==='live')return;
  $('#ytAll').disabled=true;
  try{
   for(const handle of [...favorites]){
    if(token!==lookup)return;
    message('Zoeken bij '+handle+'…');
    try{
     const rows=await list(handle,kind);
     rows.forEach((r,index)=>{if(!found.has(r.url))found.set(r.url,{...r,index,title:handle+' · '+r.title})});
    }catch{failed.push(handle)}
   }
   if(token!==lookup)return;
   results=[...found.values()].sort((a,b)=>a.index-b.index);draw();
   if(failed.length)message(results.length+' resultaten. Ophalen mislukt bij '+failed.join(', ')+'.');
  }finally{$('#ytAll').disabled=false}
 };
 const options=()=>({humorOnly:$('#humorOnly').value==='funny',storyMix:$('#humorOnly').value==='mixed',preset:'viral-streamer',range:$('#radarLength').value,selection:$('#ytCount').value,asr:true,language:'auto',style:'bold'});
 const checked=()=>[...$('#ytReplays').querySelectorAll('input:checked')];
 function selection(){
  const rows=checked(),seconds=rows.reduce((n,el)=>n+results[+el.value].duration,0);
  $('#ytRun').disabled=busy||!rows.length||rows.length>3;
  $('#ytRun').textContent='Analyseer selectie ('+rows.length+')';
  message(rows.length>3?'Kies maximaal drie bronnen tegelijk.':rows.length?(seconds?Math.ceil(seconds/60)+' min bronmateriaal. ':'')+'Clipverse hergebruikt de lokale bron of haalt de hele video op.':'Kies maximaal drie bronnen. Duur volgt de instelling bovenaan.');
 }
 function draw(){
  const order=$('#ytOrder').value,selected=new Set(checked().map(el=>el.value));
  const indices=results.map((_,i)=>i);
  if(order==='popular')indices.sort((a,b)=>(results[b].views||0)-(results[a].views||0));
  if(order==='short')indices.sort((a,b)=>results[a].duration-results[b].duration);
  $('#ytReplays').innerHTML=indices.map(i=>{
   const r=results[i];
   const detail=r.queued?'In wachtrij':r.retryJobId?'Hervatten':r.processed?'Al opgehaald':(r.duration?Math.ceil(r.duration/60)+' min':'')+(r.views!=null?' · '+r.views.toLocaleString('nl-NL')+' views':'');
   return '<label class="ytRow"><input type="checkbox" value="'+i+'" '+(selected.has(String(i))&&!r.queued?'checked ':'')+(r.queued?'disabled':'')+'><span>'+esc(r.title)+'</span><small>'+esc(detail)+'</small></label>';
  }).join('');
  selection();
  if(!results.length)message('Geen passende resultaten. Probeer meer bronnen of vink Ook verwerkt aan.');
 }
 $('#ytOrder').onchange=draw;
 $('#ytReplays').onchange=selection;
 $('#ytLookup').onsubmit=async e=>{
  e.preventDefault();if(busy)return;
  reset();const token=lookup,kind=$('#ytKind').value;
  message('Bron controleren…');
  try{
   const match=await source();
   if(token!==lookup)return;
   if(kind==='live'){
    const minutes=$('#ytMinutes').value;
    if(!minutes&&match.kind!=='channel')throw Error('Kies een kanaal voor de volglijst of stel een tijdslimiet in.');
    window.liveChannels.prefill(match.url,minutes?Number(minutes):null,options());
    return message('Controleer de instellingen bij Live volgen.');
   }
   const rows=match.kind==='channel'?await list(match.url,kind):[{url:match.url,title:match.url,duration:0}];
   if(token!==lookup)return;
   results=rows.map(row=>{
    const jobs=state?.jobs?.filter(j=>j.type==='url'&&j.url===row.url)||[];
    const previous=jobs.find(j=>!j.prepareOnly);
    const retry=previous&&['failed','cancelled'].includes(previous.status)&&(!previous.sourceId||state.sources.some(s=>s.id===previous.sourceId&&!s.missing&&!s.trashedAt));
    const processed=row.processed||state?.sources?.some(s=>s.originalUrl===row.url&&!s.missing&&!s.trashedAt);
    return {...row,processed,queued:row.queued||jobs.some(j=>active(j.status)),retryJobId:row.retryJobId||(retry&&(!processed||previous.sourceId)&&previous.id)};
   });draw();
  }catch(err){if(token===lookup)message(err.message)}
 };
 $('#ytRun').onclick=async()=>{
  const rows=checked().map(el=>results[+el.value]).filter(r=>!r.queued);
  if(busy||!rows.length||rows.length>3)return;
  const opts=options(),errors=[],token=lookup;
  busy=true;$('#ytRun').disabled=true;
  for(const r of rows){
   try{
    if(r.retryJobId)await post('/api/jobs/'+encodeURIComponent(r.retryJobId)+'/retry',{});
    else await post('/api/urls/generate',{...opts,url:r.url});
    r.queued=true;
   }
   catch(err){errors.push(err.message)}
  }
  busy=false;if(token!==lookup){selection();return}
  $('#ytReplays').replaceChildren();draw();
  message((rows.length-errors.length)+' bronnen in de wachtrij. '+errors.join(' '));
 };
 reset();
})();
