(() => {
 'use strict';
 const names={tiktok:'TikTok',youtube:'YouTube Shorts'};
 const eligibility={eligible:'Geschikt volgens melding',restricted:'Beperking',unknown:'Status onbekend',noNotice:'Geen melding gezien'};
 const appeals={unknown:'onbekend',none:'geen',pending:'in behandeling',denied:'afgewezen',granted:'toegekend'};
 const states={unknown:'Onbekend',checked:'Nagekeken',concern:'Probleem'};
 const time=n=>Number(n.toFixed(2))+' s';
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
  const {groups,rows,compared,total}=channel;
  const summary=groups.similar.length?groups.similar.length+' met overlap':compared?'geen sterke overlap gevonden':'overlap onbekend';
  const panel=group('Kanaal vergelijken · '+summary);
  panel.append(el('p',total?compared+' van '+total+' gekoppelde openbare posts inhoudelijk vergeleken.':'Publicatiegeschiedenis onbekend. Koppel een gepubliceerde video en leg een openbare meting vast.'));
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
 let active;
 async function open(id){
  if(active){active.focus();return}
  const dialog=active=el('dialog',null,'cv-preflight');
  dialog.setAttribute('aria-labelledby','cv-pf-heading');
  const head=el('header'),title=el('h2','Export controleren');
  title.id='cv-pf-heading';
  const dirty=new Set();
  const close=button('Sluiten',()=>{
   if(!dirty.size||confirm('Niet-opgeslagen controles verwerpen?'))dialog.close();
  });
  const status=el('p','MP4 en mogelijke logo’s controleren…');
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
   active=null;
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
   video.src='/api/clips/'+encodeURIComponent(id)+'/video?v='+data.hash;
   video.setAttribute('aria-label','Gerenderde export');
   video.onerror=()=>{if(dialog.open)status.textContent='Deze MP4 kan niet worden afgespeeld. Maak een nieuwe export.'};
   function seek(n){
    return button(time(n),()=>{video.currentTime=Math.max(0,Math.min(info.duration,n));video.focus()});
   }
   left.append(video,el('strong',data.title||'Naamloze clip'),el('small','Versie '+data.revision+' · '+info.width+' × '+info.height+' · '+time(info.duration)+' · '+(info.audio?'met geluid':'geen audiospoor')));
   const source=group('Bron en montage');
   source.append(el('p',[origin.name,origin.creator,origin.platform,origin.url].filter(Boolean).join(' · ')||'Bron onbekend'));
   if(origin.derived)source.append(el('p','Afgeleide kopie. Verifieer de oorspronkelijke bron en toestemming.'));
   source.append(el('p','Bronseconden · '+data.segments.map(s=>time(s.start)+' – '+time(s.end)).join(', ')),el('p','Beeldtitel in project · '+(data.hook||'geen')));
   const transcript=group('Transcript · '+data.cues.length+' regels');
   if(data.hidden)transcript.append(el('p','Ondertitels zijn verborgen in het project.'));
   for(const cue of data.cues){
    const row=el('p');
    row.append(seek(cue.start),' '+cue.text);
    transcript.append(row);
   }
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
    for(const text of report.alerts)alert.append(el('p',text));
    if(report.draft)alert.append(el('p','Opgeslagen concept · '+report.draft));
    for(const item of data.findings){
     const row=el('p');
     if(item.start!==null)row.append(seek(item.start),' ');
     row.append(label(item.check)+' · '+item.text);
     alert.append(row);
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
      const version=group(date(row.created)+' · versie '+row.revision+(row.key===report.key?' · huidige gegevens':' · oudere gegevens'));
      version.append(el('p',[row.origin.name,row.origin.creator,row.hook,row.draft].filter(Boolean).join(' · ')));
      for(const item of row.findings||[])version.append(el('p',(item.start===null?'':time(item.start)+' · ')+item.text));
      for(const text of row.alerts||[])version.append(el('p',text));
      for(const item of row.items)version.append(el('p',label(item.id)+' · '+states[item.state]+(item.start===null?'':' · '+time(item.start)+' – '+time(item.end))+' '+item.note));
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
     function changed(){
      dirty.add(platform);update();block.firstChild.textContent=q.label+' · '+states[state.value];
     }
     block.firstChild.textContent=q.label+' · '+states[state.value];
     block.oninput=changed;
     block.append(el('p',q.hint),labelled('Beoordeling',state),labelled('Toelichting of herstelvoorstel',note),range);
     if(q.id==='contribution'&&report.contribution){
      const openNote=()=>{block.open=true;note.focus({preventScroll:true});block.scrollIntoView({block:'center'})};
      const showComparison=()=>{compare.open=true;compare.firstChild.focus({preventScroll:true});compare.scrollIntoView({block:'start'})};
      panel.append(sourceCard(report.contribution,openNote,showComparison));
     }
     sections.append(block);
     fields.push({state,read:()=>({id:q.id,state:state.value,note:note.value,start:pair[0].valueAsNumber,end:pair[1].valueAsNumber})});
    }
    const message=el('p');
    message.setAttribute('role','status');
    const save=button('Controle lokaal opslaan',async()=>{
     save.disabled=true;
     sections.inert=true;
     message.textContent='Export opnieuw vergelijken…';
     try{
      const row=await request({platform,key:report.key,previousId:report.current?.id??null,items:fields.map(f=>f.read())});
      report.current=row;
      report.history.unshift(row);
      dirty.delete(platform);
      update();showHistory();
      message.textContent='Opgeslagen voor '+names[platform]+' · '+date(row.created);
     }catch(error){message.textContent=error.message}
     finally{save.disabled=false;sections.inert=false}
    });
    update();showHistory();
    panel.append(alert,channelPanel(report.channel),compare,progress,sections,el('p','Noteer bij een probleem het tijdvak en een oplossing. Vermeld voor rechten en eigen bijdrage steeds je onderbouwing.'),save,message,history);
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
