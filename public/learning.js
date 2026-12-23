function reportRows(csv){
 const [head,...lines]=csv.trim().split(/\r?\n/);
 const split=head.includes(';')?/;(?=(?:[^"]*"[^"]*")*[^"]*$)/:/,(?=(?:[^"]*"[^"]*")*[^"]*$)/;
 const cells=line=>line.split(split).map(s=>s.trim().replace(/^"|"$/g,''));
 const labels=cells(head).map(s=>s.toLowerCase().replace(/[^a-z]/g,''));
 const col=names=>labels.findIndex(k=>names.includes(k));
 const id=col(['videoid','video','content','inhoud']),views=col(['views','weergaven','videoviews']);
 const avg=col(['averagepercentageviewed','averageviewpercentage','gemiddeldbekekenpercentage']);
 const pct=avg<0?col(['watchedfullvideo','completion','volledigbekeken']):avg;
 if(Math.min(id,views,pct)<0)throw Error('Kolommen niet herkend. Bekijk het voorbeeld.');
 return lines.filter(Boolean).flatMap(line=>{
  const r=cells(line);
  if(!r[id]||/^(total|totaal)$/i.test(r[id])||!r[pct])return [];
  return [{video:r[id],platform:avg<0?'tiktok':'youtube',views:r[views]?Number(r[views]):null,percent:Number(r[pct].replace('%','').replace(',','.'))}];
 });
}
if(typeof module!=='undefined')module.exports={reportRows};
else (()=>{
 const box=$('#learnBox'),form=$('#learnForm'),f=form.elements,note=$('#learnNote');
 document.body.append(box);
 let rows=[],target='';
 function draw(data){
  rows=data.rows.sort((a,b)=>b.views-a.views);
  $('#learnSummary').textContent=(data.active?'Selectie aangepast':'Nog geen scorewijziging')+' · '+data.samples+' gekoppelde retentiemetingen met 100+ views. Per platform zijn minstens 3 clips per vergelijkingsgroep nodig.'+(data.engagement?.preferred?' TikTok-interacties tellen apart mee bij Doelen.':'');
  $('#learnRows').innerHTML=rows.map((r,i)=>'<button data-row="'+i+'">'+esc(r.platform+' · '+r.video+' · '+r.views+' views · '+Number(r.percent.toFixed(2))+'% · '+(r.clipId?'gekoppeld':'koppelen'))+'</button>').join('')||'Nog geen cijfers.';
 }
 function label(){
  const yt=f.platform.value==='youtube';
  $('#learnLabel').textContent=yt?'Gemiddeld bekeken (%)':'Volledig bekeken (%)';
  f.percent.max=yt?1000:100;
 }
 f.platform.onchange=()=>{label();f.percent.value=f.views.value=f.video.value=''};
 document.addEventListener('click',async e=>{
  const b=e.target.closest('[data-rate]');if(!b)return;
  form.reset();label();note.textContent='';
  f.clipId.innerHTML='<option value="">Los bewaren of ontkoppelen</option>'+state.clips.filter(exported).map(c=>'<option value="'+esc(c.id)+'">'+esc((source(c.sourceId)?.creator||'Clip')+' · '+(c.hook||c.title)+' · '+when(c.created))+'</option>').join('');
  target=b.dataset.rate;
  f.clipId.value=target;rows=[];$('#learnRows').replaceChildren();$('#learnSummary').textContent='Cijfers ophalen…';
  box.showModal();
  try{draw(await api('/api/learning'))}catch(err){note.textContent=err.message}
 });
 $('#learnClose').onclick=()=>box.close();
 $('#learnRows').onclick=e=>{
  const row=rows[e.target.dataset.row];if(!row)return;note.textContent='';
  for(const key of ['platform','video','views','percent'])f[key].value=row[key];
  f.clipId.value=row.clipId||target;
  label();box.scrollTop=0;f.clipId.focus();
 };
 async function save(rows){
  if(!rows.length)throw Error('Geen bruikbare cijfers gevonden.');
  draw(await post('/api/learning',{rows}));note.textContent=rows.length+' meting(en) lokaal bewaard.';
 }
 form.onsubmit=async e=>{
  e.preventDefault();
  try{
   let video=f.video.value.trim();
  if(video.startsWith('https://')){
   const u=new URL(video);
   video=u.searchParams.get('v')||u.pathname.split('/').filter(Boolean).at(-1);
  }
  await save([{video,platform:f.platform.value,clipId:f.clipId.value,views:+f.views.value,percent:+f.percent.value}])}
  catch(err){note.textContent=err.message}
 };
 $('#learnFile').onchange=async e=>{
  const file=e.target.files[0];if(!file)return;
  try{
   if(file.size>2e6)throw Error('Gebruik een CSV tot 2 MB.');
   await save(reportRows(await file.text()));
  }catch(err){note.textContent=err.message}
  finally{e.target.value=''}
 };
})();
