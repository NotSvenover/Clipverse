(() => {
 'use strict';
 const names={tiktok:'TikTok',youtube:'YouTube Shorts',instagram:'Instagram Reels'};
 const eligibility={eligible:'Geschikt volgens melding',restricted:'Beperking',unknown:'Status onbekend',noNotice:'Geen melding gezien'};
 const appeals={unknown:'onbekend',none:'geen',pending:'in behandeling',denied:'afgewezen',granted:'toegekend'};
 const states={unknown:'Onbekend',checked:'Nagekeken',concern:'Probleem'};
 const time=n=>String(Number(n.toFixed(2))).replace('.',',')+' s';
 const date=s=>s?new Date(s).toLocaleString('nl-NL'):'tijd onbekend';
 function el(tag,text,cls){
  const node=document.createElement(tag);
  if(text!=null)node.textContent=text;
  if(cls)node.className=cls;
  return node;
 }
 function button(text,action){
  const b=el('button',text);
  b.type='button';
  b.onclick=action;
  return b;
 }
 function audioReview(video,info,sound){
  const review=group('Geluid beluisteren');
  review.classList.add('pf-sound');
  const muted=el('small','');
  const volume=()=>{muted.textContent=video.muted||video.volume===0?'Geluid staat uit in de speler.':''};
  video.addEventListener('volumechange',volume);
  muted.setAttribute('role','status');
  const controls=el('div',null,'pf-listen');
  let attempt=0;
  function listen(label,start){
   return button(label,async()=>{
    const active=++attempt;
    muted.textContent='';
    try{
     video.currentTime=Math.max(0,Math.min(start,info.duration));
     video.focus();
     await video.play();
     if(active===attempt)volume();
    }catch(error){
     if(active===attempt&&error.name!=='AbortError')muted.textContent='Druk op afspelen in de videospeler.';
    }
   });
  }
  if(!sound?.silent){
   controls.append(listen('Begin',0));
   if(info.duration>5)controls.append(listen('Laatste 4 s',info.duration-4));
   review.append(controls,muted);
  }
  if(!sound){
   review.append(el('p','Geen betrouwbare meting. Luister of de stemmen helder zijn en het geluid goed eindigt.'));
   return review;
  }
  if(sound.silent){
   review.append(el('p','Dit spoor is stil. Controleer het volume van de lagen in de editor.'));
   return review;
  }
  if(sound.quiet.length){
   const places=el('div',null,'pf-listen');
   const stamp=n=>n.toLocaleString('nl-NL',{maximumFractionDigits:2})+' s';
   for(const {start,end} of sound.quiet){
    const jump=listen(stamp(start)+' – '+stamp(end),start-1);
    places.append(jump);
   }
   review.append(el('p','Rustige stukken. Je hoort ook de aanloop.'),places);
  }
  const metrics=el('dl');
  for(const [label,value,unit] of [['Luidheid',sound.lufs,'LUFS'],['Hoogste piek',sound.peak,'dBTP']]){
   const cell=el('div');
   const number=value===null?'Onbekend':value.toLocaleString('nl-NL',{minimumFractionDigits:1,maximumFractionDigits:1})+' '+unit;
   cell.append(el('dt',label),el('dd',number));
   metrics.append(cell);
  }
  review.append(metrics,el('small','Luister de hele clip terug om stemmen, muziek en timing te beoordelen.'));
  return review;
 }
 function group(title){
  const d=el('details');
  d.append(el('summary',title));
  return d;
 }
 function labelled(name,field){
  const label=el('label',name);
  label.append(field);
  return label;
 }
 function sourceCard(data,goToNote,showComparison){
  const card=el('section',null,'pf-origin');
  card.append(el('strong','Wat voeg jij toe?'),
   el('small',data.label+(data.source?' · bron '+time(data.source.start)+' – '+time(data.source.end):'')),
   el('p',data.explanation),el('p',data.prompt));
  if(data.closest){
   const row=data.closest;
   const note=el('div',null,'pf-prior');
   note.append(el('strong',[row.match,row.title||row.video].filter(Boolean).join(' · ')),
    el('p',row.notice),el('small','Gezien op '+date(row.observed)+' · Bezwaar '+appeals[row.appeal]),
    el('small','Een eerdere melding voorspelt de uitkomst van deze controle niet.'));
   card.append(note);
  }
  const actions=el('div',null,'pf-shortcuts');
  actions.append(button('Eigen bijdrage noteren',goToNote));
  if(data.count)actions.append(button(data.count===1?'Melding bekijken':'Bekijk '+data.count+' meldingen',showComparison));
  card.append(actions);
  return card;
 }
 function channelPanel(channel){
  const {groups,rows,compared,total,archive}=channel;
  const summary=groups.similar.length?groups.similar.length+' met overlap':archive?.possible.length?'controleer oude montage':compared?'geen sterke overlap gevonden':'overlap onbekend';
  const panel=group('Kanaal vergelijken · '+summary);
  if(archive){
   const count=archive.possible.length;
   panel.append(el('strong','Oudere posts zonder exacte export'),
    el('p',archive.inspected+' van '+archive.total+' openbare posts vergeleken via een mogelijk bijpassend project. '+(count?'Controleer de volgende posts.':'Overlap met de geplaatste bestanden blijft onbekend.')));
   for(const hit of archive.possible){
    const reason=[hit.seconds>0?time(hit.seconds)+' gedeeld bronbeeld':'',hit.spoken>0?Math.round(hit.spoken*100)+'% gedeelde woordgroepen':''].filter(Boolean).join(' · ');
    panel.append(el('p',date(hit.publishedAt)+' · '+hit.video),el('small',reason));
   }
   if(archive.inspected)panel.append(el('p','Video-ID en publicatieminuut komen overeen. De montage kan later veranderd zijn. Deze aanwijzingen tellen niet mee voor ranglijsten of training.'));
  }
  if(total||!archive)panel.append(el('p',total?compared+' van '+total+' gekoppelde openbare posts inhoudelijk vergeleken.':'Publicatiegeschiedenis onbekend. Koppel een gepubliceerde video en leg een openbare meting vast.'));
  if(!total)return panel;
  panel.append(el('p','Vergelijk het verhaal, de titelbelofte en wat de kijker erbij krijgt. Een vaste stijl of maker telt niet mee. Overlap voorspelt geen beperking of bereik.'),
   el('strong','Deze montage · '+(channel.title||'titel onbekend')),el('p',channel.addition||'Beschrijf het verschil bij Eigen bijdrage.'));
  const labels={similar:'Zelfde verhaal? Controleer de verschillen',recent:'Recent gepubliceerd',views:'Meeste weergaven',watch:'Hoogste gemiddelde kijktijd'};
  for(const key of ['similar','recent','views','watch']){
   if(key==='similar'&&!groups.similar.length)continue;
   const section=group(labels[key]+' · '+(groups[key].length||'onbekend'));
   section.open=key==='similar';
   if(!groups[key].length)section.append(el('p','Geen vergelijkbare meting beschikbaar.'));
   for(const id of groups[key]){
    const row=rows.find(r=>r.video===id),ev=row.evidence;
    section.append(el('strong',row.title||'Titel onbekend'),el('p',date(row.publishedAt)+' · '+id));
    if(key==='watch')section.append(el('p',time(row.watch)+' gemiddeld · '+date(row.watchAt)));
    if(key==='views')section.append(el('p',row.views+' weergaven · '+date(row.viewsAt)));
    if(!ev){section.append(el('p','Bron en dialoog onbekend voor deze versie.'));continue}
    if(ev.excerpt)section.append(el('strong',Math.round(ev.excerpt*100)+'% van de kortere montage zit ook in de langere. Controleer of het hetzelfde moment is.'));
    if(ev.intervals.length)section.append(el('p','Gedeeld bronbeeld · '+ev.intervals.map(i=>time(i.start)+' – '+time(i.end)).join(', ')));
    else section.append(el('p',ev.seconds===null?'Geen vergelijkbare brontijdlijn.':'Geen gedeelde bronseconden.'));
    if(ev.spoken!==null)section.append(el('p',Math.round(ev.spoken*100)+'% gedeelde woordgroepen'+(ev.example?' · “'+ev.example+'”':'')));
    else section.append(el('p','Dialoogoverlap onbekend.'));
    if(ev.sameTitle)section.append(el('p','Gelijke titel. Vergelijk wat beide versies beloven.'));
    section.append(el('p','Bijdrage · '+(row.addition||'onbekend')));
    if(ev.additionDiffers!==null)section.append(el('p',ev.additionDiffers?'De omschrijving verschilt. Wat verandert er voor de kijker?':'Dezelfde bijdrage beschreven. Wat is er toegevoegd?'));
   }
   panel.append(section);
  }
  panel.append(el('small','Maximaal drie voorbeelden per ranglijst uit openbare metingen sinds publicatie. Totale kijktijd onbekend. Voor overlap vergelijken we bronseconden en groepen van drie woorden uit het transcript.'));
  return panel;
 }
 const choices={unknown:'Nog onbekend',yes:'Ja',no:'Nee'};
 function youtubeSummary(options,item){
  if(item.youtubeClaim)return options.claims[item.youtubeClaim];
  if(item.youtubeRights)return Object.entries(options.materials).map(([key,label])=>
   label+' · '+options.rights[item.youtubeRights[key]]).join(' / ');
  return '';
 }
 function youtubeFields(block,options,id,previous){
  const rights=id==='rights',grid=el('div',null,'pf-youtube');
  const controls={};
  function choice(key,label,list,saved){
   const input=controls[key]=el('select');
   for(const [code,name] of Object.entries(list)){
    if(key!=='footage'||code!=='absent')input.append(new Option(name,code));
   }
   input.value=saved||'unknown';
   grid.append(labelled(label,input));
  }
  if(rights){
   for(const [key,label] of Object.entries(options.materials))choice(key,label,options.rights,previous?.youtubeRights?.[key]);
   block.append(el('p','Kies ‘Eigen werk’ voor materiaal dat je zelf hebt gemaakt. Noteer de bron en waar de toestemming voor YouTube staat. De muziek en de andere platforms blijven ongewijzigd.'),grid);
  }else{
   choice('claim','Wat meldt YouTube Studio bij deze upload?',options.claims,previous?.youtubeClaim);
   const hint=el('p',null,'pf-guidance');
   hint.setAttribute('role','status');
   const help={
    unknown:'Laat dit open als je het Impactoverzicht bij deze upload nog niet hebt gezien.',
    checking:'De uitslag staat nog open. Controleer later opnieuw in YouTube Studio.',
    none:'Geen claim gezien bij deze controle. Beoordeel je gebruiksrechten apart.',
    unresolved:'Er staat een claim. Neem het gevolg voor de zichtbaarheid pas over als YouTube dat vermeldt.',
    noVisibilityImpact:'Kies dit alleen als YouTube expliciet geen gevolgen voor de zichtbaarheid meldt. Dit bevestigt geen toestemming of aanbeveling.',
    regional:'Noteer waar de video volgens YouTube is geblokkeerd.',
    blocked:'YouTube meldt een wereldwijde blokkade voor deze upload. Deze notitie heeft geen gevolgen voor andere platforms.'
   };
   controls.claim.oninput=()=>{hint.textContent=help[controls.claim.value]};
   controls.claim.oninput();
   const link=el('a','Meldingen in YouTube Studio ↗');
   link.href='https://support.google.com/youtube/answer/17011221?hl=nl';
   link.target='_blank';
   link.rel='noopener noreferrer';
   block.append(grid,hint,link);
  }
  return {
   legacy:!!previous&&previous[rights?'youtubeRights':'youtubeClaim']===undefined,
   read:()=>rights?{youtubeRights:Object.fromEntries(Object.entries(controls).map(([k,input])=>[k,input.value]))}:{youtubeClaim:controls.claim.value},
   missing:()=>Object.values(controls).find(input=>input.value==='unknown')
  };
 }
 function originalityField(block,options,previous){
  const input=el('select',null,'pf-originality');
  for(const [key,option] of Object.entries(options))input.append(new Option(option.label,key));
  input.value=previous||'unknown';
  const prompt=el('p',null,'pf-guidance');
  prompt.id='pf-shorts-prompt';
  prompt.setAttribute('role','status');
  input.setAttribute('aria-describedby',prompt.id);
  const help=group('Hoe kijkt YouTube naar hergebruik?');
  input.oninput=()=>{
   prompt.textContent=options[input.value].prompt;
   help.open=input.value==='surface';
  };
  input.oninput();
  const link=el('a','Uitleg van YouTube over originele Shorts ↗');
  link.href='https://support.google.com/youtube/blog/470890423/prioritizing-original-content-on-shorts?hl=en';
  link.target='_blank';
  link.rel='noopener noreferrer';
  help.append(el('p','YouTube kan kanalen die vooral materiaal van anderen met kleine aanpassingen plaatsen minder vaak aanbevelen in de Shorts-feed. Een eigen vergelijking, uitleg of verhaal kan de kijker een nieuw perspectief geven.'),link);
  block.append(labelled('Wat voeg jij toe aan deze Short?',input),prompt,
   el('small','Leg de rechten vast bij Bron en toestemming. Lees bij een Content ID-claim apart welke gevolgen YouTube vermeldt.'),help);
  return input;
 }
 function disclosureSummary(data){
  return 'AI-muziek · '+choices[data.music]+' / Ander realistisch AI-materiaal · '+choices[data.media]+' / Label · '+choices[data.label];
 }
 function disclosureFields(block,platform,planned,previous){
  const grid=el('div',null,'pf-declaration');
  const help=el('p',null,'pf-guidance');
  help.setAttribute('role','status');
  const controls={};
  const read=()=>Object.fromEntries(Object.entries(controls).map(([k,input])=>[k,input.value]));
  function explain(){
   const {music,media,label}=read();
   const notes=[];
   if(music==='yes')notes.push('Controleer de rechten van de muziek voor '+names[platform]+'.');
   if(label==='no'&&(media==='yes'||music==='yes'&&platform!=='tiktok'))notes.push('Je kiest geen label. Controleer of dit klopt met de uitleg van '+names[platform]+'.');
   if(planned)notes.push('YouTube-concept bij deze export · AI-gebruik '+choices[planned]+(label!=='unknown'&&label!==planned?'. Dit wijkt af van je keuze hier.':''));
   notes.push('Dit is een notitie. Je verandert hiermee geen upload of planning.');
   help.textContent=notes.join(' ');
  }
  for(const [key,prompt] of [['music','Zit er met AI gemaakte muziek in?'],['media','Is ander realistisch beeld of geluid met AI gemaakt of veranderd?'],['label','Wil je voor dit platform het AI-label aanzetten?']]){
   const input=controls[key]=el('select');
   for(const [v,name] of Object.entries(choices))input.append(new Option(name,v));
   input.value=previous?.[key]||'unknown';
   input.oninput=explain;
   grid.append(labelled(prompt,input));
  }
  const link=el('a','Uitleg van '+names[platform]+' ↗');
  link.href={youtube:'https://support.google.com/youtube/answer/14328491',tiktok:'https://www.tiktok.com/support/faq_detail?id=7636670084747893268',instagram:'https://help.instagram.com/761121959519495/'}[platform];
  link.target='_blank';
  link.rel='noopener noreferrer';
  explain();
  block.append(grid,help,link);
  return read;
 }
 let active;
 async function open(id){
  if(active?.open){active.focus();return}
  const dialog=active=el('dialog',null,'cv-preflight');
  dialog.setAttribute('aria-labelledby','cv-pf-heading');
  const head=el('header'),title=el('h2','Export controleren');
  title.id='cv-pf-heading';
  const dirty=new Set();
  const close=button('Sluiten',()=>{
   if(!dirty.size||confirm('Niet-opgeslagen controles verwerpen?'))dialog.close();
  });
  const status=el('p','Beeld en geluid van je MP4 controleren…');
  status.setAttribute('role','status');
  const controller=new AbortController();
  const video=el('video');
  dialog.oncancel=e=>{e.preventDefault();close.click()};
  dialog.onclose=()=>{
   controller.abort();
   video.pause();
   video.removeAttribute('src');
   video.load();
   dialog.remove();
   if(active===dialog)active=null;
  };
  head.append(title,close);
  dialog.append(head,status);
  document.body.append(dialog);
  dialog.showModal();
  const url='/api/preflight/'+encodeURIComponent(id);
  async function request(body){
   const response=await fetch(url,{signal:controller.signal,cache:'no-store',...(body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});
   const data=await response.json();
   if(!response.ok)throw Error(data.error||'Controle mislukt.');
   return data;
  }
  try{
   const data=await request();
   const {origin,info,reports}=data;
   const body=el('div',null,'pf-grid'),left=el('div',null,'pf-watch'),right=el('div',null,'pf-review');
   video.controls=true;
   video.playsInline=true;
   video.preload='metadata';
   video.src='/api/clips/'+encodeURIComponent(id)+'/video?'+new URLSearchParams({v:data.revision,artifact:data.artifact,review:data.review});
   video.setAttribute('aria-label','Gerenderde export');
   video.onerror=()=>{if(dialog.open)status.textContent='De MP4 is gewijzigd of kan niet worden afgespeeld. Open de controle opnieuw.'};
   function seek(n){
    return button(time(n),()=>{video.currentTime=Math.max(0,Math.min(info.duration,n));video.focus()});
   }
   left.append(video,el('strong',data.title||'Naamloze clip'),el('small','Versie '+data.revision+' · '+info.width+' × '+info.height+' · '+time(info.duration)+' · '+(info.audio?'met geluid':'geen audiospoor')));
   if(data.publicationIssue)left.append(el('strong',data.publicationIssue,'cv-quality-notice'));
   const source=group('Bron en montage');
   source.append(el('p',[origin.name,origin.creator,origin.platform,origin.url].filter(Boolean).join(' · ')||'Bron onbekend'));
   if(origin.derived)source.append(el('p','Afgeleide kopie. Verifieer de oorspronkelijke bron en toestemming.'));
   if(data.twitchCuts){
    const {vod,ranges}=data.twitchCuts;
    const clock=n=>[Math.floor(n/3600),Math.floor(n/60)%60,Math.floor(n)%60].map(v=>String(v).padStart(2,'0')).join(':');
    const times=group('Twitch-opname '+vod+' · tijdcodes');
    for(const {start,end} of ranges){
     const row=el('p',clock(start)+' – '+clock(end)+' ');
     const copy=button('Kopieer link',async()=>{
      const [h,m,s]=clock(start).split(':');
      const url='https://www.twitch.tv/videos/'+vod+'?t='+h+'h'+m+'m'+s+'s';
      try{await navigator.clipboard.writeText(url);copy.textContent='Gekopieerd'}
      catch{copy.replaceWith(el('small',url))}
     });
     row.append(copy);
     times.append(row);
    }
    source.append(times);
   }
   source.append(el('p','Bronseconden · '+data.segments.map(s=>time(s.start)+' – '+time(s.end)).join(', ')),el('p','Beeldtitel in project · '+(data.hook||'geen')));
   const transcript=group('Transcript · '+data.cues.length+' regels');
   if(data.hidden)transcript.append(el('p','Ondertitels zijn verborgen in het project.'));
   for(const cue of data.cues){
    const row=el('p');
    row.append(seek(cue.start),' '+cue.text);
    transcript.append(row);
   }
   if(info.audio)right.append(audioReview(video,info,data.sound));
   right.append(source,transcript);
   const platforms=el('div',null,'pf-choices'),content=el('div');
   const panels={};
   function select(platform){
    for(const [key,panel] of Object.entries(panels)){
     panel.panel.hidden=key!==platform;
     panel.tab.setAttribute('aria-pressed',String(key===platform));
    }
   }
   for(const [platform,report] of Object.entries(reports)){
    const tab=button(names[platform],()=>select(platform));
    const panel=el('div');
    panels[platform]={tab,panel};
    platforms.append(tab);
    content.append(panel);
    const label=id=>report.checks.find(q=>q.id===id)?.label||id;
    const alert=el('div',null,'pf-alerts');
    const hold=el('p',null,'pf-guidance');
    const describeHold=message=>{hold.textContent=message?'TikTok wacht · '+message:'Lokale controle afgerond. TikTok beslist zelf over aanbevelingen.'};
    if(report.tiktokReview){
     describeHold(report.tiktokReview.message);
     hold.setAttribute('role','status');
     panel.append(hold);
    }
    for(const text of report.alerts)alert.append(el('p',text));
    if(report.draft)alert.append(el('p','Opgeslagen concept · '+report.draft));
    const markers=new Set(data.cutMarkers||[]),covered=new Set(data.coveredMarkers||[]);
    const cuts=el('div',null,'pf-cuts');
    for(const [index,item] of data.findings.entries()){
     if(covered.has(index))continue;
     if(markers.has(index)&&Number.isFinite(item.start)){
      const jump=seek(item.start);
      jump.setAttribute('aria-label','Naar knip op '+time(item.start));
      cuts.append(jump);
      continue;
     }
     const row=el('p');
     if(item.start!==null){
      const jump=seek(item.start);
      if(item.end>item.start){
       jump.textContent=time(item.start)+' – '+time(item.end);
       jump.setAttribute('aria-label','Bekijk vanaf '+time(item.start)+', controleer tot '+time(item.end));
      }
      row.append(jump,' ');
     }
     row.append(label(item.check)+' · '+item.text);
     alert.append(row);
    }
    if(cuts.childElementCount){
     const groupCuts=group('Knippen bekijken ('+cuts.childElementCount+')');
     groupCuts.append(el('small','Kies een tijd om de overgang in de video te bekijken.'),cuts);
     alert.append(groupCuts);
    }
    const compare=group('Eerdere posts ('+report.related.length+') en verzendpogingen ('+report.attempts.length+')');
    compare.append(el('p','Een eerdere melding bewijst niets over deze export. Geen gegevens betekent dat de status onbekend is.'));
    for(const p of report.related){
     compare.append(el('strong',[p.match,p.title||p.creator,p.video].filter(Boolean).join(' · ')),
      el('p',date(p.at)+' · '+eligibility[p.eligibility]));
     const r=p.restriction;
     if(r){
      compare.append(el('p',date(r.observed)+' · '+(r.scope==='account'?'Account':'Post')+' · '+r.notice+' · Bezwaar '+appeals[r.appeal]));
      if(r.reference)compare.append(el('p','Bewijs · '+r.reference));
      if(r.checks.length)compare.append(el('p','Controleer '+r.checks.map(label).join(' en ')+'.'));
     }
    }
    for(const a of report.attempts)compare.append(el('p',date(a.created)+' · '+(a.exact?'Deze MP4':'Andere versie')+' · '+a.status));
    const restrictions=report.related.filter(p=>p.restriction).length;
    if(restrictions&&!report.contribution?.count)alert.append(el('p','Eerdere meldingen bij '+restrictions+' posts. Bekijk de vergelijking.'));
    const progress=el('p'),sections=el('div'),fields=[];
    const history=group('Eerdere controles');
    function showHistory(){
     history.querySelectorAll('details').forEach(node=>node.remove());
     history.firstChild.textContent='Opgeslagen controles ('+report.history.length+')';
     for(const row of report.history){
      const version=group(date(row.created)+' · versie '+row.revision+(row.key===report.key||row.id===report.current?.id?' · huidige gegevens':' · oudere gegevens'));
      version.append(el('p',[row.origin.name,row.origin.creator,row.hook,row.draft].filter(Boolean).join(' · ')));
      for(const item of row.findings||[])version.append(el('p',(item.start===null?'':time(item.start)+' · ')+item.text));
      for(const text of row.alerts||[])version.append(el('p',text));
      for(const item of row.items){
      version.append(el('p',label(item.id)+' · '+states[item.state]+(item.start===null?'':' · '+time(item.start)+' – '+time(item.end))+' '+item.note));
      if(item.disclosure)version.append(el('small',disclosureSummary(item.disclosure)));
      if(report.youtubeReview&&(item.youtubeRights||item.youtubeClaim))version.append(el('small',youtubeSummary(report.youtubeReview,item)));
      if(report.originality&&item.id==='contribution')version.append(el('small','Eigen bijdrage · '+(report.originality[item.originality]?.label||'Eerdere notitie zonder keuze')));
     }
      history.append(version);
     }
    }
    function update(){
     const checked=fields.filter(f=>f.state.value==='checked').length;
     const concerns=fields.filter(f=>f.state.value==='concern').length;
     progress.textContent=checked+' nagekeken · '+concerns+' problemen · '+(fields.length-checked-concerns)+' onbekend'+(dirty.has(platform)?' · niet opgeslagen':'');
    }
    for(const q of report.checks){
     const value=report.current?.items.find(i=>i.id===q.id);
     const block=group(q.label);
     const state=el('select'),note=el('textarea');
     for(const [key,name] of Object.entries(states))state.append(new Option(name,key));
     state.value=value?.state||'unknown';
     note.value=value?.note||'';
     note.maxLength=1200;
     note.rows=2;
     const range=el('div',null,'pf-range');
     const pair=['start','end'].map((key,i)=>{
      const field=el('input');
      field.type='number';field.step='any';field.min='0';field.max=String(info.duration);field.value=value?.[key]??'';
      const here=button('Nu',()=>{field.value=Math.min(info.duration,Number(video.currentTime.toFixed(2)));changed()});
      here.setAttribute('aria-label',i?'Eind op afspeelpositie':'Begin op afspeelpositie');
      range.append(labelled(i?'Tot (s)':'Van (s)',field),here);
      return field;
     });
     const originality=q.id==='contribution'&&report.originality?originalityField(block,report.originality,value?.originality):null;
     let basis,platformCheck;
     if(q.id==='feed'&&report.tiktokReview){
      platformCheck=el('select',null,'pf-platform-check');
      for(const [key,name] of Object.entries(report.tiktokReview.platformChecks))platformCheck.append(new Option(name,key));
      platformCheck.value=value?.platformCheck||'unknown';
      block.append(labelled('Content Check Lite in TikTok Studio',platformCheck),el('p','Alleen voor deze versie. Een waarschuwing pauzeert de verzending. Clipverse leest deze uitslag niet automatisch.'));
     }
     if(q.id==='contribution'&&report.tiktokReview){
      const {choices,suggestion}=report.tiktokReview;
      basis=el('select',null,'pf-basis');
      for(const [key,name] of Object.entries(choices))basis.append(new Option(name,key));
      basis.value=value?.basis||'unknown';
      block.append(labelled('Wat voegt deze versie toe?',basis));
      block.append(el('p','Een zelf geknipte stream van een ander blijft beeld van die maker. Markeer waar je uitleg of vergelijking iets nieuws laat zien. Alleen knippen, effecten of ondertitels zijn geen uitleg.'));
      if(suggestion){
       block.append(el('p',suggestion.note),seek(suggestion.start),
        button('Neem voorbeeld en tijdvak over',()=>{
         if(note.value.trim()&&note.value!==suggestion.note){
          message.textContent='Je eigen toelichting blijft bewaard. Maak die eerst leeg om het voorbeeld over te nemen.';return;
         }
         basis.value='comparison';note.value=suggestion.note;
         pair[0].value=String(Math.min(info.duration,suggestion.start));
         pair[1].value=String(Math.min(info.duration,suggestion.end));
         state.value='unknown';changed();
        }));
      }
     }
     const yt=platform==='youtube'&&report.youtubeReview&&['rights','shorts'].includes(q.id);
     if(!originality&&!(yt&&q.id==='rights'))block.append(el('p',q.hint));
     const youtube=yt?youtubeFields(block,report.youtubeReview,q.id,value):null;
     let legacy=!!originality&&value?.state==='checked'&&value.originality===undefined||!!youtube?.legacy;
     function summary(){
      let kind=legacy?'Eerdere notitie zonder keuze':originality&&originality.value!=='unknown'?report.originality[originality.value].label:'';
      if(basis&&basis.value!=='unknown')kind=report.tiktokReview.choices[basis.value];
      if(platformCheck&&platformCheck.value!=='unknown')kind=report.tiktokReview.platformChecks[platformCheck.value];
      if(youtube&&!legacy){
       const item=youtube.read();
       if(item.youtubeClaim&&item.youtubeClaim!=='unknown')kind=youtubeSummary(report.youtubeReview,item);
       if(item.youtubeRights){
        const values=Object.values(item.youtubeRights);
        if(values.includes('missing'))kind='Toestemming ontbreekt';
        else if(values.includes('unknown')&&values.some(v=>v!=='unknown'))kind='Deels onbekend';
       }
      }
      block.firstChild.textContent=[q.label,kind,states[state.value]].filter(Boolean).join(' · ');
     }
     function changed(){
      legacy=false;
      dirty.add(platform);update();summary();
     }
     summary();
     block.oninput=changed;
     const disclosure=q.id==='disclosure'?disclosureFields(block,platform,report.plannedLabel,value?.disclosure):null;
     block.append(labelled('Beoordeling',state),labelled('Toelichting of herstelvoorstel',note),range);
     if(q.id==='contribution'&&report.contribution){
      const openNote=()=>{block.open=true;note.focus({preventScroll:true});block.scrollIntoView({block:'center'})};
      const showComparison=()=>{compare.open=true;compare.firstChild.focus({preventScroll:true});compare.scrollIntoView({block:'start'})};
      panel.append(sourceCard(report.contribution,openNote,showComparison));
     }
     sections.append(block);
     fields.push({state,block,note,disclosure,originality,youtube,read:()=>({id:q.id,state:state.value,note:note.value,
      start:pair[0].valueAsNumber,end:pair[1].valueAsNumber,...(disclosure?{disclosure:disclosure()}:{}),
      ...(basis?{basis:basis.value}:{}),
      ...(platformCheck?{platformCheck:platformCheck.value}:{}),
      ...(youtube&&!legacy?youtube.read():{}),
      ...(originality&&!legacy?{originality:originality.value}:{})})});
    }
    const message=el('p');
    message.setAttribute('role','status');
    const save=button('Controle lokaal opslaan',async()=>{
     for(const field of fields){
      if(!field.youtube||field.state.value!=='checked')continue;
      const {youtubeRights,youtubeClaim}=field.read();
      if(!youtubeRights&&!youtubeClaim)continue;
      const missing=field.youtube.missing();
      if(missing||youtubeRights&&!field.note.value.trim()){
       field.block.open=true;
       message.textContent=missing?'Maak de keuze voor YouTube of laat de beoordeling op Onbekend staan.':
        'Vermeld bij Bron en toestemming waar de rechten voor YouTube zijn vastgelegd.';
       (missing||field.note).focus();
       return;
      }
     }
     const contribution=fields.find(f=>f.originality&&f.state.value==='checked');
     if(contribution){
      const missing=contribution.read().originality==='unknown';
      if(missing||!contribution.note.value.trim()){
       contribution.block.open=true;
       message.textContent=missing?'Kies wat je aan de Short toevoegt of laat de beoordeling op Onbekend staan.':
        'Beschrijf bij Eigen bijdrage kort wat de kijker in deze Short ziet.';
       (missing?contribution.originality:contribution.note).focus();
       return;
      }
     }
     const incomplete=fields.find(f=>f.disclosure&&f.state.value==='checked'&&Object.values(f.disclosure()).includes('unknown'));
     if(incomplete){
      const {block}=incomplete;
      block.open=true;
      message.textContent='Vul de ontbrekende keuze in of laat de controle op Onbekend staan.';
      [...block.querySelectorAll('.pf-declaration select')].find(input=>input.value==='unknown')?.focus();
      return;
     }
     save.disabled=true;
     sections.inert=true;
     message.textContent='Export opnieuw vergelijken…';
     try{
      const row=await request({platform,key:report.key,previousId:report.current?.id??null,items:fields.map(f=>f.read())});
      report.current=row;
      if(report.tiktokReview)describeHold(row.tiktokHold);
      report.history.unshift(row);
      dirty.delete(platform);
      update();showHistory();
      message.textContent='Opgeslagen voor '+names[platform]+' · '+date(row.created);
     }catch(error){message.textContent=error.message}
     finally{save.disabled=false;sections.inert=false}
    });
    update();showHistory();
    panel.append(alert);
    if(platform!=='instagram')panel.append(channelPanel(report.channel),compare);
    panel.append(progress,sections,el('p','Noteer bij een probleem het tijdvak en een oplossing. Vermeld voor rechten en eigen bijdrage steeds je onderbouwing.'),save,message,history);
   }
   select('tiktok');
   status.textContent='Alleen lokaal. Een steekproef kan logo’s missen. Geen garantie op toelating of bereik.';
   right.append(platforms,content);
   body.append(left,right);
   dialog.append(body);
  }catch(error){status.textContent=error.message}
 }
 window.cvPreflight={open};
})();
