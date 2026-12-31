(()=>{
 function matchesSource(s,item){
  if(s.retained)return false;
  return [s.originalUrl,s.url,s.attributionUrl].some(url=>{
   if(!url)return false;
   if(url===item.url)return true;
   if(item.platform!=='YouTube')return false;
   try{
    const videoId=value=>{
     const ref=new URL(value);
     if(ref.hostname==='youtu.be')return ref.pathname.split('/')[1];
     if(!/^(?:(?:www|m)\.)?youtube\.com$/.test(ref.hostname))return null;
     const [,kind,id]=ref.pathname.split('/');
     return kind==='watch'?ref.searchParams.get('v'):['shorts','live','embed'].includes(kind)?id:null;
    };
    const id=videoId(item.url);
    return /^[\w-]{11}$/.test(id||'')&&videoId(url)===id;
   }catch{return false;}
  });
 }
 const linked=item=>state?.sources?.find(s=>s.media&&!s.watermarkParent&&matchesSource(s,item)&&!s.missing);
 window.importViral=importItem;
 window.obtainVideo=async(url,message,checkQuality=false)=>{
  const local=linked({url,platform:/^https:\/\/(?:www\.)?youtube\.com\//.test(url)?'YouTube':null});
  if(local&&!checkQuality){message.textContent='Lokaal beschikbaar.';return local}
  if(!confirm('Bevestig dat je deze video mag downloaden en lokaal opslaan volgens de platformvoorwaarden.'))return;
  message.textContent='Bron controleren…';
  const id=await importItem(url,message,'save',checkQuality);
  if(!id)return;
  const saved=source(id);
  message.textContent='Opgeslagen in Mijn clips · '+saved.media.width+' × '+saved.media.height+'.';
  return saved;
 };
 $('#downloadUrl').onclick=async event=>{
  const button=event.currentTarget,input=$('#url'),version=inputVersion;
  if(!input.reportValidity())return;
  const message=document.createElement('span');
  $('#downloadStatus').replaceChildren(message);button.disabled=true;
  let match;
  try{
   match=await post('/api/urls/recognize',{url:input.value});
   if(version!==inputVersion)return;
   const result=await window.obtainVideo(match.url,message,true);
   if(result&&version===inputVersion)window.downloadSource(result);
  }catch(e){
   if(version!==inputVersion)return;
   message.textContent=e.message;button.textContent='Opnieuw proberen';
   if(match){
    const link=document.createElement('a');link.href=match.url;link.target='_blank';link.rel='noreferrer';link.textContent='Origineel openen voor officiële download';
    const choose=document.createElement('button');choose.type='button';choose.textContent='Eigen bestand kiezen';choose.onclick=()=>window.addOwnClip(null,true);
    message.append(' ',link,choose);
   }
  }finally{if(version===inputVersion)button.disabled=false}
 };
 async function importItem(url,message,edit,checkQuality=false) {
  if(edit!=='save')throw Error('Kies eerst een eigen bron.');
  const job=await post('/api/discovery/import',{url,authorized:true});
  for(;;){
   await freshState();
   const current=state.jobs.find(entry=>entry.id===job.id);
   if(current?.status==='done'){
    if(checkQuality&&current.qualityIssue&&!confirm(current.qualityIssue+' Deze kopie toch opslaan op je pc?')){
     message.textContent='Geen extra kopie gedownload. De bron blijft in Mijn clips.';
     return;
    }
    return current.sourceId;
   }
   if(!current)throw Error('Importtaak ontbreekt. Controleer Mijn clips en probeer opnieuw.');
   if(['failed','cancelled','interrupted'].includes(current.status)){
    const reason=current.error||'Import geannuleerd.';
    const explanation=/sign in|cookies|private video|login/i.test(reason)?'Dit platform vereist aanmelding of toegang.':
     /requested format|no video formats/i.test(reason)?'Geen toegestane downloadvariant gevonden.':
     /unavailable|not available|removed/i.test(reason)?'De video is niet meer openbaar beschikbaar.':reason;
    throw Error(explanation+' Open het origineel voor de officiële download of koppel je eigen bestand.');
   }
   message.textContent=[current?.stage||'In wachtrij',current?.downloadProgress!=null?Math.round(current.downloadProgress)+'%':''].filter(Boolean).join(' · ');
   const cancel=document.createElement('button');
   cancel.type='button';cancel.textContent='Annuleren';
   cancel.onclick=()=>post('/api/jobs/'+job.id+'/cancel',{}).catch(error);
   message.append(' ',cancel);
   await new Promise(resolve=>setTimeout(resolve,1500));
  }
 }
})();
