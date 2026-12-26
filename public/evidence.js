(()=>{
 'use strict';
 const actions={shares:'Gedeeld',saves:'Bewaard',comments:'Reacties',followers:'Nieuwe volgers',likes:'Likes'};
 const metrics={views:'Weergaven totaal',growth:'Groei 6–48 uur',early:'Na 3 s (%)',watch:'Kijktijd (s)',shown:'Getoond in Shorts-feed',feedViews:'Weergaven uit Shorts-feed',engaged:'Betrokken weergaven totaal',feedEngaged:'Betrokken uit Shorts-feed',stayed:'Bleef kijken (%)',viewed:'Gemiddeld bekeken (%)',completion:'Uitgekeken (%)',forYou:'Voor jou (%)'};
 const periods={lifetime:'Sinds publicatie','7d':'7 dagen','28d':'28 dagen',item:'Openbare teller'};
 const period=s=>(periods[s.period]||periods.lifetime)+(s.periodEnd?' t/m '+s.periodEnd:'');
 const recognition={unknown:'Onbekend',short:'Ja',other:'Nee'};
 const labels={unknown:'Onbekend',noNotice:'Geen melding gezien',restricted:'Beperkt',eligible:'Expliciet geschikt',pending:'In behandeling',none:'Geen bezwaar',denied:'Afgewezen',granted:'Toegekend',public:'Openbaar en verwerkt',private:'Niet openbaar',processing:'In verwerking',account:'Account',post:'Publicatie',approve:'Goed',reject:'Afgekeurd',youtube:'YouTube Shorts',tiktok:'TikTok'};
 const quickChecks={unknown:'Onbekend',unavailable:'Niet gelukt',warning:'Waarschuwing ontvangen',noWarning:'Geen waarschuwing gezien'};
 const fmt=n=>n==null?'—':Number(n).toLocaleString('nl-NL',{maximumFractionDigits:2});
 const date=at=>at?new Date(at).toLocaleString('nl-NL'):'—';
 metrics.feedShare='Aandeel uit Shorts-feed (%)';
 const version=p=>p.receipt?'Gecontroleerde kopie':p.withoutExport?'Zonder export':'v'+p.revision;
 const title=p=>[labels[p.platform],p.title,version(p),p.video!==p.title?p.video:null].filter(Boolean).join(' · ');
 const label=k=>metrics[k]||(actions[k]+' per 1.000');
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
  const l=node('label',parent,text);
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
    video.currentTime=start;
   };
  }
  video.src=p.receipt?'/api/calendar/'+encodeURIComponent(p.receipt.id)+'/preview?proof='+p.receipt.proof:
   '/api/evidence/replay/'+encodeURIComponent(p.clipId)+'/'+p.stamp;
 }
 function submit(d,f,route,prepare){
  const note=node('p',f);note.setAttribute('role','status');
  const save=node('button',f,'Lokaal bewaren','evPrimary');save.type='submit';
  f.onsubmit=async e=>{
   e.preventDefault();save.disabled=true;note.textContent='Opslaan…';
   try{
    const input=Object.fromEntries(new FormData(f));
    for(const el of f.elements){
     if(!el.name)continue;
     if(el.type==='number')input[el.name]=el.value===''?null:el.valueAsNumber;
     if(el.type==='datetime-local')input[el.name]=el.value?new Date(el.value).toISOString():null;
     if(el.type==='checkbox')input[el.name]=el.checked;
    }
    const result=await post('/api/evidence/'+route,prepare(input));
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
   if(clip.stamp)player(d,clip);
   const f=node('form',d),g=grid(f);
   field(g,'story','Zou je dit verhaal kiezen?',['unknown','approve','reject']);
   field(g,'edit','Klopt de montage?',['unknown','approve','reject']);
   field(f,'correction','Wat heb je aangepast of wat moet anders?','textarea').maxLength=800;
   const previous=data.reviews.filter(r=>r.clipId===clipId);
   if(previous.length){
    const box=fold(f,'Eerdere beoordelingen ('+previous.length+')');
    for(const r of previous)reviewLine(box,r);
   }
   submit(d,f,'review',input=>({...input,clipId,revision:clip.revision,stamp:clip.stamp}));
  }catch(err){note.textContent=err.message}
 }
 function reviewLine(box,r){
  node('p',box,[title(r),date(r.at),'Verhaal '+labels[r.story],'Montage '+labels[r.edit],r.correction].filter(Boolean).join(' · '));
 }
 function storyFields(f){
  const info=grid(fold(f,'Verhaal en vergelijkingsgroep'));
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
  field(f,'clipId','Gepubliceerde export',[['','Kies de juiste versie'],...exportOptions(data)],true);
  storyFields(f);
  submit(d,f,'attach',input=>{
   const chosen=data.clips.find(c=>c.clipId===input.clipId);
   return {...input,platform:p.platform,video:p.video,postId:p.id,revision:chosen.revision,stamp:chosen.stamp};
  });
 }
 function videoId(raw,platform){
  const value=raw.trim();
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
  let clip,platform;
  if(p)node('p',f,title(p));
  else{
   const g=grid(f);
   platform=field(g,'platform','Platform',['tiktok','youtube']);platform.value=selectedPlatform;
   const id=field(g,'video','Videolink of ID','text',true);
   clip=field(g,'clipId','Gepubliceerde export',[['','Zonder export · alleen cijfers'],...exportOptions(data)]);
   const name=field(g,'postTitle','Naam in Clipverse');
   const creator=field(g,'postCreator','Maker van de bron (optioneel)');
   name.placeholder='Bijvoorbeeld de titel van de post';
   if(existing){
    platform.value=existing.platform;id.value=existing.video;
    name.value=existing.title||'';
    if(data.clips.some(c=>c.stamp&&c.clipId===existing.clipId&&c.revision===existing.revision))clip.value=existing.clipId;
   }
   field(g,'publishedAt','Geplaatst op (lokale tijd)','datetime-local',true);
   const sourceFields=storyFields(f);
   const help=node('p',f,'Je kunt de juiste montage later koppelen. Tot die tijd gebruikt Clipverse deze metingen alleen om bereik te volgen.');
   clip.onchange=()=>{
    name.parentElement.hidden=creator.parentElement.hidden=help.hidden=!!clip.value;
    creator.disabled=!!clip.value;
    sourceFields.hidden=!clip.value;
   };
   clip.onchange();
  }
  const main=grid(f);
  const at=field(main,'at','Gemeten op (lokale tijd)','datetime-local',true);
  at.value=new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,19);
  field(main,'source','Bron van meting','text',true).placeholder='Bijv. Studio';
  field(main,'visibility','Zichtbaarheid',['unknown','public','private','processing']);
  field(main,'eligibility','Aanbevelingen',['unknown','noNotice','eligible','restricted']).onchange=e=>{if(e.target.value==='restricted')notice.open=true};
  field(main,'views',metrics.views,'number').step='1';
  field(main,'watch','Gemiddelde kijktijd (s)','number');
  const hint=node('p',f);
  const specific=grid(f);
  function fields(){
   specific.replaceChildren();
   const yt=(p?.platform||platform.value)==='youtube';
   hint.textContent=yt?'Neem cijfers van één Short over voor dezelfde periode. Laat ontbrekende cijfers leeg. Gebruik bij Getoond alleen “Shown in feed”, geen miniatuurvertoningen. Gebruik de verkeersbron Shorts-feed voor de twee cijfers uit die feed.':'Vul cijfers sinds publicatie in. Laat ontbrekende cijfers leeg.';
   if(yt){
    field(specific,'recognition','Herkend als Short?',Object.entries(recognition));
    const report=field(specific,'period','Meetperiode',Object.entries(periods));
    const end=field(specific,'periodEnd','Laatste dag in Studio','date');
    end.parentElement.hidden=true;
    report.onchange=()=>{
     end.required=['7d','28d'].includes(report.value);
     end.parentElement.hidden=!end.required;
    };
   }
   if(!yt)field(specific,'quickCheck','Controle vóór plaatsing in TikTok',Object.entries(quickChecks));
   for(const key of (yt?['shown','feedViews','feedShare','engaged','feedEngaged','stayed','viewed']:['completion','forYou'])){
    const el=field(specific,key,metrics[key],'number');
    if(['shown','feedViews','engaged','feedEngaged'].includes(key))el.step='1';
   }
  }
  fields();if(platform)platform.onchange=fields;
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
  field(retention,'traffic','Verkeersbron');
  field(retention,'drop','Kijkers haken af op (s)','number');
  field(retention,'points','Retentie per regel in seconden en procenten, gescheiden door een spatie','textarea').placeholder='1 84\n3 62\n12 41';
  const actionsBox=fold(f,'Organische interacties');
  node('p',actionsBox,'Laat onbekende cijfers leeg. Vul 0 in als je hebt gecontroleerd dat er geen eigen acties of acties van vrienden zijn.');
  for(const [k,l] of Object.entries(actions)){
   const row=grid(actionsBox);
   field(row,k,l+' totaal','number').step='1';
   field(row,'omit_'+k,'Waarvan zelf of vrienden','number').step='1';
  }
  field(f,'checked','Organisch bereik en tellers gecontroleerd','checkbox');
  node('p',f,'Alleen lokaal. Deze meting verandert je publicatie niet.');
  submit(d,f,'snapshot',input=>{
   const selected=p||data.clips.find(c=>c.clipId===clip.value);
   const retention=input.points.trim()?input.points.trim().split(/\r?\n/).map(line=>{
    const a=line.trim().replaceAll(',','.').split(/\s+/).map(Number);
    if(a.length!==2||!a.every(Number.isFinite))throw Error('Gebruik per regel één seconde en één percentage.');
    return {sec:a[0],percent:a[1]};
   }):[];
   const excluded=Object.fromEntries(Object.keys(actions).map(k=>[k,input['omit_'+k]]));
   return {...input,platform:p?.platform||input.platform,video:p?.video||videoId(input.video,input.platform),postId:p?.id,withoutExport:!selected,revision:selected?.revision,stamp:selected?.stamp,retention,excluded};
  });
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
 function timeline(parent,p){
  node('p',parent,[p.creator,p.topic,p.format,p.slot,p.variant,p.seconds?fmt(p.seconds)+' s':'','Geplaatst '+date(p.publishedAt),p.firstFrame,p.firstLine].filter(Boolean).join(' · '));
  node('p',parent,'Weergaven rond de meetmomenten · '+p.checkpoints.map(({h,views})=>(h===168?'7 d':h+' u')+' → '+fmt(views)).join(' · '));
  if(p.inconsistent)node('p',parent,'Weergaven zijn gedaald. Controleer de tellers. Deze reeks telt niet mee.','evAlert');
  const yt=p.platform==='youtube';
  for(const s of [...p.snapshots].reverse()){
   const box=fold(parent,date(s.at)+' · '+period(s)+' · '+fmt(s.age)+' uur oud · '+fmt(s.views)+' views'+(s.velocity!=null?' · '+fmt(s.velocity)+' per uur':''));
   box.open=s===p.snapshots.at(-1);
   node('p',box,s.guidance,'evAdvice');
   if(yt)node('p',box,'Herkend als Short · '+recognition[s.recognition||'unknown']+(s.period&&s.period!=='lifetime'?' · Buiten groei en vergelijking sinds publicatie':''));
   node('p',box,[s.source,s.traffic,labels[s.visibility],labels[s.eligibility],labels[s.scope],'Bezwaar '+labels[s.appeal],s.notice,s.reference].filter(Boolean).join(' · '));
   if(!yt&&s.quickCheck&&s.quickCheck!=='unknown')node('p',box,'Controle vóór plaatsing · '+quickChecks[s.quickCheck]);
   if(s.firstObserved||s.effectiveAt||s.decisionAt)node('p',box,'Eerst gezien '+date(s.firstObserved)+' · Geldig vanaf '+date(s.effectiveAt)+' · Besluit '+date(s.decisionAt));
   const results=node('dl',box,null,'evResults');
   for(const k of (yt?['views','shown','feedViews','feedShare','engaged','feedEngaged','stayed','viewed','watch']:['views','forYou','watch','completion'])){
    node('dt',results,metrics[k]);
    node('dd',results,fmt(s[k]));
   }
   for(const [k,l] of Object.entries(actions))if(s[k]!=null)node('p',box,l+' '+s[k]+' · uitgesloten '+fmt(s.excluded[k])+' · organisch '+fmt(s.organic[k])+' · per 1.000 views '+fmt(s.rates[k]));
   retentionGraph(box,s.retention);
   if(s.retention.length)node('p',box,s.retention.map(r=>fmt(r.sec)+' s → '+fmt(r.percent)+'%').join(' · '));
   const markers={setup:'Aanloop',reveal:'Onthulling',reaction:'Reactie',drop:'Uitval'};
   for(const [key,name] of Object.entries(markers)){
    const point=key==='drop'?s.drop:p[key];
    if(point!=null&&(p.stamp||p.receipt))button(box,name+' op '+fmt(point)+' s',()=>player(dialog(name+' · '+fmt(point)+' s'),p,point));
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
 function detail(data,p){
  const d=dialog(title(p));
  button(d,'Meting toevoegen',()=>{d.close();measurement(data,p)}).className='evPrimary';
  timeline(d,p);
 }
 function feature(box,data,p,archived){
  const yt=selectedPlatform==='youtube';
  if(!p){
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
  stats(box,[['Weergaven',fmt(s.views)],...(yt?[['Getoond in feed',fmt(s.shown)],['Uit feed',fmt(s.feedViews)],['Bleef kijken',percent(s.stayed)]]:[early==null?['Gem. kijktijd',s.watch!=null?fmt(s.watch)+' s':'—']:['Na 3 s',percent(early)],['Uitgekeken',percent(s.completion)],['Nieuwe volgers',fmt(s.followers)]])]);
  if(yt){
   const depth=node('div',box,null,'evDepth');
   for(const [name,value] of [...(s.feedShare!=null?[['Aandeel uit feed',percent(s.feedShare)]]:[]),['Betrokken weergaven',fmt(s.engaged)],['Gemiddeld bekeken',percent(s.viewed)],['Kijktijd',s.watch!=null?fmt(s.watch)+' s':'—']]){
    const r=node('div',depth);node('span',r,name);node('b',r,value);
   }
  }
  if(!yt){
   const depth=node('div',box,null,'evDepth');
   const totals=[['Likes',s.likes],['Reacties',s.comments],['Gedeeld',s.shares],['Opgeslagen',s.saves]];
   for(const [name,value] of totals){
    const row=node('div',depth);node('span',row,name);node('b',row,fmt(value));
   }
   if(s.excluded?.shares>0)node('small',box,'Gedeeld door anderen · '+fmt(s.organic.shares)+' na aftrek van '+fmt(s.excluded.shares)+' eigen of bekende acties.');
  }
  noticeCard(box,p,s);
  if(s.retention.length>=2){
   node('h3',box,'Kijkersbehoud');
   graph(box,s.retention,s.drop,p.seconds);
   const change=s.retention.slice(1).map((point,i)=>({from:s.retention[i],to:point,diff:s.retention[i].percent-point.percent})).sort((a,b)=>b.diff-a.diff)[0];
   if(change.diff>0)node('p',box,'Grootste gemeten daling van '+percent(change.from.percent)+' naar '+percent(change.to.percent)+' tussen '+fmt(change.from.sec)+' en '+fmt(change.to.sec)+' s. De oorzaak is onbekend.');
  }
  const replay=node('div',box,null,'evReplay');
  if(p.receipt)button(replay,'Hele video bekijken',()=>player(dialog(p.title),p));
  if(s.drop!=null){
   const available=p.receipt||p.stamp&&data.clips.some(c=>c.clipId===p.clipId&&c.stamp===p.stamp);
   if(available)button(replay,'▷  Uitval op '+fmt(s.drop)+' s terugkijken',()=>player(dialog('Uitval op '+fmt(s.drop)+' s'),p,s.drop));
   else node('p',box,'Uitval gemeld op '+fmt(s.drop)+' s. '+(p.withoutExport?'Koppel de export om dit terug te kijken.':'Deze exportversie is niet meer beschikbaar.'));
  }
  if(!replay.children.length)replay.remove();
  node('small',box,yt?'Een streepje betekent onbekend. Feedweergaven en vertoningen worden apart gemeten.':'Totalen uit de meting. Een streepje betekent onbekend.');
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
    node('p',output,'Verkeer uit de feed bij '+noun(r.traffic)+'. '+(r.noTraffic?'Bij '+noun(r.noTraffic)+' staat de teller op nul. ':'')+(r.noBreakdown?'Voor '+noun(r.noBreakdown)+' ontbreekt de uitsplitsing.':''));
    const gaps=[r.zeroViews&&noun(r.zeroViews)+' met nul views',r.missingViews&&noun(r.missingViews)+' zonder totaal',r.unconfirmed&&noun(r.unconfirmed)+' zonder informatie over beperkingen'].filter(Boolean);
    if(gaps.length)node('p',output,gaps.join(' · '));
    let advice='Vergelijk eerst hoeveel mensen bleven kijken. Bekijk bij terugkerend verlies de opening zonder uitleg. Is meteen duidelijk wat er kan misgaan?';
    if(!r.shown)advice=r.traffic?'De verkeersbron bevestigt dat er kijkers uit de feed kwamen. Hoe vaak de video’s zijn aangeboden, weten we nog niet.':r.unknown?'Vul de vertoningen aan waar Studio die geeft. Nul views bewijst niet dat iedereen wegveegde.':'Controleer of de rapporten al compleet zijn. Zonder vertoningen kun je de opening nog niet beoordelen.';
    else if(!r.traffic)advice='Bekijk de verkeersbron Shorts-feed en de kijkkeuze per video. Alleen een vertoning zegt weinig over de opening.';
    node('p',output,advice,'evAdvice');
   }else node('p',output,'Kies een andere leeftijd of voeg per Short de cijfers sinds publicatie toe. Een lege meting telt niet als nul.','evAdvice');
  };
  age.onchange();
  const help=fold(section,'Wat telt mee?');
  node('p',help,'Elk filmpje telt één keer op de gekozen leeftijd. De dichtstbijzijnde meting sinds publicatie telt, met 10% speling en maximaal 3 uur. Alleen openbare Shorts met consistente cijfers en zonder bekende beperking. Een percentage boven nul bevestigt verkeer, maar geeft geen aantal vertoningen. Een afgeronde 0% blijft onzeker.');
 }
 function comparison(root,groups,summary){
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
  node('p',help,'Meet rond 2, 6, 24, 48, 72 uur en 7 dagen. Alleen totalen sinds publicatie tellen mee voor groei. Bekijk voor Shorts eerst hoe vaak de video is getoond, daarna hoeveel mensen bleven kijken.');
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
    const line=node('p',box,r.video+' · '+date(r.at)+' · '+fmt(r.shown)+' keer getoond · '+percent(r.stayed)+' bleef kijken');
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
   const parts=[r.video,...['likes','shares','saves','comments','shown','stayed'].filter(k=>r[k]!=null).map(k=>(actions[k]||({shown:'Getoond',stayed:'Bleef kijken (%)'})[k])+' '+fmt(r[k])),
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
  const platform=selectedPlatform;
  const posts=data.posts.filter(p=>p.platform===platform).sort((a,b)=>b.snapshots.at(-1).at.localeCompare(a.snapshots.at(-1).at));
  const rows=(goals||data.growth.map(r=>({...r,followers:null,studio:{ret:{3:r.ret3,10:r.ret10}}}))).filter(r=>r.platform===platform);
  const edit=r=>window.cvGoals.form(platform,r,{dialog,node,field,grid},()=>mount(host));
  const current=posts.find(p=>p.id===selectedPost)||posts[0];
  const linkable=data.clips.some(c=>c.stamp);
  if(focus===current?.id&&current)node('p',root,'Meting bewaard.','evAdvice').setAttribute('role','status');
  const columns=node('div',root,null,'evColumns');
  const hero=node('div',columns,null,'evHero'+(!current?' evStart':''));
  feature(hero,data,current,rows);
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
  const aside=node('div',rail,null,'evGoals');
  node('h2',aside,'Jouw doelen');
  if(!goals)node('p',aside,'Losse doelmetingen konden niet worden geladen.');
  window.cvGoals?.goals(aside,platform,rows,posts,node);
  button(aside,'Doelmeting toevoegen',()=>edit()).className='evText';
  const tabs=node('div',root,null,'evTabs');tabs.setAttribute('role','group');tabs.setAttribute('aria-label','Soort resultaten');
  const content=node('div',root,null,'evContent');
  const sections=['Publicaties','Vergelijken','Beoordelingen','Archief'];
  function show(){
   content.replaceChildren();
   for(const b of tabs.children)b.setAttribute('aria-pressed',String(b.textContent===selectedSection));
   if(selectedSection==='Vergelijken')return comparison(content,data.cohorts.filter(g=>g.fields[0]===platform),data.shortsReach);
   if(selectedSection==='Archief')return archive(content,data,rows,summary,edit);
   if(selectedSection==='Beoordelingen'){
    node('h2',content,'Jouw beoordelingen');
    node('p',content,'Je oordeel over het verhaal en de montage geldt voor de clip zelf, op beide platforms.');
    if(data.clips.length){
     const picker=field(content,'reviewClip','Clipversie',data.clips.map(c=>[c.clipId,title(c)+' · '+date(c.created)]));
     button(content,'Clip beoordelen',()=>review(picker.value));
    }
    for(const r of data.reviews.slice().reverse())reviewLine(content,r);
    if(!data.reviews.length)node('p',content,'Je hebt nog geen beoordelingen bewaard.');
    return;
   }
   if(!current){
    node('h2',content,'Nog geen gekoppelde publicaties');
    node('p',content,rows.length||data.metrics.some(r=>r.platform===platform)?'Bestaande losse cijfers vind je in het archief.':'Na het koppelen zie je hier de meetgeschiedenis van elke clip.');
    return;
   }
   const head=node('div',content,null,'evBar');
   node('h2',head,'Gekoppelde publicaties');
   button(head,'Publicatie koppelen',()=>measurement(data));
   for(const p of posts){
    const s=p.snapshots.at(-1);
    const line=node('div',content,null,'evPost');
    const choose=button(line,p.title,()=>{
     selectedPost=p.id;draw(root,data,goals,summary);
     root.scrollIntoView({block:'start'});root.querySelector('.evHero h2').focus({preventScroll:true});
    });
    choose.setAttribute('aria-pressed',String(p===current));
    node('small',choose,version(p)+' · '+brief(s.at)+' · '+period(s));
    node('span',line,fmt(s.views)+' views');
    node('span',line,p.incident?.label||(p.restricted?'Controleer melding':labels[s.eligibility]),p.restricted?'evAlert':'');
    button(line,'Meetgeschiedenis',()=>detail(data,p));
   }
  }
  for(const section of sections)button(tabs,section,()=>{selectedSection=section;show()});
  show();
 }
 async function mount(container,focus){
  host=container;
  const root=document.createElement('div');root.className='cvEvidence';container.replaceChildren(root);
  node('p',root,'Metingen ophalen…').setAttribute('role','status');
  try{
   const [data,goals,legacy]=await Promise.all([api('/api/evidence'),window.cvGoals?api('/api/goals').catch(()=>null):null,window.cvGoals?api('/api/learning').catch(()=>null):null]);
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
    selectedPlatform=b.value;selectedPost='';focus=null;refresh();
   };
   refresh();
  }catch(err){root.replaceChildren();node('p',root,err.message);button(root,'Probeer opnieuw',()=>mount(container))}
 }
 window.cvEvidence={mount,review};
})();
