'use strict';
(function(){
 const reasons={
  candidate:'Voorstel gevonden',dialogue_evidence:'Te weinig bewijs in het gesprek',dialogue_overlap:'Een ander stuk bevat dit gesprek al',
  strict_dialogue:'De woorden vormen nog geen compleet verhaal',outside_window:'Het moment valt buiten dit blok',
  outside_anchor:'Te ver van het gevraagde moment',below_threshold:'Te weinig signalen voor een voorstel',
  interruption:'Onderbreking in de bron',already_used:'Dit moment is eerder gebruikt',broken_scene:'De scène wordt onderbroken',
  screen_unverified:'Schermbeeld nodig voor het verhaal. Geen veilige uitsnede gevonden.',
  checkpoint_limit:'De beste voorstellen van dit blok zijn bewaard',window_rank:'Een ander voorstel in dit blok won',
  duplicate:'Hetzelfde moment komt al voor',repeated_phrase:'Dezelfde uitroep kwam al voor',live_rank:'Een ander livemoment kreeg voorrang',
  unresolved_reaction:'Aanleiding of antwoord ontbreekt bij de reactie',
  viewer_context:'Extra context nodig voor de kijker',rank_cutoff:'Viel buiten het gekozen aantal',shortlisted:'Door naar de volgende ronde',
  personal_rejection:'Je hebt dit moment eerder afgewezen',
  missing_turn:'De omslag ontbreekt',missing_response:'Geen volledige reactie gevonden',missing_decision:'De keuze of uitkomst ontbreekt',
  missing_context:'De aanloop is onduidelijk',cliffhanger:'Antwoord of reactie ontbreekt nog',open_sentence:'Zin nog niet afgerond',
  topic_change:'Twee gesprekken lopen door elkaar',
  overlapping_speech:'Stemmen lopen door elkaar',awaiting_tail:'Wacht op de afloop',too_short:'Te weinig materiaal',
  nested_alternative:'Ander begin of einde voor hetzelfde moment',nested_reaction:'Reactie zit al in een langere scène',
  speech_missing:'Geen betrouwbare spraak gevonden',speech_disagrees:'Transcripties verschillen',speech_failed:'Spraakcontrole mislukt',
  alignment_missing:'Woordtijden ontbreken',alignment_overlap:'Woordtijden overlappen',alignment_repetition:'Herhaling bij woordcontrole',
  recheck_overlap:'Overlap na tweede controle',aligned:'Woordtijden gecontroleerd',aligned_edges:'Knip afgestemd op spraak',
  indexed_speech:'Bestaand transcript gebruikt',gap_interruption:'Onderbreking in de spraak',gap_recovered:'Ontbrekende woorden teruggevonden',
  gap_unresolved:'Geluid zonder herkenbare woorden',gap_retry_failed:'Tweede luisterpoging mislukt',uncertain_outro:'Einde vraagt controle',
  sensitive:'Mogelijk gevoelig fragment',unresolved:'Handmatige controle nodig',render_limit:'Limiet voor uitwerken bereikt',
  render_started:'Montage gestart',recovered:'Eerdere montage hersteld',cancelled:'Geannuleerd',not_committed:'Montage niet bevestigd',
  render_failed:'Montage mislukt',committed:'Montage opgeslagen'
 };
 const states={rendered:'Bewaard',rendering:'In de maak',selected:'Gekozen',deferred:'Apart gehouden',failed:'Mislukt',rejected:'Overgeslagen',proposed:'Voorgesteld'};
 const roles={attempt:'poging',stakes:'inzet',choice:'keuze',setup:'aanloop','visual-change':'beeldwisseling',turn:'wending',question:'vraag',decision:'beslissing',callback:'terugverwijzing',response:'reactie',closing:'afloop',overlap:'overlap',laughter:'gelach','speaker-change':'sprekerswissel'};
 const reason=code=>Object.hasOwn(reasons,code)?reasons[code]:'Verder controleren';
 function ordered(log,status){
  const rank=Object.keys(states);
  return log.events.filter(row=>!status||row.status===status).sort((a,b)=>rank.indexOf(a.status)-rank.indexOf(b.status)||a.start-b.start);
 }
 if(typeof module==='object'&&module.exports){module.exports={reason,ordered,roles,states};return}
 const el=(name,label,cls)=>{
  const element=document.createElement(name);
  if(label!=null)element.textContent=label;
  if(cls)element.className=cls;
  return element;
 };
 const dialogue=el('dialog',null,'cvSelection');
 dialogue.setAttribute('aria-labelledby','cvSelHeading');
 const heading=el('h2','Waarom deze selectie?');
 heading.id='cvSelHeading';
 const close=el('button','Sluiten');close.onclick=()=>dialogue.close();
 const head=el('header');head.append(heading,close);
 const body=el('div',null,'cvSelBody');
 dialogue.append(head,body);document.body.append(dialogue);
 let controller;
 dialogue.addEventListener('close',()=>controller?.abort());
 function display(log){
  const {counts={},stages={},compacted=0}=log;
  body.replaceChildren(el('p',(stages.proposal||0)+' voorstellen · '+(counts.rendered||0)+' bewaard · '+(stages.warning||0)+' met aandachtspunten'));
  if(compacted)body.append(el('small',compacted+' oudere beoordelingen zijn alleen meegeteld. Een herhaalde beoordeling kan apart meetellen.'));
  const status=el('select');status.setAttribute('aria-label','Filter voorstellen');
  status.add(new Option('Alle beoordelingen',''));
  for(const [key,label] of Object.entries(states)){
   const n=log.events.filter(row=>row.status===key).length;
   if(n)status.add(new Option(label+' ('+n+')',key));
  }
  const list=el('div',null,'cvSelItems'),more=el('button','Meer bekijken');
  body.append(status,list,more);
  let page=0;
  function show(next=false){
   const rows=ordered(log,status.value);
   if(!next){page=0;list.replaceChildren()}
   for(const row of rows.slice(page*12,12+page*12)){
    const card=el('article');
    const range=x=>time(x.start)+' – '+time(x.end);
    const line=el('div',null,'cvSelLine');
    line.append(el('b',range(row.revised||row)),el('span',states[row.status]||'Onbekend'));
    card.append(line,el('div',reason(row.reason)));
    const evidence=(row.evidence||[]).filter(key=>Object.hasOwn(roles,key)).map(key=>roles[key]);
    if(evidence.length)card.append(el('small','Herkend · '+evidence.join(', ')));
    if(row.warnings>0)card.append(el('small',row.warnings===1?'1 aandachtspunt':row.warnings+' aandachtspunten'));
    if(row.steps.length>1||row.revised){
     const details=el('details');details.append(el('summary','Hoe is dit gekozen?'));
     if(row.revised)details.append(el('small','Eerder geselecteerd · '+range(row)));
     const steps=el('ol');
     for(const step of row.steps)steps.append(el('li',reason(step.reason)));
     details.append(steps);card.append(details);
    }
    if(row.clipId&&state?.clips.some(c=>c.id===row.clipId)){
     const open=el('button','Open montage');
     open.onclick=()=>{dialogue.close();studioOpen(row.clipId)};
     card.append(open);
    }
    list.append(card);
   }
   if(!rows.length)list.append(el('p','Nog geen losse momenten beschikbaar.'));
   more.hidden=++page*12>=rows.length;
  }
  more.onclick=()=>show(true);status.onchange=()=>show();show();
 }
 document.addEventListener('click',async event=>{
  const id=event.target.closest('button[data-explain-selection]')?.dataset.explainSelection;
  if(!id)return;
  controller?.abort();
  const request=controller=new AbortController();
  body.replaceChildren(el('p','Beoordelingen ophalen…'));
  if(!dialogue.open)dialogue.showModal();
  try{
   const log=await api('/api/jobs/'+encodeURIComponent(id)+'/selection',{signal:request.signal});
   if(!request.signal.aborted)display(log);
  }catch(error){
   if(!request.signal.aborted)body.replaceChildren(el('p',error.message));
  }
 });
})();
