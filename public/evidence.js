(()=>{
 'use strict';
 const actions={shares:'Gedeeld',saves:'Bewaard',comments:'Reacties',followers:'Nieuwe volgers',likes:'Likes'};
 const actionTotal=k=>k==='followers'?'Nieuwe volgers via deze video':actions[k]+' totaal';
 const metrics={views:'Weergaven totaal',growth:'Groei 6–48 uur',early:'Na 3 s (%)',watch:'Gemiddelde kijktijd (s)',shown:'Weergegeven in feed',feedViews:'Weergaven uit Shorts-feed',engaged:'Volledige weergaven (totaal)',feedEngaged:'Volledige weergaven uit Shorts-feed',stayed:'Bleef kijken (%)',viewed:'Gemiddeld percentage bekeken (%)',completion:'Uitgekeken (%)',forYou:'Voor jou (%)'};
 const durationLabel='Gemiddelde weergaveduur (s)';
 const choiceTip='‘Bleef kijken’ vergelijkt kijken met wegvegen. Kijkersbehoud laat per seconde zien welk deel nog kijkt.';
 const sourceTip='De verkeersbron vertelt hoe iemand de Short vond. De afspeellocatie vertelt waar diegene keek. Houd die cijfers apart.';
 const periods={lifetime:'Sinds publicatie','7d':'7 dagen','28d':'28 dagen',item:'Openbare teller'};
 const reelPeriods={item:periods.item,insight:'Reel-inzichten zonder periode',...periods};
 const insightNote='Deze meting blijft buiten de berekening van de groei sinds publicatie.';
 const reelMetrics={viewers:'Kijkers',reach:'Bereikte accounts',nonFollowerShare:'Weergaven van niet-volgers (%)',initialViews:'Eerste weergaven',watchTotal:'Totale kijktijd (s)'};
 const promotions={unknown:'Onbekend',organic:'Geen betaalde promotie',boosted:'Betaald gepromoot'};
 const period=s=>(reelPeriods[s.period]||periods.lifetime)+(s.periodEnd?' t/m '+brief(s.periodEnd+'T00:00:00'):'');
 const recognition={unknown:'Onbekend',short:'Ja',other:'Nee'};
 const labels={unknown:'Onbekend',noNotice:'Geen melding gezien',restricted:'Beperkt',eligible:'Expliciet geschikt',pending:'In behandeling',none:'Geen bezwaar',denied:'Afgewezen',granted:'Toegekend',public:'Openbaar en verwerkt',private:'Niet openbaar',processing:'In verwerking',account:'Account',post:'Publicatie',approve:'Goed',reject:'Afgekeurd',youtube:'YouTube Shorts',tiktok:'TikTok',instagram:'Instagram Reels'};
 labels.duplicate='Overgeslagen · vergelijkbaar verhaal al gebruikt';
 const quickChecks={unknown:'Onbekend',unavailable:'Niet gelukt',warning:'Waarschuwing ontvangen',noWarning:'Geen waarschuwing gezien'};
 const fmt=n=>n==null?'—':Number(n).toLocaleString('nl-NL',{maximumFractionDigits:2});
 const date=at=>at?new Date(at).toLocaleString('nl-NL'):'—';
 metrics.feedShare='Aandeel weergaven uit Shorts-feed (%)';
 metrics.likePeak='Meeste likes op (s)';
 metrics.drop='Uitval op (s)';
 const version=p=>p.receipt?'Gecontroleerde kopie':p.withoutExport?'Zonder export':'v'+p.revision;
 const title=p=>[labels[p.platform],p.title,version(p),p.video!==p.title?p.video:null].filter(Boolean).join(' · ');
 const label=k=>k==='watch'&&selectedPlatform==='youtube'?durationLabel:metrics[k]||(actions[k]+' per 1.000');
 let host;
 function node(tag,parent,text,cls){
  const n=document.createElement(tag);
  if(text!=null)n.textContent=text;
  if(cls)n.className=cls;
  parent.append(n);
  return n;
 }
 const grid=parent=>node('div',parent,null,'evGrid');
 function button(parent,text,click){
  const b=node('button',parent,text);b.type='button';b.onclick=click;return b;
 }
 function fold(parent,text){
  const d=node('details',parent);node('summary',d,text);return d;
 }
 function field(parent,name,text,type='text',required=false){
  const l=node('label',parent);
  if(typeof text==='string')l.textContent=text;else l.append(text);
  const el=node(Array.isArray(type)?'select':type==='textarea'?'textarea':'input',l);
  el.name=name;el.required=required;
  if(Array.isArray(type))for(const opt of type){
   const [key,value]=Array.isArray(opt)?opt:[opt,labels[opt]];
   node('option',el,value).value=key;
  }else if(type!=='textarea'){
   el.type=type;
   if(type==='number'){el.min='0';el.step='any'}
   if(type==='datetime-local')el.step='1';
  }
  return el;
 }
 function dialog(name){
  const d=node('dialog',document.body,null,'cvEvidence evDialog');
  const top=node('div',d,null,'evBar');node('h2',top,name);
  button(top,'Sluiten',()=>d.close());
  d.onclose=()=>{d.querySelectorAll('video').forEach(v=>v.pause());d.remove()};
  d.showModal();return d;
 }
 function player(parent,p,point){
  const video=node('video',parent);
  video.controls=true;video.preload='metadata';video.playsInline=true;
  video.onerror=()=>node('p',parent,'Deze exportversie is niet meer beschikbaar.');
  if(point!=null){
   video.onloadedmetadata=()=>{
    if(!Number.isFinite(video.duration)||point>video.duration){
     node('p',parent,'Dit meetpunt valt buiten de afspeelbare video. Controleer de meting.');
     return;
    }
    const start=Math.max(0,Math.min(point-2,video.duration-4)),end=Math.min(start+4,video.duration);
    let frame;
    function limit(){
     cancelAnimationFrame(frame);
     if(video.currentTime>=end){
      video.pause();
      video.currentTime=end;
     }else if(!video.paused&&video.isConnected)frame=requestAnimationFrame(limit);
    }
    video.onplay=()=>{
     if(video.currentTime<start||video.currentTime>=end)video.currentTime=start;
     limit();
    };
    video.ontimeupdate=()=>{if(!video.paused)limit()};
    button(parent,'Bekijk '+fmt(start)+' – '+fmt(end)+' s',()=>{
     video.currentTime=start;
     video.play().catch(()=>{});
    });
    // Open on the reported moment. The play button above includes the surrounding seconds.
    video.currentTime=point;
   };
  }
  video.src=p.receipt?'/api/calendar/'+encodeURIComponent(p.receipt.id)+'/preview?proof='+p.receipt.proof:
   '/api/evidence/replay/'+encodeURIComponent(p.clipId)+'/'+p.stamp;
  return video;
 }
 function submit(d,f,route,prepare,afterSave){
  const note=node('p',f);note.setAttribute('role','status');
  const save=node('button',f,'Lokaal bewaren','evPrimary');save.type='submit';
  f.onsubmit=async e=>{
   e.preventDefault();save.disabled=true;note.textContent='Opslaan…';
   try{
    const input=Object.fromEntries(new FormData(f));
    for(const el of f.elements){
     if(!el.name)continue;
     if(el.disabled){delete input[el.name];continue}
     if(el.type==='number')input[el.name]=el.value===''?null:el.valueAsNumber;
     if(el.type==='datetime-local')input[el.name]=el.value?new Date(el.value).toISOString():null;
     if(el.type==='checkbox')input[el.name]=el.checked;
    }
    const result=await post('/api/evidence/'+route,prepare(input));
    afterSave?.();
    d.close();
    if(host?.isConnected)mount(host,result.id);
    if(route==='review'){
     const msg=dialog('Beoordeling bewaard');
     node('p',msg,'Je feedback staat lokaal bij deze versie.');
    }
   }catch(err){note.textContent=err.message;save.disabled=false}
  };
 }
 async function review(clipId){
  const d=dialog('Beoordeel de clip'),note=node('p',d,'Clip ophalen…');
  try{
   const data=await api('/api/evidence');
   const clip=data.clips.find(c=>c.clipId===clipId);
   if(!clip)throw Error('Clip niet beschikbaar.');
   note.textContent=title(clip);
   const video=clip.stamp?player(d,clip):null;
   const f=node('form',d),g=grid(f);
   const story=field(g,'story','Zou je dit verhaal kiezen?',['unknown','approve','reject','duplicate']);
   field(g,'edit','Klopt de montage?',['unknown','approve','reject']);
   const previous=data.reviews.filter(r=>r.clipId===clipId);
   reviewControls(f,video,clip,data,previous,story);
   field(f,'correction','Wat heb je aangepast of wat moet anders?','textarea').maxLength=800;
   if(previous.length){
    const box=fold(f,'Eerdere beoordelingen ('+previous.length+')');
    for(const r of previous)reviewLine(box,r,data);
   }
   submit(d,f,'review',input=>({...input,clipId,revision:clip.revision,stamp:clip.stamp}));
  }catch(err){note.textContent=err.message}
 }
 function reviewControls(f,video,clip,data,previous,story){
  const gridBox=grid(f);
  const el=field(gridBox,'element','Onderdeel',Object.entries(data.elements));
  const beat=field(gridBox,'beat','Waar in het verhaal?',Object.entries(data.beats));
  const moment=field(gridBox,'point','Moment in seconden (optioneel)','number');
  const use=video&&button(f,'Dit moment kiezen',()=>{
   video.pause();
   moment.value=String(Math.max(0,Math.min(Math.round(video.currentTime*1000),Math.ceil(clip.seconds*1000)-1))/1000);
   update();
  });
  if(use){
   f.prepend(use);
   use.disabled=true;
   const ready=()=>{use.disabled=video.readyState<1||!Number.isFinite(clip.seconds)||clip.seconds<=0};
   video.addEventListener('loadedmetadata',ready);
   video.addEventListener('error',()=>{use.disabled=true});
   ready();
  }
  const note=node('small',f);
  const prev=field(f,'follows','Eerdere correctie controleren',[['','Nieuwe beoordeling']]);
  const duplicate=Array.from(story.children).find(option=>option.value==='duplicate');
  function update(){
   if(use)use.textContent=Number.isFinite(moment.valueAsNumber)?'Gekozen op '+fmt(moment.valueAsNumber)+' s · Opnieuw kiezen':'Dit moment kiezen';
   const whole=el.value==='all'&&beat.value==='none'&&moment.value==='';
   duplicate.disabled=!whole;
   if(!whole&&story.value==='duplicate')story.value='unknown';
   note.textContent=whole?
    story.value==='duplicate'?'Dit moment wordt overgeslagen en telt niet als afwijzing.':'Je oordeel over het verhaal geldt voor de hele clip.':
    'Deze feedback geldt alleen voor je selectie. Het verhaal als geheel krijgt hierdoor geen andere score.';
  }
  function options(){
   const rows=previous.filter(r=>r.sourceId===clip.sourceId&&r.revision<clip.revision&&r.correction&&(r.element||'all')===el.value);
   prev.replaceChildren();
   node('option',prev,'Nieuwe beoordeling').value='';
   for(const r of rows.reverse())node('option',prev,'v'+r.revision+' · '+(r.point!=null?fmt(r.point)+' s · ':'')+r.correction.slice(0,90)).value=r.id;
   prev.parentElement.hidden=prev.disabled=!rows.length;
   update();
  }
  el.onchange=options;story.onchange=beat.onchange=moment.oninput=update;options();
 }
 function reviewLine(box,r,data){
  const tag=[data.elements?.[r.element||'all'],data.beats?.[r.beat]&&r.beat!=='none'?data.beats[r.beat]:null,
   Number.isFinite(r.point)?'Montage '+fmt(r.point)+' s':null,
   Number.isFinite(r.sourcePoint)?'Bron '+fmt(r.sourcePoint)+' s':null];
  node('p',box,[title(r),date(r.at),...tag,'Verhaal '+labels[r.story],'Montage '+labels[r.edit],r.correction].filter(Boolean).join(' · '));
  if(r.previous){
   const reason=data.reviews.find(old=>old.id===r.previous.id)?.correction;
   const changed=r.previous.changed;
   node('small',box,['Eerdere correctie op v'+r.previous.revision,reason,changed==null?'Vergelijking niet beschikbaar':
    changed?'Instellingen gewijzigd':'Dezelfde instellingen'].filter(Boolean).join(' · '));
  }
 }
 function storyFields(f){
  const info=grid(fold(f,'Verhaal en montage'));
  for(const [k,l] of Object.entries({creator:'Maker',topic:'Onderwerp',format:'Format',slot:'Tijdvak',variant:'Openingsvariant',firstLine:'Eerste zin',firstFrame:'Eerste beeld',setup:'Aanloop (s)',reveal:'Onthulling (s)',reaction:'Reactie (s)'}))field(info,k,l,['setup','reveal','reaction'].includes(k)?'number':'text');
  return info.parentElement;
 }
 function exportOptions(data){
  return data.clips.filter(c=>c.stamp).map(c=>[c.clipId,title(c)+' · '+date(c.created)]);
 }
 function attach(data,p){
  const d=dialog('Export koppelen'),f=node('form',d);
  node('p',f,title(p)+' · '+date(p.publishedAt));
  node('p',f,'Kies de exacte montage van deze publicatie. Alle eerdere metingen blijven bewaard. Je kunt deze koppeling daarna niet wijzigen.');
  if(p.platform==='instagram'&&!p.publishedAt){
   node('p',f,'Voor het koppelen is het exacte tijdstip van plaatsing nodig.');
   field(f,'publishedAt','Geplaatst op (lokale tijd)','datetime-local',true);
  }
  field(f,'clipId','Gepubliceerde export',[['','Kies de juiste versie'],...exportOptions(data)],true);
  storyFields(f);
  submit(d,f,'attach',input=>{
   const chosen=data.clips.find(c=>c.clipId===input.clipId);
   return {...input,platform:p.platform,video:p.video,postId:p.id,revision:chosen.revision,stamp:chosen.stamp};
  });
 }
 function videoId(raw,platform){
  const value=raw.trim();
  if(platform==='instagram'){
   if(/^[\w-]{1,64}$/.test(value))return value;
   const link=value.startsWith('/')?'https://www.instagram.com'+value:
    /^(?:(?:www|m)\.)?instagram\.com\//i.test(value)?'https://'+value:value;
   let url;
   try{url=new URL(link)}catch{}
   if(url&&/^https?:$/.test(url.protocol)&&!url.username&&!url.password&&!url.port&&/^(?:(?:www|m)\.)?instagram\.com$/.test(url.hostname)){
    const code=url.pathname.match(/^\/(?:[\w.]{1,30}\/)?reel\/([\w-]{1,64})\/?$/)?.[1];
    if(code)return code;
   }
   throw Error('Vul de link of code van één Instagram Reel in.');
  }
  if(!value.includes('/'))return value;
  const url=new URL(value),host=url.hostname.replace(/^(www|m|studio)\./,'');
  if(platform==='youtube'){
   if(host==='youtu.be')return url.pathname.slice(1).split('/')[0];
   if(host==='youtube.com')return url.pathname==='/watch'?url.searchParams.get('v'):url.pathname.match(/^\/(?:shorts|video)\/([\w-]{11})(?:\/|$)/)?.[1];
  }else if(host==='tiktok.com')return url.pathname.match(/\/video\/(\d{15,22})(?:\/|$)/)?.[1];
  throw Error('Controleer de link en het gekozen platform.');
 }
 function measurement(data,p,existing){
  const d=dialog(p?'Meting toevoegen':'Koppel een publicatie');
  const f=node('form',d);
  let clip,platform,id,likePeak;
  function limitPeak(){
   if(!likePeak)return;
   const seconds=p?.seconds??data.clips.find(c=>c.clipId===clip?.value)?.seconds;
   likePeak.max=Number.isFinite(seconds)?String(seconds):'';
  }
  if(p){
   node('p',f,title(p));
   if(p.platform==='instagram'&&!p.publishedAt)field(f,'publishedAt','Geplaatst op (lokale tijd, indien bekend)','datetime-local');
  }else{
   const g=grid(f);
   platform=field(g,'platform','Platform',['tiktok','youtube','instagram']);platform.value=selectedPlatform;
   id=field(g,'video','Videolink of ID','text',true);
   clip=field(g,'clipId','Gepubliceerde export',[['','Zonder export · alleen cijfers'],...exportOptions(data)]);
   const name=field(g,'postTitle','Naam in Clipverse');
   const creator=field(g,'postCreator','Maker van de bron (optioneel)');
   name.placeholder='Bijvoorbeeld de titel van de post';
   if(existing){
    platform.value=existing.platform;id.value=existing.video;
    name.value=existing.title||'';
    if(data.clips.some(c=>c.stamp&&c.clipId===existing.clipId&&c.revision===existing.revision))clip.value=existing.clipId;
   }
   const publication=field(g,'publishedAt','Geplaatst op (lokale tijd)','datetime-local',true);
   const sourceFields=storyFields(f);
   const help=node('p',f);
   clip.onchange=()=>{
    limitPeak();
    const reel=platform.value==='instagram';
    publication.required=!!clip.value||!reel;
    help.textContent=reel?(clip.value?'Vul de exacte plaatsingstijd in om de export te koppelen.':'Plaatsingstijd onbekend? Laat die leeg. Je kunt de tijd en de export later toevoegen.'):
     'Je kunt de juiste montage later koppelen. Tot die tijd gebruikt Clipverse deze metingen alleen om bereik te volgen.';
    name.parentElement.hidden=creator.parentElement.hidden=!!clip.value;
    help.hidden=!!clip.value&&!reel;
    creator.disabled=!!clip.value;
    sourceFields.hidden=!clip.value;
   };
  }
  const main=grid(f);
  const at=field(main,'at','Gemeten op (lokale tijd)','datetime-local',true);
  const now=new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,19);
  let editedTime=false;
  at.oninput=()=>{editedTime=true};
  const source=field(main,'source','Bron van meting','text',true);
  field(main,'visibility','Zichtbaarheid',['unknown','public','private','processing']);
  field(main,'eligibility','Aanbevelingen',['unknown','noNotice','eligible','restricted']).onchange=e=>{if(e.target.value==='restricted')notice.open=true};
  field(main,'views',metrics.views,'number').step='1';
  const duration=document.createElement('span');
  const watch=field(main,'watch',duration,'number');
  const hint=node('p',f);
  const specific=grid(f);
  const tips=node('div',f);
  function hide(el,hidden){
   el.disabled=el.parentElement.hidden=hidden;
  }
  function fields(){
   specific.replaceChildren();
   tips.replaceChildren();
   likePeak=null;
   const target=p?.platform||platform.value,yt=target==='youtube',reel=target==='instagram';
   duration.textContent=yt?durationLabel:metrics.watch;
   if(clip)clip.onchange();
   if(!editedTime)at.value=reel?'':now;
   if(id)id.placeholder=reel?'Reel-link of code':'';
   if(!reel)source.placeholder='Bijv. Studio';
   verification.replaceChildren();
   field(verification,'checked',reel?'Tellers en correcties gecontroleerd':'Organisch bereik en tellers gecontroleerd','checkbox');
   if(!yt&&!reel)hint.textContent='Vul cijfers sinds publicatie in. Neem bij Meeste likes het tijdstip over dat TikTok bij de video toont. Laat onbekende cijfers leeg.';
   if(yt){
    const help=fold(tips,'Welke cijfers neem ik over uit Studio?');
    node('p',help,'‘Weergegeven in feed’ telt hoe vaak YouTube deze Short in de feed liet zien. Gebruik hier geen kanaaltotaal of miniatuurvertoningen.');
    node('p',help,'Kies bij Verkeersbron de rij Shorts-feed. Neem het aantal uit de kolom Weergaven over als het erbij staat. '+sourceTip);
    node('p',help,choiceTip+' ‘Volledige weergaven’ telt hoe vaak iemand na de eerste seconden bleef kijken. De Short hoeft daarvoor niet uitgekeken te zijn.');
   }
   const insights=[];
   function toggleInsights(hidden){
    for(const el of [watch,...insights,...retentionFields,...followerFields])hide(el,hidden);
    retention.hidden=hidden;
   }
   if(yt)field(specific,'recognition','Herkend als Short?',Object.entries(recognition));
   if(yt||reel){
    const report=field(specific,'period','Meetperiode',Object.entries(reel?reelPeriods:periods));
    const end=field(specific,'periodEnd','Laatste dag van de periode','date');
    if(reel){
     report.value='item';
     field(specific,'promotion','Betaalde promotie',Object.entries(promotions));
     for(const [key,name] of Object.entries(reelMetrics)){
      const el=field(specific,key,name,'number');
      if(key==='nonFollowerShare')el.max='100';
      else if(key!=='watchTotal')el.step='1';
      insights.push(el);
     }
    }
    report.onchange=()=>{
     end.required=['7d','28d'].includes(report.value);
     hide(end,!end.required);
     const counter=report.value==='item';
     if(yt){
      tips.hidden=counter;
      source.placeholder=counter?'Bijv. openbare teller op de Short':'Bijv. YouTube Studio';
      hint.textContent=counter?'Neem alleen de openbare cijfers over. Kies een meetperiode voor cijfers uit Studio.':
       'Gebruik één Short en één periode. Zie je bij de verkeersbron Shorts-feed alleen een percentage? Vul dan alleen het aandeel in. Laat ‘Weergegeven in feed’ leeg als Studio dit aantal bij deze Short niet toont.';
     }else{
      source.placeholder=report.value==='item'?'Bijv. openbare teller op de Reel':'Bijv. Reel-inzichten';
      hint.textContent=report.value==='item'?'Alleen de openbare teller gezien? Laat de meetperiode zo staan. Kies voor statistieken zonder datumbereik ‘Reel-inzichten zonder periode’.':
       'Neem Kijkers en Bereikte accounts apart over. Het percentage niet-volgers gaat over de weergaven van deze Reel. Laat onbekende cijfers leeg.';
     }
     toggleInsights(counter);
    };
    report.onchange();
   }else toggleInsights(false);
   if(reel)return;
   if(!yt)field(specific,'quickCheck','Controle vóór plaatsing in TikTok',Object.entries(quickChecks));
   for(const key of (yt?['shown','stayed','feedViews','feedShare','engaged','feedEngaged','viewed']:['completion','forYou','likePeak'])){
    const el=field(specific,key,metrics[key],'number');
    if(yt)insights.push(el);
    if(['shown','feedViews','engaged','feedEngaged'].includes(key))el.step='1';
    if(key==='feedShare'||key==='stayed')el.max='100';
    if(key==='likePeak'){
     el.placeholder='Bijv. 12,5';
     likePeak=el;
     limitPeak();
    }
   }
  }
  const notice=fold(f,'Melding en bezwaar');
  const ng=grid(notice);
  field(ng,'scope','Geldt voor',['unknown','post','account']);
  field(ng,'appeal','Bezwaar',['unknown','none','pending','denied','granted']);
  field(ng,'firstObserved','Eerst gezien','datetime-local');
  field(ng,'effectiveAt','Ingangsdatum','datetime-local');
  field(ng,'decisionAt','Besluit op','datetime-local');
  field(ng,'reference','Bewijsreferentie');
  field(notice,'notice','Letterlijke melding','textarea');
  const retention=fold(f,'Retentie en verkeersbron');
  const retentionFields=[field(retention,'traffic','Verkeersbron'),field(retention,'drop','Kijkers haken af op (s)','number')];
  const points=field(retention,'points','Retentie per regel in seconden en procenten, gescheiden door een spatie','textarea');
  points.placeholder='1 84\n3 62\n12 41';
  retentionFields.push(points);
  const actionsBox=fold(f,'Interacties en correcties');
  node('p',actionsBox,'Laat onbekende cijfers leeg. Vul bij eigen acties alleen 0 in als je hebt gecontroleerd dat jij en je bekenden niets hebben gedaan.');
  const followerFields=[];
  for(const [k,l] of Object.entries(actions)){
   const row=grid(actionsBox);
   const total=field(row,k,actionTotal(k),'number');
   const omit=field(row,'omit_'+k,'Waarvan jij of bekenden','number');
   omit.setAttribute('aria-label',l+' van jou of bekenden');
   total.step=omit.step='1';
   if(k==='followers')followerFields.push(total,omit);
  }
  const verification=node('div',f);
  fields();if(platform)platform.onchange=fields;
  node('p',f,'Alleen lokaal. Deze meting verandert je publicatie niet.');
  submit(d,f,'snapshot',input=>{
   const selected=p||data.clips.find(c=>c.clipId===clip.value);
   const retention=curvePoints(input.points);
   const excluded=Object.fromEntries(Object.keys(actions).map(k=>[k,input['omit_'+k]]));
   return {...input,platform:p?.platform||input.platform,video:p?.video||videoId(input.video,input.platform),postId:p?.id,withoutExport:!selected||selected.withoutExport===true,revision:selected?.revision,stamp:selected?.stamp,retention,excluded};
  });
 }
 function curvePoints(raw){
  if(!raw?.trim())return [];
  return raw.trim().split(/\r?\n/).map(line=>{
   const a=line.trim().replaceAll(',','.').split(/\s+/).map(Number);
   if(a.length!==2||!a.every(Number.isFinite))throw Error('Gebruik per regel één seconde en één percentage.');
   return {sec:a[0],percent:a[1]};
  });
 }
 function likeForm(p,s,current,parent){
  const d=dialog('Wanneer kwamen de likes?');
  node('p',d,p.title+' · '+date(s.at)+' · '+fmt(s.likes)+' likes');
  node('p',d,'Neem de percentages over uit TikTok Studio → Interactie van deze meting. Sla onbekende seconden over. Een 0 betekent dat Studio 0% liet zien.');
  const f=node('form',d);
  const el=field(f,'points','Per regel de seconde en het percentage van alle likes','textarea',true);
  el.placeholder='0 8\n1 32\n2 18';el.rows=6;
  if(current){
   el.value=current.points.map(t=>t.sec+' '+t.percent).join('\n');
   node('small',f,'Je eerdere versie blijft bewaard.');
  }
  submit(d,f,'like-timing',input=>{
   const points=curvePoints(input.points);
   if(new Set(points.map(row=>row.sec)).size!==points.length)throw Error('Gebruik elke seconde één keer.');
   return {postId:p.id,at:s.at,version:current?.version||0,points};
  },()=>parent?.close());
 }
 function likeData(p,s){
  return p.platform==='tiktok'&&s.likes>0?p.likeTimings?.findLast(v=>v.at===s.at):null;
 }
 function likeMoment(parent,p,s,replayable,timelineDialog){
  if(p.platform!=='tiktok'||!(s.likes>0))return;
  const current=likeData(p,s);
  const edit=()=>likeForm(p,s,current,timelineDialog);
  if(!current){
   button(parent,'Likes per seconde toevoegen',edit).className='evAddTiming';
   return;
  }
  const box=node('section',parent,null,'evTiming');
  node('h3',box,'Wanneer kwamen de likes?');
  const likes=new Map(current.points.map(t=>[t.sec,t.percent]));
  const retention=new Map(s.retention.map(t=>[t.sec,t.percent]));
  const times=[...new Set([...likes.keys(),...retention.keys()])].sort((a,b)=>a-b);
  const peak=current.points.reduce((best,row)=>row.percent>best.percent?row:best);
  if([0,1,2].every(t=>likes.has(t))){
   const first=likes.get(0)+likes.get(1)+likes.get(2);
   if(first<=100)node('p',box,'Rond '+percent(first)+' van alle likes viel in de eerste drie seconden (0, 1 en 2 s).');
  }
  const chart=node('div',box,null,'evLikePlot');
  chart.setAttribute('aria-hidden','true');
  const duration=Math.max(1,p.seconds||0,times.at(-1));
  const x=t=>100*t/duration,max=Math.max(100,...retention.values());
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('viewBox','0 0 100 100');svg.setAttribute('preserveAspectRatio','none');
  function shape(tag,attrs){
   const el=document.createElementNS(svg.namespaceURI,tag);
   for(const [k,v] of Object.entries(attrs))el.setAttribute(k,v);
   svg.append(el);return el;
  }
  const y=v=>100-100*v/max;
  for(const [sec,v] of likes)shape('line',{x1:x(sec),x2:x(sec),y1:100,y2:y(v),class:'evLikeBar'});
  // Only draw a line between adjacent observations. No invented values in gaps.
  let previous;
  for(const [sec,v] of retention){
   if(previous!=null&&sec-previous<=1)shape('line',{x1:x(previous),x2:x(sec),y1:y(retention.get(previous)),y2:y(v),class:'evRetain'});
   shape('line',{x1:x(sec),x2:x(sec),y1:y(v),y2:y(v),class:'evDot'});
   previous=sec;
  }
  const cursor=shape('line',{y1:0,y2:100,class:'evCursor'});
  chart.append(svg);
  const track=node('div',box,null,'evLikeTrack');
  const slider=node('input',track);
  slider.type='range';slider.min=0;slider.max=duration;slider.step='any';
  slider.setAttribute('aria-label','Kies een gemeten moment');
  slider.disabled=times.length===1;
  const read=node('div',box,null,'evLikeRead');
  const marker=node('strong',read);
  const total=node('span',read),kept=node('span',read);
  let sec,position;
  function show(index){
   position=index;sec=times[index];slider.value=sec;
   cursor.setAttribute('x1',x(sec));cursor.setAttribute('x2',x(sec));
   marker.textContent=fmt(sec)+' s';
   total.textContent=percent(likes.get(sec))+' van alle likes';
   kept.textContent=percent(retention.get(sec))+' kijkt nog';
   slider.setAttribute('aria-valuetext',[marker.textContent,total.textContent,kept.textContent].join(' · '));
  }
  function nearest(t){
   return times.reduce((a,b,j)=>Math.abs(b-t)<Math.abs(times[a]-t)?j:a,0);
  }
  slider.oninput=()=>show(nearest(slider.valueAsNumber));
  slider.onkeydown=e=>{
   const delta={ArrowLeft:-1,ArrowRight:1,ArrowUp:1,ArrowDown:-1,Home:-times.length,End:times.length}[e.key];
   if(!delta)return;
   e.preventDefault();
   show(Math.max(0,Math.min(position+delta,times.length-1)));
  };
  chart.onclick=e=>{
   const r=chart.getBoundingClientRect();
   show(nearest(duration*(e.clientX-r.left)/r.width));
  };
  show(times.indexOf(peak.sec));
  node('small',box,'De balken verdelen de likes over de video. De lijn toont het kijkersbehoud. Een streepje betekent onbekend. Door afronding kan de som afwijken.');
  if(s.likePeak!=null&&likes.get(s.likePeak)!=null&&likes.get(s.likePeak)<peak.percent)node('p',box,'De piek wijkt af van het eerder gemelde tijdstip. Controleer de meting.','evAlert');
  if(replayable)button(box,'Moment bekijken',()=>player(dialog(p.title+' · '+fmt(sec)+' s'),p,sec));
  const history=fold(box,'Meetpunten bekijken');
  for(const series of p.likeTimings.filter(v=>v.at===s.at).reverse()){
   node('p',history,series.source+' · versie '+series.version+' · '+date(series.recordedAt));
   node('p',history,series.points.map(t=>fmt(t.sec)+' s → '+percent(t.percent)).join(' · '));
  }
  button(history,'Verdeling corrigeren',edit);
 }
 function retentionGraph(parent,points){
  if(points.length<2)return;
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('viewBox','0 0 320 92');svg.setAttribute('aria-hidden','true');
  const line=document.createElementNS(svg.namespaceURI,'polyline');
  const max=Math.max(100,...points.map(p=>p.percent));
  line.setAttribute('points',points.map(p=>(4+312*p.sec/points.at(-1).sec)+','+(88-84*p.percent/max)).join(' '));
  svg.append(line);parent.append(svg);
 }
 const age=s=>s.age==null?'—':s.age<1?fmt(s.age*60)+' min':fmt(s.age)+' uur';
 const reelViews=s=>fmt(s.views)+(s.views===1?' weergave':' weergaven');
 const reelAge=s=>s.age==null?'Plaatsingstijd onbekend':'Gemeten na '+age(s);
 const availableReplay=(data,p)=>p.receipt||p.stamp&&data.clips.some(c=>c.clipId===p.clipId&&c.stamp===p.stamp);
 function measuredMoments(p,s){
  const points=[['Uitval',s.drop]];
  if(p.platform==='tiktok')points.push(['Meeste likes',s.likePeak]);
  return points.filter(([,point])=>Number.isFinite(point));
 }
 function replayMoment(parent,p,name,point,preview=false){
  const label=name+' op '+fmt(point)+' s';
  button(parent,preview?'▷  '+label+' terugkijken':label,()=>player(dialog(label),p,point));
 }
 function timeline(parent,p,data,highlight){
  const yt=p.platform==='youtube',reel=p.platform==='instagram';
  const replayable=availableReplay(data,p);
  node('p',parent,[p.creator,p.topic,p.format,p.slot,p.variant,p.seconds?fmt(p.seconds)+' s':'','Geplaatst '+date(p.publishedAt),p.firstFrame,p.firstLine].filter(Boolean).join(' · '));
  if(!reel||p.checkpoints.some(r=>r.views!=null))node('p',parent,'Weergaven sinds publicatie · '+p.checkpoints.map(({h,views})=>(h===168?'7 d':h+' u')+' → '+fmt(views)).join(' · '));
  if(p.reviewIds?.length){
   const own=fold(parent,'Feedback bij deze export ('+p.reviewIds.length+')');
   for(const r of data.reviews)if(p.reviewIds.includes(r.id)){
    reviewLine(own,r,data);
    if(replayable&&Number.isFinite(r.point))replayMoment(own,p,data.elements[r.element||'all'],r.point,true);
   }
   node('small',own,'De cijfers horen bij de hele publicatie. Je kunt hieruit geen effect van één wijziging afleiden.');
  }
  if(p.inconsistent)node('p',parent,'Weergaven zijn gedaald. Controleer de tellers. Deze reeks telt niet mee.','evAlert');
  for(const s of [...p.snapshots].reverse()){
   const description=reel?reelAge(s)+' · '+reelViews(s):fmt(s.age)+' uur oud · '+fmt(s.views)+' views';
   const box=fold(parent,date(s.at)+' · '+period(s)+' · '+description+(s.velocity!=null?' · '+fmt(s.velocity)+' per uur':''));
   box.open=s===(highlight||p.snapshots.at(-1));
   if(highlight===s)box.className='evEarlier';
   node('p',box,s.guidance,'evAdvice');
   if(yt)node('p',box,'Herkend als Short · '+recognition[s.recognition||'unknown']+(s.period&&s.period!=='lifetime'?' · Buiten groei en vergelijking sinds publicatie':''));
   if(reel){
    if(s.period==='insight')node('p',box,insightNote);
    node('p',box,[s.source,s.traffic,'Zichtbaarheid · '+labels[s.visibility],'Aanbevelingen · '+labels[s.eligibility],'Promotie · '+promotions[s.promotion||'unknown']].filter(Boolean).join(' · '));
    if(s.notice||s.reference||s.appeal!=='unknown')node('p',box,[labels[s.scope],'Bezwaar · '+labels[s.appeal],s.notice,s.reference].filter(Boolean).join(' · '));
   }else node('p',box,[s.source,s.traffic,labels[s.visibility],labels[s.eligibility],labels[s.scope],'Bezwaar '+labels[s.appeal],s.notice,s.reference].filter(Boolean).join(' · '));
   if(p.platform==='tiktok'&&s.quickCheck&&s.quickCheck!=='unknown')node('p',box,'Controle vóór plaatsing · '+quickChecks[s.quickCheck]);
   if(s.firstObserved||s.effectiveAt||s.decisionAt)node('p',box,'Eerst gezien '+date(s.firstObserved)+' · Geldig vanaf '+date(s.effectiveAt)+' · Besluit '+date(s.decisionAt));
   const results=node('dl',box,null,'evResults');
   const keys=reel?['views',...Object.keys(reelMetrics),'watch']:yt?['views','shown','feedViews','feedShare','engaged','feedEngaged','stayed','viewed','watch']:['views','forYou','watch','completion','drop','likePeak'];
   for(const k of keys){
    const name=yt&&k==='watch'?durationLabel:reelMetrics[k]||metrics[k];
    const share=k==='feedShare'||k==='nonFollowerShare'||k==='stayed'||k==='viewed';
    node('dt',results,share?name.replace(' (%)',''):name);
    node('dd',results,share?percent(s[k]):fmt(s[k]));
   }
   for(const k of Object.keys(actions))if(s[k]!=null){
    const net=reel?s.adjusted?.[k]:s.organic[k];
    node('p',box,actionTotal(k)+' '+fmt(s[k])+' · uitgesloten '+fmt(s.excluded[k])+' · na correctie '+fmt(net)+' · per 1.000 weergaven '+fmt(s.rates[k]));
   }
   if(reel)node('small',box,'Een streepje betekent onbekend. Correcties trekken alleen gemelde acties van jou en bekenden af.');
   if(!likeData(p,s))retentionGraph(box,s.retention);
   likeMoment(box,p,s,replayable,parent);
   if(s.retention.length)node('p',box,s.retention.map(r=>fmt(r.sec)+' s → '+fmt(r.percent)+'%').join(' · '));
   if(replayable){
    const markers=[['Aanloop',p.setup],['Onthulling',p.reveal],['Reactie',p.reaction],...measuredMoments(p,s)];
    for(const [name,point] of markers)if(Number.isFinite(point))replayMoment(box,p,name,point);
   }
  }
 }
 let selectedPlatform='tiktok',selectedPost='',selectedSection='Publicaties';
 const percent=n=>n==null?'—':fmt(n)+'%';
 const brief=at=>at?new Date(at).toLocaleDateString('nl-NL',{day:'numeric',month:'short',year:'numeric'}):'Datum onbekend';
 function graph(parent,points,drop,seconds){
  const max=Math.max(100,...points.map(p=>p.percent));
  const axis=seconds||points.at(-1).sec||1;
  const x=t=>100*t/axis,y=n=>100-100*n/max;
  const box=node('div',parent,null,'evPlot');
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('viewBox','0 0 100 100');svg.setAttribute('preserveAspectRatio','none');
  svg.setAttribute('aria-hidden','true');
  function shape(tag,attrs){
   const el=document.createElementNS(svg.namespaceURI,tag);
   for(const [k,v] of Object.entries(attrs))el.setAttribute(k,v);
   svg.append(el);
  }
  for(const height of [0,50,100]){
   shape('line',{x1:0,x2:100,y1:height,y2:height,stroke:'#42424e','stroke-dasharray':'3 5'});
   node('small',box,percent(max*(1-height/100)),'evY').style.top=height+'%';
  }
  const path=points.map(p=>x(p.sec)+','+y(p.percent)).join(' ');
  shape('polygon',{points:x(points[0].sec)+',100 '+path+' '+x(points.at(-1).sec)+',100',fill:'#bca5ff20',stroke:'none'});
  shape('polyline',{points:path,fill:'none',stroke:'#c2adff','stroke-width':3});
  if(drop!=null)shape('line',{x1:x(drop),x2:x(drop),y1:0,y2:100,stroke:'#ffcc8f','stroke-width':2,'stroke-dasharray':'4 4'});
  box.append(svg);
  for(const t of [0,.5,1])node('small',box,fmt(axis*t)+' s','evX').style.left=t*100+'%';
  for(const p of points.length<=24?points:[points[0],points.at(-1)]){
   const mark=node('span',box,null,'evPoint');
   mark.style.left=x(p.sec)+'%';mark.style.top=y(p.percent)+'%';
   mark.title=fmt(p.sec)+' s · '+percent(p.percent);
  }
 }
 function stats(box,items){
  const line=node('div',box,null,'evStats');
  for(const [name,value] of items){
   const item=node('div',line);
   node('span',item,name);node('strong',item,value);
  }
 }
 function detail(data,p,highlight){
  const d=dialog(title(p));
  button(d,'Meting toevoegen',()=>{d.close();measurement(data,p)}).className='evPrimary';
  timeline(d,p,data,highlight);
  if(highlight){
   const prev=d.querySelector('.evEarlier summary');
   prev?.focus();prev?.scrollIntoView({block:'start'});
  }
 }
 function feature(box,data,p,archived){
  const yt=selectedPlatform==='youtube',reel=selectedPlatform==='instagram';
  if(!p){
   if(reel){
    node('span',box,'Instagram Reels · Handmatige meting','evEyebrow');
    node('h2',box,'Welke Reel wil je volgen?');
    node('p',box,'Plak de Reel-link en vul de cijfers in die je kunt zien. De openbare teller volstaat. Clipverse bewaart de meting lokaal en maakt geen verbinding met Instagram.');
    button(box,'Reel registreren',()=>measurement(data)).className='evPrimary';
    return;
   }
   const sample=archived.find(r=>r.video&&Number.isFinite(r.studio?.ret?.[3])&&Number.isFinite(r.studio?.ret?.[10]));
   node('span',box,labels[selectedPlatform]+'  /  '+(sample?'Losse meting':'Aan de slag'),'evEyebrow');
   if(sample){
    node('h2',box,sample.title);
    stats(box,[['Weergaven',fmt(sample.views)],['Na 3 s',percent(sample.studio.ret[3])],['Na 10 s',percent(sample.studio.ret[10])]]);
    node('p',box,'Gemeten op '+brief(sample.at)+'. Koppel de juiste export om uitval per scène te bekijken. De publicatieleeftijd is hier onbekend.');
   }else{
    node('h2',box,'Welke publicatie wil je volgen?');
    node('p',box,'Plak de videolink en neem de cijfers uit Studio over. Met de juiste export kun je ook terugkijken waar kijkers afhaken.');
   }
   button(box,'Publicatie koppelen',()=>measurement(data,null,sample)).className='evPrimary';
   return;
  }
  const s=p.snapshots.at(-1);
  const intro=node('div',box,null,'evIntro');
  node('span',intro,period(s)+'  ·  '+brief(s.at)+'  ·  '+version(p),'evEyebrow');
  if(p.restricted&&!p.incident)node('span',intro,'Beperking of bezwaar gemeld','evAlert');
  node('h2',box,p.title);
  const early=s.retention.find(v=>v.sec===3)?.percent;
  const audience=reel&&(s.period==='insight'||s.viewers!=null||s.nonFollowerShare!=null);
  if(reel){
   stats(box,[['Weergaven',fmt(s.views)],audience?['Kijkers',fmt(s.viewers)]:['Gemeten na',age(s)],['Bereikte accounts',fmt(s.reach)],
    audience?['Weergaven van niet-volgers',percent(s.nonFollowerShare)]:['Gem. kijktijd',s.watch==null?'—':fmt(s.watch)+' s']]);
   if(s.promotion==='boosted')node('p',box,promotions.boosted,'evAlert');
  }else if(yt){
   stats(box,[[metrics.views,fmt(s.views)],[metrics.shown,fmt(s.shown)],[metrics.feedViews,fmt(s.feedViews)],['Aandeel uit Shorts-feed',percent(s.feedShare)]]);
  }else stats(box,[['Weergaven',fmt(s.views)],early==null?['Gem. kijktijd',s.watch!=null?fmt(s.watch)+' s':'—']:['Na 3 s',percent(early)],['Uitgekeken',percent(s.completion)],['Nieuwe volgers',fmt(s.followers)]]);
  if(yt){
   const depth=node('div',box,null,'evDepth');
   for(const [name,value] of [['Bleef kijken',percent(s.stayed)],['Volledige weergaven',fmt(s.engaged)],['Gemiddeld percentage bekeken',percent(s.viewed)],['Gemiddelde weergaveduur',s.watch!=null?fmt(s.watch)+' s':'—']]){
    const r=node('div',depth);node('span',r,name);node('b',r,value);
   }
  }
  if(!yt){
   const totals=[['Likes',s.likes],['Reacties',s.comments],['Gedeeld',s.shares],['Opgeslagen',s.saves]];
   if(reel&&s.period!=='item')totals.push(['Nieuwe volgers via Reel',s.followers]);
   if(audience&&s.watch!=null)totals.push(['Gem. kijktijd (s)',s.watch]);
   if(!reel||totals.some(([,n])=>n!=null)){
    const depth=node('div',box,null,'evDepth');
    for(const [name,value] of totals){
     const row=node('div',depth);node('span',row,name);node('b',row,fmt(value));
    }
   }
   if(reel&&s.shares!=null)node('small',box,s.adjusted?.shares==null?'Bij ‘Gedeeld’ kunnen ook acties van jou of bekenden meetellen.':'Gedeeld na correctie · '+fmt(s.adjusted.shares)+' (door jou of bekenden gedeeld · '+fmt(s.excluded.shares)+')');
   if(!reel&&s.excluded?.shares>0)node('small',box,'Gedeeld door anderen · '+fmt(s.organic.shares)+' na aftrek van '+fmt(s.excluded.shares)+' eigen of bekende acties.');
  }
  if(!yt&&!reel){
   if(s.likes!=null&&s.views>0&&s.likes<=s.views){
    const net=s.organic?.likes;
    node('small',box,fmt(100*s.likes/s.views)+' likes per 100 views'+(net==null?' · inclusief eventuele eigen likes':' · na correctie '+fmt(100*net/s.views)+' per 100'));
   }
   if(s.watch==null){
    const prev=p.snapshots.slice(0,-1).findLast(m=>m.watch!=null&&(!m.period||m.period==='lifetime'));
    if(prev)button(box,'Eerdere kijktijd bekijken · '+brief(prev.at),()=>detail(data,p,prev)).className='evText';
   }
  }
  if(!yt&&!reel&&p.recentChange){
   const {elapsed,from,to}=p.recentChange;
   const minutes=Math.floor(elapsed/60000),hours=Math.floor(minutes/60);
   const elapsedText=minutes===0?'minder dan een minuut':[
    hours?hours+' uur':'',minutes%60?minutes%60+' min':''
   ].filter(Boolean).join(' ');
   const message=from===to?'Teller bleef op '+fmt(to):fmt(to-from)+' '+(to-from===1?'weergave':'weergaven')+' erbij';
   node('small',box,message+' tussen de laatste twee metingen ('+elapsedText+').','evChange');
  }
  noticeCard(box,p,s);
  likeMoment(box,p,s,availableReplay(data,p));
  if(s.retention.length>=2){
   if(!likeData(p,s)){
    node('h3',box,'Kijkersbehoud');
    graph(box,s.retention,s.drop,p.seconds);
   }
   const change=s.retention.slice(1).map((point,i)=>({from:s.retention[i],to:point,diff:s.retention[i].percent-point.percent})).sort((a,b)=>b.diff-a.diff)[0];
   if(change.diff>0)node('p',box,'Grootste gemeten daling van '+percent(change.from.percent)+' naar '+percent(change.to.percent)+' tussen '+fmt(change.from.sec)+' en '+fmt(change.to.sec)+' s. De oorzaak is onbekend.');
  }
  const replay=node('div',box,null,'evReplay');
  if(p.receipt)button(replay,'Hele video bekijken',()=>player(dialog(p.title),p));
  const points=measuredMoments(p,s);
  if(availableReplay(data,p)){
   for(const [name,point] of points)replayMoment(replay,p,name,point,true);
  }else if(points.length){
   const summary=points.map(([name,point])=>name+' op '+fmt(point)+' s').join(' · ');
   node('p',box,summary+'. '+(p.withoutExport?'Koppel de export om dit terug te kijken.':'Deze exportversie is niet meer beschikbaar.'));
  }
  if(!replay.children.length)replay.remove();
  if(reel)node('small',box,'Een streepje betekent onbekend. '+(s.period==='insight'?insightNote:'Weergaven en bereikte accounts zijn aparte cijfers.'));
  else if(yt)node('small',box,'Een streepje betekent onbekend. Het aandeel gaat over de herkomst van de weergaven. Hoe vaak YouTube de Short in de feed liet zien, meet Studio apart.');
  else node('small',box,'Totalen uit de meting. Een streepje betekent onbekend.');
  if(yt&&s.feedShare===0&&s.feedViews==null)node('small',box,'Bij een afgerond aandeel van 0% blijft het aantal weergaven uit de feed onbekend.');
 }
 function noticeCard(box,p,s){
  if(p.platform!=='tiktok'||!p.incident)return;
  const r=p.incident;
  const card=node('section',box,null,'evIncident');
  const head=node('div',card,null,'evIncidentHead');
  node('strong',head,r.label);
  node('time',head,'Gezien op '+brief(r.at)).dateTime=r.at;
  node('p',card,r.notice);
  if(r.grouped&&/qr[ -]?code/i.test(r.notice)&&/orig|hergebruik|laagwaard|low.quality/i.test(r.notice)){
   node('small',card,'Dit is een verzamelcategorie. De naam bewijst niet dat er een QR-code of watermerk te zien was.');
  }
  if(s.forYou!=null&&s.forYou>0)node('p',card,percent(s.forYou)+' van de weergaven kwam via Voor jou. Dit aandeel gaat over de hele periode. Het laat niet zien wanneer de beperking inging.');
  if(r.scope==='post')node('small',card,'Deze melding gaat over één video. De cijfers doen niet mee bij het kiezen van nieuwe clips.');
  const last=p.snapshots.findLast(m=>m.quickCheck&&m.quickCheck!=='unknown');
  if(last)node('small',card,'Controle vóór plaatsing · '+quickChecks[last.quickCheck]);
 }
 function reach(root,summary){
  if(!summary?.total)return;
  const section=node('section',root,null,'evReach');
  const header=node('div',section,null,'evBar');
  node('h2',header,'Bereik in de Shorts-feed');
  const age=field(header,'age','Leeftijd',summary.reports.map(r=>[String(r.h),r.h===168?'7 dagen':r.h+' uur']));
  const output=node('div',section);output.setAttribute('aria-live','polite');
  const has=h=>summary.reports.some(r=>r.h===h&&r.reported>0);
  age.value=String(has(24)?24:summary.reports.find(r=>r.reported)?.h||24);
  age.onchange=()=>{
   output.replaceChildren();
   const r=summary.reports.find(r=>r.h===Number(age.value));
   const total=summary.total;
   const noun=n=>n===1?'1 Short':n+' Shorts';
   const context=[r.reported+' van '+noun(total)+' meegenomen'];
   if(r.unusable)context.push(r.unusable+' apart gehouden');
   const missing=total-r.reported-r.unusable;
   if(missing)context.push(missing+' zonder meting rond dit moment');
   node('p',output,context.join(' · '));
   if(r.reported){
    stats(output,[['Minstens één vertoning',noun(r.shown)],['Nul vertoningen gemeld',noun(r.zero)],['Aantal onbekend',noun(r.unknown)]]);
    node('p',output,[
     r.traffic&&'Verkeer uit de feed bij '+noun(r.traffic)+'.',
     r.noTraffic&&'Nul weergaven uit de feed gemeld bij '+noun(r.noTraffic)+'.',
     r.zeroShare&&'Alleen een aandeel van 0% gemeld bij '+noun(r.zeroShare)+'.',
     r.noBreakdown&&'Geen uitsplitsing naar verkeersbron bij '+noun(r.noBreakdown)+'.'
    ].filter(Boolean).join(' '));
    if(r.stayed?.n)node('p',output,'‘Bleef kijken’ · '+(r.stayed.n>1?'mediaan ':'')+percent(r.stayed.value)+' bij '+noun(r.stayed.n)+'.');
    const gaps=[r.zeroViews&&noun(r.zeroViews)+' met nul views',r.missingViews&&noun(r.missingViews)+' zonder totaal',r.unconfirmed&&noun(r.unconfirmed)+' zonder informatie over beperkingen'].filter(Boolean);
    if(gaps.length)node('p',output,gaps.join(' · '));
    let advice='Vergelijk de kijkkeuze bij een vergelijkbaar aantal vertoningen. Bekijk daarna waar kijkers afhaakten.';
    if(r.unknown)advice='Ontbreekt ‘Weergegeven in feed’? Laat het aantal leeg. Hoe vaak YouTube die Short liet zien, blijft onbekend. Kies nog geen betere opening.';
    else if(!r.shown)advice='Controleer de periode en eventuele vertraging in Studio. Bij nul vertoningen kun je de opening nog niet beoordelen.';
    else if(!r.traffic||!r.stayed?.n)advice='Bekijk de verkeersbron Shorts-feed en ‘Bleef kijken’ als Studio die toont. Alleen een vertoning zegt weinig over de opening.';
    node('p',output,advice,'evAdvice');
   }else node('p',output,'Kies een andere leeftijd of voeg per Short de cijfers sinds publicatie toe. Een lege meting telt niet als nul.','evAdvice');
  };
  age.onchange();
  const help=fold(section,'Wat telt mee?');
  node('p',help,'Elke openbare Short telt één keer op de gekozen leeftijd. De dichtstbijzijnde meting sinds publicatie telt, met 10% speling en maximaal 3 uur. Clipverse houdt bekende beperkingen en tegenstrijdige cijfers apart.');
  node('p',help,sourceTip+' Een positief aandeel bevestigt verkeer. Een afgeronde 0% geeft geen exact aantal weergaven.');
  node('p',help,choiceTip+' Elke Short met een gemeld percentage weegt even zwaar in de mediaan. Het aantal Shorts zegt niets over het aantal kijkers.');
 }
 function tiktokReach(root,summary){
  if(!summary?.total)return;
  const section=node('section',root,null,'evReach');
  const header=node('div',section,null,'evBar');
  node('h2',header,'Hoeveel views na plaatsing?');
  const ageSelect=field(header,'age','Na',summary.reports.map(r=>[String(r.h),r.h===168?'7 dagen':r.h===.5?'30 minuten':r.h+' uur']));
  const output=node('div',section);output.setAttribute('aria-live','polite');
  const best=summary.reports.reduce((a,b)=>a.reported>=b.reported?a:b);
  ageSelect.value=String(best.reported?best.h:24);
  ageSelect.onchange=()=>{
   output.replaceChildren();
   const r=summary.reports.find(x=>x.h===Number(ageSelect.value));
   const missing=summary.total-r.reported-r.restricted-r.unusable;
   node('p',output,[r.reported+' van '+summary.total+' meegenomen',r.restricted&&r.restricted+' met een melding of bezwaar',
    r.unusable&&r.unusable+' onbruikbaar',missing&&missing+' zonder meting rond dit moment'].filter(Boolean).join(' · '));
   if(!r.reported){
    node('p',output,'Kies een ander tijdstip of voeg een meting van een openbare TikTok toe.','evAdvice');
    return;
   }
   stats(output,[[r.reported>1?'Mediaan views':'Views',fmt(r.views)],['Video’s met nul views',fmt(r.zero)],['Verkeer via Voor jou',r.feed+' van '+r.reported]]);
   node('p',output,[
    r.sourceUnknown&&'Verkeersbron onbekend bij '+r.sourceUnknown+'.',
    (r.reported-r.feed-r.sourceUnknown)&&'Alleen een aandeel van 0% gemeld bij '+(r.reported-r.feed-r.sourceUnknown)+'.',
    r.unknown&&'Status onbekend bij '+r.unknown+'.'
   ].filter(Boolean).join(' ')||'Het aandeel via Voor jou gaat over de hele periode.');
   if(r.readings?.length){
    if(r.follows){
     const f=r.follows;
     node('h3',output,'Volgers via deze TikToks');
     stats(output,[['Nieuwe volgers',fmt(f.followers)],['Per 1.000 views',fmt(f.per1000)],['Na correctie per 1.000',fmt(f.adjustedPer1000)]]);
     node('p',output,fmt(f.views)+' views · '+f.n+' van '+r.reported+' video’s met minstens één view en een bekend aantal nieuwe volgers.'+
      (f.adjustedPer1000==null?' De correctie ontbreekt zolang eigen acties of die van bekenden onbekend zijn.':' De correctie laat eigen acties en die van bekenden weg.'));
    }else node('p',output,'Nog geen volgerscijfers bij deze views. Vul bij een meting het aantal nieuwe volgers via die video in.');
    const list=fold(output,'Cijfers per TikTok');
    node('p',list,'Naast het totaal zie je likes per 100 views. De correctie trekt bekende eigen likes en die van bekenden af. Een streepje betekent dat een cijfer ontbreekt of niet te berekenen is.');
    for(const s of r.readings){
     const item=node('article',list);
     node('h3',item,s.title||s.video);
     node('small',item,'Gemeten na '+age(s)+' · '+date(s.at));
     stats(item,[['Views',fmt(s.views)],['Likes',fmt(s.likes)],['Per 100 views',fmt(s.likesPer100)],['Na correctie per 100',fmt(s.correctedPer100)]]);
     if(s.followers!=null)node('p',item,'Nieuwe volgers via deze video · '+fmt(s.followers)+' · Per 1.000 views · '+fmt(s.followersPer1000));
     if(s.watch!=null||s.drop!=null)node('p',item,[s.watch!=null?'Gem. kijktijd '+fmt(s.watch)+' s':'',s.drop!=null?'Meeste uitval op '+fmt(s.drop)+' s':''].filter(Boolean).join(' · '));
    }
   }
   node('p',output,r.reported===1?'Dit is één video. Meet deze later opnieuw om te zien of de teller verandert.':
    'Per tijdstip kunnen andere video’s meetellen. Kijk bij een video zelf hoe de teller verandert.','evAdvice');
  };
  ageSelect.onchange();
  const help=fold(section,'Wat telt mee?');
  node('p',help,'We delen alle toegeschreven nieuwe volgers door alle bijbehorende views en vermenigvuldigen met 1.000. Dit is geen netto groei van het account. Vergelijk bij voorkeur rond 72 uur. Kleine aantallen kunnen sterk schommelen.');
  node('p',help,'Per TikTok telt de dichtstbijzijnde meting sinds plaatsing binnen 10% van het gekozen tijdstip, maximaal 3 uur ernaast. We houden video’s met een beperking of bezwaar apart, ook als het bezwaar later is goedgekeurd.');
  node('p',help,'Verkeer via Voor jou telt video’s met een positief aandeel. Een afgeronde 0% laat het exacte aantal open. De cijfers bewijzen geen limiet en geven geen uitsluitsel over de huidige aanbevelingen.');
 }
 function comparison(root,groups,summary,tiktok){
  if(selectedPlatform==='tiktok')tiktokReach(root,tiktok);
  if(selectedPlatform==='youtube')reach(root,summary);
  node('h2',root,'Vergelijk openingsvarianten');
  node('p',root,'Dezelfde maker, onderwerp, format, tijdvak, duurklasse, status en meetleeftijd. De marge is 10%, maximaal 3 uur. Alleen openbare, verwerkte publicaties zonder bekende beperking. Kleine groepen zijn verkennend.');
  if(!groups.length)node('p',root,'Nog geen vergelijkbare publicaties. Vul bij het koppelen de verhaalgegevens en de openingsvariant in.');
  for(const {fields:[,creator,topic,format,slot,band,h,status],variants} of groups){
   const group=fold(root,[creator,topic,format,slot,band+'–<'+(band+5)+' s',h+' uur',labels[status]].join(' · '));
   for(const v of variants){
    node('h3',group,v.variant+' · '+v.n+' publicaties');
    node('p',group,'Medianen · '+Object.entries(v.stats).map(([k,x])=>label(k)+' '+fmt(x.value)+' (n='+x.n+')').join(' · '));
   }
  }
  const help=fold(root,'Wanneer zijn de cijfers bruikbaar?');
  node('p',help,'Meet rond 2, 6, 24, 48, 72 uur en 7 dagen. Alleen totalen sinds publicatie tellen mee voor groei.');
  node('p',help,'Clipverse blijft voorzichtig bij minder dan 100 TikTok-weergaven, 100 Shorts-vertoningen of 30 weergaven uit de Shorts-feed. Dit zijn lokale vuistregels. Een hoger aantal bewijst geen oorzaak.');
 }
 function archive(root,data,rows,summary,edit){
  const heading=node('div',root,null,'evBar');
  node('h2',heading,'Losse metingen');
  const csv=button(heading,'CSV importeren',()=>{});csv.setAttribute('data-rate','');
  csv.onclick=()=>document.getElementById('learnBox')?.addEventListener('close',()=>mount(host),{once:true});
  node('p',root,'Voor clips zonder volledige meetcontext. Deze metingen blijven buiten de vergelijking van publicaties.');
  if(selectedPlatform==='tiktok')window.cvGoals?.archiveSummary(root,summary,node);
  const metrics=data.metrics.filter(m=>m.platform===selectedPlatform);
  const items=[...rows,...metrics.filter(m=>!rows.some(r=>r.video===m.video))];
  const earlier=selectedPlatform==='youtube'?data.legacyFeed||[]:[];
  if(!items.length&&!earlier.length)node('p',root,'Geen losse metingen voor dit platform.');
  if(earlier.length){
   const box=fold(root,'Eerdere feedmetingen zonder publicatietijd ('+earlier.length+')');
   for(const r of earlier){
    const line=node('p',box,r.video+' · '+date(r.at)+' · Weergegeven in feed '+fmt(r.shown)+' · Bleef kijken '+percent(r.stayed));
    if(/^[\w-]{11}$/.test(r.video)){
     const studio=node('a',line,' Open in Studio ↗');
     studio.href='https://studio.youtube.com/video/'+r.video+'/analytics/tab-overview';studio.target='_blank';studio.rel='noopener';
    }
    if(!data.posts.some(p=>p.platform==='youtube'&&p.video===r.video))button(line,'Publicatie koppelen',()=>measurement(data,null,{...r,platform:'youtube'}));
   }
  }
  for(const r of items){
   const metric=metrics.find(m=>m.video===r.video);
   const row=fold(root,[r.title||r.video,brief(r.at),fmt(r.views)+' views'].join(' · '));
   const parts=[r.video,...['likes','shares','saves','comments','shown','stayed'].filter(k=>r[k]!=null).map(k=>(actions[k]||metrics[k])+' '+fmt(r[k])),
    r.likes!=null&&r.views>0?percent(100*r.likes/r.views)+' likes':'',r.ownShares?'Zelf gedeeld '+r.ownShares:'',
    r.followers!=null?'Accountstand '+fmt(r.followers):'',
    ...[3,10].filter(t=>r.studio?.ret?.[t]!=null).map(t=>t+' s → '+percent(r.studio.ret[t]))];
   if(parts.some(Boolean))node('p',row,parts.filter(Boolean).join(' · '));
   if(metric)node('p',row,'Rapport · '+fmt(metric.views)+' views · '+(r.platform==='youtube'?'Gemiddeld bekeken ':'Uitgekeken ')+percent(metric.percent));
   if(r.video&&!data.posts.some(p=>p.platform===r.platform&&p.video===r.video))button(row,'Koppelen',()=>measurement(data,null,metric||r));
   if(r.studio?.ret)button(row,'Doelmeting bijwerken',()=>edit(r));
  }
 }
 function draw(root,data,goals,summary,focus){
  root.replaceChildren();
  const platform=selectedPlatform,reel=platform==='instagram';
  root.className='cvEvidence'+(reel?' evReels':'');
  const posts=data.posts.filter(p=>p.platform===platform).sort((a,b)=>b.snapshots.at(-1).at.localeCompare(a.snapshots.at(-1).at));
  const rows=reel?[]:(goals||data.growth.map(r=>({...r,followers:null,studio:{ret:{3:r.ret3,10:r.ret10}}}))).filter(r=>r.platform===platform);
  const edit=r=>window.cvGoals.form(platform,r,{dialog,node,field,grid},()=>mount(host));
  const current=posts.find(p=>p.id===selectedPost)||posts[0];
  const linkable=data.clips.some(c=>c.stamp);
  if(focus===current?.id&&current)node('p',root,'Meting bewaard.','evAdvice').setAttribute('role','status');
  const columns=node('div',root,null,'evColumns');
  const hero=node('div',columns,null,'evHero'+(!current?' evStart':''));
  feature(hero,data,current,rows);
  if(reel&&!current)return;
  const rail=node('div',columns,null,'evRail');
  if(current){
   const next=node('div',rail,null,'evNext');
   node('h2',next,'Volgende stap');
   node('p',next,current.incident?.advice||(current.inconsistent?'De teller is gedaald. Controleer de metingen voor je ze vergelijkt.':current.snapshots.at(-1).guidance));
   const tools=node('div',next,null,'evBar');
   button(tools,'Meting toevoegen',()=>measurement(data,current)).className='evPrimary';
   button(tools,'Alle cijfers',()=>detail(data,current)).className='evText';
   if(current.withoutExport&&linkable)button(tools,'Export koppelen',()=>attach(data,current)).className='evText';
   hero.querySelector('h2').tabIndex=-1;
  }
  if(!reel){
   const aside=node('div',rail,null,'evGoals');
   node('h2',aside,'Jouw doelen');
   if(!goals)node('p',aside,'Losse doelmetingen konden niet worden geladen.');
   window.cvGoals?.goals(aside,platform,rows,posts,node);
   button(aside,'Doelmeting toevoegen',()=>edit()).className='evText';
  }
  const tabs=reel?null:node('div',root,null,'evTabs');
  tabs?.setAttribute('role','group');tabs?.setAttribute('aria-label','Soort resultaten');
  const content=node('div',root,null,'evContent');
  const sections=['Publicaties','Vergelijken','Beoordelingen','Archief'];
  function show(){
   content.replaceChildren();
   const section=reel?'Publicaties':selectedSection;
   for(const b of tabs?.children||[])b.setAttribute('aria-pressed',String(b.textContent===section));
   if(section==='Vergelijken')return comparison(content,data.cohorts.filter(g=>g.fields[0]===platform),data.shortsReach,data.tiktokReach);
   if(section==='Archief')return archive(content,data,rows,summary,edit);
   if(section==='Beoordelingen'){
    node('h2',content,'Jouw beoordelingen');
    node('p',content,'Beoordeel de hele clip of kies één onderdeel en een moment.');
    if(data.clips.length){
     const picker=field(content,'reviewClip','Clipversie',data.clips.map(c=>[c.clipId,title(c)+' · '+date(c.created)]));
     button(content,'Clip beoordelen',()=>review(picker.value));
    }
    for(const r of data.reviews.slice().reverse())reviewLine(content,r,data);
    if(!data.reviews.length)node('p',content,'Je hebt nog geen beoordelingen bewaard.');
    return;
   }
   if(!current){
    node('h2',content,'Nog geen gekoppelde publicaties');
    node('p',content,rows.length||data.metrics.some(r=>r.platform===platform)?'Bestaande losse cijfers vind je in het archief.':'Na het koppelen zie je hier de meetgeschiedenis van elke clip.');
    return;
   }
   const head=node('div',content,null,'evBar');
   node('h2',head,reel?'Jouw Reels':'Gekoppelde publicaties');
   button(head,reel?'Reel registreren':'Publicatie koppelen',()=>measurement(data));
   if(reel)node('p',content,(posts.length===1?'1 handmatig gemeten Reel':posts.length+' handmatig gemeten Reels')+'. De metingen sturen de clipkeuze niet.');
   for(const p of posts){
    const s=p.snapshots.at(-1);
    const line=node('div',content,null,'evPost');
    const choose=button(line,p.title,()=>{
     selectedPost=p.id;draw(root,data,goals,summary);
     root.scrollIntoView({block:'start'});root.querySelector('.evHero h2').focus({preventScroll:true});
    });
    choose.setAttribute('aria-pressed',String(p===current));
    node('small',choose,reel?period(s)+' · '+brief(s.at)+' · '+reelAge(s):version(p)+' · '+brief(s.at)+' · '+period(s));
    node('span',line,reel?reelViews(s):fmt(s.views)+' views');
    let status=labels[s.eligibility];
    if(reel)status=s.viewers!=null?fmt(s.viewers)+(s.viewers===1?' kijker':' kijkers'):
     s.reach==null?'Bereik onbekend':fmt(s.reach)+(s.reach===1?' account bereikt':' accounts bereikt');
    node('span',line,p.incident?.label||(p.restricted?'Controleer melding':status),p.restricted?'evAlert':'');
    button(line,'Meetgeschiedenis',()=>detail(data,p));
   }
  }
  if(tabs)for(const section of sections)button(tabs,section,()=>{selectedSection=section;show()});
  show();
 }
 async function mount(container,focus){
  host=container;
  const root=document.createElement('div');root.className='cvEvidence';container.replaceChildren(root);
  node('p',root,'Metingen ophalen…').setAttribute('role','status');
  try{
   const loadLegacy=window.cvGoals&&selectedPlatform!=='instagram';
   const [data,goals,legacy]=await Promise.all([api('/api/evidence'),loadLegacy?api('/api/goals').catch(()=>null):null,loadLegacy?api('/api/learning').catch(()=>null):null]);
   if(root.isConnected===false)return;
   const saved=data.posts.find(p=>p.id===focus);
   if(saved){selectedPlatform=saved.platform;selectedPost=focus;selectedSection='Publicaties'}
   const switcher=document.getElementById?.('evPlatforms');
   const refresh=()=>{
    if(switcher){
     for(const b of switcher.children)b.setAttribute('aria-pressed',String(b.value===selectedPlatform));
    }
    draw(root,data,goals,legacy?.engagement,focus);
   };
   if(switcher)for(const b of switcher.children)b.onclick=()=>{
    selectedPlatform=b.value;selectedPost='';focus=null;
    if(window.cvGoals&&!loadLegacy&&selectedPlatform!=='instagram')return mount(container);
    refresh();
   };
   refresh();
  }catch(err){root.replaceChildren();node('p',root,err.message);button(root,'Probeer opnieuw',()=>mount(container))}
 }
 window.cvEvidence={mount,review};
})();
