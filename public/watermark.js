(() => {
 const sourceSelect=$('#wmSource'), clean=$('#wmClean'), form=$('#wmForm'), fields=form.elements;
 const before=$('#wmBefore'), after=$('#wmAfter'), box=$('#wmSelection'), keys=$('#wmKeys');
 const status=$('#wmStatus'), download=$('#wmDownload'), project=$('#wmProject');
 const sync=$('#wmSync'), region=$('#wmRegion');
 const toggleOriginal=$('#wmToggleOriginal');
 let selected,doc,history=[],future=[],rendered,waiting,version=0,drag,loadingLogo=false,compareOriginal=false;
 const read=name=>Number(fields[name].value);
 const stamp=value=>Math.round(value*1000)/1000;
 const clamp=value=>Math.max(0,Math.min(1,value));
 const currentSource=()=>doc&&source(doc.sourceId);
 const editable=()=>doc?.operation!=='none';
 const displayed=()=>before.dataset.id;
 const baseNames=['operation','start','end','logoStart','logoEnd'];
 const fractions=['width','height','logoX','logoY','logoSize','logoOpacity'];
 function invalidate(){
  $('#wmSuggestions').replaceChildren();version++;rendered=undefined;download.hidden=true;project.disabled=true;sync.disabled=true;
  after.pause();after.removeAttribute('src');after.hidden=true;
 }
 function position(time=before.currentTime){
  const frames=doc.frames;
  const next=frames.findIndex(frame=>frame.time>time);
  if(next<0)return frames.at(-1);
  if(next===0)return frames[0];
  const a=frames[next-1],b=frames[next],ratio=(time-a.time)/(b.time-a.time);
  return {x:a.x+(b.x-a.x)*ratio,y:a.y+(b.y-a.y)*ratio};
 }
 function paintBox(updateFields=true){
  box.hidden=!doc||!editable()||compareOriginal;
  if(box.hidden)return;
  const point=position(), left=(1-doc.width)*point.x, top=(1-doc.height)*point.y;
  if(updateFields){fields.x.value=stamp(point.x*100);fields.y.value=stamp(point.y*100);}
  Object.assign(box.style,{left:left*100+'%',top:top*100+'%',width:doc.width*100+'%',height:doc.height*100+'%'});
 }
 function paint(preferred){
  $('#wmFields').disabled=!doc;
  if(!doc)return;
  const item=currentSource(), credit=source(doc.attributionId);
  clean.value=doc.sourceId===doc.attributionId?'':doc.sourceId;
  toggleOriginal.hidden=item.id===credit.id;
  toggleOriginal.textContent=compareOriginal?'Toon schone bron':'Toon oorspronkelijke bron';
  const preview=compareOriginal?credit:item;
  if(displayed()!==preview.id){before.dataset.id=preview.id;playSource(before,preview,status);}
  for(const name of baseNames)fields[name].value=doc[name];
  for(const name of fractions)fields[name].value=stamp(doc[name]*100);
  fields.authorized.checked=doc.authorized;
  fields.end.max=fields.start.max=item.media.duration;
  region.hidden=!editable();
  const url=safeUrl(credit.attributionUrl||credit.originalUrl||credit.url);
  $('#wmCredit').innerHTML='Bronvermelding · '+esc(credit.name)+(credit.creator?' · '+esc(credit.creator):'')+
   (url?' · <a href="'+url+'" target="_blank" rel="noopener noreferrer">Oorspronkelijke post</a>':'');
  $('#wmLogoName').textContent=doc.logoId?'Actieve laag · '+doc.logoName:'Geen eigen logolaag';
  $('#wmRemoveLogo').disabled=!doc.logoId;
  $('#wmUndo').disabled=!history.length;$('#wmRedo').disabled=!future.length;
  keys.replaceChildren(...doc.frames.map(frame=>new Option(stamp(frame.time)+' s',String(frame.time))));
  if(preferred!=null)keys.value=String(preferred);
  $('#wmKeyDelete').disabled=doc.frames.length<=1;
  paintBox();
 }
 function commit(patch,preferred){
  future=[];history.push(structuredClone(doc));if(history.length>50)history.shift();
  Object.assign(doc,patch);
  invalidate();paint(preferred);status.textContent='Bewerkingen klaar voor controlepreview.';
 }
 function defaults(id){
  return {sourceId:id,attributionId:id,authorized:false,operation:'none',start:0,end:source(id).media.duration,
   width:.27,height:.18,frames:[{time:0,x:.95,y:.12}],logoStart:0,logoEnd:source(id).media.duration,logoId:'',logoName:'',logoX:.96,logoY:.92,logoSize:.18,logoOpacity:1};
 }
 function open(id, force=false){
  if(typeof id!=='string')id=undefined;
  const list=state?.sources||[];
  const previous=sourceSelect.value;
  const html='<option value="">Kies een opgeslagen bron</option>'+list.filter(item=>item.media&&!item.missing).map(item=>'<option value="'+esc(item.id)+'">'+esc(item.name)+'</option>').join('');
  if(sourceSelect.rendered!==html){
   sourceSelect.innerHTML=html;sourceSelect.rendered=html;
   clean.innerHTML=html.replace('Kies een opgeslagen bron','Gebruik geselecteerde bron');
  }
  selected=id||previous||'';
  sourceSelect.value=selected;
  if(!force&&doc&&selected===sourceSelect.dataset.active){paint(Number(keys.value));return;}
  sourceSelect.dataset.active=selected;
  history=[];future=[];compareOriginal=false;invalidate();
  const item=selected&&source(selected);
  doc=item?.media&&!item.missing?defaults(item.id):undefined;
  if(doc&&item?.watermark&&source(item.watermark.sourceId)&&source(item.watermark.attributionId))doc={...doc,...structuredClone(item.watermark),authorized:false};
  if(!doc){before.pause();before.removeAttribute('src');delete before.dataset.id;$('#wmCredit').textContent='';box.hidden=true;}
  paint();status.textContent=item&&!doc?'Bron ontbreekt. Importeer deze opnieuw via Mijn clips.':'';
 }
 let montageId;
 function go(id,clip){
  const next=clip?.id;
  const changed=montageId!==next;
  montageId=next;
  location.hash='watermark';open(id,changed);
  if(changed&&clip&&doc&&!source(id).watermark){
   const parts=window.cvEditor.activeDraft().segments;
   doc.start=parts[0].start;doc.end=parts.at(-1).end;
   doc.frames[0].time=doc.start;
   doc.logoStart=doc.start;doc.logoEnd=doc.end;
   paint();
   status.textContent='Bronbereik van '+clip.title+'. Kies na controle Open kopie in montage om de montage te behouden.';
  }
 }
 document.addEventListener('click',e=>{
  const id=e.target.closest('[data-wmclip]')?.dataset.wmclip;
  if(!id)return;
  studioOpen(id);
  const clip=currentClip();
  if(clip?.id===id)go(clip.sourceId,clip);
 });
 window.openWatermarkSource=go;
 $('#openWatermark').onclick=()=>go(prepared);
 $('#studioWatermark').onclick=()=>go(currentClip()?.sourceId,currentClip());
 sourceSelect.onchange=()=>{montageId=undefined;open(sourceSelect.value,true)};
 clean.onchange=()=>{
  const id=clean.value||doc.attributionId;
  const replacement=source(id);
  if(!replacement)return;
  compareOriginal=false;
  commit({operation:'none',authorized:false,sourceId:id,logoStart:0,logoEnd:replacement.media.duration,start:0,end:replacement.media.duration,frames:[{time:0,x:.95,y:.12}]});
 };
 $('#wmFind').onclick=async()=>{
  const results=$('#wmSuggestions'),ref=version;
  results.replaceChildren();
  if(!doc?.authorized||compareOriginal||!before.src||before.readyState<1){
   status.textContent='Bevestig je bewerkingsrechten en wacht tot de gekozen bron geladen is.';return;
  }
  const valid=()=>version===ref&&doc.authorized&&!compareOriginal;
  $('#wmFind').disabled=true;status.textContent='Zoeken naar vaste markeringen in twaalf beelden...';
  try{
   const hits=await sampleMarks(before.currentSrc||before.src,doc.end-doc.start,valid,doc.start);
   if(!valid())return;
   status.textContent=hits.length?'Controleer het voorstel. Ook een spelinterface kan herkenbaar zijn. Kies een gebied en render de controlepreview.':'Geen duidelijk vast hoeklogo gevonden. Selecteer zo nodig handmatig een gebied.';
   for(const {corner,samples,patch} of hits){
    const button=document.createElement('button');button.type='button';
    button.textContent=corner+' - '+patch.start+' tot '+patch.end+' s ('+samples+'/12 beelden) - herstel voorstellen';
    button.onclick=()=>{
     if(!valid())return;
     before.pause();before.currentTime=(patch.start+patch.end)/2;
     commit(patch);status.textContent='Controleer het kader en de tijden. Pas ze aan of kies Ongedaan maken.';
    };
    results.append(button);
   }
  }catch(e){if(valid())status.textContent=e.message}
  finally{$('#wmFind').disabled=false}
 };
 toggleOriginal.onclick=()=>{
  const at=before.currentTime;
  compareOriginal=!compareOriginal;paint();
  before.addEventListener('loadedmetadata',()=>{before.currentTime=Math.min(before.duration,at);},{once:true});
 };
 form.onchange=event=>{
  const name=event.target.name;
  if(name==='authorized'){doc.authorized=fields.authorized.checked;$('#wmSuggestions').replaceChildren();return;}
  if(name==='operation'){commit({operation:fields.operation.value});return;}
  if(['start','end'].includes(name)){
   const start=read('start'),end=read('end');
   if(start<0||end>currentSource().media.duration||start>=end){paint();status.textContent='Kies een geldig bereik binnen de bron.';return;}
   const frames=doc.frames.filter(frame=>frame.time>=start&&frame.time<=end);
   if(!frames.length){
    frames.push({...position(start),time:start});
    const last=position(end);
    if(last.x!==frames[0].x||last.y!==frames[0].y)frames.push({...last,time:end});
   }else{
    if(doc.frames[0].time<start&&frames[0].time>start)frames.unshift({...position(start),time:start});
    if(doc.frames.at(-1).time>end&&frames.at(-1).time<end)frames.push({...position(end),time:end});
   }
   commit({start,end,frames});return;
  }
  if(['logoStart','logoEnd'].includes(name))commit({[name]:read(name)});
  if(fractions.includes(name)&&event.target.reportValidity())commit({[name]:read(name)/100});
  if(['x','y'].includes(name)&&event.target.reportValidity())keyframe(read('x')/100,read('y')/100);
 };
 function keyframe(x,y){
  before.pause();
  const time=Math.max(doc.start,Math.min(doc.end,stamp(before.currentTime)));
  const frames=doc.frames.filter(frame=>frame.time!==time);
  if(frames.length===32){status.textContent='Maximaal 32 positie-keyframes.';paint();return;}
  frames.push({time,x,y});frames.sort((a,b)=>a.time-b.time);
  commit({frames},time);
 }
 before.ontimeupdate=()=>paintBox();
 keys.onchange=()=>{before.pause();before.currentTime=Number(keys.value);};
 $('#wmKeyAdd').onclick=()=>{const {x,y}=position();keyframe(x,y);};
 $('#wmKeyDelete').onclick=()=>{if(doc.frames.length>1)commit({frames:doc.frames.filter(frame=>String(frame.time)!==keys.value)});};
 box.onpointerdown=event=>{
  before.pause();
  const bounds=before.getBoundingClientRect(), point=position();
  drag={id:event.pointerId,x:event.clientX,y:event.clientY,point,bounds};
  box.setPointerCapture(event.pointerId);
 };
 function dragged(event){
  return {x:clamp(drag.point.x+(event.clientX-drag.x)/(drag.bounds.width*(1-doc.width))),
   y:clamp(drag.point.y+(event.clientY-drag.y)/(drag.bounds.height*(1-doc.height)))};
 }
 box.onpointermove=event=>{
  if(!drag||event.pointerId!==drag.id)return;
  const point=dragged(event);
  box.style.left=(1-doc.width)*point.x*100+'%';box.style.top=(1-doc.height)*point.y*100+'%';
 };
 box.onpointerup=event=>{
  if(!drag||event.pointerId!==drag.id)return;
  const point=dragged(event);drag=null;keyframe(point.x,point.y);
 };
 box.onpointercancel=()=>{drag=null;paintBox();};
 $('#wmText').onclick=()=>{
  const text=$('#wmHandle').value.trim();
  if(!text){status.textContent='Vul je gebruikersnaam in.';return}
  const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
  const font='bold 80px Arial';
  ctx.font=font;canvas.width=Math.ceil(ctx.measureText(text).width)+32;canvas.height=120;
  ctx.font=font;ctx.lineWidth=7;ctx.lineJoin='round';ctx.strokeText(text,16,86);
  ctx.fillStyle='white';ctx.fillText(text,16,86);
  const target=doc;
  canvas.toBlob(blob=>{if(blob&&doc===target)void uploadLogo(new File([blob],'gebruikersnaam.png',{type:'image/png'}))});
 };
 $('#wmLogo').onchange=event=>uploadLogo(event.target.files[0]);
 async function uploadLogo(file){
  if(!file||loadingLogo)return;
  const forDoc=doc;loadingLogo=true;$('#wmRender').disabled=true;
  try{
   if(file.size>8*1024**2)throw Error('Kies een PNG-logo van maximaal 8 MiB.');
   const data=new FormData();data.append('logo',file);
   const item=await api('/api/watermark/logo',{method:'POST',body:data});
   if(doc===forDoc)commit({logoId:item.id,logoName:item.name});
  }catch(problem){status.textContent=problem.message;}
  finally{loadingLogo=false;$('#wmRender').disabled=Boolean(waiting);$('#wmLogo').value='';}
 };
 $('#wmRedo').onclick=()=>{
  if(!future.length)return;
  const authorized=doc.authorized;
  history.push(doc);doc=future.pop();doc.authorized=authorized;compareOriginal=false;
  invalidate();paint();status.textContent='Bewerking opnieuw toegepast.';
 };
 const profiles=$('#wmBrands'),brandKey='cv.logoProfiles.1';
 const brands=()=>{try{return JSON.parse(localStorage.getItem(brandKey)||'[]')}catch{return []}};
 function loadBrands(){profiles.replaceChildren(...brands().map(p=>new Option(p.name,p.name)))}
 function storeBrands(items){
  try{localStorage.setItem(brandKey,JSON.stringify(items));loadBrands();status.textContent='Logoprofielen bijgewerkt.'}
  catch{status.textContent='Geen lokale browseropslag beschikbaar.'}
 }
 loadBrands();
 function logoLayer({logoId,logoName,logoX,logoY,logoSize,logoOpacity}){
  return {logoId,logoName,logoX,logoY,logoSize,logoOpacity};
 }
 $('#wmBrandSave').onclick=()=>{
  const name=$('#wmBrandName').value.trim();
  if(!doc.logoId||!name){status.textContent='Kies een eigen PNG en een profielnaam.';return}
  storeBrands([{name,layer:logoLayer(doc)},...brands().filter(p=>p.name!==name)]);
 };
 $('#wmBrandApply').onclick=()=>{
  const p=brands().find(p=>p.name===profiles.value);
  if(!p){status.textContent='Geen profiel gekozen.';return}
  commit(logoLayer(p.layer));
 };
 $('#wmBrandForget').onclick=()=>storeBrands(brands().filter(p=>p.name!==profiles.value));
 $('#wmRemoveLogo').onclick=()=>commit({logoId:'',logoName:''});
 $('#wmUndo').onclick=()=>{
  if(!history.length)return;
  const authorized=doc.authorized;
  future.push(doc);doc=history.pop();doc.authorized=authorized;compareOriginal=false;
  invalidate();paint();status.textContent='Laatste bewerking ongedaan gemaakt.';
 };
 form.onsubmit=async event=>{
  event.preventDefault();
  if(!doc||waiting)return;
  const reference=version;
  $('#wmRender').disabled=true;waiting=true;
  status.textContent='Controlepreview wordt ingepland…';
  try {
   const job=await post('/api/watermark/renders',doc);waiting=job.id;
   for(;;){
    await refresh();
    const item=state.jobs.find(entry=>entry.id===job.id);
    if(item?.status==='done'){
     if(version!==reference)return;
     rendered=job.id;
     after.src='/api/watermark/renders/'+job.id+'/video';after.hidden=false;
     download.href='/api/watermark/renders/'+job.id+'/download';download.hidden=false;
     project.disabled=false;sync.disabled=false;status.textContent='Gerenderde controlepreview gereed.';return;
    }
    if(item&&['failed','cancelled'].includes(item.status))throw Error(item.error||'Render gestopt.');
    if(version===reference)status.textContent=item?.stage||'In wachtrij…';
    await new Promise(resolve=>setTimeout(resolve,1400));
   }
  }catch(problem){if(version===reference)status.textContent=problem.message;}
  finally{waiting=null;$('#wmRender').disabled=false;}
 };
 sync.onclick=()=>{after.pause();before.pause();after.currentTime=Math.min(after.duration||0,before.currentTime);};
 project.onclick=async()=>{
  project.disabled=true;
  try{
   const result=await post('/api/watermark/renders/'+rendered+'/project',{});
   await freshState();
   const editor=window.cvEditor;
   const previous=editor.currentClip();
   const montage=montageId&&previous?.id===montageId&&previous?.sourceId===sourceSelect.value&&structuredClone(editor.activeDraft());
   const duration=source(result.id).media.duration;
   if(montage&&montage.segments.at(-1).end<=duration&&montage.captions.every(c=>c.end<=duration)
      &&!state.clips.some(c=>c.sourceId===result.id&&c.directDraft)){
    const seed=montage.segments[0];
    await quickOpen(result.id,true,duration>180?{start:seed.start,end:Math.min(duration,seed.start+180)}:null);
    if(editor.currentClip()?.sourceId===result.id){
     editor.commit(montage);editor.paintEditor();editor.seek(seed.start);
     await editor.saveDraft();
    }
   }else await quickOpen(result.id);
  }catch(problem){status.textContent=problem.message;}
  finally{project.disabled=!rendered;}
 };
 window.addEventListener('hashchange',()=>{
  if(location.hash==='#watermark'){if(state)open();else void refresh().then(()=>{if(location.hash==='#watermark')open();}).catch(error);}
  else{before.pause();after.pause();}
 });
 if(location.hash==='#watermark')void refresh().then(()=>open()).catch(error);
})();
